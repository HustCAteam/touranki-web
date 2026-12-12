// 端到端：三名玩家在真浏览器里走完「入席 → 开宴 → 就座 → 准备 → 开局 → 直接操作骰子与场所」。
//
// 注意事项：这里连的是真的 touranki-server（Playwright 的 webServer 会拉起它），
// 所以断言只依赖玩家实际可见、可操作的牌桌状态，不绑定组件内部接线。

import { expect, test } from "@playwright/test";
import type { BrowserContext, Page } from "@playwright/test";

const stamp = Date.now().toString(36);

async function seatPlayer(context: BrowserContext, name: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto("/");
  await page.getByPlaceholder("名号").fill(name);
  await page.getByRole("button", { name: "入席" }).click();
  await expect(page.getByRole("tab", { name: "开宴" })).toHaveAttribute("aria-selected", "true");
  return page;
}

test("公屏只在同桌发言，刷新补齐；开局后打字不消耗回合，换房清空", async ({browser}, info) => {
  const context = await browser.newContext({ serviceWorkers:"block", reducedMotion:"reduce" });
  try {
    await context.clock.install();
    const host = await seatPlayer(context, "秋灯");
    const guest = await seatPlayer(context, "纸鹤");
    const third = await seatPlayer(context, "赤枫");
    const trigger = (page:Page) => page.getByRole("button", {name:"公屏聊天"});
    const input = (page:Page) => page.getByRole("textbox", {name:"公屏消息"});
    const chat = (page:Page) => page.getByRole("log", {name:"公屏记录"});
    await expect(trigger(host)).toHaveCount(0);
    await host.getByLabel("定员").selectOption("3");
    await host.getByLabel("种子（可空）").fill("55");
    await host.getByRole("checkbox", {name:"公开房间"}).uncheck();
    await host.getByRole("button", {name:"开宴"}).click();
    const room = await host.locator(".room-head code").innerText();
    for (const page of [guest,third]) {
      await page.getByRole("tab",{name:"入席"}).click();
      await page.getByLabel("房间号").fill(room);
      await page.getByRole("button",{name:"参加",exact:true}).click();
      await expect(page.locator(".room-head code")).toHaveText(room);
    }
    await guest.setViewportSize({width:320,height:480});
    await trigger(guest).click();
    await expect(input(guest)).toBeFocused();
    await guest.keyboard.press("Escape");
    await expect(trigger(guest)).toBeFocused();
    await guest.mouse.move(0,460);
    await trigger(host).click();
    await expect(input(host)).toBeFocused();
    const send = host.getByRole("button",{name:"发送",exact:true});
    await input(host).fill("   ");
    await expect(send).toBeDisabled();
    await input(host).fill("𠮷".repeat(201));
    await expect(send).toBeDisabled();
    await input(host).fill("𠮷".repeat(200));
    await expect(send).toBeEnabled();
    await input(host).fill("甲\u200b乙");
    await send.click();
    await expect(host.getByRole("alert")).toContainText("控制字符");
    await expect(input(host)).toHaveValue("甲\u200b乙");
    const text="  在吗？<b>纸鹤</b>  ";
    await input(host).fill(text);
    await input(host).press("Enter");
    await expect(input(host)).toHaveValue("");
    await expect(input(host)).toBeFocused();
    await expect(chat(host).getByText(text.trim(),{exact:true})).toHaveCount(1);
    await expect(trigger(guest)).toHaveAccessibleDescription("1 条未读消息");
    // 关闭后快速掠过入口不应展开公屏、清掉未读；停留查看也不抢焦点。
    await context.clock.pauseAt(new Date(await guest.evaluate(() => Date.now() + 1_000)));
    await trigger(guest).hover();
    await guest.mouse.move(0,460);
    await context.clock.runFor(250);
    await expect(trigger(guest)).toHaveAttribute("aria-expanded","false");
    await expect(trigger(guest)).toHaveAccessibleDescription("1 条未读消息");
    await trigger(guest).hover();
    await context.clock.runFor(250);
    await expect(chat(guest)).toContainText("秋灯");
    await expect(trigger(guest)).toBeFocused();
    await expect(chat(guest)).toContainText(text.trim());
    await expect(chat(guest).locator("b")).toHaveCount(0);
    await expect(input(guest)).toBeInViewport({ratio:1});
    await guest.mouse.move(0,460);
    await context.clock.runFor(250);
    await expect(chat(guest)).toBeHidden();
    await expect(trigger(guest)).toHaveAccessibleDescription("");
    await context.clock.resume();
    await trigger(guest).hover();
    await input(guest).fill("来啦。");
    await guest.mouse.move(0,460);
    await expect(input(guest)).toBeFocused();
    await guest.getByRole("button",{name:"发送",exact:true}).click();
    await expect(chat(host)).toContainText("来啦。");
    if (process.env.TOURANKI_SHOTS) await guest.screenshot({path:info.outputPath("chat-waiting.png")});
    await guest.reload();
    await trigger(guest).press("Enter");
    await expect(input(guest)).toBeFocused();
    await expect(chat(guest).locator(".chat-line p")).toHaveText([text.trim(),"来啦。"]);
    await guest.keyboard.press("Escape");
    await host.keyboard.press("Escape");
    await Promise.all([host,guest,third].map(page => page.getByRole("button",{name:"准备",exact:true}).click()));
    await host.getByRole("button",{name:"开始对局"}).click();
    await expect(host.locator(".table-layout")).toHaveAttribute("aria-busy","false",{timeout:20000});
    await expect(guest.locator(".table-layout")).toHaveAttribute("aria-busy","false",{timeout:20000});
    const before = await host.locator(".table-layout").getAttribute("data-turn-player");
    await trigger(guest).click();
    await input(guest).fill("第一回合，开始。");
    await input(guest).press("Enter");
    await trigger(host).click();
    await expect(chat(host).locator(".chat-line p")).toHaveText([text.trim(),"来啦。","第一回合，开始。"]);
    await expect(host.locator(".table-layout")).toHaveAttribute("data-turn-player",before!);
    const panel = host.getByRole("dialog",{name:"公屏聊天"});
    const compose = panel.locator("form");
    const box = (await panel.boundingBox())!;
    const footer = (await compose.boundingBox())!;
    expect(Math.abs(box.y+box.height-footer.y-footer.height)).toBeLessThan(2);
    if (process.env.TOURANKI_SHOTS) await host.screenshot({path:info.outputPath("chat-table.png")});
    await host.keyboard.press("Escape");
    await host.getByRole("button",{name:"对局记录"}).click();
    await expect(host.locator(".log-list")).not.toContainText("第一回合，开始。");
    await host.keyboard.press("Escape");
    await host.getByRole("button",{name:"离席",exact:true}).click();
    await host.getByRole("button",{name:"确认离席"}).click();
    await expect(trigger(host)).toHaveCount(0);
    await host.getByRole("button",{name:"开宴"}).click();
    await trigger(host).click();
    await expect(chat(host)).toContainText("仅本房间可见");
    await expect(chat(host)).not.toContainText("来啦");
  } finally {
    await context.close();
  }
});

