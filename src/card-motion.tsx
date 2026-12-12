import { Component, createRef } from "react";
import { createPortal } from "react-dom";
import { cardImage } from "./assets.tsx";
import { play } from "./audio.ts";
import type { GameEvent, State } from "./types.ts";
import "./card-motion.css";

type Props = {
  events: GameEvent[]; state: State; me: string; sceneKey: string | null;
  onComplete: (key: string) => void;
};
type Endpoint = {
  kind: "deck" | "hand" | "transient" | "equipment" | "discard";
  owner: string;
  // Negative occurrences count from the end: new cards append, outgoing copies leave first.
  occurrence?: number;
};
type Surface = { node: HTMLElement; hide?: HTMLElement };
type Move = { card: string; back: string; start: string; to: Endpoint };
type Landing = { surface: Surface; end: string };
type Flight = Landing & { node: HTMLElement; animation: Animation; move: Move };
type Contact = "flip" | "equip" | "discard" | "fan";

const text = (value: unknown) => typeof value === "string" ? value : "";
const deckOf = (id: string) => ["hakurei", "moriya", "kleinji"].find(deck => id.startsWith(`${deck}_`));
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const instant = () => reduced.matches || document.documentElement.hasAttribute("data-reduced") || !Element.prototype.animate;

// Capture the transformed face itself. Its bounding rect alone loses the tilt of
// the fan; the linear part of every ancestor's transform fixes its four corners.
function pose(node: HTMLElement): string | null {
  const rect = node.getBoundingClientRect();
  if (!rect.width || !rect.height || rect.right <= 0 || rect.bottom <= 0 || rect.left >= innerWidth || rect.top >= innerHeight) return null;
  let matrix = new DOMMatrix();
  let width = 0, height = 0;
  for (let parent: HTMLElement | null = node; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    if (parent === node) {
      // offsetWidth rounds the fractional card sizes used by the responsive rack.
      width = parseFloat(style.width) || node.offsetWidth;
      height = parseFloat(style.height) || node.offsetHeight;
    } else if (/hidden|clip|scroll|auto/.test(`${style.overflowX} ${style.overflowY}`)) {
      const clip = parent.getBoundingClientRect();
      if (rect.right <= clip.left || rect.left >= clip.right || rect.bottom <= clip.top || rect.top >= clip.bottom) return null;
    }
    if (style.contentVisibility === "hidden") return null;
    if (style.transform !== "none") matrix.preMultiplySelf(new DOMMatrix(style.transform));
    if (style.scale !== "none") {
      const [x, y] = style.scale.split(" ").map(Number);
      matrix.preMultiplySelf(new DOMMatrix().scaleSelf(x, y ?? x));
    }
    if (style.rotate !== "none") {
      const angle = parseFloat(style.rotate);
      if (!Number.isFinite(angle)) return null;
      matrix.preMultiplySelf(new DOMMatrix().rotateSelf(angle));
    }
  }
  if (!width || !height || Math.abs(matrix.m14) > 1e-7 || Math.abs(matrix.m24) > 1e-7) return null;
  // With a fixed-size flight plane, both transforms can be measured before
  // creating a single flight node. Translation includes all transform origins.
  const { a, b, c, d } = matrix;
  const x = rect.left + (rect.width - a * width - c * height) / 2;
  const y = rect.top + (rect.height - b * width - d * height) / 2;
  return `matrix(${a * width / 140},${b * width / 140},${c * height / 201.5},${d * height / 201.5},${x},${y})`;
}

function surface({ kind, owner, occurrence = 0 }: Endpoint, card: string, me: string): Surface | null {
  const id = CSS.escape(owner);
  if (kind === "deck" || kind === "discard") {
    const pile = document.querySelector<HTMLElement>(`[data-${kind === "deck" ? "deck" : "discard-deck"}="${id}"]`);
    const node = pile?.querySelector<HTMLElement>(".card-back-art") ?? (kind === "discard" ? pile : null);
    return node ? { node } : null;
  }
  const selector = `[data-${kind}-card="${CSS.escape(card)}"][data-card-owner="${id}"]`;
  const slots = document.querySelectorAll<HTMLElement>(selector);
  const slot = slots[occurrence < 0 ? slots.length + occurrence : occurrence];
  if (slot) return { node: slot.querySelector<HTMLElement>("img") ?? slot, hide: slot };
  // A distant player's private hand is represented by the visible seat only.
  // Never substitute a seat for a missing local copy or a clipped equipment slot.
  if (owner === me || (kind !== "hand" && kind !== "transient")) return null;
  const node = document.querySelector<HTMLElement>(`[data-player-id="${id}"] .player-card-media`);
  return node ? { node } : null;
}

