import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import type { GameEvent, Pending, PlayerState, Room, StateMessage } from "../../src/types.ts";

const players: PlayerState[] = ["甲", "乙", "丙"].map((name, seat) => ({
  id: name, seat, name, alive: true, slot: seat, damage: seat, revealed: false, role: null, equipment: [], is_judge: false,
}));
const room: Room = {
  room_id: "timeline", game_id: "match", name: "演出", phase: "running", host_player_id: "甲", max_players: 3,
  is_public: false, created_at: "", started_at: "", finished_at: null, turn_player: "甲",
  players: players.map(({ id, seat, name }) => ({ player_id: id, seat, name, ready: true, online: true })),
  ruleset: { mode: "basic", abilities: true, reveal_condition: false, short_time: false, no_deck_refill: false, hime_kome_adjust: false },
};
const start: StateMessage = {
  type: "state", seq: 1, private: {}, pending: null, legal_actions: [],
  state: {
    phase: "running", mode: "basic", round: 3, turn: { player: "甲", step: "attack", extra_turns: 0 }, players,
    board: { ranges: [[0, 1]], places: players.map(p => ({ slot: p.slot, place: p.name, name: p.name, numbers: [], players: [p.id] })) },
    decks: { kleinji: { remaining: 10, discard: 0, discard_visible: false } }, result: null,
  },
};
const response: Pending = { prompt_id: "ask", player: "甲", kind: "choose_dice", allow_pass: true, text: "改骰", options: [] };
const roll = { type: "dice_rolled", visibility: "public", seq: 2, data: { player: "甲", cause: "attack", d4: 2, d6: 5 } };

type ClockWindow = Window & { advance?: (operation: string) => void };