test("大厅在同一面板切换開宴与入席，并保留表单输入", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await seatPlayer(context, `切替${stamp}`);
  const createTab = page.getByRole("tab", { name: "开宴" });
  const joinTab = page.getByRole("tab", { name: "入席" });
  await expect(page.locator(".lobby-room-browser .lobby-block")).toHaveCount(1);
  await expect(createTab).toHaveAttribute("aria-selected", "true");
  await page.getByLabel("宴席之名").fill("保留的宴席名");
  await joinTab.click();
  await expect(page.getByRole("tabpanel", { name: "入席" })).toBeVisible();
  await expect(page.getByRole("tabpanel", { name: "开宴" })).toBeHidden();
  await expect(page.getByPlaceholder("房间号 r-…")).toBeVisible();
  await joinTab.press("ArrowLeft");
  await expect(createTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("宴席之名")).toHaveValue("保留的宴席名");
  await context.close();
});

test("名号最多 24 字、宴席最多 32 字，按码点与服务器一致",async({page})=>{
  await page.goto("/");
  const name=page.getByPlaceholder("名号");
  const player="𠮷".repeat(24);
  await name.fill(player+"长");
  await page.getByRole("button",{name:"入席"}).click();
  await expect(name).toBeFocused();
  await name.fill(player);
  await page.getByRole("button",{name:"入席"}).click();
  const room=page.getByLabel("宴席之名");
  const title="𠮷".repeat(32);
  await room.fill(title+"长");
  await page.getByRole("button",{name:"开宴"}).click();
  await expect(room).toBeFocused();
  await room.fill(title);
  await page.getByRole("checkbox",{name:"公开房间"}).uncheck();
  await page.getByRole("button",{name:"开宴"}).click();
  await expect(page.locator(".room-head")).toContainText(title);
  await expect(page.locator(".seat-list")).toContainText(player);
  await page.getByRole("button",{name:"离席"}).click();
});

const seedHint = "手填种子可复现，牌序和骰子可预测";

