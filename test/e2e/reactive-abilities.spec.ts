import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import type { LegalAction } from "../../src/types.ts";

// Browser-level protocol edge cases: render the production adapter/HUD, not a second
// implementation of game rules. Real-engine Cirno outcomes live in Core's ability tests.
async function mountReaction(page: Page, ability: string, options: { card?: boolean; omitAbility?: boolean } = {}) {
  await page.route("**/src/main.tsx", (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.goto("/");
  await page.evaluate(async ({ ability, options }) => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const [{ default: React }, { default: { createRoot } }, { PlayerHUD, HandFan }, { buildDragSources, promptLegalAction }, { TooltipLayer }] = await Promise.all([
      load("/node_modules/.vite/deps/react.js"),
      load("/node_modules/.vite/deps/react-dom_client.js"),
      load("/src/player-hud.tsx"),
      load("/src/actions.tsx"),
      load("/src/tooltip.tsx"),
      load("/src/styles.css"),
    ]);
    const state = {
      phase: "running", mode: "normal", round: 2,
      turn: { player: "other", step: "attack", extra_turns: 0 },
      board: { places: [], ranges: [] }, decks: {}, result: null,
      players: [{ id: "me", seat: 0, name: "反应玩家", alive: true, slot: 0, damage: 9, revealed: false, role: null, hp: 9, equipment: ["hakurei_sake"], is_judge: false }],
    };
    const card = options.card ? { id: "hakurei_eientei_heal", text: "已公开卡牌效果" } : undefined;
    const pending = {
      prompt_id: "reaction-1", player: "me", kind: "yes_no", text: "是否发动这次能力？", allow_pass: true,
      context: { ability },
      private_info: card ? { card } : undefined,
      options: [{ value: true, label: "接受效果" }, { value: false, label: "不使用" }],
    };
    const legal = [
      { type: "respond", prompt_id: pending.prompt_id, value: true, future_field: { preserved: "accept" } },
      { type: "respond", prompt_id: pending.prompt_id, value: false, future_field: { preserved: "decline" } },
      { type: "pass", prompt_id: pending.prompt_id },
    ];
    const sources = buildDragSources(state, legal, pending, "me");
    const selected: unknown[] = [];
    (window as Window & { selected?: unknown[] }).selected = selected;
    const respond = (value: unknown) => selected.push(promptLegalAction(legal, pending, value));
    const root = createRoot(document.getElementById("root")!);
    root.render(React.createElement(React.Fragment, null,
      React.createElement(PlayerHUD, {
        state, me: "me", priv: { abilities: options.omitAbility ? [] : [{ id: ability, usable: false, used: false }] },
        abilityActions: sources.abilities, abilityPayloads: sources.abilityDrags,
        tableActions: sources.table, pending, onRespond: respond,
        onInspect: () => {},
        onAction: (action: { action: unknown }) => selected.push(action.action), onDragStart: () => {}, labelOf: (id: string) => id,
      }),
      React.createElement(HandFan, {
        me: "me", handCards: [], pendingCard: card ?? null, pendingInHand: false,
        equipmentCards: state.players[0]?.equipment ?? [], equipmentPayloads: sources.equipment,
        activeProtection: false, memory: [], players: state.players,
        handPayload: null, playActions: sources.hand, pending,
        onRespond: respond, onAction: (action: { action: unknown }) => selected.push(action.action),
        onDragStart: () => {}, labelOf: (id: string) => id,
      }),
      React.createElement(TooltipLayer),
    ));
  }, { ability, options });
}

async function selections(page: Page): Promise<LegalAction[]> {
  return page.evaluate(() => (window as Window & { selected: LegalAction[] }).selected);
}

test("Cirno reaction is visibly actionable despite inactive ordinary ability and can be accepted or refused", async ({ page }) => {
  await mountReaction(page, "cirno_freeze_atmosphere");
  const spell = page.getByRole("button", { name: /接受效果/ });
  await expect(spell).toBeVisible();
  await expect(page.locator(".hud-pending-choices").getByRole("button", { name: /接受效果/ })).toHaveCount(0);
  await spell.click();
  expect(await selections(page)).toEqual([
    { type: "respond", prompt_id: "reaction-1", value: true, future_field: { preserved: "accept" } },
  ]);
  await page.getByRole("button", { name: "不使用", exact: true }).click();
  expect((await selections(page))[1]).toEqual({ type: "respond", prompt_id: "reaction-1", value: false, future_field: { preserved: "decline" } });
});

test("non-Cirno card-backed reaction has one affirmative route and supports keyboard acceptance and refusal", async ({ page }) => {
  await mountReaction(page, "eirin_rising_game", { card: true });
  const spell = page.getByRole("button", { name: /接受效果/ });
  await expect(spell).toBeVisible();
  await expect(page.locator(".hand-card")).not.toHaveAttribute("role", "button");
  await expect(page.getByRole("button", { name: "不使用", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "展开自己的手牌" })).toBeVisible();
  await spell.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  await page.getByRole("button", { name: "不使用", exact: true }).focus();
  await page.keyboard.press("Enter");
  expect((await selections(page)).map((action) => action.value)).toEqual([true, true, false]);
});

test("ability context without a rendered spell keeps the affirmative prompt choice", async ({ page }) => {
  await mountReaction(page, "future_reactive_ability", { omitAbility: true, card: true });
  const accept = page.getByRole("button", { name: /接受效果/ });
  await expect(accept).toBeVisible();
  await expect(page.getByRole("button", { name: "不使用", exact: true })).toBeVisible();
  await expect(page.locator(".hand-card")).not.toHaveAttribute("role", "button");
  await accept.click();
  expect((await selections(page)).map((action) => action.value)).toEqual([true]);
});

test("owned spell and equipment explanations remain inspectable outside the player's turn", async ({ page }) => {
  await mountReaction(page, "cirno_freeze_atmosphere");
  await expect(page.locator(".hud-card-tray")).toHaveCount(0);
  await expect(page.locator('.player-hand-fan [data-hand-equipment="hakurei_sake"]')).toBeVisible();
  await page.locator(".spell-card").hover();
  await expect(page.locator(".tip-stack")).toContainText("冻符「急冻大气」");
  await page.mouse.move(4, 4);
  await expect(page.locator(".tip-stack")).toHaveCount(0);
  const equipment = page.locator('[data-equipment-card="hakurei_sake"]');
  const equipmentBox = await equipment.boundingBox();
  expect(equipmentBox).not.toBeNull();
  await equipment.dispatchEvent("pointerover", {
    pointerType: "mouse",
    clientX: equipmentBox!.x + equipmentBox!.width / 2,
    clientY: equipmentBox!.y + equipmentBox!.height / 2,
  });
  await expect(page.locator(".tip-stack")).toBeVisible();
  await expect(page.locator(".tip-stack")).toContainText("酒");
});
