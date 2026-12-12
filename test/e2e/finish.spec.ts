/// <reference lib="es2024.promise" />
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { expect, test as base, type Page } from "@playwright/test";
import type { RoomStateData } from "../../src/api.ts";
import { campLabel, type RoleCard, type ServerMessage, type Session } from "../../src/types.ts";

type Seats = [Page, Page, Page];
type DealtSeat = { session: Session; role: RoleCard };
const test = base.extend<{ origin: string; seats: Seats }>({
  origin: async ({ baseURL }, use) => use(baseURL!),
  seats: async ({ browser, baseURL, origin }, use) => {
    const seats = await Promise.all(["青砚", "小满", "千秋"].map(async name => {
      const page = await browser.newPage({ baseURL: origin, serviceWorkers: "block" });
      if (origin !== baseURL) {
        // 认输用独立短时限服务。只转发静态文件，REST 和 WS 仍直连同源的真实 Server。
        await page.route(`${origin}/**`, route => {
          const { pathname, search } = new URL(route.request().url());
          return pathname.startsWith("/api/") ? route.continue() : route.continue({ url: new URL(pathname + search, baseURL).href });
        });
        await page.emulateMedia({ reducedMotion: "reduce" });
      }
      await page.goto("/");
      await page.getByPlaceholder("名号").fill(name);
      await page.getByRole("button", { name: "入席" }).click();
      await expect(page.getByRole("tab", { name: "开宴" })).toBeVisible();
      return page;
    })) as Seats;
    try {
      await use(seats);
    } finally {
      await Promise.all(seats.map(page => page.context().close()));
    }
  },
});

async function openRoom(host: Page, seed: number) {
  await host.getByLabel("定员").selectOption("3");
  await host.getByLabel("种子（可空）").fill(String(seed));
  await host.getByRole("checkbox", { name: "公开房间" }).uncheck();
  await host.getByRole("button", { name: "开宴" }).click();
  return host.locator(".room-head code").innerText();
}

async function join(page: Page, room: string) {
  await page.getByRole("tab", { name: "入席" }).click();
  await page.getByLabel("房间号").fill(room);
  await page.getByRole("button", { name: "参加" }).click();
  await expect(page.locator(".room-head code")).toHaveText(room);
}

async function start(seats: Seats, room: string): Promise<DealtSeat[]> {
  await Promise.all(seats.map(page => page.getByRole("button", { name: "准备", exact: true }).click()));
  await seats[0].getByRole("button", { name: "开始对局" }).click();
  // 终局公开前，按每个独立会话记录本人暗牌，不能用结算名单推导预期。
  return Promise.all(seats.map(async (page, seat) => {
    await expect(page.locator(".board")).toBeVisible();
    const session = await page.evaluate(() => JSON.parse(sessionStorage.getItem("touranki.session")!) as Session);
    const response = await page.request.get(`/api/v1/rooms/${room}/state`, {
      headers: { Authorization: `Bearer ${session.token}` },
    });
    await expect(response).toBeOK();
    const { data } = await response.json() as { data: RoomStateData };
    expect(data.state!.players[seat]).toMatchObject({ id: session.player_id, seat, role: null });
    const role = data.private?.role_card;
    if (!role) throw new Error(`第 ${seat + 1} 席未收到本人角色卡`);
    return { session, role };
  }));
}

async function proof(page: Page, name: string) {
  if (process.env.FINISH_PROOF === "1") {
    await page.screenshot({ path: test.info().outputPath(`${name}.png`), animations: "disabled" });
  }
}

// 同一标签页保留自己的会话，暂离牌桌避免积压演出。测试进程只回发各席收到的合法项：
// 掷骰、取首个落点、跳过场所、有目标则攻击。第八回合从小满的移动开始交还真人界面。
async function playMiddle(seats: Seats, dealt: DealtSeat[]) {
  const endpoint = new URL("/api/v1/ws", seats[0].url());
  endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
  await Promise.all(seats.map(page => page.goto("about:blank")));
  const sockets = seats.map(() => new WebSocket(endpoint));
  try {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    let sent = -1;
    sockets.forEach((socket, seat) => {
      socket.onopen = () => socket.send(JSON.stringify({ type: "auth", token: dealt[seat]!.session.token }));
      socket.onerror = () => reject(new Error(`第 ${seat + 1} 席连接失败`));
      socket.onmessage = ({ data }) => {
        const msg = JSON.parse(data) as ServerMessage;
        if (msg.type === "error" || (msg.type === "response" && !msg.ok)) return reject(new Error(data));
        if (msg.type !== "state" || msg.seq <= sent) return;
        if (msg.state.result || msg.state.round > 8) return reject(new Error("未到达第八回合的移动选择"));
        const action = msg.legal_actions.find(a => a.type === "attack") ??
          msg.legal_actions.find(a => a.type === "move" || a.type === "respond" || a.type === "pass");
        if (!action) return;
        if (msg.state.round === 8 && seat === 1 && action.type === "move") return resolve();
        sent = msg.seq;
        socket.send(JSON.stringify({ type: "action", request_id: `middle-${sent}`, action }));
      };
    });
    await promise;
  } finally {
    for (const socket of sockets) socket.close();
  }
  await Promise.all(seats.map(async page => {
    await page.goto("/");
    await expect(page.locator(".status-round")).toHaveText(/第\s*8\s*回合/);
    await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
  }));
}

