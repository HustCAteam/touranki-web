import { expect, test } from "@playwright/test";
import type { APIRequestContext } from "@playwright/test";
import type { Room, Session, StateMessage } from "../../src/types.ts";
import type { RoomStateData } from "../../src/api.ts";

type ObservedWindow = Window & { latest?: StateMessage; fastForward?: boolean };

function apiFor(request: APIRequestContext) {
  return async function api<T>(path: string, token?: string, data?: unknown): Promise<T> {
    const response = await request.fetch(`/api/v1${path}`, {
      method: data === undefined ? "GET" : "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      ...(data === undefined ? {} : { data }),
    });
    const envelope = await response.json();
    expect(envelope.ok).toBe(true);
    return envelope.data as T;
  };
}

test("快速连续动作按所属回合串行展示，下一位骰具等待前段结束", async ({ browser, request }) => {
  const api = apiFor(request);
  const players = await Promise.all(["串行甲", "串行乙", "串行丙"].map((name) => api<Session>("/sessions", undefined, { name })));
  const host = players[0]!;
  const room = await api<Room>("/rooms", host.token, {
    name: "快速回合演出", max_players: 3, is_public: false, seed: 55,
    ruleset: { mode: "basic", abilities: false, reveal_condition: false, short_time: false, no_deck_refill: false, hime_kome_adjust: false },
  });
  await Promise.all(players.slice(1).map((player) => api(`/rooms/${room.room_id}/join`, player.token, {})));
  await Promise.all(players.map((player) => api(`/rooms/${room.room_id}/ready`, player.token, { ready: true })));
  await api(`/rooms/${room.room_id}/start`, host.token, {});
  const initial = await api<RoomStateData>(`/rooms/${room.room_id}/state`, host.token);
  const seats = initial.state!.players;
  const actorIndex = seats.findIndex((player) => player.id === initial.state!.turn.player);
  const actor = players.find((player) => player.player_id === seats[actorIndex]!.id)!;
  const next = players.find((player) => player.player_id === seats[(actorIndex + 1) % seats.length]!.id)!;
  const contexts = await Promise.all([0, 1].map(() => browser.newContext()));
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const actorPage = pages[0]!;
  const observer = pages[1]!;
  for (const [index, page] of pages.entries()) {
    await page.addInitScript(({ session, roomId }) => {
      sessionStorage.setItem("touranki.session", JSON.stringify(session));
      sessionStorage.setItem("touranki.room", JSON.stringify(roomId));
      const NativeSocket = WebSocket;
      // Simulate a remote fast actor using real server-legal actions, not forged states/events.
      window.WebSocket = class extends NativeSocket {
        constructor(url: string | URL, protocols?: string | string[]) {
          super(url, protocols);
          this.addEventListener("message", ({ data }) => {
            const message = JSON.parse(data);
            if (message.type !== "state") return;
            const observed = window as ObservedWindow;
            observed.latest = message;
            if (!observed.fastForward) return;
            const action = (message as StateMessage).legal_actions.find((action) => action.type === "pass" || action.type === "end_turn");
            if (action) this.send(JSON.stringify({ type: "action", request_id: `fast-${message.seq}`, action }));
          });
        }
      };
    }, { session: index === 0 ? actor : next, roomId: room.room_id });
    await page.goto("/");
    await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
  }
  await expect(observer.locator(".sequence-dice.is-ready")).toHaveCount(0);
  // 先公开行动者，让观察者在后续演出期间也能查看已公开的他人角色牌。
  await actorPage.locator(".player-panel.is-me .player-seal").dblclick();
  const publicActor = observer.locator(`[data-player-id="${actor.player_id}"] .player-seal`);
  await expect(publicActor).toHaveClass(/is-revealed/);
  await expect(actorPage.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
  await expect(observer.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
  await actorPage.evaluate(() => { (window as ObservedWindow).fastForward = true; });
  await actorPage.getByRole("button", { name: "掷 D4 + D6 移动" }).click();
  await observer.waitForFunction((id) => (window as ObservedWindow).latest?.state.turn.player === id, next.player_id);
  // Authority has already handed over the turn, but the roll still belongs to the actor.
  await expect(observer.locator(".table-layout")).toHaveAttribute("data-turn-player", actor.player_id);
  await expect(observer.locator(".table-layout")).toHaveAttribute("aria-busy", "true");
  await expect(observer.locator(".sequence-dice .effect-player")).toHaveText(actor.name);
  await expect(observer.locator(".sequence-layer")).toHaveCount(1);
  await expect(observer.locator(".sequence-dice.is-ready")).toHaveCount(0);
  // 演出只锁住动作提交，不锁住说明查看。观察者仍可检查自己的角色、场所与符卡。
  await expect(observer.locator(".table-arena")).not.toHaveAttribute("inert", "");
  await expect(observer.locator(".table-console")).not.toHaveAttribute("inert", "");
  await observer.locator(".player-panel.is-me .player-seal").hover();
  await expect(observer.locator(".tip-stack.layout-card")).toBeVisible();
  await publicActor.hover();
  await expect(observer.locator(".tip-stack.layout-card .tip-art img")).toBeVisible();
  await observer.locator(".place-card").first().hover();
  await expect(observer.locator(".tip-stack")).toBeVisible();
  await observer.locator(".spell-card").first().hover();
  await expect(observer.locator(".tip-stack")).toBeVisible();
  await expect(observer.getByRole("button", { name: "掷 D4 + D6 移动" })).toBeVisible();
  await expect(observer.locator(".table-layout")).toHaveAttribute("data-turn-player", next.player_id);
  await expect(observer.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
  await expect(observer.locator(".sequence-dice.is-result")).toHaveCount(0);
  await expect(observer.locator(".effect-die").first()).toHaveCSS("animation-name", "none");
  for (const context of contexts) await context.close();
});

test("七点自选场所，地底蔷薇落空后留在手边，重连后仍须本人弃牌", async ({ browser, request }, info) => {
  const api = apiFor(request);
  const players = await Promise.all(["蔷薇甲", "蔷薇乙", "蔷薇丙"].map((name) => api<Session>("/sessions", undefined, { name })));
  const host = players[0]!;
  const room = await api<Room>("/rooms", host.token, {
    name: "七点与蔷薇", max_players: 3, is_public: false, seed: 119,
    ruleset: { mode: "basic", abilities: false, reveal_condition: false, short_time: false, no_deck_refill: false, hime_kome_adjust: false },
  });
  for (const player of players.slice(1)) await api(`/rooms/${room.room_id}/join`, player.token, {});
  for (const player of players) await api(`/rooms/${room.room_id}/ready`, player.token, { ready: true });
  await api(`/rooms/${room.room_id}/start`, host.token, {});
  const initial = await api<RoomStateData>(`/rooms/${room.room_id}/state`, host.token);
  const actor = players.find((player) => player.player_id === initial.state!.turn.player)!;
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.addInitScript(({ session, roomId }) => {
      sessionStorage.setItem("touranki.session", JSON.stringify(session));
      sessionStorage.setItem("touranki.room", JSON.stringify(roomId));
    }, { session: actor, roomId: room.room_id });
    await page.goto("/");
    await page.getByRole("button", { name: "掷 D4 + D6 移动" }).click();
    await expect(page.locator(".sequence-dice strong")).toHaveText("合计 7");
    await expect(page.locator(".dice-pair")).toHaveAttribute("aria-label", "四面骰 1，六面骰 6");
    await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "true");
    await expect(page.locator(".table-arena")).toHaveAttribute("data-interaction-locked", "true");
    await expect(page.locator(".table-arena")).not.toHaveAttribute("inert", "");
    await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
    await page.locator(".place-moriya").click();
    const arrival = page.locator('.place-arrival[data-place="moriya"]');
    await expect(arrival).toBeVisible();
    await expect(page.locator(".deck.is-targetable")).toHaveCount(1);
    await expect(page.locator(".deck.is-targetable")).toHaveAttribute("data-deck", "moriya");
    const skipArea = arrival.getByRole("button", { name: "跳过场所行动", exact: true });
    await expect(skipArea).toBeVisible();
    await expect(page.locator(".player-hud").getByRole("button", { name: "跳过场所行动", exact: true })).toHaveCount(0);
    await expect.poll(() => arrival.evaluate((node) => {
      const panel = node.querySelector<HTMLElement>(".place-arrival-effect-panel")!.getBoundingClientRect();
      const skip = node.querySelector<HTMLElement>(".place-arrival-skip")!.getBoundingClientRect();
      return {
        below: skip.top >= panel.bottom + 4,
        centered: Math.abs((skip.left + skip.right) / 2 - (panel.left + panel.right) / 2) < 2,
      };
    })).toEqual({ below: true, centered: true });
    await expect(page.locator('[data-deck="moriya"]')).toHaveClass(/is-draggable/);
    await page.locator('[data-deck="moriya"]').click();
    const reveal = page.locator('[data-card-flight="moriya_underground_rose"]');
    await expect(reveal).toBeVisible();
    await expect(page.locator(".hand-card")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "掷骰", exact: true })).toHaveCount(0);
    await reveal.evaluate((node) => node.getAnimations()[0]!.finish());
    const rose = page.locator('[data-transient-card="moriya_underground_rose"]');
    await expect(rose.locator(".card-face")).toHaveAttribute("src", /\/cards\/moriya_underground_rose\.webp$/);
    await expect(page.getByRole("button", { name: "掷骰", exact: true })).toBeEnabled({timeout: 1500});
    const waiting = await api<RoomStateData>(`/rooms/${room.room_id}/state`, actor.token);
    expect(waiting.state!.decks["moriya"]!.discard).toBe(0);
    expect(waiting.pending?.kind).toBe("roll_dice");
    await page.waitForTimeout(1200);
    const stillWaiting = await api<RoomStateData>(`/rooms/${room.room_id}/state`, actor.token);
    expect(stillWaiting.seq).toBe(waiting.seq);
    await expect(rose).toBeVisible();
    await expect(page.locator(".hand-card")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "掷骰", exact: true })).toBeVisible();
    await expect(page.locator(".effect-die").first()).toHaveCSS("animation-name", "none");
    await page.getByRole("button", { name: "掷骰", exact: true }).click();
    await expect(page.locator(".sequence-dice.is-result .effect-player")).toContainText("地底蔷薇");
    await expect(page.locator(".dice-pair")).toHaveAttribute("aria-label", "四面骰 4，六面骰 3");
    const drop = page.getByRole("button", { name: "弃牌", exact: true });
    await expect(drop).toBeEnabled();
    await expect(rose).toContainText("待弃牌");
    await expect(page.locator(".status-guidance")).toContainText(/地底蔷薇.*未生效.*7.*没有对应的场所/);
    const deciding = await api<RoomStateData>(`/rooms/${room.room_id}/state`, actor.token);
    expect(deciding.pending).toMatchObject({ kind:"discard_card", player:actor.player_id, allow_pass:false,
      private_info:{ card:{id:"moriya_underground_rose"}, held:false } });
    expect(deciding.pending!.prompt_id).not.toBe(waiting.pending!.prompt_id);
    expect(deciding.state!.decks.moriya!.discard).toBe(0);
    expect(deciding.events?.some(e => e.type === "card_resolved")).toBeFalsy();
    const other = players.find(p => p !== actor)!;
    const observing = await api<RoomStateData>(`/rooms/${room.room_id}/state`, other.token);
    expect(observing.pending).toBeNull();
    expect(observing.waiting_for).toBe(actor.player_id);
    expect(JSON.stringify(observing)).not.toContain(deciding.pending!.text);
    await page.reload();
    await expect(drop).toBeEnabled();
    await expect(rose).toBeVisible();
    await expect(page.locator(".status-guidance")).toContainText(deciding.pending!.text);
    const face = rose.getByRole("img", {name:"地底蔷薇卡面"});
    await face.evaluate((img:HTMLImageElement)=>img.decode());
    await expect(face).toBeInViewport({ratio:.98});
    if (process.env.TOURANKI_SHOTS) await page.screenshot({path:info.outputPath("rose-discard.png")});
    await drop.click();
    // Observe the short discard contact itself, not just the eventual counter.
    await expect.poll(() => page.locator('[data-card-flight="moriya_underground_rose"]').isVisible(), {intervals:[40]}).toBe(true);
    await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "false", { timeout: 10_000 });
    await expect(page.locator(".hand-card")).toHaveCount(0);
    await expect(rose).toHaveCount(0);
    const resolved = await api<RoomStateData>(`/rooms/${room.room_id}/state`, actor.token);
    expect(resolved.pending).toBeNull();
    expect(resolved.state!.decks["moriya"]!.discard).toBe(1);
    expect(resolved.state!.players.every((player) => player.damage === 0)).toBe(true);
    expect(resolved.state!.decks.moriya!.discard_cards).toEqual(["moriya_underground_rose"]);
    const visible = await api<RoomStateData>(`/rooms/${room.room_id}/state`, other.token);
    expect(visible.state!.decks.moriya!.discard_cards).toEqual(["moriya_underground_rose"]);
    await page.locator('[data-discard-deck="moriya"]').click();
    const pile = page.getByRole("dialog", { name:"守矢弃牌堆" });
    await expect(pile.getByRole("option")).toHaveAccessibleName("地底蔷薇");
    await expect(pile.getByRole("region", { name:"卡牌详情" })).toContainText("地底蔷薇");
    await page.keyboard.press("Escape");
    await page.getByRole("button",{ name:"对局记录" }).click();
    await page.getByRole("button",{ name:"与我相关" }).click();
    await expect(page.locator(".log-list")).toContainText("弃置「地底蔷薇」 · 未生效");
    await expect(page.locator(".log-list")).not.toContainText("对局开始");
  } finally {
    await context.close();
  }
});

