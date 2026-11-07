import { useId, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent, ReactNode } from "react";
import { DieShape } from "./actions.tsx";
import type { ObjectAction } from "./actions.tsx";
import { AnimatedNumber } from "./animated-number.tsx";
import { CardFace, ReviewedText, cardFallback, cardImage, tip } from "./assets.tsx";
import { EquipmentCard } from "./cards.tsx";
import type { DropPayload } from "./drag.tsx";
import { abilityStateClass, abilityStateText } from "./format.ts";
import { GLOSSARY, abilityName, abilityTip, cardCopy, cardEffect, roleCopy } from "./glossary.ts";
import { KleinMemoryCard } from "./klein-memory.tsx";
import { cardAccent } from "./themes.ts";
import { campLabel } from "./types.ts";
import type { CardBrief, KleinMemoryEntry, Pending, PlayerState, Private, State } from "./types.ts";
import "./player-hud.css";

type DragStart = (event: PointerEvent, payload: DropPayload) => void;

function fanStyle(index: number, total: number): CSSProperties {
  const centered = index - (total - 1) / 2;
  const fanGaps = Math.max(1, total - 1);
  return {
    "--fan-angle": `${centered * Math.min(5, 18 / fanGaps)}deg`,
    "--fan-offset": `calc(${centered} * var(--hand-spacing))`,
    "--fan-depth": `${Math.min(10, Math.abs(centered) * 5)}px`,
    "--fan-index": index,
  } as CSSProperties;
}

