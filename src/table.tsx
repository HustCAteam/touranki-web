import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import { DieShape, equipmentKey } from "./actions.tsx";
import type { ObjectAction } from "./actions.tsx";
import { AnimatedNumber } from "./animated-number.tsx";
import { CardBack, tip } from "./assets.tsx";
import { ActionMark, Choice, EquipmentCard, PlaceSpot, PlayerSeal, Portrait, playerMark } from "./cards.tsx";
import { PLACE_EFFECT, abilityName, cardName, roleCopy } from "./glossary.ts";
import { eventText } from "./format.ts";
import { playerDropId, useDrag } from "./drag.tsx";
import type { DropPayload } from "./drag.tsx";
import type { LogEntry } from "./store.ts";
import type { DeckState, GameEvent, PlaceState, PlayerState, RoleCard, Room, State } from "./types.ts";
import "./table-layout.css";
import "./dice.css";

type DragStart = (event: React.PointerEvent, payload: DropPayload) => void;
type Arm = (payload: DropPayload) => void;

export function Board({ state, me, lastEvent, finished, placeActions, playerActions, onObjectAction, onDropTap, onPlayerPick }: {
  state: State; me: string; lastEvent: GameEvent | null; finished: boolean;
  placeActions: ReadonlyMap<number, ObjectAction[]>; playerActions: ReadonlyMap<string, ObjectAction[]>;
  onObjectAction: (action: ObjectAction) => void; onDropTap: (id: string) => void; onPlayerPick: (playerId: string) => void;
}) {
  const bySlot = new Map(state.board.places.map(p => [p.slot, p]));
  const byId = new Map(state.players.map(p => [p.id, p]));
  const turn = finished ? "" : state.turn.player;
  const moving = lastEvent?.type === "move" ? String(lastEvent.data?.player ?? "") : "";
  return <div className="board" aria-label="场域">
    {state.board.ranges.map((pair, i) => <section className={`area area-${i}`} key={pair.join(":")}>
      {pair.every(slot => bySlot.has(slot)) && <span className="range-link" aria-hidden="true"><i /></span>}
      {pair.map(slot => {
        const place = bySlot.get(slot);
        if (!place) return null;
        const occupants = place.players.map(id => byId.get(id)).filter((p): p is PlayerState => !!p);
        return <PlaceSpot key={slot} place={place} occupants={occupants} current={byId.get(turn)?.slot === slot}
          me={me} turn={turn} moving={moving} actions={placeActions.get(slot) ?? []} playerActions={playerActions}
          onAction={onObjectAction} onDrop={onDropTap} onInspect={onPlayerPick} />;
      })}
    </section>)}
  </div>;
}

type PhaseNoticeAction = { label: string; onActivate: () => void };
function PhaseNoticeButton({ action }: { action: PhaseNoticeAction }) {
  return <button className="place-arrival-skip" data-phase-control onClick={action.onActivate}>{action.label}
    <svg viewBox="0 0 20 18" stroke="currentColor" strokeWidth="1.8" fill="none" aria-hidden="true"><path d="m2 3 6 6-6 6m7-12 6 6-6 6"/></svg>
  </button>;
}

export function PhasePassControl({ action }: { action: PhaseNoticeAction }) {
  return <section className="phase-pass-control" aria-label="阶段操作"><PhaseNoticeButton action={action} /></section>;
}

export function PlaceArrivalNotice({ place, requiresAction, onDismiss, phaseAction, hasEquipment }: {
  place: PlaceState; requiresAction: boolean; onDismiss: () => void; phaseAction?: PhaseNoticeAction | undefined;
  hasEquipment: boolean;
}) {
  const effect = place.place === "magic_forest"
    ? hasEquipment ? "选择一件装备夺取" : "没有可夺取的装备"
    : PLACE_EFFECT[place.place];
  useEffect(() => {
    if (requiresAction) return;
    const timer = window.setTimeout(onDismiss, 4200);
    return () => window.clearTimeout(timer);
  }, [requiresAction, onDismiss, place.slot]);
  return <section className={`place-arrival${requiresAction ? " is-action-required" : " is-passive"}`}
    data-place={place.place} data-requires-action={requiresAction} aria-live="polite">
    <div className="place-arrival-effect">
      <div className="place-arrival-effect-panel" role={requiresAction ? "status" : "button"} tabIndex={requiresAction ? undefined : 0}
        onClick={requiresAction ? undefined : onDismiss} onKeyDown={e => {
          if (!requiresAction && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onDismiss(); }
        }}>
        <h2>{place.name}</h2><p className="place-arrival-effect-copy">{effect}</p>
      </div>
      {phaseAction && <PhaseNoticeButton action={phaseAction} />}
    </div>
  </section>;
}