test("全量快照抢先到达不吞实时骰子，重复消息不重播", async ({ browser, request }) => {
  const api = apiFor(request);
  const players = await Promise.all(["快照甲", "快照乙", "快照丙"].map((name) => api<Session>("/sessions", undefined, { name })));
  const host = players[0]!;
  const room = await api<Room>("/rooms", host.token, {
    name: "快照与实时事件", max_players: 3, is_public: false, seed: 55,
    ruleset: { mode: "basic", abilities: false, reveal_condition: false, short_time: false, no_deck_refill: false, hime_kome_adjust: false },
  });
  for (const player of players.slice(1)) await api(`/rooms/${room.room_id}/join`, player.token, {});
  for (const player of players) await api(`/rooms/${room.room_id}/ready`, player.token, { ready: true });
  await api(`/rooms/${room.room_id}/start`, host.token, {});
  const initial = await api<RoomStateData>(`/rooms/${room.room_id}/state`, host.token);
  const actor = players.find((player) => player.player_id === initial.state!.turn.player)!;
  const context = await browser.newContext();
  const page = await context.newPage();
  let releaseSnapshot!: () => void;
  const snapshotGate = new Promise<void>((resolve) => { releaseSnapshot = resolve; });
  let receivedLive!: () => void;
  const liveReady = new Promise<void>((resolve) => { receivedLive = resolve; });
  let releaseLive!: () => void;
  await page.route(`**/rooms/${room.room_id}/state?since_seq=0`, async (route) => {
    await snapshotGate;
    // Fetch the real newer state, rather than inventing a state/event fixture.
    await route.fulfill({ response: await route.fetch() });
  });
  await page.routeWebSocket("**/api/v1/ws", (socket) => {
    const server = socket.connectToServer();
    server.onMessage((message) => {
      const state = JSON.parse(message.toString()) as StateMessage;
      if (state.type === "state" && state.events?.some((event) => event.type === "dice_rolled")) {
        releaseLive = () => { socket.send(message); socket.send(message); };
        receivedLive();
      } else socket.send(message);
    });
  });
  try {
    await page.addInitScript(({ session, roomId }) => {
      sessionStorage.setItem("touranki.session", JSON.stringify(session));
      sessionStorage.setItem("touranki.room", JSON.stringify(roomId));
    }, { session: actor, roomId: room.room_id });
    await page.goto("/");
    const originalDiceWindow = await page.locator(".sequence-dice").elementHandle();
    await page.getByRole("button", { name: "掷 D4 + D6 移动" }).click();
    await liveReady;
    await expect(page.locator(".effect-die").first()).not.toHaveCSS("animation-name", "none");
    releaseSnapshot();
    await expect(page.locator(".status-phase")).toContainText("场所");
    await expect(page.locator(".sequence-dice.is-result")).toHaveCount(0);
    expect(await originalDiceWindow!.evaluate((node) => node.isConnected && node === document.querySelector(".sequence-dice"))).toBe(true);
    releaseLive();
    await expect(page.locator(".sequence-dice.is-result .effect-player")).toHaveText(actor.name);
    expect(await originalDiceWindow!.evaluate((node) => node.isConnected && node === document.querySelector(".sequence-dice"))).toBe(true);
    await expect(page.locator(".sequence-dice")).toHaveCSS("opacity", "1");
    await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "true");
    await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
    await expect(page.locator(".sequence-dice.is-result")).toHaveCount(0);
  } finally {
    releaseSnapshot();
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await context.close();
  }
});

