// 行动栏与待处理询问：所有按钮最终都只是一条 action，合法性由 Core 判定。
//
// 注意事项：这里的候选动作列表是「提示」而不是规则实现（Server README 4.3）：场所菜单按
// Core README 4.6 的参数形状给出，被拒绝时按服务端错误码提示，前端不自行判定对错。

import { useState } from "react";

import type { Pending, PlayerState, Private, State } from "./types.ts";

type Send = (action: Record<string, unknown>) => void;

export function PromptPanel({ pending, send }: { pending: Pending; send: Send }) {
  const card = pending.private_info?.card;
  return (
    <div className="prompt-panel">
      <header className="prompt-head">
        <span className="prompt-kind">{pending.kind}</span>
        <p className="prompt-text">{pending.text}</p>
      </header>
      {card && (
        <div className="prompt-card">
          <span className="card-tag">命蓮寺</span>
          <p>{card.text}</p>
        </div>
      )}
      <div className="prompt-options">
        {pending.options.map((option, index) => (
          <button
            type="button"
            key={`${pending.prompt_id}-${index}`}
            onClick={() =>
              send({ type: "respond", prompt_id: pending.prompt_id, value: option.value })
            }
          >
            {option.label}
          </button>
        ))}
        {pending.allow_pass && (
          <button
            type="button"
            className="is-ghost"
            onClick={() => send({ type: "pass", prompt_id: pending.prompt_id })}
          >
            放弃
          </button>
        )}
      </div>
    </div>
  );
}

