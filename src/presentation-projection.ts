import { deckOf } from "./glossary.ts";
import type { PresentationFrame } from "./store.ts";
import type { CardBrief, GameEvent, Pending, PlayerState, Private, RoleBrief, State } from "./types.ts";

type HandFocus = { card: CardBrief | null; held: boolean };

export function pendingHand(pending: Pending | null, priv: Private | null, me: string): HandFocus {
  const own = pending?.player === me ? pending : null;
  const card = own?.private_info?.card ?? own?.context?.card ?? null;
  // A received or directly handled card never borrows an identical held copy.
  const held = own?.private_info?.held ?? Boolean(card && own?.kind !== "klein_resolve" &&
    priv?.hand?.some(entry => entry.id === card.id));
  return { card, held };
}

const EMPTY_HAND = { card: null, held: false };

function initialState(frame: PresentationFrame): State {
  // The first live setup batch already contains the FINAL placement and first turn.
  const opening = frame.events.some(event => event.type === "game_started");
  if (!opening && frame.before) return frame.before;
  const state = frame.state;
  if (opening) {
    const players = state.players.map(({ hp: _hp, ...player }) => ({ ...player,
      slot: -1, revealed: false, role: null, alive: true, damage: 0, equipment: [], is_judge: false,
    }));
    return { ...state, phase: "running", result: null, players, round: 0,
      turn: { player: "", step: "setup", extra_turns: 0 },
      board: { ...state.board, places: state.board.places.map(place => ({ ...place, players: [] })) },
    };
  }
  // A reconnect can race the very first snapshot. Do not expose a terminal
  // roster or new public identity before its event even without a baseline.
  const players = state.players.map(player => {
    const move = frame.events.find(e => e.type === "move" && e.data?.player === player.id);
    const death = frame.events.some(e => e.type === "died" && e.data?.player === player.id);
    const reveal = frame.events.some(e => e.type === "revealed" && e.data?.player === player.id && e.visibility === "public");
    const prior = { ...player, slot: typeof move?.data?.from_slot === "number" ? move.data.from_slot : player.slot, alive: death || player.alive };
    if (state.phase === "finished" || death || reveal) {
      prior.role = null;
      prior.revealed = false;
      delete prior.hp;
    }
    return prior;
  });
  return { ...state, phase: "running", result: null, players, board: occupied(state.board, players) };
}

function occupied(board: State["board"], players: PlayerState[]) {
  return { ...board, places: board.places.map(place => ({ ...place,
    players: players.filter(p => p.alive && p.slot === place.slot).map(p => p.id),
  })) };
}

/** A frame-local builder. Each scene keeps the references current at that beat;
 * never mutate the source frame or an array already handed to a scene. */
export class FrameProjection {
  state: State;
  priv: Private | null;
  hand: HandFocus;
  cards: Record<string, string>;
  pending: Pending | null;
  waitingFor: string;

  constructor(readonly frame: PresentationFrame, readonly me: string) {
    this.state = initialState(frame);
    this.priv = frame.beforePriv;
    this.cards = frame.beforeCards;
    this.pending = frame.beforePending;
    this.waitingFor = frame.beforeWaitingFor;
    this.hand = pendingHand(this.pending, this.priv, me);
  }

  private update(id: unknown, changes: Partial<PlayerState>) {
    const state = this.state;
    const index = state.players.findIndex(p => p.id === id);
    if (index < 0) return;
    const players = state.players.with(index, { ...state.players[index]!, ...changes });
    const board = changes.slot !== undefined || changes.alive !== undefined ? occupied(state.board, players) : state.board;
    this.state = { ...state, players, board };
  }

  /** Do not infer a death, reveal, or damage amount from the final roster. */
  impact(event: GameEvent): GameEvent {
    const data = event.data ?? {};
    const before = this.state.players.find(p => p.id === data.player)?.damage;
    const damage = event.type === "damage";
    let amount = typeof data.amount === "number" ? data.amount : undefined;
    let after = typeof data.after === "number" ? data.after : undefined;
    if (before !== undefined && this.frame.before) {
      if (after !== undefined) amount = Math.max(0, damage ? after - before : before - after);
      else if (amount !== undefined) {
        if (!damage) amount = Math.min(amount, before);
        after = damage ? before + amount : before - amount;
      }
    }
    if (!this.frame.before && !damage && after === 0 && amount !== 0) amount = undefined;
    if (after !== undefined) this.update(data.player, { damage: after });
    if (amount === data.amount && after === data.after) return event;
    return { ...event, data: { ...data, amount, after } };
  }

