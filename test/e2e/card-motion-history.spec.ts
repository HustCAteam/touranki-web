import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

type MotionWindow = typeof window & {
  renderMotion: (seq: number, repeat?: boolean) => void;
  motionFinished: string[];
  motionFlights: number;
};

async function mountMotion(page: Page, duplicates: boolean | "equipment") {
  await page.route("**/src/main.tsx*", (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.goto("/");
  await page.evaluate(async (duplicates) => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const [{ default: React }, { default: { createRoot } }, { HandFan }, { CardMotionLayer }, { EquipmentCard }, { DeckRow }] = await Promise.all([
      load("/node_modules/.vite/deps/react.js"), load("/node_modules/.vite/deps/react-dom_client.js"),
      load("/src/player-hud.tsx"), load("/src/card-motion.tsx"), load("/src/cards.tsx"), load("/src/table.tsx"),
      load("/src/styles.css"), load("/src/table-layout.css"),
    ]);
    // A bare import is a second ReactDOM instance. Only the renderer's own
    // versioned module flushes both commits before the next paint.
    const dom = performance.getEntriesByType("resource").find(entry => new URL(entry.name).pathname.endsWith("/react-dom.js"))!;
    const { default: { flushSync } } = await load(dom.name);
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
    if (duplicates === "equipment") {
      const item = "hakurei_pendulum";
      win.renderMotion = seq => {
        const equipment = seq === 0 ? [[item], [item], [item], []] : [[], [], [item, item], seq === 1 ? [item] : []];
        const players = ["a", "b", "c", "d"].map((id, i) => ({ id, equipment: equipment[i]! }));
        const decks = { hakurei: { remaining: 8, discard: Number(seq === 2), discard_visible: true } };
        const events = seq === 1 ? players.map(({ id: player }, i) => ({
          type: i < 2 ? "equipment_lost" : "equipment_gained", seq, visibility: "public",
          data: { card_id: item, player, by: player === "c" ? "b" : player === "d" ? "a" : "" },
        })) : [];
        flushSync(() => root.render(h(React.StrictMode, null,
          h("div", { className: "app is-playing" },
            ...players.map(({ id, equipment }, index) => h("section", {
              key: id, className: "seat-equipment", style: { left: `${10 + index * 20}vw`, right: "auto", top: "15vh" },
            }, ...equipment.map((idCard, i) => h(EquipmentCard, { key: i, id: idCard, owner: id, label: "灵摆" })))),
            h(DeckRow, { decks, payloads: new Map() }),
            h(CardMotionLayer, { events, state: { players, decks }, me: "c", sceneKey: seq ? `equip-${seq}` : null,
              onComplete: (key: string) => win.motionFinished.push(key) }),
          ),
        )));
      };
      win.renderMotion(0);
      return;
    }
    const render = (seq: number) => root.render(h(React.StrictMode, null, h("div", { className: "app is-playing" },
      h("header", { className: "masthead" }),
      h("main", { className: "table-layout" }, h("section", { className: "table-stage" },
        h(HandFan, {
          me, handCards: duplicates ? (seq ? [other, card] : [card, other, card]) : [],
          equipmentCards: [], equipmentPayloads: new Map(), activeProtection: false, handDrags: new Map(),
          pendingCard: duplicates ? null : card, pendingInHand: false, handPayload: null, playActions: new Map(), pending: null,
          onRespond: noop, onAction: noop, onDragStart: noop, labelOf: (id: string) => id,
        }),
        h("div", { className: "recipient", style: { position: "fixed", left: "10vw", top: "7vh", width: "380px", height: "180px", overflowX: "auto" } },
          h("div", { style: { width: "620px", height: "160px", position: "relative" } },
            h("figure", {
              "data-transient-card": card.id, "data-card-owner": target,
              style: { position: "absolute", left: "130px", top: "20px", width: "90px", height: "130px", margin: 0, transform: "rotate(-15deg) scale(.85)" },
            }, h("img", { src: "/cards/kleinji_a2.webp", style: { width: "100%", height: "100%" } })),
          ),
        ),
        h("div", { "data-discard-deck": "kleinji", style: { position: "fixed", left: "220px", top: "80px", width: "90px", height: "130px" } }),
      )),
      h(CardMotionLayer, {
        events: seq ? [{ seq, type: duplicates ? "klein_given" : "klein_resolved", visibility: "private", to: [me, target], data: { player: me, target, deck: "kleinji", card } }] : [],
        state, me, sceneKey: seq ? `motion-${seq}` : null,
        onComplete: (key: string) => win.motionFinished.push(key),
      }),
    )));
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
  if (duplicates === "equipment") return;
  if (!duplicates) {
    await expect(page.locator('[data-transient-card="kleinji_a2"][data-card-owner="p-one"] img')).toBeVisible();
    await expect(page.locator(".hand-card")).toHaveCount(0);
    return;
  }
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
      const box = (element: Element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y, width, height };
      };
      const source = box(node);
      animation.currentTime = Number(animation.effect!.getTiming().duration);
      const target = document.querySelector('[data-card-owner="p-two"] img')!;
      return { source, end: box(node), target: box(target) };
    });
    for (const key of ["x", "y", "width", "height"] as const) {
      expect(Math.abs(departure.source[key] - departing![key]), `departure ${key}`).toBeLessThan(1);
      expect(Math.abs(departure.end[key] - departure.target[key]), `landing ${key}`).toBeLessThan(1);
    }
    const remaining = page.locator('.hand-card[data-hand-card="kleinji_a2"]');
    await expect(remaining).toHaveCount(1);
    const remainingPosition = await remaining.locator("img").boundingBox();
    expect(Math.abs(remainingPosition!.x - departure.source.x)).toBeGreaterThan(10);
    await flight.evaluate((node, method) => node.getAnimations()[0]![method](), ending);
    await expect(flight).toHaveCount(0);
    await expect(remaining).toBeVisible();
    await expect(page.locator('[data-transient-card="kleinji_a2"][data-card-owner="p-two"]')).toBeVisible();
    expect(await page.evaluate(() => (window as MotionWindow).motionFinished)).toEqual(["motion-1"]);
  });
}

