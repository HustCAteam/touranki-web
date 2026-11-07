import { useCallback, useEffect, useMemo, useState } from "react";
import { table } from "./store.ts";
import type { PresentationFrame, TableSnapshot } from "./store.ts";
import type { CardBrief, GameEvent, Pending, Private } from "./types.ts";

const CARD_EVENTS: Record<string, true> = {
  card_drawn: true, card_resolved: true, klein_drawn: true, klein_given: true,
  klein_resolved: true, equipment_gained: true, equipment_lost: true,
};
const NO_EVENTS: GameEvent[] = [];
type AttackRoll = { event: GameEvent; outcomes: GameEvent[] };
export type CardStage = "draw-display" | "display-hand";
type Scene = { event: GameEvent | null; cards: GameEvent[] | null; through: number; duration: number; cardStage?: CardStage; settleEquipment?: boolean; diceOutcomes?: GameEvent[] };

function playersAt(frame: PresentationFrame, through: number, settled = false) {
  if (!frame.before || settled) return frame.state.players;
  const equipment = new Map(frame.before.players.map((player) => [player.id, [...player.equipment]]));
  for (const event of frame.events.slice(0, through + 1)) {
    const cards = equipment.get(String(event.data?.["player"] ?? ""));
    const id = String(event.data?.["card_id"] ?? "");
    if (!cards || !id) continue;
    if (event.type === "equipment_gained" && !cards.includes(id)) cards.push(id);
    if (event.type === "equipment_lost") {
      const index = cards.indexOf(id);
      if (index >= 0) cards.splice(index, 1);
    }
  }
  return frame.state.players.map((player) => ({ ...player, equipment: equipment.get(player.id) ?? player.equipment }));
}

function scenesFor(frame: PresentationFrame, previousAttack: AttackRoll | null, me: string) {
  const scenes: Scene[] = [];
  let attack = previousAttack;
  let attackScene: Scene | undefined;
  const damage = new Map(frame.before?.players.map((player) => [player.id, player.damage]));
  for (const [through, event] of frame.events.entries()) {
    const data = event.data ?? {};
    const player = String(data["player"] ?? "");
    const beforeDamage = damage.get(player);
    if (typeof data["after"] === "number") damage.set(player, data["after"]);
    if (event.type === "game_started" || event.type === "turn_started") attack = null;
    if (event.type === "dice_rolled") {
      attack = data["cause"] === "attack" ? { event, outcomes: [] } : null;
      attackScene = undefined;
    }
    if (attack && (event.type === "damage" || event.type === "heal") &&
        data["cause"] === "attack" && data["by"] === attack.event.data?.["player"]) {
      // Heal.amount can exceed the damage removed; the public before/after
      // counters give the effective recovery without reproducing any rules.
      const outcome = event.type === "heal" && beforeDamage !== undefined && typeof data["after"] === "number"
        ? { ...event, data: { ...data, amount: Math.max(0, beforeDamage - data["after"]) } }
        : event;
      if (!attackScene) {
        attack = { event: attack.event, outcomes: [...attack.outcomes] };
        attackScene = { event: attack.event, cards: null, through, duration: 1650, diceOutcomes: attack.outcomes };
        scenes.push(attackScene);
      }
      attack.outcomes.push(outcome);
      continue;
    }
    if (CARD_EVENTS[event.type]) {
      const card = data["card"] as CardBrief | undefined;
      const ownVisibleDraw = (event.type === "card_drawn" || event.type === "klein_drawn") &&
        player === me && Boolean(card?.id) && (event.visibility !== "private" || event.to?.includes(me));
      if (ownVisibleDraw) {
        // The physical card first travels to the shared reveal position. Only
        // after the player has inspected it does the authoritative hand state
        // become visible and receive the same card in a second journey.
        scenes.push({ event: null, cards: [event], through: through - 1, duration: 0, cardStage: "draw-display" });
        scenes.push({ event: null, cards: [event], through, duration: 0, cardStage: "display-hand" });
        continue;
      }
      // Drawing, giving and discarding the same card are separate journeys.
      // Only equipment changes are coalesced, so a loss + gain is one transfer.
      const previous = scenes.at(-1);
      if (event.type.startsWith("equipment_") && previous?.cards?.every((entry) => entry.type.startsWith("equipment_"))) {
        previous.cards.push(event);
        previous.through = through;
      } else scenes.push({ event: null, cards: [event], through, duration: 0 });
      continue;
    }
    let duration = 0;
    if (event.type === "game_started") duration = 1900;
    else if (event.type === "turn_started") duration = 1150;
    else if (event.type === "dice_rolled") duration = 1650;
    else if (event.type === "move" && !event.data?.["d4"] && !event.data?.["d6"]) duration = 1050;
    else if (event.type === "damage" || event.type === "heal") {
      duration = event.data?.["cause"] === "ability" && (event.data["d4"] || event.data["d6"]) ? 1650 : 1050;
    } else if (event.type === "revealed") duration = 1050;
    if (duration) {
      const next: Scene = { event, cards: null, through, duration };
      if (event === attack?.event) {
        next.diceOutcomes = attack.outcomes;
        attackScene = next;
      }
      scenes.push(next);
    }
  }
  const projected = playersAt(frame, frame.events.length - 1);
  if (projected.some((player, index) => {
    const final = frame.state.players[index]!.equipment;
    return player.equipment.length !== final.length || player.equipment.some((card) => !final.includes(card));
  })) {
    // Loot can change ownership without a gained/lost event; it still lands before handover.
    const handover = scenes.findIndex((scene) => scene.event?.type === "turn_started");
    scenes.splice(handover < 0 ? scenes.length : handover, 0, {
      event: null, cards: [], through: frame.events.length - 1, duration: 0, settleEquipment: true,
    });
  }
  return { scenes, attack };
}

