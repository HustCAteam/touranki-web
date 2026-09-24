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

  // 三人均完成开局落位；具体场所由服务端骰目决定，不绑定随机映射。
  for (const playerName of names) {
    await expect(board).toContainText(playerName);
  }

  // 卷物回补：开局落位与回合开始都是公开事件
  await expect(host.locator(".log-list")).toContainText("对局开始");
  await expect(host.locator(".log-list")).toContainText("开局落位");

  // 直接操作座席原有角色卡，不再复制漂浮的公开按钮。
  await expect(host.locator(".board-role-object")).toHaveCount(0);

  for (const page of pages) await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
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
  await roll.click();
  await expect(actor.locator(".sequence-dice.is-ready")).toHaveCount(0);
  await expect(actor.locator(".sequence-dice .dice-pair")).toHaveAttribute("aria-label", /^四面骰 [1-4]，六面骰 [1-6]$/);
  await expect(actor.locator(".table-layout")).toHaveAttribute("aria-busy", "true");
  await expect(actor.locator(".player-panel.is-me.is-turn")).toBeVisible();
  const skipArea = actor.getByRole("button", { name: "跳过场所行动", exact: true });
  await skipArea.click();
  await expect(actor.locator(".status-phase")).toContainText("攻击");
  const endTurn = actor.getByRole("button", { name: "不攻击 · 结束回合", exact: true });
  await endTurn.click();
  await expect(actor.locator(".player-panel.is-me.is-turn")).toHaveCount(0);

  // 离席后同一会话能创建新房、刷新不会恢复旧局；另一名玩家可离席后加入新房。
  await actor.getByRole("button", { name: "離席" }).click();
  await expect(actor.getByRole("heading", { name: "開宴" })).toBeVisible();
  await actor.getByLabel("宴席之名").fill(`新宴${stamp}`);
  await actor.getByRole("button", { name: "開宴" }).click();
  const nextRoom = await actor.locator(".room-head code").innerText();
  expect(nextRoom).not.toBe(roomCode);
  await actor.reload();
  await expect(actor.locator(".room-head code")).toHaveText(nextRoom);
  const guest = pages[(actorIndex + 1) % pages.length]!;
  await guest.getByRole("button", { name: "離席" }).click();
  await expect(guest.getByRole("heading", { name: "開宴" })).toBeVisible();
  await guest.getByPlaceholder("房间号 r-…").fill(nextRoom);
  await guest.getByRole("button", { name: "参加", exact: true }).click();
  await expect(actor.locator(".seat-list li")).toHaveCount(2);
  for (const context of contexts) await context.close();
});

