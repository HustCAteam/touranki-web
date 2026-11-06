import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

const cards = [
  "kleinji_a2", "kleinji_a3", "kleinji_a2", "kleinji_b1",
  "kleinji_b2", "kleinji_b3", "kleinji_c1", "kleinji_c2",
  "kleinji_c3", "kleinji_d1", "kleinji_d2", "kleinji_hourin_scripture",
];

async function mountHand(page: Page) {
  await page.route("**/src/main.tsx", (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.goto("/");
  await page.evaluate(async (ids) => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const [{ default: React }, { default: { createRoot } }, { HandFan }] = await Promise.all([
      load("/node_modules/.vite/deps/react.js"), load("/node_modules/.vite/deps/react-dom_client.js"),
      load("/src/player-hud.tsx"), load("/src/styles.css"),
    ]);
    const root = document.getElementById("root")!;
    const h = React.createElement;
    const hand = ids.map((id) => ({ id, text: id }));
    const playActions = new Map(ids.map((card) => [card, { label: "打出", action: { type: "play_card", card } }]));
    const record = (action: unknown) => { root.dataset.selectedAction = JSON.stringify(action); };
    createRoot(root).render(h("div", { className: "app is-playing" },
      h("div", { className: "table-layout", style: { "--portrait-console-height": "120px" } },
        h("main", { className: "table-stage" }, h(HandFan, {
          me: "p1", handCards: hand, pendingCard: null, handPayload: null, playActions,
          pending: null, onRespond: record, onAction: (entry: { action: unknown }) => record(entry.action),
          onDragStart: () => { throw new Error("Browsing a hand must not start a drag"); }, labelOf: (id: string) => id,
        })),
      ),
    ));
  }, cards);
  await expect(page.locator(".hand-card")).toHaveCount(cards.length);
}

// Hit-test the painted card on the device, without locator auto-scroll or synthetic DOM clicks.
async function touchPoint(card: Locator) {
  return card.evaluate((element) => {
    const r = element.getBoundingClientRect();
    const y = Math.round((Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2);
    const hits: number[] = [];
    for (let x = Math.max(0, Math.ceil(r.left)); x < Math.min(innerWidth, r.right); x++) {
      if (document.elementFromPoint(x, y)?.closest(".hand-card") === element) hits.push(x);
    }
    return hits.length ? { x: hits[Math.floor(hits.length / 2)]!, y } : null;
  });
}

test("card focus chooses the full details, independent of playing the card", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mountHand(page);
  const second = page.locator('[data-hand-index="1"]');
  const details = page.getByRole("button", { name: "手牌详情" });
  await page.getByRole("button", { name: "展开自己的手牌" }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("combobox", { name: "选择手牌" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  await expect(details).toBeFocused();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".card-face")).toHaveAttribute("src", "/cards/kleinji_a3.webp");
  await expect(dialog.getByRole("heading")).toContainText("你是");
  await expect(dialog.locator(".hand-detail-copy")).not.toBeEmpty();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await page.locator('[data-hand-index="2"]').focus();
  await details.click();
  await expect(dialog.locator(".card-face")).toHaveAttribute("src", "/cards/kleinji_a2.webp");
  await dialog.getByRole("button", { name: "关闭" }).click();
  await expect(page.locator("#root")).not.toHaveAttribute("data-selected-action", /./);
  await second.press("Enter");
  await expect(page.locator("#root")).toHaveAttribute("data-selected-action", JSON.stringify({ type: "play_card", card: "kleinji_a3" }));
});

test.describe("crowded touch hand", () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, reducedMotion: "reduce" });

  test("both ends have touch targets and every occurrence can be inspected without playing it", async ({ page }) => {
    await mountHand(page);
    await page.getByRole("button", { name: "展开自己的手牌" }).tap();
    const pick = page.getByRole("combobox", { name: "选择手牌" });
    await expect(pick).toBeVisible();
    for (const index of [0, cards.length - 1]) {
      const card = page.locator(`[data-hand-index="${index}"]`);
      const bounds = await card.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320);
      expect(await touchPoint(card)).not.toBeNull();
    }
    for (const index of [2, 1, cards.length - 1]) {
      await pick.selectOption(String(index));
      await page.getByRole("button", { name: "手牌详情" }).tap();
      const dialog = page.getByRole("dialog");
      await expect(dialog.locator(".card-face")).toHaveAttribute("src", `/cards/${cards[index]}.webp`);
      await dialog.getByRole("button", { name: "关闭" }).tap();
      await expect(page.locator(`[data-hand-index="${index}"]`)).toHaveAttribute("data-selected", "true");
    }
    await expect(page.locator("#root")).not.toHaveAttribute("data-selected-action", /./);
    for (const index of [cards.length - 1, 0]) {
      const card = page.locator(`[data-hand-index="${index}"]`);
      const point = await touchPoint(card);
      expect(point).not.toBeNull();
      await page.touchscreen.tap(point!.x, point!.y);
      await expect(page.locator("#root")).toHaveAttribute("data-selected-action", JSON.stringify({ type: "play_card", card: cards[index] }));
    }
  });
});
