// 牌桌主体：实体场地、主题色棋子、完整卡面抽屉与事件驱动动画。
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { ActionGlyph, DieShape } from "./actions.tsx";
import type { ObjectAction } from "./actions.tsx";

import { CardFace, cardFallback, cardImage, roleImage, tip } from "./assets.tsx";
import { EquipmentCard, PlaceCard, PlayerSeal, RoleCardView, kanjiNumber } from "./cards.tsx";
import { GLOSSARY, abilityName, abilityTip, cardEffect, cardName, roleAbilityTip, roleCopy } from "./glossary.ts";
import { placeDropId, playerDropId, useDrag } from "./drag.tsx";
import type { DropPayload } from "./drag.tsx";
import { campAccent, cardAccent, playerTheme, playerThemeStyle } from "./themes.ts";
import { campLabel } from "./types.ts";
import type {
  AbilityState,
  CardBrief,
  DeckState,
  GameEvent,
  PlayerState,
  Private,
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
              <PlaceCard
                key={slot}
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
            );
          })}
        </section>
      ))}
    </div>
  );
}

const TURN_PHASES = [
  { key: "move", label: "移动", note: "必须" },
  { key: "area", label: "场所", note: "可选" },
  { key: "attack", label: "攻击", note: "可选" },
] as const;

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

function abilityStateText(ability: AbilityState): string {
  const details = [ability.usable ? "可用" : "待機"];
  if (ability.uses !== undefined) details.push(`已发动 ${ability.uses} 次`);
  else if (ability.used) details.push("曾发动");
  if (ability.progress !== undefined || ability.id === "marisa_master_spark") {
    details.push(`${ability.id === "marisa_master_spark" ? "累计伤害" : "累计值"} ${ability.progress ?? 0}`);
  }
  return details.join(" · ");
}

function abilityStateClass(ability: AbilityState): string {
  return ability.usable ? "is-usable" : ability.used ? "is-used" : "";
}

