// 行动层：把 Core 下发的 legal_actions 翻译成按钮与拖拽手势。
//
// 注意事项：这里**不做任何合法性判断**——能做什么完全由服务端的 legal_actions 决定，
// 前端只负责把每条 action 变成可点/可拖的入口，并原样回发。空列表＝只能等待。

import { cardImage, tip } from "./assets.tsx";
import { PROMPT_LABEL, abilityName, cardName } from "./glossary.ts";
import { placeDropId, playerDropId } from "./drag.tsx";
import type { DropPayload } from "./drag.tsx";
import type { LegalAction, Pending, State } from "./types.ts";

export interface ActionButton {
  label: string;
  action: LegalAction;
  kind: "primary" | "danger" | "ghost" | "normal";
}

export interface DragSource {
  label: string;
  image: string | null;
  payload: DropPayload;
}

export interface DragSources {
  buttons: ActionButton[];
  chips: DragSource[];
  /** 拖动自己的棋子＝相邻移动（每个合法相邻场所一个落点）。 */
  ownSeal: DropPayload | null;
  /** 拖动别人的装备＝夺取 / 拖动自己的装备＝交付（按 legal 里带 card 的条目决定）。 */
  equipment: Map<string, DropPayload>;
  /** 拖动牌堆＝抽该卡组的卡（人类村落的自选卡组同样走这里）。 */
  decks: Map<string, DropPayload>;
  /** 询问里若选项值是玩家，可以直接把卡面拖到那个人身上回应。 */
  prompt: DropPayload | null;
}

const DECK_LABEL: Record<string, string> = { hakurei: "博麗", moriya: "守矢", kleinji: "命蓮寺" };

const PLACE_LABEL: Record<string, string> = {
  hakurei: "博丽神社",
  moriya: "守矢神社",
  kleinji: "命莲寺",
  human_village: "人类村落",
  eientei: "永远亭",
  magic_forest: "魔法之森",
};

function areaLabel(action: LegalAction): string {
  const place = PLACE_LABEL[action.place ?? ""] ?? "场所";
  switch (action.place) {
    case "hakurei":
      return "抽博麗卡";
    case "moriya":
      return "抽守矢卡";
    case "kleinji":
      return "抽命蓮寺卡";
    case "human_village":
      return `自选卡组：${DECK_LABEL[action.deck ?? ""] ?? "卡組"}`;
    case "eientei":
      return action.mode === "heal" ? "永远亭：回复 1" : "永远亭：伤害 2";
    case "magic_forest":
      return "魔法之森：夺取装备";
    default:
      return place;
  }
}

