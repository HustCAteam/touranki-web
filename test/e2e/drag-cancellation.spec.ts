import { expect, test, type APIRequestContext, type Page, type WebSocketRoute } from "@playwright/test";
import type { RoomStateData } from "../../src/api.ts";
import type { LegalAction, Room, Session, StateMessage } from "../../src/types.ts";

async function prepareTargetPrompt(request: APIRequestContext) {
  const api = async <T>(path: string, token?: string, data?: unknown): Promise<T> => {
    const response = await request.fetch(`/api/v1${path}`, {
      method: data === undefined ? "GET" : "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      ...(data === undefined ? {} : { data }),
    });
    const envelope = await response.json();
    expect(envelope.ok).toBe(true);
    return envelope.data as T;
  };
  const sessions: Session[] = [];
  for (const name of ["拖动甲", "拖动乙", "拖动丙"]) sessions.push(await api<Session>("/sessions", undefined, { name }));
  const host = sessions[0]!;
  const room = await api<Room>("/rooms", host.token, { name: "取消旧拖动", max_players: 3, seed: 466, ruleset: { mode: "basic" } });
  for (const session of sessions.slice(1)) await api(`/rooms/${room.room_id}/join`, session.token, {});
  for (const session of sessions) await api(`/rooms/${room.room_id}/ready`, session.token, { ready: true });
  await api(`/rooms/${room.room_id}/start`, host.token, {});
  const state = () => api<RoomStateData>(`/rooms/${room.room_id}/state`, host.token);
  const url = (process.env.TOURANKI_SERVER_URL ?? "http://127.0.0.1:8080").replace(/^http/, "ws");
  const socket = new WebSocket(`${url}/api/v1/ws`);
  let requestId = 0;
  const waiting = new Map<string, (value: { ok: boolean }) => void>();
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("error", reject, { once: true });
    socket.addEventListener("open", () => socket.send(JSON.stringify({ type: "auth", token: host.token })), { once: true });
    socket.addEventListener("message", ({ data }) => {
      const message = JSON.parse(String(data));
      if (message.type === "welcome") resolve();
      if (message.type === "response") waiting.get(message.request_id)?.(message);
    });
  });
  const send = async (action: LegalAction | undefined) => {
    expect(action).toBeDefined();
    const id = `setup-${++requestId}`;
    const response = new Promise<{ ok: boolean }>((resolve) => waiting.set(id, resolve));
    socket.send(JSON.stringify({ type: "action", request_id: id, action }));
    expect((await response).ok).toBe(true);
    waiting.delete(id);
  };
  try {
    let view = await state();
    await send(view.legal_actions.find((action) => action.type === "move"));
    view = await state();
    await send(view.legal_actions.find((action) => action.type === "area" && action.place === "kleinji"));
    view = await state();
    await send(view.legal_actions.find((action) => action.type === "play_card"));
    view = await state();
    expect(view.pending?.kind).toBe("choose_player");
    const action = view.legal_actions.find((action) => action.type === "respond")!;
    return { host, room, state, action, initial: view };
  } finally {
    socket.close();
  }
}

async function holdCardOverTarget(page: Page, targetId: string) {
  const source = page.locator(".hand-card").first();
  await source.focus();
  await source.evaluate(async (node) => Promise.allSettled(node.getAnimations({ subtree: true }).map((animation) => animation.finished)));
  const card = await source.boundingBox();
  const target = await page.locator(`[data-drop="player:${targetId}"]`).first().boundingBox();
  expect(card).not.toBeNull();
  expect(target).not.toBeNull();
  await page.mouse.move(card!.x + card!.width / 2, card!.y + card!.height / 2);
  await page.mouse.down();
  await page.mouse.move(target!.x + target!.width / 2, target!.y + target!.height / 2, { steps: 5 });
  await expect(page.locator(".drag-ghost.is-active")).toHaveCount(1);
}

