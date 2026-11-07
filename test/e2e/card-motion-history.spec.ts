import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

type MotionWindow = Window & {
  renderMotion: (seq: number, repeat?: boolean) => void;
  motionFinished: string[];
  motionFlights: number;
};

async function mountMotion(page: Page, duplicates: boolean) {
  await page.route("**/src/main.tsx", (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.goto("/");
  await page.evaluate(async (duplicates) => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const [{ default: React }, { default: { createRoot } }, { default: { flushSync } }, { HandFan }, { CardMotionLayer }] = await Promise.all([
      load("/node_modules/.vite/deps/react.js"), load("/node_modules/.vite/deps/react-dom_client.js"),
      load("/node_modules/.vite/deps/react-dom.js"), load("/src/player-hud.tsx"), load("/src/card-motion.tsx"), load("/src/styles.css"),
    ]);
    const h = React.createElement;
    const root = createRoot(document.getElementById("root")!);
    const win = window as MotionWindow;
    const me = "p-one";
    const target = "p-two";
    const card = { id: "kleinji_a2", text: "A2" };
    const other = { id: "kleinji_a3", text: "A3" };
    const state = { players: [me, target].map((id) => ({ id, equipment: [] })), decks: {} };
    const noop = () => {};
    win.motionFinished = [];
    win.motionFlights = 0;
    const nativeAnimate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      if ((this as HTMLElement).dataset.cardFlight) win.motionFlights++;
      return nativeAnimate.apply(this, args);
    };
    const render = (seq: number) => root.render(h("div", { className: "app is-playing" },
      h("main", { className: "table-layout" }, h("section", { className: "table-stage" },
        h(HandFan, {
          me, handCards: duplicates ? (seq ? [other, card] : [card, other, card]) : [],
          equipmentCards: [], equipmentPayloads: new Map(), activeProtection: false, memory: [], players: state.players,
          pendingCard: duplicates ? null : card, pendingInHand: false, handPayload: null, playActions: new Map(), pending: null,
          onRespond: noop, onAction: noop, onDragStart: noop, labelOf: (id: string) => id,
        }),
        h("figure", {
          "data-hand-card": card.id, "data-transient-card": card.id, "data-card-owner": target,
          style: { position: "fixed", left: "90px", top: "80px", width: "90px", height: "130px", margin: 0 },
        }, h("img", { src: "/cards/kleinji_a2.webp", style: { width: "100%", height: "100%" } })),
        h("div", { "data-discard-deck": "kleinji", style: { position: "fixed", left: "220px", top: "80px", width: "90px", height: "130px" } }),
      )),
      h(CardMotionLayer, {
        events: seq ? [{ seq, type: duplicates ? "klein_given" : "klein_resolved", visibility: "private", to: [me, target], data: { player: me, target, deck: "kleinji", card } }] : [],
        state, me, sceneKey: seq ? `motion-${seq}` : null, stage: null,
        onComplete: (key: string) => win.motionFinished.push(key),
      }),
    ));
    // Two real commits before the animation frame must not overwrite the first
    // commit's departure snapshot with the remaining same-ID card's new pose.
    win.renderMotion = (seq, repeat = false) => {
      flushSync(() => render(seq));
      if (repeat) {
        window.dispatchEvent(new Event("resize"));
        flushSync(() => render(seq));
      }
    };
    render(0);
  }, duplicates);
  await page.locator(".player-hand-fan").focus();
  await page.locator(".player-hand-fan").evaluate(async (fan) => {
    await Promise.allSettled(fan.getAnimations({ subtree: true }).map((animation) => animation.finished));
  });
}

for (const ending of ["finish", "cancel"] as const) {
  test(`同名牌交付保留被消耗副本的起点，${ending} 后只保留剩余副本`, async ({ page }) => {
    await mountMotion(page, true);
    // The hand updates its own focus/pose without rerendering CardMotionLayer.
    await page.locator('.hand-card[data-hand-index="0"]').focus();
    await page.locator(".player-hand-fan").evaluate(async (fan) => {
      await Promise.allSettled(fan.getAnimations({ subtree: true }).map((animation) => animation.finished));
    });
    const departing = await page.locator('.hand-card[data-hand-index="0"] img').boundingBox();
    expect(departing).not.toBeNull();
    await page.evaluate(() => (window as MotionWindow).renderMotion(1, true));
    const flight = page.locator('[data-card-flight="kleinji_a2"]');
    const departure = await flight.evaluate((node) => {
      const animation = node.getAnimations()[0]!;
      animation.pause();
      animation.currentTime = 0;
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x, y, width, height };
    });
    for (const key of ["x", "y", "width", "height"] as const) {
      expect(Math.abs(departure[key] - departing![key]), `departure ${key}`).toBeLessThan(1);
    }
    const remaining = page.locator('.hand-card[data-hand-card="kleinji_a2"]');
    await expect(remaining).toHaveCount(1);
    const remainingPosition = await remaining.locator("img").boundingBox();
    expect(Math.abs(remainingPosition!.x - departure.x)).toBeGreaterThan(10);
    await flight.evaluate((node, method) => node.getAnimations()[0]![method](), ending);
    await expect(flight).toHaveCount(0);
    await expect(remaining).toBeVisible();
    await expect(page.locator('[data-hand-card="kleinji_a2"][data-card-owner="p-two"]')).toBeVisible();
    expect(await page.evaluate(() => (window as MotionWindow).motionFinished)).toEqual(["motion-1"]);
  });
}

test("超过 512 场景后重复渲染不重播卡牌，完成回调只触发一次", async ({ page }) => {
  await mountMotion(page, false);
  const result = await page.evaluate(async () => {
    const win = window as MotionWindow;
    const tick = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    for (let seq = 1; seq <= 513; seq++) {
      win.renderMotion(seq);
      for (let attempt = 0; attempt < 10; attempt++) {
        await tick();
        for (const node of document.querySelectorAll("[data-card-flight]")) {
          for (const animation of node.getAnimations()) animation.finish();
        }
        if (win.motionFinished.includes(`motion-${seq}`)) break;
      }
      if (!win.motionFinished.includes(`motion-${seq}`)) throw new Error(`Scene ${seq} did not finish`);
    }
    const before = win.motionFlights;
    win.renderMotion(513);
    await tick();
    await tick();
    await tick();
    return {
      before, after: win.motionFlights, completions: win.motionFinished,
      flights: document.querySelectorAll("[data-card-flight]").length,
      hidden: [...document.querySelectorAll(".hand-card,[data-discard-deck]")].filter((node) => getComputedStyle(node).visibility === "hidden").length,
    };
  });
  expect(result.before).toBe(513);
  expect(result.after).toBe(513);
  expect(result.completions).toEqual(Array.from({ length: 513 }, (_, index) => `motion-${index + 1}`));
  expect(result.flights).toBe(0);
  expect(result.hidden).toBe(0);
});