test("旋转和横向滚动更新同一飞行的落点，取消不遗留隐藏手牌", async ({ page }) => {
  await mountMotion(page, true);
  const target = page.locator('[data-card-owner="p-two"] img');
  const before = await target.boundingBox();
  await page.evaluate(async () => {
    (window as MotionWindow).renderMotion(1);
    await Promise.resolve();
    const animation = document.querySelector("[data-card-flight]")!.getAnimations()[0]!;
    animation.pause();
    animation.currentTime = Number(animation.effect!.getTiming().duration) / 2;
  });
  const flight = page.locator("[data-card-flight]");
  const remaining = await flight.evaluate(node => node.getAnimations()[0]!.currentTime);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.locator(".recipient").evaluate(node => { node.scrollLeft = 90; });
  const after = await target.boundingBox();
  expect(before!.x - after!.x).toBeGreaterThan(100);
  await expect.poll(() => flight.evaluate(node => {
    const animation = node.getAnimations()[0]!;
    const effect = animation.effect as KeyframeEffect;
    const end = effect.getKeyframes().at(-1)!;
    const matrix = new DOMMatrix(String(end.transform));
    const { offsetWidth: width, offsetHeight: height } = node as HTMLElement;
    const center = matrix.transformPoint(new DOMPoint(width / 2, height / 2));
    const box = document.querySelector('[data-card-owner="p-two"] img')!.getBoundingClientRect();
    return Math.hypot(center.x - box.x - box.width / 2, center.y - box.y - box.height / 2);
  })).toBeLessThan(1);
  expect(await flight.evaluate(node => node.getAnimations()[0]!.currentTime)).toBe(remaining);
  await flight.evaluate(node => node.getAnimations()[0]!.cancel());
  await expect(target).toBeVisible();
  expect(await page.evaluate(() => (window as MotionWindow).motionFinished)).toEqual(["motion-1"]);
});

test("减少动态、隐藏标签与丢失端点各收束一次，恢复不倒播", async ({ page }) => {
  await mountMotion(page, false);
  const flight = page.locator("[data-card-flight]");
  const begin = (seq: number) => page.evaluate(async seq => {
    (window as MotionWindow).renderMotion(seq);
    await Promise.resolve();
    document.querySelector("[data-card-flight]")?.getAnimations()[0]?.pause();
  }, seq);
  await begin(1);
  await expect(flight).toBeVisible();
  await page.evaluate(() => document.documentElement.setAttribute("data-reduced", ""));
  await expect(flight).toHaveCount(0);
  await begin(2);
  await page.evaluate(() => document.documentElement.removeAttribute("data-reduced"));
  await begin(3);
  await expect(flight).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(flight).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await begin(4);
  await expect(flight).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await begin(5);
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    (window as MotionWindow).renderMotion(5);
    document.querySelector("[data-discard-deck]")!.remove();
  });
  await begin(6);
  await expect(flight).toHaveCount(0);
  expect(await page.evaluate(() => (window as MotionWindow).motionFlights)).toBe(3);
  expect(await page.evaluate(() => (window as MotionWindow).motionFinished)).toEqual(
    Array.from({ length: 6 }, (_, i) => `motion-${i + 1}`),
  );
});

