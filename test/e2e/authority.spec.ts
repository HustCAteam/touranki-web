import { expect, test, type Page, type Route, type WebSocketRoute } from "@playwright/test";
import type { table } from "../../src/store.ts";
import type { GameEvent, LegalAction, Room, StateMessage } from "../../src/types.ts";

declare global {
  interface Window { authorityTable: typeof table }
}

const me = "p-a";
const player = (id: string, seat: number) => ({
  id, seat, name: id, alive: true, slot: 0, damage: 0, revealed: false, role: null,
  equipment: [], is_judge: false, attack_immune_until_move: false,
});
const players = [player(me, 0), player("p-b", 1), player("p-c", 2)];
const room: Room = {
  room_id: "r-order", game_id: "g-one", phase: "running", name: "演出次序", max_players: 3, is_public: false,
  host_player_id: me, created_at: "", started_at: "", finished_at: null, turn_player: me,
  players: players.map(({ id, name, seat }) => ({ player_id: id, name, seat, online: true, ready: true })),
  ruleset: { mode: "basic", abilities: false, reveal_condition: false, short_time: false, no_deck_refill: false, hime_kome_adjust: false },
};
const move = { type: "move", mode: "dice" };
const state = (seq: number, extra: Partial<StateMessage> = {}): StateMessage => ({
  type: "state", seq, private: null, pending: null, legal_actions: [move],
  state: {
    phase: "running", mode: "basic", round: seq, players, result: null, decks: {},
    turn: { player: me, step: "move", extra_turns: 0 }, board: { places: [], ranges: [] },
  },
  ...extra,
});
const roll = (seq: number): GameEvent => ({
  seq, type: "dice_rolled", visibility: "public", data: { player: me, cause: "move", d4: 1, d6: 6, sum: 7 },
});

// Only the server is controlled. The browser drives the production socket, timers and store.
async function connect(page: Page) {
  const requests: Route[] = [];
  const clients: WebSocketRoute[] = [];
  const actions: { request_id: string; action: LegalAction }[] = [];
  const chats: { request_id: string; room_id: string; text: string }[] = [];
  const syncs: number[] = [];
  await page.route("**/src/main.tsx*", (route) => route.fulfill({
    contentType: "text/javascript",
    body: `import { table } from "/src/store.ts"; window.authorityTable = table; table.connect();`,
  }));
  await page.route("**/rooms/*/state?**", (route) => { requests.push(route); });
  await page.routeWebSocket("**/api/v1/ws", (socket) => socket.onMessage((raw) => {
    const message = JSON.parse(raw.toString());
    if (message.type === "auth") {
      clients.push(socket);
      socket.send(JSON.stringify({ type: "welcome", player_id: me }));
    } else if (message.type === "action") actions.push(message);
    else if (message.type === "chat") chats.push(message);
    else if (message.type === "sync") syncs.push(message.since_seq);
  }));
  await page.addInitScript(({ id, roomId }) => {
    sessionStorage.setItem("touranki.session", JSON.stringify({ player_id: id, name: id, token: "player" }));
    sessionStorage.setItem("touranki.room", JSON.stringify(roomId));
  }, { id: me, roomId: room.room_id });
  await page.goto("/");
  await expect.poll(() => requests.length).toBe(1);
  const snapshot = () => page.evaluate(() => window.authorityTable.getSnapshot());
  const emit = (message: unknown) => clients.at(-1)!.send(JSON.stringify(message));
  const push = async (message: unknown) => {
    const before = (await snapshot()).authority;
    emit(message);
    await page.waitForFunction((value) => window.authorityTable.getSnapshot().authority !== value, before);
  };
  const rest = async (view: StateMessage, latest = room) => {
    await expect.poll(() => requests.length).toBeGreaterThan(0);
    const { type: _, ...data } = view;
    await requests.shift()!.fulfill({ json: { ok: true, data: { room: latest, ...data } } });
  };
  const send = (action: LegalAction = move, authority?: number) => page.evaluate(
    (args) => window.authorityTable.send(args.action, args.authority), { action, authority },
  );
  const finish = (id: number) => page.evaluate((key) => window.authorityTable.finishFrame(key), id);
  return { clients, actions, chats, syncs, emit, push, rest, requests, snapshot, send, finish };
}

test("4009 到期后复用游客身份，重连查不到原房间才退回大厅", async ({page}) => {
  await page.clock.install();
  const wire = await connect(page);
  await wire.rest(state(2));
  await expect.poll(async () => (await wire.snapshot()).seq).toBe(2);
  await wire.clients[0]!.close({ code: 4009, reason: "ROOM_EXPIRED" });
  await expect.poll(async () => (await wire.snapshot()).status).toBe("offline");
  expect(await wire.send()).toBe(false);
  await page.clock.fastForward(1_100);
  await expect.poll(() => wire.requests.length).toBe(1);
  expect((await wire.snapshot()).roomId).toBe(room.room_id);
  await wire.requests[0]!.fulfill({ status:404, json:{ok:false,error:{code:"ROOM_NOT_FOUND",message:"expired"}} });
  await expect.poll(async () => (await wire.snapshot()).roomId).toBeNull();
  expect((await wire.snapshot()).me?.player_id).toBe(me);
  expect(await wire.send()).toBe(false);
});

