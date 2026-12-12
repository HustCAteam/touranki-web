// 权威投影、实时演出和历史记录分别推进。每个标签页只保留自己的会话。
import { api, ApiError, sameValue, TableSocket } from "./api.ts";
import type { ConnectionStatus, RoomStateData } from "./api.ts";
import { eventText } from "./format.ts";
import type {
  ChatLine,
  GameEvent,
  LegalAction,
  Pending,
  Private,
  Room,
  ServerMessage,
  Session,
  State,
  StateMessage,
} from "./types.ts";

export interface LogEntry {
  key: string;
  seq: number;
  /** 本收件人在同一 seq 中看到的原始次序，从 0 开始。 */
  index: number;
  hidden: boolean;
  related: boolean;
  text: string;
  at: number;
}

export interface PresentationFrame {
  id: number;
  before: State | null;
  beforePending: Pending | null;
  beforePriv: Private | null;
  beforeLog: LogEntry[];
  beforeRoom: Room | null;
  beforeWaitingFor: string;
  beforeCards: Record<string, string>;
  /** 与 events 一一对应，不依赖可能已经截断的全局日志。 */
  log: LogEntry[];
  state: State;
  priv: Private | null;
  pending: Pending | null;
  seq: number;
  events: GameEvent[];
}

export type PlayerTotals = { turns: number; dealt: number; taken: number; defeats: number };

export interface TableSnapshot {
  me: Session | null;
  roomId: string | null;
  room: Room | null;
  state: State | null;
  priv: Private | null;
  pending: Pending | null;
  seq: number;
  log: LogEntry[];
  totals: ReadonlyMap<string, PlayerTotals> | null;
  chat: ChatLine[];
  /** 未播完的原子动作快照；按回合顺序消费，不丢弃尚未展示的帧。 */
  frames: PresentationFrame[];
  /** Core 下发的合法动作（原样回发）；空数组＝只能等待。 */
  legal: LegalAction[];
  /** 正在处理 pending 询问的玩家（无则空串）。 */
  waitingFor: string;
  /** 卡牌 id → 卡面文字（从事件与私有信息里攒出来，用于装备/卡牌的显示名）。 */
  cards: Record<string, string>;
  status: ConnectionStatus;
  /** 动作入口捕获此代次；同序号撤权、断线、重入和提交都会使它失效。 */
  authority: number;
  synced: boolean;
  sending: boolean;
  error: string | null;
}

type Listener = () => void;

const SESSION_KEY = "touranki.session";
const ROOM_KEY = "touranki.room";
const LOG_LIMIT = 240;
const CHAT_LIMIT = 80;
const REQUEST_TIMEOUT_MS = 10_000;

type Projection = Pick<TableSnapshot, "seq" | "state" | "priv" | "pending" | "waitingFor" | "room" | "cards" | "log">;

function emptyGame() {
  return {
    state: null, priv: null, pending: null, seq: 0, waitingFor: "", synced: false,
    log: [], totals: null, frames: [], legal: [], cards: {},
  };
}

/** pending 中仍允许服务端列出的公开身份；回应必须指向眼下这次询问。 */
function matchesPrompt(snap: Pick<TableSnapshot, "pending" | "waitingFor">, action: LegalAction, me: string): boolean {
  if (snap.waitingFor && snap.waitingFor !== me) return false;
  const pending = snap.pending;
  if (!pending) return !snap.waitingFor && action.prompt_id === undefined && action.type !== "respond";
  if (pending.player !== me) return false;
  if (action.type === "reveal") return action.prompt_id === undefined;
  if (action.prompt_id !== pending.prompt_id) return false;
  if (action.type === "pass") return pending.allow_pass;
  return action.type === "respond" && pending.options.some((option) => sameValue(option.value, action.value));
}

function collectCards(
  previous: TableSnapshot["cards"], events: GameEvent[], pending: Pending | null,
): TableSnapshot["cards"] {
  if (!events.length && !pending?.private_info?.card) return previous;
  let cards = previous;
  const absorb = (card: unknown) => {
    if (!card || typeof card !== "object") return;
    const { id, text } = card as { id?: unknown; text?: unknown };
    if (typeof id !== "string" || typeof text !== "string" || cards[id] === text) return;
    if (cards === previous) cards = { ...previous };
    cards[id] = text;
  };
  for (const event of events) absorb(event.data?.["card"]);
  absorb(pending?.private_info?.card);
  return cards;
}

