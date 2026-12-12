import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";

import type { Room, StateMessage } from "../../src/types.ts";

type DrawWindow = typeof window & { drawDuplicate: () => void };

function pauseCardFlights() {
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (...args) {
    const animation = animate.apply(this, args);
    if ((this as HTMLElement).dataset.cardFlight) { animation.pause(); animation.currentTime = 0; }
    return animation;
  };
}

async function mountDuplicateDraw(page: Page) {
  await page.addInitScript(pauseCardFlights);
  await page.route("**/src/main.tsx*", (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.goto("/");
  await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const [{ default: React }, { default: { createRoot } }, { HandFan }, { DeckRow }, { CardMotionLayer }] =
      await Promise.all([
        load("/node_modules/.vite/deps/react.js"), load("/node_modules/.vite/deps/react-dom_client.js"),
        load("/src/player-hud.tsx"), load("/src/table.tsx"), load("/src/card-motion.tsx"), load("/src/styles.css"),
        load("/src/table-layout.css"),
      ]);
    const root = createRoot(document.getElementById("root")!);
    const me = "p-one";
    const duplicate = { id: "kleinji_a2", text: "A2" };
    const original = [duplicate, { id: "kleinji_a3", text: "A3" }];
    const decks = { kleinji: { remaining: 10, discard: 0, discard_visible: false } };
    const state = { players: [{ id: me, equipment: [] }], decks };
    const draw = { seq: 10, type: "klein_drawn", visibility: "private", to: [me], data: { player: me, deck: "kleinji", card: duplicate } };
    const noop = () => {};
    const render = (drawing: boolean) => root.render(React.createElement("div", { className: "app is-playing" },
      React.createElement("header", { className: "masthead" }),
      React.createElement("main", { className: "table-layout" }, React.createElement("section", { className: "table-stage" },
        React.createElement(DeckRow, { decks, payloads: new Map(), onDragStart: noop, onArm: noop, onDiscard: noop }),
        React.createElement(HandFan, {
          me, equipmentCards: [], equipmentPayloads: new Map(), activeProtection: false, handDrags: new Map(),
          handCards: drawing ? [...original, duplicate] : original, pendingCard: null, pendingInHand: false, handPayload: null,
          playActions: new Map(), pending: null, onRespond: noop, onAction: noop, onDragStart: noop, labelOf: (id: string) => id,
        }),
      )),
      React.createElement(CardMotionLayer, {
        events: drawing ? [draw] : [], state, me, sceneKey: drawing ? "duplicate-draw" : null,
        onComplete: noop,
      }),
    ));
    render(false);
    (window as DrawWindow).drawDuplicate = () => render(true);
  });
  await page.locator(".player-hand-fan").evaluate(async (fan) => {
    await Promise.allSettled(fan.getAnimations({ subtree: true }).map((animation) => animation.finished));
  });
}

