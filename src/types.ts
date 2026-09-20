// 协议类型：与 touranki-core 的 proto 投影、touranki-server 的 HTTP/WS 信封一一对应。
//
// 注意事项：字段名必须与 Go 侧 json tag 完全一致（snake_case）；前端不解析 id 内部结构
// （p- 玩家 / r- 房间 / g- 对局 / c- 请求），只当作不透明字符串传递。

export interface Session {
  player_id: string;
  token: string;
  name: string;
  expires_at: string | null;
}

export interface RoomPlayer {
  player_id: string;
  name: string;
  seat: number;
  online: boolean;
  ready: boolean;
}

export interface RoomResult {
  reason: string;
  cause: string;
  conceder: string;
  at: string;
}

export interface Room {
  room_id: string;
  name: string;
  phase: "waiting" | "running" | "finished";
  host_player_id: string;
  max_players: number;
  is_public: boolean;
  players: RoomPlayer[];
  ruleset: Ruleset;
  game_id: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  turn_player: string | null;
  turn_deadline?: string | null;
  result?: RoomResult | null;
}

export interface Ruleset {
  mode: string;
  abilities: boolean;
  reveal_condition: boolean;
  short_time: boolean;
  no_deck_refill: boolean;
  hime_kome_adjust: boolean;
}

export interface RoleBrief {
  id: string;
  name: string;
  camp: string;
}

export interface PlayerState {
  id: string;
  seat: number;
  name: string;
  alive: boolean;
  slot: number;
  damage: number;
  revealed: boolean;
  role: RoleBrief | null;
  hp?: number;
  equipment: string[];
  is_judge: boolean;
}

export interface PlaceState {
  slot: number;
  place: string;
  name: string;
  numbers: number[];
  players: string[];
}

export interface DeckState {
  remaining: number;
  discard: number;
  discard_visible: boolean;
}

export interface WinnerState {
  player: string;
  camp: string;
}

export interface ResultState {
  reason: string;
  winners: WinnerState[];
}

export interface TurnState {
  player: string;
  step: string;
  extra_turns: number;
  legal_attack_targets?: string[];
}

export interface State {
  phase: string;
  mode: string;
  round: number;
  turn: TurnState;
  board: { places: PlaceState[]; ranges: [number, number][] };
  players: PlayerState[];
  decks: Record<string, DeckState>;
  result: ResultState | null;
}

export interface RoleCard {
  id: string;
  name: string;
  camp: string;
  hp: number;
  win_condition: string;
  revealed: boolean;
}

export interface KleinMemoryEntry {
  seq: number;
  direction: string;
  card_id: string;
  text: string;
}

export interface AbilityState {
  id: string;
  usable: boolean;
  used: boolean;
}

export interface Private {
  role_card?: RoleCard;
  klein_memory?: KleinMemoryEntry[];
  abilities?: AbilityState[];
}

export interface CardBrief {
  id: string;
  text: string;
}

export interface PromptOption {
  value: unknown;
  label: string;
}

export interface Pending {
  prompt_id: string;
  player: string;
  kind: string;
  text: string;
  options: PromptOption[];
  allow_pass: boolean;
  private_info?: { card?: CardBrief };
}

export interface GameEvent {
  seq: number;
  type: string;
  visibility: string;
  to?: string[];
  data?: Record<string, unknown>;
}

// ── WebSocket 消息（Server → 前端） ──────────────────────────────────────────

export interface WelcomeMessage {
  type: "welcome";
  player_id: string;
  name: string;
  frontend_protocol: number;
  server_time: string;
}

export interface RoomMessage {
  type: "room";
  room: Room;
}

export interface StateMessage {
  type: "state";
  seq: number;
  state: State;
  private: Private | null;
  pending: Pending | null;
  /** 该收件人此刻可以提交的 action（原样回发即可）；空数组＝只能等待。 */
  legal_actions?: LegalAction[];
  /** 正在处理 pending 询问的玩家（无则空串）。 */
  waiting_for?: string;
}

/** LegalAction 与 Core 的 ActionDTO 同形：前端只负责原样回发，不推断规则。
 *  注意事项：用 type 而非 interface —— 需要能直接当作 Record<string, unknown> 传给发送层。 */
export type LegalAction = {
  type: string;
  mode?: string;
  slot?: number;
  place?: string;
  target?: string;
  targets?: string[];
  deck?: string;
  card?: string;
  ability?: string;
  params?: Record<string, string>;
  prompt_id?: string;
  value?: unknown;
};

export interface EventsMessage {
  type: "events";
  seq: number;
  events: GameEvent[];
}

export interface ResponseMessage {
  type: "response";
  request_id: string;
  ok: boolean;
  error: { code: string; message: string } | null;
}

export interface PongMessage {
  type: "pong";
  ts?: string;
}

export interface ErrorMessage {
  type: "error";
  code: string;
  message: string;
  request_id?: string;
}

export type ServerMessage =
  | WelcomeMessage
  | RoomMessage
  | StateMessage
  | EventsMessage
  | ResponseMessage
  | PongMessage
  | ErrorMessage;

// ── 前端展示用映射 ─────────────────────────────────────────────────────────

export interface PlaceStyle {
  kana: string;
  art: number;
}

/** 六张场所卡的展示信息：假名（ルビ）与装饰画编号。 */
export const PLACE_STYLE: Record<string, PlaceStyle> = {
  hakurei: { kana: "はくれいじんじゃ", art: 0 },
  moriya: { kana: "もりやじんじゃ", art: 1 },
  kleinji: { kana: "みょうれんじ", art: 4 },
  human_village: { kana: "にんげんむら", art: 2 },
  eientei: { kana: "えいえんてい", art: 3 },
  magic_forest: { kana: "まほうのもり", art: 5 },
};

/** 三大区域的名字（只用于画框，不参与规则；分组本身来自 state.board.ranges）。 */
export const AREA_LABEL = ["其の一", "其の二", "其の三"];

export const AREA_KANA = ["そのいち", "そのに", "そのさん"];

/** 步骤名：盘面中央的“印章”。 */
export const STEP_LABEL: Record<string, string> = {
  move: "移動",
  area: "場所",
  attack: "攻撃",
  place: "落位",
  respond: "応答",
  setup: "落位",
  wait: "待機",
  finished: "終局",
  game_over: "終局",
};

/** 阵营名。 */
export const CAMP_LABEL: Record<string, string> = {
  boss: "頭目",
  jiki: "自機",
  yajiuma: "野次馬",
};

export function campLabel(camp: string | null | undefined): string {
  if (!camp) return "？";
  return CAMP_LABEL[camp] ?? camp;
}
