import { useCallback, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import { FrameProjection, pendingHand } from "./presentation-projection.ts";
import { table } from "./store.ts";
import type { PresentationFrame, TableSnapshot } from "./store.ts";
import type { GameEvent, State } from "./types.ts";

const NO_EVENTS: GameEvent[] = [];
const CARD_EVENTS: Record<string, true> = {
  card_drawn: true, card_resolved: true, klein_drawn: true, klein_given: true, equipment_gained: true, equipment_lost: true,
};
const DURATIONS: Record<string, number> = {
  game_started: 960, turn_started: 380, turn_ended: 160, dice_rolled: 880, reroll: 340, move: 340,
  revealed: 580, died: 520, judge_check: 460, ability: 490, ability_used: 490, extra_turn: 440,
  klein_resolved: 640, protection: 440,
};

type AttackRoll = { event: GameEvent; outcomes: GameEvent[] };
type Carry = { game: string; turn: string; round: number; rolls: AttackRoll[] };
type Scene = Pick<FrameProjection, "state" | "priv" | "cards" | "hand" | "pending" | "waitingFor"> & {
  key: string; through: number; event: GameEvent | null; duration: number;
  flight: GameEvent[] | null;
  heldRoll: GameEvent | null; heldDice: boolean; impacts: GameEvent[]; outcomes: GameEvent[];
};

function continued(carry: Carry | null, game: string, state: State | null, waiting: boolean) {
  return waiting && state?.phase === "running" && carry?.game === game && carry.round === state.round &&
    carry.turn === state.turn.player ? carry.rolls : null;
}

/** A modified attack has no second roll event. Merge only the faces the hit
 * actually carries; a missing D6 is not a zero, nor evidence of another throw. */
function correctedRoll(roll: GameEvent, outcome: GameEvent) {
  const original = roll.data ?? {};
  const d4 = outcome.data?.d4 ?? original.d4;
  const d6 = outcome.data?.d6 ?? original.d6;
  if (d4 === original.d4 && d6 === original.d6) return roll;
  const sum = (typeof d4 === "number" ? d4 : 0) + (typeof d6 === "number" ? d6 : 0);
  return { ...roll, data: { ...original, d4, d6, sum } };
}

function scenesFor(frame: PresentationFrame, carry: Carry | null, game: string, me: string) {
  const view = new FrameProjection(frame, me);
  const scenes: Scene[] = [];
  // Nested counters have their own dice. A later hit from the interrupted
  // attacker can resume that roll, but never carry it into a different turn.
  const rolls = continued(carry, game, frame.before, !!(frame.beforePending || frame.beforeWaitingFor))?.slice() ?? [];
  let ordinal = 0;
  let through = -1;
  function beat(event: GameEvent | null, duration: number, flight: GameEvent[] | null = null) {
    const held = rolls.at(-1);
    const { state, priv, hand, cards, pending, waitingFor } = view;
    const scene: Scene = {
      key: `${game}:${frame.id}:${ordinal}:${event?.type ?? "cards"}:${scenes.length}`,
      state, priv, hand, cards, pending, waitingFor, through, event, duration, flight,
      impacts: NO_EVENTS, outcomes: held?.outcomes ?? NO_EVENTS,
      heldDice: !!held && event?.type !== "dice_rolled", heldRoll: event?.type === "dice_rolled" ? null : held?.event ?? null,
    };
    scenes.push(scene);
    return scene;
  }

  // Core has no generic ability event. Only this player's newly recorded use
  // is evidence; a question, usable flag or revealed role proves nothing.
  for (const ability of frame.priv?.abilities ?? []) {
    const before = frame.beforePriv?.abilities?.find(a => a.id === ability.id);
    if (!before || (ability.uses ?? 0) <= (before.uses ?? 0) ||
        frame.events.some(e => e.data?.ability === ability.id)) continue;
    const abilities = view.priv?.abilities?.map(a => a.id === ability.id ? { ...a, uses: ability.uses!, used: true } : a);
    if (abilities) view.priv = { ...view.priv, abilities };
    beat({ type: "ability_used", seq: frame.seq, visibility: "private", to: [me],
      data: { player: me, ability: ability.id } }, DURATIONS.ability_used!);
  }

  function settleEquipment() {
    const players = view.state.players;
    let changes: typeof players | undefined;
    for (const [i, player] of players.entries()) {
      const end = frame.state.players.find(p => p.id === player.id)?.equipment;
      if (!end || (end.length === player.equipment.length && end.every((id, j) => id === player.equipment[j]))) continue;
      changes ??= players.slice();
      changes[i] = { ...player, equipment: end };
    }
    if (changes) {
      view.state = { ...view.state, players: changes };
      beat(null, 0, []);
    }
  }

  const equipmentEnd = frame.events.findLastIndex(e => e.type.startsWith("equipment_") || e.type === "loot");
  const handover = frame.events.findIndex((e, i) => i > equipmentEnd &&
    (e.type === "turn_started" || e.type === "turn_ended" || e.type === "game_over"));
  for (; ordinal < frame.events.length; ordinal++) {
    const event = frame.events[ordinal]!;
    const { type } = event;
    const data = event.data ?? {};
    // Old projections can change ownership without a separate gain/loss.
    if (ordinal === handover) settleEquipment();
    if (type === "turn_ended" || type === "turn_started" || type === "game_started" || type === "game_over" || type === "move") rolls.length = 0;
    if (type === "dice_rolled") {
      if (data.cause === "attack") {
        const previous = rolls.findIndex(roll => roll.event.data?.player === data.player);
        if (previous >= 0) rolls.length = previous;
        rolls.push({ event, outcomes: NO_EVENTS });
      } else rolls.length = 0;
    }
    // Only a reveal can interleave with an unanswered prompt. A new prompt
    // belongs to the frame tail, never to the roll or card that caused it.
    if (type !== "revealed" && type !== "ability_used" && type !== "ability") {
      view.pending = null;
      view.waitingFor = "";
    }
    if (type === "damage" || type === "heal") {
      const impacts = [view.impact(event)];
      const actor = data.by;
      // Distinct targets of one immediate action share a contact beat. A
      // repeated hit on the same seat, intervening reveal, or counter does not.
      while (actor) {
        const next = frame.events[ordinal + 1];
        if (!next || next.type !== type || next.data?.by !== actor || next.data.cause !== data.cause ||
            impacts.some(hit => hit.data?.player === next.data?.player)) break;
        impacts.push(view.impact(next));
        ordinal++;
      }
      through = ordinal;
      const index = rolls.findLastIndex(roll => roll.event.data?.player === actor);
      const attack = rolls[index];
      // Core calls a replacement heal an ability, unlike actual attack hits.
      // A passive heal after an already landed attack is a separate effect.
      const replacement = type === "heal" && data.cause === "ability" && !attack?.outcomes.length &&
        (frame.beforePending?.kind === "choose_player" || frame.beforePending?.context?.ability === "sanae_miracle_fruit" ||
          data.ability === "sanae_miracle_fruit");
      const attached = attack && (data.cause === "attack" || replacement);
      if (attached) {
        rolls.length = index + 1;
        rolls[index] = { event: correctedRoll(attack.event, event), outcomes: attack.outcomes.concat(impacts) };
      }
      const hit = beat(attached ? rolls[index]!.event : impacts[0]!, attached || data.d4 || data.d6 ? 780 : 540);
      hit.impacts = impacts;
      hit.heldDice = !!attached || !!(data.d4 || data.d6);
      if (attached) hit.heldRoll = rolls[index]!.event;
      else {
        hit.outcomes = impacts;
        hit.heldRoll = null;
      }
      continue;
    }
    if (type === "klein_resolved") {
      const { announcement, party } = view.declare(event);
      through = ordinal;
      beat(announcement, DURATIONS.klein_resolved!);
      view.apply(event);
      if (party) beat(null, 0, [event]);
      continue;
    }
    if (CARD_EVENTS[type]) {
      const flight = [event];
      view.apply(event);
      if (type.startsWith("equipment_")) {
        while (frame.events[ordinal + 1]?.type.startsWith("equipment_")) {
          const change = frame.events[++ordinal]!;
          flight.push(change);
          view.apply(change);
        }
      }
      through = ordinal;
      beat(null, 0, flight);
      continue;
    }
    const before = view.state;
    view.apply(event);
    if (type !== "dice_rolled") through = ordinal;
    if (type === "loot" && view.state !== before) beat(null, 0, [event]);
    else if (DURATIONS[type]) {
      const setup = data.cause === "setup";
      const duration = setup && type === "dice_rolled" ? 540 : setup && type === "move" ? 200 : DURATIONS[type]!;
      beat(event, duration);
    }
    through = ordinal;
  }
  if (handover < 0) settleEquipment();
  const end = frame.state;
  for (const player of end.players) {
    if (!player.attack_immune_until_move || !frame.before || view.state.players.find(p => p.id === player.id)?.attack_immune_until_move) continue;
    const status = { type: "protection", seq: frame.seq, visibility: "public", data: { player: player.id } };
    view.apply(status);
    beat(status, DURATIONS.protection!);
  }
  const next = rolls.length && end.phase === "running" ? { game, turn: end.turn.player, round: end.round, rolls } : null;
  return { scenes, next };
}

const preference = matchMedia("(prefers-reduced-motion: reduce)");

function watchEnvironment(changed: () => void) {
  const settings = new MutationObserver(changed);
  settings.observe(document.documentElement, { attributes: true, attributeFilter: ["data-reduced"] });
  preference.addEventListener("change", changed);
  document.addEventListener("visibilitychange", changed);
  return () => {
    preference.removeEventListener("change", changed);
    document.removeEventListener("visibilitychange", changed);
    settings.disconnect();
  };
}

function environment() {
  if (document.hidden) return "hidden";
  return document.documentElement.hasAttribute("data-reduced") || preference.matches ? "reduced" : "normal";
}

type Cursor = { frame: number; index: number; previous: Carry | null; done: boolean; next: Carry | null };
const INITIAL: Cursor = { frame: 0, index: 0, previous: null, done: false, next: null };

/** Only the head may drive a visual or a sound. Commit the carry before
 * removing the head, since the store can synchronously publish its successor. */
export function useTablePresentation(live: TableSnapshot) {
  const frame = live.frames[0];
  const mode = useSyncExternalStore(watchEnvironment, environment);
  const [cursor, setCursor] = useState(INITIAL);
  const me = live.me?.player_id ?? "";
  const game = JSON.stringify([me, live.roomId, live.room?.game_id]);
  const current = !!frame && cursor.frame === frame.id;
  const previous = current ? cursor.previous : cursor.next;
  const plan = useMemo(() => frame ? scenesFor(frame, previous, game, me) : null, [frame, previous, game, me]);
  const index = current ? cursor.index : 0;
  const scene = mode === "hidden" ? undefined : plan?.scenes[index];
  const beatKey = scene?.key ?? "";
  const motionKey = scene?.flight ? beatKey : null;
  const duration = mode === "reduced" ? Math.min(scene?.duration ?? 0, 210) : scene?.duration ?? 0;
  const finish = useCallback((key: string, source: "beat" | "cards") => {
    if (!frame || !scene || !plan || scene.key !== key || table.getSnapshot().frames[0] !== frame ||
        (source === "cards") !== !!scene.flight) return;
    const done = index + 1 === plan.scenes.length;
    // An old callback can still carry its own, valid-looking key. The cursor
    // is consumed exactly once, including two completions in one React batch.
    setCursor(old => old !== cursor || (current && old.done) ? old : {
      frame: frame.id, previous, index: done ? index : index + 1, done, next: done ? plan.next : null,
    });
  }, [cursor, current, frame, index, plan, previous, scene]);
  const finishBeat = useCallback((key: string) => finish(key, "beat"), [finish]);
  const finishCards = useCallback((key: string) => finish(key, "cards"), [finish]);

  useLayoutEffect(() => {
    if (mode === "hidden") {
      // Hidden tabs reconcile straight to authority, never replay a backlog on
      // return.
      if (frame) {
        setCursor(INITIAL);
        for (const queued of table.getSnapshot().frames) table.finishFrame(queued.id);
      }
    } else if (frame && (!scene || (current && cursor.done))) table.finishFrame(frame.id);
    else if (!frame && cursor.next && (!live.roomId || !live.state || live.room?.phase === "finished" || !(live.pending || live.waitingFor))) {
      setCursor(INITIAL);
    }
  }, [mode, frame, scene, current, cursor, live.roomId, live.state, live.room?.phase, live.pending, live.waitingFor]);

  useEffect(() => {
    if (!beatKey || motionKey) return;
    const watchdog = window.setTimeout(() => finishBeat(beatKey), duration + 110);
    return () => window.clearTimeout(watchdog);
  }, [beatKey, motionKey, duration, finishBeat]);

  const log = useMemo(() => {
    if (!frame || !scene || scene.through < 0) return frame?.beforeLog;
    return frame.beforeLog.concat(frame.log.slice(0, scene.through + 1));
  }, [frame, scene]);
  const room = frame?.beforeRoom ?? live.room;
  const snap: TableSnapshot = frame && scene ? {
    ...live, state: scene.state, priv: scene.priv, pending: scene.pending, waitingFor: scene.waitingFor,
    seq: frame.seq, cards: scene.cards, log: log!, legal: [], frames: [],
    room: room && { ...room, phase: "running", result: null, finished_at: null,
      turn_player: scene.state.turn.player, turn_deadline: null },
  } : live;
  const waiting = !frame && mode !== "hidden" && live.room?.phase !== "finished" &&
    continued(cursor.next, game, live.state, !!(live.pending || live.waitingFor))?.at(-1);
  const heldRoll = scene?.heldRoll ?? (waiting ? waiting.event : null);
  const hand = scene?.hand ?? pendingHand(live.pending, live.priv, me);
  return {
    snap, busy: !!frame, event: scene ? scene.event : heldRoll, beatKey, duration, finishBeat,
    heldDice: scene?.heldDice ?? !!waiting, heldRoll, impacts: scene?.impacts ?? NO_EVENTS,
    diceOutcomes: scene?.outcomes ?? (waiting ? waiting.outcomes : NO_EVENTS),
    cardEvents: scene?.flight ?? NO_EVENTS, motionState: snap.state, finishCards,
    handCards: snap.priv?.hand ?? [], handCard: hand.card, pendingInHand: hand.held, motionKey,
  };
}