async function checkRoster(page: Page, dealt: DealtSeat[]) {
  await page.getByRole("button", { name: "本局战绩" }).click();
  const roster = page.getByRole("list", { name: "全员身份与胜负" });
  await expect(roster.locator("img")).toHaveCount(0);
  await expect(roster.getByRole("listitem")).toHaveCount(3);
  for (const [seat, { session, role }] of dealt.entries()) {
    const member = roster.getByRole("listitem").nth(seat);
    await expect(member).toContainText(`${seat + 1}${session.name}`);
    await expect(member).toContainText(role.name);
    await expect(member).toContainText(campLabel(role.camp));
  }
  return roster;
}

test("种子 27254：房主换席，三人恢复末轮，攻击退场后公布胜者，查看并重开结算再离席", async ({ seats }) => {
  const [host, peer, actor] = seats;
  const room = await openRoom(actor, 27254);
  await join(host, room);
  await expect(host.getByRole("button", { name: "添加电脑" })).toHaveCount(0);
  await actor.getByRole("button", { name: "离席" }).click();
  await host.getByRole("button", { name: "添加电脑" }).click();
  await expect(host.locator(".seat-list .is-bot")).toHaveCount(1);
  await host.getByRole("button", { name: "移除电脑" }).click();
  await expect(host.locator(".seat-list li")).toHaveCount(1);
  await join(peer, room);
  await join(actor, room);
  await expect(actor.getByRole("button", { name: "开始对局" })).toHaveCount(0);
  const dealt = await start(seats, room);
  expect(dealt.map(({ role }) => role.camp)).toEqual(["yajiuma", "boss", "jiki"]);
  await playMiddle(seats, dealt);

  const roll = { name: "掷 D4 + D6 移动" };
  const skip = { name: "跳过场所行动" };
  await peer.getByRole("button", roll).click();
  await peer.locator('.board-place[data-slot="1"]').getByRole("button", { name: /^选择/ }).click();
  await peer.getByRole("button", skip).click();
  await peer.getByRole("button", { name: "不攻击 · 结束回合" }).click();
  await actor.getByRole("button", roll).click();
  await actor.getByRole("button", skip).click();
  const target = actor.getByRole("navigation", { name: "玩家座席" }).getByRole("button", { name: /受伤 10.*攻击 小满/ });
  await expect(target).toBeVisible();
  await proof(actor, "last-attack");
  await target.click();
  await expect(actor.getByLabel("四面骰 1，六面骰 5")).toBeVisible();
  await expect(actor.getByRole("dialog")).toHaveCount(0);
  await Promise.all(seats.map(async page => {
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("达成个人胜利条件的野次马获胜");
    const portraits = dialog.locator("img");
    await expect(portraits).toHaveCount(1);
    await expect(portraits).toHaveAttribute("src", `/portraits/${dealt[0]!.role.id}-bust.webp`);
    await portraits.evaluate((image:HTMLImageElement)=>image.decode());
    await expect(dialog.getByRole("list", { name:"获胜者" })).toContainText("青砚");
    const roster = await checkRoster(page, dealt);
    await expect(roster.getByRole("listitem").filter({ hasText: "胜者" })).toHaveText([/青砚/]);
    await expect(roster.getByRole("listitem").nth(2)).toContainText("击退人数1");
    if (page === actor) await proof(page, "report");
    await dialog.getByRole("button", { name:"返回结算" }).click();
  }));
  await proof(actor, "victory");
  await actor.getByRole("button", { name: "查看终局牌桌" }).click();
  await expect(actor.locator(".status-phase")).toHaveText("终局");
  await expect(actor.locator(".is-turn")).toHaveCount(0);
  await expect(actor.locator(".player-panel.is-fallen")).toContainText("小满");
  await expect(actor.locator(".player-seal.is-revealed")).toHaveCount(3);
  const reopen = actor.getByRole("button", { name: "查看结算" });
  await expect(reopen).toBeInViewport({ ratio: 1 });
  await expect(reopen).toBeFocused();
  await proof(actor, "final-table");
  await actor.getByRole("navigation").getByRole("button", { name: /小满.*受伤 14.*查看角色/ }).click();
  const detail = actor.getByRole("dialog", { name: "小满的角色详情" });
  await expect(detail).toContainText("已退场");
  await expect(detail.getByRole("img", { name: `${dealt[1]!.role.name} 的完整角色卡` })).toBeVisible();
  await detail.getByRole("button", { name: "关闭角色卡" }).click();
  for (const [width, height] of [[390, 844], [844, 390]] as const) {
    await actor.setViewportSize({ width, height });
    await expect(reopen).toBeInViewport({ ratio: 1 });
  }
  await reopen.click();
  await checkRoster(actor, dealt);
  await Promise.all(seats.map(async page => {
    await page.getByRole("button", { name: "返回大厅" }).click();
    await expect(page.getByRole("tab", { name: "开宴" })).toBeVisible();
  }));
  await actor.reload();
  await expect(actor.getByRole("tab", { name: "开宴" })).toBeVisible();
});