function relatedTo(event: GameEvent, me: string): boolean {
  const data = event.data;
  if (event.to?.includes(me)) return true;
  if (!data) return false;
  // 宣言的公共版本无递牌者 ID；只有交付双方的投影带卡号。
  return data.player === me || data.by === me || data.target === me || data.judge === me ||
    (event.type === "klein_resolved" && !!data.card_id) ||
    (Array.isArray(data.winners) && data.winners.some(winner => winner.player === me));
}

/** Only the final since_seq=0 snapshot covers the entire match. Never sum a clipped log or replayed WS batches. */
function matchTotals(players: State["players"], events: GameEvent[]) {
  const totals = new Map<string, PlayerTotals>();
  for (const player of players) totals.set(player.id, { turns: 0, dealt: 0, taken: 0, defeats: 0 });
  for (const { type, visibility, data } of events) {
    if (visibility !== "public" || typeof data?.player !== "string") continue;
    const target = totals.get(data.player);
    if (!target) continue;
    if (type === "turn_started") target.turns++;
    if (type !== "damage" && type !== "died") continue;
    const source = typeof data.by === "string" && data.by !== data.player ? totals.get(data.by) : undefined;
    if (type === "died") {
      if (source) source.defeats++;
    } else if (typeof data.amount === "number") {
      target.taken += data.amount;
      if (source) source.dealt += data.amount;
    }
  }
  return totals;
}

/** since_seq 从整批边界开始。相同内容的两次投掷是两条记录，而非重复消息。 */
function logBatch(events: GameEvent[], context: Parameters<typeof eventText>[1], me: string, live = false): LogEntry[] {
  const entries: LogEntry[] = [];
  if (!events.length) return entries;
  const start = live ? 0 : Math.max(0, events.length - LOG_LIMIT);
  let first = start;
  while (first > 0 && events[first - 1]!.seq === events[start]!.seq) first--;
  const at = Date.now();
  for (let i = start; i < events.length; i++) {
    const event = events[i]!;
    if (event.seq !== events[first]!.seq) first = i;
    const index = i - first;
    entries.push({
      key: `${event.seq}:${index}`, seq: event.seq, index, at,
      hidden: event.visibility !== "public", related: relatedTo(event, me), text: eventText(event, context),
    });
  }
  return entries;
}

/** 从新到旧合并两个有序窗口；晚到的历史只能补缺，不重复挤掉新记录。 */
function mergeLog(current: LogEntry[], batch: LogEntry[]): LogEntry[] {
  if (!batch.length) return current;
  if (!current.length && batch.length <= LOG_LIMIT) return batch;
  let i = current.length - 1;
  let j = batch.length - 1;
  const result: LogEntry[] = [];
  while (result.length < LOG_LIMIT && (i >= 0 || j >= 0)) {
    const a = current[i];
    const b = batch[j];
    if (!a || (b && (b.seq > a.seq || (b.seq === a.seq && b.index > a.index)))) {
      result.push(b!);
      j--;
    } else {
      result.push(a);
      i--;
      if (a.key === b?.key) j--;
    }
  }
  return result.reverse();
}

/** 历史可在实时发言之后到达。常规单条消息不重排整个窗口。 */
function mergeChat(current: ChatLine[], batch: ChatLine[]): ChatLine[] {
  if (!batch.length) return current;
  if (batch.length === 1 && batch[0]!.id > (current.at(-1)?.id ?? 0)) {
    return current.length < CHAT_LIMIT ? current.concat(batch) : current.slice(1).concat(batch);
  }
  const byId = new Map<number, ChatLine>();
  for (const line of current) byId.set(line.id, line);
  for (const line of batch) byId.set(line.id, line);
  if (byId.size === current.length) return current;
  return Array.from(byId.values()).sort((a, b) => a.id - b.id).slice(-CHAT_LIMIT);
}

function logBefore(log: LogEntry[], seq: number): LogEntry[] {
  let end = log.length;
  while (end && log[end - 1]!.seq >= seq) end--;
  return end === log.length ? log : log.slice(0, end);
}

