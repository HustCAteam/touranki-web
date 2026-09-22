// document 级悬停面板：一张稳定的实体卡片同时承载卡面、摘要与完整规则。
import { useEffect, useSyncExternalStore } from "react";
import type { CSSProperties } from "react";

type TipSide = "left" | "right" | "top" | "bottom" | "center";
type TipLayout = "standard" | "card";

interface TipState {
  title: string;
  kicker: string;
  summary: string;
  detail: string;
  detailLabel: string;
  meta: string;
  metaLabel: string;
  image: string;
  color: string;
  layout: TipLayout;
  x: number;
  y: number;
  side: TipSide;
}

let state: TipState | null = null;
let activeHost: HTMLElement | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function place(host: HTMLElement, layout: TipLayout, hasImage: boolean): Pick<TipState, "x" | "y" | "side"> {
  const rect = host.getBoundingClientRect();
  const margin = 12;
  const gap = 12;
  const estimatedWidth = Math.min(
    layout === "card" ? 520 : hasImage ? 420 : 300,
    window.innerWidth - margin * 2,
  );
  const estimatedHeight = Math.min(
    layout === "card" ? 410 : hasImage ? 290 : 230,
    window.innerHeight - margin * 2,
  );

  if (window.innerWidth < 760) {
    return { x: window.innerWidth / 2, y: margin, side: "center" };
  }

  const roomRight = window.innerWidth - rect.right - gap;
  const roomLeft = rect.left - gap;
  if (roomRight >= estimatedWidth) {
    return {
      x: rect.right + gap,
      y: clamp(rect.top, margin, window.innerHeight - estimatedHeight - margin),
      side: "right",
    };
  }
  if (roomLeft >= estimatedWidth) {
    return {
      x: rect.left - gap,
      y: clamp(rect.top, margin, window.innerHeight - estimatedHeight - margin),
      side: "left",
    };
  }

  const centerX = clamp(
    rect.left + rect.width / 2,
    estimatedWidth / 2 + margin,
    window.innerWidth - estimatedWidth / 2 - margin,
  );
  if (rect.top - gap >= estimatedHeight) {
    return { x: centerX, y: rect.top - gap, side: "top" };
  }
  if (window.innerHeight - rect.bottom - gap >= estimatedHeight) {
    return { x: centerX, y: rect.bottom + gap, side: "bottom" };
  }
  return { x: window.innerWidth / 2, y: margin, side: "center" };
}

function show(host: HTMLElement): void {
  const title = host.dataset["tipTitle"] ?? "";
  if (!title) {
    hide();
    return;
  }

  activeHost = host;
  const image = host.dataset["tipImage"] ?? "";
  const layout: TipLayout = host.dataset["tipLayout"] === "card" ? "card" : "standard";
  state = {
    title,
    kicker: host.dataset["tipKicker"] ?? "",
    summary: host.dataset["tipSummary"] ?? "",
    detail: host.dataset["tipDetail"] ?? "",
    detailLabel: host.dataset["tipDetailLabel"] ?? "规则详情",
    meta: host.dataset["tipMeta"] ?? "",
    metaLabel: host.dataset["tipMetaLabel"] ?? "补充规则",
    image,
    color: host.dataset["tipColor"] ?? "#c9a227",
    layout,
    ...place(host, layout, Boolean(image)),
  };
  emit();
}

function hide(): void {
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
  const showCardBack = current.layout === "card" && !current.image;
  return (
    <div
      className={`tip-stack is-${current.side} layout-${current.layout}`}
      style={{ ...accentStyle, left: current.x, top: current.y }}
      role="tooltip"
    >
      <section
        className={`tip-panel tip-unified${current.image || showCardBack ? " has-art" : ""}`}
      >
        {(current.image || showCardBack) && (
          <div className="tip-art">
            {current.image ? (
              <img src={current.image} alt={`${current.title}角色卡`} />
            ) : (
              <div className="tip-card-back" aria-label="尚未公开的角色卡">
                <span />
                <strong>闘</strong>
                <small>TOURANKI</small>
              </div>
            )}
          </div>
        )}
        <div className="tip-copy">
          <header>
            {current.kicker && <span className="tip-kicker">{current.kicker}</span>}
            <strong>{current.title}</strong>
            {current.summary && <p className="tip-summary">{current.summary}</p>}
          </header>
          {current.detail && (
            <section className="tip-rule">
              <span className="tip-level-label">{current.detailLabel}</span>
              <p>{current.detail}</p>
            </section>
          )}
          {current.meta && (
            <section className="tip-rule tip-meta">
              <span className="tip-level-label">{current.metaLabel}</span>
              <p>{current.meta}</p>
            </section>
          )}
        </div>
      </section>
    </div>
  );
}