test("连续开宴留空或纯空白不发送种子，手填种子包括 0 都原样保留", async ({ context }) => {
  const page = await seatPlayer(context, `开宴${stamp}`);
  for (const value of ["", "", "   ", "0", "-7", "55", "55"]) {
    const field = page.getByLabel("种子（可空）");
    await expect(field).toHaveValue("");
    await expect(page.getByRole("tabpanel", { name: "开宴" }).getByText(seedHint)).toBeVisible();
    await expect(field).toHaveAccessibleDescription(seedHint);
    if (value) await field.fill(value);
    await page.getByRole("checkbox", { name: "公开房间" }).uncheck();
    const created = page.waitForRequest(r => r.method() === "POST" && new URL(r.url()).pathname === "/api/v1/rooms");
    await page.getByRole("button", { name: "开宴" }).click();
    await expect(page.locator(".room-head code")).toBeVisible();
    const body = (await created).postDataJSON();
    if (value.trim()) {
      expect(body.seed).toBe(Number(value));
      await expect(page.getByText(seedHint, { exact: true })).toBeVisible();
    } else {
      expect(body).not.toHaveProperty("seed");
      await expect(page.getByText(seedHint, { exact: true })).toHaveCount(0);
    }
    await page.getByRole("button", { name: "离席" }).click();
  }
});

