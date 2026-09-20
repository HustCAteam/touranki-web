// 牌桌主体：三大区域棋盘、玩家席、私有信息面板、公开牌堆与事件流水。

import { useEffect, useState } from "react";

import { EquipmentCard, PlaceCard, PlayerSeal, RoleCardView, kanjiNumber } from "./cards.tsx";
import { STEP_LABEL, campLabel } from "./types.ts";
import type { DeckState, PlayerState, Private, RoleCard, Room, State } from "./types.ts";

export function Board({
  state,
  pickSlots,
  onPickSlot,
}: {
  state: State;
  pickSlots?: number[] | undefined;
  onPickSlot?: ((slot: number) => void) | undefined;
}) {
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
              return (
                <PlaceCard
                  key={slot}
                  place={place}
                  occupants={occupants}
                  current={turnSlot === slot}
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

export function DeckRow({ decks }: { decks: Record<string, DeckState> }) {
  const order = ["hakurei", "moriya", "kleinji"];
  const label: Record<string, string> = {
    hakurei: "博麗",
    moriya: "守矢",
    kleinji: "命蓮寺",
  };
  return (
    <div className="decks">
      {order.map((key) => {
        const deck = decks[key];
        if (!deck) return null;
        return (
          <div className={`deck deck-${key}`} key={key}>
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
  pickable,
  onPick,
  equipmentLabel,
}: {
  player: PlayerState;
  isTurn: boolean;
  isMe: boolean;
  pickable: boolean;
  onPick?: (() => void) | undefined;
  equipmentLabel: (id: string) => string;
}) {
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
      <PlayerSeal player={player} isTurn={isTurn} isMe={isMe} pickable={pickable} onPick={onPick} />
      <div className="wound-track">
        {Array.from({ length: max ?? Math.max(player.damage, 3) }, (_, index) => (
          <span
            className={`wound${index < player.damage ? " is-filled" : ""}`}
            key={index}
          />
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
        <ul className="panel-equipment">
          {player.equipment.map((id) => (
            <li key={id} title={equipmentLabel(id)}>
              {equipmentLabel(id)}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function PrivatePanel({
  priv,
  equipmentLabel,
}: {
  priv: Private | null;
  equipmentLabel: (id: string) => string;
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
                {entry.text || equipmentLabel(entry.card_id)}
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

export function EquipmentRow({
  ids,
  labelOf,
  onPick,
}: {
  ids: string[];
  labelOf: (id: string) => string;
  onPick?: ((id: string) => void) | undefined;
}) {
  if (ids.length === 0) return null;
  return (
    <div className="equip-row">
      {ids.map((id) => (
        <EquipmentCard
          key={id}
          label={labelOf(id)}
          onClick={onPick ? () => onPick(id) : undefined}
        />
      ))}
    </div>
  );
}
