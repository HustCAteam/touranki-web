// 牌面视觉：场所卡、身份卡、装备卡、命莲寺卡与玩家棋子。
//
// 注意事项：卡面文字与卡牌身份都来自服务端；有实物卡面（resources 里的扫描件转出的
// public/cards/<id>.webp）就直接用图，没有（例如六张场所卡）才用排版版式。

import { CardFace, artFallback, cardImage, sceneImage, tip } from "./assets.tsx";
import { GLOSSARY, PLACE_EFFECT } from "./glossary.ts";
import { playerDropId } from "./drag.tsx";
import { PLACE_STYLE, campLabel } from "./types.ts";
import type { PlaceState, PlayerState, RoleCard } from "./types.ts";

const KANJI_DIGITS = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

export function kanjiNumber(value: number): string {
  return KANJI_DIGITS[value] ?? String(value);
}

export function PlaceCard({
  place,
  occupants,
  current,
  droppable,
  onDropTap,
  onPick,
  pickable,
}: {
  place: PlaceState;
  occupants: PlayerState[];
  current?: boolean | undefined;
  droppable?: boolean | undefined;
  onDropTap?: (() => void) | undefined;
  pickable?: boolean | undefined;
  onPick?: (() => void) | undefined;
}) {
  const style = PLACE_STYLE[place.place] ?? { kana: "", art: 0 };
  return (
    <article
      {...tip(`${place.name}｜${GLOSSARY.dice} 场所行动：${PLACE_EFFECT[place.place] ?? "—"}`)}
      className={[
        "place-card",
        current ? "is-current" : "",
        pickable ? "is-pickable" : "",
        droppable ? "is-droppable" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-drop={placeDropKey(place)}
      onClick={() => {
        if (droppable && onDropTap) onDropTap();
        else if (pickable && onPick) onPick();
      }}
      role={pickable || droppable ? "button" : undefined}
    >
      <div className="place-scene">
        <img src={sceneImage(place.place) ?? ""} alt="" draggable={false} loading="lazy" />
      </div>
      <header className="place-head">
        <h3 className="place-title">
          <ruby>
            {place.name}
            <rt>{style.kana}</rt>
          </ruby>
        </h3>
        <div className="place-dice">
          {place.numbers.map((number) => (
            <span className="die" key={number} {...tip(`骰目 ${number}：${GLOSSARY.dice}`)}>
              {kanjiNumber(number)}
            </span>
          ))}
        </div>
      </header>
      <p className="place-effect">{PLACE_EFFECT[place.place] ?? ""}</p>
      <ul className="occupants">
        {occupants.map((player) => (
          <li key={player.id} className={player.alive ? "" : "is-fallen"}>
            <span className="seal-mark" aria-hidden="true">
              {player.name.slice(0, 1)}
            </span>
            {player.name}
            <span className="occupant-hp">
              {player.damage}
              {player.hp === undefined ? "" : `/${player.hp}`}
            </span>
          </li>
        ))}
        {occupants.length === 0 && <li className="is-empty">——</li>}
      </ul>
    </article>
  );
}

function placeDropKey(place: PlaceState): string {
  return `place:${place.slot}`;
}

export function RoleCardView({
  role,
  hidden,
  owner,
}: {
  role: RoleCard | null;
  hidden: boolean;
  owner: string;
}) {
  if (!role || hidden) {
    return (
      <div className="role-card is-sealed">
        <span className="role-seal">封</span>
        <p className="role-hidden">身份未明</p>
        <p className="role-hint">{owner} 尚未公开角色卡</p>
      </div>
    );
  }
  return (
    <figure
      className={`role-card camp-${role.camp} has-face`}
      {...tip(`${role.name}（${campLabel(role.camp)}）体力 ${role.hp}｜胜利条件：${role.win_condition}`)}
    >
      <CardFace id={role.id} alt={`${role.name} 的角色卡`} />
      <figcaption>
        <span className="camp-tag">{campLabel(role.camp)}</span>
        <span className="role-name">{role.name}</span>
        <span className="role-hp">体力 {role.hp}</span>
      </figcaption>
    </figure>
  );
}

export function PlayerSeal({
  player,
  isTurn,
  isMe,
  droppable,
  onDropTap,
  onDragStart,
}: {
  player: PlayerState;
  isTurn?: boolean | undefined;
  isMe?: boolean | undefined;
  droppable?: boolean | undefined;
  onDropTap?: (() => void) | undefined;
  onDragStart?: ((event: React.PointerEvent) => void) | undefined;
}) {
  return (
    <button
      type="button"
      onPointerDown={onDragStart}
      className={[
        "player-seal",
        player.alive ? "" : "is-fallen",
        isTurn ? "is-turn" : "",
        isMe ? "is-me" : "",
        droppable ? "is-droppable" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-drop={playerDropId(player.id)}
      onClick={droppable && onDropTap ? onDropTap : undefined}
    >
      <span className="seal-face" aria-hidden="true">
        {player.name.slice(0, 1)}
      </span>
      <span className="seal-body">
        <span className="seal-name">
          {player.name}
          {isMe ? "（自分）" : ""}
        </span>
        <span className="seal-meta" {...tip(GLOSSARY.damage)}>
          伤害 {player.damage}
          {player.hp === undefined ? "" : `/${player.hp}`}
          {player.is_judge ? " · 審判" : ""}
        </span>
      </span>
      {onDragStart ? <span className="seal-hint">拖我</span> : null}
    </button>
  );
}

export function EquipmentCard({
  id,
  label,
  tilt = 0,
  droppable,
  onDropTap,
  onDragStart,
}: {
  id: string;
  label: string;
  tilt?: number | undefined;
  droppable?: boolean | undefined;
  onDropTap?: (() => void) | undefined;
  onDragStart?: ((event: React.PointerEvent) => void) | undefined;
}) {
  const image = cardImage(id);
  return (
    <figure
      style={{ ["--tilt" as string]: `${tilt}deg` }}
      {...tip(label)}
      className={`equip-card${droppable ? " is-droppable" : ""}${
        onDragStart ? " is-draggable" : ""
      }`}
      onPointerDown={onDragStart}
    >
      {image ? (
        <img
          src={image}
          alt={label}
          onError={(event) => artFallback(event, id)}
          draggable={false}
          loading="lazy"
          decoding="async"
        />
      ) : (
        <span className="equip-text">{label}</span>
      )}
      <figcaption>{label}</figcaption>
    </figure>
  );
}
