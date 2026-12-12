// 拖动与点源再点目标共用一次授权。只有开始、选中和收束会通知 React。
import { useLayoutEffect, useSyncExternalStore } from "react";
import { CardBack, cardFallback } from "./assets.tsx";
import { table } from "./store.ts";
import type { LegalAction } from "./types.ts";
import "./drag.css";

export interface DropPayload {
  label: string;
  image?: string | null | undefined;
  back?: string | undefined;
  visual?: "spell" | undefined;
  actions: Map<string, LegalAction>;
  /** 一个落点有多种选择时保存全部原件，包含 actions 中的首项。 */
  choices?: Map<string, LegalAction[]>;
}

export type DragState =
  | { payload: DropPayload; active: false }
  | { payload: DropPayload; active: true; width: number; height: number; source: HTMLElement };

type Submit = (action: LegalAction, recipient?: string) => void;
type Choose = (actions: LegalAction[]) => void;
interface Gesture {
  payload: DropPayload;
  authority: number;
  submit: Submit;
  choose: Choose | undefined;
  stop: AbortController;
  unsubscribe: () => void;
}

let gesture: Gesture | null = null;
let state: DragState | null = null;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function publish(next: DragState | null) {
  state = next;
  for (const listener of listeners) listener();
}
export function useDrag(): DragState | null {
  return useSyncExternalStore(subscribe, () => state);
}

export const tableDropId = "table";
const PLAYER_PREFIX = "player:";
export function playerDropId(playerId: string): string {
  return PLAYER_PREFIX + playerId;
}
export function placeDropId(slot: number): string {
  return `place:${slot}`;
}

// 即使按住期间被撤权，浏览器仍可能在松手后把 click 送到新界面。
// 只拦截同一次指针输入；下一次按下和键盘产生的 click 均独立。
let blockClick = false;
let targetPressed = false;
let ghost: HTMLDivElement | null = null;
let transform = "";

export function cancelDrag(): void {
  if (!gesture) return;
  if (targetPressed) blockClick = true;
  gesture.stop.abort();
  gesture.unsubscribe();
  gesture = null;
  if (state?.active) state.source.classList.remove("is-drag-source");
  if (state) publish(null);
}

function begin(payload: DropPayload, submit?: Submit, choose?: Choose): Gesture {
  cancelDrag();
  const { authority } = table.getSnapshot();
  const stop = new AbortController();
  const { signal } = stop;
  const unsubscribe = table.subscribe(() => {
    const latest = table.getSnapshot();
    if (authority !== latest.authority || latest.sending || latest.frames.length) cancelDrag();
  });
  window.addEventListener("blur", cancelDrag, { signal });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") cancelDrag();
  }, { capture: true, signal });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) cancelDrag();
  }, { signal });
  gesture = { payload, authority, submit: submit ?? ((action, recipient) => table.send(action, authority, recipient)), choose, stop, unsubscribe };
  return gesture;
}

function finish(current: Gesture, id: string | undefined): void {
  const { payload, submit, choose, authority } = current;
  cancelDrag();
  if (!id || authority !== table.getSnapshot().authority) return;
  const choices = payload.choices?.get(id);
  if (choices) {
    choose?.(choices);
    return;
  }
  const action = payload.actions.get(id);
  if (!action) return;
  if (payload.visual === "spell" && choose) choose([action]);
  else if (action.type === "play_card" && id.startsWith(PLAYER_PREFIX)) submit(action, id.slice(PLAYER_PREFIX.length));
  else submit(action);
}

export function dropTap(id: string): void {
  if (state && !state.active && gesture?.payload.actions.has(id)) finish(gesture, id);
}

function tapSource(current: Gesture): void {
  const { payload, stop } = current;
  if (payload.actions.has(tableDropId)) return finish(current, tableDropId);
  // Tapping a spell picks it up, even when only one target is legal.
  if (payload.visual !== "spell" && payload.actions.size === 1) {
    finish(current, payload.actions.keys().next().value);
    return;
  }
  window.addEventListener("pointercancel", cancelDrag, { capture: true, signal: stop.signal });
  publish({ payload, active: false });
}

/** 键盘与辅助技术激活源物件，与指针轻触完全相同。 */
export function armDrag(payload: DropPayload, submit?: Submit, choose?: Choose): void {
  if (!payload.actions.size) return;
  if (state?.payload === payload) cancelDrag();
  else tapSource(begin(payload, submit, choose));
}

