import { useLayoutEffect, useRef } from "react";
import type { PointerEvent } from "react";
import { CardFace, tip } from "./assets.tsx";
import type { ObjectAction } from "./actions.tsx";
import { cancelDrag, dropTap, playerDropId, useDrag } from "./drag.tsx";
import type { DropPayload } from "./drag.tsx";
import { abilityStateText } from "./format.ts";
import { abilityName, abilityTip, cardName } from "./glossary.ts";
import type { AbilityState, LegalAction, Pending, PlayerState, RoleCard, State } from "./types.ts";
import "./spellcasting.css";

function spellTitle(name: string) {
  return name.match(/「(.+?)」/)?.[1] ?? name.replace(/^通常能力：/, "");
}

function Mon() {
  return <svg className="spell-mon" viewBox="-18 -18 36 36" aria-hidden="true" fill="currentColor">
    <circle r="16.5" fill="none" stroke="currentColor" />
    {[0, 72, 144, 216, 288].map(angle => <path key={angle} transform={`rotate(${angle})`}
      d="M0 -3 C-5 -5 -8 -11 -2 -14 L0 -12 L2 -14 C8 -11 5 -5 0 -3 M0 -5 L1 -10 L-1 -10Z" fillRule="evenodd" />)}
    <circle r="2.2" />
  </svg>;
}

export function SpellTray({ abilities, actions, payloads, reacting, onCast, onDragStart, onArm }: {
  abilities: AbilityState[];
  actions: ReadonlyMap<string, ObjectAction[]>;
  payloads: ReadonlyMap<string, DropPayload>;
  reacting: string | undefined;
  onCast: (choices: LegalAction[]) => void;
  onDragStart: (event: PointerEvent, payload: DropPayload) => void;
  onArm: (payload: DropPayload) => void;
}) {
  const drag = useDrag();
  return <div className="hud-spell-tray" role="group" aria-label="技能">
    {abilities.map(ability => {
      const { id } = ability;
      const direct = actions.get(id);
      const payload = payloads.get(id);
      const response = id === reacting;
      const active = !response && !!(direct || payload);
      const aim = active && !direct && payload;
      const selected = !!payload && drag?.payload === payload;
      const name = abilityName(id);
      const status = response ? "响应中" : selected ? "收回" : aim ? (isArea(aim) ? "选地" : "选人") : direct ? "发动" : "";
      const state = abilityStateText(ability, active || response);
      return <button type="button" key={id} data-ability={id} aria-pressed={aim ? selected : undefined}
        aria-label={[name, status, state].filter(Boolean).join(" · ")} aria-haspopup={aim ? undefined : "dialog"}
        className={`spell-card${active ? " is-targetable" : ""}${aim ? " is-draggable" : ""}${response ? " is-responding" : ""}`}
        data-tip-open={!active ? true : undefined}
        onPointerDown={aim ? event => onDragStart(event, aim) : undefined}
        onClick={event => {
          if (!active) return;
          if (direct) onCast(direct.map(item => item.action));
          else if (aim && event.detail === 0) onArm(aim);
        }}
        {...tip({ title: name, kicker: state, summary: abilityTip(id) })}>
        <Mon /><span>{spellTitle(name)}</span>{status && <em>{status}</em>}
      </button>;
    })}
  </div>;
}

function isArea(payload: DropPayload) {
  return payload.actions.values().next().value?.params?.slot !== undefined;
}

export function SpellAim({ players }: { players: PlayerState[] }) {
  const drag = useDrag();
  if (drag?.payload.visual !== "spell") return null;
  const { payload } = drag;
  const area = isArea(payload);
  const hint = area ? "选择场所" : "选择玩家";
  return <section className="spell-aim" aria-label={hint}>
    <div className="aim-title" role="status"><Mon /><strong>{spellTitle(payload.label)}</strong><span>{hint}</span></div>
    {!area && <div className="aim-seats">
      {players.map(p => {
        const id = playerDropId(p.id);
        return payload.actions.has(id) && <button type="button" key={id} data-drop={id}
          aria-label={`选择 ${p.seat + 1} 号 ${p.name}`} onClick={() => dropTap(id)}>
          <i className="seat-badge" data-seat={p.seat}>{p.seat + 1}</i><strong translate="no">{p.name}</strong>
        </button>;
      })}
    </div>}
    {!drag.active && <button type="button" className="spell-withdraw" onClick={cancelDrag}>收回符卡</button>}
  </section>;
}