function pendingHand(pending: Pending | null, priv: Private | null, me: string) {
  const own = pending?.player === me ? pending : null;
  const card = own?.private_info?.card ?? own?.context?.card ?? null;
  // Explicit authority survives intervening actions and reloads. Older Core
  // versions omit the marker; a received card still never represents Hand.
  const held = own?.private_info?.held ?? Boolean(card && own?.kind !== "klein_resolve" &&
    priv?.hand?.some((entry) => entry.id === card.id));
  return { card, held };
}

function drawnIntoHand(frame: PresentationFrame, card: CardBrief): boolean {
  const before = frame.beforePriv?.hand?.reduce((n, entry) => n + Number(entry.id === card.id), 0) ?? 0;
  const after = frame.priv?.hand?.reduce((n, entry) => n + Number(entry.id === card.id), 0) ?? 0;
  return after > before;
}

function handAt(frame: PresentationFrame, through: number, me: string) {
  let hand = pendingHand(frame.beforePending, frame.beforePriv, me);
  for (const event of frame.events.slice(0, through + 1)) {
    const data = event.data ?? {};
    const card = data["card"] as CardBrief | undefined;
    if ((event.type === "card_drawn" || event.type === "klein_drawn") && data["player"] === me) {
      hand = { card: card ?? null, held: Boolean(card && drawnIntoHand(frame, card)) };
    }
    if (event.type === "klein_given") {
      if (data["player"] === me) hand = { card: null, held: false };
      if (data["target"] === me) hand = { card: card ?? null, held: false };
    }
    if ((event.type === "card_resolved" || event.type === "klein_resolved") && data["player"] === me) hand = { card: null, held: false };
    if (event.type === "equipment_gained" && data["player"] === me && data["card_id"] === hand.card?.id) hand = { card: null, held: false };
  }
  return hand;
}