/** 认输只改变房间，Core 仍为 running；迟到的名单可以逐人补齐，不能把公开牌盖回去。 */
function terminalState(previous: State | null, incoming: State): State {
  if (!previous) return incoming;
  const base = previous.phase === "finished" && incoming.phase !== "finished" ? previous : incoming;
  const supplement = base === previous ? incoming : previous;
  const roster = base.players.length >= supplement.players.length ? base.players : supplement.players;
  const players = roster.map((seat) => {
    const player = roster === base.players ? seat : base.players.find((other) => other.id === seat.id) ?? seat;
    if (player.role) return player;
    const known = supplement.players.find((other) => other.id === player.id);
    return known?.role ? { ...player, revealed: true, role: known.role, ...(known.hp === undefined ? {} : { hp: known.hp }) } : player;
  });
  return { ...base, players, result: base.result ?? supplement.result };
}

function readJson<T>(storage: Storage, key: string): T | null {
  const raw = storage.getItem(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    storage.removeItem(key);
    return null;
  }
}

class TableStore {
  private snapshot: TableSnapshot = {
    ...emptyGame(),
    me: null, roomId: null, room: null, chat: [], status: "idle", authority: 0, sending: false, error: null,
  };

  private readonly listeners = new Set<Listener>();
  private readonly socket: TableSocket;
  private toastTimer: number | undefined;
  private requestTimer: number | undefined;
  private chatRequest: { id: string; finish: (error: string | null) => void } | null = null;
  private request: { id: string | null; seq: number; action: LegalAction; recipient: string | undefined } | null = null;
  private roomVersion = 0;
  private syncVersion = 0;
  private frameId = 0;
  /** 只有含事件的原子 state 推进演出游标，REST 和 sync 不占用这个序号。 */
  private lastFrameSeq = -1;
  private liveState: Projection | null = null;
  private previousState: Projection | null = null;
  private liveRoom: Room | null = null;

  constructor() {
    this.snapshot.me = readJson<Session>(sessionStorage, SESSION_KEY);
    this.snapshot.roomId = readJson<string>(sessionStorage, ROOM_KEY);
    this.socket = new TableSocket({
      onMessage: (message) => this.applyMessage(message),
      onStatus: (status) => {
        ++this.syncVersion;
        this.chatRequest?.finish("连接中断，请核对公屏后再发送。");
        this.clearRequest();
        this.changeAuthority({ status, synced: false, legal: [] });
      },
      onUnauthorized: () => {
        this.signOut();
        this.notify("会话已失效，请重新入席", "SESSION_EXPIRED");
      },
    });
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): TableSnapshot => this.snapshot;

  finishFrame(id: number): void {
    if (this.snapshot.frames[0]?.id === id) this.patch({ frames: this.snapshot.frames.slice(1) });
  }

  /** connect 用已有会话打开实时通道（重复调用会先关掉旧连接）。 */
  connect(): void {
    const session = this.snapshot.me;
    if (!session) return;
    this.socket.close();
    this.socket.connect(session.token);
  }

  async createSession(name: string): Promise<void> {
    const version = this.roomVersion;
    const session = await api.createSession(name);
    if (version !== this.roomVersion) return;
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    this.switchRoom(null, session);
  }

  signOut(): void {
    sessionStorage.removeItem(SESSION_KEY);
    this.switchRoom(null, null);
  }

  async createRoom(options: {
    name: string;
    maxPlayers: number;
    isPublic: boolean;
    mode: string;
    abilities: boolean;
    seed?: number;
  }): Promise<void> {
    const session = this.requireSession();
    const version = this.roomVersion;
    const room = await api.createRoom(session.token, {
      name: options.name,
      max_players: options.maxPlayers,
      is_public: options.isPublic,
      ruleset: {
        mode: options.mode,
        abilities: options.abilities,
        reveal_condition: false,
        short_time: false,
        no_deck_refill: false,
        hime_kome_adjust: false,
      },
      ...(options.seed === undefined ? {} : { seed: options.seed }),
    });
    if (version === this.roomVersion) this.switchRoom(room, session);
  }

