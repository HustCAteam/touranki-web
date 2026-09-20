// 拖拽层：把「合法动作」做成可以拖到目标上的手势（三国杀式的桌游操作）。
//
// 设计：合法性完全来自 Core 下发的 legal_actions；这里只是把每条 action 翻译成
// 「某个可拖元素 → 某个落点」的映射。没有拖动（点一下）时，若只有唯一落点就直接执行，
// 否则进入「持牌待放」状态，下一次点落点即执行。触摸与鼠标共用 pointer 事件。

import { useSyncExternalStore } from "react";

import { table } from "./store.ts";

export interface DropPayload {
  /** 拖动时跟随指针的提示文字。 */
  label: string;
  /** 卡面图片（有实物卡面时用图）。 */
  image?: string | null | undefined;
  /** 落点 id → 要回发的 action。 */
  actions: Map<string, Record<string, unknown>>;
}

export interface DragState {
  payload: DropPayload;
  x: number;
  y: number;
  active: boolean;
}

let state: DragState | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function useDrag(): DragState | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

export function playerDropId(playerId: string): string {
  return `player:${playerId}`;
}

export function placeDropId(slot: number): string {
  return `place:${slot}`;
}

function dropIdAt(x: number, y: number): string | null {
  const element = document.elementFromPoint(x, y);
  return element?.closest<HTMLElement>("[data-drop]")?.dataset["drop"] ?? null;
}

function fire(action: Record<string, unknown> | undefined): void {
  if (action) table.send(action);
}

/** dropTap 供落点在「持牌待放」状态下被点击时调用。 */
export function dropTap(id: string): void {
  const payload = state?.payload;
  if (!payload) return;
  const action = payload.actions.get(id);
  if (!action) return;
  state = null;
  emit();
  fire(action);
}

export function cancelDrag(): void {
  if (!state) return;
  state = null;
  emit();
}

export function startDrag(event: React.PointerEvent, payload: DropPayload): void {
  if (event.button !== 0 || payload.actions.size === 0) return;
  event.preventDefault();
  const startX = event.clientX;
  const startY = event.clientY;
  let moved = false;

  const onMove = (moveEvent: PointerEvent): void => {
    if (!moved && Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 6) return;
    moved = true;
    state = { payload, x: moveEvent.clientX, y: moveEvent.clientY, active: true };
    emit();
  };

  const onUp = (upEvent: PointerEvent): void => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);

    if (moved) {
      const id = dropIdAt(upEvent.clientX, upEvent.clientY);
      const action = id ? payload.actions.get(id) : undefined;
      state = null;
      emit();
      fire(action);
      return;
    }

    if (payload.actions.size === 1) {
      const only = [...payload.actions.values()][0];
      state = null;
      emit();
      fire(only);
      return;
    }

    // 未拖动：进入/退出「持牌待放」。
    state = state?.payload === payload ? null : { payload, x: startX, y: startY, active: false };
    emit();
  };

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
}

/** DragGhost 是跟随指针（或停在原地）的拖拽提示。 */
export function DragGhost() {
  const drag = useDrag();
  if (!drag) return null;
  return (
    <div
      className={`drag-ghost${drag.active ? " is-active" : " is-armed"}`}
      style={{ left: drag.x, top: drag.y }}
      aria-hidden="true"
    >
      {drag.payload.image ? <img src={drag.payload.image} alt="" draggable={false} /> : null}
      <span className="drag-label">{drag.payload.label}</span>
    </div>
  );
}
