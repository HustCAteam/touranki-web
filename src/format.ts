import { CARD_COPY, MODE_LABEL, abilityName, roleCopy } from "./glossary.ts";
import type { AbilityState, GameEvent, Room, State } from "./types.ts";

export function abilityStateText(ability: AbilityState, actionable = false): string {
  const details = [actionable || ability.usable ? "可用" : "待机"];
  if (ability.uses !== undefined) details.push(`已发动 ${ability.uses} 次`);
  else if (ability.used) details.push("已发动");
  if (ability.progress !== undefined || ability.id === "marisa_master_spark") {
    details.push(`${ability.id === "marisa_master_spark" ? "累计伤害" : "累计值"} ${ability.progress ?? 0}`);
  }
  return details.join(" · ");
}

export function abilityStateClass(ability: AbilityState, actionable = false): string {
  return actionable || ability.usable ? "is-usable" : ability.used ? "is-used" : "";
}

export interface TextContext {
  state: State | null;
  room: Room | null;
  cards: Record<string, string>;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function seatName(ctx: TextContext, id: unknown): string {
  return ctx.state?.players.find(player => player.id === id)?.name ??
    ctx.room?.players.find(player => player.player_id === id)?.name ?? "玩家";
}

function cardLabel(ctx: TextContext, data: Record<string, unknown>): string {
  const brief = asRecord(data.card);
  const id = text(brief.id) || text(data.card_id);
  return CARD_COPY[id]?.name || text(brief.name) || text(brief.text) || ctx.cards[id] || "卡牌";
}

const CAUSE_LABEL: Record<string, string> = {
  card: "卡牌", attack: "攻击", place: "场所", ability: "能力", klein: "命莲寺卡",
  judge: "判定", setup: "开局", loot: "夺取", move: "移动",
};

export function declarationLabel(direction: unknown): string {
  return direction === "obey" ? "遵从指示" : direction === "nothing" ? "什么都不会发生" : "";
}

export function eventText(event: GameEvent, ctx: TextContext): string {
  const data = event.data ?? {};
  const who = seatName(ctx, data.player);
  switch (event.type) {
    case "game_created": {
      const mode = MODE_LABEL[text(data.mode)];
      return `建立对局${mode ? ` · ${mode}` : ""}${typeof data.seed === "number" ? ` · 种子 ${data.seed}` : ""}`;
    }
    case "game_started": return "对局开始";
    case "turn_started": return `${typeof data.round === "number" ? `第 ${data.round} 轮 · ` : ""}${who} 的回合`;
    case "turn_ended": return `${who} 结束回合`;
    case "dice_rolled": {
      const label = CAUSE_LABEL[text(data.cause)] ?? "判定";
      const { d4, d6 } = data;
      const four = typeof d4 === "number" && d4 > 0;
      const six = typeof d6 === "number" && d6 > 0;
      const result = four && six ? `${d4} + ${d6} = ${d4 + d6}` : four ? `四面骰 ${d4}` : six ? `六面骰 ${d6}` : "";
      return `${who} ${label}掷骰${result ? `：${result}` : ""}`;
    }
    case "move": {
      const to = ctx.state?.board.places.find(place => place.slot === data.to_slot);
      const kind = data.cause === "setup" ? "开局落位" : data.cause === "adjacent" ? "相邻移动" :
        data.cause === "pendulum" ? "灵摆移动" : "移动";
      return `${who} ${kind}${to ? ` → ${to.name}` : ""}`;
    }
    case "reroll": return `${who} 掷回原地，重掷`;
    case "card_drawn": return `${who} 翻开「${cardLabel(ctx, data)}」`;
    case "card_resolved": return data.reason === "ineffective"
      ? `${who} 弃置「${cardLabel(ctx, data)}」 · 未生效`
      : `${who} 结算「${cardLabel(ctx, data)}」`;
    case "equipment_gained": return `${who} 获得装备「${cardLabel(ctx, data)}」`;
    case "equipment_lost": return `${who} 失去装备「${cardLabel(ctx, data)}」`;
    case "klein_drawn": return `${who} 抽到「${cardLabel(ctx, data)}」`;
    case "klein_given": return `${who} → ${seatName(ctx, data.target)}，交付「${cardLabel(ctx, data)}」`;
    case "klein_resolved": {
      // 公开的是收牌者的宣言，不是私牌卡面。交付双方另有获准的记忆记录。
      const declaration = declarationLabel(data.direction);
      const from = data.giver ? `${seatName(ctx, data.giver)} → ` : "";
      return `${from}${who}${declaration ? ` 宣言「${declaration}」` : " 无处理宣言"}`;
    }
    case "damage":
    case "heal": {
      const source = data.by && data.by !== data.player ? `${seatName(ctx, data.by)} → ` : "";
      const label = CAUSE_LABEL[text(data.cause)];
      const amount = typeof data.amount === "number" ? ` ${data.amount} 点` : "";
      // 旧流水没有回复前的伤害值；清零时 amount 可能包含溢出，不能当成实际回复量。
      const change = event.type === "damage" ? `受到${amount}伤害` :
        data.after === 0 && data.amount !== 0 ? "伤害归零" : `回复${amount}`;
      const total = typeof data.after === "number" && change !== "伤害归零" ? `，伤害值 ${data.after}` : "";
      return `${source}${who} ${change}${total}${label ? ` · ${label}` : ""}`;
    }
    case "protection": return `${who} 获得攻击免疫，持续至下次移动`;
    case "ability":
    case "ability_used": return `${who} 发动${abilityName(text(data.ability))}`;
    case "revealed": {
      const role = asRecord(data.role);
      const known = ctx.state?.players.find(player => player.id === data.player)?.role;
      const id = text(data.role) || text(role.id) || known?.id;
      const name = (id && roleCopy(id)?.name) || text(role.name) || known?.name || text(data.role);
      return `${who} ${event.visibility === "private" ? "出示身份" : "公开身份"}${name ? `：${name}` : ""}`;
    }
    case "died": return `${who} 退场`;
    case "loot": {
      const cards = Array.isArray(data.cards) ? data.cards : data.card_id ? [data.card_id] : [];
      const detail = cards.map(card_id => cardLabel(ctx, { card_id })).join("、");
      const action = data.target ? `夺取 ${seatName(ctx, data.target)} 的装备` : "弃置剩余装备";
      return `${who} ${action}${detail ? `：${detail}` : ""}`;
    }
    case "extra_turn": return typeof data.amount === "number" ? `${who} 获得 ${data.amount} 个追加回合` : `${who} 开始追加回合`;
    case "judge_check": return `${seatName(ctx, data.judge ?? data.player)} 成为审判员`;
    case "game_over": {
      const result = ctx.room?.result;
      if (result) return `${seatName(ctx, result.conceder)} ${result.cause === "timeout" ? "超时" : "离线"}认输`;
      const winners = Array.isArray(data.winners) ? data.winners : ctx.state?.result?.winners;
      return winners ? `对局结束：${winners.length ? winners.map(winner => seatName(ctx, asRecord(winner).player)).join("、") + " 获胜" : "无人胜出"}` : "对局结束";
    }
    default: return "对局更新";
  }
}