/** Authority can advance while bots act; the table never advances beyond its current scene. */
export function useTablePresentation(live: TableSnapshot) {
  const frame = live.frames[0];
  const [cursor, setCursor] = useState({ frame: 0, scene: 0 });
  const [carried, setCarried] = useState<{ roomId: string | null; frameId: number; attack: AttackRoll | null } | null>(null);
  const previousAttack = carried?.roomId === live.roomId && carried.frameId !== frame?.id ? carried.attack : null;
  const me = live.me?.player_id ?? "";
  const presentation = useMemo(() => frame ? scenesFor(frame, previousAttack, me) : null, [frame, previousAttack, me]);
  const scenes = presentation?.scenes ?? [];
  const index = cursor.frame === frame?.id ? cursor.scene : 0;
  const scene = scenes[index];
  const busy = frame !== undefined;
  const motionKey = frame && scene?.cards ? `${frame.id}:${index}` : null;
  const [drawReadyKey, setDrawReadyKey] = useState<string | null>(null);
  const advance = useCallback(() => {
    if (!frame || table.getSnapshot().frames[0]?.id !== frame.id) return;
    if (index + 1 < scenes.length) setCursor({ frame: frame.id, scene: index + 1 });
    else {
      setCarried({ roomId: live.roomId, frameId: frame.id, attack: frame.pending ? presentation?.attack ?? null : null });
      table.finishFrame(frame.id);
    }
  }, [frame, index, scenes.length, live.roomId, presentation]);
  const finishCards = useCallback((key: string) => {
    if (key !== motionKey) return;
    if (scene?.cardStage === "draw-display") {
      setDrawReadyKey(key);
      return;
    }
    advance();
  }, [motionKey, scene?.cardStage, advance]);
  const finishDrawNotice = useCallback((key: string) => {
    if (key === motionKey && key === drawReadyKey && scene?.cardStage === "draw-display") advance();
  }, [motionKey, drawReadyKey, scene?.cardStage, advance]);

  useEffect(() => {
    setDrawReadyKey((ready) => ready === motionKey ? ready : null);
  }, [motionKey]);

  useEffect(() => {
    if (!frame || scene?.cards) return;
    // Card scenes advance on actual animation completion, never a racing timer.
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(advance, reduced ? Math.min(scene?.duration ?? 0, 450) : scene?.duration ?? 0);
    return () => window.clearTimeout(timer);
  }, [frame, scene, advance]);

  if (!frame) {
    const hand = pendingHand(live.pending, live.priv, me);
    return {
      snap: live, busy,
      event: live.pending && live.state?.phase === "running" && previousAttack?.outcomes.length === 0 ? previousAttack.event : null,
      diceOutcomes: previousAttack?.outcomes ?? NO_EVENTS,
      cardEvents: NO_EVENTS, cardStage: null, motionState: live.state,
      handCards: live.priv?.hand ?? [], handCard: hand.card, pendingInHand: hand.held, motionKey,
      drawNoticeReady: false, finishCards, finishDrawNotice,
    };
  }

  let turn = frame.before?.turn ?? frame.state.turn;
  let round = frame.before?.round ?? frame.state.round;
  let settled = false;
  for (let shown = 0; shown <= index && shown < scenes.length; shown++) {
    const current = scenes[shown]!;
    if (current.settleEquipment) settled = true;
    if (current.event?.type === "turn_started") {
      turn = frame.state.turn;
      round = frame.state.round;
    }
  }
  const event = scene?.event ?? (
    scenes.length === 0 && frame.pending && previousAttack?.outcomes.length === 0 ? previousAttack.event : null
  );
  if (event?.type === "dice_rolled" && event.data?.["cause"] === "setup") {
    turn = { ...turn, player: String(event.data["player"] ?? turn.player), step: "setup" };
  }
  const through = scene?.through ?? -1;
  const players = playersAt(frame, through, settled);
  const state = { ...frame.state, players, turn, round, result: null, phase: "running" };
  const snap: TableSnapshot = {
    ...live, state, seq: frame.seq, priv: frame.priv, pending: frame.pending,
    legal: [], waitingFor: turn.player,
    room: live.room ? { ...live.room, phase: "running", result: null, turn_player: turn.player, turn_deadline: null } : null,
  };
  const hand = handAt(frame, through, me);
  let handCards = frame.priv?.hand ?? [];
  const draw = scene?.cardStage === "draw-display" ? scene.cards?.[0]?.data?.["card"] as CardBrief | undefined : undefined;
  if (draw && drawnIntoHand(frame, draw)) {
    const appended = handCards.findLastIndex((card) => card.id === draw.id);
    handCards = handCards.filter((_, cardIndex) => cardIndex !== appended);
  }
  return {
    snap, busy, event, diceOutcomes: scene?.diceOutcomes ?? NO_EVENTS,
    cardEvents: scene?.cards ?? NO_EVENTS, motionState: state,
    cardStage: scene?.cardStage ?? null,
    handCards, handCard: hand.card, pendingInHand: hand.held, motionKey,
    drawNoticeReady: scene?.cardStage === "draw-display" && drawReadyKey === motionKey,
    finishCards, finishDrawNotice,
  };
}