test.describe("真实认输", () => {
  test.use({
    origin: async ({ request }, use) => {
      const port = createServer().listen(0, "127.0.0.1");
      await once(port, "listening");
      const address = port.address()!;
      if (typeof address === "string") throw new Error("需要本地 TCP 端口");
      const addr = `127.0.0.1:${address.port}`;
      await once(port.close(), "close");
      const windows = process.platform === "win32";
      const server = spawn("go", ["run", "./cmd/touranki-server"], {
        cwd: new URL("../../../touranki-server/", import.meta.url), detached: !windows, stdio: "inherit",
        env: { ...process.env, TOURANKI_ADDR: addr, TOURANKI_LOG_LEVEL: "error", TOURANKI_ALLOWED_ORIGINS: "",
          TOURANKI_TURN_TIMEOUT: "3s", TOURANKI_DISCONNECT_GRACE: "500ms", TOURANKI_TIMEOUT_STRIKES: "1" },
      });
      const origin = `http://${addr}`;
      try {
        await expect(async () => expect((await request.get(`${origin}/healthz`)).ok()).toBeTruthy()).toPass({ timeout: 15_000 });
        await use(origin);
      } finally {
        // go run 的子进程也必须退出，不能留下持有计时器和测试会话的 Server。
        if (server.pid && server.exitCode === null && server.signalCode === null) {
          const exited = once(server, "exit");
          if (windows) spawnSync("taskkill", ["/pid", String(server.pid), "/t", "/f"]);
          else process.kill(-server.pid, "SIGTERM");
          await exited;
        }
      }
    },
  });

  for (const cause of ["超时", "离线"]) {
    test(`${cause}认输显示行动者与身份，不虚构规则胜者`, async ({ seats }) => {
      const [host, actor, guest] = seats;
      // 该局直接进入小满的首回合，不需先回答开局落位询问。
      const room = await openRoom(host, 55);
      await join(actor, room);
      await join(guest, room);
      const dealt = await start(seats, room);
      await expect(actor.getByRole("button", { name: "掷 D4 + D6 移动" })).toBeEnabled();
      if (cause === "离线") await actor.goto("about:blank");
      await expect(host.getByRole("dialog")).toContainText(`小满${cause}认输`, { timeout: 10_000 });
      await expect(host.getByRole("dialog").locator("img")).toHaveCount(0);
      await expect(host.getByRole("list",{name:"获胜者"})).toHaveCount(0);
      const roster = await checkRoster(host, dealt);
      await expect(roster.getByRole("listitem").filter({ hasText: "认输" })).toHaveText([/小满/]);
      await expect(roster).not.toContainText("胜者");
      await proof(host, cause === "离线" ? "disconnect" : "timeout");
      await host.getByRole("button", { name: "查看终局牌桌" }).click();
      await expect(host.getByRole("navigation", { name: "玩家座席" })).not.toContainText("行动中");
      await expect(host.locator(".is-turn")).toHaveCount(0);
      if (cause === "离线") await actor.goto("/");
      await expect(actor.getByRole("dialog")).toContainText(`小满${cause}认输`);
      await actor.getByRole("button", { name: "查看终局牌桌" }).click();
      await expect(actor.locator(".status-phase")).toHaveText("终局");
      await expect(actor.getByRole("button", { name: /掷 D4 \+ D6 移动|跳过场所行动|不攻击 · 结束回合/ })).toHaveCount(0);
      await expect(actor.locator(".is-turn, .is-targetable")).toHaveCount(0);
    });
  }
});