export function ActionBar({
  state,
  priv,
  me,
  send,
}: {
  state: State;
  priv: Private | null;
  me: string;
  send: Send;
}) {
  const [picker, setPicker] = useState<
    "none" | "adjacent" | "kleinji" | "village" | "village-kleinji" | "forest"
  >("none");
  const mine = state.players.find((player) => player.id === me);
  const others = state.players.filter((player) => player.alive && player.id !== me);
  const everyone = state.players.filter((player) => player.alive);
  const isMyTurn = state.turn.player === me;
  const currentPlace = state.board.places.find((place) => place.slot === mine?.slot);
  const adjacentSlots =
    state.board.ranges.find((pair) => pair.includes(mine?.slot ?? -1)) ?? [];
  const targets = state.turn.legal_attack_targets ?? [];

  const abilityButtons = (priv?.abilities ?? [])
    .filter((ability) => ability.usable)
    .map((ability) => (
      <button
        type="button"
        key={ability.id}
        className="is-ability"
        onClick={() => send({ type: "ability", ability: ability.id })}
      >
        能力：{ability.id.replaceAll("_", " ")}
      </button>
    ));

  if (!isMyTurn) {
    return (
      <div className="action-bar is-waiting">
        <span>等待他者行动…</span>
        {abilityButtons}
      </div>
    );
  }

  const revealButton = (
    <button type="button" className="is-ghost" onClick={() => send({ type: "reveal" })}>
      公開身份
    </button>
  );

  if (state.turn.step === "move") {
    return (
      <div className="action-bar">
        <button type="button" className="is-primary" onClick={() => send({ type: "move", mode: "dice" })}>
          擲骰移動
        </button>
        {picker === "adjacent" ? (
          <span className="picker-hint">选择相邻场所（同一區域的另一张卡）：</span>
        ) : (
          <button type="button" onClick={() => setPicker("adjacent")}>
            相鄰移動
          </button>
        )}
        {picker === "adjacent" &&
          adjacentSlots
            .filter((slot) => slot !== mine?.slot)
            .map((slot) => {
              const place = state.board.places.find((entry) => entry.slot === slot);
              return (
                <button
                  type="button"
                  key={slot}
                  onClick={() => {
                    setPicker("none");
                    send({ type: "move", mode: "adjacent", slot });
                  }}
                >
                  {place?.name ?? `#${slot}`}
                </button>
              );
            })}
        {revealButton}
        {abilityButtons}
      </div>
    );
  }

  if (state.turn.step === "area") {
    const place = currentPlace?.place ?? "";
    const targetButton = (
      player: PlayerState,
      mode: string | undefined,
      label: string,
    ) => (
      <button
        type="button"
        key={`${label}-${player.id}`}
        onClick={() => {
          setPicker("none");
          send({
            type: "area",
            place,
            target: player.id,
            ...(mode === undefined ? {} : { mode }),
          });
        }}
      >
        {label} {player.name}
      </button>
    );
    return (
      <div className="action-bar">
        <span className="picker-hint">{currentPlace?.name ?? "??"} 的场所行动：</span>
        {place === "kleinji" &&
          (picker === "kleinji" ? (
            <span className="picker-hint">交付给谁？</span>
          ) : (
            <button type="button" onClick={() => setPicker("kleinji")}>
              抽命莲寺卡
            </button>
          ))}
        {place === "kleinji" && picker === "kleinji" && everyone.map((player) => targetButton(player, undefined, "交付"))}
        {place === "hakurei" && (
          <button type="button" onClick={() => send({ type: "area", place })}>
            抽博丽神社卡
          </button>
        )}
        {place === "moriya" && (
          <button type="button" onClick={() => send({ type: "area", place })}>
            抽守矢神社卡
          </button>
        )}
        {place === "human_village" &&
          (picker === "village" ? (
            <span className="picker-hint">选择卡组：</span>
          ) : (
            <button type="button" onClick={() => setPicker("village")}>
              自选卡组
            </button>
          ))}
        {place === "human_village" &&
          picker === "village" &&
          (
            [
              ["hakurei", "博麗"],
              ["moriya", "守矢"],
              ["kleinji", "命蓮寺"],
            ] as const
          ).map(([deck, label]) => (
            <button
              type="button"
              key={deck}
              onClick={() => {
                // 在人类村落选命莲寺卡组时还要指定交付对象（Core README 4.6）。
                if (deck === "kleinji") {
                  setPicker("village-kleinji");
                  return;
                }
                setPicker("none");
                send({ type: "area", place, deck });
              }}
            >
              {label}
            </button>
          ))}
        {place === "human_village" && picker === "village-kleinji" && (
          <span className="picker-hint">命莲寺卡交付给谁？</span>
        )}
        {place === "human_village" &&
          picker === "village-kleinji" &&
          everyone.map((player) => (
            <button
              type="button"
              key={player.id}
              onClick={() => {
                setPicker("none");
                send({ type: "area", place, deck: "kleinji", target: player.id });
              }}
            >
              交付 {player.name}
            </button>
          ))}
        {place === "eientei" &&
          everyone.map((player) => targetButton(player, "damage", "伤害 2 →"))}
        {place === "eientei" &&
          everyone.map((player) => targetButton(player, "heal", "回复 1 →"))}
        {place === "magic_forest" &&
          (picker === "forest" ? (
            <span className="picker-hint">夺取谁的装备？</span>
          ) : (
            <button type="button" onClick={() => setPicker("forest")}>
              夺取装备
            </button>
          ))}
        {place === "magic_forest" &&
          picker === "forest" &&
          others.flatMap((player) =>
            player.equipment.map((card) => (
              <button
                type="button"
                key={`${player.id}-${card}`}
                onClick={() => {
                  setPicker("none");
                  send({ type: "area", place, card });
                }}
              >
                {player.name} 的 {card}
              </button>
            )),
          )}
        <button type="button" className="is-ghost" onClick={() => send({ type: "pass" })}>
          不進行
        </button>
        {revealButton}
        {abilityButtons}
      </div>
    );
  }

  if (state.turn.step === "attack") {
    return (
      <div className="action-bar">
        <span className="picker-hint">
          {targets.length === 0 ? "射程内没有可攻击者" : "攻击："}
        </span>
        {targets.map((id) => {
          const player = state.players.find((entry) => entry.id === id);
          if (!player) return null;
          return (
            <button
              type="button"
              key={id}
              className="is-danger"
              onClick={() => send({ type: "attack", targets: [id] })}
            >
              {player.name}
            </button>
          );
        })}
        {targets.length > 1 && (
          <button
            type="button"
            className="is-danger"
            onClick={() => send({ type: "attack", targets })}
          >
            射程内全体
          </button>
        )}
        <button type="button" className="is-ghost" onClick={() => send({ type: "pass" })}>
          放弃攻击
        </button>
        {revealButton}
        {abilityButtons}
      </div>
    );
  }

  return (
    <div className="action-bar">
      {revealButton}
      {abilityButtons}
    </div>
  );
}