export function startDrag(event: React.PointerEvent, payload: DropPayload, submit?: Submit, choose?: Choose): void {
  if (event.button !== 0 || !event.isPrimary || !payload.actions.size) return;
  const host = event.currentTarget as HTMLElement;
  const target = event.target as Element;
  if (target.closest("[data-tip-open]") || target.closest("dialog") !== host.closest("dialog")) return;
  const { pointerId, clientX: startX, clientY: startY } = event;
  const touch = event.pointerType === "touch" || event.pointerType === "pen";
  if (!touch) event.preventDefault();
  blockClick = true;
  const toggle = state?.payload === payload;
  const current = begin(payload, submit, choose);
  const source = (payload.image || payload.back) ? host.querySelector<HTMLElement>("img.card-face, img") ?? host : host;
  // The hand's enlarged hover artwork isn't the size or anchor of the card in flight.
  const rect = (payload.actions.has(tableDropId) ? host : source).getBoundingClientRect();
  const panX = touch && getComputedStyle(host).touchAction.includes("pan-x");
  const pointer = new AbortController();
  const options = { signal: pointer.signal, capture: true };
  current.stop.signal.addEventListener("abort", () => pointer.abort());
  let moved = false;

  window.addEventListener("pointermove", (move) => {
    if (move.pointerId !== pointerId) return;
    const dx = move.clientX - startX;
    const dy = move.clientY - startY;
    if (!moved && dx * dx + dy * dy < 36) return;
    if (!host.isConnected || (!moved && panX && Math.abs(dx) >= Math.abs(dy))) {
      cancelDrag();
      return;
    }
    transform = `translate3d(${rect.left + dx}px,${rect.top + dy}px,0)`;
    if (!moved) {
      moved = true;
      source.classList.add("is-drag-source");
      publish({ payload, active: true, width: rect.width, height: rect.height, source });
    } else if (ghost) {
      ghost.style.transform = transform;
    }
  }, options);

  window.addEventListener("pointerup", (up) => {
    if (up.pointerId !== pointerId) return;
    pointer.abort();
    if (!host.isConnected) {
      cancelDrag();
    } else if (moved) {
      const hit = document.elementFromPoint(up.clientX, up.clientY);
      finish(current, hit?.closest<HTMLElement>("[data-drop]")?.dataset["drop"]);
    } else if (toggle || Math.hypot(up.clientX - startX, up.clientY - startY) >= 6) {
      cancelDrag();
    } else {
      tapSource(current);
    }
  }, options);
  window.addEventListener("pointercancel", (cancel) => {
    if (cancel.pointerId === pointerId) cancelDrag();
  }, options);
  window.addEventListener("scroll", cancelDrag, options);
  window.addEventListener("resize", cancelDrag, options);
}

function attachGhost(node: HTMLDivElement | null) {
  ghost = node;
  if (node) node.style.transform = transform;
}

export function TableDrop() {
  const drag = useDrag();
  if (!drag?.active || !drag.payload.actions.has(tableDropId)) return null;
  return <div data-drop={tableDropId} className="table-drop"><strong>在此出牌</strong></div>;
}

export function DragGhost() {
  const drag = useDrag();
  useLayoutEffect(() => {
    const guard = new AbortController();
    const options = { signal: guard.signal, capture: true };
    window.addEventListener("pointerdown", (event) => {
      if (!event.isPrimary) return;
      blockClick = false;
      targetPressed = state?.active === false;
    }, options);
    const suppress = (event: MouseEvent) => {
      if (event.detail === 0) return;
      targetPressed = false;
      if (blockClick) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener("click", suppress, options);
    window.addEventListener("dblclick", suppress, options);
    return () => {
      guard.abort();
      cancelDrag();
      blockClick = targetPressed = false;
    };
  }, []);
  if (!drag) return null;
  const { payload } = drag;
  if (!drag.active) return <span className="drag-ghost is-armed sr-only" role="status">{payload.label}，请选择目标</span>;
  return (
    <div ref={attachGhost} className={`drag-ghost is-active${payload.image || payload.back ? " is-card" : payload.visual === "spell" ? " is-spell" : " is-object"}`}
      style={{ width: drag.width, height: drag.height }} aria-hidden="true">
      {payload.image ? (
        <img src={payload.image} alt="" draggable={false} onError={cardFallback} />
      ) : payload.back ? (
        <CardBack deck={payload.back} />
      ) : null}
      <span>{payload.label}</span>
    </div>
  );
}
