// 应用外壳：入席 → 大厅 → 牌桌三态切换，牌桌三栏布局。

import { useEffect, useState, useSyncExternalStore } from "react";

import { buildDragSources, waitingText, PromptPanel } from "./actions.tsx";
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

const KIND_CLASS: Record<string, string> = {
  primary: "is-primary",
  danger: "is-danger",
  ghost: "is-ghost",
};

export function App() {
  const snap = useSyncExternalStore(table.subscribe, table.getSnapshot);
  const [name, setName] = useState("");
  const [pinned, setPinned] = useState<string | null>(null);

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

  const dragStart = (event: React.PointerEvent, payload: DropPayload): void =>
    startDrag(event, payload);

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
            <div className="table-top">
              <TableStatus state={state} deadline={room?.turn_deadline} room={room} />
              <div className="player-dock" aria-label="玩家座席">
                {state.players.map((player, index) => (
                  <PlayerPanel
                    key={player.id}
                    player={player}
                    themeIndex={index}
                    isTurn={state.turn.player === player.id}
                    isMe={player.id === me.player_id}
                    onDropTap={dropTap}
                    onDragStart={dragStart}
                    sealPayload={mine.ownSeal}
                    pinned={pinned === player.id}
                    onPick={() =>
                      setPinned((current) => (current === player.id ? null : player.id))
                    }
                  />
                ))}
              </div>
            </div>

            <Board
              state={state}
              lastEvent={snap.lastEvent}
              pickSlots={placeChoices}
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

            <section className="table-console">
              <DeckRow decks={state.decks} payloads={mine.decks} onDragStart={dragStart} />
              <PlayZone
                state={state}
                priv={snap.priv}
                me={me.player_id}
                equipmentPayloads={mine.equipment}
                onDragStart={dragStart}
                labelOf={cardName}
              />
              <div className="command-zone">
                {pend && pend.player === me.player_id ? (
                  <PromptPanel
                    pending={pend}
                    source={mine.prompt}
                    onDragCard={mine.prompt ? (event) => startDrag(event, mine.prompt!) : undefined}
                    onRespond={(value) =>
                      table.send(
                        value === undefined
                          ? { type: "pass", prompt_id: pend.prompt_id }
                          : { type: "respond", prompt_id: pend.prompt_id, value },
                      )
                    }
                  />
                ) : (
                  <div className="action-bar">
                    {mine.buttons.map((button) => (
                      <button
                        type="button"
                        key={`${button.label}-${JSON.stringify(button.action)}`}
                        className={KIND_CLASS[button.kind] ?? ""}
                        onClick={() => table.send({ ...button.action })}
                      >
                        {button.label}
                      </button>
                    ))}
                    {mine.chips.map((chip) => (
                      <button
                        type="button"
                        key={chip.label}
                        className="is-chip"
                        onPointerDown={(event) => startDrag(event, chip.payload)}
                      >
                        {chip.image ? <img src={chip.image} alt="" draggable={false} /> : null}
                        {chip.label}
                      </button>
                    ))}
                  </div>
                )}
                {waiting && <p className="hint is-center">{waiting}</p>}
                {mine.buttons.length === 0 && mine.chips.length === 0 && !waiting && !pend && (
                  <p className="hint is-center">当前没有可选操作。</p>
                )}
              </div>
            </section>
          </section>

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

          <TableEffects
            key={
              snap.lastEvent
                ? `${snap.lastEvent.seq}-${snap.lastEvent.type}-${JSON.stringify(snap.lastEvent.data)}`
                : "idle"
            }
            event={snap.lastEvent}
            state={state}
          />
        </main>
      )}

      <DragGhost />
      <TooltipLayer />
    </div>
  );
}