function landing(move: Move, me: string): Landing | null {
  const target = surface(move.to, move.card, me);
  const end = target && pose(target.node);
  return target && end ? { surface: target, end } : null;
}

// Equipment events may come in loss/gain pairs, or not at all (loot). Compare
// multiplicities per owner, then join the two ends of each actual transfer.
type Change = { card: string; owner: string; occurrence: number };
function equipmentChanges(before: State, state: State) {
  const losses: Change[] = [], gains: Change[] = [];
  for (const player of state.players) {
    const previous = before.players.find(p => p.id === player.id)?.equipment;
    if (!previous || previous === player.equipment || (!previous.length && !player.equipment.length)) continue;
    const counts = new Map<string, number>();
    for (const card of previous) counts.set(card, (counts.get(card) ?? 0) - 1);
    for (const card of player.equipment) counts.set(card, (counts.get(card) ?? 0) + 1);
    for (const [card, delta] of counts) {
      for (let i = 0; i < -delta; i++) losses.push({ card, owner: player.id, occurrence: i });
      for (let i = delta; i > 0; i--) gains.push({ card, owner: player.id, occurrence: -i });
    }
  }
  return { losses, gains };
}

function departures({ events, state, me }: Props, before: State | null): Move[] {
  const moves: Move[] = [];
  const usedHands = events.length > 1 ? new Map<string, number>() : null;
  function send(card: string, from: Endpoint, to: Endpoint) {
    if (usedHands && from.kind === "hand" && from.owner === me) {
      from.occurrence = usedHands.get(card) ?? 0;
      usedHands.set(card, from.occurrence + 1);
    }
    const source = surface(from, card, me);
    const start = source && pose(source.node);
    if (!start) return;
    const back = from.kind === "deck" ? source.node.querySelector("img")?.src ?? "" : "";
    moves.push({ card, back, start, to });
  }
  function inHand(card: string, owner: string): Endpoint {
    const temporary: Endpoint = { kind: "transient", owner };
    if (owner === me && surface(temporary, card, me)) return temporary;
    return { kind: "hand", owner };
  }
  const { losses, gains } = before && before !== state ? equipmentChanges(before, state) : { losses: [], gains: [] };
  function equip(gain: Change, by: string) {
    const { card, owner } = gain;
    const loss = losses.findIndex(item => item.card === card && (!by || item.owner === by));
    const to: Endpoint = { kind: "equipment", owner, occurrence: gain.occurrence };
    if (loss !== -1) {
      const previous = losses.splice(loss, 1)[0]!;
      send(card, { kind: "equipment", owner: previous.owner, occurrence: previous.occurrence }, to);
      return;
    }
    const deck = deckOf(card);
    const drawn = deck && (before?.decks[deck]?.remaining ?? 0) > (state.decks[deck]?.remaining ?? 0);
    const hand = inHand(card, owner);
    send(card, drawn && (owner !== me || !surface(hand, card, me)) ? { kind: "deck", owner: deck } : hand, to);
  }
  for (const event of events) {
    if (event.visibility !== "public" && !event.to?.includes(me)) continue;
    const data = event.data ?? {};
    const card = text((data.card as { id?: unknown } | undefined)?.id) || text(data.card_id);
    const owner = text(data.player);
    if (!card || !owner) continue;
    const deck = text(data.deck) || deckOf(card);
    switch (event.type) {
      case "card_drawn":
      case "klein_drawn":
        if (!deck) break;
        send(card, { kind: "deck", owner: deck }, { kind: "hand", owner, occurrence: -1 });
        break;
      case "klein_given":
        send(card, inHand(card, owner), { kind: "transient", owner: text(data.target) });
        break;
      case "card_resolved":
      case "klein_resolved":
        if (deck) send(card, { kind: "transient", owner }, { kind: "discard", owner: deck });
        break;
      case "equipment_gained": {
        const gain = gains.findIndex(item => item.card === card && item.owner === owner);
        if (gain !== -1) equip(gains.splice(gain, 1)[0]!, text(data.by));
        break;
      }
    }
  }
  for (const gain of gains) equip(gain, "");
  for (const { card, owner, occurrence } of losses) {
    const deck = deckOf(card);
    if (deck) send(card, { kind: "equipment", owner, occurrence }, { kind: "discard", owner: deck });
  }
  return moves;
}

