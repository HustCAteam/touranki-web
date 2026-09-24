import { expect, test } from "@playwright/test";
import type { Session, Room, LegalAction, ServerMessage } from "../../src/types.ts";
import type { RoomStateData } from "../../src/api.ts";

test("未公开身份的正常终局保持正面，迟到的旧快照不能回退结算", async ({ page, request }) => {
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
    name: "终局快照竞争", max_players: 3, is_public: false, seed: 55,
    ruleset: { mode: "basic", abilities: false, reveal_condition: false, short_time: false, no_deck_refill: false, hime_kome_adjust: false },
  });
  await Promise.all(players.slice(1).map((player) => api(`/rooms/${room.room_id}/join`, player.token, {})));
  await Promise.all(players.map((player) => api(`/rooms/${room.room_id}/ready`, player.token, { ready: true })));
  await api(`/rooms/${room.room_id}/start`, host.token, {});
  const oldSnapshot = await api<RoomStateData>(`/rooms/${room.room_id}/state?since_seq=0`, host.token);
  expect(oldSnapshot.state!.players.every((player) => player.role === null)).toBe(true);

  // 只提交服务端枚举的合法动作，不调用 reveal，让真实规则走到正常胜负终局。
  await page.goto("/");
  const result = await page.evaluate(async (sessions) => {
    return await new Promise<{ reason: string; roles: string[] }>((resolve, reject) => {
      const sockets: WebSocket[] = [];
      let steps = 0;
      let done = false;
      const timer = window.setTimeout(() => finish(new Error("自然终局未完成")), 30_000);
      function finish(error?: Error, result?: { reason: string; roles: string[] }) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        sockets.forEach((socket) => socket.close());
        if (error) reject(error);
        else resolve(result!);
      }
      for (const session of sessions) {
        const socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/v1/ws`);
        sockets.push(socket);
        let sentSeq = -1;
        socket.onopen = () => socket.send(JSON.stringify({ type: "auth", token: session.token }));
        socket.onmessage = ({ data }) => {
          if (done) return;
          const message = JSON.parse(data) as ServerMessage;
          if (message.type === "response" && !message.ok) return finish(new Error(JSON.stringify(message.error)));
          if (message.type !== "state") return;
          if (message.state.result) {
            finish(undefined, { reason: message.state.result.reason, roles: message.state.players.map((p) => p.role?.id ?? "") });
            return;
          }
          if (message.seq === sentSeq) return;
          const legal = (message.legal_actions ?? []).filter((action: LegalAction) => action.type !== "reveal");
          const action = legal.find((a) => a.type === "attack") ?? legal.find((a) => a.type === "respond" && a.value === false) ?? legal.find((a) => a.type !== "pass") ?? legal[0];
          if (!action) return;
          if (++steps > 500) return finish(new Error("自然终局超出动作上限"));
          sentSeq = message.seq;
          socket.send(JSON.stringify({ type: "action", request_id: `finish-${steps}`, action }));
        };
      }
    });
  }, players);
  expect(result.reason).toBe("boss_all_dead");
  expect(result.roles).toEqual(["cirno", "nue", "marisa"]);
  await page.evaluate(({ session, roomId }) => {
    sessionStorage.setItem("touranki.session", JSON.stringify(session));
    sessionStorage.setItem("touranki.room", JSON.stringify(roomId));
  }, { session: host, roomId: room.room_id });

  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  const requests: Promise<void>[] = [];
  await page.route(`**/rooms/${room.room_id}/state?**`, (route) => {
    const response = held.then(() => route.fulfill({ json: { ok: true, data: oldSnapshot } }));
    requests.push(response);
    return response;
  });
  await page.reload();
  const cards = page.locator(".settlement-role-front img");
  await expect(cards).toHaveCount(3);
  release();
  await Promise.all(requests);
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(cards).toHaveCount(3);
  await expect(page.locator(".settlement-roster")).not.toContainText("正在翻开");
  for (const card of await cards.all()) {
    await expect(card).toBeVisible();
    expect(await card.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBe(560);
  }
  await expect(page.locator(".settlement-role-front").first()).toHaveCSS("transform", "none");
  await expect(page.locator(".settlement-card").first()).toHaveCSS("transform", "none");
  await page.unrouteAll();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await expect(cards).toHaveCount(3);
  await expect(page.locator(".settlement-card").first()).toHaveCSS("transform", "none");
  await page.getByRole("button", { name: "查看终局牌桌" }).click();
  await expect(page.locator(".player-seal.is-hidden")).toHaveCount(0);
  await expect(page.locator(".player-card-front img")).toHaveCount(3);
});