const deckNames: Record<string, string> = { hakurei: "博丽", moriya: "守矢", kleinji: "命莲寺" };
export function AttackPhaseNotice({ onDismiss, phaseAction, players, actions, group, onAction }: {
  onDismiss: () => void; phaseAction?: PhaseNoticeAction | undefined;
  players: PlayerState[]; actions: ReadonlyMap<string, ObjectAction[]>; group: boolean;
  onAction: (action: ObjectAction) => void;
}) {
  // Only actual single-target attacks belong here. Other skills and group
  // attacks retain their own controls, even when they share a legal target.
  const targets = players.flatMap(player => {
    const attacks = actions.get(player.id)?.filter(item => item.action.type === "attack");
    return attacks?.length ? [{player, attacks}] : [];
  });
  return <section className="attack-phase-notice" data-phase-notice="attack">
    <button className="place-arrival-effect-panel" onClick={onDismiss}>
      <strong>{targets.length ? "选择攻击目标" : group ? "选择攻击方式" : "没有可攻击的目标"}</strong>
    </button>
    {targets.length > 0 && <div className="strike-targets" role="group" aria-label="攻击目标">
      {targets.map(({ player, attacks }) => <Choice key={player.id} actions={attacks} name={player.name} onAction={onAction}>{activate =>
        <button className="strike-target" aria-label={`攻击 ${player.seat + 1} 号 ${player.name}`} onClick={activate}>
          <ActionMark label="攻击" />
          <i className="seat-badge" data-seat={player.seat}>{player.seat + 1}</i>
          <strong translate="no">{player.name}</strong>
        </button>}
      </Choice>)}
    </div>}
    {phaseAction && <PhaseNoticeButton action={phaseAction} />}
  </section>;
}

const phases: Record<string,string> = { move: "移动", area: "场所", attack: "攻击", setup: "落位", respond: "回应", turn_start: "回合开始", turn_end: "回合结束" };
export function TableStatus({ state, room, notice }: { state: State; room: Room | null; notice: string | null }) {
  const turn = state.turn;
  const name = (id: string) => state.players.find(p => p.id === id)?.name ?? "";
  const extra = [turn.extra_turns > 0 && `额外回合 ${turn.extra_turns}`,
    turn.extra_turn_queue?.length ? turn.extra_turn_queue.map(name).join(" → ") : "",
    turn.extra_turn_resume && `随后 ${name(turn.extra_turn_resume)}`].filter(Boolean).join(" · ");
  return <button className="table-status" data-tip-open {...tip({ title: room?.name ?? "对局", summary: room?.room_id, detail: extra })}>
    <span className="status-round">第 <AnimatedNumber value={state.round} /> 回合</span>
    <span className="status-phase">{room?.phase === "finished" || state.phase === "finished" ? "终局" : phases[turn.step] ?? "落位"}</span>
    {extra && <small>追加</small>}
    {notice && <span className="sr-only">{notice}</span>}
  </button>;
}

export function DeckRow({ decks, payloads, onDragStart, onArm, onDiscard }: {
  decks: Record<string, DeckState>; payloads: Map<string, DropPayload>; onDragStart: DragStart; onArm: Arm;
  onDiscard: (id: string, name: string) => void;
}) {
  return <div className="decks">
    {Object.entries(deckNames).map(([id,name]) => {
      const deck = decks[id];
      if (!deck) return null;
      const payload = payloads.get(id);
      const discarded = deck.discard_visible ? deck.discard : "？";
      const readable = deck.discard_visible && (deck.discard === 0 || deck.discard_cards?.length === deck.discard);
      return <div className="deck-slot" key={id}>
        <button className={`deck deck-${id}${payload ? " is-draggable is-targetable" : ""}`} data-deck={id}
          aria-label={payload?.label ?? `${name}牌堆，剩余 ${deck.remaining}`} data-tip-open={!payload ? "" : undefined}
          onPointerDown={payload ? e => onDragStart(e,payload) : undefined}
          onClick={e => { if (!e.detail && payload) onArm(payload); }}
          {...tip({ title: `${name}牌堆`, summary: `剩余 ${deck.remaining} 张 · 弃牌 ${discarded}`, detail: payload?.label })}>
          <CardBack deck={id} className="deck-material" />
          {payload && <ActionMark label="抽牌" />}
          <span className="deck-name">{name} <b className="deck-count"><AnimatedNumber value={deck.remaining} /></b></span>
        </button>
        <button className="discard-pile" data-discard-deck={id} data-tip-open={readable ? undefined : ""}
          aria-label={`${name}弃牌 ${discarded}`} aria-haspopup="dialog"
          onClick={readable ? () => onDiscard(id, name) : undefined}
          {...tip({ title: `${name}弃牌堆`, summary: deck.discard_visible ? `${deck.discard} 张` : "命莲寺弃牌不公开",
            detail: readable ? "点按查看弃牌明细" : undefined })}>
          {deck.discard_visible && deck.discard > 0 && <CardBack deck={id} />}弃 <b>{discarded}</b>
        </button>
      </div>;
    })}
  </div>;
}

