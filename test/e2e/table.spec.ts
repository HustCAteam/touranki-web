// 端到端：三名玩家在真浏览器里走完「入席 → 开宴 → 就座 → 准备 → 开局 → 掷骰移动」。
//
// 注意事项：这里连的是真的 touranki-server（Playwright 的 webServer 会拉起它），
// 所以断言只依赖服务端下发的数据（场所、骰目、事件），不假设任何隐藏信息。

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

  // 棋盘：三个区域、六张场所卡、真实骰目
  const board = host.locator(".board");
  await expect(board).toBeVisible();
  await expect(host.locator(".area")).toHaveCount(3);
  await expect(host.locator(".place-card")).toHaveCount(6);
  await expect(host.locator(".place-card", { hasText: "命莲寺" })).toContainText("二三");
  await expect(host.locator(".place-card", { hasText: "博丽神社" })).toContainText("六");
  await expect(host.locator(".place-card", { hasText: "永远亭" })).toContainText("九");

  // 开局落位：种子 55 下三人分别在守矢神社 / 永远亭 / 博丽神社
  await expect(host.locator(".place-card", { hasText: "守矢神社" })).toContainText(names[0]!);
  await expect(host.locator(".place-card", { hasText: "永远亭" })).toContainText(names[1]!);
  await expect(host.locator(".place-card", { hasText: "博丽神社" })).toContainText(names[2]!);

  // 卷物回补：开局落位与回合开始都是公开事件
  await expect(host.locator(".log-list")).toContainText("对局开始");
  await expect(host.locator(".log-list")).toContainText("开局落位");

  // 自己的身份卡只在自己这一侧可见
  await expect(host.locator(".role-card")).not.toContainText("身份未明");
  await expect(host.locator(".role-card")).toContainText("体力");

  // 合法性完全由服务端的 legal_actions 决定：非当事人的标签页不该出现任何动作按钮
  for (const [index, page] of pages.entries()) {
    if (index === 2) continue;
    await expect(page.locator(".action-bar button")).toHaveCount(0);
    await expect(page.locator(".hint.is-center")).toContainText("等待");
  }
  await expect(pages[2]!.locator(".action-bar")).toContainText("擲骰移動");

  // 先手（种子 55 是第三名玩家）掷骰移动：无论是直接落位还是弹出选点，都必须写进卷物
  const actorIndex = await (async () => {
    for (const [index, page] of pages.entries()) {
      if (await page.locator(".player-panel.is-me.is-turn").count()) return index;
    }
    return -1;
  })();
  expect(actorIndex).toBe(2);
  const actor = pages[actorIndex]!;
  await actor.locator(".action-bar").getByRole("button", { name: "擲骰移動" }).click();
  await expect(actor.locator(".prompt-panel, .action-bar")).toBeVisible();
  if (await actor.locator(".prompt-panel").count()) {
    await actor.locator(".prompt-options button").first().click();
  }
  await expect(actor.locator(".log-list")).toContainText(/掷出|重掷/);
  await expect(actor.locator(".status-stamp")).toHaveText(/場所|攻撃/);

  for (const context of contexts) await context.close();
});