test("同序号撤权优先于迟到的 REST；询问只接受完整、当前的原件", async ({ page }) => {
  const wire = await connect(page);
  const answer = { type: "respond", prompt_id: "q", value: { slot: 0, card: "a" }, extension: { flags: [1, 2] } };
  const wrong = { ...answer, prompt_id: "other" };
  const absent = { ...answer, value: { slot: 1, card: "b" } };
  const prompt = state(8, {
    waiting_for: me, legal_actions: [answer, wrong, absent],
    pending: { prompt_id: "q", player: me, kind: "new", allow_pass: false, text: "选牌", options: [{ label: "甲", value: { card: "a", slot: 0 } }] },
  });
  await wire.push({ type: "room", room });
  await wire.push(prompt);
  const original = (await wire.snapshot()).authority;
  await wire.push({ ...prompt, legal_actions: [] });
  await wire.rest({ ...prompt, events: [roll(7)] });
  await expect.poll(async () => (await wire.snapshot()).log.map((line) => line.seq)).toEqual([7]);
  expect(await wire.send(answer)).toBe(false);
  await wire.push(prompt);
  expect(await wire.send(answer, original)).toBe(false);
  expect(await wire.send(wrong)).toBe(false);
  expect(await wire.send(absent)).toBe(false);
  expect(await wire.send({ type: "respond", prompt_id: "q", value: answer.value })).toBe(false);
  expect(await wire.send({ ...answer, extension: { flags: [2, 1] } })).toBe(false);
  expect(await wire.send({ ...answer, value: { card: "a", slot: 0 } })).toBe(true);
  expect(await wire.send(answer)).toBe(false);
  await expect.poll(() => wire.actions.map((request) => request.action)).toEqual([answer]);
});

test("公屏历史后到按房间去重，发言被拒不解除在途动作锁",async({page})=>{
  const wire=await connect(page);
  await wire.rest(state(8));
  await expect.poll(async()=>(await wire.snapshot()).synced).toBe(true);
  expect(await wire.send()).toBe(true);
  const before=await wire.snapshot();
  const line=(id:number)=>({id,player_id:"p-b",name:"落叶",text:`第${id}条`,sent_at:"2026-11-20T00:00:00Z"});
  wire.emit({type:"chat",room_id:room.room_id,messages:[line(3)]});
  wire.emit({type:"chat",room_id:"other",messages:[line(4)]});
  wire.emit({type:"chat",room_id:room.room_id,messages:[line(1),line(2),line(3)]});
  await expect.poll(async()=>(await wire.snapshot()).chat.map(c=>c.text)).toEqual(["第1条","第2条","第3条"]);
  await page.evaluate(id=>window.authorityTable.sendChat(id,"你好",error=>{
    document.title=error ?? "已发送";
  }),room.room_id);
  await expect.poll(()=>wire.chats.length).toBe(1);
  wire.emit({type:"response",ok:false,request_id:wire.chats[0]!.request_id,error:{code:"RATE_LIMITED",message:"发言太快"}});
  await expect(page).toHaveTitle("发言太快");
  expect(await wire.snapshot()).toMatchObject({seq:8,authority:before.authority,sending:true,error:null});
  await wire.push(state(9));
  expect(await wire.send()).toBe(true);
});

test("只有对应拒绝可解锁；成功应答等待新状态，状态先到也不会误拒下一次提交", async ({ page }) => {
  const wire = await connect(page);
  await wire.rest(state(2));
  await expect.poll(async () => (await wire.snapshot()).synced).toBe(true);
  const submit = async (count: number) => {
    expect(await wire.send()).toBe(true);
    await expect.poll(() => wire.actions.length).toBe(count);
    return wire.actions.at(-1)!.request_id;
  };
  const first = await submit(1);
  const error = { code: "DENIED", message: "时机不符" };
  await wire.push({ type: "response", request_id: first, ok: false, error });
  expect((await wire.snapshot()).error).toContain(error.message);
  const second = await submit(2);
  wire.emit({ type: "response", request_id: second, ok: true });
  await wire.push(state(2));
  expect(await wire.send()).toBe(false);
  await wire.push(state(3));
  const third = await submit(3);
  await wire.push(state(4));
  const fourth = await submit(4);
  wire.emit({ type: "response", request_id: third, ok: false, error });
  await wire.push(state(4));
  expect((await wire.snapshot()).error).toBeNull();
  expect(await wire.send()).toBe(false);
  await wire.push({ type: "error", request_id: fourth, error });
  expect((await wire.snapshot()).error).toContain(error.message);
  await submit(5);
});

