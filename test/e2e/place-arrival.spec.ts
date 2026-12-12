import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

type ArrivalWindow = Window & {
  renderArrival?: (requiresAction: boolean) => void;
  renderAttack?: () => void;
  renderField?: (attack: boolean) => void;
};

async function mountArrival(page: Page): Promise<void> {
  await page.route("**/src/main.tsx*", (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.goto("/");
  await page.clock.install();
  await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const [{ default: React }, { default: { createRoot } }, {
      AttackPhaseNotice,
      PlaceArrivalNotice,
      Board,
    }, { TooltipLayer }] = await Promise.all([
      load("/node_modules/.vite/deps/react.js"),
      load("/node_modules/.vite/deps/react-dom_client.js"),
      load("/src/table.tsx"),
      load("/src/tooltip.tsx"),
      load("/src/styles.css"),
    ]);
    const root = createRoot(document.getElementById("root")!);
    const place = {
      slot: 3,
      place: "eientei",
      name: "永远亭",
      numbers: [9],
      players: [],
    };
    (window as ArrivalWindow).renderArrival = (requiresAction: boolean) => {
      root.render(React.createElement(React.Fragment, null,
        React.createElement(PlaceArrivalNotice, {
          place,
          requiresAction,
          hasEquipment: false,
          onDismiss: () => root.render(null),
        }),
        React.createElement(TooltipLayer),
      ));
    };
    (window as ArrivalWindow).renderAttack = () => {
      root.render(React.createElement(AttackPhaseNotice, {
        players: [{id:"p7", name:"玩家7",seat:7}],
        actions: new Map([["p7", [{action:{type:"attack",targets:["p7"]}}]]]),
        onDismiss: () => root.render(null),
      }));
    };
    (window as ArrivalWindow).renderField = (attack: boolean) => {
      const players = Array.from({ length: 8 }, (_,seat) => ({ id:`p${seat}`, seat, name:`玩家${seat}`, slot:0 }));
      const occupied = { ...place, slot:0, players:players.map(p => p.id) };
      const actions = attack ? new Map([["p7", [{label:"攻击玩家7",action:{type:"attack",targets:["p7"]}}]]]) : new Map();
      const state = { turn: {player:"p0"}, players, board: { places:[place,occupied], ranges:[[0,3],[8,9]] } };
      root.render(React.createElement("main", {className:"app is-playing"},
        React.createElement("header", {className:"masthead"}),
        React.createElement(TooltipLayer),
        React.createElement("section", {className:"table-arena"},
          React.createElement(Board, {
            state, me:"p0", lastEvent:null, finished:false, placeActions:new Map(),
            playerActions:actions,
            onObjectAction: () => document.title="已攻击", onPlayerPick: (id:string) => document.title=`查看 ${id}`,
          }),
          React.createElement("div", {className:"table-focus"}, React.createElement(AttackPhaseNotice, {
            players, actions, onAction: () => document.title="已攻击",
            phaseAction:{ label:"不攻击 · 结束回合", onActivate:() => document.title="已跳过" },
          })),
        )));
    };
  });
}

test("passive place arrival can be clicked away and auto-dismisses", async ({ page }) => {
  await mountArrival(page);
  await page.evaluate(() => (window as ArrivalWindow).renderArrival!(false));
  await expect(page.locator(".place-arrival")).toBeVisible();
  await expect(page.locator(".place-arrival-effect-copy")).toContainText("造成 2 点伤害，或回复 1 点");
  await page.locator(".place-arrival-effect-panel").click();
  await expect(page.locator(".place-arrival")).toHaveCount(0);

  await page.evaluate(() => (window as ArrivalWindow).renderArrival!(false));
  await expect(page.locator(".place-arrival")).toBeVisible();
  await page.clock.fastForward(4300);
  await expect(page.locator(".place-arrival")).toHaveCount(0);
});

test("action-required place arrival stays until the game flow completes it", async ({ page }) => {
  await mountArrival(page);
  await page.evaluate(() => (window as ArrivalWindow).renderArrival!(true));
  const arrival = page.locator(".place-arrival");
  await expect(arrival).toHaveAttribute("data-requires-action", "true");
  await expect(arrival.locator("img")).toHaveCount(0);
  await expect(arrival.locator(".place-arrival-effect-copy")).toContainText("回复 1 点");
  await arrival.locator(".place-arrival-effect").dispatchEvent("click");
  await page.clock.fastForward(5000);
  await expect(arrival).toBeVisible();
  await page.evaluate(() => (window as ArrivalWindow).renderField!(false));
  await page.locator(".place-card").first().hover();
  const detail = page.locator(".tip-panel");
  await expect(detail).toBeVisible();
  await expect(detail).toContainText("永远亭");
  await expect(detail).toContainText("骰子合计 9 时移动到这里");
  await expect(detail).toContainText("回复 1 点");
  await page.mouse.move(900, 600);
  await expect(detail).toHaveCount(0);
});

test("attack phase guidance stays until clicked", async ({ page }) => {
  await mountArrival(page);
  await page.evaluate(() => (window as ArrivalWindow).renderAttack!());
  const notice = page.locator(".attack-phase-notice");
  await expect(notice).toBeVisible();
  await expect(notice.locator(".place-arrival-effect-panel")).toContainText("选择攻击目标");
  await page.clock.fastForward(5000);
  await expect(notice).toBeVisible();
  await notice.locator(".place-arrival-effect-panel").click();
  await expect(notice).toHaveCount(0);
});

test("no attack targets: occupants remain inspectable and only pass advances play", async ({ page }) => {
  await mountArrival(page);
  await page.evaluate(() => (window as ArrivalWindow).renderField!(false));
  await expect(page.locator(".player-piece.is-targetable")).toHaveCount(0);
  await page.locator('[data-player-id="p3"]').click();
  await expect(page).toHaveTitle("查看 p3");
  await page.getByRole("button", { name:"不攻击 · 结束回合" }).click();
  await expect(page).toHaveTitle("已跳过");
});

test("slot zero shows all eight occupants and only the authorized target attacks", async ({ page }) => {
  await mountArrival(page);
  await page.evaluate(() => (window as ArrivalWindow).renderField!(true));
  await expect(page.locator(".board-place")).toHaveCount(2);
  await expect(page.locator('[data-slot="0"] .player-piece')).toHaveCount(8);
  await expect(page.locator(".player-piece.is-targetable")).toHaveCount(1);
  await page.locator('[data-player-id="p7"]').click();
  await expect(page).toHaveTitle("已攻击");
});
