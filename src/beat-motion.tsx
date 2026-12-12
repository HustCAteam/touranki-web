import { Component, createRef } from "react";
import { play } from "./audio.ts";
import type { Cue } from "./audio.ts";
import type { GameEvent } from "./types.ts";
import "./beat-motion.css";

interface Props {
  beatKey: string;
  event: GameEvent | null;
  impacts: GameEvent[];
  duration: number;
  heldDice: boolean;
  onFinish: (key: string) => void;
}

function actor(id: unknown, piece = false) {
  if (typeof id !== "string") return null;
  const selector = `[data-player-id="${CSS.escape(id)}"]`;
  return (piece && document.querySelector<HTMLElement>(`.player-piece${selector}`)) ||
    document.querySelector<HTMLElement>(`.player-panel${selector} .player-card-media`);
}

function center(rect: DOMRect) {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function impactText(hit: GameEvent) {
  const value = hit.data?.amount;
  if (value === undefined) return hit.type === "heal" ? "回复" : "受伤";
  if (value === 0) return hit.type === "heal" ? "+0" : "挡";
  return `${hit.type === "heal" ? "+" : "−"}${value}`;
}

// The old location disappears during React's mutation pass. Capture only the
// moving counter, then animate its real replacement back from this position.
export class BeatMotion extends Component<Props, object, DOMRect | null> {
  private readonly layer = createRef<HTMLDivElement>();
  private stop?: () => void;

  override getSnapshotBeforeUpdate(previous: Props) {
    const { beatKey, event } = this.props;
    return previous.beatKey !== beatKey && event?.type === "move"
      ? actor(event.data?.player, true)?.getBoundingClientRect() ?? null : null;
  }

  override componentDidUpdate(previous: Props, _: object, source: DOMRect | null) {
    if (previous.beatKey !== this.props.beatKey) this.start(source);
  }
  override componentDidMount() { this.start(null); }
  override componentWillUnmount() { this.stop?.(); }

  private start(source: DOMRect | null) {
    this.stop?.();
    const { beatKey, event, heldDice, duration, impacts } = this.props;
    if (!beatKey || !event || !duration || document.hidden) return;
    const life = new AbortController();
    const { signal } = life;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const reduced = motion.matches || document.documentElement.hasAttribute("data-reduced");
    const running: Animation[] = [];
    const layer = this.layer.current!;
    const animate = (node: Element, keys: Keyframe[], ms: number, delay = 0, easing = "ease-out") => {
      const animation = node.animate(keys, { duration: ms, delay, fill: "backwards", easing });
      running.push(animation);
      return animation;
    };
    const finish = () => {
      if (signal.aborted) return;
      this.stop?.();
      this.props.onFinish(beatKey);
    };
    this.stop = () => {
      life.abort();
      for (const animation of running) animation.cancel();
    };
    // StrictMode discards the first mount before this microtask. Never replay a
    // held die or schedule contact audio across a cancelled flight.
    const sound = (cue: Cue, after?: Animation) => {
      const fire = () => { if (!signal.aborted) play(cue); };
      if (after) void after.finished.then(fire, () => {});
      else queueMicrotask(fire);
    };
    const data = event.data ?? {};
    const caption = document.querySelector<HTMLElement>(".table-focus [data-beat-caption]");
    if (caption && event.type === "dice_rolled" && !heldDice && !reduced) {
      animate(caption, [{opacity:0},{opacity:1}], duration*.16, duration*.62);
    } else if (caption) animate(caption, reduced ? [{opacity:.94},{opacity:1}] : [
      { opacity:.35, transform:"translateY(4px)" }, { opacity:1, transform:"none", offset:.18 },
      { opacity:1, offset:.9 }, { opacity:.88 },
    ], duration);
    switch (event.type) {
      case "game_started":
        sound("open");
        if (!reduced) {
          const faces = document.querySelectorAll(".player-panel .player-card-media");
          for (const [i,face] of faces.entries()) {
            const seat = Number(face.closest<HTMLElement>(".player-panel")!.style.getPropertyValue("--seat"));
            const fall = animate(face, [{transform:"translateY(-28px)",opacity:0},{transform:"none",opacity:1}],
              Math.min(280, duration * .36), seat * Math.min(90, duration * .62 / faces.length));
            if (i % 3 === 0) sound("deal",fall);
          }
        }
        break;
      case "turn_started": sound("turn"); break;
      case "move": {
        const counter = actor(data.player, true);
        if (reduced || !counter) { sound("land"); break; }
        const to = center(counter.getBoundingClientRect());
        const from = source ? center(source) : to;
        const x = from.x - to.x, y = from.y - to.y;
        const ms = Math.min(duration, 420);
        sound("move");
        const flight = animate(counter, [
          { transform:`translate(${x}px, ${y}px)` },
          { transform:`translate(${x*.46}px, ${y*.46 - Math.min(60,innerHeight*.07)}px) scale(1.18)`,offset:.49 },
          { transform:"translateY(2px)",offset:.92 }, { transform:"none" },
        ], ms);
        const link = counter.closest(".area")?.querySelector(".range-link");
        if (link) animate(link,[{opacity:.2},{opacity:1}],ms);
        sound("land",flight);
        break;
      }
      case "dice_rolled": {
        if (heldDice) break;
        const dice = document.querySelectorAll(".sequence-dice .effect-die");
        for (const [i,die] of dice.entries()) {
          if (reduced) { sound("die"); continue; }
          const d4 = die.classList.contains("die-d4");
          const side = d4 ? -1 : 1;
          const body = die.querySelector(".die-body")!;
          const delay = i * duration * .045;
          const flight = duration * .48;
          // Translation is outside the perspective plane. At contact only the
          // remaining angular momentum and two diminishing rebounds survive.
          const cast = animate(die.querySelector(".die-model")!, [
            { transform:`translate(${side*6}%,-7%)`, easing:"cubic-bezier(.2,.62,.57,1)" },
            { transform:`translate(${side*32}%,${d4 ? -57 : -41}%)`, offset:.42, easing:"cubic-bezier(.45,0,.77,.4)" },
            { transform:"translate(0,0)" },
          ], flight, delay, "linear");
          sound("die",cast);
          animate(die, [
            { transform:"none", easing:"ease-out" },
            { transform:`translate(${side*6}%,-14%)`, offset:.27, easing:"ease-in" },
            { transform:`translate(${side*4}%,0)`, offset:.56, easing:"ease-out" },
            { transform:`translate(${side*1.5}%,-4%)`, offset:.74, easing:"ease-in" },
            { transform:"none" },
          ], duration*.32, delay + flight, "linear");
          // One axis-angle track, not independent Euler angles: a rigid tumble
          // through one turn, a short recoil and a return to the level base.
          const pose = (angle: number) => `var(--view) rotate3d(1,${side*.47},${side*.72},${angle}deg)`;
          animate(body, [
            { transform:pose(-360) }, { transform:pose(-32), offset:.60, easing:"ease-out" },
            { transform:pose(8), offset:.79, easing:"ease-in-out" }, { transform:pose(0) },
          ], duration*.8, delay, "linear");
          const inlay = body.querySelector(".die-inlay");
          const number = body.querySelector("b");
          if (inlay && number) {
            animate(inlay, [{opacity:1},{opacity:0}], duration*.1, delay + flight);
            animate(number, [{opacity:0},{opacity:1}], duration*.1, delay + flight);
          }
        }
        break;
      }
      case "ability":
      case "ability_used": sound("skill"); break;
      case "protection": {
        sound("guard");
        const shield = actor(data.player);
        if (shield && !reduced) animate(shield,[{transform:"scale(1.13)", opacity:.6},{transform:"none",opacity:1}],220);
        break;
      }
      case "revealed": sound("reveal"); break;
      case "died": sound("out"); break;
      case "klein_resolved": sound("confirm"); break;
      case "turn_ended": sound("pass"); break;
    }
    // Read the entire group first. A single attack may include the attacker,
    // a recovery, and several different victims in the same frame.
    const targets = impacts.map((hit,index) => {
      const node = actor(hit.data?.player);
      const by = actor(hit.data?.by, true);
      return { hit, node, badge: layer.children[index] as HTMLElement,
        to: node && center(node.getBoundingClientRect()), from: by && center(by.getBoundingClientRect()) };
    });
    let struck = false;
    for (const [i,entry] of targets.entries()) {
      const { hit, node, badge, to, from } = entry;
      if (!node || !to) continue;
      const heal = hit.type === "heal";
      const amount = hit.data?.amount;
      const delay = reduced ? 0 : Math.min(130, i*34);
      const attack = !heal && hit.data?.cause === "attack";
      badge.style.left = `${Math.max(25,Math.min(innerWidth-25,to.x))}px`;
      badge.style.top = `${Math.max(32,Math.min(innerHeight-30,to.y))}px`;
      const text = badge.lastElementChild!;
      const line = badge.firstElementChild as HTMLElement;
      let slash: Animation | undefined;
      if (attack && !reduced && from && hit.data?.player !== hit.data?.by) {
        if (!struck) { sound("attack"); struck = true; }
        const dx = from.x - to.x, dy = from.y - to.y;
        const angle = Math.atan2(dy,dx);
        const length = Math.min(Math.hypot(dx,dy),Math.min(innerWidth,innerHeight)*.26);
        line.style.width = `${length}px`;
        slash = animate(line,[
          { transform:`rotate(${angle}rad) translateX(75%) scaleX(.05)`,opacity:0 },
          { transform:`rotate(${angle}rad) translateX(10%) scaleX(1)`,opacity:1,offset:.75 },
          { transform:`rotate(${angle}rad) scaleX(.35)`,opacity:1 },
        ],95,delay);
      }
      const at = delay + (slash ? 95 : 0);
      if (!reduced) {
        animate(node,heal ? [{transform:"translateY(-5px)"},{transform:"none"}] : [
          {transform:"translateX(-5px)"}, {transform:"translateX(-5px)",offset:.24},
          {transform:"translateX(3px)",offset:.5},{transform:"none"},
        ],220,at);
        animate(text,[{opacity:0,transform:"scale(.65)"},{opacity:1,transform:"scale(1.2)",offset:.13},
          {opacity:1,transform:`translateY(${heal ? -18 : -6}px)`,offset:.76},{opacity:0,transform:"translateY(-20px)"}],Math.max(220,duration-at),at);
      }
      if (i < 3) sound(heal ? "heal" : amount === 0 ? "guard" : Number(amount) > 2 ? "heavy" : "hit",slash);
    }
    if (!running.length) return; // No rendered endpoint: projection's finite deadline still applies.
    window.addEventListener("resize",finish,{signal});
    document.addEventListener("visibilitychange",finish,{signal});
    motion.addEventListener("change",finish,{signal});
    void Promise.all(running.map(a => a.finished)).then(finish,finish);
  }

  override render() {
    if (!this.props.beatKey || !this.props.event) return null;
    return <div className="impact-layer" ref={this.layer} aria-hidden="true">
      {this.props.impacts.map((hit,i) => <span className={`impact impact-${hit.type}`} key={`${this.props.beatKey}:${i}`} data-hit={String(hit.data?.player ?? "")}>
        <i/><b>{impactText(hit)}</b>
      </span>)}
    </div>;
  }
}
