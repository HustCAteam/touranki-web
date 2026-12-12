import { useLayoutEffect, useRef } from "react";
import { CardFace } from "./assets.tsx";
import { Portrait } from "./cards.tsx";
import { roleCopy } from "./glossary.ts";
import { campLabel } from "./types.ts";
import type { Room, State } from "./types.ts";
import "./settlement.css";

const reasons: Record<string,string> = {
  boss_all_dead: "BOSS 方全灭，自机阵营获胜。",
  jiki_all_dead: "自机方全灭，BOSS 阵营获胜。",
  yajiuma_deaths: "第三名野次马退场，BOSS 阵营获胜。",
  yajiuma_win: "野次马达成个人胜利条件，其他满足条件的玩家一同获胜。",
};

export function SettlementOverlay({ room, state, onClose, onLeave, leaving }: {
  room: Room | null; state: State | null; onClose: () => void; onLeave: () => void; leaving: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  const result = state?.result;
  const concession = room?.result;
  const roster = state?.players.length ? state.players : room?.players.map(p => ({id:p.player_id, name:p.name, seat:p.seat, role:null})) ?? [];
  const conceder = roster.find(p => p.id === concession?.conceder)?.name ?? "玩家";
  const reason = result ? reasons[result.reason] ?? result.reason : `${conceder}${concession?.cause === "timeout" ? "超时认输" : "离线认输"}，对局结束。`;
  return <dialog ref={dialog} className="settlement-layer" aria-labelledby="settlement-title" onCancel={onClose}>
    <header><h2 id="settlement-title">勝負已定</h2><p>{reason}</p></header>
    <ol className="settlement-roster" aria-label="全员身份与胜负">
      {roster.map((player,i) => {
        const winner = result?.winners.find(w => w.player === player.id);
        const camp = player.role?.camp ?? winner?.camp;
        const name = player.role && (roleCopy(player.role.id)?.name ?? player.role.name);
        const conceded = player.id === concession?.conceder;
        return <li key={player.id} className={`settlement-winner${winner ? " is-winner" : ""}${conceded ? " is-conceder" : ""}`}>
          <div className="settlement-card" style={{"--delay":`${i*85}ms`} as React.CSSProperties}>
            {player.role ? <span className="settlement-role-front"><CardFace id={player.role.id} alt={`${name}角色卡`} /></span> : <Portrait role={null} />}
          </div>
          <strong translate="no">{player.seat+1} · {player.name}</strong>
          <span>{name ?? "身份未公开"}</span>
          <small>{camp && campLabel(camp)}{winner && " · 胜者"}{conceded && " · 认输"}</small>
        </li>;
      })}
    </ol>
    <footer><button className="is-ghost" onClick={onClose}>查看终局牌桌</button>
      <button className="is-primary" disabled={leaving} onClick={onLeave}>返回大厅</button></footer>
  </dialog>;
}