// Use the real store and hook. The renderer controls completions, so the same
// assertions cover a paused flight, stale WAAPI callbacks and a stopped tab.
async function mount(page: Page, initial = start) {
  let socket: WebSocketRoute;
  await page.route("**/src/main.tsx*", route => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.route("**/rooms/timeline/state?**", route => route.fulfill({ json: { ok: true, data: { ...initial, room } } }));
  await page.routeWebSocket("**/api/v1/ws", client => {
    socket = client;
    client.onMessage(message => {
      if (JSON.parse(message.toString()).type === "auth") client.send(JSON.stringify({ type: "welcome", player_id: "甲" }));
    });
  });
  await page.goto("/");
  await page.evaluate(async () => {
    sessionStorage.setItem("touranki.session", JSON.stringify({ player_id: "甲", name: "甲", token: "fixture" }));
    sessionStorage.setItem("touranki.room", JSON.stringify("timeline"));
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { useTablePresentation } = await load("/src/presentation.ts");
    const modules = performance.getEntriesByType("resource").map(e => new URL(e.name));
    const react = modules.find(url => url.pathname.endsWith("/deps/react.js"))!;
    const [{ default: React }, { default: { createRoot } }, { table }] = await Promise.all([
      load(react.href), load(react.href.replace("/react.js", "/react-dom_client.js")),
      load(modules.find(url => url.pathname === "/src/store.ts")!.href),
    ]);
    let stale: (() => void) | undefined;
    function Table() {
      const live = React.useSyncExternalStore(table.subscribe, table.getSnapshot);
      const clock = useTablePresentation(live);
      const { snap, beatKey, motionKey } = clock;
      React.useLayoutEffect(() => {
        (window as ClockWindow).advance = operation => {
          const finish = () => clock.finishBeat(beatKey);
          if (operation === "stale") stale?.();
          else if (operation === "flight") { stale = () => clock.finishCards(motionKey); stale(); }
          else if (operation === "double") { stale = finish; finish(); finish(); }
          else finish();
        };
      });
      return React.createElement("output", null, JSON.stringify({
        key: beatKey, busy: clock.busy, event: clock.event, held: clock.heldDice, hits: clock.impacts,
        results: clock.diceOutcomes, motionKey, cardEvents: clock.cardEvents, duration: clock.duration,
        decks: snap.state?.decks, hand: clock.handCards,
        players: snap.state?.players, board: snap.state?.board.places, turn: snap.state?.turn.player, pending: snap.pending?.kind,
        log: snap.log.map((e: { text: string }) => e.text), cards: snap.cards, priv: snap.priv, result: snap.state?.result,
        seq: snap.seq, live: live.seq, legal: snap.legal,
      }));
    }
    createRoot(document.getElementById("root")!).render(React.createElement(React.StrictMode, null, React.createElement(Table)));
    table.connect();
  });
  const read = async () => JSON.parse(await page.locator("output").textContent() ?? "{}");
  const check = async (expected: Record<string, unknown>) => expect.poll(read).toMatchObject(expected);
  const next = async (operation = "beat") => page.evaluate(op => (window as ClockWindow).advance!(op), operation);
  await check({ seq: 1, busy: false });
  await page.clock.install({ time: new Date("2026-02-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-02-01T00:00:10Z"));
  return { read, check, next, send: (message: StateMessage) => socket.send(JSON.stringify(message)) };
}

test("同值双投、改骰、群击与反击逐拍推进，旧回调不越拍", async ({ page }) => {
  const { read, check, next, send } = await mount(page);
  const question = { ...start, seq: 2, events: [roll, roll], pending: response };
  send(question);
  send(question);
  await check({ event: roll, busy: true, held: false, hits: [], results: [], log: [] });
  const first = (await read()).key;
  await next("double");
  await check({ event: roll, held: false, log: ["甲 攻击掷骰：2 + 5 = 7"] });
  expect((await read()).key).not.toBe(first);
  await next("stale");
  await next();
  await check({ key: "", busy: false, held: true, event: roll, pending: "choose_dice", hits: [] });
  const hits: GameEvent[] = [
    { type: "damage", seq: 3, visibility: "public", data: { cause: "attack", by: "甲", player: "乙", d4: 4, amount: 7, after: 2 } },
    { type: "damage", seq: 3, visibility: "public", data: { cause: "attack", by: "甲", player: "丙", amount: 0, after: 2 } },
    { type: "damage", seq: 3, visibility: "public", data: { cause: "attack", by: "甲", player: "甲", after: 1 } },
  ];
  const counter = { ...roll, seq: 3, data: { cause: "attack", player: "乙", d4: 3 } };
  const end = players.map((p, i) => ({ ...p, damage: i === 0 ? 4 : 2 }));
  send({ ...start, seq: 3, state: { ...start.state, players: end }, events: [...hits, counter,
    { type: "damage", seq: 3, visibility: "public", data: { cause: "attack", by: "乙", player: "甲", amount: 3, after: 4 } },
  ] });
  await check({ held: true, event: { data: { d4: 4, d6: 5, sum: 9 } }, hits: [
    { data: { amount: 1, player: "乙" } }, { data: { amount: 0, player: "丙" } }, { data: { amount: 1, player: "甲" } },
  ], players: [{ damage: 1 }, { damage: 2 }, { damage: 2 }] });
  await next();
  await check({ held: false, event: counter, hits: [], results: [] });
  await next();
  await check({ held: true, event: counter, hits: [{ data: { player: "甲", amount: 3 } }], players: end });
  await next();
  await check({ key: "", event: null, busy: false });
});

test("转回复只显示实际回复，公开与自救不推断退场，下一帧不抢先", async ({ page }) => {
  const { read, check, next, send } = await mount(page);
  send({ ...start, seq: 2, pending: { ...response, kind: "choose_player" }, events: [roll] });
  await check({ event: roll });
  await next();
  await check({ held: true, busy: false });
  const healed = players.map(p => p.id === "乙" ? { ...p, damage: 0 } : p);
  send({ ...start, seq: 3, state: { ...start.state, players: healed }, events: [
    { type: "heal", seq: 3, visibility: "public", data: { by: "甲", player: "乙", cause: "ability", amount: 9, after: 0 } },
  ] });
  const role = { id: "cirno", name: "琪露诺", camp: "yajiuma" };
  const saved = healed.map(p => p.id === "丙" ? { ...p, revealed: true, role, hp: 9, damage: 0 } : p);
  send({ ...start, seq: 4, state: { ...start.state, players: saved }, events: [
    { type: "damage", seq: 4, visibility: "public", data: { player: "丙", after: 13, d6: 6, cause: "ability", by: "甲" } },
    { type: "revealed", seq: 4, visibility: "public", data: { player: "丙" } },
    { type: "heal", seq: 4, visibility: "public", data: { player: "丙", amount: 13, after: 0, cause: "ability", by: "丙" } },
  ] });
  await check({ live: 4, seq: 3, event: roll, held: true, results: [{ data: { player: "乙", amount: 1 } }], players: healed });
  expect((await read()).log.join("")).not.toContain("琪露诺");
  await next();
  await check({ seq: 4, event: { type: "damage", data: { amount: 11, d6: 6 } }, held: true });
  expect((await read()).players[2]).toMatchObject({ damage: 13, alive: true, role: null });
  await next();
  await check({ event: { type: "revealed" }, hits: [] });
  expect((await read()).players[2]).toMatchObject({ damage: 13, alive: true, role });
  await next();
  await check({ event: { type: "heal" }, players: saved, hits: [{ data: { amount: 13 } }] });
});

test("移动在落位拍更新零号场所，后台收束并保留同序号新询问", async ({ page }) => {
  const { read, check, send, next } = await mount(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const moved = players.map(p => p.id === "乙" ? { ...p, slot: 0 } : p);
  const move = { type: "move", seq: 2, visibility: "public", data: { player: "乙", from_slot: 1, to_slot: 0 } };
  const state = { ...start.state, players: moved, board: { ...start.state.board,
    places: start.state.board.places.map((p, i) => ({ ...p, players: i === 0 ? ["甲", "乙"] : i === 1 ? [] : ["丙"] })),
  } };
  send({ ...start, seq: 2, state, events: [{ ...roll, data: { cause: "move", player: "乙", d6: 6 } }, move] });
  await check({ event: { type: "dice_rolled" }, players, board: start.state.board.places });
  const duration = (await read()).duration;
  expect(duration).toBeLessThan(400);
  await page.clock.runFor(duration + 150);
  await check({ event: move, players: moved, board: state.board.places });
  send({ ...start, seq: 2, state, pending: response, legal_actions: [{ type: "pass", prompt_id: "ask" }] });
  await check({ busy: true, legal: [] });
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await check({ key: "", busy: false, pending: "choose_dice", legal: [{ type: "pass" }] });
  await next("stale");
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await check({ key: "", event: null, players: moved });
});

test("抽牌一拍更新牌堆、牌面、记忆与手牌，停住或过期的回调不越拍", async ({ page }) => {
  const { read, check, send, next } = await mount(page);
  const card = { id: "kleinji_a2", text: "私有牌" };
  const record = { seq: 2, card_id: card.id, direction: "drawn", held: true, text: card.text };
  const draw = { type: "klein_drawn", seq: 2, visibility: "private", to: ["甲"], data: { player: "甲", card, deck: "kleinji" } };
  const priv = { hand: [card], klein_memory: [record] };
  const state = (remaining: number) => ({ ...start.state, decks: { kleinji: { remaining, discard: 0, discard_visible: false } } });
  send({ ...start, seq: 2, state: state(9), private: priv, events: [roll, draw] });
  await check({ event: roll, log: [], hand: [], decks: start.state.decks, motionKey: null });
  const before = await read();
  expect(before.priv).toEqual({});
  expect(before.cards).toEqual({});
  await next("double");
  const first = { seq: 2, busy: true, cardEvents: [draw], hand: [card], priv, decks: state(9).decks };
  await check(first);
  const key = (await read()).motionKey;
  expect(key).toBeTruthy();

  const second = { id: "kleinji_a3", text: "下一张私有牌" };
  const secondDraw = { ...draw, seq: 3, data: { ...draw.data, card: second } };
  const both = { hand: [card, second], klein_memory: [...priv.klein_memory, { ...record, seq: 3, card_id: second.id, text: second.text }] };
  send({ ...start, seq: 3, state: state(8), private: both, events: [secondDraw] });
  send({ ...start, seq: 4, state: state(8), private: both, events: [
    { type: "klein_resolved", seq: 4, visibility: "public", data: { player: "乙", card_id: card.id, direction: "nothing" } },
  ] });
  await check({ live: 4 });
  await next("stale");
  await next("beat");
  await page.clock.runFor(60_000);
  const paused = await read();
  expect(paused).toMatchObject({ ...first, motionKey: key });
  expect(paused.cards).toEqual({ [card.id]: card.text });
  expect(paused.priv).toEqual(priv);
  await next("flight");
  await check({ seq: 3, cardEvents: [secondDraw], decks: state(8).decks, hand: both.hand, priv: both,
    cards: { [card.id]: card.text, [second.id]: second.text } });
  const secondKey = (await read()).motionKey;
  expect(secondKey).toBeTruthy();
  expect(secondKey).not.toBe(key);
  await next("stale");
  await check({ motionKey: secondKey, busy: true, seq: 3 });
  await next("flight");
  await check({ seq: 4, motionKey: null, event: { type: "klein_resolved", data: { player: "乙", direction: "nothing" } } });
  const view = await read();
  expect(view.event.data).not.toHaveProperty("card_id");
  expect(view.log.at(-1)).toBe("乙 宣言「什么都不会发生」");
  await next();
  await check({ busy: false, priv: both, motionKey: null, cardEvents: [] });
});

test("开局逐席落位，公开、退场和审判员先于全员结算", async ({ page }) => {
  const { read, check, send, next } = await mount(page, { ...start, state: { ...start.state, phase: "waiting" } });
  const opening = { type: "game_started", seq: 2, visibility: "public" };
  const setup = players.flatMap(p => [
    { ...roll, data: { player: p.id, cause: "setup", d4: 1, d6: p.seat + 1 } },
    { ...opening, type: "move", data: { player: p.id, cause: "setup", to_slot: p.slot } },
  ]);
  send({ ...start, seq: 2, events: [opening, ...setup, { ...opening, type: "turn_started", data: { player: "甲", round: 3 } }] });
  await check({ event: opening, turn: "", board: players.map(() => ({ players: [] })) });
  for (const player of players) {
    await next();
    await check({ event: { type: "dice_rolled" }, turn: player.id });
    expect((await read()).players[player.seat].slot).toBe(-1);
    await next();
    await check({ event: { type: "move" }, turn: player.id });
    expect((await read()).board[player.seat].players).toEqual([player.id]);
  }
  await next();
  await check({ event: { type: "turn_started" }, board: start.state.board.places, turn: "甲" });
  await next();
  await check({ busy: false });
  const result = { winners: [{ player: "甲", camp: "jiki" }], reason: "boss_all_dead" };
  const roster = players.map(p => ({ ...p, revealed: true, alive: p.id !== "乙", is_judge: p.id === "乙",
    role: { id: p.id, name: `${p.id}的身份`, camp: "jiki" }, damage: p.id === "乙" ? 13 : p.damage }));
  const publicEvent = { seq: 3, visibility: "public" };
  send({ ...start, seq: 3, state: { ...start.state, result, phase: "finished", players: roster }, events: [
    { ...publicEvent, type: "damage", data: { player: "乙", by: "甲", after: 13 } },
    { ...publicEvent, type: "died", data: { player: "乙", by: "甲" } },
    { ...publicEvent, type: "judge_check", data: { judge: "乙" } },
    { ...publicEvent, type: "game_over", data: result },
  ] });
  await check({ event: { type: "damage" }, result: null });
  expect((await read()).players[1]).toMatchObject({ alive: true, role: null, damage: 13 });
  await next();
  await check({ event: { type: "died" }, result: null, players: [{ role: null }, { alive: false, is_judge: false }, { role: null }] });
  expect((await read()).board[1].players).toEqual([]);
  await next();
  await check({ event: { type: "judge_check" }, result: null });
  expect((await read()).log.at(-1)).toBe("乙 成为审判员");
  await next();
  await check({ busy: false, result, players: roster });
});

test("退场同时弃置扩展御柱与火鸟，飞牌期间守矢弃牌数量和顺序准确", async ({ page }) => {
  const cards = ["expanded_onbashira", "moriya_phoenix"];
  const before = players.map(p => p.id === "乙" ? { ...p, alive: false, equipment: cards } : p);
  const moriya = { remaining: 8, discard: 0, discard_visible: true };
  const { send, check } = await mount(page, {
    ...start, state: { ...start.state, players: before, decks: { moriya } },
  });
  const discarded = { ...moriya, discard: 2, discard_cards: cards };
  send({ ...start, seq: 2,
    state: { ...start.state, players: before.map(p => ({ ...p, equipment: [] })), decks: { moriya: discarded } },
    events: [{ type: "loot", seq: 2, visibility: "public", data: { player: "乙", cards } }],
  });
  await check({ busy: true, decks: { moriya: discarded }, cardEvents: [{ type: "loot" }] });
});

test("私有出示不翻转公共身份，装备夺取与宣言按授权逐拍入账", async ({ page }) => {
  const before = players.map(p => p.id === "乙" ? { ...p, equipment: ["hakurei_sake"] } : p);
  const entry = { seq: 1, card_id: "kleinji_a2", text: "白牌", direction: "drawn", held: false };
  const { read, check, send, next } = await mount(page, {
    ...start, state: { ...start.state, players: before }, private: { klein_memory: [entry] },
  });
  const judgment = { seq: 2, giver: "甲", receiver: "乙", declaration: "obey" as const };
  const priv = { klein_memory: [{ ...entry, judgment }] };
  const after = players.map(p => p.id === "甲" ? { ...p, equipment: ["hakurei_sake"] } : p);
  const equipment = { seq: 2, visibility: "public" };
  send({ ...start, seq: 2, private: priv, state: { ...start.state, players: after }, events: [
    { type: "revealed", seq: 2, visibility: "private", to: ["甲", "乙"], data: { player: "乙", role: "cirno" } },
    { ...equipment, type: "klein_resolved", data: { player: "乙", card_id: entry.card_id, direction: "obey" } },
    { ...equipment, type: "equipment_lost", data: { player: "乙", card_id: "hakurei_sake" } },
    { ...equipment, type: "equipment_gained", data: { player: "甲", card_id: "hakurei_sake" } },
  ] });
  await check({ event: { type: "revealed" }, players: before });
  expect((await read()).priv.klein_memory).toEqual([entry]);
  await next();
  await check({ event: { type: "klein_resolved", data: { giver: "甲", player: "乙" } }, priv, players: before });
  await next();
  await check({ event: null, players: before });
  await next("flight");
  await check({ event: null, players: after, busy: true });
  await next("flight");
  await check({ busy: false, players: after, priv });
});