function contact(move: Move): Contact {
  if (move.to.kind === "equipment") return "equip";
  if (move.to.kind === "discard") return "discard";
  return move.back ? "flip" : "fan";
}

function fly(move: Move, dest: Landing, root: HTMLElement): Flight | null {
  const image = cardImage(move.card);
  if (!image) return null;
  const node = document.createElement("div");
  node.dataset.cardFlight = move.card;
  const material = document.createElement("div");
  const face = new Image();
  face.alt = "";
  face.src = image;
  const duration = move.back ? 590 : 390;
  if (move.back) {
    const back = new Image();
    back.alt = "";
    back.src = move.back;
    material.append(back);
    // Turn only the artwork edge-on. The outer plane always retains the
    // measured endpoints, including when the user moves the rack mid-flight.
    material.animate([
      { transform: "scaleX(1)", offset: .17 }, { transform: "scaleX(0)", offset: .42 }, { transform: "scaleX(1)", offset: .67 },
    ], { duration });
    face.animate([{ opacity: 0, offset: 0 }, { opacity: 0, offset: .42 }, { opacity: 1, offset: .421 }], { duration });
  }
  material.append(face);
  node.append(material);
  dest.surface.hide?.setAttribute("data-card-landing", "");
  root.append(node);
  const animation = node.animate([{ transform: move.start }, { transform: dest.end }], {
    duration, easing: "cubic-bezier(.22,.57,.26,1)", fill: "both",
  });
  face.onerror = () => animation.cancel();
  return { ...dest, move, node, animation };
}

// The queue has exactly one current scene. Store its immutable departure poses,
// not a running history of old cards, seq numbers or JSON payloads.
class SourceSnapshot extends Component<Props, unknown, Move[] | null> {
  private root = createRef<HTMLDivElement>();
  private active = new Set<Flight>();
  private contacts = new Set<Contact>();
  private generation = 0;
  private listeners?: AbortController;
  private preference?: MutationObserver;
  private resize?: ResizeObserver;
  private frame = 0;
  private watchdog = 0;

  getSnapshotBeforeUpdate(previous: Props) {
    if (!this.props.sceneKey || previous.sceneKey === this.props.sceneKey || document.hidden) return null;
    // A layout effect would observe the re-sorted survivors, not the departing copy.
    return departures(this.props, previous.state);
  }

  componentDidMount() { this.start(null); }
  componentDidUpdate(previous: Props, _: unknown, moves: Move[] | null) {
    if (previous.sceneKey !== this.props.sceneKey) this.start(moves);
    else if (this.active.size) this.retarget();
  }
  componentWillUnmount() { this.clear(); }

  private start(moves: Move[] | null) {
    this.clear();
    if (!this.props.sceneKey) return;
    const generation = this.generation;
    // StrictMode's probe mount, or a scene replaced in this same commit, must
    // produce neither a cue nor a callback. Microtasks also run in hidden tabs.
    queueMicrotask(() => {
      if (generation !== this.generation) return;
      const root = this.root.current;
      if (!root || document.hidden) return this.complete();
      const immediate = instant();
      const plans: { move: Move; dest: Landing }[] = [];
      const batch = moves ?? departures(this.props, null);
      for (let i = batch.length - 1; i >= 0; i--) {
        const move = batch[i]!;
        // The incoming copy exists only after React has committed this scene.
        if (move.to.kind === "hand" && move.to.owner === this.props.me) {
          const temporary: Endpoint = { kind: "transient", owner: move.to.owner };
          if (surface(temporary, move.card, this.props.me)) move.to = temporary;
          else {
            const next = plans.findLast(plan => plan.move.to.kind === "hand" && plan.move.card === move.card && plan.move.to.owner === move.to.owner);
            if (next) move.to.occurrence = next.move.to.occurrence! - 1;
          }
        }
        const dest = landing(move, this.props.me);
        if (!dest) continue;
        if (immediate) this.sound(contact(move));
        else plans.push({ move, dest });
      }
      for (let i = plans.length - 1; i >= 0; i--) {
        const { move, dest } = plans[i]!;
        const flight = fly(move, dest, root);
        if (!flight) continue;
        this.active.add(flight);
        flight.animation.onfinish = () => this.finish(flight, true);
        flight.animation.oncancel = () => this.finish(flight, false);
      }
      if (!this.active.size) return this.complete();
      this.watch();
      if (plans.some(({ move }) => move.back || move.to.kind === "transient")) play("slide");
    });
  }