export function PlayerHUD({
  state, priv, me, abilityActions, abilityPayloads, tableActions, pending,
  onRespond, onAction, onDragStart, onInspect, labelOf, children,
}: {
  state: State;
  priv: Private | null;
  me: string;
  abilityActions: ReadonlyMap<string, ObjectAction[]>;
  abilityPayloads: ReadonlyMap<string, DropPayload>;
  tableActions: ObjectAction[];
  pending: Pending | null;
  onRespond: (value: unknown) => void;
  onAction: (action: ObjectAction) => void;
  onDragStart: DragStart;
  onInspect: () => void;
  labelOf: (id: string) => string;
  children: ReactNode;
}) {
  const mine = state.players.find((player) => player.id === me);
  if (!mine) return null;
  const role = priv?.role_card;
  const hp = role?.hp ?? mine.hp;
  const roleName = role ? roleCopy(role.id)?.name ?? role.name : "身份未明";
  const card = pending?.private_info?.card ?? pending?.context?.card;
  // Only move acceptance out of the prompt when a rendered physical object owns it.
  // Reactive abilities may be offered even though their ordinary active-use flag is false.
  const abilityAcceptance = pending?.kind === "yes_no" && pending.context?.ability
    && priv?.abilities?.some((ability) => ability.id === pending.context?.ability)
    && abilityActions.get(pending.context.ability)?.some(({ action }) =>
      action.type === "respond" && action.prompt_id === pending.prompt_id && action.value === true,
    );
  const choices = pending && !["roll_dice", "choose_place", "choose_place_card", "choose_player", "choose_equipment"].includes(pending.kind)
    ? pending.options.filter((option) => !(pending.kind === "yes_no" && option.value === true && (abilityAcceptance || (card && !pending.context?.ability))))
    : [];
  const canPass = Boolean(pending?.allow_pass && !pending.options.some((option) => option.value === false));
  const extraTurns = state.turn.extra_turn_queue?.filter((player) => player === me).length ?? 0;
  const place = state.board.places.find((entry) => entry.slot === mine.slot);

  return (
    <section className="player-hud" aria-label="自己的角色、符卡与装备">
      <div className="hud-overview">
        <div className="hud-character">
          {children}
          <button type="button" className="hud-role-details portrait-detail-trigger" onClick={onInspect}>角色详情</button>
        </div>
        <div className="hud-state-window">
          <header className="hud-identity">
            <span className="hud-owner">{mine.name} · 御身</span>
            <strong>{roleName}</strong>
            <span>{role ? campLabel(role.camp) : "阵营未明"} · {mine.revealed ? "已公开" : "未公开 · 仅自己可见"}</span>
          </header>
          <dl className="hud-vitals" aria-label="角色体力与已受伤害">
            <div className="hud-health"><dt>剩余体力 HP</dt><dd>{hp === undefined ? "?" : <AnimatedNumber value={Math.max(0, hp - mine.damage)} />}<small> / {hp === undefined ? "?" : <AnimatedNumber value={hp} />}</small></dd></div>
            <div className="hud-damage"><dt>已受伤害</dt><dd><AnimatedNumber value={mine.damage} increaseIsGood={false} /></dd></div>
          </dl>
          <div className="hud-status-tray" aria-label="当前状态">
            <span className="hud-location">{mine.alive ? place?.name ?? "未落位" : "已退场"}</span>
            <span className={`hud-status judge-token${mine.is_judge ? " is-on" : ""}`} {...tip({ title: "審判", summary: GLOSSARY.judge })}>審判 · {mine.is_judge ? "生效中" : "未持有"}</span>
            {extraTurns > 0 && <span className="hud-status">额外回合 ×<AnimatedNumber value={extraTurns} /></span>}
            {state.turn.player === me && state.turn.extra_turns > 0 && <span className="hud-status">剩余额外回合 <AnimatedNumber value={state.turn.extra_turns} /></span>}
          </div>

      <div className="hud-spell-tray" aria-label="符卡能力">
        {(priv?.abilities ?? []).map((ability) => {
          const actions = abilityActions.get(ability.id) ?? [];
          const payload = abilityPayloads.get(ability.id);
          const actionable = actions.length > 0 || Boolean(payload);
          const stateText = abilityStateText(ability, actionable);
          const clickAction = actions.length === 1 && !payload ? actions[0] : undefined;
          return (
            <article
              className={`spell-card ${abilityStateClass(ability, actionable)}${actionable ? " is-targetable" : ""}${payload ? " is-draggable" : ""}`}
              key={ability.id}
              aria-label={`${abilityName(ability.id)} · ${clickAction ? `${clickAction.label} · ` : ""}${stateText}`}
              onPointerDown={payload ? (event) => onDragStart(event, payload) : undefined}
              onClick={clickAction ? () => onAction(clickAction) : undefined}
              role={clickAction ? "button" : undefined}
              tabIndex={clickAction ? 0 : undefined}
              onKeyDown={clickAction ? (event) => {
                if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onAction(clickAction); }
              } : undefined}
              {...tip({ title: abilityName(ability.id), kicker: stateText, summary: abilityTip(ability.id) })}
            >
              <img className="spell-sigil" src="/materials/spell-sigil.webp" alt="" aria-hidden="true" />
              <span className="spell-cast">
                {payload ? <em>拖向目标</em> : actions.length > 1 ? actions.map((action) => (
                  <button type="button" key={`${action.label}-${JSON.stringify(action.action)}`} onClick={(event) => { event.stopPropagation(); onAction(action); }}>{action.label}</button>
                )) : <small>{clickAction?.label ?? abilityName(ability.id).split("「")[0]}</small>}
              </span>
              <span className="hud-spell-state">
                {actionable || ability.usable ? "可用" : "待機"}
                {ability.uses !== undefined ? <> · 已发动 <AnimatedNumber value={ability.uses} /> 次</> : ability.used ? " · 曾发动" : null}
                {(ability.progress !== undefined || ability.id === "marisa_master_spark") && <> · {ability.id === "marisa_master_spark" ? "累计伤害" : "累计值"} <AnimatedNumber value={ability.progress ?? 0} /></>}
              </span>
            </article>
          );
        })}
      </div>
          {pending?.kind === "choose_equipment" && <div className="hud-equipment-choices" aria-label={pending.text}>
            {pending.options.map((option, index) => (
              <button type="button" className="equipment-choice" key={`${pending.prompt_id}-${index}`} onClick={() => onRespond(option.value)} aria-label={option.label}>
                {typeof option.value === "string" ? <CardFace id={option.value} alt="" /> : option.label}
              </button>
            ))}
          </div>}
          <div className="hud-phase-controls" aria-label="回合操作">
            {tableActions.map((action) => (
              <button
                type="button"
                className={`hud-phase-button is-${action.kind}`}
                data-phase-control
                key={JSON.stringify(action.action)}
                onClick={() => onAction(action)}
              >
                {action.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {pending && (choices.length > 0 || canPass) && (
        <div className="hud-pending-choices">
          <p>{pending.text}</p>
          <div className="choice-rack" aria-label={pending.text}>
            {choices.map((option, index) => {
              const dice = pending.kind === "choose_dice" && typeof option.value === "object" && option.value !== null
                ? option.value as { die?: string; face?: number }
                : null;
              return (
                <button type="button" className="choice-token" key={`${pending.prompt_id}-${index}`} onClick={() => onRespond(option.value)}>
                  {dice?.die === "d4" || dice?.die === "d6"
                    ? <DieShape kind={dice.die} value={dice.face ?? ""} />
                    : <span className="choice-token-mark" aria-hidden="true">{option.value === false ? "×" : "符"}</span>}
                  <small>{option.label}</small>
                </button>
              );
            })}
            {canPass && <button type="button" className="choice-token is-pass" data-phase-control onClick={() => onRespond(undefined)}><span className="choice-token-mark" aria-hidden="true">×</span><small>不使用</small></button>}
          </div>
        </div>
      )}
    </section>
  );
}

export function HandFan({
  me, handCards, equipmentCards, equipmentPayloads, activeProtection, memory, players,
  pendingCard, pendingInHand, handPayload, playActions, pending, onRespond, onAction, onDragStart, labelOf,
}: {
  me: string;
  handCards: CardBrief[];
  equipmentCards: string[];
  equipmentPayloads: ReadonlyMap<string, DropPayload>;
  activeProtection: boolean;
  memory: readonly KleinMemoryEntry[];
  players: readonly PlayerState[];
  pendingCard: CardBrief | null;
  pendingInHand: boolean;
  handPayload: DropPayload | null;
  playActions: ReadonlyMap<string, ObjectAction>;
  pending: Pending | null;
  onRespond: (value: unknown) => void;
  onAction: (action: ObjectAction) => void;
  onDragStart: DragStart;
  labelOf: (id: string) => string;
}) {
  const showCardUse = pending?.kind === "yes_no" && !pending.context?.ability && pendingCard && pending.options.some((option) => option.value === true);
  const transient = pendingCard && !pendingInHand;
  const visibleHand = transient ? [...handCards, pendingCard] : handCards;
  const [selection, setSelection] = useState<{ index: number; id: string } | null>(null);
  const activeIndex = selection && visibleHand[selection.index]?.id === selection.id ? selection.index : 0;
  const detailCard = visibleHand[activeIndex];
  const selectCard = (index: number) => {
    const card = visibleHand[index];
    if (card) setSelection({ index, id: card.id });
  };
  const reviewed = detailCard ? cardCopy(detailCard.id) : undefined;
  const detailDialog = useRef<HTMLDialogElement>(null);
  const detailTitle = useId();
  useLayoutEffect(() => {
    detailDialog.current?.close();
  }, [activeIndex, detailCard?.id, detailCard?.text, me]);
  // 抽到的命莲寺牌会同时进入实体手牌与私有记忆。持有期间只展示实体牌，
  // 避免同一卡面在扇区重叠并拦截点击；牌离手后再显示对应记录。
  const heldCounts = new Map<string, number>();
  for (const card of handCards) heldCounts.set(card.id, (heldCounts.get(card.id) ?? 0) + 1);
  const hiddenMemory = new Set<number>();
  const hideHeldRecord = (entry: KleinMemoryEntry, index: number) => {
    const held = heldCounts.get(entry.card_id) ?? 0;
    if (held <= 0) return;
    heldCounts.set(entry.card_id, held - 1);
    hiddenMemory.add(index);
  };
  // Held records follow hand order. During draw-display the newest physical card
  // is still absent, so only consume records represented by the visible hand.
  memory.forEach((entry, index) => {
    if (entry.direction === "drawn" && entry.held === true) hideHeldRecord(entry, index);
  });
  // Older servers lack the occurrence marker: retain received/resolved history,
  // and match the most recent unresolved draws instead of the oldest same ID.
  for (let index = memory.length - 1; index >= 0; index--) {
    const entry = memory[index]!;
    if (entry.direction === "drawn" && entry.held === undefined && !entry.judgment) hideHeldRecord(entry, index);
  }
  const visibleMemory = memory.filter((_, index) => !hiddenMemory.has(index));
  const recordCount = visibleMemory.length + (activeProtection ? 1 : 0);
  const itemCount = visibleHand.length + equipmentCards.length + recordCount;
  if (itemCount === 0) return null;
  const pendingIndex = transient ? handCards.length : pendingCard
    ? handCards.findIndex((card) => card.id === pendingCard.id)
    : -1;
  const fanGaps = Math.max(1, itemCount - 1);
  return (
    <div
      className={`player-hand-fan hand-arc${itemCount > 1 ? " has-multiple" : ""}`}
      data-hand-zone={me}
      data-equipment-zone={me}
      tabIndex={0}
      aria-label="自己的手牌、装备与状态牌区"
      style={{ "--fan-gaps": fanGaps } as CSSProperties}
    >
      <button type="button" className="hand-zone-handle" aria-label="展开自己的手牌">
        <span>牌区</span><b>{itemCount}</b>
        <small>手 {visibleHand.length} · 装 {equipmentCards.length} · 状 {recordCount}</small>
      </button>
      {detailCard && <div className="hand-tools">
        {visibleHand.length > 1 && (
          <select aria-label="选择手牌" value={activeIndex} onChange={(event) => selectCard(Number(event.currentTarget.value))}>
            {visibleHand.map((card, index) => (
              <option key={`${card.id}-${index}`} value={index}>{index + 1} · {labelOf(card.id)}</option>
            ))}
          </select>
        )}
        <button
          type="button"
          className="hand-details"
          aria-haspopup="dialog"
          onClick={() => detailDialog.current?.showModal()}
        >手牌详情</button>
      </div>}
      {visibleHand.map((card, index) => {
        const isPendingCard = index === pendingIndex;
        const payload = isPendingCard ? handPayload : null;
        const canConfirm = Boolean(isPendingCard && showCardUse);
        const playAction = transient && isPendingCard ? null : playActions.get(card.id) ?? null;
        const cardReviewed = cardCopy(card.id);
        const activate = canConfirm
          ? () => onRespond(true)
          : playAction
            ? () => onAction(playAction)
            : undefined;
        return (
          <figure
            className={`fan-card hand-card${payload || activate ? " is-playable" : ""}`}
            data-hand-card={card.id}
            data-transient-card={transient && isPendingCard ? card.id : undefined}
            data-hand-index={index}
            data-selected={selection && activeIndex === index ? true : undefined}
            data-card-owner={me}
            key={transient && isPendingCard ? `pending-${card.id}` : `${card.id}-${index}`}
            style={fanStyle(index, itemCount)}
            onFocus={() => selectCard(index)}
            onPointerDown={payload ? (event) => onDragStart(event, payload) : undefined}
            onClick={activate}
            role={activate ? "button" : undefined}
            tabIndex={0}
            onKeyDown={activate ? (event) => {
              if (event.key === "Enter" || event.key === " ") { event.preventDefault(); activate(); }
            } : undefined}
            {...tip({
              title: labelOf(card.id),
              kicker: "手牌",
              summary: cardReviewed ? undefined : cardEffect(card.id, card.text),
              detail: payload?.label ?? (canConfirm ? "点击使用这张卡。" : playAction?.label ?? "这张牌可以保留，等轮到自己时再打出。"),
              titleRuns: cardReviewed?.nameRuns,
              reviewLines: cardReviewed?.lines,
              image: cardImage(card.id) ?? undefined,
              color: cardAccent(card.id),
              layout: "card",
            })}
          >
            <img src={cardImage(card.id) ?? ""} alt={`${labelOf(card.id)}卡面`} onError={cardFallback} draggable={false} />
            <figcaption>{labelOf(card.id)}</figcaption>
          </figure>
        );
      })}
      {equipmentCards.map((id, equipmentIndex) => {
        const index = visibleHand.length + equipmentIndex;
        const payload = equipmentPayloads.get(id);
        return (
          <div
            className={`fan-card hand-equipment-card${payload ? " is-playable" : ""}`}
            data-hand-equipment={id}
            key={`equipment-${id}-${equipmentIndex}`}
            style={fanStyle(index, itemCount)}
          >
            <span className="fan-card-kind">装备</span>
            <EquipmentCard
              id={id}
              label={labelOf(id)}
              owner={me}
              onDragStart={payload ? (event) => onDragStart(event, payload) : undefined}
            />
          </div>
        );
      })}
      {activeProtection && (
        <figure
          className="fan-card hand-status-card"
          data-hand-status="hakurei_sangetsu_hideout"
          style={fanStyle(visibleHand.length + equipmentCards.length, itemCount)}
          tabIndex={0}
          {...tip({ title: labelOf("hakurei_sangetsu_hideout"), kicker: "持续生效中", summary: "不受攻击伤害，直到本人下次开始移动。", image: cardImage("hakurei_sangetsu_hideout") ?? undefined, color: cardAccent("hakurei_sangetsu_hideout"), layout: "card" })}
        >
          <span className="fan-card-kind">状态</span>
          <CardFace id="hakurei_sangetsu_hideout" alt={labelOf("hakurei_sangetsu_hideout")} />
          <figcaption>攻击免疫</figcaption>
        </figure>
      )}
      {visibleMemory.map((entry, memoryIndex) => {
        const index = visibleHand.length + equipmentCards.length + (activeProtection ? 1 : 0) + memoryIndex;
        return (
          <KleinMemoryCard
            className="fan-card hand-memory-card"
            style={fanStyle(index, itemCount)}
            key={`${entry.seq}-${memoryIndex}`}
            entry={entry}
            players={players}
            labelOf={labelOf}
          />
        );
      })}
      {detailCard && <>
        <button
          type="button"
          className="hand-details portrait-detail-trigger"
          aria-haspopup="dialog"
          onClick={() => detailDialog.current?.showModal()}
        >手牌详情</button>
        <dialog
          ref={detailDialog}
          className="hand-detail-dialog"
          aria-labelledby={detailTitle}
          onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
        >
          <header>
            <h2 id={detailTitle}>{reviewed ? <ReviewedText lines={[reviewed.nameRuns]} /> : labelOf(detailCard!.id)}</h2>
            <button type="button" autoFocus onClick={() => detailDialog.current?.close()}>关闭</button>
          </header>
          <CardFace id={detailCard!.id} alt={labelOf(detailCard!.id)} />
          {reviewed ? <ReviewedText lines={reviewed.lines} className="hand-detail-copy" /> : <p>{cardEffect(detailCard!.id, detailCard!.text)}</p>}
        </dialog>
      </>}
    </div>
  );
}
