import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import type { KleinMemoryEntry } from "../../src/types.ts";

const cards = [
  "kleinji_a2", "kleinji_a3", "kleinji_a2", "kleinji_b1",
  "kleinji_b2", "kleinji_a1", "kleinji_c1", "kleinji_c2",
  "kleinji_c3", "kleinji_d1", "kleinji_d2", "kleinji_hourin_scripture",
];

async function mountHand(page: Page, options: {
  ids?: string[];
  equipmentCards?: string[];
  activeProtection?: boolean;
  memory?: KleinMemoryEntry[];
  variants?: boolean;
} = {}) {
  const ids = options.ids ?? cards;
  await page.route(/\/src\/main\.tsx(?:\?.*)?$/, (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.goto("/");
  await page.evaluate(async ({ ids, equipmentCards = [], activeProtection = false, memory = [], variants }) => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const [{ default: React }, { default: { createRoot } }, { HandFan }, { PlayerInspector }] = await Promise.all([
      load("/node_modules/.vite/deps/react.js"), load("/node_modules/.vite/deps/react-dom_client.js"),
      load("/src/player-hud.tsx"), load("/src/player-inspector.tsx"), load("/src/styles.css"), load("/src/table-layout.css"),
    ]);
    const root = document.getElementById("root")!;
    const h = React.createElement;
    const hand = ids.map((id) => ({ id, text: id }));
    const playActions = new Map(ids.map((card) => [card, variants ? [
      { label: "回复", action: { type: "play_card", card, mode: "heal" } },
      { label: "伤害", action: { type: "play_card", card, mode: "damage", extra: { source: 2 } } },
    ] : [{ label: "打出", action: { type: "play_card", card } }]]));
    const record = (action: unknown) => { root.dataset.selectedAction = JSON.stringify(action); };
    const renderer = createRoot(root);
    function records(open: boolean) {
      return open ? h(PlayerInspector, {
        state: { players: [{ id: "p1", name: "自席", equipment: equipmentCards, damage: 0, alive: true }], board: { places: [] } },
        me: "p1", targetId: "p1", priv: { hand, klein_memory: memory }, labelOf: (id: string) => id, onClose: () => render(false),
      }) : h("button", { onClick: () => render(true) }, "角色详情");
    }
    const render = (open: boolean) => renderer.render(h("div", { className: "app is-playing" },
      h("header", { className: "masthead" }, memory.length > 0 && records(open)),
      h("div", { className: "table-layout" },
        h("main", { className: "table-stage" }, h(HandFan, {
          me: "p1", handCards: hand, pendingCard: null, pendingInHand: false, handPayload: null, playActions,
          equipmentCards, equipmentPayloads: new Map(), activeProtection, handDrags: new Map(),
          pending: null, onRespond: record, onAction: (entry: { action: unknown }) => record(entry.action),
          onDragStart: () => { throw new Error("Browsing a hand must not start a drag"); }, labelOf: (id: string) => id,
        })),
      ),
    ));
    render(false);
  }, { ...options, ids });
  await expect(page.locator(".hand-card")).toHaveCount(ids.length);
  await expect.poll(() => page.locator(".hand-card img").evaluateAll((images) => images.every((node) => {
    const image = node as HTMLImageElement;
    return image.complete && image.naturalWidth > 0;
  }))).toBe(true);
}

async function openTouchHand(page: Page) {
  const handle = page.getByRole("button", { name: "展开自己的手牌" });
  const point = await handle.boundingBox();
  expect(point).not.toBeNull();
  await page.touchscreen.tap(point!.x + point!.width / 2, point!.y + point!.height / 2);
  await expect(page.getByRole("combobox", { name: "选择手牌" })).toBeVisible();
  await settleHand(page);
}

async function settleHand(page: Page) {
  await page.locator(".player-hand-fan").evaluate(async (fan) => {
    await Promise.allSettled(fan.getAnimations({ subtree: true }).map((animation) => animation.finished));
  });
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
  const details = page.locator(".hand-tools .hand-details");
  await page.getByRole("button", { name: "展开自己的手牌" }).focus();
  await page.keyboard.press("Enter");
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

test("a card with multiple authorized uses opens a choice and Escape submits nothing", async ({ page }) => {
  await mountHand(page, { ids: ["kleinji_a2"], variants: true });
  const card = page.locator(".hand-card");
  await card.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "回复" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(card).toBeFocused();
  await expect(page.locator("#root")).not.toHaveAttribute("data-selected-action", /./);
  await page.keyboard.press("Space");
  await dialog.getByRole("button", { name: "伤害" }).click();
  await expect(page.locator("#root")).toHaveAttribute("data-selected-action", JSON.stringify({
    type: "play_card", card: "kleinji_a2", mode: "damage", extra: { source: 2 },
  }));
});

test.describe("crowded touch hand", () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, contextOptions: { reducedMotion: "reduce" } });

  test("both ends have touch targets and every occurrence can be inspected without playing it", async ({ page }) => {
    await mountHand(page);
    await openTouchHand(page);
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
      await page.locator(".hand-tools .hand-details").tap();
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

test.describe("landscape browsing controls", () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, contextOptions: { reducedMotion: "reduce" } });

  for (const crowded of [false, true]) {
    test(`${crowded ? "eight held cards and two records" : "hand, equipment and protection"} keep details above card faces`, async ({ page }, testInfo) => {
      const ids = crowded ? cards.slice(0, 8) : cards.slice(0, 2);
      await mountHand(page, {
        ids,
        equipmentCards: crowded ? [] : ["kleinji_hourin_scripture"],
        activeProtection: !crowded,
        memory: crowded ? [1, 2].map((seq) => ({ seq, direction: "received", card_id: "kleinji_d2", text: `earlier ${seq}` })) : [],
      });
      await openTouchHand(page);
      const picker = page.getByRole("combobox", { name: "选择手牌" });
      const details = page.locator(".hand-tools .hand-details");
      for (const index of [0, ids.length - 1]) {
        await picker.selectOption(String(index));
        // Exercise the highest selected/focused card layer as well as ordinary cards.
        await page.locator(`[data-hand-index="${index}"]`).focus();
        await settleHand(page);
        const centers = await page.locator(".hand-tools > *").evaluateAll((controls) => controls.map((control) => {
          const { x, y, width, height } = control.getBoundingClientRect();
          const center = { x: x + width / 2, y: y + height / 2 };
          return { ...center, hit: control.contains(document.elementFromPoint(center.x, center.y)) };
        }));
        expect(centers).toHaveLength(2);
        for (const center of centers) {
          expect(center.x).toBeGreaterThan(0);
          expect(center.x).toBeLessThan(844);
          expect(center.y).toBeGreaterThan(0);
          expect(center.y).toBeLessThan(390);
          expect(center.hit).toBe(true);
        }
        // Raw device touch prevents Playwright from scrolling or finding another hit point.
        if (index === 0) await page.screenshot({ path: testInfo.outputPath("landscape-controls.png") });
        await page.touchscreen.tap(centers[1]!.x, centers[1]!.y);
        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await expect(dialog.locator(".card-face")).toHaveAttribute("src", `/cards/${ids[index]}.webp`);
        await expect(page.locator("#root")).not.toHaveAttribute("data-selected-action", /./);
        await dialog.getByRole("button", { name: "关闭" }).tap();
        await expect(details).toBeVisible();
      }
    });
  }
});