/** useDragSources 把 legal_actions 整理成「按钮 + 拖拽源」。 */
export function buildDragSources(
  state: State,
  legal: LegalAction[],
  pending: Pending | null,
  me: string,
): DragSources {
  const nameOf = (id: string): string =>
    state.players.find((player) => player.id === id)?.name ?? "未知玩家";
  const label = (id: string): string => cardName(id);
  const buttons: ActionButton[] = [];
  const chips: DragSource[] = [];
  const equipment = new Map<string, DropPayload>();
  const decks = new Map<string, DropPayload>();
  const adjacent = new Map<string, Record<string, unknown>>();

  for (const action of legal) {
    switch (action.type) {
      case "move":
        if (action.mode === "adjacent" && action.slot !== undefined) {
          adjacent.set(placeDropId(action.slot), action);
        } else if (action.mode === "dice") {
          buttons.push({ label: "擲骰移動", action, kind: "primary" });
        }
        break;
      case "area": {
        const base = areaLabel(action);
        if (action.target) {
          const payload: DropPayload = {
            label: `${base} → ${nameOf(action.target)}`,
            image: null,
            actions: new Map([[playerDropId(action.target), action]]),
          };
          chips.push({ label: `${base} → ${nameOf(action.target)}`, image: null, payload });
          if (action.place === "kleinji" || action.place === "human_village") {
            const deck = action.place === "kleinji" ? "kleinji" : (action.deck ?? "kleinji");
            decks.set(deck, payload);
          }
        } else if (action.card) {
          const payload = {
            label: `${base} → ${label(action.card)}`,
            image: null,
            actions: new Map([[playerDropId(me), action]]),
          };
          equipment.set(action.card, payload);
          chips.push({ label: payload.label, image: cardImage(action.card), payload });
        } else {
          buttons.push({ label: base, action, kind: "normal" });
          if (action.place === "hakurei" || action.place === "moriya") {
            decks.set(action.place, {
              label: base,
              image: null,
              actions: new Map([[playerDropId(me), action]]),
            });
          }
          if (action.place === "human_village" && action.deck) {
            decks.set(action.deck, {
              label: base,
              image: null,
              actions: new Map([[playerDropId(me), action]]),
            });
          }
        }
        break;
      }
      case "attack": {
        const targets = action.targets ?? [];
        if (targets.length === 1) {
          const only = targets[0] ?? "";
          const payload: DropPayload = {
            label: `攻击 ${nameOf(only)}`,
            image: null,
            actions: new Map([[playerDropId(only), action]]),
          };
          chips.push({ label: payload.label, image: null, payload });
        } else if (targets.length > 1) {
          buttons.push({ label: "攻击（射程内全体）", action, kind: "danger" });
        }
        break;
      }
      case "ability": {
        const target = action.params?.["target"];
        const name = abilityName(action.ability ?? "");
        if (target) {
          const payload: DropPayload = {
            label: `${name} → ${nameOf(target)}`,
            image: null,
            actions: new Map([[playerDropId(target), action]]),
          };
          chips.push({ label: payload.label, image: null, payload });
        } else {
          buttons.push({ label: `能力：${name}`, action, kind: "normal" });
        }
        break;
      }
      case "pass":
        buttons.push({
          label: state.turn.step === "attack" ? "放弃攻击" : "不進行",
          action,
          kind: "ghost",
        });
        break;
      case "reveal":
        buttons.push({ label: "公開身份", action, kind: "ghost" });
        break;
      default:
        if (action.type !== "respond") {
          buttons.push({ label: "可用操作", action, kind: "normal" });
        }
        break;
    }
  }

  const promptPayload: DropPayload | null =
    pending && pending.player === me
      ? (() => {
          const actions = new Map<string, Record<string, unknown>>();
          for (const option of pending.options) {
            if (typeof option.value === "string" && state.players.some((p) => p.id === option.value)) {
              actions.set(playerDropId(option.value), {
                type: "respond",
                prompt_id: pending.prompt_id,
                value: option.value,
              });
            }
          }
          if (actions.size === 0) return null;
          return {
            label: pending.private_info?.card ? "把命莲寺卡交给谁" : "选择目标",
            image: cardImage(pending.private_info?.card?.id ?? null),
            actions,
          };
        })()
      : null;

  return {
    buttons,
    chips,
    ownSeal:
      adjacent.size > 0
        ? { label: "相邻移动", image: null, actions: adjacent }
        : null,
    equipment,
    decks,
    prompt: promptPayload,
  };
}

export function waitingText(
  state: State,
  legal: LegalAction[],
  waitingFor: string,
  me: string,
): string | null {
  if (legal.length > 0) return null;
  if (waitingFor && waitingFor !== me) {
    const name = state.players.find((player) => player.id === waitingFor)?.name ?? "未知玩家";
    return `等待 ${name} 处理询问…`;
  }
  const turnName = state.players.find((player) => player.id === state.turn.player)?.name ?? "";
  return `等待 ${turnName} 行动…`;
}

export function PromptPanel({
  pending,
  onRespond,
  onDragCard,
  source,
}: {
  pending: Pending;
  onRespond: (value: unknown) => void;
  onDragCard?: ((event: React.PointerEvent) => void) | undefined;
  source?: DropPayload | null | undefined;
}) {
  const card = pending.private_info?.card;
  return (
    <div className="prompt-panel">
      <header className="prompt-head">
        <span className="prompt-kind">{PROMPT_LABEL[pending.kind] ?? "待处理选择"}</span>
        <p className="prompt-text">{pending.text}</p>
      </header>
      {card && (
        <figure
          className={`prompt-card${onDragCard ? " is-draggable" : ""}`}
          onPointerDown={onDragCard}
          {...(source ? tip(source.label) : {})}
        >
          <img src={cardImage(card.id) ?? ""} alt="命莲寺卡" draggable={false} />
          <figcaption>{card.text}</figcaption>
        </figure>
      )}
      <div className="prompt-options">
        {pending.options.map((option, index) => (
          <button
            type="button"
            key={`${pending.prompt_id}-${index}`}
            onClick={() => onRespond(option.value)}
          >
            {option.label}
          </button>
        ))}
        {pending.allow_pass && (
          <button type="button" className="is-ghost" onClick={() => onRespond(undefined)}>
            放弃
          </button>
        )}
      </div>
      {onDragCard && <p className="hint">提示：也可以把这张卡直接拖到目标身上。</p>}
    </div>
  );
}
