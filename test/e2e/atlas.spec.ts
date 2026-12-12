/// <reference types="node" />
/// <reference lib="es2024.promise" />
import { expect, test, type Page, type Route, type WebSocketRoute } from "@playwright/test";
import type { LegalAction, StateMessage } from "../../src/types.ts";
import { samplePanel } from "./panel-motion.ts";

const atlasChunk = /\/(?:src\/card-atlas\.tsx|assets\/card-atlas-[\w-]+\.js)(?:\?.*)?$/;
const answer = { type: "respond", prompt_id: "discard", value: "discard", extra: "preserved" };

// Only the server is controlled: the production App receives REST and live projections.
async function readingTable(page: Page, pendingDiscard = false) {
  const players = ["青砚", "小满", "椿"].map((name, seat) => ({
    id: `p${seat}`, name, seat, slot: seat, alive: true, damage: 0, role: null, revealed: false, equipment: [], is_judge: false,
  }));
  const room = {
    room_id: "r-atlas", game_id: "g-atlas", phase: "running", name: "读牌", host_player_id: "p0", max_players: 3,
    players: players.map(({ id, name, seat }) => ({ player_id: id, name, seat, online: true, ready: true })),
    ruleset: { mode: "basic", abilities: false },
  };
  let seq = 0;
  function view(cards: string[]): StateMessage {
    return {
      type: "state", seq: ++seq, private: { hand: [] }, legal_actions: pendingDiscard ? [answer] : [],
      waiting_for: pendingDiscard ? "p0" : "",
      pending: pendingDiscard ? {
        kind: "discard_card", player: "p0", prompt_id: answer.prompt_id, allow_pass: false,
        text: "其他存活玩家没有可取得的装备。", options: [{ value: answer.value, label: "弃牌" }],
        private_info: { card: { id: "moriya_kaguya_treasure", text: "辉夜的宝物收集" }, held: false },
      } : null,
      state: {
        phase: "running", mode: "basic", round: 1, result: null, players,
        turn: { player: pendingDiscard ? "p0" : "p1", step: "area", extra_turns: 0 },
        board: { places: [], ranges: [] },
        decks: {
          hakurei: { remaining: 15 - cards.length, discard: cards.length, discard_visible: true, discard_cards: cards },
          moriya: { remaining: 12, discard: 0, discard_visible: true },
          kleinji: { remaining: 17, discard: 0, discard_visible: false },
        },
      },
    };
  }
  const actions: LegalAction[] = [];
  let client!: WebSocketRoute;
  const initial = view(["hakurei_pendulum"]);
  await page.route("**/rooms/r-atlas/state?**", route => route.fulfill({ json: { ok: true, data: { room, ...initial } } }));
  await page.routeWebSocket("**/api/v1/ws", socket => socket.onMessage(raw => {
    const message = JSON.parse(raw.toString());
    if (message.type === "auth") {
      client = socket;
      socket.send(JSON.stringify({ type: "welcome", player_id: "p0" }));
    } else if (message.type === "action") actions.push(message.action);
  }));
  await page.addInitScript(() => {
    sessionStorage.setItem("touranki.session", JSON.stringify({ player_id: "p0", name: "青砚", token: "fixture" }));
    sessionStorage.setItem("touranki.room", JSON.stringify("r-atlas"));
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy", "false");
  return {
    actions,
    update: (cards: string[]) => client.send(JSON.stringify(view(cards))),
    finish: () => client.send(JSON.stringify({
      type: "room", room: { ...room, phase: "finished", result: { reason: "concede", cause: "timeout", conceder: "p1" } },
    })),
  };
}

async function openCatalog(page: Page) {
  await page.getByRole("button", { name: "规则", exact: true }).click();
  await page.getByRole("button", { name: "卡牌图鉴" }).click();
}

// Exercise network failures rather than reads from the installed public shell.
const network = test.extend({ serviceWorkers: "block" });

network("图鉴载入失败可关闭，同桌重开后仍能确认原弃牌且只发一次", async ({ page }) => {
  await page.route(atlasChunk, route => route.abort(), { times: 1 });
  const { actions } = await readingTable(page, true);
  const table = await page.locator(".table-layout").elementHandle();
  const rules = page.getByRole("button", { name: "规则", exact: true });
  await openCatalog(page);
  const error = page.getByRole("dialog", { name: "卡牌载入失败" });
  await error.getByRole("button", { name: "关闭" }).click();
  await expect(rules).toBeFocused();
  const discard = page.getByRole("button", { name: "弃牌", exact: true });
  await expect(discard).toBeEnabled();
  await openCatalog(page);
  await expect(page.getByRole("dialog", { name: "卡牌图鉴" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(rules).toBeFocused();
  expect(await table!.evaluate(node => node.isConnected)).toBe(true);
  expect(actions).toEqual([]);
  await discard.click();
  await expect.poll(() => actions).toEqual([answer]);
});

network("图鉴仍在载入时收到终局，退出结算不会续开旧图鉴", async ({ page }) => {
  const held = Promise.withResolvers<Route>();
  await page.route(atlasChunk, route => held.resolve(route), { times: 1 });
  const { finish } = await readingTable(page);
  await openCatalog(page);
  const loading = page.getByText("载入卡牌…");
  await expect(loading).toBeVisible();
  const chunk = await held.promise;
  finish();
  await page.getByRole("button", { name: "查看终局牌桌" }).click();
  await expect(page.getByRole("button", { name: "查看结算" })).toBeFocused();
  await expect(loading).toHaveCount(0);
  await chunk.continue();
  await page.locator('[data-discard-deck="hakurei"]').click();
  await expect(page.getByRole("dialog", { name: "博丽弃牌堆" })).toContainText("灵摆");
});

test("默认弃牌跟随新牌，放大时锁定同一副本，补堆清空大图", async ({ page }) => {
  const { actions, update } = await readingTable(page);
  await page.locator('[data-discard-deck="hakurei"]').click();
  const pile = page.getByRole("dialog", { name: "博丽弃牌堆" });
  await expect(pile.getByRole("region")).toContainText("灵摆");
  const cards = ["hakurei_pendulum", "hakurei_sake"];
  update(cards);
  await pile.getByRole("button", { name: "放大酒" }).click();
  const zoom = page.getByRole("dialog", { name: "酒", exact: true });
  await expect(zoom).toBeVisible();
  // The list behind the enlarged dialog is inert, but still reflects the live order.
  const options = page.locator(".atlas-index [role=option]");
  for (const id of ["hakurei_sake", "hakurei_shaved_ice"]) {
    cards.push(id);
    update(cards);
    await expect(options).toHaveCount(cards.length);
    await expect(options.nth(cards.length - 2)).toHaveAttribute("aria-selected", "true");
    await expect(zoom).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await expect(pile.getByRole("region")).toContainText("琪露诺的刨冰");
  await pile.getByRole("button", { name: "放大琪露诺的刨冰" }).click();
  await expect(page.getByRole("dialog", { name: "琪露诺的刨冰", exact: true })).toBeVisible();
  update([]);
  await expect(pile).toContainText("弃牌堆为空");
  await expect(page.locator(".atlas-enlarged")).toHaveCount(0);
  update(cards);
  await expect(pile.getByRole("region")).toContainText("琪露诺的刨冰");
  await expect(page.locator(".atlas-enlarged")).toHaveCount(0);
  expect(actions).toEqual([]);
});

test("图鉴开合、连续翻页和原画归位只影响当前层，减少动态立即收起", async ({ page }, info) => {
  await page.goto("/");
  const entry = page.getByRole("button", { name: "卡牌图鉴" });
  const sheet = "dialog.card-atlas:not(.atlas-enlarged)";
  const pageTurn = ".atlas-copy";
  const list = page.getByRole("listbox");
  const open = await samplePanel(page, sheet, () => entry.press("Enter"));
  await expect(page.locator(sheet)).toContainText("永远亭的治疗");
  if (process.env.TOURANKI_SHOTS) await page.screenshot({ path: info.outputPath("opening.png") });
  await open();
  await samplePanel(page, pageTurn, () => list.press("ArrowDown"));
  const displacement = () => page.locator(pageTurn).evaluate(node => new DOMMatrix(getComputedStyle(node).transform).m42);
  expect(await displacement()).toBeGreaterThan(0);
  await expect(page.getByRole("region")).toContainText("医疗事故");
  // Reverse before the preceding page settles; its caption must not cover the active one.
  const backward = await samplePanel(page, pageTurn, () => list.press("ArrowUp"));
  expect(await displacement()).toBeLessThan(0);
  await backward();
  await expect(page.getByRole("region")).toHaveCount(1);
  await expect(page.getByRole("region")).toContainText("永远亭的治疗");
  const art = page.locator(".atlas-art");
  const enlarge = await samplePanel(page, ".atlas-enlarged", () => art.click());
  const half = (await page.locator(".atlas-enlarged").boundingBox())!;
  await enlarge();
  expect((await page.locator(".atlas-enlarged").boundingBox())!.width).toBeGreaterThan(half.width);
  const putBack = await samplePanel(page, ".atlas-enlarged", () => page.keyboard.press("Escape"));
  await putBack();
  await expect(art).toBeFocused();
  const close = await samplePanel(page, sheet, () => page.mouse.click(3, 3));
  await close();
  await expect(entry).toBeFocused();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await entry.press("Enter");
  await list.press("End");
  await expect(page.getByRole("region")).toContainText("魔法之森");
  expect(await page.locator(sheet).evaluate(node => node.getAnimations({subtree:true}).some(a => Number(a.effect!.getTiming().duration) > 1))).toBe(false);
  await page.keyboard.press("Escape");
  await expect(entry).toBeFocused();
});

test("入席前检索图鉴：分册、简繁、卡文、键盘与原图", async ({page}, info) => {
  await page.goto("/");
  await page.getByPlaceholder("名号").fill("秋水");
  const entry = page.getByRole("button", { name:"卡牌图鉴" });
  await entry.press("Enter");
  const book = page.getByRole("dialog", { name:"卡牌图鉴" });
  const search = book.getByRole("searchbox");
  const list = book.getByRole("listbox", { name:"图鉴目录" });
  const details = book.getByRole("region", { name:"卡牌详情" });
  const art = book.locator(".atlas-art img");
  await expect(list.getByRole("option")).toHaveCount(67);
  for (const [name, count] of [["博丽神社",15],["守矢神社",13],["命莲寺",17],["角色",16],["场所",6]] as const) {
    await book.getByRole("button", {name,exact:true}).click();
    await expect(list.getByRole("option")).toHaveCount(count);
    if (name === "守矢神社") await expect(list.getByRole("option",{name:"扩展御柱"})).toBeVisible();
  }
  await list.getByRole("option", {name:"人类村落"}).click();
  await expect(details).toContainText("自选一副牌堆");
  await expect(art).toHaveAttribute("src", "/cards/scene_human_village.webp");
  await book.getByRole("button", {name:"角色",exact:true}).click();
  await search.fill("博麗靈夢");
  await expect(list.getByRole("option")).toHaveAccessibleName("博丽灵梦");
  await expect(art).toHaveAttribute("src", "/cards/reimu.webp");
  await expect(details).toContainText("体力");
  await book.getByRole("button", {name:"全部",exact:true}).click();
  await search.fill("南無三");
  await expect(details).toContainText("南无三");
  await search.fill("无此卡名的关键字");
  await expect(book).toContainText("没有匹配的牌");
  await expect(art).toHaveCount(0);
  await search.fill("地底薔薇");
  await expect(list.getByRole("option")).toHaveAccessibleName("地底蔷薇");
  await search.press("Enter");
  await expect(list).toBeFocused();
  await book.getByRole("button",{name:"放大地底蔷薇"}).click();
  const zoom = page.getByRole("dialog", {name:"地底蔷薇",exact:true});
  await expect(zoom.getByRole("img")).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(zoom).toHaveCount(0);
  await expect(book).toBeVisible();
  await book.getByRole("button",{name:"清空搜索"}).click();
  await search.press("ArrowDown");
  await list.press("End");
  await expect(details).toContainText("魔法之森");
  await list.press("Home");
  await expect(list.getByRole("option").first()).toHaveAttribute("aria-selected","true");
  await list.press("ArrowDown");
  await expect(list.getByRole("option").nth(1)).toHaveAttribute("aria-selected","true");
  await list.getByRole("option",{name:"神枪「冈格尼尔」"}).click();
  await art.evaluate((img:HTMLImageElement)=>img.decode());
  if(process.env.TOURANKI_SHOTS) await page.screenshot({path:info.outputPath("atlas.png")});
  await page.keyboard.press("Escape");
  await expect(entry).toBeFocused();
  await expect(page.getByPlaceholder("名号")).toHaveValue("秋水");
});

test.describe("手持设备图鉴",()=>{
  test.use({hasTouch:true});
  test("短横屏与最窄竖屏能切换、读卡和关闭",async({page},info)=>{
    await page.setViewportSize({width:320,height:480});
    await page.goto("/");
    await page.getByRole("button",{name:"卡牌图鉴"}).tap();
    const book=page.getByRole("dialog",{name:"卡牌图鉴"});
    for(const [width,height] of [[320,480],[390,844],[568,320]] as const) {
      await page.setViewportSize({width,height});
      await book.getByRole("button",{name:"角色",exact:true}).tap();
      await book.getByRole("option",{name:"封兽鵺"}).tap();
      await expect(book.getByRole("region")).toContainText("封兽鵺");
      const zoom=book.getByRole("button",{name:"放大封兽鵺"});
      await expect(zoom).toBeInViewport({ratio:.96});
      await expect(book.getByRole("button",{name:"关闭"})).toBeInViewport({ratio:1});
      await zoom.locator("img").evaluate((img:HTMLImageElement)=>img.decode());
      if(process.env.TOURANKI_SHOTS) await page.screenshot({path:info.outputPath(`atlas-${width}.png`)});
      await zoom.tap();
      await page.getByRole("dialog",{name:"封兽鵺",exact:true}).getByRole("button",{name:"关闭"}).tap();
      await book.getByRole("button",{name:"场所",exact:true}).tap();
      await expect(book.getByRole("option")).toHaveCount(6);
    }
    await book.getByRole("button",{name:"关闭"}).tap();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