test("legacy memory only hides the newest unresolved draw represented by a held card", async ({ page }) => {
  const card_id = "kleinji_a2";
  const judgment = { seq: 5, giver: "p1", receiver: "p2", declaration: "obey" as const };
  await mountHand(page, {
    ids: [card_id],
    memory: [
      { seq: 1, direction: "received", card_id, text: "old received", judgment },
      { seq: 2, direction: "drawn", card_id, text: "old resolved draw", judgment },
      { seq: 3, direction: "drawn", card_id, text: "old unresolved draw" },
      { seq: 6, direction: "drawn", card_id, text: "current held draw" },
    ],
  });
  await page.getByRole("button", { name: "角色详情" }).click();
  const records = page.locator(".inspector-record-card");
  await expect(records).toHaveCount(3);
  const labels = await records.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));
  expect(labels[0]).toContain("old received");
  expect(labels[1]).toContain("old resolved draw");
  expect(labels[2]).toContain("old unresolved draw");
});

test("marked memory distinguishes direct draws from the same ID held in hand", async ({ page }) => {
  const card_id = "kleinji_a2";
  await mountHand(page, {
    ids: [card_id],
    memory: [
      { seq: 1, direction: "drawn", card_id, text: "old direct draw", held: false },
      { seq: 2, direction: "drawn", card_id, text: "retained draw", held: true },
      { seq: 3, direction: "drawn", card_id, text: "new direct draw", held: false },
      { seq: 4, direction: "received", card_id, text: "received copy" },
    ],
  });
  await page.getByRole("button", { name: "角色详情" }).click();
  const records = page.locator(".inspector-record-card");
  await expect(records).toHaveCount(3);
  const labels = await records.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));
  expect(labels[0]).toContain("old direct draw");
  expect(labels[1]).toContain("new direct draw");
  expect(labels[2]).toContain("received copy");
});

test("a staged duplicate draw does not expose the history of the older visible held card", async ({ page }) => {
  const card_id = "kleinji_a2";
  await mountHand(page, {
    ids: [card_id],
    memory: [
      { seq: 1, direction: "drawn", card_id, text: "older held copy", held: true },
      { seq: 2, direction: "drawn", card_id, text: "new copy still being revealed", held: true },
    ],
  });
  await page.getByRole("button", { name: "角色详情" }).click();
  const records = page.locator(".inspector-record-card");
  await expect(records).toHaveCount(1);
  await expect(records).toHaveAttribute("aria-label", /new copy still being revealed/);
});
