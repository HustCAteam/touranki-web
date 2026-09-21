// 牌桌主体：三大区域棋盘、玩家席、私有信息面板、牌堆与事件流水。
//
// 注意事项：所有可拖拽/可落点都由 legal_actions 决定（见 actions.tsx），
// 这里的 useDrag() 只用来把「当前可落点」高亮出来。

import { useEffect, useState } from "react";

import { CardFace, artFallback, cardImage, tip } from "./assets.tsx";
import { EquipmentCard, PlaceCard, PlayerSeal, RoleCardView, kanjiNumber } from "./cards.tsx";
import { GLOSSARY, abilityName, abilityTip, roleAbilityTip } from "./glossary.ts";
import { placeDropId, playerDropId, useDrag } from "./drag.tsx";
import type { DropPayload } from "./drag.tsx";
import { STEP_LABEL, campLabel } from "./types.ts";
import type { DeckState, PlayerState, Private, RoleCard, Room, State } from "./types.ts";

type DragStart = (event: React.PointerEvent, payload: DropPayload) => void;

export function Board({
  state,
  onPickSlot,
  pickSlots,
  onDropTap,
}: {
  state: State;
  pickSlots?: number[] | undefined;
  onPickSlot?: ((slot: number) => void) | undefined;
  onDropTap: (id: string) => void;
}) {
  const drag = useDrag();
  const byId = new Map(state.players.map((player) => [player.id, player]));
  const turnSlot = byId.get(state.turn.player)?.slot ?? -1;

  // 六处场所按「區域」成块：虚线框就是规则中的相邻关系；三种框色只帮助辨组，
  // 不参与规则。布局保持在正常文档流内，避免卡片越界遮挡。
  return (
    <div className="board">
      {state.board.ranges.map((pair, index) => (
        <section className={`area area-${index}`} key={`${pair[0]}-${pair[1]}`}>
          <span className="area-name" {...tip(GLOSSARY.adjacent)}>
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
                current={turnSlot === slot}
                droppable={drag?.payload.actions.has(dropId) ?? false}
                onDropTap={() => onDropTap(dropId)}
                pickable={pickSlots?.includes(slot) ?? false}
                onPick={onPickSlot ? () => onPickSlot(slot) : undefined}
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
  return (
    <div className="table-status">
      <div className="status-stamp">{STEP_LABEL[state.turn.step] ?? "進行"}</div>
      <div className="status-lines">
        <span className="status-round">第 {state.round} 回合</span>
        <span className="status-turn">
          手番：<strong>{nameOf(state.turn.player)}</strong>
          {state.turn.extra_turns > 0 ? `（追加 ${state.turn.extra_turns}）` : ""}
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
  const label: Record<string, string> = { hakurei: "博麗", moriya: "守矢", kleinji: "命蓮寺" };
  return (
    <div className="decks">
      {order.map((key) => {
        const deck = decks[key];
        if (!deck) return null;
        const payload = payloads.get(key);
        return (
          <div
            className={`deck deck-${key}${payload ? " is-draggable" : ""}`}
            key={key}
            onPointerDown={payload ? (event) => onDragStart(event, payload) : undefined}
            {...(payload ? tip(payload.label) : {})}
          >
            <span className="deck-name">{label[key] ?? "卡組"}</span>
            <span className="deck-count">
              山 {deck.remaining} · 捨 {deck.discard_visible ? deck.discard : "伏"}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function PlayerPanel({
  player,
  isTurn,
  isMe,
  onDropTap,
  equipmentPayloads,
  onDragStart,
  labelOf,
  sealPayload,
  onHover,
  onPick,
  pinned,
}: {
  player: PlayerState;
  isTurn: boolean;
  isMe: boolean;
  onDropTap: (id: string) => void;
  equipmentPayloads: Map<string, DropPayload>;
  onDragStart: DragStart;
  labelOf: (id: string) => string;
  sealPayload: DropPayload | null;
  onHover: (playerId: string | null) => void;
  onPick: () => void;
  pinned: boolean;
}) {
  const drag = useDrag();
  const dropId = playerDropId(player.id);
  const max = player.hp;
  return (
    <article
      className={[
        "player-panel",
        isTurn ? "is-turn" : "",
        isMe ? "is-me" : "",
        pinned ? "is-pinned" : "",
        player.alive ? "" : "is-fallen",
      ]
        .filter(Boolean)
        .join(" ")}
      onMouseEnter={() => onHover(player.id)}
      onMouseLeave={() => onHover(null)}
      onClick={onPick}
      {...tip("悬停查看这名玩家；点击固定到右侧面板")}
    >
      <PlayerSeal
        player={player}
        isTurn={isTurn}
        isMe={isMe}
        droppable={drag?.payload.actions.has(dropId) ?? false}
        onDropTap={() => onDropTap(dropId)}
        onDragStart={isMe && sealPayload ? (event) => onDragStart(event, sealPayload) : undefined}
      />
      <div className="wound-track">
        {Array.from({ length: max ?? Math.max(player.damage, 3) }, (_, index) => (
          <span className={`wound${index < player.damage ? " is-filled" : ""}`} key={index} />
        ))}
      </div>
      <div className="panel-role">
        {player.revealed && player.role ? (
          <span className={`role-brief camp-${player.role.camp}`}>
            {player.role.name} ・ {campLabel(player.role.camp)}
          </span>
        ) : (
          <span className="role-brief is-hidden">未公開</span>
        )}
      </div>
      {player.equipment.length > 0 && (
        <div className="equip-row">
          {player.equipment.map((id) => {
            const payload = equipmentPayloads.get(id);
            return (
              <EquipmentCard
                key={id}
                id={id}
                label={labelOf(id)}
                onDragStart={payload ? (event) => onDragStart(event, payload) : undefined}
              />
            );
          })}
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

/** PlayerInspector 是右侧的查看面板：悬停或点击某名玩家时展示他的角色卡与状态。 */
export function PlayerInspector({
  state,
  priv,
  me,
  targetId,
  labelOf,
}: {
  state: State;
  priv: Private | null;
  me: string;
  targetId: string;
  labelOf: (id: string) => string;
}) {
  const player = state.players.find((entry) => entry.id === targetId);
  if (!player) return null;
  const place = state.board.places.find((entry) => entry.slot === player.slot);
  const isMe = player.id === me;
  const revealed = player.revealed && player.role !== null;

  return (
    <section className="inspector">
      <h2 className="section-title">
        {isMe ? "御身" : `${player.name}`}
        {player.is_judge ? (
          <span className="badge" {...tip(GLOSSARY.judge)}>
            審判
          </span>
        ) : null}
      </h2>

      {isMe && priv?.role_card ? (
        <RoleCardView role={priv.role_card} hidden={false} owner="自分" />
      ) : revealed && player.role ? (
        <figure
          className={`role-card has-face camp-${player.role.camp}`}
          {...tip(`${GLOSSARY.reveal}\n${roleAbilityTip(player.role.id)}`)}
        >
          <CardFace id={player.role.id} alt={`${player.role.name} 的角色卡`} />
          <figcaption>
            <span className="camp-tag">{campLabel(player.role.camp)}</span>
            <span className="role-name">{player.role.name}</span>
          </figcaption>
        </figure>
      ) : (
        <div className="role-card is-sealed" {...tip(GLOSSARY.hidden)}>
          <span className="role-seal">封</span>
          <p className="role-hidden">身份未明</p>
          <p className="role-hint">悬停或点击玩家只看得到公开信息</p>
        </div>
      )}

      <dl className="inspector-facts">
        <div {...tip(GLOSSARY.damage)}>
          <dt>伤害</dt>
          <dd>
            {player.damage}
            {player.hp === undefined ? "" : ` / ${player.hp}`}
          </dd>
        </div>
        <div {...tip(GLOSSARY.area)}>
          <dt>所在</dt>
          <dd>{place?.name ?? "未落位"}</dd>
        </div>
        <div {...tip(GLOSSARY.equipment)}>
          <dt>装备</dt>
          <dd>{player.equipment.length === 0 ? "无" : player.equipment.map(labelOf).join("、")}</dd>
        </div>
      </dl>

      {isMe && priv?.abilities && priv.abilities.length > 0 && (
        <ul className="ability-list">
          {priv.abilities.map((ability) => (
            <li
              className={ability.used ? "is-used" : ability.usable ? "is-usable" : ""}
              key={ability.id}
              {...tip(abilityTip(ability.id))}
            >
              {abilityName(ability.id)}
              <span className="ability-state">
                {ability.used ? "使用済" : ability.usable ? "可用" : "待機"}
              </span>
            </li>
          ))}
        </ul>
      )}
      {isMe && priv?.klein_memory && priv.klein_memory.length > 0 && (
        <div className="klein-memory">
          <h3 className="section-sub" {...tip(GLOSSARY.kleinji)}>
            受け取った命蓮寺卡
          </h3>
          <ul>
            {priv.klein_memory.map((entry) => (
              <li key={`${entry.seq}-${entry.card_id}`}>
                <span className={`direction direction-${entry.direction}`}>
                  {entry.direction === "obey" ? "遵" : "宣"}
                </span>
                {entry.text || labelOf(entry.card_id)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** PlayZone 是出牌区：装备、状态与命莲寺记录各自成区，装备可拖到目标身上使用。 */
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
        <h3 className="section-sub" {...tip(GLOSSARY.play)}>
          装備区
        </h3>
        {mine.equipment.length === 0 && <p className="hint">尚无装备</p>}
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
          <li className={mine.is_judge ? "is-on" : ""} {...tip(GLOSSARY.judge)}>
            審判 {mine.is_judge ? "有" : "无"}
          </li>
          {(priv?.abilities ?? []).map((ability) => (
            <li
              className={ability.used ? "" : "is-on"}
              key={ability.id}
              {...tip(abilityTip(ability.id))}
            >
              {abilityName(ability.id)}・{ability.used ? "使用済" : ability.usable ? "可用" : "待機"}
            </li>
          ))}
          {memory.length === 0 && <li className="is-on">未受命莲寺卡</li>}
        </ul>
      </div>

      <div className="zone zone-klein">
        <h3 className="section-sub" {...tip(GLOSSARY.kleinji)}>
          命蓮寺
        </h3>
        {memory.length === 0 && <p className="hint">尚无记录</p>}
        <div className="hand-fan">
          {memory.map((entry, index) => (
            <figure
            className="klein-mini"
            key={`${entry.seq}-${entry.card_id}`}
            style={{ ["--tilt" as string]: `${((index % 5) - 2) * 1.8}deg` }}
            {...tip(entry.text || labelOf(entry.card_id))}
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