test("已有三人时补满 Bot 仍填到房间定员", async ({ browser }) => {
  const context = await browser.newContext();
  const host = await seatPlayer(context, `満席${stamp}`);
  await host.getByLabel("定员").selectOption("8");
  await host.getByRole("button", { name: "開宴" }).click();
  await host.getByRole("button", { name: "添加 Bot" }).click();
  await expect(host.locator(".seat-list li")).toHaveCount(2);
  await host.getByRole("button", { name: "添加 Bot" }).click();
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
  await host.getByLabel("种子（可空）").fill("55");
  await host.getByRole("button", { name: "開宴" }).click();
  await host.getByRole("button", { name: "补满房间" }).click();

  await expect(host.locator(".seat-list li")).toHaveCount(3);
  await expect(host.locator(".seat-list li.is-bot")).toHaveCount(2);
  await expect(host.locator(".seat-list li.is-bot").first()).toContainText("自动操作");
  await expect(host.getByRole("button", { name: "添加 Bot" })).toBeDisabled();

  await host.getByRole("button", { name: "準備完了" }).click();
  await expect(host.getByRole("button", { name: "開始対局" })).toBeEnabled();
  await host.getByRole("button", { name: "開始対局" }).click();
  await expect(host.locator(".player-panel")).toHaveCount(3);
  await expect(host.locator(".spell-card")).toHaveCount(2);

  // 固定种子下 Bot 先行动；Server 应自动完成合法动作并把手番交给唯一真人。
  await expect(host.locator(".sequence-dice.is-ready")).toBeVisible({ timeout: 30_000 });
  await expect(host.locator(".log-list")).toContainText(/测试 Bot .*?(掷出|结束回合)/);
  // 先触发骰具，等待演出结束再检查角色详情与公开身份操作。
  await host.locator(".sequence-dice.is-ready").getByRole("button", { name: "掷 D4 + D6 移动" }).click();
  await expect(host.locator(".sequence-dice.is-ready")).toHaveCount(0);
  await expect(host.locator(".table-layout")).toHaveAttribute("aria-busy", "false");

  // 自己尚未公开的玩家卡仍可查看私有角色：一个稳定面板内同时显示大卡面、技能与胜利条件。
  const ownSeat = host.locator(".player-panel.is-me .player-seal");
  const visibleOwnFace = () => ownSeat.evaluate((seal) => {
    const box = seal.getBoundingClientRect();
    const hits = document.elementsFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      .filter((element) => seal.contains(element));
    if (hits.some((element) => element.closest(".player-card-front"))) return "front";
    if (hits.some((element) => element.closest(".player-card-back"))) return "back";
    return null;
  });
  // 私有详情可查看，但桌面卡面只有公开后才翻正。
  await expect.poll(visibleOwnFace).toBe("back");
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
  await expect.poll(visibleOwnFace).toBe("front");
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
  await host.getByLabel("种子（可空）").fill("466");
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
    const hand = box(document.querySelector(".hand-card img")!);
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

  const handCard = host.locator(".hand-card.is-playable");
  await expect(handCard).toBeVisible();
  await expect(handCard.locator("img")).toHaveAttribute(
    "src",
    /\/cards\/kleinji_[a-z0-9_-]+\.webp$/,
  );
  await expect(handCard.locator("img")).not.toHaveAttribute("src", /art_/);
  await expect(draw).toBeHidden({ timeout: 10_000 });

  await handCard.hover();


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
  const draggedCard = host.locator(".drag-ghost.is-card");
  await expect(draggedCard).toBeVisible();
  await expect(draggedCard.locator("img")).toHaveAttribute(
    "src",
    /\/cards\/kleinji_[a-z0-9_-]+\.webp$/,
  );
  await host.mouse.up();

  await expect(handCard).toHaveCount(0);
  const receiver = pages[1]!;
  await expect(receiver.locator(".hand-card img")).toHaveAttribute(
    "src",
    /\/cards\/kleinji_[a-z0-9_-]+\.webp$/,
  );
  await expect(receiver.locator(".prompt-panel")).toHaveCount(0);
  await receiver.getByRole("button", { name: /什么都不会发生/ }).click();

  await expect(host.locator(".status-phase")).toContainText("攻击");
  for (const participant of [host, receiver]) {
    await expect(participant.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
    await participant.locator(".hud-record-card").last().hover();
    const history = participant.locator(".tip-panel");
    await expect(history).toContainText(names[0]!);
    await expect(history).toContainText(names[1]!);
    await expect(history).toContainText("什么都不会发生");
    await participant.mouse.move(4, 4);
  }
  await expect(pages[2]!.locator(".hud-record-card")).toHaveCount(0);
  await host.reload();
  await host.locator(".hud-record-card").last().focus();
  await expect(host.locator(".tip-panel")).toContainText("什么都不会发生");
  await host.keyboard.press("Escape");
  await expect(host.locator(".tip-panel")).toHaveCount(0);
  const attackTarget = host.locator(".player-panel.is-targetable").first();
  await expect(attackTarget).toBeVisible();
  await attackTarget.click();
  await expect(host.locator(".sequence-dice.is-attack-roll")).toBeVisible();

  for (const context of contexts) await context.close();
});