test("三名玩家完成一回合", async ({ browser }) => {
  const names = [`検証甲${stamp}`, `検証乙${stamp}`, `検証丙${stamp}`];
  const contexts = await Promise.all([0, 1, 2].map(() => browser.newContext()));
  const pages: Page[] = [];
  for (const [index, context] of contexts.entries()) {
    pages.push(await seatPlayer(context, names[index] ?? "名無し"));
  }

  // 甲开宴（固定种子，便于断言落位）
  const host = pages[0]!;
  await host.getByLabel("宴席之名").fill(`端到端${stamp}`);
  await host.getByLabel("种子（可空）").fill("55");
  await host.getByRole("button", { name: "开宴" }).click();
  const roomCode = await host.locator(".room-head code").innerText();
  expect(roomCode).toMatch(/^r-/);

  // 乙按号入席，丙从公开列表入席。
  await pages[1]!.getByRole("tab", { name: "入席" }).click();
  await pages[1]!.getByPlaceholder("房间号 r-…").fill(roomCode);
  await pages[1]!.getByRole("button", { name: "参加", exact: true }).click();
  await expect(pages[1]!.locator(".seat-list")).toBeVisible();
  await pages[2]!.getByRole("tab", { name: "入席" }).click();
  const listing = pages[2]!.locator(".room-list button").filter({ hasText: roomCode });
  await expect(listing).toContainText(seedHint);
  await listing.click();
  await expect(pages[2]!.locator(".seat-list")).toBeVisible();
  await expect(pages[2]!.getByText(seedHint, { exact: true })).toBeVisible();
  await expect(pages[2]!.locator(".bot-controls")).toHaveCount(0);
  await expect(host.locator(".seat-list li")).toHaveCount(3);

  // 全员准备，房主开局
  for (const page of pages) {
    await page.getByRole("button", { name: "准备" }).click();
  }
  await expect(host.getByRole("button", { name: "开始对局" })).toBeEnabled();
  await host.getByRole("button", { name: "开始对局" }).click();
  await expect(host.locator(".sequence-opening")).toBeVisible();

  // 棋盘：三个区域、六张场所卡、真实骰目
  const board = host.locator(".board");
  await expect(board).toBeVisible();
  await expect(host.locator(".area")).toHaveCount(3);
  await expect(host.locator(".place-card")).toHaveCount(6);
  await expect(host.locator(".area-name")).toHaveCount(0);
  await expect(host.locator(".place-card ruby rt")).toHaveCount(6);
  await expect(host.locator(".range-link")).toHaveCount(3);
  await expect(host.locator(".player-dock .player-seal .is-anonymous")).toHaveCount(2);
  await expect(host.locator(".player-dock .player-seal img[src^='/portraits/']")).toHaveCount(0);
  await expect(host.locator(".is-me .player-seal.is-hidden .is-bust img")).toBeVisible();
  await expect(host.getByLabel("到达点数：2、3")).toBeVisible();
  await expect(host.getByLabel("到达点数：6")).toBeVisible();
  await expect(host.getByLabel("到达点数：9")).toBeVisible();
  await expect(host.locator(".deck-slot")).toHaveCount(3);
  await expect(host.locator(".discard-pile")).toHaveCount(3);
  await expect(host.locator(".command-zone")).toHaveCount(0);
  await expect(host.locator(".player-panel")).toHaveCount(3);

  // 三人均完成开局落位；具体场所由服务端骰目决定，不绑定随机映射。
  for (const playerName of names) {
    await expect(board.getByRole("button", { name: new RegExp(playerName) })).toBeVisible({ timeout: 20_000 });
  }

  // 卷物回补：开局落位与回合开始都是公开事件
  await host.getByRole("button", { name: "对局记录" }).hover();
  await expect(host.locator(".log-list")).toContainText("对局开始");
  await expect(host.locator(".log-list")).toContainText("开局落位");
  await host.keyboard.press("Escape");

  // 直接操作座席原有角色卡，不再复制漂浮的公开按钮。
  await expect(host.locator(".board-role-object")).toHaveCount(0);

  for (const page of pages) await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
  // 先手只在自己的标签页看到骰子；其他人只看到等待状态。
  const actorIndex = await (async () => {
    for (const [index, page] of pages.entries()) {
      if (await page.locator(".player-panel.is-me.is-turn").count()) return index;
    }
    return -1;
  })();
  expect(actorIndex).toBeGreaterThanOrEqual(0);
  const actor = pages[actorIndex]!;
  for (const [index, page] of pages.entries()) {
    const overlay = page.locator(".sequence-dice.is-ready");
    if (index === actorIndex) {
      await expect(overlay).toBeVisible();
      await expect(overlay.getByRole("button", { name: "掷 D4 + D6 移动" })).toBeEnabled();
    } else {
      await expect(overlay).toHaveCount(0);
      await expect(page.locator(".table-status")).toContainText("等待");
    }
  }

  // 同一投掷窗口先静止等待点击，再播放真实骰目；等待控件与结果不能重叠。
  const roll = actor.locator(".sequence-dice.is-ready").getByRole("button", { name: "掷 D4 + D6 移动" });
  await expect(roll).toHaveCSS("animation-name", "none");
  await expect(roll.locator(".effect-die").first()).toHaveCSS("animation-name", "none");
  const diceRailLayout = await actor.evaluate(() => {
    const tray = document.querySelector<HTMLElement>(".sequence-dice .dice-tray")!.getBoundingClientRect();
    const pieces = [...document.querySelectorAll<HTMLElement>(".table-arena > .board .player-piece")]
      .map((piece) => piece.getBoundingClientRect());
    const otherPrompts = [...document.querySelectorAll<HTMLElement>(".place-arrival-effect")]
      .map((prompt) => prompt.getBoundingClientRect());
    const overlaps = (left: DOMRect, right: DOMRect) =>
      left.left < right.right && left.right > right.left && left.top < right.bottom && left.bottom > right.top;
    return {
      centered: Math.abs(tray.left + tray.width / 2 - window.innerWidth / 2) < 3,
      originalShape: tray.width >= 44 && tray.height >= 44 && tray.bottom <= innerHeight,
      clearPieces: pieces.every((piece) => !overlaps(tray, piece)),
      clearOtherPrompts: otherPrompts.every((prompt) => !overlaps(tray, prompt)),
    };
  });
  expect(diceRailLayout).toEqual({ centered: true, originalShape: true, clearPieces: true, clearOtherPrompts: true });
  await roll.click();
  await expect(actor.locator(".sequence-dice.is-ready")).toHaveCount(0);
  await expect(actor.locator(".sequence-dice .dice-pair")).toHaveAttribute("aria-label", /^四面骰 [1-4]，六面骰 [1-6]$/);
  const resultTray = actor.locator(".sequence-dice .dice-tray");
  await expect(resultTray).toHaveCSS("pointer-events", "auto");
  const resultTrayBox = await resultTray.boundingBox();
  expect(resultTrayBox).not.toBeNull();
  const resultTrayCenter = {
    x: resultTrayBox!.x + resultTrayBox!.width / 2,
    y: resultTrayBox!.y + resultTrayBox!.height / 2,
  };
  await actor.mouse.move(resultTrayCenter.x, resultTrayCenter.y);
  await expect.poll(() => actor.evaluate(({ x, y }) =>
    Boolean(document.elementFromPoint(x, y)?.closest(".dice-tray")), resultTrayCenter,
  )).toBe(true);
  await expect(actor.locator(".tip-panel")).toHaveCount(0);
  await expect(actor.locator(".table-layout")).toHaveAttribute("aria-busy", "true");
  await expect(actor.locator(".player-panel.is-me.is-turn")).toBeVisible();
  const placeArrival = actor.locator(".place-arrival[data-place]");
  await expect(placeArrival).toBeVisible({ timeout: 10_000 });
  await expect(placeArrival.locator("img")).toHaveCount(0);
  await expect(placeArrival.locator(".place-arrival-effect-copy")).not.toHaveText("");
  for (const [width,height] of [[1440,1100],[390,844]] as const) {
    await actor.setViewportSize({width,height});
    const layout = await actor.evaluate(() => {
      const rects = (selector: string) => Array.from(document.querySelectorAll(selector), e => e.getBoundingClientRect());
      const places = rects(".board .place-card");
      const decks = rects(".deck-slot");
      const center = rects(".place-arrival-effect");
      const clear = (a: DOMRect,b: DOMRect) => a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom;
      return {
        ordered: decks.every((r,i) => !i || r.left >= decks[i-1]!.right),
        inView: [...places,...decks,...center].every(r => r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight),
        reachable: places.every((r,i) => [...center,...decks,...places.slice(i+1)].every(q => clear(r,q))),
      };
    });
    expect(layout).toEqual({ ordered:true, inView:true, reachable:true });
  }
  await actor.setViewportSize({ width: 1440, height: 1100 });
  for (const [index, page] of pages.entries()) {
    if (index !== actorIndex) await expect(page.locator(".place-arrival[data-place]")).toHaveCount(0);
  }
  const skipArea = actor.getByRole("button", { name: "跳过场所行动", exact: true });
  await skipArea.click();
  await expect(placeArrival).toHaveCount(0);
  await expect(actor.locator(".status-phase")).toContainText("攻击");
  const attackNotice = actor.locator(".attack-phase-notice");
  await expect(attackNotice).toBeVisible();
  await expect(attackNotice).toContainText(/选择攻击目标|没有可攻击的目标/);
  await expect(attackNotice.getByRole("button", { name: "不攻击 · 结束回合", exact: true })).toBeVisible();
  await expect(actor.locator(".player-hud").getByRole("button", { name: "不攻击 · 结束回合", exact: true })).toHaveCount(0);
  for (const [index, page] of pages.entries()) {
    if (index !== actorIndex) await expect(page.locator(".attack-phase-notice")).toHaveCount(0);
  }
  await attackNotice.locator(".place-arrival-effect-panel").click();
  await expect(attackNotice).toHaveCount(0);
  const endTurn = actor.locator(".phase-pass-control").getByRole("button", { name: "不攻击 · 结束回合", exact: true });
  await expect(endTurn).toBeVisible();
  await expect(actor.locator(".player-hud").getByRole("button", { name: "不攻击 · 结束回合", exact: true })).toHaveCount(0);
  await endTurn.click();
  await expect(actor.locator(".player-panel.is-me.is-turn")).toHaveCount(0);

  // 离席后同一会话能创建新房、刷新不会恢复旧局；另一名玩家可离席后加入新房。
  await actor.getByRole("button", { name: "离席", exact:true }).hover();
  await actor.getByRole("button", { name: "确认离席" }).click();
  await expect(actor.getByRole("tab", { name: "开宴" })).toHaveAttribute("aria-selected", "true");
  await actor.getByLabel("宴席之名").fill(`新宴${stamp}`);
  await actor.getByRole("button", { name: "开宴" }).click();
  const nextRoom = await actor.locator(".room-head code").innerText();
  expect(nextRoom).not.toBe(roomCode);
  await actor.reload();
  await expect(actor.locator(".room-head code")).toHaveText(nextRoom);
  const guest = pages[(actorIndex + 1) % pages.length]!;
  await guest.getByRole("button", { name: "离席", exact:true }).click();
  await guest.getByRole("button", { name: "确认离席" }).click();
  await expect(guest.getByRole("tab", { name: "开宴" })).toHaveAttribute("aria-selected", "true");
  await guest.getByRole("tab", { name: "入席" }).click();
  await guest.getByPlaceholder("房间号 r-…").fill(nextRoom);
  await guest.getByRole("button", { name: "参加", exact: true }).click();
  await expect(actor.locator(".seat-list li")).toHaveCount(2);
  for (const context of contexts) await context.close();
});

