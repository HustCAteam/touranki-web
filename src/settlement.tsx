import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Portrait } from "./cards.tsx";
import { MODE_LABEL, roleCopy } from "./glossary.ts";
import { useExitMotion } from "./panel-motion.ts";
import type { TableSnapshot } from "./store.ts";
import { campLabel, type PlayerState } from "./types.ts";
import "./settlement.css";

const reasons: Record<string, { title: string; text: string }> = {
  boss_all_dead: { title: "自机胜利", text: "BOSS 方全灭，自机阵营获胜。" },
  jiki_all_dead: { title: "BOSS 胜利", text: "自机方全灭，BOSS 阵营获胜。" },
  yajiuma_deaths: { title: "BOSS 胜利", text: "第三名野次马退场，BOSS 阵营获胜。" },
  yajiuma_win: { title: "野次马胜利", text: "达成个人胜利条件的野次马获胜。" },
  no_survivors: { title: "无人胜出", text: "全员退场，没有玩家达成胜利条件。" },
};

type FinalView = Pick<TableSnapshot, "room" | "state" | "totals">;
type Seat = Pick<PlayerState, "id" | "seat" | "name" | "role"> & Partial<PlayerState>;
const metrics = { turns: "行动回合", dealt: "造成伤害", taken: "累计承伤", defeats: "击退人数" } as const;
const columns = Object.keys(metrics) as (keyof typeof metrics)[];

function identity(player: Seat) {
  const role = player.role;
  return role ? roleCopy(role.id)?.name ?? role.name : "身份未公开";
}

function Winners({ players }: { players: Seat[] }) {
  return <ol className="victors" aria-label="获胜者" data-count={players.length}
    style={{ "--winners": players.length } as CSSProperties}>
    {players.map((player, i) => <li key={player.id} style={{ "--order": i } as CSSProperties}>
      <div className="victor-art" aria-hidden="true">
        {player.role && <Portrait role={player.role} bust />}
      </div>
      <h3>{identity(player)}</h3>
      <div className="victor-player"><i className="seat-badge" data-seat={player.seat}>{player.seat + 1}</i><bdi translate="no">{player.name}</bdi></div>
    </li>)}
  </ol>;
}

function MatchReport({ state, room, totals, roster }: FinalView & { roster: Seat[] }) {
  const mode = state?.mode ?? room?.ruleset.mode;
  const seconds = room?.started_at && room.finished_at
    ? Math.floor((Date.parse(room.finished_at) - Date.parse(room.started_at)) / 1000) : null;
  return <section className="match-report">
    <header className="final-heading">
      <h2 id="settlement-title">本局战绩</h2>
      <div className="match-summary">
        {mode && <span>{MODE_LABEL[mode]}模式</span>}
        {state && <span>第 {state.round} 回合</span>}
        <span>{roster.length} 人参战</span>
        {seconds !== null && <span>用时 {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>}
      </div>
    </header>
    <div className="battle-ledger" tabIndex={0} aria-label="战绩明细" role="region">
      <div className="ledger-row ledger-head" aria-hidden="true">
        <span>席位与名号</span><span>身份</span>
        {columns.map(key => <span key={key}>{metrics[key]}</span>)}
        <span>终局状态</span><span>战果</span>
      </div>
      <ol aria-label="全员身份与胜负">
        {roster.map(player => {
          const winner = state?.result?.winners.find(w => w.player === player.id);
          const conceded = player.id === room?.result?.conceder;
          const camp = player.role?.camp ?? winner?.camp;
          const place = state?.board.places.find(p => p.slot === player.slot)?.name;
          const score = totals?.get(player.id);
          const status = player.alive === undefined ? "—" : player.is_judge ? "审判员" : player.alive ? "在场" : "已退场";
          return <li className="ledger-row" key={player.id} data-won={!!winner || undefined} data-conceded={conceded || undefined}>
            <div className="ledger-name"><i className="seat-badge" data-seat={player.seat}>{player.seat + 1}</i><bdi translate="no">{player.name}</bdi></div>
            <div className="ledger-role">{identity(player)}<small data-camp={camp}>{campLabel(camp)}</small></div>
            {columns.map(key => <div key={key} className="ledger-stat"><span className="sr-only">{metrics[key]}</span>{score?.[key] ?? "—"}</div>)}
            <div className="ledger-state">{status}{player.hp !== undefined && player.damage !== undefined &&
              <span> {Math.max(0, player.hp - player.damage)}/{player.hp}</span>}<small>{place}</small></div>
            <strong className="ledger-result">{winner ? "胜者" : conceded ? "认输" : state?.result ? "未胜" : "—"}</strong>
          </li>;
        })}
      </ol>
    </div>
    <p className="ledger-note">{totals ? "造成伤害与击退不计自身。累计承伤不扣除回复。" : "完整对局记录尚未收到，累计战绩暂不可用。"}</p>
  </section>;
}

export function SettlementOverlay({ room, state, totals, onClose, onLeave, leaving }: FinalView & {
  onClose: () => void; onLeave: () => void; leaving: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [report, setReport] = useState(false);
  const [closing, setClosing] = useState(false);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  useExitMotion(dialog, closing, onClose);

  const result = state?.result;
  const concession = room?.result;
  const roster: Seat[] = state?.players.length ? state.players : room?.players.map(p => ({id:p.player_id, name:p.name, seat:p.seat, role:null})) ?? [];
  const winners = roster.filter(player => result?.winners.some(w => w.player === player.id));
  const verdict = result && reasons[result.reason];
  const conceder = roster.find(p => p.id === concession?.conceder);
  function back() {
    if (report) setReport(false);
    else setClosing(true);
  }
  return <dialog ref={dialog} className="settlement-layer" aria-labelledby="settlement-title"
    data-report={report || undefined} data-closing={closing || undefined}
    onKeyDown={event => {
      // A repeated browser close request can be non-cancellable. Escape navigates one view at a time.
      if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
      event.preventDefault();
      if (!event.repeat) back();
    }}
    onCancel={event => { event.preventDefault(); back(); }}
    onClose={event => { if (!event.currentTarget.open) onClose(); }}>
    {report ? <MatchReport room={room} state={state} totals={totals} roster={roster} /> :
      <section className="victory-scene">
        <header className="final-heading">
          <h2 id="settlement-title">{verdict?.title ?? "对局结束"}</h2>
          <p>{result ? verdict?.text ?? result.reason : <><bdi translate="no">{conceder?.name ?? "玩家"}</bdi>{concession?.cause === "timeout" ? "超时认输" : "离线认输"}，对局结束。</>}</p>
        </header>
        {winners.length > 0 ? <Winners players={winners} /> : !result && <p className="no-verdict">本局未判胜负</p>}
      </section>}
    <footer inert={closing}>
      <button onClick={() => setClosing(true)}>查看终局牌桌</button>
      <button className="is-primary" onClick={() => setReport(!report)}>{report ? "返回结算" : "本局战绩"}</button>
      <button disabled={leaving} onClick={onLeave}>返回大厅</button>
    </footer>
  </dialog>;
}
