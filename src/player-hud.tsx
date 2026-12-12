import { useId, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import { DieShape, equipmentKey } from "./actions.tsx";
import type { ObjectAction } from "./actions.tsx";
import { AnimatedNumber } from "./animated-number.tsx";
import { CardFace, ReviewedText, cardImage, tip } from "./assets.tsx";
import { EquipmentCard, EquipmentOption } from "./cards.tsx";
import { armDrag } from "./drag.tsx";
import type { DropPayload } from "./drag.tsx";
import { GLOSSARY, cardCopy, cardEffect, roleCopy } from "./glossary.ts";
import { SpellTray } from "./spellcasting.tsx";
import { cardAccent } from "./themes.ts";
import type { CardBrief, LegalAction, Pending, Private, State } from "./types.ts";
import "./player-hud.css";

type Interaction = {
  onRespond: (value: unknown) => void;
  onAction: (action: ObjectAction) => void;
  onDragStart: (event: PointerEvent, payload: DropPayload) => void;
  onArm?: ((payload: DropPayload) => void) | undefined;
  labelOf: (id: string) => string;
};

function preventRepeat(event: KeyboardEvent) {
  if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
}

function Lens() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
    <circle cx="9" cy="9" r="7" /><path d="M14 14l7 7M5.5 9h7M9 5.5v7" />
  </svg>;
}

function useObjectMenu(sources: ReadonlyMap<string, ObjectAction[]>, onAction: Interaction["onAction"]) {
  const [menu, setMenu] = useState<{ title: string; actions: ObjectAction[] } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    if (!menu) return;
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, [menu]);
  useLayoutEffect(() => { setMenu(null); }, [sources]);

  // A native close event is queued and can arrive after the next menu opens.
  function dismiss() {
    dialog.current?.close();
    setMenu(null);
  }

  return {
    open: setMenu,
    choices: menu && <dialog ref={dialog} className="object-actions" aria-label={menu.title}
      onCancel={dismiss} onKeyDown={preventRepeat}
      onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}>
      <h2>{menu.title}</h2>
      {menu.actions.map((item, index) => <button key={index} type="button" onClick={() => {
        dismiss();
        onAction(item);
      }}>{item.label}</button>)}
      <button type="button" onClick={dismiss}>返回</button>
    </dialog>,
  };
}