for (const interruption of ["busy", "revoke", "Escape", "pointercancel"] as const) {
  test(`拖动被 ${interruption} 中断后，松手不提交旧动作`, async ({ page, request }) => {
    const { host, room, state, action, initial } = await prepareTargetPrompt(request);
    const actions: unknown[] = [];
    page.on("websocket", (socket) => socket.on("framesent", ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === "action") actions.push(message.action);
    }));
    await page.addInitScript(({ session, roomId }) => {
      sessionStorage.setItem("touranki.session", JSON.stringify(session));
      sessionStorage.setItem("touranki.room", JSON.stringify(roomId));
    }, { session: host, roomId: room.room_id });
    if (interruption === "revoke") {
      await page.addInitScript(() => {
        window.WebSocket = class extends WebSocket {
          constructor(url: string | URL, protocols?: string | string[]) {
            super(url, protocols);
            if (String(url).includes("/api/v1/ws")) Object.assign(window, { gameSocket: this });
          }
        };
      });
    }
    await page.goto("/");
    await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
    await holdCardOverTarget(page, String(action.value));
    if (interruption === "busy") {
      // A real accepted response advances the authority while the pointer is held.
      await page.evaluate(async (current) => {
        // The active Vite import can carry an HMR revision. A bare second
        // import would create an unrelated, disconnected table.
        const path = performance.getEntriesByType("resource").find(entry => new URL(entry.name).pathname === "/src/store.ts")!.name;
        const { table } = await import(/* @vite-ignore */ path);
        if (!table.send(current)) throw new Error("Current action was not submitted");
      }, action);
      await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "true");
    } else if (interruption === "revoke") {
      // Revoke and regrant within a single task, at exactly the same seq.
      // Comparing just the latest rendered legal list cannot detect this.
      await page.evaluate(({ seq, state, private: priv, pending, waiting_for, legal_actions }) => {
        const { gameSocket } = window as Window & { gameSocket?: WebSocket };
        if (!gameSocket) throw new Error("No game socket");
        for (const legal of [[], legal_actions]) {
          const data = JSON.stringify({ type: "state", seq, state, private: priv, pending, waiting_for, legal_actions: legal, events: [] });
          gameSocket.dispatchEvent(new MessageEvent("message", { data }));
        }
      }, initial);
    } else if (interruption === "Escape") {
      await page.keyboard.press("Escape");
    } else {
      await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1, bubbles: true })));
    }
    await expect(page.locator(".drag-ghost")).toHaveCount(0);
    await page.mouse.up();
    await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
    const after = await state();
    expect(actions).toHaveLength(interruption === "busy" ? 1 : 0);
    expect(after.seq).toBe(initial.seq + (interruption === "busy" ? 1 : 0));
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.locator(".is-drag-source")).toHaveCount(0);
    if (interruption !== "busy") {
      // Cancellation must leave a fresh, valid drag usable.
      await holdCardOverTarget(page, String(action.value));
      await page.mouse.up();
      await expect.poll(async () => (await state()).seq).toBe(initial.seq + 1);
      expect(actions).toEqual([action]);
    }
  });
}

