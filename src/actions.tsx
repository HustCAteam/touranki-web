// 把收件人当前获准的动作附着到牌桌物件。操作及其扩展字段始终沿用原件。
import { sameValue } from "./api.ts";
import { cardImage } from "./assets.tsx";
import { abilityName, cardName } from "./glossary.ts";
import { placeDropId, playerDropId, tableDropId } from "./drag.tsx";
import type { DropPayload } from "./drag.tsx";
import type { LegalAction, Pending, PlayerState, State } from "./types.ts";

export type ActionVisual = "dice" | "area" | "attack" | "ability" | "pass" | "reveal" | "action";

export function DieShape({ kind, value }: { kind: "d4" | "d6"; value?: string | number | undefined }) {
  return <span className={`die-model die-model-${kind}`} aria-hidden="true">
    <span className="die-body">
      <span className="die-face">{value ? <><span className="die-inlay" /><b>{value}</b></> : null}</span>
      <span className="die-face" /><span className="die-face" /><span className="die-face" />
      {kind === "d6" && <><span className="die-face" /><span className="die-face" /></>}
    </span>
  </span>;
}

export interface ObjectAction {
  label: string;
  action: LegalAction;
  kind: "primary" | "danger" | "ghost" | "normal";
  visual: ActionVisual;
  equipment?: { card: string; holder: PlayerState | undefined };
}

export interface DragSources {
  table: ObjectAction[];
  players: Map<string, ObjectAction[]>;
  places: Map<number, ObjectAction[]>;
  abilities: Map<string, ObjectAction[]>;
  role: ObjectAction | null;
  abilityDrags: Map<string, DropPayload>;
  ownSeal: DropPayload | null;
  equipment: Map<string, DropPayload>;
  decks: Map<string, DropPayload>;
  hand: Map<string, ObjectAction[]>;
  handDrags: Map<string, DropPayload>;
  prompt: DropPayload | null;
}

const DECK_LABEL: Record<string, string> = { hakurei: "博丽", moriya: "守矢", kleinji: "命莲寺" };

export function areaLabel(action: LegalAction): string {
  switch (action.place) {
    case "hakurei":
    case "moriya":
    case "kleinji":
      return `抽${DECK_LABEL[action.place]}卡`;
    case "human_village":
      return `抽${DECK_LABEL[action.deck ?? ""] ?? "场所"}卡`;
    case "eientei":
      return action.mode === "heal" ? "永远亭：回复 1" : "永远亭：伤害 2";
    case "magic_forest":
      return action.card ? "夺取装备" : "不夺取装备";
    default:
      return "场所行动";
  }
}

export function promptLegalAction(
  legal: LegalAction[],
  pending: Pending,
  value: unknown,
): LegalAction | undefined {
  if (value === undefined) {
    return pending.allow_pass
      ? legal.find((action) => action.type === "pass" && action.prompt_id === pending.prompt_id)
      : undefined;
  }
  if (!pending.options.some((option) => sameValue(option.value, value))) return undefined;
  return legal.find((action) => action.type === "respond" && action.prompt_id === pending.prompt_id && sameValue(action.value, value));
}

export function equipmentKey(ownerId: string, cardId: string): string {
  return `${ownerId.length}:${ownerId}${cardId}`;
}

function addObjectAction<K>(map: Map<K, ObjectAction[]>, key: K, action: ObjectAction): void {
  const list = map.get(key);
  if (list) list.push(action);
  else map.set(key, [action]);
}

/** 同一落点可有多个模式。actions 保留落点索引，选择时必须先查 choices。 */
function addDrop(payload: DropPayload, id: string, action: LegalAction): void {
  const first = payload.actions.get(id);
  if (!first) {
    payload.actions.set(id, action);
    return;
  }
  const choices = payload.choices ??= new Map();
  const items = choices.get(id);
  if (items) items.push(action);
  else choices.set(id, [first, action]);
}

