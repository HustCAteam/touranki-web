import { test, expect, type Page } from "@playwright/test";
import type { DemoView, DemoAction } from "@hustcateam/protocol";

async function start(page: Page): Promise<DemoView> {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "进入结界" })).toBeVisible();
  const response = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/demo/session") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "进入结界" }).click();
  const received = await response;
  expect(received.status()).toBe(201);
  return received.json();
}
async function take(page: Page, action: DemoAction): Promise<DemoView> {
  const c = action.command;
  if (c.type === "card") {
    const names = { heal: "春息", strike: "灵击", insight: "窥月" };
    await page
      .getByRole("button", { name: `选择${names[c.card]}`, exact: true })
      .first()
      .click();
  }
  const response = page.waitForResponse((r) =>
    r.url().endsWith("/api/demo/command"),
  );
  await page
    .getByRole("button", {
      name: action.label,
      exact: c.type === "card" || c.type === "attack" || c.type === "move",
    })
    .click();
  const received = await response;
  expect(received.status()).toBe(200);
  return received.json();
}

test("desktop: start, private intel, refresh, play through victory and restart via visible UI", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.getByRole("button", { name: "进入结界" })).toBeVisible();
  await page.screenshot({
    path: info.outputPath("welcome.png"),
    fullPage: true,
  });
  let view = await start(page);
  await expect(page.getByRole("region", { name: "四位旅人" })).toBeVisible();
  expect(view.players.filter((p) => p.team === null)).toHaveLength(3);
  await page.screenshot({ path: info.outputPath("table.png"), fullPage: true });
  while (view.phase !== "attack") view = await take(page, view.actions[0]!);
  const insight = view.actions.find(
    (a) => a.command.type === "card" && a.command.card === "insight",
  )!;
  view = await take(page, insight);
  await expect(
    page
      .getByRole("list", { name: "对局日志" })
      .getByText("仅你可见 ·", { exact: true }),
  ).toBeVisible();
  expect(view.players.filter((p) => p.team !== null)).toHaveLength(2);
  const before = view;
  const resumed = page.waitForResponse((r) =>
    r.url().endsWith("/api/demo/session"),
  );
  await page.reload();
  expect(await (await resumed).json()).toEqual(before);
  await expect(
    page.getByRole("heading", { name: "月下，局已开。" }),
  ).toBeVisible();
  for (let step = 0; !view.outcome; step++) {
    expect(step).toBeLessThan(200);
    const ownTeam = view.players[0]!.team;
    const enemy = (id: string) =>
      view.players.find((p) => p.id === id)?.team !== ownTeam;
    const action =
      view.actions.find(
        (a) => a.command.type === "card" && a.command.card === "heal",
      ) ??
      view.actions.find(
        (a) =>
          a.command.type === "card" &&
          a.command.card === "strike" &&
          enemy(a.command.targetId),
      ) ??
      view.actions.find(
        (a) => a.command.type === "attack" && enemy(a.command.targetId),
      ) ??
      view.actions.find((a) => a.command.type === "end") ??
      view.actions[0]!;
    view = await take(page, action);
    expect(JSON.stringify(view)).not.toContain('"rng"');
  }
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("result.png"),
    fullPage: true,
  });
  expect(view.players.every((p) => p.team !== null)).toBe(true);
  const restarted = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/demo/session") && r.request().method() === "POST",
  );
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "再来一局" })
    .click();
  const fresh = (await (await restarted).json()) as DemoView;
  expect(fresh.gameId).not.toBe(view.gameId);
  await expect(page.getByRole("dialog")).not.toBeVisible();
  expect(errors).toEqual([]);
});

test("mobile: no horizontal overflow, readable rules, card targets, offline recovery", async ({
  page,
  context,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let view = await start(page);
  await expect(
    page.getByRole("heading", { name: "月下，局已开。" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("mobile.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "玩法说明 ↗", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "知道了，出发" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "知道了，出发" }).click();
  while (view.phase !== "attack") view = await take(page, view.actions[0]!);
  view = await take(
    page,
    view.actions.find(
      (a) => a.command.type === "card" && a.command.card === "strike",
    )!,
  );
  await context.setOffline(true);
  await expect(page.getByRole("status")).toContainText("连接已断开");
  await expect(page.getByRole("button", { name: "结束回合" })).toBeDisabled();
  const recovered = page.waitForResponse((r) =>
    r.url().endsWith("/api/demo/session"),
  );
  await context.setOffline(false);
  expect(await (await recovered).json()).toEqual(view);
  await expect(page.getByRole("button", { name: "结束回合" })).toBeEnabled();
});

test("production PWA caches shell but never API, and reconnects after an offline reload", async ({
  page,
  context,
}) => {
  const original = await start(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "月下，局已开。" }),
  ).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const urls = await page.evaluate(async () => {
    const keys = await caches.keys();
    return (
      await Promise.all(
        keys.map(async (key) =>
          (await (await caches.open(key)).keys()).map((r) => r.url),
        ),
      )
    ).flat();
  });
  expect(urls.some((url) => url.includes("/api/"))).toBe(false);
  expect(urls.some((url) => url.includes("/assets/"))).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("button", { name: "进入结界" })).toBeDisabled();
  const resumed = page.waitForResponse((r) =>
    r.url().endsWith("/api/demo/session"),
  );
  await context.setOffline(false);
  expect(((await (await resumed).json()) as DemoView).gameId).toBe(
    original.gameId,
  );
  await expect(
    page.getByRole("heading", { name: "月下，局已开。" }),
  ).toBeVisible();
});