test("同名装备按来源与新增副本配对，成组落定后再处理无事件的弃置", async ({ page }) => {
  await mountMotion(page, "equipment");
  const poses = await page.evaluate(async () => {
    const win = window as MotionWindow;
    const ownerX = (id: string) => document.querySelector(`[data-card-owner="${id}"]:last-child img`)!.getBoundingClientRect().x;
    const a = ownerX("a"), b = ownerX("b");
    win.renderMotion(1);
    await Promise.resolve();
    const paths = [...document.querySelectorAll("[data-card-flight]")].map(node => {
      const animation = node.getAnimations()[0]!;
      animation.pause();
      animation.currentTime = 0;
      const start = node.getBoundingClientRect().x;
      animation.currentTime = Number(animation.effect!.getTiming().duration);
      return { start, end: node.getBoundingClientRect().x };
    });
    return { a, b, c: ownerX("c"), d: ownerX("d"), paths };
  });
  expect(poses.paths).toHaveLength(2);
  for (const [start, end] of [[poses.a, poses.d], [poses.b, poses.c]] as const) {
    const path = poses.paths.find(path => Math.abs(path.start - start) < 1);
    expect(Math.abs(path!.end - end)).toBeLessThan(1);
  }
  const flights = page.locator("[data-card-flight]");
  await expect(page.locator('[data-card-owner="c"]').first()).toBeVisible();
  await expect(page.locator('[data-card-owner="c"]').last()).toBeHidden();
  await flights.first().evaluate(node => node.getAnimations()[0]!.finish());
  await expect(flights).toHaveCount(1);
  expect(await page.evaluate(() => (window as MotionWindow).motionFinished)).toEqual([]);
  await flights.evaluate(node => node.getAnimations()[0]!.finish());
  await expect(flights).toHaveCount(0);
  await expect(page.locator("[data-card-landing]")).toHaveCount(0);
  await page.evaluate(() => (window as MotionWindow).renderMotion(2));
  const discard = await flights.evaluate(node => {
    const animation = node.getAnimations()[0]!;
    animation.pause();
    animation.currentTime = 0;
    const start = node.getBoundingClientRect().x;
    animation.currentTime = Number(animation.effect!.getTiming().duration);
    const end = node.getBoundingClientRect().x;
    const actual = document.querySelector(".discard-pile .card-back-art")!.getBoundingClientRect().x;
    animation.finish();
    return { start, end, actual };
  });
  expect(Math.abs(discard.start - poses.d)).toBeLessThan(1);
  expect(Math.abs(discard.end - discard.actual)).toBeLessThan(1);
  await expect(flights).toHaveCount(0);
  expect(await page.evaluate(() => (window as MotionWindow).motionFinished)).toEqual(["equip-1", "equip-2"]);
});

test("超过 512 场景后重复渲染不重播卡牌，完成回调只触发一次", async ({ page }) => {
  await mountMotion(page, false);
  const result = await page.evaluate(async () => {
    const win = window as MotionWindow;
    const tick = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    for (let seq = 1; seq <= 513; seq++) {
      win.renderMotion(seq);
      await Promise.resolve();
      for (let attempt = 0; attempt < 10; attempt++) {
        for (const node of document.querySelectorAll("[data-card-flight]")) {
          for (const animation of node.getAnimations()) animation.finish();
        }
        await tick();
        if (win.motionFinished.at(-1) === `motion-${seq}`) break;
      }
      if (win.motionFinished.at(-1) !== `motion-${seq}`) throw new Error(`Scene ${seq} did not finish`);
    }
    const before = win.motionFlights;
    win.renderMotion(513);
    await tick();
    await tick();
    await tick();
    return {
      before, after: win.motionFlights, completions: win.motionFinished,
      flights: document.querySelectorAll("[data-card-flight]").length,
      hidden: [...document.querySelectorAll(".hand-card,[data-transient-card],[data-discard-deck]")].filter((node) => getComputedStyle(node).visibility === "hidden").length,
    };
  });
  expect(result.before).toBe(513);
  expect(result.after).toBe(513);
  expect(result.completions).toEqual(Array.from({ length: 513 }, (_, index) => `motion-${index + 1}`));
  expect(result.flights).toBe(0);
  expect(result.hidden).toBe(0);
});