function TurnOptions({ pending, response, tableActions, onRespond, onAction, labelOf }: Pick<Interaction, "onRespond" | "onAction" | "labelOf"> & {
  pending: Pending | null;
  response: ObjectAction | undefined;
  tableActions: ObjectAction[];
}) {
  // The host and HUD can mount in the same commit.
  const [host, setHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => { setHost(document.getElementById("turn-options")); }, []);
  const canPass = pending?.allow_pass && !pending.options.some((option) => option.value === false);
  if (!tableActions.length && !response && !pending?.options.length && !canPass) return null;
  const equipment = tableActions.some(item => item.equipment);
  const controls = <div className={`turn-options${pending?.context?.ability ? " is-spell" : ""}`} onKeyDown={preventRepeat}
    role={equipment ? "group" : undefined} aria-label={equipment ? "可选装备" : undefined}>
    {response && <button type="button" className="spell-accept" onClick={() => onAction(response)}>
      {response.label === "使用" ? "发动" : response.label}
    </button>}
    {tableActions.map((item, index) => item.equipment
      ? <EquipmentOption key={index} {...item.equipment}
          label={item.action.type === "area" ? labelOf(item.equipment.card) : item.label || labelOf(item.equipment.card)}
          onChoose={() => onAction(item)} />
      : <button key={index} type="button" data-phase-control className={`hud-phase-button is-${item.kind}`} onClick={() => onAction(item)}>
          {item.label}
        </button>)}
    {pending && (pending.options.length > 0 || canPass) && <div className="hud-pending-choices" role="group" aria-label={pending.text}>
      {pending.options.map((option, index) => {
        const dice = pending.kind === "choose_dice" && typeof option.value === "object" && option.value !== null
          ? option.value as { die?: string; face?: number } : null;
        const mode = pending.kind === "discard_card" ? "discard" :
          pending.kind === "choose_mode" && typeof option.value === "string" ? option.value : undefined;
        return <button type="button" className={`choice-token${option.value === true ? " is-accept" : ""}`} data-mode={mode}
          key={`${pending.prompt_id}-${index}`} onClick={() => onRespond(option.value)}>
          {(dice?.die === "d4" || dice?.die === "d6") && <DieShape kind={dice.die} value={dice.face ?? ""} />}
          {mode === "discard" && <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 16v5h18v-5M12 3v13m-6-6 6 6 6-6"/></svg>}
          <span>{option.label}</span>
        </button>;
      })}
      {canPass && <button type="button" className="choice-token is-pass" data-phase-control onClick={() => onRespond(undefined)}>跳过</button>}
    </div>}
  </div>;
  return host ? createPortal(controls, host) : controls;
}

export function PlayerHUD({
  state, priv, me, abilityActions, abilityPayloads, tableActions, pending,
  onRespond, onAction, onCast, onDragStart, onArm = armDrag, onInspect, labelOf, children,
}: Interaction & {
  state: State;
  priv: Private | null;
  me: string;
  abilityActions: ReadonlyMap<string, ObjectAction[]>;
  abilityPayloads: ReadonlyMap<string, DropPayload>;
  tableActions: ObjectAction[];
  pending: Pending | null;
  onInspect: () => void;
  onCast: (choices: LegalAction[]) => void;
  children: ReactNode;
}) {
  const mine = state.players.find((player) => player.id === me);
  if (!mine) return null;
  const hp = priv?.role_card?.hp ?? mine.hp;
  const role = mine.revealed && (mine.role ?? priv?.role_card);
  const name = role ? roleCopy(role.id)?.name ?? role.name : mine.name;
  const extraTurns = state.turn.extra_turn_queue?.filter((id) => id === me).length || (state.turn.player === me && state.turn.extra_turns) || 0;
  const abilityId = pending?.context?.ability;
  // Put the exact affirmative beside the decline. Card-only prompts still live on their card.
  const response = pending?.kind === "yes_no" && abilityId && priv?.abilities?.some(ability => ability.id === abilityId)
    ? abilityActions.get(abilityId)?.find(({ action }) => action.type === "respond" && action.prompt_id === pending.prompt_id && action.value === true)
    : undefined;
  const onCard = pending?.kind === "yes_no" && !abilityId && (pending.private_info?.card ?? pending.context?.card);
  const remaining = pending && (response || onCard) ? { ...pending, options: pending.options.filter(option => option.value !== true) } : pending;

  return (
    <section className="player-hud" aria-label="自己的角色与技能" onKeyDown={preventRepeat}>
      <div className="hud-character" data-public={mine.revealed}>
        {children}
      </div>
      <div className="hud-overview">
        <button className="hud-role-details" type="button" aria-label={`角色详情 · ${name}`} onClick={onInspect}>
          <i className="seat-badge" data-seat={mine.seat}>{mine.seat + 1}</i>
          <strong translate={role ? undefined : "no"}>{name}</strong><Lens />
        </button>
        <div className="hud-vitals">
          <span>体力 <b>{hp === undefined ? "?" : <AnimatedNumber value={Math.max(0, hp - mine.damage)} />}</b> / {hp ?? "?"}</span>
          <span>受伤 <b className="hud-damage"><AnimatedNumber value={mine.damage} increaseIsGood={false} /></b></span>
        </div>
        {(!mine.alive || mine.is_judge || extraTurns > 0) && <div className="hud-status-tray">
          {!mine.alive && <span>已退场</span>}
          {mine.is_judge && <button type="button" data-tip-open aria-haspopup="dialog" {...tip({ title: "审判", summary: GLOSSARY.judge })}>审判</button>}
          {extraTurns > 0 && <span>额外回合 ×{extraTurns}</span>}
        </div>}
      </div>
      {priv?.abilities?.length ? <SpellTray abilities={priv.abilities} actions={abilityActions} payloads={abilityPayloads}
        reacting={response ? abilityId : undefined} onCast={onCast} onDragStart={onDragStart} onArm={onArm} /> : null}
      <TurnOptions pending={remaining} response={response} tableActions={tableActions} labelOf={labelOf} onRespond={onRespond} onAction={onAction} />
    </section>
  );
}

function fanStyle(index: number, total: number): CSSProperties {
  const offset = index - (total - 1) / 2;
  return {
    "--fan-offset": offset,
    "--fan-angle": `${offset * Math.min(12, 18 / Math.max(1, total - 1))}deg`,
    "--fan-depth": `${Math.min(6, Math.abs(offset) * 2)}%`,
  } as CSSProperties;
}

export function HandFan({
  me, handCards, equipmentCards, equipmentPayloads, activeProtection, handDrags,
  pendingCard, pendingInHand, handPayload, playActions, pending, onRespond, onAction, onDragStart, onArm = armDrag, labelOf,
}: Interaction & {
  me: string;
  handCards: CardBrief[];
  equipmentCards: string[];
  equipmentPayloads: ReadonlyMap<string, DropPayload>;
  activeProtection: boolean;
  handDrags: ReadonlyMap<string, DropPayload>;
  pendingCard: CardBrief | null;
  pendingInHand: boolean;
  handPayload: DropPayload | null;
  playActions: ReadonlyMap<string, ObjectAction[]>;
  pending: Pending | null;
}) {
  const transient = pendingCard && !pendingInHand ? pendingCard : null;
  const pendingLabel = pending?.kind === "discard_card" ? "待弃牌" : "待处理";
  const pendingIndex = pendingCard && pendingInHand ? handCards.findIndex(card => card.id === pendingCard.id) : -1;
  const useCard = pending?.kind === "yes_no" && !pending.context?.ability && pending.options.find((option) => option.value === true);
  const stripCount = equipmentCards.length + Number(activeProtection);
  const [expanded, setExpanded] = useState(false);
  const [selection, setSelection] = useState<{ index: number; id: string } | null>(null);
  const activeIndex = selection && handCards[selection.index]?.id === selection.id ? selection.index : 0;
  const detailCard = handCards[activeIndex];
  const reviewed = detailCard && cardCopy(detailCard.id);
  const detailDialog = useRef<HTMLDialogElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const detailTitle = useId();
  const menu = useObjectMenu(playActions, onAction);
  useLayoutEffect(() => { detailDialog.current?.close(); }, [activeIndex, detailCard?.id, detailCard?.text, me]);
  if (!handCards.length && !stripCount && !transient) return null;

  function renderCard(card: CardBrief, index: number) {
    const temporary = index < 0;
    const isPending = temporary || index === pendingIndex;
    const payload = isPending ? handPayload : null;
    const accept = isPending && useCard;
    const actions = temporary || accept || payload ? undefined : playActions.get(card.id);
    const drag = payload ?? (actions?.length ? handDrags.get(card.id) : null);
    const playable = Boolean(payload || accept || actions?.length);
    const copy = cardCopy(card.id);
    const title = labelOf(card.id);
    const actionLabel = payload?.label || (accept && accept.label) || (actions && actions.length > 1 ? "选择效果" : actions?.[0]?.label);
    const activate = () => {
      if (payload) onArm(payload);
      else if (accept) onRespond(true);
      else if (actions && actions.length > 1) menu.open({ title, actions });
      else if (actions?.[0]) onAction(actions[0]);
    };
    return (
      <figure
        className={`${temporary ? "pending-card" : "fan-card hand-card"}${playable ? " is-playable" : ""}${drag ? " is-draggable" : ""}`}
        data-hand-card={temporary ? undefined : card.id} data-transient-card={temporary ? card.id : undefined}
        data-hand-index={temporary ? undefined : index} data-card-owner={me} data-selected={selection && activeIndex === index ? true : undefined}
        key={temporary ? `pending-${card.id}` : `${card.id}-${index}`}
        style={temporary ? undefined : fanStyle(index, handCards.length)} tabIndex={0}
        role={playable ? "button" : undefined} aria-label={actionLabel ? `${title} · ${actionLabel}` : title}
        data-tip-open={!playable ? true : undefined} aria-haspopup={!playable || (actions && actions.length > 1) ? "dialog" : undefined}
        onFocus={temporary ? undefined : () => setSelection({ index, id: card.id })}
        onPointerDown={drag ? event => onDragStart(event, drag) : undefined}
        onClick={playable ? event => { if (!drag || event.detail === 0) activate(); } : undefined}
        onKeyDown={playable ? event => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            if (!event.repeat) activate();
          }
        } : undefined}
        {...tip({
          title, kicker: temporary ? pendingLabel : "手牌", summary: copy ? undefined : cardEffect(card.id, card.text),
          detail: actions?.length === 1 ? "拖给目标，或拖到桌心打出" : actionLabel,
          detailLabel: "操作", titleRuns: copy?.nameRuns, reviewLines: copy?.lines,
          image: cardImage(card.id) ?? undefined, color: cardAccent(card.id), layout: "card",
        })}>
        <CardFace id={card.id} alt={`${title}卡面`}><figcaption>{title}</figcaption></CardFace>
        {temporary && <span>{pendingLabel}</span>}
      </figure>
    );
  }

  return (
    <div className="player-hand-fan" data-hand-zone={me} data-equipment-zone={me} tabIndex={-1}
      aria-label="自己的手牌与装备" role="region"
      data-expanded={expanded || undefined} data-strip={stripCount > 0 || undefined} data-pending={transient ? true : undefined}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false); }}
      onKeyDown={(event) => {
        preventRepeat(event);
        if (event.key === "Escape" && expanded && !(event.target as Element).closest("dialog")) {
          setExpanded(false);
          handle.current?.focus();
        }
      }}>
      {transient && renderCard(transient, -1)}
      {detailCard && <div className="hand-rack" style={{ "--fan-gaps": Math.max(1, handCards.length - 1) } as CSSProperties}>
        <button ref={handle} type="button" className="hand-zone-handle" aria-label={expanded ? "收起自己的手牌" : "展开自己的手牌"}
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          手牌 <b>{handCards.length}</b><Lens />
        </button>
        {expanded && <div className="hand-tools">
          {handCards.length > 1 && <select aria-label="选择手牌" value={activeIndex} onChange={(event) => {
            const index = Number(event.currentTarget.value);
            setSelection({ index, id: handCards[index]!.id });
          }}>
            {handCards.map((card, index) => <option key={index} value={index}>{index + 1} · {labelOf(card.id)}</option>)}
          </select>}
          <button type="button" className="hand-details" aria-haspopup="dialog" onClick={() => detailDialog.current?.showModal()}>手牌详情</button>
        </div>}
        {handCards.map(renderCard)}
        <dialog ref={detailDialog} className="hand-detail-dialog" aria-labelledby={detailTitle}
          onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
          <header>
            <h2 id={detailTitle}>{reviewed ? <ReviewedText lines={[reviewed.nameRuns]} /> : labelOf(detailCard.id)}</h2>
            <button type="button" autoFocus onClick={() => detailDialog.current?.close()}>关闭</button>
          </header>
          <CardFace key={detailCard.id} id={detailCard.id} alt={labelOf(detailCard.id)} />
          {reviewed ? <ReviewedText lines={reviewed.lines} className="hand-detail-copy" /> : <p>{cardEffect(detailCard.id, detailCard.text)}</p>}
        </dialog>
        {menu.choices}
      </div>}
      {stripCount > 0 && <div className="private-strip" role="group" aria-label="装备与持续状态">
        {equipmentCards.map((id, index) => {
          const payload = equipmentPayloads.get(equipmentKey(me, id));
          return <div key={`${id}-${index}`} className={`hand-equipment-card${payload ? " is-playable" : ""}`} data-hand-equipment={id}>
            <EquipmentCard id={id} label={labelOf(id)} owner={me} tilt={0}
              onDragStart={payload ? (event) => onDragStart(event, payload) : undefined}
              onActivate={payload ? () => onArm(payload) : undefined} />
            <span className="fan-card-kind">装备</span>
          </div>;
        })}
        {activeProtection && <figure className="hand-status-card" data-hand-status="hakurei_sangetsu_hideout"
          role="button" tabIndex={0} data-tip-open aria-haspopup="dialog"
          {...tip({ title: labelOf("hakurei_sangetsu_hideout"), kicker: "持续生效", summary: "不受攻击伤害，直到下次开始移动。", image: cardImage("hakurei_sangetsu_hideout") ?? undefined, color: cardAccent("hakurei_sangetsu_hideout"), layout: "card" })}>
          <CardFace id="hakurei_sangetsu_hideout" alt={labelOf("hakurei_sangetsu_hideout")} />
          <figcaption>免伤</figcaption>
        </figure>}
      </div>}
    </div>
  );
}