  private deck(key: string, draw: boolean) {
    const { decks } = this.state;
    const deck = decks[key];
    if (!deck) return;
    const next = { ...deck };
    if (draw) {
      if (next.remaining > 0) next.remaining--;
      else {
        const refilled = this.frame.state.decks[key];
        if (!refilled) return;
        next.remaining = refilled.remaining;
        next.discard = 0;
        delete next.discard_cards;
      }
    } else {
      next.discard++;
      // 只展示到当前落牌为止的公开牌序，不提前翻开同批后续弃牌。
      const cards = this.frame.state.decks[key]?.discard_cards;
      if (next.discard_visible && cards) {
        next.discard_cards = cards.length === next.discard ? cards : cards.slice(0, next.discard);
      }
    }
    this.state = { ...this.state, decks: { ...decks, [key]: next } };
  }

  private equipment(owner: unknown, id: string, gained: boolean) {
    const equipment = this.state.players.find(p => p.id === owner)?.equipment;
    if (!equipment || !id) return;
    const index = equipment.indexOf(id);
    if (gained) this.update(owner, { equipment: [...equipment, id] });
    else if (index >= 0) this.update(owner, { equipment: equipment.toSpliced(index, 1) });
  }

  private takeCard(event: GameEvent, card: CardBrief, received: boolean) {
    const { hand = [], klein_memory = [] } = this.priv ?? {};
    const record = this.frame.priv?.klein_memory?.[klein_memory.length];
    const matches = record && record.card_id === card.id && record.seq === event.seq &&
      record.direction === (received ? "received" : "drawn");
    const held = !received && (matches && record.held !== undefined ? record.held :
      (this.frame.priv?.hand?.filter(c => c.id === card.id).length ?? 0) > hand.filter(c => c.id === card.id).length);
    this.hand = { card, held };
    if (held) this.priv = { ...this.priv, hand: [...hand, card] };
    if (matches) {
      const { judgment: _later, ...entry } = record;
      this.priv = { ...this.priv, klein_memory: [...klein_memory, entry] };
    }
  }

  private releaseCard(id: string) {
    if (id !== this.hand.card?.id) return;
    if (this.hand.held && this.priv?.hand) {
      const index = this.priv.hand.findIndex(c => c.id === id);
      if (index >= 0) this.priv = { ...this.priv, hand: this.priv.hand.toSpliced(index, 1) };
      const memory = this.priv.klein_memory;
      const match = memory?.findIndex((record, i) => record.card_id === id && record.held &&
        this.frame.priv?.klein_memory?.[i]?.held === false) ?? -1;
      if (memory && match >= 0) this.priv = { ...this.priv, klein_memory: memory.with(match, { ...memory[match]!, held: false }) };
    }
    this.hand = EMPTY_HAND;
  }

  /** Only this declaration's two authorized records can carry its card face. */
  declare(event: GameEvent) {
    const { player, direction, card_id } = event.data ?? {};
    const memory = this.priv?.klein_memory;
    const index = this.frame.priv?.klein_memory?.findIndex((record, i) => {
      const j = record.judgment;
      return j && j.seq === event.seq && j.receiver === player && j.declaration === direction &&
        record.card_id === card_id && !memory?.[i]?.judgment;
    }) ?? -1;
    const record = this.frame.priv?.klein_memory?.[index];
    if (record && memory?.[index]) this.priv = { ...this.priv, klein_memory: memory.with(index, record) };
    const party = Boolean(record || (player === this.me && this.hand.card?.id === card_id));
    const announcement = { ...event, data: { player, direction, giver: record?.judgment?.giver } };
    return { announcement, party };
  }