test("永远亭先选玩家再选效果，攻击骰窗显示结算伤害而不是点数之和", async ({ browser, request }) => {
  const api = apiFor(request);
  const players = await Promise.all(["目标甲", "目标乙", "目标丙"].map((name) => api<Session>("/sessions", undefined, { name })));
  const host = players[0]!;
  const room = await api<Room>("/rooms", host.token, {
    name: "目标与实际伤害", max_players: 3, is_public: false, seed: 119,
    ruleset: { mode: "basic", abilities: false, reveal_condition: false, short_time: false, no_deck_refill: false, hime_kome_adjust: false },
  });
  for (const player of players.slice(1)) await api(`/rooms/${room.room_id}/join`, player.token, {});
  for (const player of players) await api(`/rooms/${room.room_id}/ready`, player.token, { ready: true });
  await api(`/rooms/${room.room_id}/start`, host.token, {});
  const initial = await api<RoomStateData>(`/rooms/${room.room_id}/state`, host.token);
  const actor = players.find((player) => player.player_id === initial.state!.turn.player)!;
  const eientei = initial.state!.board.places.find((place) => place.place === "eientei")!;
  const target = initial.state!.players.find((player) => player.slot === eientei.slot && player.id !== actor.player_id)!;
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.addInitScript(({ session, roomId }) => {
      sessionStorage.setItem("touranki.session", JSON.stringify(session));
      sessionStorage.setItem("touranki.room", JSON.stringify(roomId));
    }, { session: actor, roomId: room.room_id });
    await page.goto("/");
    await page.getByRole("button", { name: "掷 D4 + D6 移动" }).click();
    await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
    // The destination is occupied: clicking its piece must still choose the place here.
    await page.locator(".place-eientei").click();
    await expect(page.locator(".status-phase")).toContainText("场所");
    await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
    const before = await api<RoomStateData>(`/rooms/${room.room_id}/state`, actor.token);
    const piece = page.locator(`.player-piece[data-player-id="${target.id}"]`);
    await piece.click();
    const dialog = page.getByRole("dialog", { name: "永远亭" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(target.name);
    const selected = await api<RoomStateData>(`/rooms/${room.room_id}/state`, actor.token);
    expect(selected.seq).toBe(before.seq);
    expect(selected.state!.players.map((player) => player.damage)).toEqual(before.state!.players.map((player) => player.damage));
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await page.locator(`.player-panel[data-player-id="${target.id}"] .player-seal`).click();
    await dialog.getByRole("button", { name: "永远亭：伤害 2" }).click();
    await expect(page.locator(".status-phase")).toContainText("攻击");
    await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
    const area = await api<RoomStateData>(`/rooms/${room.room_id}/state`, actor.token);
    expect(area.state!.players.find((player) => player.id === target.id)!.damage).toBe(target.damage + 2);
    await piece.click();
    const result = page.locator(".sequence-dice.is-attack-roll strong");
    await expect(result).toBeVisible();
    const attacked = await api<RoomStateData>(`/rooms/${room.room_id}/state?since_seq=${area.seq}`, actor.token);
    const damage = attacked.events?.find((event) => event.seq > area.seq && event.type === "damage" && event.data?.["cause"] === "attack" && event.data["player"] === target.id);
    expect(damage?.data?.["amount"]).toBe(1);
    await expect(result).toHaveText(`${target.name} · 伤害 ${damage!.data!["amount"]}`);
  } finally {
    await context.close();
  }
});

test("场所行动在紧凑横屏和竖屏都保留可触及的牌堆、场所和跳过按钮", async ({ browser, request }) => {
  const api = apiFor(request);
  const players = await Promise.all(["甲", "乙", "丙"].map((name) => api<Session>("/sessions", undefined, { name })));
  const host = players[0]!;
  const room = await api<Room>("/rooms", host.token, {
    name: "窄屏场所操作", max_players: 3, is_public: false, seed: 55, ruleset: { mode: "basic" },
  });
  for (const player of players.slice(1)) await api(`/rooms/${room.room_id}/join`, player.token, {});
  for (const player of players) await api(`/rooms/${room.room_id}/ready`, player.token, { ready: true });
  await api(`/rooms/${room.room_id}/start`, host.token, {});
  const { state } = await api<RoomStateData>(`/rooms/${room.room_id}/state`, host.token);
  const actor = players.find((player) => player.player_id === state!.turn.player)!;

  const context = await browser.newContext({ hasTouch: true });
  const page = await context.newPage();
  await page.addInitScript(({ session, roomId }) => {
    sessionStorage.setItem("touranki.session", JSON.stringify(session));
    sessionStorage.setItem("touranki.room", JSON.stringify(roomId));
  }, { session: actor, roomId: room.room_id });
  await page.goto("/");
  await page.getByRole("button", { name: "掷 D4 + D6 移动" }).click();
  const skip = page.getByRole("button", { name: "跳过场所行动", exact: true });
  await expect(skip).toBeVisible();
  // Finish at the smallest size so the physical tap below cannot be helped by a locator's scrollIntoView.
  for (const [width, height] of [[1440, 1100], [844, 390], [390, 844], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => skip.evaluate((button) => {
      const rect = button.getBoundingClientRect();
      const center = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return rect.x >= 0 && rect.y >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight && button.contains(center);
    })).toBe(true);
    const geometry = await page.evaluate(() => {
      const places = Array.from(document.querySelectorAll(".table-arena .board-place > .place-card"));
      const decks = Array.from(document.querySelectorAll(".table-stage > .decks .deck-slot"));
      const separated = places.every((card) => {
        const place = card.getBoundingClientRect();
        return place.width > 0 && place.height > 0 && decks.every((slot) => {
          const deck = slot.getBoundingClientRect();
          return deck.right <= place.left || place.right <= deck.left || deck.bottom <= place.top || place.bottom <= deck.top;
        });
      });
      // The upper quarter was covered by the deck rail on short landscape screens.
      const hitPlaces = places.filter((card) => {
        const r = card.getBoundingClientRect();
        return card.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 4));
      }).length;
      const usableDecks = decks.every((slot) => {
        const card = slot.querySelector(".deck")!;
        const r = card.getBoundingClientRect();
        return r.width >= 24 && r.height >= 24 && card.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      });
      return { places: places.length, decks: decks.length, separated, hitPlaces, usableDecks };
    });
    expect(geometry).toMatchObject({ places: 6, decks: 3, separated: true, usableDecks: true });
    if (width === 844) expect(geometry.hitPlaces).toBe(6);
  }
  const box = (await skip.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator(".status-phase")).toContainText("攻击");
  await context.close();
});
