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
  await expect(host.locator(".area-name")).toHaveCount(0);
  await expect(host.locator(".place-effect-caption")).toHaveCount(6);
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

  // 固定种子下先手移动到博丽神社：抵达后自动从对应牌堆抽牌，再直接进入第一回合攻击步骤。
  const hakureiDeck = actor.locator('[data-deck="hakurei"]');
  const hakureiBefore = Number(await hakureiDeck.locator(".deck-count").innerText());
  const roll = actor.getByRole("button", { name: "掷 D4 + D6 移动", exact: true });
  await expect(roll.locator(".die-model-d4 svg path")).toHaveCount(1);
  await expect(roll.locator(".die-model-d6 svg rect")).toHaveCount(1);
  await roll.click();
  await expect(actor.locator(".sequence-dice .die-d4 b")).toHaveText(/^[1-4]$/);
  await expect(actor.locator(".sequence-dice .die-d6 b")).toHaveText(/^[1-6]$/);

  const draw = actor.locator(".sequence-card");
  await expect(draw).toBeVisible({ timeout: 15_000 });
  await expect(draw.locator(".drawn-card img")).toHaveAttribute(
    "src",
    /\/cards\/hakurei_[a-z0-9_-]+\.webp$/,
  );
  await expect
    .poll(() =>
      draw.locator(".drawn-card").evaluate((card) => {
        const style = getComputedStyle(card);
        return `${style.getPropertyValue("--draw-from-x")}|${style.getPropertyValue("--draw-from-y")}`;
      }),
    )
    .not.toBe("0px|30vh");
  await expect
    .poll(async () => Number(await hakureiDeck.locator(".deck-count").innerText()))
    .toBe(hakureiBefore - 1);
  await expect(actor.locator(".phase-track li.is-active")).toContainText("攻击");
  await expect(actor.locator(".status-guidance")).toContainText("点击高亮玩家");
  await expect(actor.locator(".log-list")).toContainText("翻开卡牌");
  await expect(actor.getByRole("button", { name: "结束回合", exact: true })).toBeVisible();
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
  const ownSeatBox = await ownSeat.boundingBox();
  expect(ownSeatBox).not.toBeNull();
  await ownSeat.hover();
  const roleTip = host.locator(".tip-stack.layout-card");
  await expect(roleTip).toHaveCount(1);
  await expect(host.locator(".tip-secondary")).toHaveCount(0);
  await expect(host.locator(".tip-art img")).toBeVisible();
  await expect(host.locator(".tip-level-label")).toContainText(["角色技能", "胜利条件"]);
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

  await host.locator(".role-object").click();
  await expect(ownSeat).toHaveClass(/is-revealed/);
  await host.locator("body").hover({ position: { x: 4, y: 4 } });
  await ownSeat.hover();
  await expect(host.locator(".tip-panel")).toContainText("角色技能");
  await expect(host.locator(".tip-art img")).toHaveAttribute("src", /\/cards\/.+\.webp$/);

  await context.close();
});

test("命莲寺卡进入弧形手牌并可拖出，第一回合可攻击", async ({ browser }) => {
  const names = [`手牌甲${stamp}`, `手牌乙${stamp}`, `手牌丙${stamp}`];
  const contexts = await Promise.all([0, 1, 2].map(() => browser.newContext()));
  const pages: Page[] = [];
  for (const [index, context] of contexts.entries()) {
    pages.push(await seatPlayer(context, names[index] ?? "名無し"));
  }

  const host = pages[0]!;
  await host.getByLabel("宴席之名").fill(`手牌検証${stamp}`);
  await host.getByLabel("难度").selectOption("basic");
  await host.getByLabel("种子（可空）").fill("56");
  await host.getByRole("button", { name: "開宴" }).click();
  const roomCode = await host.locator(".room-head code").innerText();
  for (const page of pages.slice(1)) {
    await page.getByPlaceholder("房间号 r-…").fill(roomCode);
    await page.getByRole("button", { name: "参加", exact: true }).click();
  }
  for (const page of pages) {
    await page.getByRole("button", { name: "準備完了" }).click();
  }
  await host.getByRole("button", { name: "開始対局" }).click();
  await expect(host.locator(".player-panel.is-me.is-turn")).toBeVisible();
  await expect(host.locator(".status-round")).toContainText("第 1 回合");
  const kleinDeck = host.locator('[data-deck="kleinji"]');
  const kleinBefore = Number(await kleinDeck.locator(".deck-count").innerText());
  await host.getByRole("button", { name: "掷 D4 + D6 移动", exact: true }).click();

  const draw = host.locator(".sequence-card");
  await expect(draw).toBeVisible({ timeout: 15_000 });
  await expect(draw.locator(".drawn-card")).toHaveClass(/to-hand/);
  await expect(draw.locator(".drawn-card img")).toHaveAttribute(
    "src",
    /\/cards\/kleinji_[a-z0-9_-]+\.webp$/,
  );
  await expect
    .poll(async () => Number(await kleinDeck.locator(".deck-count").innerText()))
    .toBe(kleinBefore - 1);

  const handCard = host.locator(".hand-card.is-playable");
  await expect(handCard).toBeVisible();
  await expect(handCard.locator("img")).toHaveAttribute(
    "src",
    /\/cards\/kleinji_[a-z0-9_-]+\.webp$/,
  );
  await expect(handCard.locator("img")).not.toHaveAttribute("src", /art_/);
  await expect(draw).toBeHidden({ timeout: 10_000 });

  const beforeHover = await handCard.boundingBox();
  expect(beforeHover).not.toBeNull();
  await handCard.hover();
  await expect
    .poll(async () => (await handCard.boundingBox())?.width ?? 0)
    .toBeGreaterThan(beforeHover!.width * 1.25);
  const afterHover = await handCard.boundingBox();
  expect(afterHover).not.toBeNull();
  expect(afterHover!.y).toBeLessThan(beforeHover!.y - 20);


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
  await host.mouse.up();

  await expect(handCard).toHaveCount(0);
  const receiver = pages[1]!;
  await expect(receiver.locator(".prompt-panel.is-presentation")).toBeVisible();
  await expect(receiver.locator(".prompt-card img")).toHaveAttribute(
    "src",
    /\/cards\/kleinji_[a-z0-9_-]+\.webp$/,
  );
  await receiver.getByRole("button", { name: /什么都不会发生/ }).click();

  await expect(host.locator(".phase-track li.is-active")).toContainText("攻击");
  const attackTarget = host.locator(".player-panel.is-targetable").filter({ hasText: names[2]! });
  await expect(attackTarget).toBeVisible();
  await attackTarget.click();
  await expect(host.locator(".sequence-dice.is-attack-roll")).toBeVisible();

  for (const context of contexts) await context.close();
});
