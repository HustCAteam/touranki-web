import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

for (const mode of ["card", "role"] as const) {
  const role = mode === "role";
  const route = `/${mode}-review`;
  const collection = role ? "roles" : "cards";
  const count = role ? 16 : 45;
  const heading = role ? "角色技能审核台" : "卡牌文字审核台";
  const label = role ? "角色名" : "卡面名称";
  test(`${heading}：独立草稿、分行标色、导出及重新导入`, async ({ page }, testInfo) => {
    const unexpected: string[] = [];
    const observe = (url: string) => {
      if (/^\/(api|audio)\//.test(new URL(url).pathname)) unexpected.push(url);
    };
    page.on("request", request => observe(request.url()));
    page.on("websocket", socket => observe(socket.url()));
    page.on("pageerror", error => unexpected.push(error.message));
    await page.goto(route);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    await expect(page.locator(".review-card-row")).toHaveCount(count);
    await expect(page.locator(".card-reference-frame img")).toHaveJSProperty("naturalWidth", 560);
    if (role) await expect(page.locator(".backend-snapshot")).toContainText("胜利条件");
    for (const [width, height] of [[1366, 768], [844, 390], [320, 480], [390, 844]] as const) {
      await page.setViewportSize({ width, height });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      const face = await page.locator(".card-reference-frame img").boundingBox();
      expect(face!.width).toBeLessThanOrEqual(width);
    }
    await page.getByRole("link", { name: "校订", exact: true }).click();
    const name = page.getByLabel(label, { exact: true });
    await name.fill("本机校订");
    if (role) await page.getByLabel("实体卡 HP").fill("19");
    const first = page.getByLabel("正文第 1 行", { exact: true });
    const second = page.getByLabel("正文第 2 行", { exact: true });
    await first.fill("星月");
    await first.press("Home");
    await first.press("Shift+ArrowRight");
    await page.getByLabel("选择自定义文字颜色").fill("#87ceeb");
    await page.getByRole("button", { name: "应用自定义色" }).click();
    const highlighted = page.locator(".corrected-body p").first().getByText("星", { exact: true });
    await expect(highlighted).toHaveCSS("color", "rgb(135, 206, 235)");
    await expect(highlighted).toHaveCSS("background-color", "rgb(0, 0, 0)");
    await expect(first).toBeFocused();
    await first.press("Home");
    await first.press("ArrowRight");
    await first.press("Enter");
    await expect(second).toBeFocused();
    await expect(second).toHaveValue("月");
    await second.press("Backspace");
    await expect(first).toBeFocused();
    await expect(first).toHaveValue("星月");
    await first.press("Enter");
    await expect(second).toHaveValue("月");
    await page.getByRole("button", { name: "需重审", exact: true }).click();
    await page.getByLabel("审核备注").fill("复查分行");
    await page.reload();
    await expect(page.getByRole("status").filter({ hasText: "已恢复本机草稿" })).toBeVisible();
    await expect(name).toHaveValue("本机校订");
    await expect(first).toHaveValue("星");
    await expect(second).toHaveValue("月");
    await expect(page.getByLabel("审核备注")).toHaveValue("复查分行");
    await page.getByLabel("筛选状态").selectOption("rejected");
    await expect(page.locator(".review-card-row")).toHaveCount(1);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "导出校订结果" }).click();
    const file = testInfo.outputPath(`${mode}.json`);
    await (await download).saveAs(file);
    const sheet = JSON.parse(await readFile(file, "utf8"));
    expect(sheet.schema_version).toBe(3);
    expect(sheet[collection]).toHaveLength(count);
    const entry = sheet[collection][0];
    expect(entry.text.split("\n").slice(0, 2)).toEqual(["星", "月"]);
    expect(entry.lines[0]).toEqual([{ text: "星", tone: "custom", color: "#87ceeb" }]);
    expect(entry.review).toMatchObject({ status: "rejected", notes: "复查分行" });
    if (role) expect(entry.hp).toBe(19);
    await page.getByRole("link", { name: role ? "审核普通卡牌" : "审核角色技能" }).click();
    await expect(page.getByLabel(role ? "卡面名称" : "角色名", { exact: true })).not.toHaveValue("本机校订");
    await page.locator("input[type=file]").setInputFiles(file);
    await expect(page.getByRole("status").filter({ hasText: "JSON" })).toContainText("必须包含");
    await page.goto(route);
    await name.fill("临时名");
    await page.locator("input[type=file]").setInputFiles(file);
    await expect(name).toHaveValue("本机校订");
    await expect(highlighted).toHaveCSS("color", "rgb(135, 206, 235)");
    if (role) await expect(page.getByLabel("实体卡 HP")).toHaveValue("19");
    expect(unexpected).toEqual([]);
  });
}