export function PlayerPanel({ player, isTurn, privateRole, isMe, onDropTap, sealPayload, actions, onAction, onDragStart,
  onArm, onPick, revealAction, equipment }: {
  player: PlayerState; isTurn: boolean; privateRole: RoleCard | null; isMe: boolean;
  onDropTap: (id: string) => void; sealPayload: DropPayload | null; actions: ObjectAction[];
  onAction: (action: ObjectAction) => void; onDragStart: DragStart; onArm: Arm;
  onPick: () => void; revealAction: ObjectAction | null; equipment: Map<string,DropPayload>;
}) {
  const drag = useDrag();
  const id = playerDropId(player.id);
  const target = drag?.payload.actions.has(id);
  const active = target || (!drag && actions.length > 0);
  const adjacent = isMe && !active && drag?.payload.visual !== "spell" && sealPayload;
  const reveal = !drag && isMe && !player.revealed && revealAction ? () => onAction(revealAction) : undefined;
  const mark = playerMark(active, !!target, isMe, actions, drag?.payload.visual === "spell");
  return <article style={{ "--seat": player.seat } as CSSProperties} data-player-id={player.id}
    className={`player-panel${isTurn ? " is-turn" : ""}${isMe ? " is-me" : ""}${!player.alive ? " is-fallen" : ""}${active ? " is-targetable" : ""}`}>
    <Choice actions={actions} name={player.name} onAction={onAction}>{activate =>
      <PlayerSeal player={player} privateRole={privateRole} isMe={isMe} isTurn={isTurn}
        mark={mark} label={mark ? target || actions.length > 1 ? mark : actions[0]!.label : "查看角色"}
        onDragStart={adjacent ? e => onDragStart(e,adjacent) : undefined} onReveal={active ? undefined : reveal}
        onActivate={e => {
          if (target) onDropTap(id);
          else if (active) activate();
          else if (adjacent) { if (!e.detail) onArm(adjacent); }
          else if (!reveal) onPick();
        }} />}
    </Choice>
    {reveal && <button type="button" className="hud-reveal" onClick={reveal}>公开身份</button>}
    {!isMe && active && <button className="seat-inspect" aria-label={`查看${player.name}`} onClick={onPick}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 7 7M6 10h8m-4-4v8"/></svg>
    </button>}
    {!isMe && player.equipment.length > 0 && <div className="seat-equipment">
      {player.equipment.map((card, index) => {
        const payload = equipment.get(equipmentKey(player.id,card));
        return <EquipmentCard key={`${card}:${index}`} id={card} owner={player.id} label={cardName(card)}
          onDragStart={payload ? e => onDragStart(e,payload) : undefined} onActivate={payload ? () => onArm(payload) : undefined} />;
      })}
    </div>}
  </article>;
}

export function LogPanel({ log, mine, setMine }: { log: LogEntry[]; mine: boolean; setMine: (mine: boolean) => void }) {
  const entries = mine ? log.filter(entry => entry.related) : log;
  const list = useRef<HTMLOListElement>(null);
  function filter(next: boolean) {
    if (mine === next) return;
    list.current!.scrollTop = 0;
    setMine(next);
  }
  return <>
    <div className="log-filter" role="group" aria-label="筛选记录" data-mine={mine || undefined}>
      <button aria-pressed={!mine} onClick={() => filter(false)}>全部</button>
      <button aria-pressed={mine} onClick={() => filter(true)}>与我相关</button>
    </div>
    <ol className="log-list" ref={list} tabIndex={0}>{entries.toReversed().map(entry => <li key={entry.key}>
        <span>{entry.seq}</span>{entry.hidden && <b>私</b>}{entry.text}
      </li>)}{!entries.length && <li>{mine ? "还没有与你相关的记录" : "尚无记录"}</li>}</ol>
  </>;
}