export function TableStatus({
  state,
  deadline,
  room,
  actions,
  notice,
  onAction,
}: {
  state: State;
  deadline: string | null | undefined;
  room: Room | null;
  actions: ObjectAction[];
  notice: string | null;
  onAction: (action: ObjectAction) => void;
}) {
  const nameOf = (id: string): string =>
    room?.players.find((player) => player.player_id === id)?.name ??
    state.players.find((player) => player.id === id)?.name ??
    "未知玩家";
  const rawTurnIndex = state.players.findIndex((player) => player.id === state.turn.player);
  const turnIndex = Math.max(0, rawTurnIndex);
  const activePhase = TURN_PHASES.findIndex((phase) => phase.key === state.turn.step);
  const extraTurnParts = [
    state.turn.extra_turns > 0 ? `当前剩余 ${state.turn.extra_turns}` : "",
    state.turn.extra_turn_queue?.length
      ? `队列 ${state.turn.extra_turn_queue.map(nameOf).join(" → ")}`
      : "",
    state.turn.extra_turn_resume ? `之后恢复 ${nameOf(state.turn.extra_turn_resume)}` : "",
  ].filter(Boolean);
  return (
    <div className="table-status" style={playerThemeStyle(turnIndex)}>
      <header className="status-owner">
        <span className="status-round">第 {state.round} 回合</span>
        <span className="status-turn">
          {rawTurnIndex >= 0 && (
            <span className="status-piece" aria-hidden="true">{playerTheme(turnIndex).piece}</span>
          )}
          <strong>{rawTurnIndex >= 0 ? nameOf(state.turn.player) : "开局落位"}</strong>
          {extraTurnParts.length > 0 && (
            <small className="status-extra-turns">{extraTurnParts.join(" · ")}</small>
          )}
        </span>
        <Clock deadline={deadline} />
      </header>
      <ol className="phase-track" aria-label="回合顺序">
        {TURN_PHASES.map((phase, index) => (
          <li
            key={phase.key}
            className={
              index === activePhase
                ? "is-active"
                : activePhase >= 0 && index < activePhase
                  ? "is-complete"
                  : "is-upcoming"
            }
            aria-current={index === activePhase ? "step" : undefined}
          >
            <span className="phase-marker">{index + 1}</span>
            <strong>{phase.label}</strong>
            <small>{phase.note}</small>
          </li>
        ))}
      </ol>
      <p className="status-guidance">{turnInstruction(state)}</p>
      {notice && <p className="status-notice">{notice}</p>}
      {actions.length > 0 && (
        <div className="turn-tools" aria-label="当前回合操作">
          {actions.map((action) => (
            <button
              type="button"
              key={`${action.label}-${JSON.stringify(action.action)}`}
              className={`turn-tool action-${action.visual}${action.kind === "normal" ? "" : ` is-${action.kind}`}`}
              onClick={() => onAction(action)}
            >
              <ActionGlyph visual={action.visual} />
              <span className="action-label">{action.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Clock({ deadline }: { deadline: string | null | undefined }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);
  if (!deadline) return <div className="clock is-idle">待機</div>;
  const remaining = Math.max(0, Math.round((Date.parse(deadline) - now) / 1000));
  return (
    <div className={`clock${remaining <= 15 ? " is-urgent" : ""}`}>
      <span className="clock-num">{remaining}</span>
      <span className="clock-unit">秒</span>
    </div>
  );
}

const DECK_FACE: Record<string, string> = {
  hakurei: "hakurei_sake",
  moriya: "moriya_underground_rose",
  kleinji: "kleinji_namusam",
};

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
        const face = roleImage(DECK_FACE[key]);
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
                image: face ?? undefined,
                color: cardAccent(DECK_FACE[key]),
              })}
            >
              <span className="deck-edge edge-one" aria-hidden="true" />
              <span className="deck-edge edge-two" aria-hidden="true" />
              {face && <img className="deck-material" src={face} alt="" aria-hidden="true" />}
              <span className="deck-name">{label[key] ?? "卡組"}</span>
              <span className="deck-count">{deck.remaining}</span>
            </div>
            <span
              className={`discard-pile${deck.discard > 0 ? " has-cards" : ""}`}
              {...tip({
                title: `${label[key] ?? "卡组"}弃牌堆`,
                summary: deck.discard_visible ? `${deck.discard} 张` : "背面不可见",
                color: cardAccent(DECK_FACE[key]),
              })}
            >
              <i aria-hidden="true">棄</i>
              <b>{deck.discard_visible ? deck.discard : "?"}</b>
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
  isMe,
  onDropTap,
  sealPayload,
  actions,
  onAction,
  onDragStart,
  onPick,
  pinned,
}: {
  player: PlayerState;
  themeIndex: number;
  isTurn: boolean;
  privateRole: RoleCard | null;
  position: string;
  isMe: boolean;
  onDropTap: (id: string) => void;
  sealPayload: DropPayload | null;
  actions: ObjectAction[];
  onAction: (action: ObjectAction) => void;
  onDragStart: DragStart;
  onPick: () => void;
  pinned: boolean;
}) {
  const drag = useDrag();
  const dropId = playerDropId(player.id);
  return (
    <article
      style={playerThemeStyle(themeIndex)}
      data-seat-position={position}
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

export function PlayerInspector({
  state,
  priv,
  me,
  targetId,
  labelOf,
  onClose,
}: {
  state: State;
  priv: Private | null;
  me: string;
  targetId: string;
  labelOf: (id: string) => string;
  onClose: () => void;
}) {
  const player = state.players.find((entry) => entry.id === targetId);
  if (!player) return null;
  const place = state.board.places.find((entry) => entry.slot === player.slot);
  const isMe = player.id === me;
  const revealed = player.revealed && player.role !== null;
  const themeIndex = Math.max(0, state.players.findIndex((entry) => entry.id === player.id));
  const reviewedRole = player.role ? roleCopy(player.role.id) : undefined;

  return (
    <section className="inspector" style={playerThemeStyle(themeIndex)}>
      <header className="inspector-head">
        <div>
          <span className="inspector-piece" aria-hidden="true">{playerTheme(themeIndex).piece}</span>
          <h2>{isMe ? "御身" : player.name}</h2>
          {player.is_judge && <span className="badge" {...tip(GLOSSARY.judge)}>審判</span>}
          {player.attack_immune_until_move && (
            <span className="badge is-immune" title="不受攻击伤害，直到本人下次开始移动">攻击免疫</span>
          )}
        </div>
        <button type="button" className="inspector-close" onClick={onClose} aria-label="关闭角色卡">×</button>
      </header>

      <div className="inspector-role">
        {isMe && priv?.role_card ? (
          <RoleCardView role={priv.role_card} hidden={false} owner="自分" />
        ) : revealed && player.role ? (
          <figure
            className={`role-card has-face camp-${player.role.camp}`}
            {...tip({
              title: reviewedRole?.name ?? player.role.name,
              kicker: `${campLabel(player.role.camp)}${reviewedRole ? ` · 体力 ${reviewedRole.hp}` : ""}`,
              summary: reviewedRole?.winCondition ?? GLOSSARY.reveal,
              detail: roleAbilityTip(player.role.id),
              image: `/cards/${player.role.id}.webp`,
              color: campAccent(player.role.camp),
            })}
          >
            <CardFace id={player.role.id} alt={`${reviewedRole?.name ?? player.role.name} 的完整角色卡`} />
            <figcaption>
              <span className="camp-tag">{campLabel(player.role.camp)}</span>
              <span className="role-name">{reviewedRole?.name ?? player.role.name}</span>
            </figcaption>
          </figure>
        ) : (
          <RoleCardView role={null} hidden owner={player.name} />
        )}
      </div>

      <dl className="inspector-facts">
        <div><dt>伤害</dt><dd>{player.damage}{player.hp === undefined ? "" : ` / ${player.hp}`}</dd></div>
        <div><dt>所在</dt><dd>{place?.name ?? "未落位"}</dd></div>
        <div><dt>主题</dt><dd>{playerTheme(themeIndex).name}</dd></div>
        {player.attack_immune_until_move && <div><dt>防护</dt><dd>攻击免疫至下次移动</dd></div>}
      </dl>

      {player.equipment.length > 0 && (
        <div className="inspector-equipment">
          <h3>装備</h3>
          <div className="inspector-card-row">
            {player.equipment.map((id, index) => (
              <EquipmentCard key={id} id={id} label={labelOf(id)} tilt={(index - 1) * 1.4} />
            ))}
          </div>
        </div>
      )}

      {isMe && priv?.abilities && priv.abilities.length > 0 && (
        <ul className="ability-list">
          {priv.abilities.map((ability) => {
            const stateText = abilityStateText(ability);
            return (
              <li
                className={abilityStateClass(ability)}
                key={ability.id}
                {...tip({
                  title: abilityName(ability.id),
                  kicker: stateText,
                  summary: abilityTip(ability.id),
                })}
              >
                <span>{abilityName(ability.id)}</span>
                <span className="ability-state">{stateText}</span>
              </li>
            );
          })}
        </ul>
      )}

      {isMe && priv?.klein_memory && priv.klein_memory.length > 0 && (
        <div className="klein-memory">
          <h3>命蓮寺記録</h3>
          <div className="inspector-card-row">
            {priv.klein_memory.map((entry) => (
              <figure
                className="klein-mini"
                key={`${entry.seq}-${entry.card_id}`}
                {...tip({
                  title: labelOf(entry.card_id),
                  kicker: entry.direction === "obey" ? "遵从" : "宣言",
                  summary: cardEffect(entry.card_id, entry.text),
                  image: roleImage(entry.card_id) ?? undefined,
                  color: cardAccent(entry.card_id),
                })}
              >
                <img src={cardImage(entry.card_id) ?? ""} alt={cardName(entry.card_id)} onError={cardFallback} />
              </figure>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export function PlayZone({
  state,
  priv,
  me,
  equipmentPayloads,
  abilityActions,
  roleAction,
  onAction,
  onDragStart,
  labelOf,
  handCard,
  handPayload,
}: {
  state: State;
  priv: Private | null;
  me: string;
  equipmentPayloads: Map<string, DropPayload>;
  abilityActions: ReadonlyMap<string, ObjectAction[]>;
  roleAction: ObjectAction | null;
  onAction: (action: ObjectAction) => void;
  onDragStart: DragStart;
  labelOf: (id: string) => string;
  handCard: CardBrief | null;
  handPayload: DropPayload | null;
}) {
  const mine = state.players.find((player) => player.id === me);
  if (!mine) return null;
  const memory = priv?.klein_memory ?? [];
  const role = priv?.role_card;
  const reviewedOwnRole = role ? roleCopy(role.id) : undefined;
  const handCards = handCard ? [handCard] : [];
  return (
    <section className="play-zone">
      <div className="zone zone-hand">
        <h3 className="section-sub">
          手牌
          <small>{handCards.length > 0 ? "向上拖出使用" : "抽到的待处理卡会进入这里"}</small>
        </h3>
        <div className="hand-arc" data-hand-zone>
          {handCards.length === 0 && <p className="hint">暂无手牌</p>}
          {handCards.map((card, index) => {
            const center = (handCards.length - 1) / 2;
            const distance = index - center;
            return (
              <figure
                className={`hand-card${handPayload ? " is-playable" : ""}`}
                data-hand-card={card.id}
                key={card.id}
                style={
                  {
                    "--fan-angle": `${distance * 8}deg`,
                    "--fan-offset": `${distance * 48}px`,
                    "--fan-depth": `${Math.abs(distance) * 5}px`,
                    "--fan-index": index,
                  } as CSSProperties
                }
                onPointerDown={
                  handPayload ? (event) => onDragStart(event, handPayload) : undefined
                }
                {...tip({
                  title: labelOf(card.id),
                  kicker: "手牌",
                  summary: cardEffect(card.id, card.text),
                  detail: handPayload?.label ?? "当前正在等待这张卡结算。",
                  image: cardImage(card.id) ?? undefined,
                  color: cardAccent(card.id),
                  layout: "card",
                })}
              >
                <img
                  src={cardImage(card.id) ?? ""}
                  alt={`${labelOf(card.id)}完整卡面`}
                  onError={cardFallback}
                  draggable={false}
                />
                <figcaption>{labelOf(card.id)}</figcaption>
              </figure>
            );
          })}
        </div>
      </div>

      <div className="zone zone-status">
        <h3 className="section-sub">状態</h3>
        <ul className="status-list">
          {role && (
            <li className="role-object-row">
              <button
                type="button"
                className={`role-object${roleAction ? " is-targetable" : ""}`}
                disabled={!roleAction}
                onClick={() => {
                  if (roleAction) onAction(roleAction);
                }}
                {...tip({
                  title: reviewedOwnRole?.name ?? role.name,
                  kicker: role.revealed ? "已公开" : `角色卡 · 体力 ${reviewedOwnRole?.hp ?? role.hp}`,
                  summary: roleAction
                    ? `点击角色卡公开身份\n${reviewedOwnRole?.winCondition ?? role.win_condition}`
                    : reviewedOwnRole?.winCondition ?? role.win_condition,
                  detail: roleAbilityTip(role.id),
                  image: `/cards/${role.id}.webp`,
                  color: campAccent(role.camp),
                })}
              >
                <CardFace id={role.id} alt="" />
                <span>{roleAction ? "公开身份" : reviewedOwnRole?.name ?? role.name}</span>
              </button>
            </li>
          )}
          <li className={mine.is_judge ? "is-on" : ""} {...tip({ title: "審判", summary: GLOSSARY.judge })}>
            審判 {mine.is_judge ? "有" : "无"}
          </li>
          {(priv?.abilities ?? []).map((ability) => {
            const actions = abilityActions.get(ability.id) ?? [];
            const stateText = abilityStateText(ability);
            return (
              <li
                className={`${ability.usable ? "is-on" : ""}${actions.length > 0 ? " is-targetable" : ""}`}
                key={ability.id}
                {...tip({
                  title: abilityName(ability.id),
                  kicker: stateText,
                  summary: abilityTip(ability.id),
                })}
              >
                {actions.length > 0 ? (
                  actions.map((action) => (
                    <button
                      type="button"
                      className="ability-object"
                      key={`${action.label}-${JSON.stringify(action.action)}`}
                      onClick={() => onAction(action)}
                    >
                      <span aria-hidden="true">符</span>
                      {action.label}
                    </button>
                  ))
                ) : (
                  <span>{abilityName(ability.id)}・{stateText}</span>
                )}
              </li>
            );
          })}
          {memory.length === 0 && <li className="is-on">未受命莲寺卡</li>}
        </ul>
      </div>

      <div className="zone zone-equipment">
        <h3 className="section-sub">装備</h3>
        {mine.equipment.length === 0 && <p className="hint">なし</p>}
        <div className="hand-fan equipment-fan">
          {mine.equipment.map((id, index) => {
            const payload = equipmentPayloads.get(id);
            return (
              <EquipmentCard
                key={id}
                id={id}
                label={labelOf(id)}
                tilt={((index % 5) - 2) * 1.6}
                onDragStart={payload ? (event) => onDragStart(event, payload) : undefined}
              />
            );
          })}
        </div>
      </div>
    </section>
  );
}

const VISUAL_EVENT_TYPES = new Set([
  "game_started",
  "turn_started",
  "move",
  "reroll",
  "card_drawn",
  "klein_drawn",
  "damage",
  "heal",
  "revealed",
]);

function visualEventKey(event: GameEvent): string {
  return `${event.seq}|${event.type}|${JSON.stringify(event.data ?? {})}`;
}

function visualEventDuration(event: GameEvent): number {
  if (event.type === "game_started") return 1900;
  if (event.type === "turn_started") return 1150;
  if (event.type === "move" || event.type === "reroll") {
    return eventText(eventRecord(event.data), "cause") === "setup" ? 1100 : 1650;
  }
  if (event.type === "card_drawn" || event.type === "klein_drawn") return 1750;
  if (event.type === "damage") {
    const data = eventRecord(event.data);
    if (eventNumber(data, "d4") || eventNumber(data, "d6")) return 1650;
  }
  return 1050;
}

function DrawnCard({
  id,
  label,
  deck,
  toHand,
}: {
  id: string;
  label: string;
  deck: string;
  toHand: boolean;
}) {
  const cardRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const node = cardRef.current;
    if (!node) return;
    const frame = window.requestAnimationFrame(() => {
      const cardRect = node.getBoundingClientRect();
      const source = document.querySelector<HTMLElement>(`.deck[data-deck="${deck}"]`);
      const sourceRect = source?.getBoundingClientRect();
      if (sourceRect) {
        node.style.setProperty(
          "--draw-from-x",
          `${sourceRect.left + sourceRect.width / 2 - (cardRect.left + cardRect.width / 2)}px`,
        );
        node.style.setProperty(
          "--draw-from-y",
          `${sourceRect.top + sourceRect.height / 2 - (cardRect.top + cardRect.height / 2)}px`,
        );
        node.style.setProperty(
          "--draw-from-scale",
          String(Math.max(0.16, Math.min(0.46, sourceRect.width / cardRect.width))),
        );
      }

      if (toHand) {
        const destination =
          document.querySelector<HTMLElement>(`[data-hand-card="${id}"]`) ??
          document.querySelector<HTMLElement>("[data-hand-zone]");
        const destinationRect = destination?.getBoundingClientRect();
        if (destinationRect) {
          node.style.setProperty(
            "--draw-to-x",
            `${destinationRect.left + destinationRect.width / 2 - (cardRect.left + cardRect.width / 2)}px`,
          );
          node.style.setProperty(
            "--draw-to-y",
            `${destinationRect.top + destinationRect.height / 2 - (cardRect.top + cardRect.height / 2)}px`,
          );
          node.style.setProperty(
            "--draw-to-scale",
            String(Math.max(0.2, Math.min(0.56, destinationRect.width / cardRect.width))),
          );
        }
      }
      node.classList.add("is-ready");
    });
    return () => window.cancelAnimationFrame(frame);
  }, [deck, id, toHand]);

  return (
    <div ref={cardRef} className={`drawn-card${toHand ? " to-hand" : ""}`}>
      <span className="drawn-card-back" aria-hidden="true">闘</span>
      <img src={cardImage(id) ?? ""} alt={label} onError={cardFallback} />
    </div>
  );
}

function DicePair({ d4, d6 }: { d4: number; d6: number }) {
  const label = [
    d4 > 0 ? `四面骰 ${d4}` : "",
    d6 > 0 ? `六面骰 ${d6}` : "",
  ].filter(Boolean).join("，");
  return (
    <div className="dice-pair" aria-label={label}>
      {d4 > 0 && (
        <span className="effect-die die-d4">
          <DieShape kind="d4" value={d4} showKind />
        </span>
      )}
      {d4 > 0 && d6 > 0 && <span className="effect-plus">＋</span>}
      {d6 > 0 && (
        <span className="effect-die die-d6">
          <DieShape kind="d6" value={d6} showKind />
        </span>
      )}
    </div>
  );
}

export function TableEffects({ events, state }: { events: GameEvent[]; state: State }) {
  const seen = useRef(new Set<string>());
  const [queue, setQueue] = useState<GameEvent[]>([]);

  useEffect(() => {
    const fresh: GameEvent[] = [];
    for (const event of events) {
      const key = visualEventKey(event);
      if (!VISUAL_EVENT_TYPES.has(event.type) || seen.current.has(key)) continue;
      seen.current.add(key);
      fresh.push(event);
    }
    if (fresh.length > 0) setQueue((current) => [...current, ...fresh]);
  }, [events]);

  const event = queue[0] ?? null;
  useEffect(() => {
    if (!event) return;
    const timer = window.setTimeout(() => {
      setQueue((current) => (current[0] === event ? current.slice(1) : current));
    }, visualEventDuration(event));
    return () => window.clearTimeout(timer);
  }, [event]);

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

  if (event.type === "move" || event.type === "reroll") {
    const d4 = eventNumber(data, "d4");
    const d6 = eventNumber(data, "d6");
    const sum = eventNumber(data, "sum") || d4 + d6;
    const cause = eventText(data, "cause");
    if (!d4 && !d6) {
      return (
        <div key={eventKey} className="sequence-layer sequence-move" aria-live="polite">
          <div className="move-route">
            <span className="move-piece" aria-hidden="true">♟</span>
            <strong>{playerName}</strong>
            <small>{cause === "adjacent" ? "相邻移动" : "移动"}</small>
          </div>
        </div>
      );
    }
    return (
      <div
        key={eventKey}
        className={`sequence-layer sequence-dice${event.type === "reroll" ? " is-reroll" : ""}${cause === "setup" ? " is-setup" : ""}`}
        aria-live="polite"
      >
        <div className="dice-tray">
          <span className="effect-player">{playerName}</span>
          <DicePair d4={d4} d6={d6} />
          <strong>{event.type === "reroll" ? `合计 ${sum} · 重掷` : `合计 ${sum}`}</strong>
        </div>
      </div>
    );
  }

  if (event.type === "damage" || event.type === "heal") {
    const amount = eventNumber(data, "amount");
    const d4 = eventNumber(data, "d4");
    const d6 = eventNumber(data, "d6");
    if (event.type === "damage" && (d4 > 0 || d6 > 0)) {
      const cause = eventText(data, "cause");
      return (
        <div key={eventKey} className="sequence-layer sequence-dice is-attack-roll" aria-live="polite">
          <div className="dice-tray">
            <span className="effect-player">
              {playerName} · {cause === "attack" ? "攻击判定" : "骰子判定"}
            </span>
            <DicePair d4={d4} d6={d6} />
            <strong>造成 {amount} 点伤害</strong>
          </div>
        </div>
      );
    }
    return (
      <div key={eventKey} className={`table-effect effect-${event.type}`} aria-live="polite">
        <span>{playerName}</span>
        <strong>{event.type === "damage" ? "−" : "＋"}{amount}</strong>
      </div>
    );
  }

  if (event.type === "card_drawn" || event.type === "klein_drawn") {
    const card = eventRecord(data["card"]);
    const id = eventText(card, "id") || eventText(data, "card_id");
    const label = cardName(id);
    return (
      <div key={eventKey} className="sequence-layer sequence-card" aria-live="polite">
        {id && (
          <DrawnCard
            id={id}
            label={label}
            deck={eventText(data, "deck")}
            toHand={event.type === "klein_drawn"}
          />
        )}
        <div className="drawn-caption">
          <span>{playerName} · {event.type === "klein_drawn" ? "命蓮寺" : "抽卡"}</span>
          <strong>{label}</strong>
        </div>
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
