// 应用外壳：入席 → 大厅 → 牌桌三态切换，以及牌桌三栏布局。

import { useEffect, useState, useSyncExternalStore } from "react";

import { ActionBar, PromptPanel } from "./actions.tsx";
import { Lobby } from "./lobby.tsx";
import { table } from "./store.ts";
import {
  Board,
  DeckRow,
  LogPanel,
  PlayerPanel,
  PrivatePanel,
  TableStatus,
} from "./table.tsx";
import { campLabel } from "./types.ts";

const STATUS_LABEL: Record<string, string> = {
  idle: "未接続",
  connecting: "接続中",
  online: "在線",
  offline: "切断",
};

export function App() {
  const snap = useSyncExternalStore(table.subscribe, table.getSnapshot);
  const [name, setName] = useState("");

  useEffect(() => {
    if (table.getSnapshot().me) table.connect();
  }, []);

  const me = snap.me;
  const room = snap.room;
  const state = snap.state;
  const playing = room?.phase === "running" || room?.phase === "finished";
  const myTurn = state !== null && me !== null && state.turn.player === me.player_id;
  const pend = snap.pending;
  const placeChoices =
    pend?.kind === "choose_place" && pend.player === me?.player_id
      ? pend.options
          .map((option) => option.value)
          .filter((value): value is number => typeof value === "number")
      : undefined;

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
              {STATUS_LABEL[snap.status] ?? snap.status}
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
              {state.players.find((player) => player.id === winner.player)?.name ?? winner.player}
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

      {me && playing && state && (
        <main className="table-layout">
          <aside className="rail rail-players">
            <h2 className="section-title">座席</h2>
            {state.players.map((player) => (
              <PlayerPanel
                key={player.id}
                player={player}
                isTurn={state.turn.player === player.id}
                isMe={player.id === me.player_id}
                pickable={false}
                equipmentLabel={(id) => snap.cards[id] ?? id}
              />
            ))}
          </aside>

          <section className="center">
            <TableStatus state={state} deadline={room?.turn_deadline} room={room} />
            <Board
              state={state}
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
            />
            <DeckRow decks={state.decks} />
            {pend && pend.player === me.player_id ? (
              <PromptPanel pending={pend} send={(action) => table.send(action)} />
            ) : (
              <ActionBar
                state={state}
                priv={snap.priv}
                me={me.player_id}
                send={(action) => table.send(action)}
              />
            )}
            {!myTurn && !pend && (
              <p className="hint is-center">
                {state.turn.step === "move" ? "移动" : "行动"}步骤 · 等待他人
              </p>
            )}
          </section>

          <aside className="rail rail-info">
            <PrivatePanel priv={snap.priv} equipmentLabel={(id) => snap.cards[id] ?? id} />
            <LogPanel log={snap.log} />
          </aside>
        </main>
      )}
    </div>
  );
}