/** A server question is already in progress. Only its offered responses can advance it. */
export function SpellQuestion({ pending, state, ability }: { pending: Pending; state: State; ability: string }) {
  const ctx = pending.context!;
  const name = abilityName(ability);
  const targets = ctx.targets ?? (ctx.player ? [ctx.player] : []);
  const scene = ctx.reason === "post_roll" && ctx.d4 && ctx.d6 ? ctx.d4 + ctx.d6 : null;
  const place = scene && state.board.places.find(p => p.numbers.includes(scene));
  return <>
    <strong className="spell-prompt">{name}</strong>
    {scene ? <span>{ctx.d4} + {ctx.d6} = {scene} · {place ? `${place.name}（${place.players.length} 人在场）` : "没有对应场所"}</span>
      : pending.text === "是否使用特殊能力？" ? abilityTip(ability) : pending.text}
    {!!targets.length && <small className="spell-context">{ctx.attack_all ? "全体攻击" : "目标"} · {targets.map(id => {
      const p = state.players.find(player => player.id === id);
      return p && <b key={id} translate="no">{p.seat + 1} 号 {p.name}</b>;
    })}</small>}
  </>;
}

// Display the consequences of the offered action, never construct a new one from these strings.
function effectOf(action: LegalAction) {
  const { option, card } = action.params ?? {};
  if (card) return { tone: "equipment", title: `获得装备 · ${cardName(card)}` };
  if (option === "heal") return { tone: "heal", title: "回复 1 点伤害" };
  switch (action.ability) {
    case "sakuya_eternal_meek": return { tone: "damage", title: "掷四面骰，造成等量伤害" };
    case "nue_ryuuji_bow": return { tone: "damage", title: "造成 1 点伤害" };
    case "marisa_master_spark": return { tone: "damage", title: "掷六面骰，造成等量伤害" };
    case "eirin_life_game": return { tone: "cast", title: "将伤害值调至 7" };
    case "eirin_chuuten_no_tenchi": return { tone: "cast", title: "更改胜利条件" };
    case "parsee_jealousy": return { tone: "heal", title: "为自己回复 1 点伤害" };
    case "yuyuko_bloom": return { tone: "cast", title: "追加回合" };
    case "utsuho_mega_flare": return { tone: "damage", title: "场所内每人受到 1 点伤害" };
    case "utsuho_nuclear_rampage": return { tone: "damage", title: "投掷两枚骰子" };
    default: return { tone: "cast", title: option === "damage" ? "造成伤害" : "确认发动" };
  }
}

export function SpellSheet({ choices, state, role, onChoose, onRetarget, onCancel }: {
  choices: LegalAction[];
  state: State;
  role: RoleCard | undefined;
  onChoose: (action: LegalAction) => void;
  onRetarget: (() => void) | undefined;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const { ability, params } = choices[0]!;
  const player = state.players.find(p => p.id === params?.target);
  const place = state.board.places.find(p => String(p.slot) === params?.slot);
  const name = abilityName(ability!);
  return <dialog ref={dialog} className="spell-sheet" aria-labelledby="spell-title" aria-describedby="spell-effect"
    onCancel={onCancel} onClick={e => { if (e.target === e.currentTarget) onCancel(); }}
    onKeyDown={e => { if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault(); }}>
    <div className="spell-print">
      <div className="spell-portrait" aria-hidden="true">
        {role && <img src={`/portraits/${role.id}-bust.webp`} alt="" draggable={false} />}
      </div>
      <div className="spell-script">
        <div className="spell-caption"><Mon />{choices.length > 1 ? "选择效果" : "确认发动"}</div>
        <h2 id="spell-title">{name}</h2>
        <p id="spell-effect">{abilityTip(ability!)}</p>
        {(player || place) && <div className="spell-recipient">
          {player && <><i className="seat-badge" data-seat={player.seat}>{player.seat + 1}</i>
            <strong translate="no">{player.name}</strong><span>受伤 {player.damage}</span></>}
          {place && <><strong>{place.name}</strong><span>{place.players.length} 人在场</span></>}
          <button type="button" onClick={onRetarget}>重选{place ? "场所" : "玩家"}</button>
        </div>}
        <div className="spell-effects">
          {choices.map(action => {
            const { tone, title } = effectOf(action);
            const card = action.params?.card;
            return <button type="button" key={title} data-effect={tone} onClick={() => onChoose(action)}>
              {card ? <CardFace id={card} alt="" /> : <Mon />}
              <span>{title}</span>
            </button>;
          })}
          {!player && !place && onRetarget && <button type="button" onClick={onRetarget}><Mon />选择目标</button>}
        </div>
        <button type="button" className="spell-withdraw" onClick={onCancel}>取消发动</button>
      </div>
    </div>
  </dialog>;
}
