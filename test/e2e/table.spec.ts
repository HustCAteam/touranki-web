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
  await expect(page.getByRole("heading", { name: "開宴" })).toBeVisible();
  return page;
}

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
  await host.getByRole("button", { name: "開宴" }).click();
  const roomCode = await host.locator(".room-head code").innerText();
  expect(roomCode).toMatch(/^r-/);

  // 乙、丙按房间号入席
  for (const page of pages.slice(1)) {
    await page.getByPlaceholder("房间号 r-…").fill(roomCode);
    await page.getByRole("button", { name: "参加", exact: true }).click();
    await expect(page.locator(".seat-list")).toBeVisible();
  }
  await expect(host.locator(".seat-list li")).toHaveCount(3);

  // 全员准备，房主开局
  for (const page of pages) {
    await page.getByRole("button", { name: "準備完了" }).click();
  }
  await expect(host.getByRole("button", { name: "開始対局" })).toBeEnabled();
  await host.getByRole("button", { name: "開始対局" }).click();
  await expect(host.locator(".sequence-opening")).toBeVisible();

  // 棋盘：三个区域、六张场所卡、真实骰目
  const board = host.locator(".board");
  await expect(board).toBeVisible();
  await expect(host.locator(".area")).toHaveCount(3);
  await expect(host.locator(".place-card")).toHaveCount(6);
  await expect(host.getByLabel("到达点数：2、3")).toBeVisible();
  await expect(host.getByLabel("到达点数：6")).toBeVisible();
  await expect(host.getByLabel("到达点数：9")).toBeVisible();
  await expect(host.locator(".deck-slot")).toHaveCount(3);
  await expect(host.locator(".discard-pile")).toHaveCount(3);
  await expect(host.locator(".command-zone")).toHaveCount(0);
  await expect(host.locator(".player-panel")).toHaveCount(3);
  await expect(host.locator('.player-panel.is-me[data-seat-position="bottom"]')).toHaveCount(1);
  await expect(host.locator('.player-panel[data-seat-position="top-left"]')).toHaveCount(1);
  await expect(host.locator('.player-panel[data-seat-position="top-right"]')).toHaveCount(1);
  await expect(host.locator(".player-card-back")).toHaveCount(3);

  // 三人均完成开局落位；具体场所由服务端骰目决定，不绑定随机映射。
  for (const playerName of names) {
    await expect(board).toContainText(playerName);
  }

  // 卷物回补：开局落位与回合开始都是公开事件
  await expect(host.locator(".log-list")).toContainText("对局开始");
  await expect(host.locator(".log-list")).toContainText("开局落位");

  // 自己的身份是一张可查看、可在合法时直接翻开的实体卡。
  await expect(host.locator(".role-object")).toBeVisible();

  // 先手（种子 55 是第三名玩家）只在自己的标签页看到骰子；其他人只看到等待状态。
  const actorIndex = await (async () => {
    for (const [index, page] of pages.entries()) {
      if (await page.locator(".player-panel.is-me.is-turn").count()) return index;
    }
    return -1;
  })();
  expect(actorIndex).toBeGreaterThanOrEqual(0);
  const actor = pages[actorIndex]!;
  for (const [index, page] of pages.entries()) {
    const roll = page.getByRole("button", { name: "掷 D4 + D6 移动", exact: true });
    if (index === actorIndex) {
      await expect(roll).toBeVisible();
    } else {
      await expect(roll).toHaveCount(0);
      await expect(page.locator(".table-status")).toContainText("等待");
    }
  }

  // 移动使用一颗 D4 与一颗 D6；移动完成后明确进入“场所（可选）”，不会再要求确认移动。
  const roll = actor.getByRole("button", { name: "掷 D4 + D6 移动", exact: true });
  await expect(roll.locator(".die-model-d4")).toHaveText("D4");
  await expect(roll.locator(".die-model-d6")).toHaveText("D6");
  await roll.click();
  await expect(actor.locator(".sequence-dice .die-d4 b")).toHaveText(/^[1-4]$/);
  await expect(actor.locator(".sequence-dice .die-d6 b")).toHaveText(/^[1-6]$/);
  await expect
    .poll(async () =>
      (await actor.locator(".place-card.is-pickable").count()) +
      (await actor.getByRole("button", { name: "跳过场所行动", exact: true }).count()),
    )
    .toBeGreaterThan(0);
  if (await actor.locator(".place-card.is-pickable").count()) {
    await actor.locator(".place-card.is-pickable").first().click();
  }
  await expect(actor.locator(".log-list")).toContainText(/掷出|重掷/);
  await expect(actor.locator(".phase-track li.is-active")).toContainText("场所");
  await expect(actor.locator(".status-guidance")).toContainText("移动已完成");
  await expect(actor.getByRole("button", { name: "跳过场所行动", exact: true })).toBeVisible();

  for (const context of contexts) await context.close();
});

test("房主可以用两个测试 Bot 开局并查看完整角色说明", async ({ browser }) => {
  const context = await browser.newContext();
  const host = await seatPlayer(context, `Bot検証${stamp}`);

  await host.getByLabel("定员").selectOption("3");
  await host.getByLabel("难度").selectOption("basic");
  await host.getByLabel("种子（可空）").fill("55");
  await host.getByRole("button", { name: "開宴" }).click();
  await host.getByRole("button", { name: "补足至 3 人" }).click();

  await expect(host.locator(".seat-list li")).toHaveCount(3);
  await expect(host.locator(".seat-list li.is-bot")).toHaveCount(2);
  await expect(host.locator(".seat-list li.is-bot").first()).toContainText("自动操作");
  await expect(host.getByRole("button", { name: "添加 Bot" })).toBeDisabled();

  await host.getByRole("button", { name: "準備完了" }).click();
  await expect(host.getByRole("button", { name: "開始対局" })).toBeEnabled();
  await host.getByRole("button", { name: "開始対局" }).click();
  await expect(host.locator(".player-panel")).toHaveCount(3);

  // 固定种子下 Bot 先行动；Server 应自动完成合法动作并把手番交给唯一真人。
  await expect(host.locator(".player-panel.is-me.is-turn")).toBeVisible({ timeout: 20_000 });
  await expect(host.locator(".log-list")).toContainText(/测试 Bot .*?(掷出|结束回合)/);

  // 自己尚未公开的玩家卡仍可查看私有角色：一个稳定面板内同时显示大卡面、技能与胜利条件。
  const ownSeat = host.locator(".player-panel.is-me .player-seal");
  await ownSeat.hover();
  await expect(host.locator(".tip-stack.layout-card")).toHaveCount(1);
  await expect(host.locator(".tip-secondary")).toHaveCount(0);
  await expect(host.locator(".tip-art img")).toBeVisible();
  await expect(host.locator(".tip-level-label")).toContainText(["角色技能", "胜利条件"]);
  const previewWidth = await host.locator(".tip-art img").evaluate((image) => image.getBoundingClientRect().width);
  expect(previewWidth).toBeGreaterThanOrEqual(150);

  await host.locator(".role-object").click();
  await expect(ownSeat).toHaveClass(/is-revealed/);
  await host.locator("body").hover({ position: { x: 4, y: 4 } });
  await ownSeat.hover();
  await expect(host.locator(".tip-panel")).toContainText("角色技能");
  await expect(host.locator(".tip-art img")).toHaveAttribute("src", /\/cards\/.+\.webp$/);

  await context.close();
});
