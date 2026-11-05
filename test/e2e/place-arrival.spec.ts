import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

type ArrivalWindow = Window & {
  renderArrival?: (requiresAction: boolean) => void;
  renderDrawnCard?: () => void;
  renderAttack?: () => void;
  renderTargetlessDimmer?: () => void;
  renderTargetlessAttackGuide?: () => void;
};

async function mountArrival(page: Page): Promise<void> {
  await page.route("**/src/main.tsx", (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.goto("/");
  await page.clock.install();
  await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const [{ default: React }, { default: { createRoot } }, {
      AttackPhaseNotice,
      DrawnCardNotice,
      PlaceArrivalNotice,
    }, { ActionGuide }, { TooltipLayer }] = await Promise.all([
      load("/node_modules/.vite/deps/react.js"),
      load("/node_modules/.vite/deps/react-dom_client.js"),
      load("/src/table.tsx"),
      load("/src/action-guide.tsx"),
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
          onDismiss: () => root.render(null),
        }),
        React.createElement(TooltipLayer),
      ));
    };
    (window as ArrivalWindow).renderDrawnCard = () => {
      root.render(React.createElement(DrawnCardNotice, {
        card: { id: "hakurei_sake", text: "测试卡牌效果" },
        deck: "hakurei",
        owner: "fixture-player",
        ready: true,
        onDismiss: () => root.render(null),
      }));
    };
    (window as ArrivalWindow).renderAttack = () => {
      root.render(React.createElement(AttackPhaseNotice, {
        onDismiss: () => root.render(null),
      }));
    };
    (window as ArrivalWindow).renderTargetlessDimmer = () => {
      root.render(React.createElement(ActionGuide, {
        kind: null,
        enabled: true,
        targetsKey: "no-targets",
        forceDim: true,
      }));
    };
    (window as ArrivalWindow).renderTargetlessAttackGuide = () => {
      root.render(React.createElement(React.Fragment, null,
        ...["p-one", "p-two", "p-three"].map((player, index) => React.createElement("span", {
          className: "player-piece is-targetable",
          "data-player-id": player,
          key: player,
          style: { position: "fixed", left: `${80 + index * 80}px`, top: "80px", width: "32px", height: "32px" },
        })),
        React.createElement("button", {
          type: "button",
          "data-phase-control": true,
          className: "fixture-phase-pass",
          style: { position: "fixed", left: "220px", top: "220px", width: "180px", height: "40px" },
        }, "不攻击 · 结束回合"),
        React.createElement(ActionGuide, {
          kind: "players",
          enabled: true,
          targetsKey: "",
        }),
      ));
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
  await expect(arrival.locator(".place-arrival-guidance")).toContainText("请按牌桌高亮选择");
  await arrival.locator(".place-arrival-card .place-card").hover();
  const detail = page.locator(".tip-panel");
  await expect(detail).toBeVisible();
  await expect(detail).toContainText("永远亭");
  await expect(detail).toContainText("骰子合计 9 时移动到这里");
  await expect(detail).toContainText("场所行动");
  await page.mouse.move(1, 1);
  await expect(detail).toHaveCount(0);
  await arrival.locator(".place-arrival-effect").dispatchEvent("click");
  await page.clock.fastForward(5000);
  await expect(arrival).toBeVisible();
});

test("drawn functional card uses the place notice layout and can auto-dismiss", async ({ page }) => {
  await mountArrival(page);
  await page.evaluate(() => (window as ArrivalWindow).renderDrawnCard!());
  const notice = page.locator(".drawn-card-notice");
  await expect(notice).toBeVisible();
  await expect(notice.locator(".drawn-card-preview .card-face")).toBeVisible();
  await expect(notice.locator(".place-arrival-effect-copy")).toContainText("卡牌效果");
  await expect(notice.locator(".place-arrival-effect-copy")).toContainText("回复【2】点伤害值");
  await expect(notice.locator(".place-arrival-skip")).toHaveCount(0);
  await notice.locator(".drawn-card-preview").click();
  await expect(notice).toHaveCount(0);

  await page.evaluate(() => (window as ArrivalWindow).renderDrawnCard!());
  await expect(page.locator(".drawn-card-notice")).toBeVisible();
  await page.clock.fastForward(4300);
  await expect(page.locator(".drawn-card-notice")).toHaveCount(0);
});

test("attack phase guidance stays until clicked", async ({ page }) => {
  await mountArrival(page);
  await page.evaluate(() => (window as ArrivalWindow).renderAttack!());
  const notice = page.locator(".attack-phase-notice");
  await expect(notice).toBeVisible();
  await expect(notice.locator(".place-arrival-effect-copy")).toContainText("点击同一区域内高亮的其他玩家");
  await page.clock.fastForward(5000);
  await expect(notice).toBeVisible();
  await notice.locator(".place-arrival-effect-panel").click();
  await expect(notice).toHaveCount(0);
});

test("targetless phase guidance still renders a full dim background", async ({ page }) => {
  await mountArrival(page);
  await page.evaluate(() => (window as ArrivalWindow).renderTargetlessDimmer!());
  await page.clock.fastForward(350);
  const guide = page.locator(".action-guide");
  await expect(guide).toHaveClass(/is-active/);
  await expect(guide).toHaveAttribute("data-guide-kind", "phase");
  await expect(guide).toHaveCSS("opacity", "1");
  await expect(guide.locator("mask rect")).toHaveCount(1);
});

test("attack guidance with no legal players highlights only the phase pass", async ({ page }) => {
  await mountArrival(page);
  await page.evaluate(() => (window as ArrivalWindow).renderTargetlessAttackGuide!());
  await page.clock.fastForward(350);
  const guide = page.locator(".action-guide");
  await expect(guide).toHaveAttribute("data-guide-kind", "phase");
  await expect(guide.locator("mask rect")).toHaveCount(2);
  await expect(page.locator(".fixture-phase-pass")).toBeVisible();
  await expect(page.locator(".player-piece.is-targetable")).toHaveCount(3);
});