  apply(event: GameEvent) {
    const data = event.data ?? {};
    const id = data.player;
    const final = this.frame.state;
    const source = data.card as CardBrief | undefined;
    const card = source?.id ?? String(data.card_id ?? "");
    if (source?.text && this.cards[card] !== source.text) {
      this.cards = { ...this.cards, [card]: source.text };
    }
    switch (event.type) {
      case "game_started": {
        this.priv = null;
        this.hand = EMPTY_HAND;
        const { role_card, abilities } = this.frame.priv ?? {};
        if (role_card || abilities) this.priv = {
          ...(role_card && { role_card: { ...role_card, revealed: false } }), ...(abilities && { abilities }),
        };
        break;
      }
      case "turn_started": {
        const player = String(id ?? final.turn.player);
        const turn = player === final.turn.player ? final.turn : { player, step: "turn_start", extra_turns: 0 };
        this.state = { ...this.state, turn, round: typeof data.round === "number" ? data.round : final.round };
        break;
      }
      case "turn_ended":
        this.state = { ...this.state, turn: { ...this.state.turn, step: "turn_end" } };
        break;
      case "extra_turn":
        if (typeof data.amount === "number") {
          const turn = this.state.turn;
          this.state = { ...this.state, turn: { ...turn, extra_turns: turn.extra_turns + data.amount } };
        }
        break;
      case "dice_rolled":
      case "move": {
        if (data.cause === "setup") {
          this.state = { ...this.state, turn: { ...this.state.turn, player: String(id), step: "setup" } };
        }
        if (event.type === "move" && typeof data.to_slot === "number") {
          const end = final.players.find(p => p.id === id);
          this.update(id, { slot: data.to_slot, ...(!end?.attack_immune_until_move && { attack_immune_until_move: false }) });
          if (id === this.state.turn.player && id === final.turn.player && this.state.turn.step === "move" && final.turn.step === "area") {
            this.state = { ...this.state, turn: { ...this.state.turn, step: "area" } };
          }
        }
        break;
      }
      case "revealed":
      case "died": {
        // 南无三 only shows a private role to its participants, never a public flip.
        if (event.visibility !== "public") break;
        const end = final.players.find(p => p.id === id);
        const shown = data.role as RoleBrief | string | undefined;
        const role = end?.role ?? (typeof shown === "object" && shown?.id ? shown : null);
        this.update(id, { revealed: true, role,
          ...(end?.hp !== undefined && { hp: end.hp }), ...(event.type === "died" && { alive: false }) });
        if (id === this.me && this.priv?.role_card) this.priv = { ...this.priv, role_card: { ...this.priv.role_card, revealed: true } };
        break;
      }
      case "judge_check": this.update(data.judge ?? id, { is_judge: true }); break;
      case "protection": this.update(id, { attack_immune_until_move: true }); break;
      case "card_drawn":
      case "klein_drawn":
        this.deck(String(data.deck ?? "kleinji"), true);
        if (id === this.me && source) this.takeCard(event, source, false);
        break;
      case "klein_given":
        if (id === this.me) this.releaseCard(card);
        if (data.target === this.me && source) this.takeCard(event, source, true);
        break;
      case "klein_resolved":
      case "card_resolved":
        if (id === this.me) this.releaseCard(card);
        this.deck(String(data.deck ?? (event.type === "klein_resolved" ? "kleinji" : "")), false);
        break;
      case "equipment_gained":
      case "equipment_lost": {
        const gained = event.type === "equipment_gained";
        this.equipment(id, card, gained);
        if (gained && id === this.me) this.releaseCard(card);
        break;
      }
      case "loot": {
        const ids = Array.isArray(data.cards) ? data.cards : card ? [card] : [];
        for (const item of ids) {
          const owner = this.state.players.find(p => p.id === (data.target ?? id));
          if (!owner?.equipment.includes(item)) continue; // already transferred by gained/lost
          this.equipment(owner.id, item, false);
          if (data.target) this.equipment(id, item, true);
          else {
            const deck = deckOf(item);
            if (deck) this.deck(deck, false);
          }
        }
        break;
      }
    }
  }
}
