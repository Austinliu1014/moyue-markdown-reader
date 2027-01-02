import { useEffect, useRef, type RefObject } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { t } from "../../i18n";
import type { Locale } from "../../types/domain";

export function PageArrows({ index, count, onChange, locale, chapters }: {
  index: number; count: number; onChange(index: number): void; locale: Locale; chapters?: boolean;
}) {
  return <>
    <button type="button" className="icon-button" disabled={index === 0}
      aria-label={t(locale, chapters ? "previousChapter" : "previous")} onClick={() => onChange(index - 1)}>
      <ChevronLeft size={18} />
    </button>
    <button type="button" className="icon-button" disabled={index >= count - 1}
      aria-label={t(locale, chapters ? "nextChapter" : "next")} onClick={() => onChange(index + 1)}>
      <ChevronRight size={18} />
    </button>
  </>;
}

export function pageRange(index: number, count: number, columns: number) {
  const first = Math.floor(index / columns) * columns;
  return { first, last: Math.min(first + columns, count) - 1, groups: Math.ceil(count / columns) };
}

export function usePageTurns(view: RefObject<HTMLElement | null>, active: boolean, turn: (by: number) => void) {
  const callback = useRef(turn);
  callback.current = turn;
  useEffect(() => {
    const target = view.current;
    if (!active || !target) return;
    let start: Touch | undefined;
    let lastWheel = -Infinity;
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
        document.querySelector('[role="dialog"]') ||
        (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable=true]"))) return;
      const next = event.key === "ArrowRight" || event.key === "PageDown";
      if (!next && event.key !== "ArrowLeft" && event.key !== "PageUp") return;
      event.preventDefault();
      callback.current(next ? 1 : -1);
    }
    function touchStart(e: TouchEvent) {
      start = e.touches.length === 1 ? e.touches[0] : undefined;
    }
    function touchEnd(e: TouchEvent) {
      if (!start || e.touches.length || !window.getSelection()?.isCollapsed) return;
      const dx = start.clientX - e.changedTouches[0].clientX;
      const dy = start.clientY - e.changedTouches[0].clientY;
      if (Math.abs(dx) > Math.max(48, Math.abs(dy) * 1.6)) callback.current(Math.sign(dx));
      start = undefined;
    }
    function wheel(e: WheelEvent) {
      if (e.ctrlKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY) || target!.scrollWidth > target!.clientWidth + 1) return;
      e.preventDefault();
      const now = performance.now();
      if (Math.abs(e.deltaX) > 10 && now - lastWheel > 240) {
        callback.current(Math.sign(e.deltaX));
        lastWheel = now;
      }
    }
    window.addEventListener("keydown", key);
    target.addEventListener("touchstart", touchStart);
    target.addEventListener("touchend", touchEnd);
    target.addEventListener("wheel", wheel, { passive: false });
    return () => {
      window.removeEventListener("keydown", key);
      target.removeEventListener("touchstart", touchStart);
      target.removeEventListener("touchend", touchEnd);
      target.removeEventListener("wheel", wheel);
    };
  }, [active, view]);
}

// Snapshot only the reading pane so the previous page stays still under the incoming page.
export function coverPage(view: HTMLElement, forward: boolean, change: () => void) {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return change();
  const name = forward ? "page-next" : "page-back";
  if (typeof document.startViewTransition === "function") {
    view.style.viewTransitionName = name;
    const transition = document.startViewTransition(change);
    void transition.finished.catch(() => undefined).then(() => { view.style.viewTransitionName = ""; });
  } else {
    change();
    view.animate?.([{ transform: "translateX(" + (forward ? "100%" : "-100%") + ")" }, { transform: "translateX(0)" }],
      { duration: 260, easing: "ease-out" });
  }
}
