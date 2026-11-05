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
  await expect(page.getByRole("tab", { name: "開宴" })).toHaveAttribute("aria-selected", "true");
  return page;
}

test("大厅在同一面板切换開宴与入席，并保留表单输入", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await seatPlayer(context, `切替${stamp}`);
  const createTab = page.getByRole("tab", { name: "開宴" });
  const joinTab = page.getByRole("tab", { name: "入席" });
  await expect(page.locator(".lobby-room-browser .lobby-block")).toHaveCount(1);
  await expect(createTab).toHaveAttribute("aria-selected", "true");
  await page.getByLabel("宴席之名").fill("保留的宴席名");
  await joinTab.click();
  await expect(page.getByRole("tabpanel", { name: "入席" })).toBeVisible();
  await expect(page.getByRole("tabpanel", { name: "開宴" })).toBeHidden();
  await expect(page.getByPlaceholder("房间号 r-…")).toBeVisible();
  await joinTab.press("ArrowLeft");
  await expect(createTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("宴席之名")).toHaveValue("保留的宴席名");
  await context.close();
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
  await host.getByRole("button", { name: "開宴" }).click();
  const roomCode = await host.locator(".room-head code").innerText();
  expect(roomCode).toMatch(/^r-/);

  // 乙、丙按房间号入席
  for (const page of pages.slice(1)) {
    await page.getByRole("tab", { name: "入席" }).click();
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
  const diceRailLayout = await actor.evaluate(() => {
    const tray = document.querySelector<HTMLElement>(".sequence-dice .dice-tray")!.getBoundingClientRect();
    const pieces = [...document.querySelectorAll<HTMLElement>(".table-arena > .board .player-piece")]
      .map((piece) => piece.getBoundingClientRect());
    const otherPrompts = [...document.querySelectorAll<HTMLElement>(".place-arrival-effect, .place-arrival-card")]
      .map((prompt) => prompt.getBoundingClientRect());
    const overlaps = (left: DOMRect, right: DOMRect) =>
      left.left < right.right && left.right > right.left && left.top < right.bottom && left.bottom > right.top;
    return {
      centered: Math.abs(tray.left + tray.width / 2 - window.innerWidth / 2) < 3,
      originalShape: tray.width < 440 && tray.height >= 160,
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
  await expect(placeArrival.locator(".place-arrival-card .place-card")).toHaveCount(1);
  await expect(placeArrival.locator(".place-arrival-effect-copy")).toContainText("场所效果");
  await expect(placeArrival.locator(".place-arrival-effect-copy span")).not.toHaveText("");
  const spatialLayout = await actor.evaluate(() => {
    const rect = (selector: string) => document.querySelector<HTMLElement>(selector)!.getBoundingClientRect();
    const placeRects = [...document.querySelectorAll<HTMLElement>(".table-arena > .board .place-card")]
      .map((card) => card.getBoundingClientRect());
    const deckRects = [...document.querySelectorAll<HTMLElement>(".table-arena > .decks .deck-slot")]
      .map((slot) => slot.getBoundingClientRect());
    const placeTop = Math.min(...placeRects.map((box) => box.top));
    const placeBottom = Math.max(...placeRects.map((box) => box.bottom));
    const placeLeft = Math.min(...placeRects.map((box) => box.left));
    const placeRight = Math.max(...placeRects.map((box) => box.right));
    const areaRects = [...document.querySelectorAll<HTMLElement>(".table-arena > .board > .area")]
      .map((area) => area.getBoundingClientRect());
    const overlaps = (left: DOMRect, right: DOMRect) =>
      left.left < right.right && left.right > right.left && left.top < right.bottom && left.bottom > right.top;
    return {
      decksClearPlaces: deckRects.every((deck) => placeRects.every((place) => !overlaps(deck, place))),
      decksVertical: deckRects[0]!.top < deckRects[1]!.top && deckRects[1]!.top < deckRects[2]!.top,
      decksAligned: Math.max(...deckRects.map((box) => box.left)) - Math.min(...deckRects.map((box) => box.left)) < 3,
      triangle: areaRects[1]!.top + 20 < areaRects[0]!.top &&
        areaRects[1]!.top + 20 < areaRects[2]!.top &&
        areaRects[0]!.left < areaRects[1]!.left && areaRects[1]!.left < areaRects[2]!.left,
      areasClear: areaRects.every((area, index) =>
        areaRects.every((other, otherIndex) => index === otherIndex || !overlaps(area, other))),
      lowerAligned: Math.abs(areaRects[0]!.top - areaRects[2]!.top) < 3,
      lowerLeftCenter: areaRects[0]!.left + areaRects[0]!.width / 2,
      lowerRowTop: Math.min(areaRects[0]!.top, areaRects[2]!.top),
      lowerRowBottom: Math.max(areaRects[0]!.bottom, areaRects[2]!.bottom),
      minPlaceWidth: Math.min(...placeRects.map((place) => place.width)),
      placeTop,
      placeBottom,
      placeCenter: (placeLeft + placeRight) / 2,
      piecesClearPreview: [...document.querySelectorAll<HTMLElement>(".table-arena > .board .player-piece")]
        .map((piece) => piece.getBoundingClientRect())
        .every((piece) => !overlaps(piece, rect(".place-arrival-card"))),
      piecesClearGuidance: [...document.querySelectorAll<HTMLElement>(".table-arena > .board .player-piece")]
        .map((piece) => piece.getBoundingClientRect())
        .every((piece) => !overlaps(piece, rect(".place-arrival-effect"))),
      preview: rect(".place-arrival-card"),
      guidance: rect(".place-arrival-effect"),
    };
  });
  expect(spatialLayout.decksClearPlaces).toBe(true);
  expect(spatialLayout.decksVertical).toBe(true);
  expect(spatialLayout.decksAligned).toBe(true);
  expect(spatialLayout.triangle).toBe(true);
  expect(spatialLayout.areasClear).toBe(true);
  expect(spatialLayout.lowerAligned).toBe(true);
  expect(spatialLayout.minPlaceWidth).toBeGreaterThan(180);
  expect(spatialLayout.piecesClearPreview).toBe(true);
  expect(spatialLayout.piecesClearGuidance).toBe(true);
  expect(spatialLayout.guidance.width).toBeGreaterThan(700);
  expect(Math.abs(spatialLayout.guidance.x + spatialLayout.guidance.width / 2 - 720)).toBeLessThan(3);
  expect(spatialLayout.preview.width).toBeGreaterThan(150);
  expect(spatialLayout.preview.left).toBeGreaterThan(spatialLayout.guidance.left);
  expect(spatialLayout.preview.right).toBeLessThan(spatialLayout.guidance.right);
  await actor.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => actor.evaluate(() => {
    const boardCards = [...document.querySelectorAll<HTMLElement>(".table-arena > .board .place-card")]
      .map((card) => card.getBoundingClientRect());
    const deckSlots = [...document.querySelectorAll<HTMLElement>(".table-arena > .decks .deck-slot")]
      .map((slot) => slot.getBoundingClientRect());
    const preview = document.querySelector<HTMLElement>(".place-arrival-card")!.getBoundingClientRect();
    const guidance = document.querySelector<HTMLElement>(".place-arrival-effect")!.getBoundingClientRect();
    const overlaps = (left: DOMRect, right: DOMRect) =>
      left.left < right.right && left.right > right.left && left.top < right.bottom && left.bottom > right.top;
    return {
      decksClearPlaces: deckSlots.every((deck) => boardCards.every((place) => !overlaps(deck, place))),
      previewClearPlaces: boardCards.every((place) => !overlaps(preview, place)),
      guidanceClearPlaces: boardCards.every((place) => !overlaps(guidance, place)),
      sideBySide: preview.right <= guidance.left,
      insideViewport: preview.left >= 0 && guidance.right <= window.innerWidth && guidance.bottom <= window.innerHeight,
    };
  })).toEqual({
    decksClearPlaces: true,
    previewClearPlaces: true,
    guidanceClearPlaces: true,
    sideBySide: true,
    insideViewport: true,
  });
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
  await expect(attackNotice.locator(".place-arrival-effect-copy")).toContainText("攻击方法");
  await expect(actor.locator(".action-guide")).toHaveClass(/is-active/);
  await expect(actor.locator(".action-guide")).toHaveCSS("opacity", "1");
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
  await actor.getByRole("button", { name: "離席" }).click();
  await expect(actor.getByRole("tab", { name: "開宴" })).toHaveAttribute("aria-selected", "true");
  await actor.getByLabel("宴席之名").fill(`新宴${stamp}`);
  await actor.getByRole("button", { name: "開宴" }).click();
  const nextRoom = await actor.locator(".room-head code").innerText();
  expect(nextRoom).not.toBe(roomCode);
  await actor.reload();
  await expect(actor.locator(".room-head code")).toHaveText(nextRoom);
  const guest = pages[(actorIndex + 1) % pages.length]!;
  await guest.getByRole("button", { name: "離席" }).click();
  await expect(guest.getByRole("tab", { name: "開宴" })).toHaveAttribute("aria-selected", "true");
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

test("命莲寺卡可保留在弧形手牌，主动打出后再拖给目标", async ({ browser }) => {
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
    await page.getByRole("tab", { name: "入席" }).click();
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
  const drawnId = await draw.getAttribute("data-card-flight");
  expect(drawnId).toMatch(/^kleinji_[a-z0-9_-]+$/);
  const drawnNotice = host.locator(".drawn-card-notice");
  await expect(drawnNotice).toHaveClass(/is-arriving/);
  await expect(drawnNotice).toHaveAttribute("data-card-notice", drawnId!);
  await expect(drawnNotice.locator(".drawn-card-preview .card-face")).toHaveAttribute(
    "src",
    new RegExp(`/cards/${drawnId}\\.webp$`),
  );
  await expect(host.locator(".hand-card")).toHaveCount(0);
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
    const display = box(document.querySelector(".drawn-card-preview .card-face")!);
    return { source, deck, landing, display };
  });
  for (const dimension of ["x", "y", "width", "height"] as const) {
    expect(Math.abs(travel.source[dimension] - travel.deck[dimension])).toBeLessThan(1);
    expect(Math.abs(travel.landing[dimension] - travel.display[dimension])).toBeLessThan(1);
  }
  // A suspended animation (e.g. a background tab) must not release the next action.
  await host.waitForTimeout(1200);
  await expect(draw).toBeVisible();
  await expect(host.locator(".table-layout")).toHaveAttribute("aria-busy", "true");
  await draw.evaluate((node) => node.getAnimations()[0]!.finish());
  await expect
    .poll(async () => Number(await kleinDeck.locator(".deck-count").innerText()))
    .toBe(kleinBefore - 1);
  await expect(drawnNotice).toHaveClass(/is-ready/);
  await expect(drawnNotice).toHaveAttribute("data-ready", "true");
  await expect(host.locator(".hand-card")).toHaveCount(0);
  const displayBox = await drawnNotice.locator(".drawn-card-preview .card-face").boundingBox();
  expect(displayBox).not.toBeNull();
  await drawnNotice.locator(".place-arrival-effect-panel").click();
  await expect(drawnNotice).toHaveCount(0);

  const delivery = host.locator(`[data-card-flight="${drawnId}"]`);
  await expect(delivery).toBeVisible();
  const handCard = host.locator(`.hand-card[data-hand-card="${drawnId}"]`);
  const deliveryTravel = await delivery.evaluate((node, source) => {
    const animation = node.getAnimations()[0]!;
    animation.pause();
    const box = (element: Element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    };
    animation.currentTime = 0;
    const start = box(node);
    animation.currentTime = Number(animation.effect!.getTiming().duration);
    const landing = box(node);
    const hand = box(document.querySelector(`[data-hand-card="${node.getAttribute("data-card-flight")}"] img`)!);
    return { start, source, landing, hand };
  }, displayBox!);
  for (const dimension of ["x", "y", "width", "height"] as const) {
    expect(Math.abs(deliveryTravel.start[dimension] - deliveryTravel.source[dimension])).toBeLessThan(1);
    expect(Math.abs(deliveryTravel.landing[dimension] - deliveryTravel.hand[dimension])).toBeLessThan(1);
  }
  await delivery.evaluate((node) => node.getAnimations()[0]!.finish());
  await expect(handCard).toBeVisible();
  await expect(handCard.locator("img")).toHaveAttribute("src", new RegExp(`/cards/${drawnId}\\.webp$`));
  await expect(delivery).toBeHidden({ timeout: 10_000 });

  const handZone = host.locator(".table-stage > .player-hand-fan");
  await expect(handZone).toBeVisible();
  await expect(handZone.getByRole("button", { name: "展开自己的手牌" })).toContainText("手牌1");
  const collapsedHand = await handCard.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { visibleHeight: Math.max(0, innerHeight - rect.top), fullHeight: rect.height };
  });
  expect(collapsedHand.visibleHeight).toBeGreaterThan(20);
  expect(collapsedHand.visibleHeight).toBeLessThan(70);
  expect(collapsedHand.fullHeight).toBeGreaterThan(170);
  await handZone.getByRole("button", { name: "展开自己的手牌" }).hover();
  await expect.poll(() => handCard.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return {
      expanded: Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top) > 170,
      clearBottom: rect.bottom <= innerHeight + 1,
    };
  })).toEqual({ expanded: true, clearBottom: true });
  await host.mouse.move(4, 4);
  await expect.poll(() => handCard.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return Math.max(0, innerHeight - rect.top) < 70;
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
  await handZone.getByRole("button", { name: "展开自己的手牌" }).hover();

  await handCard.hover();

  // 抽到白牌只收进手牌，不应立即强制选择收卡者；玩家主动点击打出后才进入交付询问。
  await expect(host.locator(".status-guidance")).not.toContainText("拖给一名其他玩家");
  await handCard.click();
  await expect(host.locator(".status-guidance")).toContainText("拖给一名其他玩家");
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
  // 卡牌说明可在飞行动画中查看，但响应提交仍需等待动作锁解除。
  await expect(receiver.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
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