// Only a Vite production preview registers a worker. Exercise a cold, not previously visited game route.
if (process.env.DEMO_URL) {
  // Installability checks require a regular profile. An empty path requests
  // a fresh, auto-removed Playwright profile, never the user's browser data.
  const preview = test.extend({
    context: async ({ playwright, launchOptions, baseURL }, use) => {
      const context = await playwright.chromium.launchPersistentContext("", {
        executablePath: launchOptions.executablePath, baseURL,
      });
      try { await use(context); }
      finally { await context.close(); }
    },
  });
  preview("生产外壳升级：冷启动、双审核台离线直达和缓存隔离", async ({ page, context }) => {
    await page.goto("/card-review.json");
    // A distinct registration URL keeps a real incumbent worker in control. Its tab must
    // keep working until it closes, even when the next registration is already waiting.
    await page.evaluate(async () => {
      await navigator.serviceWorker.register("/sw.js?previous");
      await navigator.serviceWorker.ready;
    });
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toContain("/sw.js?previous");
    await page.evaluate(async () => {
      const old = await caches.open("touranki-shell-v6");
      await old.put("/old-marker", new Response("old"));
      await caches.open("unrelated");
    });
    const installing = context.waitForEvent("serviceworker", worker => worker.url().endsWith("/sw.js"));
    await page.goto("/card-review");
    await expect(page.locator(".review-card-row")).toHaveCount(45);
    const next = await installing;
    await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.ready).waiting?.state),
      { timeout: 20000 }).toBe("installed");
    expect(await page.evaluate(() => caches.has("touranki-shell-v6"))).toBe(true);
    const cdp = await context.newCDPSession(page);
    expect((await cdp.send("Page.getInstallabilityErrors")).installabilityErrors).toEqual([]);
    await cdp.send("Network.clearBrowserCache");
    await page.close();
    await expect.poll(() => next.evaluate(() => caches.has("touranki-shell-v6"))).toBe(false);
    await context.setOffline(true);
    for (const route of ["/", "/role-review/", "/card-review"]) {
      const fresh = await context.newPage();
      const response = await fresh.goto(route);
      expect(response?.fromServiceWorker()).toBe(true);
      if (route === "/") {
        await expect(fresh.getByLabel("名号")).toBeVisible();
      } else {
        await expect(fresh.locator(".review-card-row")).toHaveCount(route.includes("role") ? 16 : 45);
        await expect(fresh.locator(".card-reference-frame img")).toHaveJSProperty("naturalWidth", 560);
      }
      await fresh.close();
    }
    const { names, paths } = await next.evaluate(async () => {
      const names = await caches.keys();
      const current = names.find(name => name.startsWith("touranki-shell-v7-"))!;
      const cache = await caches.open(current);
      return { names, paths: (await cache.keys()).map(request => request.url.slice(location.origin.length)) };
    });
    expect(names).toContain("unrelated");
    expect(names).not.toContain("touranki-shell-v6");
    const shell = [
      "/", "/app.webmanifest", "/card-review.json", "/role-review.json",
      "/materials/sakura.svg", "/materials/yin.svg",
    ];
    expect(paths).toEqual(expect.arrayContaining(shell));
    for (const path of paths) {
      if (shell.includes(path)) continue;
      expect(path).toMatch(/^\/(?:assets\/[\w.-]+\.(?:js|css)|fonts\/[\w-]+\.(?:woff2|ttf)|(?:icons|cards|materials|portraits)\/[\w-]+\.(?:webp|png))$/);
    }
  });
}
