// 应用外壳：入席 → 大厅 → 可直接操作实体牌、骰子、棋子与座席的牌桌。

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { buildDragSources, waitingText, PromptPanel } from "./actions.tsx";
import type { ObjectAction } from "./actions.tsx";
import type { DropPayload } from "./drag.tsx";
import { DragGhost, cancelDrag, dropTap, startDrag } from "./drag.tsx";
import { Lobby } from "./lobby.tsx";
import { cardName } from "./glossary.ts";
import { TooltipLayer } from "./tooltip.tsx";
import { table } from "./store.ts";
import {
  Board,
  DeckRow,
  LogPanel,
  PlayZone,
  PlayerInspector,
  TableEffects,
  PlayerPanel,
  TableStatus,
} from "./table.tsx";
import { campLabel } from "./types.ts";

const STATUS_LABEL: Record<string, string> = {
  idle: "未接続",
  connecting: "接続中",
  online: "在線",
  offline: "切断",
};

type SeatPosition =
  | "bottom"
  | "bottom-left"
  | "left"
  | "top-left"
  | "top"
  | "top-right"
  | "right"
  | "bottom-right";

const SEAT_POSITIONS: Record<number, readonly SeatPosition[]> = {
  1: ["bottom"],
  2: ["bottom", "top"],
  3: ["bottom", "top-left", "top-right"],
  4: ["bottom", "left", "top", "right"],
  5: ["bottom", "bottom-left", "top-left", "top-right", "bottom-right"],
  6: ["bottom", "bottom-left", "left", "top", "right", "bottom-right"],
  7: ["bottom", "bottom-left", "left", "top-left", "top-right", "right", "bottom-right"],
  8: ["bottom", "bottom-left", "left", "top-left", "top", "top-right", "right", "bottom-right"],
};