test("超时和断线只同步，不重发；新连接欢迎消息不恢复操作权限", async ({ page }) => {
  await page.clock.install();
  const wire = await connect(page);
  await wire.push({ type: "room", room });
  await wire.push(state(4));
  const first = await wire.snapshot();
  expect(await wire.send()).toBe(true);
  await page.clock.fastForward(10_001);
  await expect.poll(() => wire.syncs).toEqual([4]);
  expect(await wire.send()).toBe(false);
  await wire.rest(state(4));
  await wire.push(state(4));
  expect(await wire.send(move, first.authority)).toBe(false);
  expect(await wire.send()).toBe(true);
  await expect.poll(() => wire.actions.length).toBe(2);
  await wire.clients[0]!.close({ code: 4002 });
  await expect.poll(async () => (await wire.snapshot()).status).toBe("offline");
  expect(await wire.send()).toBe(false);
  await page.clock.fastForward(1_100);
  await expect.poll(() => wire.syncs).toEqual([4, 4]);
  expect(await wire.send()).toBe(false);
  await wire.push(state(4));
  expect(await wire.send()).toBe(true);
  await expect.poll(() => wire.actions.length).toBe(3);
});

test("REST 先到仍保留开局与同值两投；历史合并不抢演出次序，旧完成回调不解锁", async ({ page }) => {
  const wire = await connect(page);
  await wire.push({ type: "room", room: { ...room, phase: "waiting", game_id: null } });
  await wire.push({ type: "room", room });
  const start = { seq: 2, type: "game_started", visibility: "public" };
  const history = [start, roll(3), roll(3), roll(4)];
  await wire.rest(state(4, { events: history, private: { hand: [{ id: "a", text: "甲" }] } }));
  await expect.poll(async () => (await wire.snapshot()).seq).toBe(4);
  expect((await wire.snapshot()).frames).toHaveLength(0);
  await wire.push(state(2));
  await wire.push(state(2, { events: [start], waiting_for: "p-c" }));
  const two = state(3, { events: [roll(3), roll(3)] });
  await wire.push(two);
  await wire.push(two);
  wire.emit({ type: "events", seq: 4, events: [roll(1), ...history] });
  await wire.push(state(4, { events: [roll(4)] }));
  const { frames, log } = await wire.snapshot();
  expect(log.map((entry) => entry.key)).toEqual(["1:0", "2:0", "3:0", "3:1", "4:0"]);
  expect(frames.map((frame) => frame.events)).toEqual([[start], two.events, [roll(4)]]);
  expect(frames[0]).toMatchObject({ before: null, beforePriv: null, beforeLog: [] });
  expect(frames[1]).toMatchObject({ before: { round: 2 }, beforePriv: null, beforeRoom: { turn_player: me }, beforeWaitingFor: "p-c" });
  expect(frames[1]!.beforeLog.map((entry) => entry.key)).toEqual(["2:0"]);
  expect(frames[1]!.log.map((entry) => entry.key)).toEqual(["3:0", "3:1"]);
  await wire.finish(frames[0]!.id);
  await wire.finish(frames[0]!.id);
  await wire.finish(frames[2]!.id);
  expect(await wire.send()).toBe(false);
  await wire.finish(frames[1]!.id);
  await wire.finish(frames[2]!.id);
  expect(await wire.send()).toBe(true);
});

test("认输与身份可同序号分批抵达，旧投影不盖回公开身份，换局清空旧授权", async ({ page }) => {
  const wire = await connect(page);
  await wire.push({ type: "room", room });
  await wire.push(state(9));
  const result = { reason: "conceded", cause: "timeout", conceder: "p-b", at: "" };
  await wire.push({ type: "room", room: { ...room, phase: "finished", result } });
  const reveal = (seat: number) => state(9, { state: { ...state(9).state, players: players.map((entry) => entry.seat === seat
    ? { ...entry, revealed: true, role: { id: `role-${seat}`, camp: "boss", name: entry.name } } : entry) } });
  await wire.push(reveal(0));
  await wire.push(reveal(1));
  wire.emit({ type: "room", room });
  await wire.rest(state(9, { events: [roll(8)] }));
  await expect.poll(async () => (await wire.snapshot()).log.length).toBe(1);
  await wire.push(state(9));
  const finished = await wire.snapshot();
  expect(finished.room?.result).toEqual(result);
  expect(finished.state?.players.map((p) => p.role?.id ?? null)).toEqual(["role-0", "role-1", null]);
  expect(await wire.send()).toBe(false);
  await wire.push({ type: "room", room: { ...room, game_id: "g-two" } });
  await wire.rest(reveal(2), { ...room, phase: "finished", result });
  await wire.push(state(1));
  expect((await wire.snapshot()).log).toEqual([]);
  expect(await wire.send(move, finished.authority)).toBe(false);
  expect(await wire.send()).toBe(true);
});