  async joinRoom(roomId: string): Promise<void> {
    const session = this.requireSession();
    const version = this.roomVersion;
    const room = await api.joinRoom(session.token, roomId.trim());
    if (version === this.roomVersion) this.switchRoom(room, session);
  }

  async enterRoom(roomId: string): Promise<void> {
    const session = this.requireSession();
    const version = this.roomVersion;
    const room = await api.getRoom(session.token, roomId);
    if (version === this.roomVersion) this.switchRoom(room, session);
  }

  async leaveRoom(): Promise<void> {
    const session = this.snapshot.me;
    const roomId = this.snapshot.roomId;
    if (!session || !roomId) return;
    const version = this.roomVersion;
    try {
      await api.leave(session.token, roomId);
    } catch (error) {
      if (version === this.roomVersion) this.notify("离席失败", error instanceof ApiError ? error.code : "ERROR");
      return;
    }
    if (version === this.roomVersion) this.switchRoom(null, session);
  }

  setReady(ready: boolean): Promise<void> {
    return this.updateRoom((token, roomId) => api.setReady(token, roomId, ready));
  }

  setBots(count: number): Promise<void> {
    return this.updateRoom((token, roomId) => api.setBots(token, roomId, count));
  }

  start(): Promise<void> {
    return this.updateRoom(api.start);
  }

  /** 不重建动作。即使输入是跨窗口的拷贝，发出的也必须是最新投影中的完整原件。 */
  send(action: LegalAction, authority = this.snapshot.authority, recipient?: string): boolean {
    const current = this.snapshot;
    const me = current.me?.player_id;
    if (!me || authority !== current.authority || current.status !== "online" || !current.synced ||
        current.sending || current.frames.length || !current.roomId || current.room?.room_id !== current.roomId ||
        current.room.phase !== "running" || !current.room.game_id || current.state?.phase !== "running" ||
        !current.room.players.some((player) => player.player_id === me)) return false;

    const item = current.legal.includes(action) ? action : current.legal.find((entry) => sameValue(entry, action));
    if (!item || !matchesPrompt(current, item, me)) return false;
    try {
      const id = this.socket.send(item);
      this.request = { id, seq: current.seq, action: item, recipient };
    } catch (error) {
      this.fail("动作未能发出", error);
      return false;
    }
    this.requestTimer = window.setTimeout(() => this.resync(), REQUEST_TIMEOUT_MS);
    this.changeAuthority({ error: null });
    return true;
  }

  /** 聊天不占用动作锁，回执也不改变牌桌授权。断线或超时不自动重发。 */
  sendChat(roomId: string, text: string, done: (error: string | null) => void): void {
    const { me, room, status } = this.snapshot;
    if (status !== "online" || roomId !== room?.room_id || !room.players.some(p => p.player_id === me?.player_id)) {
      return done("未连接到本房间");
    }
    if (this.chatRequest) return done("请等待上一条消息送达");
    let id: string;
    try {
      id = this.socket.sendChat(roomId, text);
    } catch (error) {
      if (error instanceof ApiError) return done(error.message);
      throw error;
    }
    const finish = (error: string | null) => {
      window.clearTimeout(timer);
      this.chatRequest = null;
      done(error);
    };
    const timer = window.setTimeout(() => finish("尚未收到回执，请核对公屏后再发送。"), REQUEST_TIMEOUT_MS);
    this.chatRequest = { id, finish };
  }

  clearError(): void {
    this.patch({ error: null });
  }

  fail(title: string, error: unknown): void {
    if (error instanceof ApiError) {
      this.notify(title, error.code, error.message);
      return;
    }
    this.notify(title, "ERROR", error instanceof Error ? error.message : undefined);
  }

  private clearRequest(): void {
    window.clearTimeout(this.requestTimer);
    this.requestTimer = undefined;
    this.request = null;
  }

  /** 超时不能断言失败。先撤掉权限，向同一连接查询最新状态，绝不重发动作。 */
  private resync(): void {
    ++this.syncVersion;
    this.clearRequest();
    this.changeAuthority({ synced: false, legal: [] });
    this.notify("动作超时，正在同步", "TIMEOUT");
    if (!this.socket.sync(this.snapshot.seq)) {
      this.connect();
      return;
    }
    this.requestTimer = window.setTimeout(() => this.connect(), REQUEST_TIMEOUT_MS);
  }