function seatPosition(count: number, playerIndex: number, selfIndex: number): SeatPosition {
  const order = SEAT_POSITIONS[count] ?? SEAT_POSITIONS[8]!;
  const relative = (playerIndex - Math.max(0, selfIndex) + count) % count;
  return order[relative % order.length] ?? "top";
}
export function App() {
  const snap = useSyncExternalStore(table.subscribe, table.getSnapshot);
  const [name, setName] = useState("");
  const [pinned, setPinned] = useState<string | null>(null);
  const automaticDrawRef = useRef("");

  useEffect(() => {
    if (table.getSnapshot().me) table.connect();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") cancelDrag();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const me = snap.me;
  const room = snap.room;
  const state = snap.state;
  const playing = room?.phase === "running" || room?.phase === "finished";
  const pend = snap.pending;
  const mine = state && me ? buildDragSources(state, snap.legal, pend, me.player_id) : null;
  const waiting = state && me ? waitingText(state, snap.legal, snap.waitingFor, me.player_id) : null;
  const placeChoices =
    pend?.kind === "choose_place" && pend.player === me?.player_id
      ? pend.options
          .map((option) => option.value)
          .filter((value): value is number => typeof value === "number")
      : undefined;
  const pendingForMe = pend?.player === me?.player_id ? pend : null;
  const handPrompt =
    pendingForMe?.private_info?.card && mine?.prompt ? pendingForMe : null;
  const focusedPrompt =
    pendingForMe?.private_info?.card && !handPrompt ? pendingForMe : null;
  const selfIndex = state && me
    ? state.players.findIndex((player) => player.id === me.player_id)
    : 0;

  useEffect(() => {
    if (
      !state ||
      !me ||
      pend ||
      state.turn.player !== me.player_id ||
      state.turn.step !== "area"
    ) {
      return;
    }
    const player = state.players.find((entry) => entry.id === me.player_id);
    const place = state.board.places.find((entry) => entry.slot === player?.slot)?.place;
    if (place !== "hakurei" && place !== "moriya" && place !== "kleinji") return;
    const action = snap.legal.find(
      (entry) => entry.type === "area" && entry.place === place && !entry.target,
    );
    if (!action) return;
    const key = `${snap.seq}:${me.player_id}:${place}`;
    if (automaticDrawRef.current === key) return;
    automaticDrawRef.current = key;
    table.send({ ...action });
  }, [me, pend, snap.legal, snap.seq, state]);

  const dragStart = (event: React.PointerEvent, payload: DropPayload): void =>
    startDrag(event, payload);
  const sendObject = (object: ObjectAction): void => table.send({ ...object.action });
  const respond = (value: unknown): void => {
    if (!pendingForMe) return;
    table.send(
      value === undefined
        ? { type: "pass", prompt_id: pendingForMe.prompt_id }
        : { type: "respond", prompt_id: pendingForMe.prompt_id, value },
    );
  };


  return (
    <div className="app">
      <header className="masthead">
        <h1 className="brand">
          <ruby>
            幻想郷闘乱記
            <rt>げんそうきょう・とうらんき</rt>
          </ruby>
        </h1>
        {room && (
          <div className="masthead-room">
            <span className="room-title">{room.name}</span>
            <code>{room.room_id}</code>
            <span className={`conn conn-${snap.status}`}>
              {STATUS_LABEL[snap.status] ?? "狀態不明"}
            </span>
            <button type="button" className="is-ghost" onClick={() => void table.leaveRoom()}>
              離席
            </button>
          </div>
        )}
        {me && !room && <span className="masthead-me">在席：{me.name}</span>}
      </header>

      {snap.error && (
        <div className="toast" role="alert" onClick={() => table.clearError()}>
          {snap.error}
        </div>
      )}

      {room?.result && (
        <div className="banner">
          {room.players.find((player) => player.player_id === room.result?.conceder)?.name ?? "有人"}
          {room.result.cause === "timeout" ? " 超时认输" : " 掉线认输"} —— 对局结束
        </div>
      )}

      {state?.result && (
        <div className="banner is-result">
          胜负已定：
          {state.result.winners.map((winner) => (
            <span key={winner.player} className={`winner camp-${winner.camp}`}>
              {state.players.find((player) => player.id === winner.player)?.name ?? "未知玩家"}
              （{campLabel(winner.camp)}）
            </span>
          ))}
        </div>
      )}

      {!me && (
        <main className="gate">
          <form
            className="gate-form"
            onSubmit={(event) => {
              event.preventDefault();
              void table.createSession(name.trim() || "名無し").catch((error: unknown) => {
                table.fail("入席失败", error);
              });
            }}
          >
            <h2>入席</h2>
            <p className="hint">输入名号开始；身份保存在本标签页，可多开标签页分别入席。</p>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="名号"
              maxLength={20}
            />
            <button type="submit" className="is-primary">
              入席
            </button>
          </form>
        </main>
      )}

      {me && !playing && snap.roomId && !room && (
        <main className="gate">
          <p className="hint">復元中…（正在取回对局）</p>
        </main>
      )}

      {me && !playing && (!snap.roomId || room) && <Lobby me={me} room={room} />}

      {me && playing && state && mine && (
        <main className="table-layout">
          <section className="table-stage">
            <TableStatus
              state={state}
              deadline={room?.turn_deadline}
              room={room}
              actions={mine.table}
              notice={pendingForMe?.text ?? waiting}
              onAction={sendObject}
            />
            <section className="table-arena">
              <div className="player-dock" aria-label="玩家座席">
                {state.players.map((player, index) => (
                  <PlayerPanel
                    key={player.id}
                    player={player}
                    themeIndex={index}
                    position={seatPosition(state.players.length, index, selfIndex)}
                    isTurn={state.turn.player === player.id}
                    privateRole={player.id === me.player_id ? snap.priv?.role_card ?? null : null}
                    isMe={player.id === me.player_id}
                    onDropTap={dropTap}
                    onDragStart={dragStart}
                    sealPayload={mine.ownSeal}
                    actions={mine.players.get(player.id) ?? []}
                    onAction={sendObject}
                    pinned={pinned === player.id}
                    onPick={() =>
                      setPinned((current) => (current === player.id ? null : player.id))
                    }
                  />
                ))}
              </div>

            <Board
              state={state}
              lastEvent={snap.lastEvent}
              pickSlots={placeChoices}
              placeActions={mine.places}
              playerActions={mine.players}
              onObjectAction={sendObject}
              onPickSlot={
                placeChoices
                  ? (slot) =>
                      table.send({
                        type: "respond",
                        prompt_id: pend?.prompt_id,
                        value: slot,
                      })
                  : undefined
              }
              onDropTap={dropTap}
              onPlayerPick={(playerId) => setPinned(playerId)}
            />
            </section>

            <section className="table-console">
              <DeckRow decks={state.decks} payloads={mine.decks} onDragStart={dragStart} />
              <PlayZone
                state={state}
                priv={snap.priv}
                me={me.player_id}
                equipmentPayloads={mine.equipment}
                abilityActions={mine.abilities}
                roleAction={mine.role}
                onAction={sendObject}
                onDragStart={dragStart}
                labelOf={cardName}
                handCard={handPrompt?.private_info?.card ?? null}
                handPayload={handPrompt ? mine.prompt : null}
              />
            </section>
          </section>
          {pendingForMe && !focusedPrompt && !handPrompt && (
            <section
              className={`table-choice-layer${pendingForMe.kind === "choose_place" || mine.prompt ? " is-instruction" : ""}`}
              aria-live="polite"
            >
              <PromptPanel
                pending={pendingForMe}
                source={mine.prompt}
                hideOptions={pendingForMe.kind === "choose_place" || Boolean(mine.prompt)}
                onRespond={respond}
              />
            </section>
          )}
          {focusedPrompt && (
            <section className="card-focus-layer" aria-live="polite">
              <PromptPanel
                pending={focusedPrompt}
                source={mine.prompt}
                presentation
                hideOptions={Boolean(mine.prompt)}
                onDragCard={mine.prompt ? (event) => startDrag(event, mine.prompt!) : undefined}
                onRespond={respond}
              />
            </section>
          )}


          {pinned && <button type="button" className="drawer-scrim" onClick={() => setPinned(null)} aria-label="关闭角色卡" />}
          <aside className={`player-drawer${pinned ? " is-open" : ""}`}>
            {pinned && (
              <PlayerInspector
                state={state}
                priv={snap.priv}
                me={me.player_id}
                targetId={pinned}
                labelOf={cardName}
                onClose={() => setPinned(null)}
              />
            )}
          </aside>

          <details className="log-drawer">
            <summary>巻物 <span>{snap.log.length}</span></summary>
            <LogPanel log={snap.log} />
          </details>

          <TableEffects events={snap.visualEvents} state={state} />
        </main>
      )}

      <DragGhost />
      <TooltipLayer />
    </div>
  );
}
