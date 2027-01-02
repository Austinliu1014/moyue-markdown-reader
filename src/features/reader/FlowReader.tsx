import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useAppStore } from "../../stores/appStore";
import { coverPage, pageRange, PageArrows, usePageTurns } from "./navigation";

interface Props {
  children: ReactNode;
  chapter?: number;
  onChapter?(index: number): void;
}

export function FlowReader({ children, chapter = 0, onChapter }: Props) {
  const { locale, layout, fontSize, readingWidth, letterSpacing, lineHeight, paragraphSpacing } = useAppStore();
  const paged = layout !== "scroll" && layout !== "auto";
  const columns = layout === "spread" ? 2 : 1;
  const view = useRef<HTMLDivElement>(null);
  const flow = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLElement | Range | null>(null);
  const currentChapter = useRef(-1);
  const jump = useRef<(index: number) => void>(() => {});
  const [page, setPage] = useState({ index: 0, count: 1 });
  const { first, last, groups } = pageRange(page.index, page.count, columns);
  usePageTurns(view, paged, (by) => jump.current(first + by * columns));

  useLayoutEffect(() => {
    const pane = view.current!;
    const book = flow.current!;
    const frame = book.parentElement!;
    const blocks = book.querySelectorAll<HTMLElement>("article > :not([data-chapter]), [data-chapter] > *, [data-chapter]");
    const chapters = book.querySelectorAll<HTMLElement>("[data-chapter]");
    book.style.transform = "";
    let offset = 0;
    let step = 0;
    let pages = 1;
    let pending = 0;
    let lastRestore = -1;
    function position(node: HTMLElement | Range) {
      const box = node.getClientRects()[0] ?? node.getBoundingClientRect();
      return paged ? box.left - frame.getBoundingClientRect().left : box.top - pane.getBoundingClientRect().top;
    }
    function remember() {
      // Keep the same text position across several slider changes, even inside a long paragraph.
      const bounds = frame.getBoundingClientRect();
      const x = bounds.left + 4;
      const y = Math.max(bounds.top, pane.getBoundingClientRect().top) + Math.min(18, fontSize);
      const caret = document.caretRangeFromPoint?.(x, y);
      if (caret && book.contains(caret.startContainer) && caret.startContainer.nodeType === Node.TEXT_NODE) {
        anchor.current = caret;
      } else {
        let lo = 0, hi = blocks.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (position(blocks[mid]) < -1) lo = mid + 1;
          else hi = mid;
        }
        anchor.current = blocks[Math.min(lo, blocks.length - 1)] ?? null;
      }
      if (onChapter && chapters.length) {
        let i = 0;
        while (i + 1 < chapters.length && position(chapters[i + 1]) < (paged ? 1 : 48)) i++;
        if (currentChapter.current !== i) {
          currentChapter.current = i;
          onChapter(i);
        }
      }
    }
    function show(index: number, animate = false) {
      const next = pageRange(Math.min(pages - 1, Math.max(0, index)), pages, columns).first;
      const shift = next * step;
      const update = () => {
        offset = shift;
        book.style.transform = paged ? "translateX(-" + shift + "px)" : "";
        setPage((old) => old.index === next && old.count === pages ? old : { index: next, count: pages });
        if (animate) remember();
      };
      if (animate && layout === "cover" && shift !== offset) coverPage(frame, shift > offset, update);
      else update();
    }
    function measure() {
      if (!book.clientWidth) return;
      const gap = parseFloat(getComputedStyle(book).columnGap) || 0;
      step = (book.getBoundingClientRect().width + gap) / columns;
      pages = paged ? Math.max(1, Math.round((book.scrollWidth + gap) / step)) : 1;
      // scrollWidth includes the empty right-hand column of a one-page document.
      if (columns === 2 && pages === 2 && book.firstElementChild?.getClientRects().length === 1) pages = 1;
      if (chapter !== currentChapter.current && chapters[chapter]) anchor.current = chapters[chapter];
      const mark = anchor.current;
      const target = mark && book.contains(mark instanceof Range ? mark.startContainer : mark) ? mark : null;
      currentChapter.current = chapter;
      if (paged) {
        pane.scrollTop = 0;
        const x = target ? position(target) + offset : offset;
        show(Math.floor((x + 1) / step));
      } else {
        book.style.transform = "";
        if (target) {
          pane.scrollTop = target === blocks[0] ? 0 : pane.scrollTop + position(target) - 8;
          lastRestore = pane.scrollTop;
        }
      }
    }
    jump.current = (index) => show(index, true);
    function onScroll() {
      if (paged || pending) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        if (pane.scrollTop !== lastRestore) remember();
        lastRestore = -1;
      });
    }
    measure();
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measure);
      observer.observe(frame);
    }
    book.addEventListener("load", measure, true);
    pane.addEventListener("scroll", onScroll);
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(pending);
      book.removeEventListener("load", measure, true);
      pane.removeEventListener("scroll", onScroll);
    };
  }, [layout, columns, paged, fontSize, readingWidth, letterSpacing, lineHeight, paragraphSpacing, children, chapter, onChapter]);

  return <div className="paged-reader flow-reader">
    <div className="flow-view" data-paged={paged} data-spread={columns === 2} ref={view}>
      <div className="flow-inset">
        <div className="flow-frame">
          <div ref={flow} className="flow-columns">{children}</div>
        </div>
      </div>
    </div>
    {paged && <div className="reader-tools flow-tools">
      <PageArrows index={first / columns} count={groups} onChange={(i) => jump.current(i * columns)} locale={locale} />
      <span aria-live="polite">{first + 1}{last !== first ? "–" + (last + 1) : ""} / {page.count}</span>
    </div>}
  </div>;
}
