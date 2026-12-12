import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { areaLabel, buildDragSources, promptLegalAction, waitingText } from "./actions.tsx";
import type { DragSources, ObjectAction } from "./actions.tsx";
import type { DropPayload } from "./drag.tsx";
import { DragGhost, TableDrop, armDrag, cancelDrag, dropTap, startDrag } from "./drag.tsx";
import { Gate, Lobby, Title } from "./lobby.tsx";
import { enableAudio, play, stopSounds } from "./audio.ts";
import { cardName } from "./glossary.ts";
import { SpellAim, SpellQuestion, SpellSheet } from "./spellcasting.tsx";
import { TooltipLayer } from "./tooltip.tsx";
import { table } from "./store.ts";
import type * as AtlasModule from "./card-atlas.tsx";
import { CardMotionLayer } from "./card-motion.tsx";
import { BeatMotion } from "./beat-motion.tsx";
import { useTablePresentation } from "./presentation.ts";
import { HandFan, PlayerHUD } from "./player-hud.tsx";
import { PlayerInspector } from "./player-inspector.tsx";
import { GameDisplayControls } from "./game-display.tsx";
import { SettlementOverlay } from "./settlement.tsx";
import { AttackPhaseNotice, Board, DeckRow, LogPanel, PhasePassControl, PlaceArrivalNotice,
  TableEffects, PlayerPanel, TableStatus } from "./table.tsx";
import type { LegalAction, Pending, PlayerState } from "./types.ts";

type Book = "catalog" | { id: string; name: string };

function useModalDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return dialog;
}

function AtlasUnavailable({ onClose }: { onClose: () => void }) {
  const dialog = useModalDialog();
  return <dialog ref={dialog} aria-labelledby="atlas-error" onCancel={onClose}>
    <h2 id="atlas-error">卡牌载入失败</h2>
    <p>请稍后重新打开。</p>
    <button type="button" className="is-primary" onClick={onClose}>关闭</button>
  </dialog>;
}

let retryAtlas: URL | undefined;
let retryNumber = 0;

async function loadAtlas() {
  try {
    // Keep the optional atlas chunk off the table's startup path.
    const module: typeof AtlasModule = retryAtlas
      ? await import(/* @vite-ignore */ retryAtlas.href)
      : await import("./card-atlas.tsx");
    return { default: module.CardAtlas };
  } catch (error) {
    // Retry only this build's adjacent chunk on a new opening. A fragment alone
    // leaves the original failed module cached by the development loader.
    const url = error instanceof TypeError && error.message.split(" ").at(-1);
    const base = import.meta.url.slice(0, import.meta.url.lastIndexOf("/") + 1);
    if (url && url.startsWith(base) && /^card-atlas(?:\.tsx|-[\w-]+\.js)(?:[?#].*)?$/.test(url.slice(base.length))) {
      retryAtlas = new URL(url);
      retryAtlas.searchParams.set("retry", String(++retryNumber));
    }
    return { default: AtlasUnavailable };
  }
}

function CardAtlas(props: React.ComponentProps<typeof AtlasModule.CardAtlas>) {
  // Cache the lazy result for this opening, not for the lifetime of the table.
  const [View] = useState(() => lazy(loadAtlas));
  return <Suspense fallback={<div className="toast" role="status">载入卡牌…</div>}>
    <View {...props} />
  </Suspense>;
}

function ActionChoice({ choices, target, controls, onChoose, onCancel }: {
  choices: LegalAction[]; target: string; controls: ObjectAction[]; onChoose: (action: LegalAction) => void; onCancel: () => void;
}) {
  const dialog = useModalDialog();
  const eientei = choices[0]?.place === "eientei";
  return <dialog ref={dialog} className="eientei-choice" aria-labelledby="choice-title"
    onCancel={onCancel} onClick={e => { if (e.target === e.currentTarget) onCancel(); }}>
    <h2 id="choice-title">{eientei ? "永远亭" : "选择效果"}</h2>{target && <p translate="no">{target}</p>}
    <div className="eientei-modes">{choices.map((a,i) =>
      <button key={i} className={`is-${a.mode ?? a.type}`} onClick={() => onChoose(a)}>
        {controls.find(item => item.action === a)?.label ?? (a.card ? cardName(a.card) : areaLabel(a))}
      </button>)}</div>
    <button className="is-ghost" onClick={onCancel}>{target ? "返回选择玩家" : "取消"}</button>
  </dialog>;
}

/** Spatial responses already have a face on the table. Leave every other exact option confirmable. */
function remainingPrompt(pending: Pending | null, legal: LegalAction[], sources: DragSources | null) {
  if (!pending || !sources) return null;
  const mapped = new Set(sources.table.map(o => o.action));
  for (const collection of [sources.places, sources.players]) {
    for (const choices of collection.values()) for (const item of choices) mapped.add(item.action);
  }
  for (const payload of sources.decks.values()) for (const item of payload.actions.values()) mapped.add(item);
  const options = pending.options.filter(option => {
    const match = promptLegalAction(legal, pending, option.value);
    return match && !mapped.has(match);
  });
  const allow_pass = !options.some(o => o.value === false) && !!promptLegalAction(legal, pending, undefined);
  return { ...pending, options, allow_pass };
}

function useEnvironment() {
  useEffect(() => {
    if (table.getSnapshot().me && table.getSnapshot().status === "idle") table.connect();
    return enableAudio();
  }, []);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      const root = document.documentElement;
      if (viewport.scale === 1) root.style.setProperty("--available-height", `${viewport.height}px`);
      else root.style.removeProperty("--available-height");
    };
    update();
    viewport.addEventListener("resize", update);
    return () => viewport.removeEventListener("resize", update);
  }, []);
}

