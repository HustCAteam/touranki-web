// 牌桌主体：实体场地、主题色棋子、完整卡面抽屉与事件驱动动画。
import { useEffect, useLayoutEffect, useState } from "react";
import type { CSSProperties } from "react";
import { DieShape } from "./actions.tsx";
import type { ObjectAction } from "./actions.tsx";
import { AnimatedNumber } from "./animated-number.tsx";
import "./dice.css";

import { CardBack, CardFace, tip } from "./assets.tsx";
import { PlaceCard, PlayerSeal, kanjiNumber } from "./cards.tsx";
import { PLACE_EFFECT, cardEffect, cardName } from "./glossary.ts";
import { placeDropId, playerDropId, useDrag } from "./drag.tsx";
import type { DropPayload } from "./drag.tsx";
import { cardAccent, placeAccent, playerTheme, playerThemeStyle } from "./themes.ts";
import type {
  DeckState,
  CardBrief,
  GameEvent,
  PlaceState,
  PlayerState,
  RoleCard,
  Room,
  State,
} from "./types.ts";

type DragStart = (event: React.PointerEvent, payload: DropPayload) => void;

function eventRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function eventText(data: Record<string, unknown>, key: string): string {
  return typeof data[key] === "string" ? data[key] : "";
}

function eventNumber(data: Record<string, unknown>, key: string): number {
  return typeof data[key] === "number" ? data[key] : 0;
}