for (const ending of ["finish", "cancel"] as const) {
  test(`同 ID 新牌飞到末槽，${ending} 后恢复两份手牌`, async ({ page }) => {
    await mountDuplicateDraw(page);
    const cards = page.locator(".hand-card");
    await expect(cards).toHaveCount(2);
    const origin = await page.locator('.deck[data-deck="kleinji"] .card-back-art').boundingBox();
    expect(origin).not.toBeNull();
    await page.evaluate(() => (window as DrawWindow).drawDuplicate());
    const flight = page.locator('[data-card-flight="kleinji_a2"]');

    const plane = await flight.elementHandle();
    const positions = await plane!.evaluate((node) => {
      const animation = node.getAnimations()[0]!;
      const rect = (el: Element) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return { x, y, width, height };
      };
      animation.currentTime = 0;
      const departure = rect(node);
      animation.currentTime = Number(animation.effect!.getTiming().duration);
      const landing = rect(node);
      animation.currentTime = Number(animation.effect!.getTiming().duration) / 2;
      const slots = [...document.querySelectorAll<HTMLElement>(".hand-card")];
      return {
        departure,
        ids: slots.map((slot) => slot.dataset.handCard),
        visible: slots.map((slot) => getComputedStyle(slot).visibility),
        landing, newest: rect(slots[2]!.querySelector("img")!),
        first: rect(slots[0]!.querySelector("img")!),
      };
    });
    expect(positions.ids).toEqual(["kleinji_a2", "kleinji_a3", "kleinji_a2"]);
    expect.soft(positions.visible).toEqual(["visible", "visible", "hidden"]);
    expect(Math.abs(positions.newest.x - positions.first.x)).toBeGreaterThan(10);
    for (const key of ["x", "y", "width", "height"] as const) {
      expect.soft(Math.abs(positions.departure[key] - origin![key]), `departure ${key}`).toBeLessThan(1);
      expect.soft(Math.abs(positions.landing[key] - positions.newest[key]), `landing ${key}`).toBeLessThan(1);
    }

    await expect(cards.last()).toHaveAttribute("data-card-landing", "");
    if (ending === "cancel") {
      await page.setViewportSize({ width: 390, height: 844 });
      // Seek the same paused plane to its new endpoint, then restore its progress.
      await expect.poll(() => plane!.evaluate((node) => {
        const animation = node.getAnimations()[0]!;
        const time = animation.currentTime;
        animation.currentTime = Number(animation.effect!.getTiming().duration);
        const end = node.getBoundingClientRect();
        animation.currentTime = time;
        const target = document.querySelector(".hand-card[data-card-landing] img")!.getBoundingClientRect();
        return Math.max(...(["x", "y", "width", "height"] as const).map(key => Math.abs(end[key] - target[key])));
      })).toBeLessThan(1);
    }
    await plane!.evaluate((node, method) => node.getAnimations()[0]![method](), ending);
    await expect(flight).toHaveCount(0);
    await expect(page.locator("[data-card-landing]")).toHaveCount(0);
    await expect(cards).toHaveCount(3);
    await expect(page.locator('[data-hand-card="kleinji_a2"]')).toHaveCount(2);
    for (const slot of await cards.all()) await expect(slot).toBeVisible();
  });
}

