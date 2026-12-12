import { useEffect, useRef, useState } from "react";
import { api } from "./api.ts";
import { play } from "./audio.ts";
import { table } from "./store.ts";
import type { Room, Session } from "./types.ts";
import "./lobby.css";

const modes = { normal: "普通", hard: "困难", lunatic: "极难", basic: "基础（无能力）" };

function useSubmission(disabled = false) {
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  async function submit(work: () => Promise<void>, title: string) {
    if (sending.current || disabled) return;
    sending.current = true;
    setBusy(true);
    table.clearError();
    try {
      await work();
      play("confirm");
    } catch (error) {
      table.fail(title, error);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return { busy: busy || disabled, submit };
}

export function Title() {
  return <h1 className="brand" lang="ja"><ruby>幻想郷闘乱記<rt>げんそうきょう・とうらんき</rt></ruby></h1>;
}

export function Gate() {
  const [name, setName] = useState("");
  const { busy, submit } = useSubmission();
  return <main className="gate">
    <img className="gate-crest" src="/materials/crest.webp" alt="" draggable={false} />
    <Title />
    <form className="gate-form" onSubmit={(e) => {
      e.preventDefault();
      void submit(() => table.createSession(name.trim() || "名無し"), "入席失败");
    }}>
      <input value={name} onChange={(e) => setName(e.target.value)} aria-label="名号" placeholder="名号" pattern="\s*.{0,24}\s*" title="名号最多 24 个字符" autoComplete="nickname" />
      <button type="submit" className="is-primary" disabled={busy}>{busy ? "入席中…" : "入席"}</button>
    </form>
    <small>东方 Project 二次创作</small>
  </main>;
}

export function Lobby({ me, room, online }: { me: Session; room: Room | null; online: boolean }) {
  return <main className={`lobby${room ? "" : " lobby-room-browser"}`}>
    <section className="lobby-block">
      {room ? <WaitingRoom room={room} me={me} online={online} /> : <RoomBrowser me={me} online={online} />}
    </section>
  </main>;
}

const seedHint = "手填种子可复现，牌序和骰子可预测";

function RoomBrowser({ me, online }: { me: Session; online: boolean }) {
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState("create");
  const [mode, setMode] = useState("normal");
  const [abilities, setAbilities] = useState(true);
  const { busy, submit } = useSubmission(!online);
  useEffect(() => {
    if (!online) return;
    let disposed = false;
    let loading = false;
    async function refresh() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const data = await api.listRooms(me.token);
        if (!disposed) {
          setRooms(data.rooms ?? []);
          setFailed(false);
        }
      } catch {
        if (!disposed) setFailed(true);
      } finally { loading = false; }
    }
    void refresh();
    const timer = setInterval(refresh, 5000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [me.token, online]);
  const join = (id: string) => {
    if (id.trim()) void submit(() => table.joinRoom(id), "入席失败");
  };
  return <>
    <div className="lobby-tabs" role="tablist" aria-label="宴席操作" onKeyDown={(e) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      const next = e.key === "Home" ? "create" : e.key === "End" ? "join" : active === "create" ? "join" : "create";
      setActive(next);
      document.getElementById(`tab-${next}`)?.focus();
    }}>
      {["create", "join"].map((tab) => <button key={tab} role="tab" id={`tab-${tab}`} aria-controls={tab}
        aria-selected={active === tab} tabIndex={active === tab ? 0 : -1} onClick={() => setActive(tab)}>
        {tab === "create" ? "开宴" : "入席"}
      </button>)}
    </div>
    <section id="create" role="tabpanel" aria-labelledby="tab-create" hidden={active !== "create"}>
      <form className="form-grid" onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const seed = String(data.get("seed")).trim();
        if (seed && !Number.isSafeInteger(Number(seed))) return table.fail("种子超出整数范围", null);
        void submit(() => table.createRoom({
          name: String(data.get("name")).trim() || "无名之宴", maxPlayers: Number(data.get("count")),
          isPublic: data.has("public"), mode, abilities: data.has("abilities"),
          ...(seed ? { seed: Number(seed) } : {}),
        }), "开宴失败");
      }}>
        <label>宴席之名<input name="name" defaultValue={`${me.name}的宴席`} pattern="\s*.{0,32}\s*" title="宴席名最多 32 个字符" /></label>
        <label>定员<select name="count" defaultValue="8">{[3,4,5,6,7,8].map(n => <option key={n} value={n}>{n} 人</option>)}</select></label>
        <label>难度<select name="mode" value={mode} onChange={e => setMode(e.target.value)}>
          {Object.entries(modes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        <label>种子（可空）<input name="seed" pattern="\s*(-?[0-9]+)?\s*" placeholder="每局随机" inputMode="numeric" autoComplete="off" aria-describedby="seed-hint" /></label>
        <small className="seed-hint" id="seed-hint">{seedHint}</small>
        <label className="is-check"><input name="abilities" type="checkbox" disabled={mode === "basic"} checked={mode !== "basic" && abilities} onChange={e => setAbilities(e.target.checked)} />启用特殊能力</label>
        <label className="is-check"><input name="public" type="checkbox" defaultChecked />公开房间</label>
        <button className="is-primary" disabled={busy}>开宴</button>
      </form>
    </section>
    <section id="join" role="tabpanel" aria-labelledby="tab-join" hidden={active !== "join"}>
      <form className="join-row" onSubmit={(e) => { e.preventDefault(); join(String(new FormData(e.currentTarget).get("room"))); }}>
        <input name="room" aria-label="房间号" placeholder="房间号 r-…" required />
        <button className="is-primary" disabled={busy}>参加</button>
      </form>
      <ul className="room-list" aria-label="公开房间" aria-live="polite">
        {failed ? <li>列表加载失败，稍后重试</li> : !rooms ? <li>正在查找宴席…</li> : !rooms.length ? <li>暂无公开的宴席</li> : rooms.map(r =>
          <li key={r.room_id}><button disabled={busy || r.players.length >= r.max_players} onClick={() => join(r.room_id)}>
            <span><span translate="no">{r.name}<code>{r.room_id}</code></span>{r.seeded && <small className="seed-hint">{seedHint}</small>}</span>
            <small>{modes[r.ruleset.mode as keyof typeof modes] ?? r.ruleset.mode} · {r.players.length}/{r.max_players} 人</small>
            <b>{r.players.length >= r.max_players ? "满席" : "入席"}</b>
          </button></li>)}
      </ul>
    </section>
  </>;
}

function RoomCode({ id }: { id: string }) {
  const [status, setStatus] = useState("复制房号");
  async function copy() {
    try {
      await navigator.clipboard.writeText(id);
      setStatus("已复制");
    } catch {
      setStatus("无法复制");
    }
  }
  return <button type="button" className="room-code" onClick={copy} onBlur={() => setStatus("复制房号")}>
    <code>{id}</code><span aria-live="polite">{status}</span>
  </button>;
}

function WaitingRoom({ room, me, online }: { room: Room; me: Session; online: boolean }) {
  const { busy, submit } = useSubmission(!online);
  const mine = room.players.find(p => p.player_id === me.player_id);
  const host = room.host_player_id === me.player_id;
  const ready = room.players.length >= 3 && room.players.every(p => p.ready);
  const bots = room.players.filter(p => p.bot).length;
  const open = room.max_players - room.players.length;
  const change = (count: number) => void submit(() => table.setBots(count), "调整电脑席位失败");
  return <>
    <h2 className="room-head"><span translate="no">{room.name}</span> <RoomCode key={room.room_id} id={room.room_id} /></h2>
    <p className="room-meta">{modes[room.ruleset.mode as keyof typeof modes]}{room.ruleset.abilities ? " · 特殊能力" : ""}　{room.players.length}/{room.max_players} 人</p>
    {room.seeded && <small className="seed-hint">{seedHint}</small>}
    <ol className="seat-list">
      {room.players.toSorted((a,b) => a.seat - b.seat).map(p => <li key={`${p.player_id}:${p.seat}`} className={`${p.ready ? "is-ready" : ""}${p.bot ? " is-bot" : ""}`}>
        <b>{p.seat + 1}</b><span className="seat-name" translate="no">{p.name}</span>
        <small>{p.player_id === room.host_player_id && "房主 "}{p.player_id === me.player_id && "我"}</small>
        <span>{p.bot ? "电脑" : p.online ? "在线" : "离线"}</span>
        <span>{p.ready ? "已准备" : "未准备"}</span>
      </li>)}
    </ol>
    {host && <div className="bot-controls">
      <button disabled={busy || !bots} onClick={() => change(bots - 1)}>移除电脑</button>
      <button disabled={busy || !open} onClick={() => change(bots + 1)}>添加电脑</button>
      <button disabled={busy || !open} onClick={() => change(bots + open)}>补满房间</button>
    </div>}
    <p className="room-meta">{ready ? host ? "全员已准备" : "等待房主开局" : "至少 3 人，全员准备"}</p>
    <div className="room-actions">
      <button disabled={busy} onClick={() => void submit(() => table.leaveRoom(), "离席失败")}>离席</button>
      <button disabled={busy || !mine} className={!mine?.ready ? "is-primary" : ""} onClick={() => void submit(() => table.setReady(!mine?.ready), "准备失败")}>{mine?.ready ? "取消准备" : "准备"}</button>
      {host && <button disabled={busy || !ready} className={ready ? "is-primary" : ""} onClick={() => void submit(() => table.start(), "开局失败")}>开始对局</button>}
    </div>
  </>;
}
