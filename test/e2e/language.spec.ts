import { expect, test, type Locator, type Page, type WebSocketRoute } from "@playwright/test";
import type { LegalAction, StateMessage } from "../../src/types.ts";

async function switchScript(page: Page, target: "zh-Hans" | "zh-Hant") {
  const traditional = target === "zh-Hant";
  const trigger = page.getByRole("button", { name: traditional ? "应用显示" : "應用顯示" });
  await trigger.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveAccessibleName(/\S/);
  const select = dialog.getByRole("combobox", { name: traditional ? "游戏文字" : "遊戲文字" });
  await expect(select).toHaveValue(traditional ? "zh-Hans" : "zh-Hant");
  await expect(select.getByRole("option")).toHaveText(["简体中文", "繁體中文"]);
  await select.selectOption(target);
  await expect(dialog.getByRole("combobox", { name: traditional ? "遊戲文字" : "游戏文字" })).toHaveValue(target);
  await expect(dialog.getByRole("checkbox", { name: traditional ? "減少動態" : "减少动态" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: traditional ? "應用顯示" : "应用显示" })).toBeFocused();
}

test("切换游戏文字保留输入、日文标题与名号，刷新后可切回简体", async ({ page }) => {
  await page.goto("/");
  const name = "画龙点睛";
  await page.getByRole("textbox", { name: "名号" }).fill(name);
  await switchScript(page, "zh-Hant");
  await expect(page.getByRole("textbox", { name: "名號" })).toHaveValue(name);
  await expect(page.getByPlaceholder("名號")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/幻想郷闘乱記\s*げんそうきょう・とうらんき/);
  const session = page.waitForRequest("**/api/v1/sessions");
  await page.getByRole("button", { name: "入席" }).click();
  expect((await session).postDataJSON().name).toBe(name);
  await expect(page.getByRole("tab", { name: "開宴" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("tab", { name: "開宴" })).toBeVisible();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  const room = page.getByRole("textbox", { name: "宴席之名" });
  await room.fill("风铃与纸鹤");
  await switchScript(page, "zh-Hans");
  await expect(page.getByRole("tab", { name: "开宴" })).toBeVisible();
  await expect(room).toHaveValue("风铃与纸鹤");
  await expect(page.getByText(name, { exact: true })).toBeVisible();
});

async function expectPurpleBoss(surface: Locator) {
  const faction = surface.getByText(/^Boss(?:方|阵营|陣營)$/i);
  await expect(faction).toBeVisible();
  await expect(faction).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(faction).toHaveCSS("background-image", "none");
  const [red, green, blue] = await faction.evaluate(node => getComputedStyle(node).color.match(/\d+/g)!.map(Number));
  expect(blue!).toBeGreaterThan(red!);
  expect(red!).toBeGreaterThan(green!);
}

test("对局中即时转换本人角色与新询问，Boss 只着紫色，回应原样发送", async ({ page }) => {
  const me = "p0";
  const players = ["纸鹤", "青砚", "小满"].map((name, seat) => ({
    id: `p${seat}`, seat, name, alive: true, slot: 0, damage: 0, revealed: false, role: null, equipment: [], is_judge: false,
  }));
  const room = {
    room_id: "r-script", game_id: "g-script", name: "夜宴", phase: "running", host_player_id: me, max_players: 3,
    players: players.map(({ id, name, seat }) => ({ player_id: id, name, seat, ready: true, online: true })),
    ruleset: { mode: "basic", abilities: false },
  };
  const view: StateMessage = {
    type: "state", seq: 1, pending: null, legal_actions: [{ type: "move", mode: "dice" }],
    private: { role_card: { id: "reimu", name: "博丽灵梦", hp: 11, camp: "jiki", revealed: false, win_condition: "Boss方全灭" } },
    state: {
      players, phase: "running", mode: "basic", round: 1, result: null, decks: {}, board: { places: [], ranges: [] },
      turn: { player: me, step: "move", extra_turns: 0 },
    },
  };
  let channel: WebSocketRoute;
  const actions: LegalAction[] = [];
  await page.route("**/rooms/r-script/state?**", route => route.fulfill({ json: { ok: true, data: { room, ...view } } }));
  await page.routeWebSocket("**/api/v1/ws", socket => socket.onMessage(raw => {
    const message = JSON.parse(raw.toString());
    if (message.type === "auth") {
      channel = socket;
      socket.send(JSON.stringify({ type: "welcome", player_id: me }));
    } else if (message.type === "action") actions.push(message.action);
  }));
  await page.addInitScript(() => {
    sessionStorage.setItem("touranki.session", JSON.stringify({ player_id: "p0", name: "纸鹤", token: "test" }));
    sessionStorage.setItem("touranki.room", JSON.stringify("r-script"));
  });
  await page.goto("/");
  const seal = page.getByRole("button", { name: /纸鹤，身份未公开/ });
  await seal.hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toContainText("【胜利条件】Boss方全灭");
  await expectPurpleBoss(tip);
  await switchScript(page, "zh-Hant");
  await page.getByRole("button", { name: /纸鹤，身份未公開/ }).hover();
  await expect(tip).toContainText("【勝利條件】Boss方全滅");
  await expectPurpleBoss(tip);
  await page.getByRole("button", { name: "角色詳情 · 纸鹤" }).click();
  const details = page.getByRole("dialog", { name: "纸鹤的角色詳情" });
  await expect(details).toContainText("博麗靈夢");
  await expectPurpleBoss(details);
  await page.keyboard.press("Escape");

  const answer = { type: "respond", prompt_id: "q-选择", value: "调整伤害" };
  const next: StateMessage = {
    ...view, seq: 2, waiting_for: me, legal_actions: [answer],
    pending: { player: me, prompt_id: answer.prompt_id, kind: "choose_mode", allow_pass: false,
      text: "请选择处理方式", options: [{ label: "调整伤害", value: answer.value }] },
  };
  channel!.send(JSON.stringify(next));
  const choices = page.getByRole("group", { name: "請選擇處理方式" });
  await expect(page.getByRole("status").filter({ hasText: "請選擇處理方式" })).toBeVisible();
  await choices.getByRole("button", { name: "調整傷害" }).click();
  await expect.poll(() => actions).toEqual([answer]);
});
