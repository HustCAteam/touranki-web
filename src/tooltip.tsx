import { useCallback, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { autoUpdate, computePosition, flip, offset, shift, size } from "@floating-ui/dom";
import { cardFallback, ReviewedText } from "./assets.tsx";
import { cancelDrag } from "./drag.tsx";
import type { ReviewedLine } from "./reviewed-copy.ts";

type Reading = {
  host: HTMLElement;
  mode: "hover" | "focus" | "read";
  title: string;
  titleRuns?: ReviewedLine;
  reviewLines?: readonly ReviewedLine[];
};

function tipHost(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>("[data-tip-title]") : null;
}

function enlargedFace(host: HTMLElement) {
  return host.matches(".hand-card,.pending-card") ? host.querySelector<HTMLElement>(".card-face") : null;
}

// CSS transforms don't trigger ResizeObserver. Follow the painted card while
// it enlarges, but only observe layout/scroll for stationary seats and decks.
function follow(host: HTMLElement, preview: HTMLElement) {
  const face = enlargedFace(host);
  const deck = host.closest<HTMLElement>(".deck-slot");
  const target = face ?? deck ?? host.querySelector<HTMLElement>(".player-card-media") ?? host;
  const middleware = [
    offset(9), flip({ padding: 10, crossAxis: false, fallbackAxisSideDirection: "start" }), shift({ padding: 10 }),
    size({ padding: 10, apply({ availableHeight, elements }) {
      elements.floating.style.maxHeight = `${Math.max(0, availableHeight)}px`;
    } }),
  ];
  let active = true;
  preview.style.visibility = "hidden";
  const stop = autoUpdate(target, preview, () => {
    void computePosition(target, preview, { strategy: "fixed", placement: deck ? "top" : "right", middleware }).then(({ x, y }) => {
      if (active) Object.assign(preview.style, { left: `${x}px`, top: `${y}px`, visibility: "visible" });
    });
  }, { animationFrame: !!face });
  return () => { active = false; stop(); };
}

function TipContent({ reading, art }: { reading: Reading; art: boolean }) {
  const { host, title, titleRuns, reviewLines, mode } = reading;
  const data = host.dataset;
  return (
    <section className={`tip-panel${art ? " has-art" : ""}`} tabIndex={mode === "read" ? 0 : undefined}>
      {art && (
        <div className="tip-art">
          <img key={data.tipImage} src={data.tipImage} alt="" onError={cardFallback} draggable={false} />
        </div>
      )}
      <div className="tip-copy">
        <header>
          {data.tipKicker && <span className="tip-kicker">{data.tipKicker}</span>}
          <strong>{titleRuns ? <ReviewedText lines={[titleRuns]} className="tip-reviewed-title" /> : title}</strong>
          {data.tipSummary && <p className="tip-summary">{data.tipSummary}</p>}
          {reviewLines && <ReviewedText lines={reviewLines} className="tip-reviewed-copy" />}
        </header>
        {data.tipDetail && (
          <section className="tip-rule">
            <span className="tip-level-label">{data.tipDetailLabel ?? "规则"}</span>
            <p>{data.tipDetail}</p>
          </section>
        )}
        {data.tipMeta && (
          <section className="tip-rule tip-meta">
            <span className="tip-level-label">{data.tipMetaLabel ?? "补充"}</span>
            <p>{data.tipMeta}</p>
          </section>
        )}
      </div>
    </section>
  );
}

/** Passive previews never intercept play. Only a separate info control or a stationary hold opens the reader. */
export function TooltipLayer() {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const preview = useRef<HTMLDivElement>(null);
  const fade = useRef<Animation | null>(null);
  const active = useRef<Reading | null>(null);
  const suppressed = useRef<HTMLElement | null>(null);
  const dismiss = useCallback(() => {
    if (!active.current) return;
    const { host, mode } = active.current;
    // A data update can dismiss a fading tooltip after pointerout has already cleared suppression.
    suppressed.current = host.isConnected && (mode !== "hover" || host.matches(":hover")) ? host : null;
    // Close before React detaches the dialog so the browser restores focus to its opener.
    dialog.current?.close();
    active.current = null;
    setReading(null);
  }, []);

  useLayoutEffect(() => {
    let hold: number | undefined;
    let origin: PointerEvent | null = null;
    let blockClick = false;
    const stopHold = () => {
      if (hold !== undefined) window.clearTimeout(hold);
      hold = undefined;
      origin = null;
    };
    const open = (host: HTMLElement, mode: Reading["mode"]) => {
      const { tipTitle, tipTitleRuns, tipReviewLines } = host.dataset;
      if (!tipTitle || !host.isConnected || active.current?.mode === "read") return;
      if (mode === "read") {
        cancelDrag();
        suppressed.current = host;
        host.focus({ preventScroll: true });
      }
      const next: Reading = { host, mode, title: tipTitle };
      if (tipTitleRuns) next.titleRuns = JSON.parse(tipTitleRuns);
      if (tipReviewLines) next.reviewLines = JSON.parse(tipReviewLines);
      active.current = next;
      setReading(next);
    };
    const down = (event: PointerEvent) => {
      stopHold();
      blockClick = false;
      if (active.current?.mode === "read") return;
      dismiss();
      const host = tipHost(event.target);
      suppressed.current = host;
      if (!host || event.button !== 0 || !event.isPrimary || event.pointerType === "mouse") return;
      origin = event;
      hold = window.setTimeout(() => {
        stopHold();
        if (!host.isConnected) return;
        blockClick = true;
        open(host, "read");
      }, 480);
    };
    const move = (event: PointerEvent) => {
      if (!origin || origin.pointerId !== event.pointerId) return;
      const dx = event.clientX - origin.clientX;
      const dy = event.clientY - origin.clientY;
      if (dx * dx + dy * dy >= 36) stopHold();
    };
    const context = (event: MouseEvent) => {
      if (origin || blockClick) event.preventDefault();
    };
    const click = (event: MouseEvent) => {
      if (blockClick && event.detail > 0) {
        blockClick = false;
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      const host = tipHost(event.target);
      if (!host?.hasAttribute("data-tip-open") || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      open(host, "read");
    };
    const over = (event: PointerEvent) => {
      if (event.pointerType === "touch" || event.buttons || active.current?.mode === "read") return;
      const host = tipHost(event.target);
      if (!host || host === suppressed.current) return;
      if (host === active.current?.host) {
        if (fade.current && fade.current.playbackRate < 0) fade.current.reverse();
        return;
      }
      open(host, "hover");
    };
    const leave = () => {
      if (fade.current) {
        if (fade.current.playbackRate > 0) fade.current.reverse();
      } else dismiss();
    };
    const out = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const host = tipHost(event.target);
      if (!host || (event.relatedTarget instanceof Node && host.contains(event.relatedTarget))) return;
      if (active.current?.mode === "hover" && active.current.host === host) leave();
      if (suppressed.current === host && active.current?.mode !== "read") suppressed.current = null;
    };
    const focus = (event: FocusEvent) => {
      const host = tipHost(event.target);
      if (host && host !== suppressed.current) open(host, "focus");
    };
    const blur = (event: FocusEvent) => {
      const host = tipHost(event.target);
      if (active.current?.mode === "focus" && active.current.host === host) leave();
      if (host === suppressed.current && active.current?.mode !== "read") suppressed.current = null;
    };
    const key = (event: KeyboardEvent) => {
      stopHold();
      if (event.key === "Escape" && active.current) {
        event.preventDefault();
        dismiss();
        return;
      }
      if (event.key !== "Enter" && event.key !== " ") return;
      const host = tipHost(event.target);
      if (active.current?.mode === "read" && event.repeat) event.preventDefault();
      if (!host?.hasAttribute("data-tip-open")) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) open(host, "read");
    };
    const reset = () => {
      stopHold();
      dismiss();
    };
    const events = new AbortController();
    const options = { capture: true, signal: events.signal };
    document.addEventListener("pointerdown", down, options);
    document.addEventListener("pointermove", move, options);
    document.addEventListener("pointerup", stopHold, options);
    document.addEventListener("pointercancel", stopHold, options);
    document.addEventListener("contextmenu", context, options);
    document.addEventListener("click", click, options);
    document.addEventListener("pointerover", over, options);
    document.addEventListener("pointerout", out, options);
    document.addEventListener("focusin", focus, options);
    document.addEventListener("focusout", blur, options);
    document.addEventListener("keydown", key, options);
    document.addEventListener("visibilitychange", reset, options);
    window.addEventListener("blur", reset, { signal: events.signal });
    return () => {
      events.abort();
      stopHold();
    };
  }, [dismiss]);

  useLayoutEffect(() => {
    if (!reading) return;
    const { host, mode } = reading;
    // A room change can detach an entire subtree without a pointerout/focusout.
    const observer = new MutationObserver((changes) => {
      if (!host.isConnected || changes.some((change) => change.attributeName?.startsWith("data-tip-"))) dismiss();
    });
    observer.observe(host, { attributes: true });
    for (let node = host.parentElement; node; node = node.parentElement) observer.observe(node, { childList: true });
    const modal = dialog.current;
    const describedBy = host.getAttribute("aria-describedby");
    if (modal) modal.showModal();
    else host.setAttribute("aria-describedby", describedBy ? `${describedBy} ${id}` : id);
    const node = preview.current;
    const stop = node && follow(host, node);
    if (node && mode !== "read" && !document.documentElement.hasAttribute("data-reduced") && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const animation = node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: "ease-out", fill: "both" });
      fade.current = animation;
      animation.onfinish = () => {
        if (animation.playbackRate < 0 && active.current === reading) {
          dismiss();
          suppressed.current = null;
        }
      };
    }
    return () => {
      observer.disconnect();
      stop?.();
      fade.current?.cancel();
      fade.current = null;
      if (modal) modal.close();
      else if (describedBy === null) host.removeAttribute("aria-describedby");
      else host.setAttribute("aria-describedby", describedBy);
    };
  }, [reading, dismiss, id]);

  if (!reading) return null;
  const { host, title, mode } = reading;
  const art = !!host.dataset.tipImage && (mode !== "hover" || !enlargedFace(host));
  const className = `tip-stack layout-${host.dataset.tipLayout ?? "standard"}${art ? " has-art" : ""}`;
  const accent = { "--tip-accent": host.dataset.tipColor } as CSSProperties;
  if (mode === "read") {
    return (
      <dialog
        ref={dialog}
        className={className}
        style={accent}
        aria-label={title}
        onCancel={dismiss}
        onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}
      >
        <button className="tip-close" type="button" aria-label="关闭说明" onClick={dismiss}>×</button>
        <TipContent reading={reading} art={art} />
      </dialog>
    );
  }
  return createPortal(
    <div ref={preview} id={id} role="tooltip" className={className} style={accent}>
      <TipContent reading={reading} art={art} />
    </div>,
    host.closest("dialog") ?? document.body,
  );
}