  private resetGame(): void {
    ++this.roomVersion;
    ++this.syncVersion;
    this.clearRequest();
    this.liveState = this.previousState = null;
    this.liveRoom = null;
    this.lastFrameSeq = -1;
  }

  private switchRoom(room: Room | null, me: Session | null): void {
    this.resetGame();
    const roomId = room?.room_id ?? null;
    if (roomId) sessionStorage.setItem(ROOM_KEY, JSON.stringify(roomId));
    else sessionStorage.removeItem(ROOM_KEY);
    this.changeAuthority({ ...emptyGame(), me, roomId, room, chat: [], error: null });
    if (me) this.connect();
    else this.socket.close();
  }

  private async updateRoom(change: (token: string, roomId: string) => Promise<Room>): Promise<void> {
    const version = this.roomVersion;
    const before = this.snapshot.room;
    const room = await change(this.requireSession().token, this.requireRoomId());
    // 房间广播经常先于 HTTP 成功应答；不能用后者覆盖后续的准备、开局或终局。
    if (version === this.roomVersion && before === this.snapshot.room) this.applyRoom(room);
  }

  private async refreshRoomState(): Promise<void> {
    const { me, roomId, room, authority } = this.snapshot;
    if (!me || !roomId) return;
    const version = this.syncVersion;
    try {
      const data = await api.fetchState(me.token, roomId, 0);
      if (version !== this.syncVersion || data.room.room_id !== roomId) return;
      const current = this.snapshot;
      if (current.room?.game_id && data.room.game_id !== current.room.game_id) return;
      const finished = data.room.phase === "finished";
      const stale = data.seq < current.seq ||
        (!finished && (current.room?.phase === "finished" || current.state?.phase === "finished")) ||
        (!finished && data.seq === current.seq && current.synced && current.authority !== authority);
      if (stale) {
        // 同序号的旧权限不能覆盖实时撤权，但仍可补齐缺失的历史。
        if (!current.room) this.applyRoom(data.room);
        this.appendHistory(data.events);
        return;
      }
      const updatedRoom = data.seq === current.seq && current.room !== room && current.room?.phase === data.room.phase && !data.room.result
        ? current.room : data.room;
      this.applyState(data, updatedRoom);
    } catch (error) {
      if (version !== this.syncVersion) return;
      if (error instanceof ApiError && error.code === "UNAUTHORIZED") {
        this.signOut();
        return;
      }
      if (error instanceof ApiError && ["NOT_IN_ROOM", "FORBIDDEN", "ROOM_NOT_FOUND"].includes(error.code)) {
        this.switchRoom(null, me);
        return;
      }
      this.notify("拉取对局状态失败", error instanceof ApiError ? error.code : "ERROR");
    }
  }

  private applyRoom(room: Room): void {
    if (room.room_id !== this.snapshot.roomId) return;
    const previous = this.snapshot.room;
    if (previous?.game_id && room.game_id !== previous.game_id) {
      if (!room.game_id) return;
      this.resetGame();
      this.changeAuthority({ ...emptyGame(), room });
      return;
    }
    const terminal = room.phase === "finished";
    if (!terminal && (previous?.phase === "finished" || this.snapshot.state?.phase === "finished")) return;
    if (previous?.result && !room.result) room = { ...room, result: previous.result };
    this.liveRoom = room;
    if (terminal) {
      this.clearRequest();
      this.changeAuthority({ room, legal: [], pending: null, waitingFor: "" });
      if (previous?.phase !== "finished") void this.refreshRoomState();
    } else {
      this.changeAuthority({ room });
    }
  }

