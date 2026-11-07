import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { RoomStateData } from "../../src/api.ts";
import type { LegalAction, Room, Session } from "../../src/types.ts";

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
  const fan = page.locator(".player-hand-fan");
  await fan.focus();
  await fan.evaluate(async (node) => Promise.allSettled(node.getAnimations({ subtree: true }).map((animation) => animation.finished)));
  const card = await page.locator(".hand-card").first().boundingBox();
  const target = await page.locator(`[data-drop="player:${targetId}"]`).first().boundingBox();
  expect(card).not.toBeNull();
  expect(target).not.toBeNull();
  await page.mouse.move(card!.x + card!.width / 2, card!.y + card!.height / 2);
  await page.mouse.down();
  await page.mouse.move(target!.x + target!.width / 2, target!.y + target!.height / 2, { steps: 5 });
  await expect(page.locator(".drag-ghost.is-active")).toHaveCount(1);
}

for (const interruption of ["busy", "Escape", "pointercancel"] as const) {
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
    await page.goto("/");
    await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
    await holdCardOverTarget(page, String(action.value));
    if (interruption === "busy") {
      // A real accepted response advances the authority while the pointer is held.
      await page.evaluate(async (current) => {
        const path = "/src/store.ts";
        const { table } = await import(/* @vite-ignore */ path);
        table.send(current);
      }, action);
      await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "true");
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