// Feed the real App one initial snapshot and one live draw through its normal transport.
test("减少动态时第二份 a2 直接入手，查看他人不改变手牌顺序", async ({ page }) => {
  const me = "p-one";
  const roomId = "r-order";
  const original = ["kleinji_a2", "kleinji_a3"].map((id) => ({ id, text: id }));
  const players = [me, "p-two", "p-three"].map((id, seat) => ({
    id, seat, name: id, slot: 0, alive: true, revealed: false, role: null, damage: 0, equipment: [], is_judge: false,
  }));
  const initial: StateMessage = {
    type: "state", seq: 9, pending: null, private: { hand: original }, legal_actions: [],
    state: {
      phase: "running", mode: "basic", round: 1, result: null, players,
      turn: { player: me, step: "area", extra_turns: 0 }, board: { places: [], ranges: [] },
      decks: { kleinji: { remaining: 10, discard: 0, discard_visible: false } },
    },
  };
  const started = "2026-01-01T00:00:00Z";
  const room: Room = {
    room_id: roomId, game_id: "g-order", name: "手牌顺序", phase: "running", host_player_id: me,
    max_players: 3, is_public: false, created_at: started, started_at: started, finished_at: null, turn_player: me,
    players: players.map(({ id, name, seat }) => ({ player_id: id, name, seat, ready: true, online: true })),
    ruleset: { mode: "basic", abilities: false, reveal_condition: false, short_time: false, no_deck_refill: false, hime_kome_adjust: false },
  };
  await page.addInitScript(({ me, roomId }) => {
    sessionStorage.setItem("touranki.session", JSON.stringify({ player_id: me, token: "fixture", name: me }));
    sessionStorage.setItem("touranki.room", JSON.stringify(roomId));
  }, { me, roomId });
  await page.route(`**/rooms/${roomId}/state?**`, (route) => route.fulfill({ json: { ok: true, data: { ...initial, room } } }));
  let client: WebSocketRoute | undefined;
  await page.routeWebSocket("**/api/v1/ws", (socket) => socket.onMessage((message) => {
    if (JSON.parse(message.toString()).type === "auth") {
      client = socket;
      socket.send(JSON.stringify({ type: "welcome", player_id: me }));
    }
  }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const cards = page.locator(".hand-card");
  const order = () => cards.evaluateAll((slots) => slots.map((slot) => slot.getAttribute("data-hand-card")));
  const existingOrder = original.map((card) => card.id);
  await expect.poll(order).toEqual(existingOrder);
  await expect.poll(() => Boolean(client)).toBe(true);
  await page.locator('.player-panel[data-player-id="p-two"] .player-seal').click();
  await expect(page.locator(".player-drawer.is-open")).toBeVisible();
  await page.clock.install({ time: new Date("2026-02-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-02-01T00:00:10Z"));
  const duplicate = original[0]!;
  client!.send(JSON.stringify({
    ...initial, seq: 10, private: { hand: [...original, duplicate] },
    state: { ...initial.state, decks: { kleinji: { remaining: 9, discard: 0, discard_visible: false } } },
    events: [{ seq: 10, type: "klein_drawn", visibility: "private", to: [me], data: { player: me, deck: "kleinji", card: duplicate } }],
  } satisfies StateMessage));
  await expect.poll(order).toEqual([...existingOrder, duplicate.id]);
  await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
  await expect(cards.last()).toBeVisible();
  await expect(page.locator("[data-card-flight], [data-card-landing]")).toHaveCount(0);
});

for (const kind of ["received", "direct"] as const) {
  test(`同名${kind}临时牌往返不借用旧持牌`, async ({ page }) => {
    const me = "p-one", other = "p-two", roomId = `r-transient-${kind}`;
    const card = { id: "kleinji_a2", text: "A2" };
    const original = [card, { id: "kleinji_a3", text: "A3" }];
    const players = [me, other, "p-three"].map((id, seat) => ({
      id, seat, name: id, slot: 0, alive: true, revealed: false, role: null, damage: 0, equipment: [], is_judge: false,
    }));
    const memory = [{ seq: 1, direction: "drawn" as const, card_id: card.id, text: "old held", held: true }];
    const initial: StateMessage = {
      type: "state", seq: 9, pending: null, private: { hand: original, klein_memory: memory }, legal_actions: [],
      state: {
        phase: "running", mode: "basic", round: 1, result: null, players,
        turn: { player: me, step: "move", extra_turns: 0 }, board: { places: [], ranges: [] },
        decks: { kleinji: { remaining: 10, discard: 0, discard_visible: false } },
      },
    };
    const room: Room = {
      room_id: roomId, game_id: roomId, name: "同名临时牌", phase: "running", host_player_id: me,
      max_players: 3, is_public: false, created_at: "", started_at: "", finished_at: null, turn_player: me,
      players: players.map(({ id, name, seat }) => ({ player_id: id, name, seat, ready: true, online: true })),
      ruleset: { mode: "basic", abilities: false, reveal_condition: false, short_time: false, no_deck_refill: false, hime_kome_adjust: false },
    };
    await page.addInitScript(pauseCardFlights);
    await page.addInitScript(({ me, roomId }) => {
      sessionStorage.setItem("touranki.session", JSON.stringify({ player_id: me, token: "fixture", name: me }));
      sessionStorage.setItem("touranki.room", JSON.stringify(roomId));
    }, { me, roomId });
    let current = initial;
    await page.route(`**/rooms/${roomId}/state?**`, (route) => route.fulfill({ json: { ok: true, data: { ...current, room } } }));
    let client: WebSocketRoute | undefined;
    await page.routeWebSocket("**/api/v1/ws", (socket) => socket.onMessage((message) => {
      if (JSON.parse(message.toString()).type === "auth") {
        client = socket;
        socket.send(JSON.stringify({ type: "welcome", player_id: me }));
      }
    }));
    await page.goto("/");
    const held = page.locator('.hand-card[data-hand-card="kleinji_a2"]');
    const transient = page.locator(`[data-transient-card="${card.id}"][data-card-owner="${me}"]`);
    const flight = page.locator('[data-card-flight="kleinji_a2"]');
    const hand = () => page.locator(".hand-card").evaluateAll(nodes => nodes.map(node => node.getAttribute("data-hand-card")));
    const heldIds = original.map(entry => entry.id);
    await expect.poll(hand).toEqual(heldIds);
    await expect.poll(() => Boolean(client)).toBe(true);
    const deck = kind === "direct" ? await page.locator('.deck[data-deck="kleinji"] .card-back-art').boundingBox() : null;
    const pending = kind === "received" ? {
      prompt_id: "pr-10", player: me, kind: "klein_resolve",
      text: "收到的牌", options: [{ value: "nothing", label: "什么都不会发生" }], allow_pass: false,
      private_info: { card, held: false },
    } : null;
    current = {
      ...initial, seq: 10, pending, waiting_for: pending ? me : other,
      legal_actions: pending ? [{ type: "respond", prompt_id: pending.prompt_id, value: "nothing" }] : [],
      state: pending ? initial.state : { ...initial.state, decks: { kleinji: { remaining: 9, discard: 0, discard_visible: false } } },
      private: { hand: original, klein_memory: [...memory, {
        seq: 10, direction: kind === "received" ? "received" : "drawn", card_id: card.id, text: "new transient",
        ...(kind === "direct" ? { held: false } : {}),
      }] },
    };
    client!.send(JSON.stringify({ ...current, events: kind === "received"
      ? [{ seq: 10, type: "klein_given", visibility: "private", to: [me, other], data: { player: other, target: me, card } }]
      : [
        { seq: 10, type: "klein_drawn", visibility: "private", to: [me], data: { player: me, deck: "kleinji", card } },
        { seq: 10, type: "klein_given", visibility: "private", to: [me, other], data: { player: me, target: other, card } },
      ],
    } satisfies StateMessage));
    await expect(flight).toHaveCount(1);
    await expect(transient).toHaveAttribute("data-card-landing", "");
    await expect(transient).toBeHidden();
    await expect(transient).not.toHaveAttribute("data-hand-card");
    await expect(held).toBeVisible();
    expect(await hand()).toEqual(heldIds);
    const arriving = await flight.elementHandle();
    const landing = await arriving!.evaluate((node) => {
      const animation = node.getAnimations()[0]!;
      const box = (element: Element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y, width, height };
      };
      const start = box(node);
      animation.currentTime = Number(animation.effect!.getTiming().duration);
      return { start, flight: box(node), target: box(document.querySelector('[data-transient-card="kleinji_a2"] img')!) };
    });
    for (const key of ["x", "y", "width", "height"] as const) {
      if (kind === "direct") expect(Math.abs(landing.start[key] - deck![key]), `deck ${key}`).toBeLessThan(1);
      expect(Math.abs(landing.flight[key] - landing.target[key]), `landing ${key}`).toBeLessThan(1);
    }
    let departure = landing.target;
    await arriving!.evaluate((node) => node.getAnimations()[0]!.finish());
    await expect.poll(() => arriving!.evaluate((node) => node.isConnected)).toBe(false);
    if (kind === "received") {
      await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
      // Reload must reconstruct the temporary instance without replaying history.
      client = undefined;
      await page.reload();
      await expect(transient).toBeVisible();
      await expect(held).toBeVisible();
      await expect(flight).toHaveCount(0);
      expect(await hand()).toEqual(heldIds);
      await expect.poll(() => Boolean(client)).toBe(true);
      departure = (await transient.locator("img").boundingBox())!;
      current = { ...current, seq: 11, pending: null, waiting_for: "", legal_actions: [] };
      client!.send(JSON.stringify({ ...current, events: [
        { seq: 11, type: "klein_resolved", visibility: "public", data: { player: me, card_id: card.id, direction: "nothing" } },
      ] } satisfies StateMessage));
    }
    await expect(flight).toHaveCount(1);
    const origin = await flight.boundingBox();
    expect(origin).not.toBeNull();
    for (const key of ["x", "y", "width", "height"] as const) expect(Math.abs(origin![key] - departure[key])).toBeLessThan(1);
    await expect(held).toBeVisible();
    expect(await hand()).toEqual(heldIds);
    await flight.evaluate((node) => node.getAnimations()[0]!.finish());
    await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
    await expect(transient).toHaveCount(0);
    await expect(page.locator("[data-card-landing], .player-hand-fan .inspector-record-card")).toHaveCount(0);
    expect(await hand()).toEqual(heldIds);
    await expect(held).toBeVisible();
  });
}