  private applyMessage(message: ServerMessage): void {
    switch (message.type) {
      case "welcome":
        if (message.player_id !== this.snapshot.me?.player_id) {
          this.signOut();
          return;
        }
        if (this.snapshot.seq > 0) this.socket.sync(this.snapshot.seq);
        if (this.snapshot.roomId) this.socket.syncChat(this.snapshot.roomId);
        void this.refreshRoomState();
        break;
      case "chat": {
        if (message.room_id !== this.snapshot.roomId) break;
        const chat = mergeChat(this.snapshot.chat, message.messages);
        if (chat !== this.snapshot.chat) this.patch({ chat });
        break;
      }
      case "room":
        this.applyRoom(message.room);
        break;
      case "state":
        // 尚未开局时 Hub 省略 state。只有同一条 WS 上的旧状态才可丢弃，
        // 领先的 REST 快照不得吞掉实时演出。
        if (this.snapshot.roomId && message.state && message.seq >= (this.liveState?.seq ?? 0)) {
          this.applyState(message);
        }
        break;
      case "events":
        if (this.snapshot.roomId) this.appendHistory(message.events);
        break;
      case "response":
        if (this.chatRequest && message.request_id === this.chatRequest.id) {
          this.chatRequest.finish(message.ok ? null : message.error?.message ?? "消息未送达");
          break;
        }
        if (!this.request || message.request_id !== this.request.id) break;
        if (message.ok) {
          // 应答只结清传输；动作锁由下一次状态推进、撤权或重新同步解除。
          this.request.id = null;
        } else {
          this.clearRequest();
          this.changeAuthority({});
          this.notify("动作被拒绝", message.error?.code ?? "ERROR", message.error?.message);
        }
        break;
      case "error":
        if (this.chatRequest && message.request_id === this.chatRequest.id) {
          this.chatRequest.finish(message.message);
          break;
        }
        if (message.request_id) {
          if (message.request_id !== this.request?.id) break;
          this.clearRequest();
          this.changeAuthority({});
        }
        this.notify("服务端错误", message.code, message.message);
        break;
    }
  }