export function App() {
  useEnvironment();
  const live = useSyncExternalStore(table.subscribe, table.getSnapshot);
  const { snap, busy, event, diceOutcomes, cardEvents, motionState, handCards, handCard, pendingInHand,
    motionKey, finishCards, heldRoll, heldDice, beatKey, finishBeat, impacts, duration } = useTablePresentation(live);
  const { state, room, me } = snap;
  const playing = room?.phase === "running" || room?.phase === "finished";
  const game = room?.game_id ?? snap.roomId;
  const [pinned, setPinned] = useState<string | null>(null);
  const [book, setBook] = useState<Book | null>(null);
  const [personalLog, setPersonalLog] = useState(false);
  const pile = book && book !== "catalog" ? state?.decks[book.id] : null;
  const [leaving, setLeaving] = useState(false);
  const [choices, setChoices] = useState<LegalAction[] | null>(null);
  const [rollRequest, setRollRequest] = useState<string | null>(null);
  const [closedResult, setClosedResult] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState("");
  const disconnected = useRef(false);
  const result = !busy && Boolean(state?.result || room?.result);
  const synced = live.status === "online" && live.synced;
  const rolling = !!rollRequest && live.sending && !busy;
  const locked = busy || live.sending || !synced || result || leaving;
  const interactionLocked = locked || !!choices;
  const mine = useMemo(() => !locked && state && me ? buildDragSources(state,snap.legal,snap.pending,me.player_id) : null,
    [locked, state, me, snap.legal, snap.pending]);
  const pending = snap.pending && snap.pending.player === me?.player_id ? snap.pending : null;
  const residual = useMemo(() => remainingPrompt(pending,snap.legal,mine), [pending,snap.legal,mine]);
  const phaseKey = `${game}:${state?.round}:${state?.turn.player}:${state?.turn.step}:${snap.seq}`;
  const completed = useRef<string | null>(null);
  const current = state?.players.find(p => p.id === me?.player_id);
  const own = !!current && current.id === state?.turn.player;
  const dice = mine?.table.filter(a => a.visual === "dice") ?? [];
  const passes = mine?.table.filter(a => a.visual === "pass") ?? [];
  const hasEquipment = mine?.table.some(item => item.equipment) ?? false;
  const target = state?.players.find(p => p.id === choices?.[0]?.target)?.name ?? "";
  const spell = choices?.[0]?.type === "ability" ? choices[0].ability : undefined;
  const retarget = spell && mine?.abilityDrags.get(spell);
  const arrival = own && state?.turn.step === "area" && !snap.waitingFor && !pending && !locked && dismissed !== phaseKey
    ? state.board.places.find(p => p.slot === current?.slot) : null;
  const attack = own && state?.turn.step === "attack" && !snap.waitingFor && !pending && !locked && dismissed !== phaseKey;
  const promptText = pending && residual && (residual.allow_pass || pending.options.some(o => promptLegalAction(snap.legal,pending,o.value)))
    ? pending.text : null;
  const waiting = state && me && !busy && !result
    ? pending && !promptText ? "正在同步…" : waitingText(state,snap.legal,snap.waitingFor,me.player_id) : null;
  const candidates = promptText && pending?.context?.move_rolls?.flatMap(({slot,d4,d6}) => {
    const place = state?.board.places.find(p => p.slot === slot);
    return place && mine?.places.has(slot) ? [`${d4} + ${d6} → ${place.name}`] : [];
  });
  const dismissNotice = useCallback(() => setDismissed(phaseKey), [phaseKey]);

  useLayoutEffect(() => () => stopSounds(), [game]);
  useLayoutEffect(() => { if (result) setBook(null); }, [result]);
  useEffect(() => {
    if (result && game && completed.current !== game) {
      completed.current = game;
      play("end");
    }
  }, [game, result]);
  useEffect(() => {
    if (live.status === "offline") disconnected.current = true;
    if (synced && disconnected.current) { disconnected.current = false; play("reconnect"); }
  }, [live.status, synced]);
  useEffect(() => { if (live.error) play("error"); }, [live.error]);
  useLayoutEffect(() => {
    setPinned(null);
    setBook(null);
    setPersonalLog(false);
    setClosedResult(null);
    setDismissed("");
  }, [game]);
  useLayoutEffect(() => {
    if (!live.sending) setRollRequest(null);
    setChoices(null);
    cancelDrag();
    return cancelDrag;
  }, [live.authority, busy, live.sending]);
  useLayoutEffect(() => { if (pinned || choices || result || book) cancelDrag(); }, [pinned, choices, result, book]);
  useEffect(() => {
    function close(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open]")) return;
      cancelDrag();
    }
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);

  async function leave() {
    if (leaving) return;
    setLeaving(true);
    try { await table.leaveRoom(); } finally { setLeaving(false); }
  }
  function submit(action: LegalAction, recipient?: string) {
    if (locked || !table.send(action,live.authority,recipient)) return;
    setChoices(null);
    if (dice.some(o => o.action === action)) {
      setRollRequest(pending?.kind === "roll_dice" && handCard ? cardName(handCard.id) : "掷骰移动");
      play("grab"); play("shake",65);
    } else if (action.type !== "pass" || pending || state?.turn.step !== "attack") {
      play(action.value === false || action.type === "pass" ? "pass" : "confirm");
    }
  }
  function sendObject({ action }: ObjectAction) {
    if (interactionLocked) return;
    if (action.type === "area" && action.place === "eientei") {
      setChoices(snap.legal.filter(a => a.type === "area" && a.place === "eientei" && a.target === action.target));
    } else submit(action);
  }
  function respond(value: unknown) {
    if (!pending || interactionLocked) return;
    const action = promptLegalAction(snap.legal,pending,value);
    if (action) submit(action);
  }
  const onDragStart = (e: React.PointerEvent, payload: DropPayload) => {
    if (!interactionLocked) startDrag(e,payload,submit,setChoices);
  };
  const onArm = (payload: DropPayload) => { if (!interactionLocked) armDrag(payload,submit,setChoices); };
  const phaseAction = passes.length ? { label: passes[0]!.label, onActivate: () => {
    if (passes.length > 1) setChoices(passes.map(o => o.action)); else sendObject(passes[0]!);
  } } : undefined;
  const playerActions = useMemo(() => {
    const players = new Map<string, ObjectAction[]>();
    for (const [id,actions] of mine?.players ?? []) {
      // Damage and healing share a single target-selection step at Eientei.
      const first = actions.find(a => a.action.place === "eientei");
      players.set(id, first ? actions.filter(a => a.action.place !== "eientei" || a === first) : actions);
    }
    return players;
  }, [mine]);
  function seat(player: PlayerState) {
    const self = player === current;
    return <PlayerPanel key={player.id} player={player} isTurn={!result && state?.turn.player === player.id} isMe={self}
      privateRole={self ? snap.priv?.role_card ?? null : null} sealPayload={mine?.ownSeal ?? null}
      actions={playerActions.get(player.id) ?? []} onAction={sendObject} onDropTap={dropTap}
      onDragStart={onDragStart} onArm={onArm} onPick={() => setPinned(player.id)}
      equipment={mine?.equipment ?? EMPTY} revealAction={self ? mine?.role ?? null : null} />;
  }
  const roll = rolling || dice.length ? {
    playerName: me?.name ?? "", label: rollRequest ?? (pending?.kind === "roll_dice" ? "掷骰" : "掷骰移动"),
    actionLabel: dice[0]?.label ?? "投掷中", rolling,
    onRoll: () => { if (dice.length > 1) setChoices(dice.map(o => o.action)); else if (dice[0]) sendObject(dice[0]); },
  } : null;
  const ongoing = playing && state && me;
  return <div className={`app${playing ? " is-playing" : ""}`}
    onContextMenu={e => { if (!(e.target as Element).closest("input,textarea,select,[contenteditable]")) e.preventDefault(); }}
    onDragStart={e => { if ((e.target as Element).closest("img,svg")) e.preventDefault(); }}
    onKeyDownCapture={e => {
      if (e.repeat && (e.key === "Enter" || e.key === " ") && (e.target as Element).closest("button,[role=button]")) {
        e.preventDefault(); e.stopPropagation();
      }
    }}>
    <header className="masthead">
      {ongoing && state && me ? <>
        <div className="round"><img src="/materials/crest.webp" alt="" draggable={false} /><div><Title />
          <TableStatus room={room} state={state} notice={waiting ?? promptText} />
        </div></div>
        <nav className="player-dock" aria-label="玩家座席">
          {state.players.filter(p => p.id !== me.player_id).toSorted((a,b) => a.seat-b.seat).map(seat)}
        </nav>
      </> : me && <Title />}
      {me && !room && <span className="masthead-me" translate="no">{me.name}</span>}
      <GameDisplayControls playing={playing} onLeave={leave} leaving={leaving} onAtlas={() => setBook("catalog")}
        chat={room && me ? { roomId: room.room_id, me: me.player_id, messages: live.chat, online: live.status === "online" } : null}
        log={ongoing ? <LogPanel log={snap.log} mine={personalLog} setMine={setPersonalLog} /> : null} />
    </header>
    {me && (!playing ? live.status !== "online" : !synced) && <p role="status" className="connection-bar">
      {live.status === "offline" ? "连接中断，正在重连…" : "正在同步…"}</p>}
    {live.error && <div className="toast" role="alert" onClick={() => table.clearError()}>{live.error}</div>}
    {!me && <Gate />}
    {me && snap.roomId && (!room || (playing && !state && !room.result)) && <main className="gate" role="status">正在恢复对局…</main>}
    {me && !playing && (!snap.roomId || room) && <Lobby me={me} room={room} online={live.status === "online"} />}
    {ongoing && state && me && <main className="table-layout" aria-busy={busy || live.sending || !synced} data-turn-player={state.turn.player}>
      <section className="table-stage">
        <section className="table-arena" data-interaction-locked={interactionLocked || undefined}>
          <Board state={state} me={me.player_id} lastEvent={event} finished={result} placeActions={mine?.places ?? EMPTY}
            playerActions={playerActions} onObjectAction={sendObject} onDropTap={dropTap} onPlayerPick={setPinned} />
          <TableDrop />
          <div className="table-focus">
            <SpellAim players={state.players} />
            {!locked && promptText && !roll && <p className="status-guidance" role="status">
              {pending?.kind === "discard_card" && handCard && <strong className="discard-title">{cardName(handCard.id)} · 未生效</strong>}
              {pending?.context?.ability ? <SpellQuestion pending={pending} state={state} ability={pending.context.ability} /> : promptText}
              {candidates && candidates.length > 0 && <small className="move-candidates">{candidates.join("　")}</small>}
            </p>}
            {waiting && !locked && !promptText && <span className="waiting-text">{waiting}</span>}
            {arrival && <PlaceArrivalNotice place={arrival} requiresAction={!!mine?.players.size || !!mine?.decks.size || !!mine?.places.size || hasEquipment}
              hasEquipment={hasEquipment} phaseAction={phaseAction} onDismiss={dismissNotice} />}
            {attack && <AttackPhaseNotice phaseAction={phaseAction} onDismiss={dismissNotice}
              players={state.players} actions={playerActions} onAction={sendObject}
              group={!!mine?.table.some(o => o.visual === "attack")} />}
            {!arrival && !attack && phaseAction && <PhasePassControl action={phaseAction} />}
            <TableEffects event={rolling ? null : event} state={state} diceOutcomes={diceOutcomes} roll={roll} heldDice={heldDice} heldRoll={heldRoll} />
            <div id="turn-options" />
          </div>
        </section>
        <section className="table-console" data-interaction-locked={interactionLocked || undefined}>
          <PlayerHUD state={state} priv={snap.priv} me={me.player_id} abilityActions={mine?.abilities ?? EMPTY} abilityPayloads={mine?.abilityDrags ?? EMPTY}
            tableActions={mine?.table.filter(a => a.visual !== "dice" && a.visual !== "pass") ?? []}
            pending={residual} onRespond={respond} onAction={sendObject} onCast={setChoices} onInspect={() => setPinned(me.player_id)}
            onDragStart={onDragStart} onArm={onArm} labelOf={cardName}>
            {current && seat(current)}
          </PlayerHUD>
        </section>
        <HandFan me={me.player_id} handCards={handCards} equipmentCards={current?.equipment ?? []} equipmentPayloads={mine?.equipment ?? EMPTY}
          activeProtection={Boolean(current?.attack_immune_until_move)} handDrags={mine?.handDrags ?? EMPTY}
          pendingCard={handCard} pendingInHand={pendingInHand} handPayload={mine?.prompt ?? null} playActions={mine?.hand ?? EMPTY}
          pending={residual} onRespond={respond} onAction={sendObject} onDragStart={onDragStart} onArm={onArm} labelOf={cardName} />
        <DeckRow decks={state.decks} payloads={mine?.decks ?? EMPTY} onDragStart={onDragStart} onArm={onArm}
          onDiscard={(id, name) => setBook({ id, name })} />
      </section>
      {pinned && <PlayerInspector state={state} priv={snap.priv} me={me.player_id} targetId={pinned} labelOf={cardName} onClose={() => setPinned(null)} />}
      <CardMotionLayer key={game} events={cardEvents} state={motionState ?? state} me={me.player_id} sceneKey={motionKey} onComplete={finishCards} />
      <BeatMotion beatKey={beatKey} event={motionKey ? null : event} heldDice={heldDice} impacts={impacts} duration={duration} onFinish={finishBeat} />
      {choices && mine && (spell
        ? <SpellSheet choices={choices} state={state} role={snap.priv?.role_card} onChoose={submit}
            onRetarget={retarget ? () => { setChoices(null); armDrag(retarget,submit,setChoices); } : undefined}
            onCancel={() => setChoices(null)} />
        : <ActionChoice target={target} choices={choices} controls={mine.table} onChoose={submit} onCancel={() => setChoices(null)} />)}
    </main>}
    {result && (closedResult === game ? <button autoFocus className="settlement-reopen is-primary" onClick={() => setClosedResult(null)}>查看结算</button> :
      <SettlementOverlay key={game} room={room} state={state} totals={snap.totals}
        onClose={() => setClosedResult(game)} onLeave={leave} leaving={leaving} />)}
    {book && (!result || closedResult === game) && (book === "catalog"
      ? <CardAtlas onClose={() => setBook(null)} />
      : pile?.discard_visible && <CardAtlas onClose={() => setBook(null)}
          discard={{ name: book.name, cards: pile.discard_cards ?? [] }} />)}
    <DragGhost /><TooltipLayer />
  </div>;
}

const EMPTY = new Map<never,never>();
