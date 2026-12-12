import { useLayoutEffect, useRef } from "react";
import { tip } from "./assets.tsx";
import { EquipmentCard, RoleCardView } from "./cards.tsx";
import { abilityStateClass, abilityStateText } from "./format.ts";
import { GLOSSARY, abilityName, abilityTip } from "./glossary.ts";
import { KleinMemoryCard, visibleKleinMemory } from "./klein-memory.tsx";
import type { Private, State } from "./types.ts";
import "./player-inspector.css";

export function PlayerInspector({ state, priv, me, targetId, labelOf, onClose }: {
  state: State;
  priv: Private | null;
  me: string;
  targetId: string;
  labelOf: (id: string) => string;
  onClose: () => void;
}) {
  const drawer = useRef<HTMLDialogElement>(null);
  const player = state.players.find((entry) => entry.id === targetId);
  useLayoutEffect(() => {
    const dialog = drawer.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [player?.id]);
  if (!player) return null;

  const own = player.id === me ? priv : null;
  const role = own?.role_card ?? (player.revealed ? player.role : null);
  const place = state.board.places.find((entry) => entry.slot === player.slot);
  const memory = own?.klein_memory && visibleKleinMemory(own.klein_memory, own.hand ?? []);
  return (
    <dialog ref={drawer} className="player-drawer is-open" aria-label={`${player.name}的角色详情`} onCancel={onClose}>
      <section className="inspector">
        <header className="inspector-head">
          <div>
            <h2 translate="no">{player.name}</h2>
            <span>
              {player.id === me && "自己 · "}
              {!player.alive && "已退场 · "}
              {player.revealed ? "身份已公开" : "身份未公开"}
            </span>
          </div>
          <button type="button" className="inspector-close" onClick={onClose} aria-label="关闭角色卡">×</button>
        </header>
        <div className="inspector-body" tabIndex={0} role="region" aria-label="角色与装备">
          <dl className="inspector-facts">
            <div><dt>所在</dt><dd>{place?.name ?? "未落位"}</dd></div>
            <div>
              <dt>伤害</dt>
              <dd>{player.damage}</dd>
              <dd>
                <button type="button" className="tip-info" aria-label="伤害说明" aria-haspopup="dialog"
                  data-tip-open {...tip({ title: "伤害", summary: GLOSSARY.damage })}>i</button>
              </dd>
            </div>
            {player.is_judge && <div><dt>标记</dt><dd>审判</dd></div>}
            {player.attack_immune_until_move && <div><dt>防护</dt><dd>下次移动前免疫攻击伤害</dd></div>}
          </dl>
          <div className="inspector-role">
            <RoleCardView role={role} hidden={!role} owner={player.name} />
          </div>
          {own?.abilities && own.abilities.length > 0 && (
            <section>
              <h3>能力</h3>
              <ul className="ability-list">
                {own.abilities.map((ability) => {
                  const name = abilityName(ability.id);
                  const stateText = abilityStateText(ability);
                  return (
                    <li key={ability.id} className={abilityStateClass(ability)}>
                      <button type="button" data-tip-open aria-haspopup="dialog" {...tip({
                        title: name, kicker: stateText, summary: abilityTip(ability.id),
                      })}>
                        <span>{name}</span>
                        <span className="ability-state">{stateText}</span>
                        <span aria-hidden="true" className="tip-info">i</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {player.equipment.length > 0 && (
            <section className="inspector-equipment">
              <h3>装备</h3>
              <div className="inspector-card-row">
                {player.equipment.map((id, index) => (
                  <EquipmentCard key={`${id}-${index}`} id={id} label={labelOf(id)} tilt={0} />
                ))}
              </div>
            </section>
          )}
          {memory && memory.length > 0 && (
            <section className="klein-memory">
              <h3>命莲寺记录</h3>
              <div className="inspector-card-row">
                {memory.map((entry, index) => (
                  <KleinMemoryCard
                    className="inspector-record-card"
                    key={`${entry.seq}-${index}`}
                    entry={entry}
                    players={state.players}
                    labelOf={labelOf}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      </section>
      <button type="button" className="drawer-scrim" onClick={onClose} aria-label="收起详情" tabIndex={-1} />
    </dialog>
  );
}