test.describe("直接拖出手牌", () => {
  const other = { id: "kleinji_a1", text: "甲" };
  const card = { id: "kleinji_a2", text: "乙" };
  const play = { type: "play_card", card: card.id, extension: { flags: [0, false] } };
  const players = ["me", "a", "b", "out"].map((id, seat) => ({
    id, name: id, seat, alive: id !== "out", slot: id === "b" ? 1 : 0, damage: 0,
    revealed: false, role: null, equipment: [], is_judge: false,
  }));
  const initial: StateMessage = {
    type: "state", seq: 1, pending: null, private: { hand: [other, card] },
    legal_actions: [{ type: "play_card", card: other.id }, play],
    state: {
      phase: "running", mode: "basic", round: 2, players, result: null, decks: {},
      turn: { player: "me", step: "move", extra_turns: 0 },
      board: { ranges: [[0, 1]], places: [
        { slot: 0, place: "kleinji", name: "命莲寺", numbers: [2, 3], players: ["me", "a"] },
        { slot: 1, place: "moriya", name: "守矢神社", numbers: [8], players: ["b"] },
      ] },
    },
  };
  const pending = {
    prompt_id: "give", player: "me", kind: "choose_player", text: "选择收卡者", allow_pass: false,
    private_info: { card, held: true }, options: ["a", "b"].map(value => ({ value, label: `交给 ${value}` })),
  };
  const first = { type: "respond", prompt_id: "give", value: "a", extension: { seat: 1 } };
  const chosen = { ...first, value: "b", extension: { seat: 2 } };
  const expired = { ...chosen, prompt_id: "old" };
  const prompt: StateMessage = { ...initial, seq: 2, waiting_for: "me", pending, legal_actions: [first, expired, chosen] };
  const source = `.hand-card[data-hand-card="${card.id}"]`;
  const seal = (id: string) => `.player-panel[data-player-id="${id}"] .player-seal`;

  // No focus, click, drawer open or auto-scroll before pressing the painted card.
  const center = (page: Page, selector: string) => page.locator(selector).evaluate(node => {
    const r = node.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });

  async function mount(page: Page) {
    const room = {
      room_id: "r-drop", game_id: "g-drop", phase: "running", name: "递牌", max_players: players.length,
      host_player_id: "me", ruleset: { mode: "basic" },
      players: players.map(({ id, name, seat }) => ({ player_id: id, name, seat, ready: true, online: true })),
    };
    let channel: WebSocketRoute;
    const actions: LegalAction[] = [];
    await page.route("**/rooms/r-drop/state?**", route => route.fulfill({ json: { ok: true, data: { room, ...initial } } }));
    await page.routeWebSocket("**/api/v1/ws", socket => {
      channel = socket;
      socket.onMessage(raw => {
        const message = JSON.parse(raw.toString());
        if (message.type === "auth") socket.send(JSON.stringify({ type: "welcome", player_id: "me" }));
        if (message.type === "action") {
          actions.push(message.action);
          socket.send(JSON.stringify({ type: "response", request_id: message.request_id, ok: true, error: null }));
        }
      });
    });
    await page.addInitScript(() => {
      sessionStorage.setItem("touranki.session", JSON.stringify({ player_id: "me", name: "me", token: "test" }));
      sessionStorage.setItem("touranki.room", JSON.stringify("r-drop"));
    });
    await page.goto("/");
    const table = page.locator(".table-layout");
    await expect(table).toHaveAttribute("aria-busy", "false");
    await expect(page.locator('.hand-zone-handle[aria-expanded="true"]')).toHaveCount(0);
    const hold = async (selector: string) => {
      const start = await center(page, source);
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x, start.y - 32);
      await expect(page.locator(".drag-ghost.is-active img")).toHaveAttribute("src", `/cards/${card.id}.webp`);
      const end = await center(page, selector);
      await page.mouse.move(end.x, end.y, { steps: 4 });
      expect(actions).toEqual([]);
    };
    const drop = async (selector: string) => {
      await hold(selector);
      await page.mouse.up();
      await expect.poll(() => actions).toEqual([play]);
      await expect(table).toHaveAttribute("aria-busy", "true");
    };
    return { actions, table, hold, drop, emit: (view: StateMessage) => channel.send(JSON.stringify(view)) };
  }

  test("桌心只打出原牌，收卡者仍须亲自选定", async ({ page }) => {
    const wire = await mount(page);
    await wire.drop('[data-drop="table"]');
    wire.emit(prompt);
    await expect(page.locator(".player-panel.is-targetable")).toHaveCount(2);
    expect(wire.actions).toEqual([play]);
    await page.locator(seal("b")).click();
    await expect.poll(() => wire.actions).toEqual([play, chosen]);
  });

  test("无效落点、本人、退场、取消和同序号撤权后松手均不出牌；新拖动只交给指定座席", async ({ page }) => {
    const wire = await mount(page);
    const ghost = page.locator(".drag-ghost");
    for (const target of [".table-status", seal("me"), seal("out"), seal("b")]) {
      await wire.hold(target);
      if (target === seal("b")) {
        await page.keyboard.press("Escape");
        await expect(ghost).toHaveCount(0);
      }
      await page.mouse.up();
      await expect(ghost).toHaveCount(0);
      expect(wire.actions).toEqual([]);
    }
    await wire.hold(seal("b"));
    wire.emit({ ...initial, legal_actions: [] });
    await expect(ghost).toHaveCount(0);
    await expect(page.locator(".waiting-text")).toBeVisible();
    wire.emit(initial);
    await expect(page.locator(".waiting-text")).toHaveCount(0);
    await page.mouse.up();
    expect(wire.actions).toEqual([]);

    await wire.drop(seal("b"));
    wire.emit(prompt);
    await expect.poll(() => wire.actions).toEqual([play, chosen]);
    // A fresh opportunity to answer the same question must not reuse the drop.
    wire.emit({ ...prompt, seq: 3 });
    await expect(page.locator(".player-panel.is-targetable")).toHaveCount(2);
    await page.locator(seal("a")).click();
    await expect.poll(() => wire.actions).toEqual([play, chosen, first]);
  });

  for (const [reason, change] of [
    ["换牌", { pending: { ...pending, private_info: { card: other, held: true } } }],
    ["同名临时牌", { pending: { ...pending, private_info: { card, held: false } } }],
    ["换人", { waiting_for: "a", pending: { ...pending, player: "a" } }],
    ["移除目标选项", { pending: { ...pending, options: pending.options.slice(0, 1) } }],
    ["撤回目标授权", { legal_actions: [first, expired] }],
  ] satisfies [string, Partial<StateMessage>][]) {
    test(`${reason}后不代选收卡者，同序号恢复授权也不补发`, async ({ page }) => {
      const wire = await mount(page);
      await wire.drop(seal("b"));
      wire.emit({ ...prompt, ...change });
      await expect(wire.table).toHaveAttribute("aria-busy", "false");
      expect(wire.actions).toEqual([play]);
      wire.emit({ ...prompt, pending: { ...pending, text: "重新选择收卡者" } });
      await expect(page.locator(".status-guidance")).toHaveText("重新选择收卡者");
      expect(wire.actions).toEqual([play]);
      await page.locator(seal("a")).click();
      await expect.poll(() => wire.actions).toEqual([play, first]);
    });
  }

  test.describe("竖屏触控", () => {
    test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

    test("手指直接把第二张牌拖到棋子，不靠点击或预先展开", async ({ page }) => {
      const wire = await mount(page);
      const touch = await page.context().newCDPSession(page);
      const start = await center(page, source);
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: start.x, y: start.y - 32 }] });
      await expect(page.locator(".drag-ghost.is-active img")).toHaveAttribute("src", `/cards/${card.id}.webp`);
      const end = await center(page, '.player-piece[data-player-id="b"]');
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [end] });
      expect(wire.actions).toEqual([]);
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect.poll(() => wire.actions).toEqual([play]);
      wire.emit(prompt);
      await expect.poll(() => wire.actions).toEqual([play, chosen]);
    });
  });
});