  /** 一次状态投递只发布一次。快照可以先行，实时游标始终以 WS 原始批次为准。 */
  private applyState(data: StateMessage | RoomStateData, snapshotRoom?: Room): void {
    const current = this.snapshot;
    const realtime = snapshotRoom === undefined;
    let room = snapshotRoom ?? current.room;
    if (current.room?.result && room && !room.result) room = { ...room, result: current.room.result };
    const terminal = room?.phase === "finished" || current.state?.phase === "finished" || data.state?.phase === "finished";
    const state = terminal && data.state ? terminalState(current.state, data.state) : data.state ?? current.state;
    const priv = data.private ?? null;
    const pending = terminal ? null : data.pending ?? null;
    const waitingFor = terminal ? "" : data.waiting_for ?? "";
    // 同一实时批次的再次投递可以更新权限，但不重建日志、纸牌记录或演出。
    const events = realtime && data.seq <= this.lastFrameSeq ? [] : data.events ?? [];
    const cards = collectCards(current.cards, events, pending);
    const newFrame = realtime && events.length > 0;
    const batch = logBatch(events, { state, room, cards }, current.me!.player_id, newFrame);
    const log = mergeLog(current.log, batch);
    let frames = current.frames;

    if (realtime && data.state) {
      // 同序号的无事件 seed 可能先到，演出起点仍是上一批的末态，不能倒用本批结果。
      if (!this.liveState || data.seq > this.liveState.seq) {
        this.previousState = this.liveState;
        if (!this.previousState && current.seq < data.seq) {
          const { seq, state, priv, pending, waitingFor, room, cards, log } = current;
          this.previousState = { seq, state, priv, pending, waitingFor, room, cards, log };
        }
      }
      const previous = this.previousState;
      const beforeCards = current.seq < data.seq ? current.cards : previous?.cards ?? {};
      const livePending = data.pending ?? null;
      const liveCards = current.seq > data.seq
        ? collectCards(this.liveState?.seq === data.seq ? this.liveState.cards : beforeCards, events, livePending)
        : cards;
      const liveRoom = this.liveRoom ?? previous?.room ?? room;
      if (newFrame) {
        const beforeLog = logBefore(current.log, data.seq);
        const frame: PresentationFrame = {
          id: ++this.frameId,
          before: previous?.state ?? null,
          beforePending: previous?.pending ?? null,
          beforePriv: previous?.priv ?? null,
          beforeWaitingFor: previous?.waitingFor ?? "",
          beforeRoom: liveRoom?.phase === "finished" ? previous?.room ?? null : liveRoom,
          beforeLog: !beforeLog.length && previous ? logBefore(previous.log, data.seq) : beforeLog,
          beforeCards,
          log: batch,
          state: data.state, priv, pending: livePending, seq: data.seq, events,
        };
        frames = [...frames, frame];
        this.lastFrameSeq = data.seq;
      }
      this.liveState = {
        seq: data.seq, state: data.state, priv, pending: livePending, waitingFor: data.waiting_for ?? "",
        room: liveRoom, cards: liveCards,
        log: current.seq > data.seq ? logBefore(log, data.seq + 1) : log,
      };
    }

    if (data.seq < current.seq) {
      this.changeAuthority({ log, cards, frames });
      return;
    }
    const legal = terminal ? [] : data.legal_actions ?? [];
    const request = this.request;
    // A racing REST history fetch is not the action's live delivery. Keep the
    // input lock and the lifted dice until that delivery or explicit resync.
    if (!request || terminal || (realtime && (data.seq > request.seq ||
        !matchesPrompt({ pending, waitingFor }, request.action, current.me!.player_id) ||
        !legal.some((item) => sameValue(item, request.action))))) {
      this.clearRequest();
    }
    this.changeAuthority({
      seq: data.seq, state, room, priv, pending, legal, waitingFor, cards, log, frames,
      totals: current.totals ?? (snapshotRoom?.phase === "finished" && data.state && data.events
        ? matchTotals(data.state.players, data.events) : null),
      synced: current.status === "online" && (state !== null || room?.phase === "waiting"),
    });
    // A direct drop is scoped to exactly the next private, held-card prompt.
    // Never replay it on recovery, across a skipped operation or a new question.
    if (!realtime || !request?.recipient || data.seq !== request.seq + 1 || !pending?.private_info?.held ||
        pending.context?.ability || pending.player !== current.me?.player_id || !state ||
        !state.players.some(p => p.id === request.recipient && p.alive && p.id !== pending.player)) return;
    const card = request.action.type === "play_card" ? request.action.card : current.pending?.private_info?.card?.id;
    if (!card || pending.private_info.card?.id !== card || pending.prompt_id === request.action.prompt_id) return;
    // 法力经典 first asks whether to equip it oneself. Only a deliberate
    // drop on another player means “give”, never any other yes/no question.
    const give = card === "kleinji_hourin_scripture" && request.action.type === "play_card" && pending.kind === "yes_no";
    if (!give && pending.kind !== "choose_player") return;
    const reply = legal.find(a => a.type === "respond" && a.prompt_id === pending.prompt_id &&
      a.value === (give ? false : request.recipient));
    if (reply) this.send(reply, this.snapshot.authority, give ? request.recipient : undefined);
  }

  private appendHistory(events: GameEvent[] | null): void {
    if (!events?.length) return;
    const { state, room, log } = this.snapshot;
    const cards = collectCards(this.snapshot.cards, events, null);
    this.patch({ cards, log: mergeLog(log, logBatch(events, { state, room, cards }, this.snapshot.me!.player_id)) });
  }

  private requireSession(): Session {
    const session = this.snapshot.me;
    if (!session) throw new ApiError("NO_SESSION", "尚未入席");
    return session;
  }

  private requireRoomId(): string {
    const roomId = this.snapshot.roomId;
    if (!roomId) throw new ApiError("NO_ROOM", "尚未进入房间");
    return roomId;
  }

  private notify(title: string, code: string, detail?: string): void {
    window.clearTimeout(this.toastTimer);
    const reason = code === "OFFLINE" ? "连接中断" : code === "ROOM_NOT_FOUND" ? "房间不存在"
      : code === "ROOM_FULL" ? "房间已满" : code === "SESSION_EXPIRED" ? "" : detail;
    this.patch({ error: reason && reason !== title ? `${title}：${reason}` : title });
    this.toastTimer = window.setTimeout(() => this.patch({ error: null }), 6000);
  }

  private changeAuthority(partial: Partial<TableSnapshot>): void {
    partial.authority = this.snapshot.authority + 1;
    partial.sending = this.request !== null;
    this.patch(partial);
  }

  private patch(partial: Partial<TableSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...partial };
    for (const listener of this.listeners) listener();
  }
}

export const table = new TableStore();
