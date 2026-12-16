import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface WhTooltipProps {
  /** Gold heading; omit for body-only tips. */
  title?: string;
  /** Main tip text (plain; markup already stripped by caller). */
  body?: string;
  children: ReactNode;
  /** Hover delay before showing (ms). */
  delay?: number;
  /** Prefer side relative to the trigger. */
  prefer?: "top" | "bottom";
  className?: string;
  /** Extra classes on the hover target wrapper. */
  wrapClassName?: string;
}

interface TipPos {
  top: number;
  left: number;
  placement: "top" | "bottom";
}

const PAD = 10;
const GAP = 8;

function place(rect: DOMRect, tip: DOMRect, prefer: "top" | "bottom"): TipPos {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = rect.left + rect.width / 2 - tip.width / 2;
  left = Math.max(PAD, Math.min(left, vw - tip.width - PAD));

  const above = rect.top - tip.height - GAP;
  const below = rect.bottom + GAP;
  let placement: "top" | "bottom" = prefer;
  let top = prefer === "top" ? above : below;

  if (prefer === "top" && above < PAD && below + tip.height <= vh - PAD) {
    placement = "bottom";
    top = below;
  } else if (prefer === "bottom" && below + tip.height > vh - PAD && above >= PAD) {
    placement = "top";
    top = above;
  } else {
    top = Math.max(PAD, Math.min(top, vh - tip.height - PAD));
  }

  return { top, left, placement };
}

/**
 * Floating tip for encyclopedia stats (replaces native `title`).
 * Portals to `document.body` so panel overflow does not clip it.
 */
export default function WhTooltip({
  title,
  body,
  children,
  delay = 220,
  prefer = "top",
  className,
  wrapClassName,
}: WhTooltipProps) {
  const tipId = useId();
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<TipPos | null>(null);

  const text = (body ?? "").trim();
  const heading = (title ?? "").trim();
  const enabled = Boolean(heading || text);

  const clearTimer = useCallback(() => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const hide = useCallback(() => {
    clearTimer();
    setOpen(false);
    setPos(null);
  }, [clearTimer]);

  const show = useCallback(() => {
    if (!enabled) return;
    clearTimer();
    timerRef.current = window.setTimeout(() => setOpen(true), delay);
  }, [clearTimer, delay, enabled]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  useEffect(() => {
    if (!open || !anchorRef.current || !tipRef.current) return;

    const update = () => {
      const anchor = anchorRef.current;
      const tip = tipRef.current;
      if (!anchor || !tip) return;
      // `display: contents` has no box — measure the first real child instead.
      const target =
        anchor.firstElementChild instanceof HTMLElement ? anchor.firstElementChild : anchor;
      setPos(place(target.getBoundingClientRect(), tip.getBoundingClientRect(), prefer));
    };

    update();
    // Re-measure once fonts/layout settle.
    const raf = window.requestAnimationFrame(update);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [open, prefer, hide, heading, text]);

  if (!enabled) return <>{children}</>;

  const style: CSSProperties = pos
    ? { top: pos.top, left: pos.left, visibility: "visible" }
    : { top: 0, left: 0, visibility: "hidden" };

  return (
    <>
      <span
        ref={anchorRef}
        className={wrapClassName ?? "wh-tooltip-anchor"}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        aria-describedby={open ? tipId : undefined}
      >
        {children}
      </span>
      {open &&
        createPortal(
          <div
            id={tipId}
            ref={tipRef}
            role="tooltip"
            className={`wh-tooltip${pos ? ` wh-tooltip-${pos.placement}` : ""}${className ? ` ${className}` : ""}`}
            style={style}
          >
            {heading ? <div className="wh-tooltip-title">{heading}</div> : null}
            {text ? <div className="wh-tooltip-body">{text}</div> : null}
          </div>,
          document.body,
        )}
    </>
  );
}
