// 全局悬停提示层。
//
// 为什么不用 CSS ::after：卡片/面板都带 transform（倾斜），会各自创建层叠上下文，
// 提示被关在卡片内部、被相邻元素盖住。这里改成 document 级的单层 fixed 提示，
// 由 pointerover 捕获 [data-tip]，位置按目标矩形算，并在视口边缘自动翻转/收边。

import { useEffect, useSyncExternalStore } from "react";

interface TipState {
  text: string;
  x: number;
  y: number;
  above: boolean;
}

let state: TipState | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function show(target: HTMLElement, text: string): void {
  const rect = target.getBoundingClientRect();
  const above = rect.top > 96;
  state = {
    text,
    x: Math.min(Math.max(rect.left + rect.width / 2, 140), window.innerWidth - 140),
    y: above ? rect.top - 10 : rect.bottom + 10,
    above,
  };
  emit();
}

function hide(): void {
  if (!state) return;
  state = null;
  emit();
}

/** useTooltip 订阅当前提示（只在 TooltipLayer 里用）。 */
export function useTooltip(): TipState | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

export function TooltipLayer() {
  const tip = useTooltip();

  useEffect(() => {
    const over = (event: PointerEvent): void => {
      const host = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-tip]");
      const text = host?.dataset["tip"] ?? "";
      if (host && text) show(host, text);
      else hide();
    };
    const out = (): void => hide();
    document.addEventListener("pointerover", over, true);
    document.addEventListener("pointerdown", out, true);
    window.addEventListener("scroll", out, true);
    return () => {
      document.removeEventListener("pointerover", over, true);
      document.removeEventListener("pointerdown", out, true);
      window.removeEventListener("scroll", out, true);
    };
  }, []);

  if (!tip) return null;
  return (
    <div
      className={`tip-layer${tip.above ? " is-above" : " is-below"}`}
      style={{ left: tip.x, top: tip.y }}
      role="tooltip"
    >
      {tip.text}
    </div>
  );
}