  private sound(cue: Contact) {
    if (this.contacts.has(cue)) return;
    this.contacts.add(cue);
    play(cue);
  }

  private watch() {
    this.listeners = new AbortController();
    const { signal } = this.listeners;
    const options = { signal, passive: true };
    window.addEventListener("resize", this.retarget, options);
    window.addEventListener("scroll", this.retarget, { ...options, capture: true });
    window.visualViewport?.addEventListener("resize", this.retarget, options);
    window.visualViewport?.addEventListener("scroll", this.retarget, options);
    window.addEventListener("pagehide", this.complete, options);
    document.addEventListener("visibilitychange", this.checkPreference, options);
    reduced.addEventListener("change", this.checkPreference, options);
    this.preference = new MutationObserver(this.checkPreference);
    this.preference.observe(document.documentElement, { attributeFilter: ["data-reduced"] });
    this.resize = new ResizeObserver(this.retarget);
    for (const flight of this.active) this.resize.observe(flight.surface.node);
    // A stalled timeline must not wedge input. Normal completion is exclusively
    // animation-driven; a deliberately paused visible animation stays paused.
    this.watchdog = window.setTimeout(() => {
      for (const flight of this.active) if (flight.animation.playState !== "paused") this.finish(flight, false);
    }, 4000);
  }

  private checkPreference = () => {
    if (document.hidden || instant()) this.complete();
  };

  private retarget = () => {
    if (!this.active.size || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const changes = [];
      for (const flight of this.active) {
        const next = landing(flight.move, this.props.me);
        if (next?.surface.node === flight.surface.node && next.end === flight.end) continue;
        // This fixed plane has origin (0,0). A rotation can temporarily put
        // the whole plane outside the new viewport; its pose is still valid.
        const current = getComputedStyle(flight.node).transform;
        changes.push({ flight, next, current });
      }
      for (const { flight, next, current } of changes) {
        if (!next) { this.finish(flight, false); continue; }
        this.resize?.unobserve(flight.surface.node);
        flight.surface.hide?.removeAttribute("data-card-landing");
        flight.surface = next.surface;
        flight.end = next.end;
        this.resize?.observe(next.surface.node);
        next.surface.hide?.setAttribute("data-card-landing", "");
        const effect = flight.animation.effect as KeyframeEffect;
        // Retain the elapsed fraction. Continuous scrolling cannot restart the clock.
        const offset = effect.getComputedTiming().progress ?? 0;
        effect.setKeyframes([{ transform: current, offset }, { transform: next.end, offset: 1 }]);
      }
    });
  };

  private remove(flight: Flight) {
    this.active.delete(flight);
    flight.animation.onfinish = flight.animation.oncancel = null;
    flight.animation.cancel();
    flight.surface.hide?.removeAttribute("data-card-landing");
    flight.node.remove();
  }

  private finish(flight: Flight, landed: boolean) {
    if (!this.active.has(flight)) return;
    this.remove(flight);
    if (landed) this.sound(contact(flight.move));
    if (!this.active.size) this.complete();
  }

  private clear() {
    this.generation++;
    this.listeners?.abort();
    this.preference?.disconnect();
    this.resize?.disconnect();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    clearTimeout(this.watchdog);
    for (const flight of this.active) this.remove(flight);
    this.contacts.clear();
  }

  private complete = () => {
    const { sceneKey, onComplete } = this.props;
    this.clear();
    if (sceneKey) onComplete(sceneKey);
  };

  render() { return <div ref={this.root} className="card-motion" inert aria-hidden="true" />; }
}

export function CardMotionLayer(props: Props) {
  return createPortal(<SourceSnapshot {...props} />, document.body);
}
