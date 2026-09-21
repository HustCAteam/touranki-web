// 牌桌主体：实体场地、主题色棋子、完整卡面抽屉与事件驱动动画。
import { useEffect, useState } from "react";

import { CardFace, artFallback, cardImage, tip } from "./assets.tsx";
import { EquipmentCard, PlaceCard, PlayerSeal, RoleCardView, kanjiNumber } from "./cards.tsx";
import { GLOSSARY, abilityName, abilityTip, cardName, roleAbilityTip } from "./glossary.ts";
import { placeDropId, playerDropId, useDrag } from "./drag.tsx";
import type { DropPayload } from "./drag.tsx";
import { playerTheme, playerThemeStyle } from "./themes.ts";
import { STEP_LABEL, campLabel } from "./types.ts";
import type {
  DeckState,
  GameEvent,
  PlayerState,
  Private,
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
  onDropTap,
  onPlayerPick,
}: {
  state: State;
  lastEvent: GameEvent | null;
  pickSlots?: number[] | undefined;
  onPickSlot?: ((slot: number) => void) | undefined;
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
          <span
            className="area-name"
            {...tip({
              title: ["相邻区域・壹", "相邻区域・贰", "相邻区域・叁"][index] ?? "相邻区域",
              summary: "框内两张场地卡互为相邻",
              detail: GLOSSARY.adjacent,
            })}
          >
            {["相邻區域・壹", "相邻區域・貳", "相邻區域・參"][index] ?? "相邻區域"}
          </span>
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

export function TableStatus({
  state,
  deadline,
  room,
}: {
  state: State;
  deadline: string | null | undefined;
  room: Room | null;
}) {
  const nameOf = (id: string): string =>
    room?.players.find((player) => player.player_id === id)?.name ??
    state.players.find((player) => player.id === id)?.name ??
    "未知玩家";
  const turnIndex = Math.max(0, state.players.findIndex((player) => player.id === state.turn.player));
  return (
    <div className="table-status" style={playerThemeStyle(turnIndex)}>
      <div className="status-stamp">{STEP_LABEL[state.turn.step] ?? "進行"}</div>
      <div className="status-lines">
        <span className="status-round">第 {state.round} 回合</span>
        <span className="status-turn">
          <span className="status-piece" aria-hidden="true">♟</span>
          <strong>{nameOf(state.turn.player)}</strong>
          {state.turn.extra_turns > 0 ? ` · 追加 ${state.turn.extra_turns}` : ""}
        </span>
      </div>
      <Clock deadline={deadline} />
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
        const face = cardImage(DECK_FACE[key]);
        return (
          <div
            className={`deck deck-${key}${payload ? " is-draggable" : ""}`}
            key={key}
            onPointerDown={payload ? (event) => onDragStart(event, payload) : undefined}
            {...tip({
              title: label[key] ?? "卡组",
              kicker: "山札",
              summary: `剩余 ${deck.remaining} 张`,
              detail: `弃牌 ${deck.discard_visible ? `${deck.discard} 张` : "背面不可见"}`,
              meta: payload?.label ?? "当前不能从这副卡组抽牌",
              image: face ?? undefined,
            })}
          >
            {face && <img className="deck-material" src={face} alt="" aria-hidden="true" />}
            <span className="deck-name">{label[key] ?? "卡組"}</span>
            <span className="deck-count">{deck.remaining}</span>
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
  isMe,
  onDropTap,
  sealPayload,
  onDragStart,
  onPick,
  pinned,
}: {
  player: PlayerState;
  themeIndex: number;
  isTurn: boolean;
  isMe: boolean;
  onDropTap: (id: string) => void;
  sealPayload: DropPayload | null;
  onDragStart: DragStart;
  onPick: () => void;
  pinned: boolean;
}) {
  const drag = useDrag();
  const dropId = playerDropId(player.id);
  return (
    <article
      style={playerThemeStyle(themeIndex)}
      className={[
        "player-panel",
        isTurn ? "is-turn" : "",
        isMe ? "is-me" : "",
        pinned ? "is-pinned" : "",
        player.alive ? "" : "is-fallen",
      ]
        .filter(Boolean)
        .join(" ")}
      onClick={onPick}
    >
      <PlayerSeal
        player={player}
        themeIndex={themeIndex}
        isTurn={isTurn}
        isMe={isMe}
        droppable={drag?.payload.actions.has(dropId) ?? false}
        onDropTap={() => onDropTap(dropId)}
        onDragStart={isMe && sealPayload ? (event) => onDragStart(event, sealPayload) : undefined}
      />
      <div className="player-public">
        <span className="role-brief">
          {player.revealed && player.role ? player.role.name : "身份未明"}
        </span>
        {player.equipment.length > 0 && <span className="equipment-count">装備 {player.equipment.length}</span>}
      </div>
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

  return (
    <section className="inspector" style={playerThemeStyle(themeIndex)}>
      <header className="inspector-head">
        <div>
          <span className="inspector-piece" aria-hidden="true">{playerTheme(themeIndex).piece}</span>
          <h2>{isMe ? "御身" : player.name}</h2>
          {player.is_judge && <span className="badge" {...tip(GLOSSARY.judge)}>審判</span>}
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
              title: player.role.name,
              kicker: campLabel(player.role.camp),
              summary: GLOSSARY.reveal,
              detail: roleAbilityTip(player.role.id),
              image: `/cards/${player.role.id}.webp`,
            })}
          >
            <CardFace id={player.role.id} alt={`${player.role.name} 的完整角色卡`} />
            <figcaption>
              <span className="camp-tag">{campLabel(player.role.camp)}</span>
              <span className="role-name">{player.role.name}</span>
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
          {priv.abilities.map((ability) => (
            <li
              className={ability.used ? "is-used" : ability.usable ? "is-usable" : ""}
              key={ability.id}
              {...tip({
                title: abilityName(ability.id),
                kicker: ability.used ? "使用済" : ability.usable ? "可用" : "待機",
                summary: abilityTip(ability.id),
                detail: "能力是否可用以服务端投影为准；客户端不会自行判断发动窗口。",
              })}
            >
              <span>{abilityName(ability.id)}</span>
              <span className="ability-state">{ability.used ? "使用済" : ability.usable ? "可用" : "待機"}</span>
            </li>
          ))}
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
                  summary: entry.text,
                  image: cardImage(entry.card_id) ?? undefined,
                })}
              >
                <img src={cardImage(entry.card_id) ?? ""} alt={entry.text} onError={(event) => artFallback(event, entry.card_id)} />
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
  onDragStart,
  labelOf,
}: {
  state: State;
  priv: Private | null;
  me: string;
  equipmentPayloads: Map<string, DropPayload>;
  onDragStart: DragStart;
  labelOf: (id: string) => string;
}) {
  const mine = state.players.find((player) => player.id === me);
  if (!mine) return null;
  const memory = priv?.klein_memory ?? [];
  return (
    <section className="play-zone">
      <div className="zone zone-hand">
        <h3 className="section-sub">装備</h3>
        {mine.equipment.length === 0 && <p className="hint">なし</p>}
        <div className="hand-fan">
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

      <div className="zone zone-status">
        <h3 className="section-sub">状態</h3>
        <ul className="status-list">
          <li className={mine.is_judge ? "is-on" : ""} {...tip({ title: "審判", summary: GLOSSARY.judge })}>
            審判 {mine.is_judge ? "有" : "无"}
          </li>
          {(priv?.abilities ?? []).map((ability) => (
            <li
              className={ability.used ? "" : "is-on"}
              key={ability.id}
              {...tip({
                title: abilityName(ability.id),
                kicker: ability.used ? "使用済" : ability.usable ? "可用" : "待機",
                summary: abilityTip(ability.id),
                detail: "可用状态由服务端按当前回合与询问窗口投影。",
              })}
            >
              {abilityName(ability.id)}・{ability.used ? "使用済" : ability.usable ? "可用" : "待機"}
            </li>
          ))}
          {memory.length === 0 && <li className="is-on">未受命莲寺卡</li>}
        </ul>
      </div>

      <div className="zone zone-klein">
        <h3 className="section-sub" {...tip({ title: "命蓮寺記録", summary: GLOSSARY.kleinji })}>
          命蓮寺
        </h3>
        {memory.length === 0 && <p className="hint">尚无记录</p>}
        <div className="hand-fan">
          {memory.map((entry, index) => (
            <figure
              className="klein-mini"
              key={`${entry.seq}-${entry.card_id}`}
              style={{ ["--tilt" as string]: `${((index % 5) - 2) * 1.8}deg` }}
              {...tip({
                title: labelOf(entry.card_id),
                kicker: entry.direction === "obey" ? "遵从" : "宣言",
                summary: entry.text,
                detail: "此处记录自己收到并结算过的命莲寺卡。",
                image: cardImage(entry.card_id) ?? undefined,
              })}
            >
              <img
                src={cardImage(entry.card_id) ?? ""}
                alt={entry.text}
                onError={(event) => artFallback(event, entry.card_id)}
                draggable={false}
                loading="lazy"
              />
              <figcaption>{entry.direction === "obey" ? "遵从" : "宣言"}</figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}

export function TableEffects({ event, state }: { event: GameEvent | null; state: State }) {
  if (!event) return null;
  const data = eventRecord(event.data);
  const playerId = eventText(data, "player");
  const player = state.players.find((entry) => entry.id === playerId);
  const playerName = player?.name ?? "";

  if (event.type === "move") {
    const d4 = eventNumber(data, "d4");
    const d6 = eventNumber(data, "d6");
    const sum = eventNumber(data, "sum") || d4 + d6;
    return (
      <div className="table-effect effect-move" aria-live="polite">
        <span className="effect-player">{playerName}</span>
        <span className="effect-die">{d4 || "–"}</span>
        <span className="effect-plus">＋</span>
        <span className="effect-die">{d6 || "–"}</span>
        <strong>{sum}</strong>
      </div>
    );
  }

  if (event.type === "damage" || event.type === "heal") {
    const amount = eventNumber(data, "amount");
    return (
      <div className={`table-effect effect-${event.type}`} aria-live="polite">
        <span>{playerName}</span>
        <strong>{event.type === "damage" ? "−" : "＋"}{amount}</strong>
      </div>
    );
  }

  if (["card_drawn", "equipment_gained", "klein_drawn"].includes(event.type)) {
    const card = eventRecord(data["card"]);
    const id = eventText(card, "id") || eventText(data, "card_id");
    const label = eventText(card, "name") || cardName(id);
    return (
      <div className="table-effect effect-card" aria-live="polite">
        {id && <img src={cardImage(id) ?? ""} alt="" onError={(error) => artFallback(error, id)} />}
        <span>{playerName}</span>
        <strong>{label}</strong>
      </div>
    );
  }

  if (event.type === "revealed") {
    const role = eventRecord(data["role"]);
    const id = eventText(role, "id");
    return (
      <div className="table-effect effect-reveal" aria-live="polite">
        {id && <CardFace id={id} alt="" />}
        <span>{playerName}</span>
        <strong>{eventText(role, "name") || "身份公开"}</strong>
      </div>
    );
  }

  return null;
}
