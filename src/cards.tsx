// 牌面视觉：场所卡、身份卡、玩家棋子、装备卡。
//
// 注意事项：卡面文字一律来自服务端（场所名、角色名与胜利条件、装备文本），这里只负责排版，
// 不发明也不改写规则文案。

import { Landscape } from "./art.tsx";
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
  pickable,
  onPick,
}: {
  place: PlaceState;
  occupants: PlayerState[];
  current?: boolean | undefined;
  pickable?: boolean | undefined;
  onPick?: (() => void) | undefined;
}) {
  const style = PLACE_STYLE[place.place] ?? { kana: "", art: 0 };
  return (
    <article
      className={[
        "place-card",
        current ? "is-current" : "",
        pickable ? "is-pickable" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      onClick={pickable ? onPick : undefined}
      role={pickable ? "button" : undefined}
    >
      <div className="place-art">
        <Landscape variant={style.art} />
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
            <span className="die" key={number} title={`骰目 ${number}`}>
              {kanjiNumber(number)}
            </span>
          ))}
        </div>
      </header>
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
    <div className={`role-card camp-${role.camp}`}>
      <div className="role-head">
        <span className="camp-tag">{campLabel(role.camp)}</span>
        <span className="role-hp">
          体力 <strong>{role.hp}</strong>
        </span>
      </div>
      <h4 className="role-name">{role.name}</h4>
      <p className="role-win">{role.win_condition}</p>
    </div>
  );
}

export function PlayerSeal({
  player,
  isTurn,
  isMe,
  pickable,
  onPick,
}: {
  player: PlayerState;
  isTurn?: boolean | undefined;
  isMe?: boolean | undefined;
  pickable?: boolean | undefined;
  onPick?: (() => void) | undefined;
}) {
  return (
    <button
      type="button"
      className={[
        "player-seal",
        player.alive ? "" : "is-fallen",
        isTurn ? "is-turn" : "",
        isMe ? "is-me" : "",
        pickable ? "is-pickable" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      onClick={pickable ? onPick : undefined}
      disabled={!pickable && onPick !== undefined}
    >
      <span className="seal-face" aria-hidden="true">
        {player.name.slice(0, 1)}
      </span>
      <span className="seal-body">
        <span className="seal-name">
          {player.name}
          {isMe ? "（自分）" : ""}
        </span>
        <span className="seal-meta">
          伤害 {player.damage}
          {player.hp === undefined ? "" : `/${player.hp}`}
          {player.is_judge ? " · 審判" : ""}
        </span>
      </span>
    </button>
  );
}

export function EquipmentCard({
  label,
  muted,
  onClick,
}: {
  label: string;
  muted?: boolean | undefined;
  onClick?: (() => void) | undefined;
}) {
  return (
    <button
      type="button"
      className={`equip-card${muted ? " is-muted" : ""}`}
      onClick={onClick}
      disabled={onClick === undefined}
    >
      <span className="equip-tag">装備</span>
      <span className="equip-text">{label}</span>
    </button>
  );
}