test("已有三人时补满 Bot 仍填到房间定员", async ({ browser }) => {
  const context = await browser.newContext();
  const host = await seatPlayer(context, `満席${stamp}`);
  await host.getByLabel("定员").selectOption("8");
  await host.getByRole("button", { name: "开宴" }).click();
  await host.getByRole("button", { name: "添加电脑" }).click();
  await expect(host.locator(".seat-list li")).toHaveCount(2);
  await host.getByRole("button", { name: "添加电脑" }).click();
  await expect(host.locator(".seat-list li")).toHaveCount(3);
  await host.getByRole("button", { name: "补满房间" }).click();
  await expect(host.locator(".seat-list li")).toHaveCount(8);
  await expect(host.locator(".seat-list li.is-bot")).toHaveCount(7);
  await expect(host.getByRole("button", { name: "补满房间" })).toBeDisabled();
  await context.close();
});

test("房主可以用两个测试 Bot 开局并查看完整角色说明", async ({ browser }) => {
  const context = await browser.newContext();
  const host = await seatPlayer(context, `Bot検証${stamp}`);

  await host.getByLabel("定员").selectOption("3");
  await host.getByLabel("难度").selectOption("basic");
  // 两名电脑先行动，真人有两张符卡可查看。
  await host.getByLabel("种子（可空）").fill("98");
  await host.getByRole("button", { name: "开宴" }).click();
  await host.getByRole("button", { name: "补满房间" }).click();

  await expect(host.locator(".seat-list li")).toHaveCount(3);
  await expect(host.locator(".seat-list li.is-bot")).toHaveCount(2);
  await expect(host.locator(".seat-list li.is-bot").first()).toContainText("电脑");
  await expect(host.getByRole("button", { name: "添加电脑" })).toBeDisabled();

  await host.getByRole("button", { name: "准备" }).click();
  await expect(host.getByRole("button", { name: "开始对局" })).toBeEnabled();
  await host.getByRole("button", { name: "开始对局" }).click();
  await expect(host.locator(".player-panel")).toHaveCount(3);
  await expect(host.locator(".spell-card")).toHaveCount(2);

  // 固定种子下 Bot 先行动；Server 应自动完成合法动作并把手番交给唯一真人。
  await expect(host.locator(".sequence-dice.is-ready")).toBeVisible({ timeout: 30_000 });
  await host.getByRole("button", { name: "对局记录" }).press("Enter");
  await expect(host.locator(".log-list")).toContainText(/测试 Bot .*?(掷出|结束回合)/);
  await host.keyboard.press("Escape");
  // 先在移动阶段检查立绘与双击公开。落位后本人可能成为永远亭的合法目标，单击会选择效果。
  const ownSeat = host.locator(".player-panel.is-me .player-seal");
  const surface = ownSeat.locator(".player-card-media img");
  await expect(surface).toHaveAttribute("src", /\/portraits\/[^/]+-bust\.webp$/);
  await expect(surface).toHaveCSS("filter", /brightness\(0\./);
  const ownSeatBox = await ownSeat.boundingBox();
  expect(ownSeatBox).not.toBeNull();
  await ownSeat.hover();
  const roleTip = host.locator(".tip-stack.layout-card");
  await expect(roleTip).toHaveCount(1);
  await expect(host.locator(".tip-secondary")).toHaveCount(0);
  await expect(host.locator(".tip-art img")).toBeVisible();
  const reviewedRoleCopy = host.locator(".tip-reviewed-copy");
  await expect(reviewedRoleCopy).toContainText("【胜利条件】");
  await expect(reviewedRoleCopy).toContainText("【特殊能力】");
  await expect(reviewedRoleCopy.locator(".reviewed-run.tone-value").first()).toBeVisible();
  const roleTipBox = await roleTip.boundingBox();
  expect(roleTipBox).not.toBeNull();
  const rolePointer = {
    x: ownSeatBox!.x + ownSeatBox!.width / 2,
    y: ownSeatBox!.y + ownSeatBox!.height / 2,
  };
  expect(
    rolePointer.x >= roleTipBox!.x &&
      rolePointer.x <= roleTipBox!.x + roleTipBox!.width &&
      rolePointer.y >= roleTipBox!.y &&
      rolePointer.y <= roleTipBox!.y + roleTipBox!.height,
  ).toBe(false);
  const previewWidth = await host.locator(".tip-art img").evaluate((image) => image.getBoundingClientRect().width);
  expect(previewWidth).toBeGreaterThanOrEqual(150);

  await ownSeat.click();
  await expect(ownSeat).not.toHaveClass(/is-revealed/);
  await ownSeat.dblclick();
  await expect(ownSeat).toHaveClass(/is-revealed/);
  await expect(surface).toHaveAttribute("src",/^\/portraits\/.+-bust\.webp$/);
  await expect(host.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
  await host.locator("body").hover({ position: { x: 4, y: 4 } });
  await ownSeat.hover();
  await expect(host.locator(".tip-panel")).toContainText("【特殊能力】");
  await expect(host.locator(".tip-art img")).toHaveAttribute("src", /\/cards\/.+\.webp$/);

  await ownSeat.click();
  const detailFace = host.locator(".player-drawer.is-open .inspector-role .card-face");
  await expect(detailFace).toBeVisible();
  const framing = await detailFace.evaluate((element) => {
    const image = element as HTMLImageElement;
    const art = image.getBoundingClientRect();
    const card = image.closest("figure")!.getBoundingClientRect();
    return {
      ratio: art.width / art.height,
      naturalRatio: image.naturalWidth / image.naturalHeight,
      inside: art.left >= card.left - 1 && art.right <= card.right + 1
        && art.top >= card.top - 1 && art.bottom <= card.bottom + 1,
    };
  });
  expect(framing.ratio).toBeCloseTo(framing.naturalRatio, 3);
  expect(framing.inside).toBe(true);
  await host.getByRole("button", { name: "关闭角色卡" }).click();
  await host.locator(".sequence-dice.is-ready").getByRole("button", { name: "掷 D4 + D6 移动" }).click();
  await expect(host.locator(".sequence-dice.is-ready")).toHaveCount(0);
  await expect(host.locator(".table-layout")).toHaveAttribute("aria-busy", "false");

  await context.close();
});

test("命莲寺卡从牌堆直达手牌，未经点选即可拖给目标，记录只在详情中", async ({ browser }) => {
  const names = [`手牌甲${stamp}`, `手牌乙${stamp}`, `手牌丙${stamp}`];
  const contexts = await Promise.all([0, 1, 2].map(() => browser.newContext()));
  const pages: Page[] = [];
  for (const [index, context] of contexts.entries()) {
    pages.push(await seatPlayer(context, names[index] ?? "名無し"));
  }

  const host = pages[0]!;
  const observer = pages[2]!;
  const seen: string[] = [];
  observer.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/cards/kleinji_")) seen.push(path);
  });
  await host.getByLabel("宴席之名").fill(`手牌検証${stamp}`);
  await host.getByLabel("难度").selectOption("basic");
  await host.getByLabel("种子（可空）").fill("466");
  await host.getByRole("button", { name: "开宴" }).click();
  const roomCode = await host.locator(".room-head code").innerText();
  for (const page of pages.slice(1)) {
    await page.getByRole("tab", { name: "入席" }).click();
    await page.getByPlaceholder("房间号 r-…").fill(roomCode);
    await page.getByRole("button", { name: "参加", exact: true }).click();
  }
  for (const page of pages) {
    await page.getByRole("button", { name: "准备" }).click();
  }
  await host.getByRole("button", { name: "开始对局" }).click();
  await expect(host.locator(".sequence-dice.is-ready")).toBeVisible({ timeout: 20_000 });
  await expect(host.locator(".status-round")).toContainText("第 1 回合");
  const kleinDeck = host.locator('[data-deck="kleinji"]');
  const kleinDeckBox = await kleinDeck.boundingBox();
  expect(kleinDeckBox).not.toBeNull();
  expect(kleinDeckBox!.width / kleinDeckBox!.height).toBeCloseTo(560 / 806, 2);
  const kleinBefore = Number(await kleinDeck.locator(".deck-count").innerText());
  await host.locator(".sequence-dice.is-ready").getByRole("button", { name: "掷 D4 + D6 移动" }).click();
  await expect(kleinDeck).toHaveClass(/is-draggable/);
  await kleinDeck.click();

  const draw = host.locator("[data-card-flight]");
  await expect(draw).toBeVisible();
  const drawnId = await draw.getAttribute("data-card-flight");
  expect(drawnId).toMatch(/^kleinji_[a-z0-9_-]+$/);
  const handCard = host.locator(`.hand-card[data-hand-card="${drawnId}"]`);
  const travel = await draw.evaluate((node) => {
    const animation = node.getAnimations()[0]!;
    animation.pause();
    const box = (element: Element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    };
    animation.currentTime = 0;
    const source = box(node);
    const deck = box(document.querySelector('.deck[data-deck="kleinji"] .card-back-art')!);
    animation.currentTime = Number(animation.effect!.getTiming().duration);
    const landing = box(node);
    const hand = box(document.querySelector(".hand-card[data-card-landing] .card-face")!);
    return { source, deck, landing, hand };
  });
  for (const dimension of ["x", "y", "width", "height"] as const) {
    expect(Math.abs(travel.source[dimension] - travel.deck[dimension])).toBeLessThan(1);
    expect(Math.abs(travel.landing[dimension] - travel.hand[dimension])).toBeLessThan(1);
  }
  // A suspended animation (e.g. a background tab) must not release the next action.
  await host.waitForTimeout(1200);
  await expect(draw).toBeVisible();
  await expect(host.locator(".table-layout")).toHaveAttribute("aria-busy", "true");
  await draw.evaluate((node) => node.getAnimations()[0]!.finish());
  await expect
    .poll(async () => Number(await kleinDeck.locator(".deck-count").innerText()))
    .toBe(kleinBefore - 1);
  await expect(host.locator(".table-layout")).toHaveAttribute("aria-busy", "false", {timeout: 1800});
  await expect(handCard).toBeVisible();
  await expect(handCard.locator("img")).toHaveAttribute("src", new RegExp(`/cards/${drawnId}\\.webp$`));
  await expect(draw).toBeHidden();

  const handZone = host.locator(".table-stage > .player-hand-fan");
  await expect(handZone).toBeVisible();
  await expect(handZone.locator(".hand-zone-handle")).toContainText("手牌 1");
  await expect.poll(() => handCard.evaluate(node => {
    const r = node.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= innerHeight + 1 && node.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2));
  })).toBe(true);
  await host.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => host.evaluate(() => {
    const hand = document.querySelector<HTMLElement>(".table-stage > .player-hand-fan")!.getBoundingClientRect();
    const hud = document.querySelector<HTMLElement>(".table-console > .player-hud")!.getBoundingClientRect();
    return {
      aboveHud: hand.bottom <= hud.top + 5,
      insideViewport: hand.left >= 0 && hand.right <= innerWidth,
    };
  })).toEqual({ aboveHud: true, insideViewport: true });
  await host.setViewportSize({ width: 1440, height: 1100 });
  await handZone.hover({ position: { x: 8, y: 8 } });

  await handCard.hover();

  await expect(handCard).toHaveClass(/is-draggable/);
  await expect(host.getByRole("tooltip")).toContainText("手牌");
  await expect.poll(() => handCard.evaluate(card => {
    const face = card.querySelector("img")!.getBoundingClientRect();
    const tip = document.querySelector('[role="tooltip"]')!.getBoundingClientRect();
    const gap = Math.max(face.left - tip.right, tip.left - face.right);
    return face.width > card.getBoundingClientRect().width * 1.4 && gap >= 0 && gap < 13;
  })).toBe(true);
  await expect(host.locator(".hand-zone-handle")).toHaveAttribute("aria-expanded", "false");

  const target = host.locator(".player-panel").filter({ hasText: names[1]! }).locator(".player-seal");
  const sourceBox = await handCard.boundingBox();
  const targetBox = await target.boundingBox();
  expect(sourceBox).not.toBeNull();
  expect(targetBox).not.toBeNull();
  await host.mouse.move(
    sourceBox!.x + sourceBox!.width / 2,
    sourceBox!.y + sourceBox!.height / 2,
  );
  await host.mouse.down();
  await host.mouse.move(
    targetBox!.x + targetBox!.width / 2,
    targetBox!.y + targetBox!.height / 2,
    { steps: 12 },
  );
  await expect(host.locator(".player-panel.is-targetable")).toHaveCount(2);
  await expect(host.locator('[data-drop="table"]')).toBeVisible();
  const draggedCard = host.locator(".drag-ghost.is-card");
  await expect(draggedCard).toBeVisible();
  await expect(draggedCard.locator("img")).toHaveAttribute(
    "src",
    /\/cards\/kleinji_[a-z0-9_-]+\.webp$/,
  );
  await host.mouse.up();

  await expect(handCard).toHaveCount(0);
  const receiver = pages[1]!;
  await expect(receiver.locator(".hand-card")).toHaveCount(0);
  await expect(receiver.locator("[data-transient-card] img")).toHaveAttribute(
    "src",
    /\/cards\/kleinji_[a-z0-9_-]+\.webp$/,
  );
  await expect(receiver.locator(".prompt-panel")).toHaveCount(0);
  // 卡牌说明可在飞行动画中查看，但响应提交仍需等待动作锁解除。
  await expect(receiver.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
  // 此局的 A2 命中收卡者，不能用「什么都不会发生」替代必须执行的伤害。
  await expect(receiver.getByRole("button", { name: /什么都不会发生/ })).toHaveCount(0);
  await receiver.getByRole("button", { name: "遵从指示" }).click();
  await expect(host.getByRole("button", { name: /2 号 .*受伤 1，查看角色/ })).toBeVisible();

  await expect(host.locator(".status-phase")).toContainText("攻击");
  for (const participant of [host, receiver]) {
    await expect(participant.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
    await expect(participant.locator(".player-hand-fan")).toHaveCount(0);
    await participant.getByRole("button", { name: /角色详情/ }).click();
    await participant.locator(".inspector-record-card").last().hover();
    const history = participant.locator(".tip-panel");
    await expect(history).toContainText(names[0]!);
    await expect(history).toContainText(names[1]!);
    await expect(history).toContainText("宣言「遵从指示」");
    await participant.mouse.move(4, 4);
    await participant.getByRole("button", { name: "关闭角色卡" }).click();
  }
  await expect(observer.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
  await expect(observer.locator(".inspector-record-card, .hand-card, [data-transient-card], [data-card-flight]")).toHaveCount(0);
  expect(await observer.locator("body").innerHTML()).not.toContain(drawnId!);
  expect(await observer.locator("body").ariaSnapshot()).not.toContain(drawnId!);
  expect(seen).toEqual([]);
  await host.reload();
  await host.getByRole("button", { name: /角色详情/ }).click();
  await host.locator(".inspector-record-card").last().focus();
  await expect(host.locator(".tip-panel")).toContainText("宣言「遵从指示」");
  await host.keyboard.press("Escape");
  await expect(host.locator(".tip-panel")).toHaveCount(0);
  await host.getByRole("button", { name: "关闭角色卡" }).click();
  const attackTarget = host.locator(".player-panel.is-targetable").first();
  await expect(attackTarget).toBeVisible();
  await attackTarget.click();
  await expect(host.locator(".sequence-dice.is-attack-roll")).toBeVisible();

  for (const context of contexts) await context.close();
});
