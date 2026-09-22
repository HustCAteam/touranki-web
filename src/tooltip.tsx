// document 级多级悬停面板：一级摘要，停留后展开二级规则与三级素材信息。
import { useEffect, useSyncExternalStore } from "react";
import type { CSSProperties } from "react";

type TipSide = "left" | "right" | "center";

interface TipState {
  title: string;
  kicker: string;
  summary: string;
  detail: string;
  meta: string;
  image: string;
  color: string;
  x: number;
  y: number;
  side: TipSide;
  level: 1 | 2 | 3;
}

let state: TipState | null = null;
let activeHost: HTMLElement | null = null;
let detailTimer: number | undefined;
let metaTimer: number | undefined;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function clearTimers(): void {
  if (detailTimer !== undefined) window.clearTimeout(detailTimer);
  if (metaTimer !== undefined) window.clearTimeout(metaTimer);
  detailTimer = undefined;
  metaTimer = undefined;
}

function place(host: HTMLElement, detail: string, meta: string): Pick<TipState, "x" | "y" | "side"> {
  const rect = host.getBoundingClientRect();
  const estimatedWidth = 260;
  const roomRight = window.innerWidth - rect.right;
  const roomLeft = rect.left;
  const need = Math.min(estimatedWidth, window.innerWidth * 0.72);
  const side: TipSide =
    window.innerWidth < 760
      ? "center"
      : roomRight >= need
        ? "right"
        : roomLeft >= need
          ? "left"
          : "center";
  return {
    x: side === "right" ? rect.right + 12 : side === "left" ? rect.left - 12 : rect.left + rect.width / 2,
    y: Math.min(Math.max(rect.top, 12), Math.max(12, window.innerHeight - 430)),
    side,
  };
}

function show(host: HTMLElement): void {
  const title = host.dataset["tipTitle"] ?? "";
  if (!title) {
    hide();
    return;
  }
  activeHost = host;
  clearTimers();
  const detail = host.dataset["tipDetail"] ?? "";
  const meta = host.dataset["tipMeta"] ?? "";
  const image = host.dataset["tipImage"] ?? "";
  state = {
    title,
    kicker: host.dataset["tipKicker"] ?? "",
    summary: host.dataset["tipSummary"] ?? "",
    detail,
    meta,
    image,
    color: host.dataset["tipColor"] ?? "#c9a227",
    ...place(host, detail, meta),
    level: 1,
  };
  emit();
  if (detail || image || meta) {
    detailTimer = window.setTimeout(() => {
      if (!state || activeHost !== host) return;
      state = { ...state, level: 2 };
      emit();
    }, 260);
  }
  if (meta && (detail || image)) {
    metaTimer = window.setTimeout(() => {
      if (!state || activeHost !== host) return;
      state = { ...state, level: 3 };
      emit();
    }, 680);
  }
}

function hide(): void {
  clearTimers();
  activeHost = null;
  if (!state) return;
  state = null;
  emit();
}

function useTooltip(): TipState | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

export function TooltipLayer() {
  const current = useTooltip();

  useEffect(() => {
    const over = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const host = target.closest<HTMLElement>("[data-tip-title]");
      if (!host) {
        hide();
        return;
      }
      if (host !== activeHost) show(host);
    };
    const out = (event: PointerEvent): void => {
      if (!activeHost) return;
      const next = event.relatedTarget;
      if (next instanceof Node && activeHost.contains(next)) return;
      hide();
    };
    document.addEventListener("pointerover", over, true);
    document.addEventListener("pointerout", out, true);
    document.addEventListener("pointerdown", hide, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      document.removeEventListener("pointerover", over, true);
      document.removeEventListener("pointerout", out, true);
      document.removeEventListener("pointerdown", hide, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
      hide();
    };
  }, []);

  if (!current) return null;
  const accentStyle = { "--tip-accent": current.color } as CSSProperties;
  return (
    <>
      <div
        className={`tip-stack is-${current.side} level-${current.level}`}
        style={{ ...accentStyle, left: current.x, top: current.y }}
        role="tooltip"
      >
        <section className="tip-panel tip-primary">
          {current.kicker && <span className="tip-kicker">{current.kicker}</span>}
          <strong>{current.title}</strong>
          {current.summary && <p>{current.summary}</p>}
          {(current.detail || current.image || current.meta) && (
            <span className="tip-more">停留查看规则</span>
          )}
        </section>
      </div>
      {current.level >= 2 && (current.detail || current.image || current.meta) && (
        <div className={`tip-secondary is-${current.side}`} style={accentStyle}>
          {(current.detail || current.image) && (
            <section className="tip-panel tip-detail">
              {current.image && <img src={current.image} alt="" />}
              <div>
                <span className="tip-level-label">规则详情</span>
                {current.detail && <p>{current.detail}</p>}
              </div>
            </section>
          )}
          {current.meta && (current.level >= 3 || (!current.detail && !current.image)) && (
            <section className="tip-panel tip-meta">
              <span className="tip-level-label">补充规则</span>
              <p>{current.meta}</p>
            </section>
          )}
        </div>
      )}
    </>
  );
}