export function Board({
  state,
  lastEvent,
  onPickSlot,
  pickSlots,
  placeActions,
  playerActions,
  onObjectAction,
  onDropTap,
  onPlayerPick,
}: {
  state: State;
  lastEvent: GameEvent | null;
  pickSlots?: number[] | undefined;
  placeActions: ReadonlyMap<number, ObjectAction[]>;
  playerActions: ReadonlyMap<string, ObjectAction[]>;
  onPickSlot?: ((slot: number) => void) | undefined;
  onObjectAction: (action: ObjectAction) => void;
  onDropTap: (id: string) => void;
  onPlayerPick: (playerId: string) => void;
}) {
  const drag = useDrag();
  const byId = new Map(state.players.map((player) => [player.id, player]));
  const playerIndex = new Map(state.players.map((player, index) => [player.id, index]));
  const turnSlot = byId.get(state.turn.player)?.slot ?? -1;
  const movingPlayer =
    lastEvent?.type === "move" ? eventText(eventRecord(lastEvent.data), "player") : "";

  return (
    <div className="board">
      {state.board.ranges.map((pair, index) => (
        <section className={`area area-${index}`} key={`${pair[0]}-${pair[1]}`}>
          {pair.map((slot) => {
            const place = state.board.places.find((entry) => entry.slot === slot);
            if (!place) return null;
            const occupants = place.players
              .map((id) => byId.get(id))
              .filter((player): player is PlayerState => player !== undefined);
            const dropId = placeDropId(slot);
            return (
              <div className="board-place" key={slot}>
                <PlaceCard
                  place={place}
                  occupants={occupants}
                  playerIndex={playerIndex}
                  current={turnSlot === slot}
                  droppable={drag?.payload.actions.has(dropId) ?? false}
                  onDropTap={() => onDropTap(dropId)}
                  pickable={pickSlots?.includes(slot) ?? false}
                  onPick={onPickSlot ? () => onPickSlot(slot) : undefined}
                  actions={placeActions.get(slot) ?? []}
                  onAction={onObjectAction}
                  playerActions={playerActions}
                  onPlayerAction={onObjectAction}
                  onPlayerPick={onPlayerPick}
                  movingPlayer={movingPlayer}
                />
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}

const EMPTY_PLAYER_INDEX = new Map<string, number>();
const EMPTY_PLAYER_ACTIONS = new Map<string, ObjectAction[]>();
const ignoreObjectAction = (): void => {};

type PhaseNoticeAction = {
  label: string;
  onActivate: () => void;
};

type TableNoticePosition = {
  boardBottom: number;
  boardCenter: number;
  cardCenter: number;
  roomBelow: number;
};

function useTableNoticePosition(identity: string): TableNoticePosition | null {
  const [position, setPosition] = useState<TableNoticePosition | null>(null);
  useLayoutEffect(() => {
    const board = document.querySelector<HTMLElement>(".table-arena > .board");
    const layout = document.querySelector<HTMLElement>(".table-layout");
    if (!board || !layout) return;
    let frame = 0;
    const measure = (): void => {
      const cards = [...board.querySelectorAll<HTMLElement>(".board-place > .place-card")]
        .map((card) => card.getBoundingClientRect())
        .filter((rect) => rect.width > 0 && rect.height > 0);
      if (!cards.length) return;
      const left = Math.min(...cards.map((rect) => rect.left));
      const right = Math.max(...cards.map((rect) => rect.right));
      const bottom = Math.max(...cards.map((rect) => rect.bottom));
      const areas = [...board.querySelectorAll<HTMLElement>(":scope > .area")]
        .map((area) => area.getBoundingClientRect());
      const lowerAreas = [areas[0], areas[2]].filter((rect): rect is DOMRect => Boolean(rect));
      const staggered = Boolean(areas[1] && lowerAreas.length === 2 &&
        lowerAreas.every((rect) => rect.top > areas[1]!.top + 20));
      const noticeTop = staggered
        ? Math.min(...lowerAreas.map((rect) => rect.top)) + 12
        : bottom + 12;
      const lowerLeft = areas[0];
      const layoutBox = layout.getBoundingClientRect();
      setPosition({
        boardBottom: noticeTop,
        boardCenter: staggered
          ? layoutBox.left + layoutBox.width / 2 + Math.min(72, layoutBox.width * 0.04)
          : (left + right) / 2,
        cardCenter: lowerLeft ? lowerLeft.left + lowerLeft.width / 2 : left + 110,
        roomBelow: Math.max(120, window.innerHeight - noticeTop - 24),
      });
    };
    const schedule = (): void => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(measure);
    };
    measure();
    const observer = new ResizeObserver(schedule);
    observer.observe(board);
    observer.observe(layout);
    window.addEventListener("resize", schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, [identity]);
  return position;
}

function tableNoticeStyle(accent: string, position: TableNoticePosition | null): CSSProperties {
  return {
    "--arrival-accent": accent,
    ...(position ? {
      "--arrival-main-bottom": `${position.boardBottom}px`,
      "--arrival-main-center": `${position.boardCenter}px`,
      "--arrival-card-center": `${position.cardCenter}px`,
      "--arrival-room-below": `${position.roomBelow}px`,
    } : {}),
  } as CSSProperties;
}

function PhaseNoticeButton({ action }: { action: PhaseNoticeAction }) {
  return (
    <button
      type="button"
      className="place-arrival-skip"
      data-phase-control
      onClick={action.onActivate}
    >
      {action.label}
    </button>
  );
}

export function PhasePassControl({ action }: { action: PhaseNoticeAction }) {
  const position = useTableNoticePosition(`phase-pass:${action.label}`);
  return (
    <section
      className="place-arrival phase-pass-control"
      style={tableNoticeStyle("#c8a75f", position)}
      aria-label="阶段操作"
    >
      <div className="place-arrival-effect">
        <PhaseNoticeButton action={action} />
      </div>
    </section>
  );
}

export function PlaceArrivalNotice({
  place,
  requiresAction,
  onDismiss,
  phaseAction,
}: {
  place: PlaceState;
  requiresAction: boolean;
  onDismiss: () => void;
  phaseAction?: PhaseNoticeAction | undefined;
}) {
  const dismissible = !requiresAction;
  const position = useTableNoticePosition(`${place.place}:${place.slot}`);

  useEffect(() => {
    if (!dismissible) return;
    const timer = window.setTimeout(onDismiss, 4200);
    return () => window.clearTimeout(timer);
  }, [dismissible, onDismiss]);
  const dismissOnKey = (event: React.KeyboardEvent): void => {
    if (!dismissible || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    onDismiss();
  };
  const effect = PLACE_EFFECT[place.place] ?? "当前场所没有额外效果";
  return (
    <section
      className={`place-arrival${requiresAction ? " is-action-required" : " is-passive"}`}
      data-place={place.place}
      data-requires-action={requiresAction}
      style={tableNoticeStyle(placeAccent(place.place), position)}
      aria-live="polite"
    >
      <div className="place-arrival-effect">
        <div
          className="place-arrival-effect-panel"
          role={dismissible ? "button" : "status"}
          tabIndex={dismissible ? 0 : undefined}
          onClick={dismissible ? onDismiss : undefined}
          onKeyDown={dismissOnKey}
        >
          <small>移动完成 · 第 {kanjiNumber(place.slot + 1)} 场</small>
          <h2>{place.name}</h2>
          <p className="place-arrival-effect-copy">
            <b>场所效果</b>
            <span>{effect}</span>
          </p>
          <strong className="place-arrival-guidance">
            {requiresAction ? "请按牌桌高亮选择目标、牌堆或行动" : "当前无需额外选择，可以继续场所阶段"}
          </strong>
          <small className="place-arrival-lifecycle">
            {requiresAction ? "完成本次场所操作后自动收起" : "单击卡牌或说明收起 · 约 4 秒后自动收起"}
          </small>
        </div>
        {phaseAction && <PhaseNoticeButton action={phaseAction} />}
      </div>

      <div
        className="place-arrival-card"
        role={dismissible ? "button" : undefined}
        tabIndex={dismissible ? 0 : undefined}
        aria-label={dismissible ? `收起${place.name}场所提示` : `${place.name}场所卡`}
        onClick={dismissible ? onDismiss : undefined}
        onKeyDown={dismissOnKey}
      >
        <PlaceCard
          place={place}
          occupants={[]}
          playerIndex={EMPTY_PLAYER_INDEX}
          current
          actions={[]}
          onAction={ignoreObjectAction}
          playerActions={EMPTY_PLAYER_ACTIONS}
          onPlayerAction={ignoreObjectAction}
        />
      </div>
    </section>
  );
}

const DECK_NOTICE_LABEL: Record<string, string> = {
  hakurei: "博丽神社卡",
  moriya: "守矢神社卡",
  kleinji: "命莲寺卡",
};

export function DrawnCardNotice({
  card,
  deck,
  owner,
  ready,
  onDismiss,
}: {
  card: CardBrief;
  deck: string;
  owner: string;
  ready: boolean;
  onDismiss: () => void;
}) {
  const position = useTableNoticePosition(`card:${card.id}`);
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(onDismiss, 4200);
    return () => window.clearTimeout(timer);
  }, [card.id, ready, onDismiss]);
  const dismissOnKey = (event: React.KeyboardEvent): void => {
    if (!ready) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onDismiss();
  };
  const name = cardName(card.id);
  return (
    <section
      className={`place-arrival drawn-card-notice is-passive${ready ? " is-ready" : " is-arriving"}`}
      data-card-notice={card.id}
      data-ready={ready}
      style={tableNoticeStyle(cardAccent(card.id), position)}
      aria-live="polite"
    >
      <div className="place-arrival-effect">
        <div
          className="place-arrival-effect-panel"
          role="button"
          tabIndex={ready ? 0 : -1}
          onClick={ready ? onDismiss : undefined}
          onKeyDown={dismissOnKey}
        >
          <small>抽牌完成 · {DECK_NOTICE_LABEL[deck] ?? "功能牌"}</small>
          <h2>{name}</h2>
          <p className="place-arrival-effect-copy">
            <b>卡牌效果</b>
            <span>{cardEffect(card.id, card.text)}</span>
          </p>
          <strong className="place-arrival-guidance">请确认本次抽牌结果与后续操作</strong>
          <small className="place-arrival-lifecycle">单击卡牌或说明收起 · 约 4 秒后自动收起</small>
        </div>
      </div>

      <div
        className="place-arrival-card drawn-card-preview"
        data-display-card={card.id}
        data-card-owner={owner}
        role="button"
        tabIndex={ready ? 0 : -1}
        aria-label={`收起${name}抽牌提示`}
        onClick={ready ? onDismiss : undefined}
        onKeyDown={dismissOnKey}
      >
        <CardFace id={card.id} alt={`${name}卡面`} />
      </div>
    </section>
  );
}

export function AttackPhaseNotice({
  onDismiss,
  phaseAction,
}: {
  onDismiss: () => void;
  phaseAction?: PhaseNoticeAction | undefined;
}) {
  const position = useTableNoticePosition("attack-phase");
  const dismissOnKey = (event: React.KeyboardEvent): void => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onDismiss();
  };
  return (
    <section
      className="place-arrival attack-phase-notice is-passive"
      data-phase-notice="attack"
      style={tableNoticeStyle("#c86b70", position)}
      aria-live="polite"
    >
      <div className="place-arrival-effect">
        <div
          className="place-arrival-effect-panel"
          role="button"
          tabIndex={0}
          onClick={onDismiss}
          onKeyDown={dismissOnKey}
        >
          <small>场所行动结束</small>
          <h2>攻击阶段</h2>
          <p className="place-arrival-effect-copy">
            <b>攻击方法</b>
            <span>点击同一区域内高亮的其他玩家发动攻击；通常伤害为两颗骰子点数之差的绝对值。</span>
          </p>
          <strong className="place-arrival-guidance">不攻击时，点击“不攻击 · 结束回合”</strong>
          <small className="place-arrival-lifecycle">单击此说明收起</small>
        </div>
        {phaseAction && <PhaseNoticeButton action={phaseAction} />}
      </div>
    </section>
  );
}

const TURN_PHASES: Record<string, string> = { move: "移动", area: "场所", attack: "攻击" };

function turnInstruction(state: State): string {
  if (state.turn.step === "move") {
    return "掷一颗 D4 与一颗 D6；点数合计决定目的地，合计 7 时可任选场所。";
  }
  if (state.turn.step === "area") {
    return "移动已完成。点击当前场地、牌堆或玩家执行场所行动；不使用则明确跳过。";
  }
  if (state.turn.step === "attack") {
    return "点击高亮玩家发动攻击；不攻击则结束回合。通常伤害取 |D6 − D4|。";
  }
  return "按桌面高亮对象继续当前结算。";
}


export function TableStatus({
  state,
  room,
  notice,
}: {
  state: State;
  room: Room | null;
  notice: string | null;
}) {
  const nameOf = (id: string): string =>
    room?.players.find((player) => player.player_id === id)?.name ??
    state.players.find((player) => player.id === id)?.name ??
    "未知玩家";
  const rawTurnIndex = state.players.findIndex((player) => player.id === state.turn.player);
  const finished = room?.phase === "finished" || state.phase === "finished";
  const extraTurnParts = [
    state.turn.extra_turns > 0 ? `剩余额外回合 ${state.turn.extra_turns}` : "",
    state.turn.extra_turn_queue?.length ? `队列 ${state.turn.extra_turn_queue.map(nameOf).join(" → ")}` : "",
    state.turn.extra_turn_resume ? `随后恢复 ${nameOf(state.turn.extra_turn_resume)}` : "",
  ].filter(Boolean);
  return (
    <p className="table-status" style={playerThemeStyle(Math.max(0, rawTurnIndex))}>
      <span className="status-round">第 <AnimatedNumber value={state.round} /> 回合</span>
      <span className="status-phase">{finished ? "终局" : `${TURN_PHASES[state.turn.step] ?? state.turn.step}阶段`}</span>
      {!finished && (
        <span className="status-turn">
          {rawTurnIndex >= 0 && <span className="status-piece" aria-hidden="true">{playerTheme(rawTurnIndex).piece}</span>}
          <strong>{rawTurnIndex >= 0 ? nameOf(state.turn.player) : "开局落位"}</strong> 执子
        </span>
      )}
      <span className="status-guidance">{finished ? "对局结束，全员身份已公开。" : notice ?? turnInstruction(state)}</span>
      {extraTurnParts.length > 0 && <small className="status-extra-turns">{extraTurnParts.join(" · ")}</small>}
    </p>
  );
}



export function DeckRow({
  decks,
  payloads,
  onDragStart,
}: {
  decks: Record<string, DeckState>;
  payloads: Map<string, DropPayload>;
  onDragStart: DragStart;
}) {
  const order = ["hakurei", "moriya", "kleinji"];
  const label: Record<string, string> = {
    hakurei: "博麗神社",
    moriya: "守矢神社",
    kleinji: "命蓮寺",
  };
  return (
    <div className="decks">
      {order.map((key) => {
        const deck = decks[key];
        if (!deck) return null;
        const payload = payloads.get(key);
        const accentSource = key === "hakurei" ? "hakurei_sake" : key === "moriya" ? "moriya_underground_rose" : "kleinji_namusam";
        return (
          <div className="deck-slot" key={key}>
            <div
              className={`deck deck-${key}${payload ? " is-draggable" : ""}`}
              data-deck={key}
              onPointerDown={payload ? (event) => onDragStart(event, payload) : undefined}
              {...tip({
                title: label[key] ?? "卡组",
                kicker: "山札",
                summary: `剩余 ${deck.remaining} 张`,
                detail: `弃牌 ${deck.discard_visible ? `${deck.discard} 张` : "背面不可见"}\n${
                  payload?.label ?? "当前阶段不能从这副牌堆抽牌"
                }`,
                color: cardAccent(accentSource),
              })}
            >
              <span className="deck-edge edge-one" aria-hidden="true" />
              <span className="deck-edge edge-two" aria-hidden="true" />
              <CardBack deck={key} className="deck-material" />
              <span className="deck-name">{label[key] ?? "卡組"}</span>
              <span className="deck-count"><AnimatedNumber value={deck.remaining} /></span>
            </div>
            <span
              className={`discard-pile${deck.discard > 0 ? " has-cards" : ""}`}
              data-discard-deck={key}
              {...tip({
                title: `${label[key] ?? "卡组"}弃牌堆`,
                summary: deck.discard_visible ? `${deck.discard} 张` : "背面不可见",
                color: cardAccent(accentSource),
              })}
            >
              {deck.discard > 0 && <CardBack deck={key} />}
              <i aria-hidden="true">棄</i>
              <b>{deck.discard_visible ? <AnimatedNumber value={deck.discard} /> : "?"}</b>
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function PlayerPanel({
  player,
  themeIndex,
  isTurn,
  privateRole,
  position,
  seatFraction = 0.5,
  isMe,
  onDropTap,
  sealPayload,
  actions,
  onAction,
  onDragStart,
  onPick,
  pinned,
  revealAction,
}: {
  player: PlayerState;
  themeIndex: number;
  isTurn: boolean;
  privateRole: RoleCard | null;
  position: string;
  seatFraction?: number;
  isMe: boolean;
  onDropTap: (id: string) => void;
  sealPayload: DropPayload | null;
  actions: ObjectAction[];
  onAction: (action: ObjectAction) => void;
  onDragStart: DragStart;
  onPick: () => void;
  pinned: boolean;
  revealAction: ObjectAction | null;
}) {
  const drag = useDrag();
  const dropId = playerDropId(player.id);
  return (
    <article
      style={{ ...playerThemeStyle(themeIndex), "--seat-fraction": seatFraction } as CSSProperties}
      data-seat-position={position}
      data-player-id={player.id}
      className={[
        "player-panel",
        isTurn ? "is-turn" : "",
        isMe ? "is-me" : "",
        pinned ? "is-pinned" : "",
        player.alive ? "" : "is-fallen",
        actions.length > 0 ? "is-targetable" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      onClick={() => {
        if (actions.length === 1) onAction(actions[0]!);
        else if (isMe && revealAction) return;
        else onPick();
      }}
    >
      <PlayerSeal
        player={player}
        themeIndex={themeIndex}
        isTurn={isTurn}
        isMe={isMe}
        privateRole={privateRole}
        droppable={drag?.payload.actions.has(dropId) ?? false}
        onDropTap={() => onDropTap(dropId)}
        onDragStart={isMe && sealPayload ? (event) => onDragStart(event, sealPayload) : undefined}
        onReveal={isMe && revealAction ? () => onAction(revealAction) : undefined}
      />
      {actions.length > 1 && (
        <div className="object-choices player-object-choices" aria-label={`${player.name}的可执行行动`}>
          {actions.map((action) => (
            <button
              type="button"
              key={`${action.label}-${JSON.stringify(action.action)}`}
              onClick={(event) => {
                event.stopPropagation();
                onAction(action);
              }}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
    </article>
  );
}

export function LogPanel({
  log,
}: {
  log: { key: string; seq: number; hidden: boolean; text: string }[];
}) {
  return (
    <section className="log-panel">
      <h2 className="section-title">巻物</h2>
      <ol className="log-list">
        {[...log].reverse().map((entry) => (
          <li className={entry.hidden ? "is-hidden" : ""} key={entry.key}>
            <span className="log-seq">{kanjiNumber(entry.seq % 13)}</span>
            {entry.hidden && <span className="log-seal">内</span>}
            {entry.text}
          </li>
        ))}
        {log.length === 0 && <li className="is-empty">尚无记载</li>}
      </ol>
    </section>
  );
}





function visualEventKey(event: GameEvent): string {
  return `${event.seq}|${event.type}|${JSON.stringify(event.data ?? {})}`;
}



function DicePair({ d4, d6, waiting = false }: { d4: number; d6: number; waiting?: boolean }) {
  const label = [
    d4 > 0 ? `四面骰 ${d4}` : "",
    d6 > 0 ? `六面骰 ${d6}` : "",
  ].filter(Boolean).join("，");
  return (
    <div className="dice-pair" aria-label={waiting ? "等待掷骰结果" : label}>
      {(waiting || d4 > 0) && (
        <span className="effect-die die-d4">
          <DieShape kind="d4" value={waiting ? "" : d4} showKind />
        </span>
      )}
      {(waiting || (d4 > 0 && d6 > 0)) && <span className="effect-plus">＋</span>}
      {(waiting || d6 > 0) && (
        <span className="effect-die die-d6">
          <DieShape kind="d6" value={waiting ? "" : d6} showKind />
        </span>
      )}
    </div>
  );
}

function DiceWindow({
  playerName, d4, d6, label, className = "", onRoll, rollLabel, phase = "result", diceKey,
}: {
  playerName: string; d4: number; d6: number; label: string;
  className?: string; onRoll?: () => void; rollLabel?: string;
  phase?: "ready" | "rolling" | "result"; diceKey?: string;
}) {
  const content = <>
    <span className="effect-player">{playerName}</span>
    <DicePair key={diceKey} d4={d4} d6={d6} waiting={phase !== "result"} />
    <strong>{label}</strong>
  </>;
  return (
    <section
      className={`sequence-layer sequence-dice continuous-dice ${className} is-${phase}`}
      aria-label={phase === "result" ? "投掷结果" : "掷骰区域"} aria-live="polite"
      aria-busy={phase === "rolling"}
    >
      <button
        type="button" className="dice-tray" onClick={phase === "ready" ? onRoll : undefined}
        disabled={phase !== "ready"} aria-label={phase === "ready" ? rollLabel ?? label : undefined}
      >{content}</button>
    </section>
  );
}

export function TableEffects({ event, state, diceOutcomes, roll }: {
  event: GameEvent | null;
  state: State;
  diceOutcomes: GameEvent[];
  roll?: { playerName: string; label: string; actionLabel: string; rolling: boolean; onRoll: () => void } | null;
}) {
  if (roll && (!event || !roll.rolling)) return (
    <DiceWindow
      playerName={roll.playerName} d4={0} d6={0}
      label={roll.rolling ? "投掷中…" : roll.label}
      phase={roll.rolling ? "rolling" : "ready"} onRoll={roll.onRoll}
      rollLabel={roll.actionLabel} diceKey="pending"
    />
  );
  if (!event) return null;
  const eventKey = visualEventKey(event);
  const data = eventRecord(event.data);
  const playerId = eventText(data, "player");
  const player = state.players.find((entry) => entry.id === playerId);
  const playerName = player?.name ?? "";

  if (event.type === "game_started") {
    const center = (state.players.length - 1) / 2;
    return (
      <div key={eventKey} className="sequence-layer sequence-opening" aria-live="polite">
        <div className="opening-panel is-left" />
        <div className="opening-panel is-right" />
        <div className="opening-title">
          <span>幻想郷闘乱記</span>
          <strong>開宴</strong>
        </div>
        <div className="opening-deal" aria-label="角色卡发放">
          {state.players.map((entry, index) => (
            <span
              className="opening-card"
              key={entry.id}
              style={
                {
                  "--deal-x": `${(index - center) * 82}px`,
                  "--deal-angle": `${(index - center) * 5}deg`,
                  "--deal-delay": `${260 + index * 105}ms`,
                } as CSSProperties
              }
            >
              <i aria-hidden="true">闘</i>
              <small>{entry.name}</small>
            </span>
          ))}
        </div>
      </div>
    );
  }

  if (event.type === "turn_started") {
    return (
      <div key={eventKey} className="sequence-layer sequence-turn" aria-live="polite">
        <div className="turn-ribbon">
          <span>第 {eventNumber(data, "round") || state.round} 回合</span>
          <strong>{playerName}</strong>
          <small>行动开始</small>
        </div>
      </div>
    );
  }

  if (event.type === "dice_rolled") {
    const d4 = eventNumber(data, "d4");
    const d6 = eventNumber(data, "d6");
    const sum = eventNumber(data, "sum") || d4 + d6;
    const cause = eventText(data, "cause");
    const card = eventText(data, "card_id");
    const outcomes = diceOutcomes.map((outcome) => {
      const result = eventRecord(outcome.data);
      const target = state.players.find((entry) => entry.id === eventText(result, "player"))?.name ?? eventText(result, "player");
      return `${target} · ${outcome.type === "heal" ? "回复" : "伤害"} ${eventNumber(result, "amount")}`;
    });
    return (
      <DiceWindow
        diceKey={eventKey} playerName={`${playerName}${card ? ` · ${cardName(card)}` : cause === "attack" ? " · 攻击判定" : ""}`} d4={d4} d6={d6}
        className={cause === "setup" ? "is-setup" : cause === "attack" ? "is-attack-roll" : ""}
        label={cause === "attack" ? outcomes.join("\n") || "等待反应与伤害结算" : `合计 ${sum}`}
      />
    );
  }

  if (event.type === "move") {
    return (
      <div key={eventKey} className="sequence-layer sequence-move" aria-live="polite">
        <div className="move-route">
          <span className="move-piece" aria-hidden="true">♟</span>
          <strong>{playerName}</strong>
          <small>{eventText(data, "cause") === "adjacent" ? "相邻移动" : "移动"}</small>
        </div>
      </div>
    );
  }

  if (event.type === "damage" || event.type === "heal") {
    const amount = eventNumber(data, "amount");
    const d4 = eventNumber(data, "d4");
    const d6 = eventNumber(data, "d6");
    if (event.type === "damage" && eventText(data, "cause") === "ability" && (d4 > 0 || d6 > 0)) {
      const cause = eventText(data, "cause");
      return (
        <DiceWindow
          diceKey={eventKey} d4={d4} d6={d6} className="is-attack-roll"
          playerName={`${cause === "attack" ? state.players.find((entry) => entry.id === state.turn.player)?.name ?? "" : playerName} · ${cause === "attack" ? "攻击判定" : "骰子判定"}`}
          label={`造成 ${amount} 点伤害`}
        />
      );
    }
    return (
      <div key={eventKey} className={`table-effect effect-${event.type}`} aria-live="polite">
        <span>{playerName}</span>
        <strong>{event.type === "damage" ? "−" : "＋"}{amount}</strong>
      </div>
    );
  }


  if (event.type === "revealed") {
    const id = eventText(data, "role") || player?.role?.id || "";
    return (
      <div key={eventKey} className="table-effect effect-reveal" aria-live="polite">
        {id && <CardFace id={id} alt="" />}
        <span>{playerName}</span>
        <strong>{player?.role?.name ?? "身份公开"}</strong>
      </div>
    );
  }

  return null;
}