test.describe("物件输入", () => {
  test.beforeEach(async ({ page }) => {
    await page.route(/\/src\/main\.tsx(?:\?.*)?$/, (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
    await page.goto("/");
  });

  test("混合询问只接受当前选项与授权的交集，保留原件、身份与持有人", async ({ page }) => {
    const mapped = await page.evaluate(async () => {
      // This module must run in Vite's page, not the Node test process.
      const path = "/src/actions.tsx";
      const { buildDragSources, promptLegalAction, equipmentKey } = await import(/* @vite-ignore */ path);
      const state = {
        players: ["me", "a", "b"].map(id => ({ id, name: id, alive: true, equipment: id === "me" ? [] : ["item"] })),
        board: { ranges: [[0, 1]], places: [{ slot: 0, place: "hakurei" }] },
      };
      const respond = (value: unknown) => ({ type: "respond", prompt_id: "p", value, extra: { keep: 42 } });
      const prompt = (kind: string, ...values: unknown[]) => ({
        kind, player: "me", prompt_id: "p", options: values.map(value => ({ value, label: String(value) })),
      });
      const a = respond("a");
      const b = { ...respond("b"), prompt_id: "old" };
      const pending = { ...prompt("choose_player", "a", "b"), private_info: { card: { id: "kleinji_a2", text: "乙" }, held: true } };
      const reveal = { type: "reveal" };
      const legal = [a, b, respond("me"), reveal];
      const mixed = buildDragSources(state, legal, pending, "me");
      const place = respond(0);
      const places = buildDragSources(state, [place, respond(1)], prompt("choose_place", 0, 1), "me");
      const equip = { ...respond("item"), target: "b" };
      const chooseItem = prompt("choose_equipment", "item");
      const equipment = buildDragSources(state, [equip], chooseItem, "me").equipment;
      const unknownOwner = buildDragSources(state, [respond("item")], chooseItem, "me");
      const deck = respond("kleinji");
      const draw = buildDragSources(state, [deck], prompt("choose_deck", "kleinji"), "me");
      const option = respond({ x: 0, y: [false, "x"] });
      const extension = prompt("extension", { y: [false, "x"], x: 0 });
      const yes = respond(true);
      const no = respond(false);
      const reaction = { ...prompt("yes_no", true, false), context: { ability: "skill" } };
      const answer = buildDragSources(state, [yes, no], reaction, "me");
      const pass = { type: "pass", prompt_id: "p" };
      return {
        players: [...mixed.players.keys()],
        target: mixed.players.get("a")[0].action === a && mixed.prompt.actions.get("player:a") === a,
        reveal: mixed.role?.action === reveal,
        unauthorized: [promptLegalAction(legal, pending, "me"), promptLegalAction(legal, pending, "b"),
          promptLegalAction([pass], reaction, undefined)].filter(Boolean),
        places: [...places.places.keys()],
        slotZero: places.places.get(0)[0].action === place,
        owners: [...equipment.keys()],
        owned: equipment.get(equipmentKey("b", "item"))?.actions.get("player:me") === equip,
        ambiguous: unknownOwner.equipment.size === 0 && unknownOwner.table[0]?.action.value === "item",
        deck: draw.decks.get("kleinji")?.actions.get("player:me") === deck,
        extension: promptLegalAction([option], extension, extension.options[0]!.value) === option,
        skill: answer.abilities.get("skill")[0].action === yes && promptLegalAction([yes, no], reaction, false) === no,
      };
    });
    expect(mapped).toEqual({
      players: ["a"], target: true, reveal: true, unauthorized: [], places: [0], slotZero: true,
      owners: [expect.any(String)], owned: true, ambiguous: true, deck: true, extension: true, skill: true,
    });
  });

  test("键盘和拖动保留同目标的全部选项；轻触、滑动和失焦不重复提交", async ({ page }) => {
    await page.evaluate(async () => {
      // React and the drag store must share the page's browser module graph.
      const load = (path: string) => import(/* @vite-ignore */ path);
      const [{ default: React }, { default: { createRoot } }, drag, { buildDragSources }] = await Promise.all([
        load("/node_modules/.vite/deps/react.js"), load("/node_modules/.vite/deps/react-dom_client.js"),
        load("/src/drag.tsx"), load("/src/actions.tsx"), load("/src/styles.css"),
      ]);
      const ability = (target: string, option: string): LegalAction => ({ type: "ability", ability: "skill", params: { target, option } });
      const legal = [ability("a", "heal"), ability("a", "damage"), ability("b", "heal")];
      const payload = buildDragSources({}, legal, null, "me").abilityDrags.get("skill");
      const log: string[] = [];
      Object.assign(window, { log });
      const submit = (action: LegalAction) => log.push(`send:${legal.indexOf(action)}`);
      const choose = (actions: LegalAction[]) => log.push(`choose:${actions.map(action => legal.indexOf(action))}`);
      const h = React.createElement;
      const style = { width: 120, height: 80, touchAction: "pan-x" };
      const target = (id: string) => h("button", { style, key: id, "data-drop": `player:${id}`,
        onClick: () => drag.dropTap(`player:${id}`) }, id);
      createRoot(document.getElementById("root")).render(h("div", null,
        h("button", { style, onPointerDown: (event: PointerEvent) => drag.startDrag(event, payload, submit, choose),
          onClick: () => drag.armDrag(payload, submit, choose) }, "发动"),
        target("a"), target("b"), h(drag.DragGhost),
      ));
    });
    const source = page.getByRole("button", { name: "发动" });
    const target = (id: string) => page.locator(`[data-drop="player:${id}"]`);
    const armed = page.locator(".drag-ghost.is-armed");
    const active = page.locator(".drag-ghost.is-active");
    const log = () => page.evaluate(() => (window as Window & { log?: string[] }).log);
    await source.click();
    await expect(armed).toHaveCount(1);
    await target("a").press("Enter");
    expect(await log()).toEqual(["choose:0,1"]);
    await source.press("Enter");
    await expect(armed).toHaveCount(1);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await target("b").click();
    expect(await log()).toEqual(["choose:0,1"]);
    await source.press("Space");
    await target("b").click();
    expect(await log()).toEqual(["choose:0,1", "choose:2"]);

    const rect = (await source.boundingBox())!;
    const x = rect.x + 24, y = rect.y + 24;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 5, y);
    await expect(active).toHaveCount(0);
    await page.mouse.move(x + 6, y);
    await expect(active).toHaveCount(1);
    await target("a").hover();
    await page.mouse.up();
    await expect(active).toHaveCount(0);
    expect(await log()).toEqual(["choose:0,1", "choose:2", "choose:0,1"]);

    for (const [type, offset] of [["pointerdown", 0], ["pointermove", 45], ["pointerup", 120]] as const) {
      await source.dispatchEvent(type, { pointerId: 9, pointerType: "touch", isPrimary: true, button: 0, clientX: x + offset, clientY: y });
    }
    await expect(page.locator(".drag-ghost")).toHaveCount(0);
    expect(await log()).toEqual(["choose:0,1", "choose:2", "choose:0,1"]);
  });
});