function DiceWindow({ playerName, d4, d6, label, className = "", onRoll, rollLabel, phase = "result" }: {
  playerName: string; d4: number; d6: number; label: string; className?: string; onRoll?: () => void; rollLabel?: string;
  phase?: "ready" | "rolling" | "result";
}) {
  const waiting = phase !== "result";
  const faces = [d4 && `四面骰 ${d4}`, d6 && `六面骰 ${d6}`].filter(Boolean).join("，");
  return <section className={`sequence-layer sequence-dice ${className} is-${phase}`} aria-live="polite" aria-busy={phase === "rolling"}>
    <button className="dice-tray" disabled={phase !== "ready"} onClick={onRoll} aria-label={phase === "ready" ? rollLabel : undefined}>
      <span className="dice-pair" role="img" aria-label={waiting ? "等待掷骰结果" : faces}>
        {(waiting || d4 > 0) && <span className="effect-die die-d4"><DieShape kind="d4" value={waiting ? "" : d4} /></span>}
        {(waiting || d6 > 0) && <span className="effect-die die-d6"><DieShape kind="d6" value={waiting ? "" : d6} /></span>}
      </span>
      <strong data-beat-caption={!waiting || undefined}>{label}</strong>
      {phase === "ready" && rollLabel?.includes("移动") && <small>合计 <b>7</b> 可自选场所</small>}
      {phase === "result" && <span className="effect-player">{playerName}</span>}
    </button>
  </section>;
}

function valueLabel(event: GameEvent, state: State) {
  const target = state.players.find(p => p.id === event.data?.player)?.name;
  const amount = event.data?.amount;
  return `${target ?? "目标"} · ${event.type === "heal" ? "回复" : "伤害"}${amount === undefined ? "" : ` ${amount}`}`;
}

function Callout({event, state}: {event: GameEvent; state: State}) {
  const data = event.data ?? {};
  const player = state.players.find(p => p.id === data.player);
  const name = player?.name ?? "";
  if (event.type === "game_started") return <div className="sequence-layer sequence-opening" data-beat-caption role="status">開宴</div>;
  if (event.type === "turn_started") return <div className="sequence-layer sequence-turn" data-beat-caption role="status">第 {state.round} 回合 · {name}</div>;
  if (event.type === "move") return <div className="sequence-layer sequence-move" data-beat-caption role="status">{name} → {state.board.places.find(p => p.slot === data.to_slot)?.name}</div>;
  if ((event.type === "ability_used" || event.type === "ability") && typeof data.ability === "string") {
    return <div className="table-effect effect-skill" role="status" data-beat-caption>
      {player?.revealed && player.role && <Portrait role={player.role} />}{name} · {abilityName(data.ability)}
    </div>;
  }
  let text: string;
  if (event.type === "damage" || event.type === "heal") text = valueLabel(event,state);
  else if (event.type === "revealed") {
    const role = typeof data.role === "string" ? roleCopy(data.role)?.name : player?.role?.name;
    text = `${name} · ${role ?? "公开身份"}`;
  } else text = eventText(event,{state,room:null,cards:{}});
  return <div className={`table-effect effect-${event.type}`} data-beat-caption role="status">{text}</div>;
}

export function TableEffects({ event, state, diceOutcomes, roll, heldDice, heldRoll }: {
  event: GameEvent | null; state: State; diceOutcomes: GameEvent[]; heldDice: boolean; heldRoll: GameEvent | null;
  roll: { playerName: string; label: string; actionLabel: string; rolling: boolean; onRoll: () => void } | null;
}) {
  let tray = null;
  const direct = event && (event.type === "damage" || event.type === "heal") && (event.data?.d4 || event.data?.d6);
  const dice = event?.type === "dice_rolled" ? event : heldRoll ?? (direct ? event : null);
  if (roll) {
    tray = <DiceWindow playerName={roll.playerName} d4={0} d6={0}
      label={roll.rolling ? "投掷中…" : roll.label} phase={roll.rolling ? "rolling" : "ready"} onRoll={roll.onRoll}
      rollLabel={roll.actionLabel} />;
  } else if (dice) {
    const data = dice.data ?? {};
    const d4 = Number(data.d4 ?? 0);
    const d6 = Number(data.d6 ?? 0);
    const attack = data.cause === "attack";
    const actor = dice.type === "dice_rolled" ? data.player : data.by;
    const name = state.players.find(p => p.id === actor)?.name ?? "";
    const outcomes = diceOutcomes.length ? diceOutcomes : direct && event ? [event] : [];
    const label = outcomes.length ? outcomes.map(result => valueLabel(result,state)).join("\n") :
      attack ? "等待结算" : d4 && d6 ? `合计 ${data.sum ?? d4 + d6}` : `点数 ${d4 || d6}`;
    tray = <DiceWindow d4={d4} d6={d6} label={label}
      playerName={name + (data.card_id ? ` · ${cardName(String(data.card_id))}` : attack ? " · 攻击判定" : "")}
      className={`${attack ? "is-attack-roll" : data.cause === "setup" ? "is-setup" : ""}${heldDice || dice !== event ? " is-held" : ""}`} />;
  }
  return <>{tray}{event && event !== dice && !direct && <Callout event={event} state={state} />}</>;
}
