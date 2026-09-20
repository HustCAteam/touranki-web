// 牌桌主体：三大区域棋盘、玩家席、私有信息面板、牌堆与事件流水。
//
// 注意事项：所有可拖拽/可落点都由 legal_actions 决定（见 actions.tsx），
// 这里的 useDrag() 只用来把「当前可落点」高亮出来。

import { useEffect, useState } from "react";

import { EquipmentCard, PlaceCard, PlayerSeal, RoleCardView, kanjiNumber } from "./cards.tsx";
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
  return (
    <div className="board">
      {state.board.ranges.map((pair, index) => (
        <section className="area" key={`${pair[0]}-${pair[1]}`}>
          <header className="area-head">
            <span className="area-name">{["其の一", "其の二", "其の三"][index] ?? ""}</span>
          </header>
          <div className="area-body">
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
          </div>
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
    id;
  return (
    <div className="table-status">
      <div className="status-stamp">{STEP_LABEL[state.turn.step] ?? state.turn.step}</div>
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
            title={payload?.label ?? ""}
          >
            <span className="deck-name">{label[key] ?? key}</span>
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
}: {
  player: PlayerState;
  isTurn: boolean;
  isMe: boolean;
  onDropTap: (id: string) => void;
  equipmentPayloads: Map<string, DropPayload>;
  onDragStart: DragStart;
  labelOf: (id: string) => string;
  sealPayload: DropPayload | null;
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
        player.alive ? "" : "is-fallen",
      ]
        .filter(Boolean)
        .join(" ")}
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

export function PrivatePanel({
  priv,
  labelOf,
}: {
  priv: Private | null;
  labelOf: (id: string) => string;
}) {
  const role: RoleCard | null = priv?.role_card ?? null;
  return (
    <section className="private-panel">
      <h2 className="section-title">御身</h2>
      <RoleCardView role={role} hidden={role === null} owner="自分" />
      {priv?.abilities && priv.abilities.length > 0 && (
        <ul className="ability-list">
          {priv.abilities.map((ability) => (
            <li
              className={ability.used ? "is-used" : ability.usable ? "is-usable" : ""}
              key={ability.id}
            >
              {ability.id.replaceAll("_", " ")}
              <span className="ability-state">
                {ability.used ? "使用済" : ability.usable ? "可用" : "待機"}
              </span>
            </li>
          ))}
        </ul>
      )}
      {priv?.klein_memory && priv.klein_memory.length > 0 && (
        <div className="klein-memory">
          <h3 className="section-sub">受け取った命蓮寺卡</h3>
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
