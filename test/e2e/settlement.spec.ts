/// <reference lib="es2024.promise" />
import { expect, test } from "@playwright/test";
import type { Session, Room, LegalAction, ServerMessage, State } from "../../src/types.ts";
import type { RoomStateData } from "../../src/api.ts";

test("未公开身份的终局只展示胜者抠像，旧快照不能回退战绩和名单", async ({ page, request }) => {
  async function api<T>(path: string, token?: string, data?: unknown): Promise<T> {
    const response = await request.fetch(`/api/v1${path}`, {
      method: data === undefined ? "GET" : "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      ...(data === undefined ? {} : { data }),
    });
    const envelope = await response.json();
    expect(envelope.ok).toBe(true);
    return envelope.data as T;
  }
  const players = await Promise.all(["终局甲", "终局乙", "终局丙"].map((name) => api<Session>("/sessions", undefined, { name })));
  const host = players[0]!;
  const room = await api<Room>("/rooms", host.token, {
    name: "终局快照竞争", max_players: 3, is_public: false, seed: 7143,
    ruleset: { mode: "basic", abilities: false, reveal_condition: false, short_time: false, no_deck_refill: false, hime_kome_adjust: false },
  });
  for (const player of players.slice(1)) await api(`/rooms/${room.room_id}/join`, player.token, {});
  await Promise.all(players.map((player) => api(`/rooms/${room.room_id}/ready`, player.token, { ready: true })));
  await api(`/rooms/${room.room_id}/start`, host.token, {});
  const snapshots = await Promise.all(players.map((player) =>
    api<RoomStateData>(`/rooms/${room.room_id}/state?since_seq=0`, player.token)));
  const oldSnapshot = snapshots[0]!;
  const dealt = snapshots.map((snapshot, seat) => {
    const player = players[seat]!;
    expect(snapshot.state!.players.every((p) => p.role === null)).toBe(true);
    const role = snapshot.private?.role_card;
    if (!role) throw new Error(`第 ${seat + 1} 席未收到本人角色卡`);
    return { seat, id: player.player_id, name: player.name, role: { id: role.id, name: role.name, camp: role.camp } };
  });

  // 只提交服务端枚举的合法动作，不调用 reveal，让真实规则走到正常胜负终局。
  await page.goto("/");
  const finalState = await page.evaluate(async (sessions) => {
    const { promise, resolve, reject } = Promise.withResolvers<State>();
    const sockets: WebSocket[] = [];
    let steps = 0;
    const timer = window.setTimeout(() => reject(new Error("自然终局未完成")), 30_000);
    try {
      for (const session of sessions) {
        const socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/v1/ws`);
        sockets.push(socket);
        let sentSeq = -1;
        socket.onopen = () => socket.send(JSON.stringify({ type: "auth", token: session.token }));
        socket.onmessage = ({ data }) => {
          const message = JSON.parse(data) as ServerMessage;
          if (message.type === "error" || (message.type === "response" && !message.ok)) return reject(new Error(data));
          if (message.type !== "state") return;
          if (message.state.result) return resolve(message.state);
          if (message.state.players.some(p => p.role !== null)) return reject(new Error("终局前已有公开身份"));
          if (message.seq === sentSeq) return;
          const legal = (message.legal_actions ?? []).filter((action: LegalAction) => action.type !== "reveal");
          const action = legal.find((a) => a.type === "attack") ?? legal.find((a) => a.type === "respond" && a.value === false) ?? legal.find((a) => a.type !== "pass") ?? legal[0];
          if (!action) return;
          if (++steps > 500) return reject(new Error("自然终局超出动作上限"));
          sentSeq = message.seq;
          socket.send(JSON.stringify({ type: "action", request_id: `finish-${steps}`, action }));
        };
      }
      return await promise;
    } finally {
      clearTimeout(timer);
      for (const socket of sockets) {
        socket.onmessage = null;
        socket.close();
      }
    }
  }, players);
  expect(finalState.result?.reason).toBe("yajiuma_win");
  expect(finalState.result?.winners).toEqual([{ player: host.player_id, camp: "yajiuma" }]);
  expect(finalState.players).toMatchObject(dealt);
  await page.evaluate(({ session, roomId }) => {
    sessionStorage.setItem("touranki.session", JSON.stringify(session));
    sessionStorage.setItem("touranki.room", JSON.stringify(roomId));
  }, { session: host, roomId: room.room_id });

  const { promise: held, resolve: release } = Promise.withResolvers<void>();
  const requests: Promise<void>[] = [];
  await page.route(`**/rooms/${room.room_id}/state?**`, (route) => {
    const response = held.then(() => route.fulfill({ json: { ok: true, data: oldSnapshot } }));
    requests.push(response);
    return response;
  });
  await page.reload();
  const victory = page.getByRole("list", { name:"获胜者" });
  const portrait = victory.locator("img");
  await expect(portrait).toHaveCount(1);
  await expect.poll(() => requests.length).toBeGreaterThan(0);
  release();
  await Promise.all(requests);
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(portrait).toHaveCount(1);
  await expect(portrait).toHaveAttribute("src", `/portraits/${dealt[0]!.role.id}-bust.webp`);
  await expect(victory).toContainText("终局甲");
  await expect(victory).not.toContainText("终局乙");
  await page.getByRole("button", {name:"本局战绩"}).click();
  const roster = page.getByRole("list", {name:"全员身份与胜负"});
  for (const { seat, name, role } of dealt) {
    const row = roster.getByRole("listitem").nth(seat);
    await expect(row).toContainText(name);
    await expect(row).toContainText(role.name);
  }
  await expect(roster.getByRole("listitem").filter({hasText:"胜者"})).toHaveText([/终局甲/]);
  await expect(page.getByRole("dialog").locator("img")).toHaveCount(0);
  await page.unrouteAll();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await expect(portrait).toHaveCount(1);
  expect(await victory.evaluate(node=>node.getAnimations({subtree:true}).length)).toBe(0);
  await page.getByRole("button", { name: "查看终局牌桌" }).click();
  await expect(page.locator(".player-seal.is-hidden")).toHaveCount(0);
  await expect(page.locator(".player-seal .player-card-media img[src^='/portraits/']")).toHaveCount(3);

  await test.step("先读开局快照的弃牌，再收到真实终局；回桌后只按主动操作重开", async () => {
    // Reverse the race: deliver the old REST projection first and hold the real terminal WS frames.
    const gate = Promise.withResolvers<void>();
    await page.route(`**/rooms/${room.room_id}/state?**`, route =>
      route.fulfill({ json: { ok: true, data: oldSnapshot } }), { times: 1 });
    await page.routeWebSocket("**/api/v1/ws", client => {
      const server = client.connectToServer();
      server.onMessage(async raw => {
        if (JSON.parse(raw.toString()).type !== "welcome") await gate.promise;
        client.send(raw);
      });
    });
    await page.reload();
    const pile = page.locator('[data-discard-deck="hakurei"]');
    await pile.click();
    const book = page.getByRole("dialog", { name: "博丽弃牌堆" });
    await expect(book).toBeVisible();
    gate.resolve();
    await expect(portrait).toHaveCount(1);
    await expect(book).toHaveCount(0);
    await page.getByRole("button", { name: "查看终局牌桌" }).click();
    await expect(page.getByRole("button", { name: "查看结算" })).toBeFocused();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await pile.click();
    await expect(book).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(pile).toBeFocused();
  });
});
