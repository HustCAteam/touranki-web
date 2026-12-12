import { useMemo, useRef, useState } from "react";
import { AnimatedNumber } from "./animated-number.tsx";
import { CardFace, ReviewedText, cardFallback, cardImage, sceneImage, tip } from "./assets.tsx";
import { PLACE_EFFECT, cardCopy, roleAbilityTip, roleCopy } from "./glossary.ts";
import { placeDropId, playerDropId, useDrag } from "./drag.tsx";
import { campAccent, cardAccent, placeAccent } from "./themes.ts";
import { PLACE_STYLE, campLabel } from "./types.ts";
import type { PlaceState, PlayerState, RoleCard, RoleBrief } from "./types.ts";
import type { ObjectAction } from "./actions.tsx";

export function placeInfo(place: PlaceState) {
  return tip({ title: place.name, kicker: `骰子合计 ${place.numbers.join("、")} 时移动到这里`,
    summary: PLACE_EFFECT[place.place], detail: "连线两端属于同一区域。", detailLabel: "场所行动",
    image: sceneImage(place.place) ?? undefined, color: placeAccent(place.place), layout: "scene" });
}

/** A pointer on an object with several legal actions never silently chooses the first. */
export function Choice({ actions, onAction, children, name }: {
  actions: ObjectAction[]; onAction: (object: ObjectAction) => void;
  children: (activate: () => void) => React.ReactNode; name: string;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLElement | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  function activate() {
    if (actions.length === 1) { onAction(actions[0]!); return; }
    if (!actions.length) return;
    trigger.current = document.activeElement as HTMLElement;
    setOpen(!open);
  }
  return <>{children(activate)}{open && actions.length > 1 && (
    <div className="object-choices" role="group" aria-label={name} ref={menu}
      onKeyDown={e => { if (e.key === "Escape") { setOpen(false); trigger.current?.focus(); } }}
      onBlur={e => { if (!menu.current?.contains(e.relatedTarget)) setOpen(false); }}>
      {actions.map((item, index) => <button key={index} autoFocus={!index} onClick={() => { setOpen(false); onAction(item); }}>{item.label}</button>)}
    </div>
  )}</>;
}

export function playerMark(active: boolean, drop: boolean, self: boolean, choices: readonly ObjectAction[], spell: boolean): keyof typeof marks | null {
  if (!active) return null;
  if (drop) return spell ? "施术" : self ? "接收" : "交付";
  if (choices[0]?.visual === "ability") return "施术";
  return choices.length === 1 && choices[0]?.action.type === "attack" ? "攻击" : "选择";
}

const marks = {
  "施术": "M16 1 20 11 31 16 20 21 16 31 12 21 1 16 12 11ZM16 8 13 13 7 16 13 19 16 24 19 19 25 16 19 13ZM16 13 19 16 16 19 13 16Z",
  "攻击": "M16 0 19 10 16 8 13 10ZM32 16 22 19 24 16 22 13ZM16 32 13 22 16 24 19 22ZM0 16 10 13 8 16 10 19ZM16 11 21 16 16 21 11 16Z",
  "选择": "M16 3 28 16 16 29 4 16ZM16 8 9 16 16 24 23 16ZM16 12 20 16 16 20 12 16Z",
  "不夺取": "M4 14H28V18H4Z",
  "移动": "M16 2 25 25 16 20 7 25ZM16 9 16 17 21 20Z",
  "抽牌": "M6 9 11 9 11 22 21 22 21 26 6 26ZM13 5 26 5 26 20 13 20ZM19.5 8 16 12.5 19.5 17 23 12.5Z",
  "交付": "M3 7H29V25H3ZM4 9 16 20 28 9 16 16Z",
  "接收": "M14 4H18V14L24 10 16 21 8 10 14 14ZM5 19H8V24H24V19H27V27H5Z",
};

export function ActionMark({ label }: { label: keyof typeof marks }) {
  return <b className="action-mark" data-mark={label} aria-hidden="true">
    <svg viewBox="0 0 32 32" fill="currentColor" fillRule="evenodd">
      {label === "攻击" && <circle cx="16" cy="16" r="11" fill="none" stroke="currentColor" strokeWidth="1.8" />}
      <path d={marks[label]} />
    </svg>
    <span>{label}</span>
  </b>;
}

export function PlaceSpot({ place, occupants, current, me, turn, actions, playerActions, onAction, onDrop, onInspect, moving }: {
  place: PlaceState; occupants: PlayerState[]; current: boolean; me: string; turn: string; actions: ObjectAction[];
  playerActions: ReadonlyMap<string, ObjectAction[]>; onAction: (object: ObjectAction) => void;
  onDrop: (id: string) => void; onInspect: (id: string) => void; moving: string;
}) {
  const drag = useDrag();
  const id = placeDropId(place.slot);
  const drop = drag?.payload.actions.has(id);
  const legal = Boolean(drop || (!drag && actions.length));
  const spell = drop ? drag?.payload.visual === "spell" : actions[0]?.visual === "ability";
  const decline = !drop && actions.length === 1 && actions[0]!.action.type === "area" && actions[0]!.action.place === "magic_forest";
  const info = placeInfo(place);
  return <div className={`board-place${current ? " is-current" : ""}${moving && occupants.some(p => p.id === moving) ? " is-arriving" : ""}`} data-slot={place.slot}>
    <Choice name={place.name} actions={actions} onAction={onAction}>{activate =>
      <button type="button" className={`place-card place-${place.place}${legal ? " is-targetable" : ""}`}
        data-drop={id} data-tip-open={!legal ? "" : undefined} aria-label={!legal ? `查看${place.name}` : decline ? "不夺取装备" : `选择${place.name}`}
        onClick={drop ? () => onDrop(id) : legal ? activate : undefined} {...info}>
        <img src={`/materials/icon_${place.place}.webp`} alt="" draggable={false} onError={cardFallback} />
        {legal && <ActionMark label={spell ? "施术" : decline ? "不夺取" : drop || actions[0]?.action.type === "move" ? "移动" : "选择"} />}
        <span className="place-title"><ruby>{place.name}<rt>{PLACE_STYLE[place.place]?.kana}</rt></ruby>
          <b aria-label={`到达点数：${place.numbers.join("、")}`}>{place.numbers.join("·")}</b>
        </span>
      </button>}
    </Choice>
    {legal && <button className="tip-info place-info" data-tip-open aria-haspopup="dialog" aria-label={`${place.name}说明`} {...info}>i</button>}
    <div className={`occupants${occupants.length > 2 ? " is-crowded" : ""}${occupants.length > 5 ? " is-packed" : ""}`}>
      {occupants.map(player => {
        const key = playerDropId(player.id);
        const target = drag?.payload.actions.has(key);
        const choices = playerActions.get(player.id) ?? [];
        const active = target || (!drag && choices.length > 0);
        const mark = playerMark(active, !!target, player.id === me, choices, drag?.payload.visual === "spell");
        return <Choice key={player.id} actions={choices} name={player.name} onAction={onAction}>{activate =>
          <button className={`player-piece${active ? " is-targetable" : ""}${player.id === turn ? " is-turn" : ""}`}
            data-player-id={player.id} data-drop={key} aria-label={`${player.seat+1} 号 ${player.name}，${mark ? target ? mark : choices[0]?.label ?? mark : "查看"}`}
            onClick={target ? () => onDrop(key) : active ? activate : () => onInspect(player.id)}>
            <i className="seat-badge" data-seat={player.seat}>{player.seat + 1}</i><span translate="no">{player.id === me ? "你" : player.name}</span>
            {mark && <ActionMark label={mark} />}
          </button>}
        </Choice>;
      })}
    </div>
  </div>;
}

export function Portrait({ role, bust = false }: { role: RoleBrief | null; bust?: boolean }) {
  const src = role ? `/portraits/${role.id}${bust ? "-bust" : ""}.webp` : "/materials/kitsune.webp";
  const label = role?.name ?? "身份未公开";
  return <span className={`player-card-media${role ? bust ? " is-bust" : " is-portrait" : " is-anonymous"}`} data-role={role?.id}>
    <img key={src} src={src} alt={label} draggable={false} onError={cardFallback} />
    <span aria-hidden="true">{label}</span>
  </span>;
}

// 本人野次马的胜利条件会因换邻、局人数或调整规则而变化。公开简报和图鉴仍用原卡。
function useTableRoleCopy(role: RoleCard | RoleBrief | null) {
  const copy = role ? roleCopy(role.id) : undefined;
  const dynamic = role?.id === "eirin" || role?.id === "kaguya" || role?.id === "komachi";
  const win = dynamic && "win_condition" in role ? role.win_condition : undefined;
  return useMemo(() => {
    if (!copy || !win || win === copy.winCondition) return copy;
    const lines = copy.lines.slice();
    lines[0] = [{ text: "【本局胜利条件】", tone: "plain" }, { text: win, tone: "value" }];
    return { ...copy, winCondition: win, lines };
  }, [copy, win]);
}

export function RoleCardView({ role, hidden, owner }: { role: RoleCard | RoleBrief | null; hidden: boolean; owner: string }) {
  const reviewed = useTableRoleCopy(hidden ? null : role);
  if (!role || hidden) return <div className="role-card role-card-view is-sealed" aria-label={`${owner} · 身份未公开`}><Portrait role={null} /></div>;
  const name = reviewed?.name ?? role.name;
  const hp = reviewed?.hp ?? ("hp" in role ? role.hp : undefined);
  return <figure className={`role-card role-card-view camp-${role.camp} has-face`}>
    <CardFace id={role.id} alt={`${name} 的完整角色卡`} />
    <figcaption>
      <span className="camp-tag">{campLabel(role.camp)}</span>
      <span className="role-name">{reviewed ? <ReviewedText lines={[reviewed.nameRuns]} /> : name}</span>
      {hp !== undefined && <span className="role-hp">体力 {hp}</span>}
    </figcaption>
    {reviewed ? <ReviewedText lines={reviewed.lines} className="role-reviewed-intro" /> : "win_condition" in role && <p>{role.win_condition}</p>}
  </figure>;
}

export function PlayerSeal({ player, isTurn, isMe, privateRole, onDragStart, onReveal, onActivate, label, mark }: {
  player: PlayerState; isTurn: boolean; isMe: boolean; privateRole: RoleCard | null;
  onDragStart?: ((event: React.PointerEvent) => void) | undefined; onReveal?: (() => void) | undefined;
  onActivate: (event: React.MouseEvent) => void; label: string; mark: keyof typeof marks | null;
}) {
  const role = player.revealed ? player.role : null;
  const readable = isMe && privateRole ? privateRole : role;
  const reviewed = useTableRoleCopy(readable);
  const hp = player.hp ?? privateRole?.hp;
  const remaining = hp === undefined ? null : Math.max(0, hp - player.damage);
  const stats = `${remaining === null ? "" : `体力 ${remaining}/${hp}，`}受伤 ${player.damage}`;
  return <button className={`player-seal ${role ? "is-revealed" : "is-hidden"}${isMe ? " is-me" : ""}`}
    data-drop={playerDropId(player.id)} aria-current={isTurn ? "step" : undefined}
    aria-label={`${player.seat+1} 号 ${player.name}，${role?.name ?? "身份未公开"}，${stats}，${isTurn ? "行动中，" : ""}${label}`}
    aria-description={onReveal ? "双击或按回车公开身份" : undefined}
    onPointerDown={onDragStart} onClick={onActivate} onDoubleClick={onReveal}
    onKeyDown={e => { if (onReveal && e.key === "Enter") { e.preventDefault(); if (!e.repeat) onReveal(); } }}
    {...tip({ title: reviewed?.name ?? readable?.name ?? player.name,
      kicker: readable ? `${campLabel(readable.camp)} · ${player.name}${!role ? " · 仅自己可见" : ""}` : "身份未公开",
      summary: `${stats}${player.attack_immune_until_move ? " · 攻击免疫" : ""}`,
      detail: !reviewed && readable ? roleAbilityTip(readable.id) : undefined,
      titleRuns: reviewed?.nameRuns, reviewLines: reviewed?.lines, image: cardImage(readable?.id) ?? undefined,
      color: campAccent(readable?.camp), layout: "card" })}>
    <Portrait role={readable} bust={isMe} />
    {isTurn && <span aria-hidden="true" className="turn-mark">行动中</span>}
    {mark && <ActionMark label={mark} />}
    {!isMe && <span className="seat-copy">
      <span className="player-card-name"><i className="seat-badge" data-seat={player.seat}>{player.seat+1}</i><strong translate="no">{player.name}</strong></span>
      <span className="player-vitals">
        <span className="player-damage">伤 <b><AnimatedNumber value={player.damage} increaseIsGood={false} /></b></span>
        {remaining !== null && <span className="player-health"><b><AnimatedNumber value={remaining} /></b>/{hp}</span>}
      </span>
      {(!player.alive || player.is_judge || player.attack_immune_until_move) && <small>{!player.alive ? "退场" : [player.is_judge && "审判", player.attack_immune_until_move && "防护"].filter(Boolean).join(" · ")}</small>}
    </span>}
  </button>;
}

function equipmentTip(id: string, label: string) {
  const reviewed = cardCopy(id);
  return tip({ title: label, kicker: "装备", titleRuns: reviewed?.nameRuns, reviewLines: reviewed?.lines,
    image: cardImage(id) ?? undefined, color: cardAccent(id) });
}

// An option previews the card, but is not a physical source or destination for the transfer animation.
export function EquipmentOption({ card, holder, label, onChoose }: {
  card: string; holder: PlayerState | undefined; label: string; onChoose: () => void;
}) {
  return <button type="button" className="equipment-option" onClick={onChoose} {...equipmentTip(card, label)}>
    <CardFace id={card} alt="" />
    <span>
      {holder && <small><i className="seat-badge" data-seat={holder.seat}>{holder.seat + 1}</i>
        <span translate="no">{holder.name}</span></small>}
      <strong>{label}</strong>
    </span>
  </button>;
}

export function EquipmentCard({ id, label, tilt, owner, droppable, onDropTap, onDragStart, onActivate }: {
  id: string; label: string; tilt?: number | undefined; owner?: string | undefined; droppable?: boolean | undefined;
  onDropTap?: (() => void) | undefined; onDragStart?: ((event: React.PointerEvent) => void) | undefined;
  onActivate?: (() => void) | undefined;
}) {
  const inspect = !droppable && !onDragStart && !onActivate;
  return <button type="button" style={{ "--tilt": `${tilt ?? 0}deg` } as React.CSSProperties}
    data-equipment-card={id} data-card-owner={owner} data-tip-open={inspect ? "" : undefined}
    aria-haspopup={inspect ? "dialog" : undefined} aria-label={label}
    {...equipmentTip(id, label)}
    className={`equip-card${droppable ? " is-droppable" : ""}${onDragStart ? " is-draggable" : ""}`}
    onPointerDown={onDragStart} onClick={e => { if (droppable) onDropTap?.(); else if (!onDragStart || !e.detail) onActivate?.(); }}>
    <CardFace id={id} alt={label}>{label}</CardFace>
  </button>;
}