export function buildDragSources(
  state: State,
  legal: LegalAction[],
  pending: Pending | null,
  me: string,
): DragSources {
  const nameOf = (id: string): string => state.players.find((player) => player.id === id)?.name ?? "未知玩家";
  const table: ObjectAction[] = [];
  const players = new Map<string, ObjectAction[]>();
  const places = new Map<number, ObjectAction[]>();
  const abilities = new Map<string, ObjectAction[]>();
  const abilityDrags = new Map<string, DropPayload>();
  const equipment = new Map<string, DropPayload>();
  const decks = new Map<string, DropPayload>();
  const hand = new Map<string, ObjectAction[]>();
  let ownSeal: DropPayload | null = null;
  let prompt: DropPayload | null = null;
  let role: ObjectAction | null = null;

  function addDeck(deck: string, label: string, action: LegalAction): void {
    let payload = decks.get(deck);
    if (!payload) {
      payload = { label, back: deck, actions: new Map() };
      decks.set(deck, payload);
    }
    addDrop(payload, playerDropId(me), action);
  }

  function addEquipment(card: string, label: string, action: LegalAction, owner?: string): void {
    const forest = action.type === "area" && action.place === "magic_forest";
    const holders = state.players.filter(player => (!owner || player.id === owner) &&
      (!forest || (player.id !== me && player.alive)) && player.equipment.includes(card));
    const holder = holders.length === 1 ? holders[0] : undefined;
    // 桌心始终有选择入口；只有持有人唯一时，才让对应席位的实物也能点取或拖取。
    table.push({ label, action, kind: "normal", visual: "action", equipment: { card, holder } });
    if (!holder) return;
    const key = equipmentKey(holder.id, card);
    let payload = equipment.get(key);
    if (!payload) {
      payload = { label: `${holder.name} · ${label}`, image: cardImage(card), actions: new Map() };
      equipment.set(key, payload);
    }
    addDrop(payload, playerDropId(me), action);
  }

  for (const action of legal) {
    switch (action.type) {
      case "move": {
        if (action.mode === "adjacent" && action.slot !== undefined) {
          ownSeal ??= { label: "相邻移动", actions: new Map() };
          addDrop(ownSeal, placeDropId(action.slot), action);
          addObjectAction(places, action.slot, { label: ownSeal.label, action, kind: "normal", visual: "area" });
        } else if (action.mode === "dice") {
          table.push({ label: "掷 D4 + D6 移动", action, kind: "primary", visual: "dice" });
        }
        break;
      }
      case "area": {
        const label = areaLabel(action);
        if (action.card) {
          addEquipment(action.card, `${label} · ${cardName(action.card)}`, action, action.target);
        } else if (action.target) {
          addObjectAction(players, action.target, {
            label: `${label} → ${nameOf(action.target)}`,
            action,
            kind: action.mode === "damage" ? "danger" : "normal",
            visual: "area",
          });
        } else {
          const deck = action.place === "human_village" ? action.deck : action.place;
          if (deck && Object.hasOwn(DECK_LABEL, deck)) {
            addDeck(deck, label, action);
          } else {
            const slot = state.board.places.find((place) => place.place === action.place)?.slot;
            const mapped: ObjectAction = { label, action, kind: "normal", visual: "area" };
            if (slot !== undefined) addObjectAction(places, slot, mapped);
            else table.push(mapped);
          }
        }
        break;
      }
      case "attack": {
        const targets = action.targets ?? [];
        if (action.attack_all === true) {
          table.push({ label: "Master Spark：全体攻击", action, kind: "danger", visual: "attack" });
        } else if (targets.length === 1) {
          const id = targets[0]!;
          addObjectAction(players, id, { label: `攻击 ${nameOf(id)}`, action, kind: "danger", visual: "attack" });
        } else if (targets.length > 1) {
          table.push({ label: `攻击 ${targets.map(nameOf).join("、")}`, action, kind: "danger", visual: "attack" });
        }
        break;
      }
      case "play_card":
        if (action.card) {
          addObjectAction(hand, action.card, { label: `打出 ${cardName(action.card)}`, action, kind: "primary", visual: "action" });
        }
        break;
      case "ability": {
        const { target, slot } = action.params ?? {};
        const ability = action.ability ?? "";
        const label = abilityName(ability);
        const place = slot !== undefined ? state.board.places.find(item => String(item.slot) === slot) : undefined;
        if (ability && (target || place)) {
          let payload = abilityDrags.get(ability);
          if (!payload) {
            payload = { label, visual: "spell", actions: new Map() };
            abilityDrags.set(ability, payload);
          }
          addDrop(payload, target ? playerDropId(target) : placeDropId(place!.slot), action);
        } else {
          const mapped: ObjectAction = { label, action, kind: "normal", visual: "ability" };
          if (ability) addObjectAction(abilities, ability, mapped);
          else if (target) addObjectAction(players, target, mapped);
          else table.push(mapped);
        }
        break;
      }
      case "respond": {
        if (pending?.player !== me || action.prompt_id !== pending.prompt_id || action.value === undefined) break;
        const value = action.value;
        const option = pending.options.find((entry) => sameValue(entry.value, value));
        if (!option) break;
        const label = option.label;
        const card = pending.private_info?.card ?? pending.context?.card;
        if (pending.kind === "choose_player" && typeof value === "string" && state.players.some((p) => p.id === value)) {
          prompt ??= { label: card ? `${cardName(card.id)} · 选择目标` : "选择目标", image: cardImage(card?.id), actions: new Map() };
          addDrop(prompt, playerDropId(value), action);
          addObjectAction(players, value, { label, action, kind: "normal", visual: pending.context?.ability ? "ability" : card ? "area" : "action" });
        } else if ((pending.kind === "choose_place" || pending.kind === "choose_place_card") && typeof value === "number" &&
          state.board.places.some((place) => place.slot === value) && state.board.ranges.some((range) => range.includes(value))) {
          addObjectAction(places, value, { label, action, kind: "normal", visual: pending.context?.ability ? "ability" : "area" });
        } else if (pending.kind === "choose_deck" && typeof value === "string" && Object.hasOwn(DECK_LABEL, value)) {
          addDeck(value, label, action);
        } else if (pending.kind === "choose_equipment" && typeof value === "string") {
          // context.owner 是效果牌的原持有者。战利品来自退场者，技能可能已经选定了装备持有人。
          const ctx = pending.context;
          addEquipment(value, label, action, action.target ?? ctx?.player ?? (ctx?.ability ? ctx.params?.target : undefined));
        } else if (pending.kind === "roll_dice" && value === true) {
          table.push({ label, action, kind: "primary", visual: "dice" });
        } else if (pending.kind === "yes_no" && value === true && pending.context?.ability) {
          addObjectAction(abilities, pending.context.ability, { label, action, kind: "normal", visual: "ability" });
        }
        // 其余选项由 HUD / 手牌承接，包含未知类型、无法落位的场所与卡牌确认。
        break;
      }
      case "pass":
        if (!pending && !action.prompt_id) {
          const label = state.turn.step === "attack" ? "不攻击 · 结束回合" : state.turn.step === "area" ? "跳过场所行动" : "不用此能力";
          table.push({ label, action, kind: "ghost", visual: "pass" });
        }
        break;
      case "reveal":
        role = { label: "公开身份", action, kind: "ghost", visual: "reveal" };
        break;
      default:
        table.push({ label: "可用操作", action, kind: "normal", visual: "action" });
    }
  }
  const handDrags = new Map<string, DropPayload>();
  for (const [id, actions] of hand) {
    const payload: DropPayload = { label: cardName(id), image: cardImage(id), actions: new Map() };
    for (const { action } of actions) addDrop(payload, tableDropId, action);
    // The drop remembers a preference, not permission to answer a future prompt.
    if (actions.length === 1) {
      for (const p of state.players) if (p.alive && p.id !== me) addDrop(payload, playerDropId(p.id), actions[0]!.action);
    }
    handDrags.set(id, payload);
  }
  return { table, players, places, abilities, role, abilityDrags, ownSeal, equipment, decks, hand, handDrags, prompt };
}

export function waitingText(state: State, legal: LegalAction[], waitingFor: string, me: string): string | null {
  if (legal.length > 0) return null;
  const player = state.players.find((seat) => seat.id === (waitingFor || state.turn.player));
  if (!player || player.id === me) return "正在同步…";
  return `等待${player.name}${waitingFor ? "回应" : "行动"}`;
}
