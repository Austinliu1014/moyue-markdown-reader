import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist/legacy/build/pdf.mjs";
import workerSource from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?raw";
import { t } from "../../i18n";
import type { Locale } from "../../types/domain";
import { coverPage, pageRange, PageArrows, usePageTurns } from "./navigation";
import { useAppStore } from "../../stores/appStore";
import { currentLayout, paperInk } from "./reading";

// Keep the worker, CJK character maps, fonts and image decoders available under file://.
GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
const resources = import.meta.glob<string>([
  "/node_modules/pdfjs-dist/cmaps/*.bcmap",
  "/node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}",
  "/node_modules/pdfjs-dist/wasm/{jbig2,openjpeg,qcms_bg}.wasm",
], { eager: true, query: "?url&inline", import: "default" });

class LocalPdfData {
  async fetch({ filename }: { filename: string }) {
    const key = Object.keys(resources).find((path) => path.endsWith("/" + filename));
    if (!key) throw new Error(`PDF resource unavailable: ${filename}`);
    return new Uint8Array(await (await fetch(resources[key])).arrayBuffer());
  }
}

export default function PdfPane({ bytes, locale }: { bytes: Uint8Array; locale: Locale }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(100);
  const [width, setWidth] = useState(0);
  const [error, setError] = useState("");
  const { layout, eyeCare, paperColor } = useAppStore();
  const mode = currentLayout(layout, "pdf");
  const continuous = mode === "scroll";
  const columns = mode === "spread" ? 2 : 1;
  const count = pdf?.numPages ?? 1;
  const { first, last, groups } = pageRange(index, count, columns);
  const ratios = useRef(new Map<number, number>());
  const [near, setNear] = useState(new Set<number>());
  const scroll = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let disposed = false;
    // The worker transfers its input. Keep the tab's bytes intact for reopening.
    const task = getDocument({ data: bytes.slice(), useWorkerFetch: false, BinaryDataFactory: LocalPdfData });
    task.promise.then((doc) => {
      if (!disposed) setPdf(doc);
    }).catch((reason) => {
      if (!disposed) setError(reason.name === "PasswordException" ? "此 PDF 需要密码，暂不支持加密文件。" : "PDF 无法加载，请检查文件。");
    });
    return () => {
      disposed = true;
      void task.destroy().catch(() => undefined);
    };
  }, [bytes]);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(scroll.current!);
    return () => observer.disconnect();
  }, []);

  // Only pages near the viewport own a canvas. Other pages keep their measured aspect ratio.
  useEffect(() => {
    const pane = scroll.current!;
    if (!pdf || !continuous || !width) return;
    const observer = new IntersectionObserver((entries) => {
      setNear((old) => {
        const visible = new Set(old);
        for (const entry of entries) {
          const page = Number((entry.target as HTMLElement).dataset.page);
          if (entry.isIntersecting) visible.add(page);
          else visible.delete(page);
        }
        return visible;
      });
    }, { root: pane, rootMargin: "500px 0px" });
    pane.querySelectorAll("[data-page]").forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [pdf, continuous, width]);

  function goTo(next: number) {
    const page = Math.min(count - 1, Math.max(0, next));
    setIndex(page);
    const pane = scroll.current!;
    const sheet = pane.querySelector<HTMLElement>('[data-page="' + page + '"]');
    pane.scrollTo(0, continuous && sheet ? sheet.offsetTop - 16 : 0);
  }

  useLayoutEffect(() => {
    if (pdf && width) goTo(index);
  }, [mode, width, zoom, pdf]);

  usePageTurns(scroll, !!pdf, (by) => {
    const next = first + columns * by;
    if (next >= 0 && next < count) goTo(next);
  });

  function trackPage() {
    if (!continuous || !pdf || !width) return;
    const pane = scroll.current!;
    const sheets = pane.firstElementChild!.children;
    let lo = 0, hi = sheets.length;
    const marker = pane.scrollTop + Math.min(pane.clientHeight / 3, 100);
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if ((sheets[mid] as HTMLElement).offsetTop <= marker) lo = mid + 1;
      else hi = mid;
    }
    const next = pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 1 ? count - 1 : Math.max(0, lo - 1);
    if (next !== index) setIndex(next);
  }

  const display = Math.max(100, Math.min(1100, (width - 32 - (columns - 1) * 16) / columns)) * zoom / 100;
  const ink = paperInk(paperColor);
  const shade = !eyeCare ? "off" : ink === "#272923" || ink === "#000000" ? "light" : "dark";
  return <div className="paged-reader">
    {pdf && <div className="reader-tools">
      <PageArrows index={first / columns} count={groups} onChange={(i) => goTo(i * columns)} locale={locale} />
      <input type="number" aria-label={t(locale, "page")} min={1} max={count} key={index} defaultValue={index + 1}
        onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
        onBlur={(event) => {
          const page = Number(event.target.value);
          event.target.value = String(index + 1);
          if (Number.isInteger(page) && page > 0 && page !== index + 1) goTo(page - 1);
        }} />
      <span>/ {count}</span>
      <button type="button" className="icon-button" disabled={zoom <= 50} aria-label={t(locale, "zoomOut")} onClick={() => setZoom(zoom - 25)}>
        <Minus size={16} />
      </button>
      <span>{zoom}%</span>
      <button type="button" className="icon-button" disabled={zoom >= 300} aria-label={t(locale, "zoomIn")} onClick={() => setZoom(zoom + 25)}>
        <Plus size={16} />
      </button>
    </div>}
    <div ref={scroll} className="reader-scroll pdf-scroll" onScroll={trackPage} data-shade={shade}>
      {error ? <p role="alert" className="reader-message render-error">{error}</p>
        : !pdf ? <p className="reader-message">{t(locale, "opening")}</p>
        : !!width && <div className="pdf-stack" data-spread={columns === 2}>
          {Array.from({ length: continuous ? count : last - first + 1 }, (_, i) => {
            const number = continuous ? i : first + i;
            return <div data-page={number} key={mode === "cover" ? "cover" : number} className="pdf-sheet"
              style={{ width: display, aspectRatio: ratios.current.get(number) ?? ratios.current.get(0) ?? 0.707 }}>
              {(!continuous || near.has(number) || number === index) &&
                <PdfImage pdf={pdf} number={number} width={display} cover={mode === "cover"} ratios={ratios.current} />}
            </div>;
          })}
        </div>}
    </div>
  </div>;
}

function PdfImage({ pdf, number, width, cover, ratios }: {
  pdf: PDFDocumentProxy; number: number; width: number; cover: boolean; ratios: Map<number, number>;
}) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let disposed = false;
    let render: RenderTask | undefined;
    const element = host.current!;
    pdf.getPage(number + 1).then(async (page) => {
      if (disposed) return;
      const base = page.getViewport({ scale: 1 });
      const ratio = base.width / base.height;
      ratios.set(number, ratio);
      const scale = Math.min(width * (window.devicePixelRatio || 1) / base.width,
        Math.sqrt(12000000 / (base.width * base.height)), 8192 / Math.max(base.width, base.height));
      const canvas = document.createElement("canvas");
      canvas.setAttribute("aria-label", "PDF " + (number + 1));
      const viewport = page.getViewport({ scale });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      render = page.render({ canvas, viewport });
      await render.promise;
      if (disposed) return;
      page.cleanup();
      const previous = Number(element.dataset.rendered);
      const show = () => {
        if (disposed) return;
        element.parentElement!.style.aspectRatio = String(ratio);
        element.dataset.rendered = String(number);
        element.replaceChildren(canvas);
      };
      if (cover && Number.isFinite(previous) && previous !== number) coverPage(element, number > previous, show);
      else show();
    }).catch((reason) => {
      if (!disposed) element.textContent = "PDF 页面读取失败 · " + reason.message;
    });
    return () => { disposed = true; render?.cancel(); };
  }, [pdf, number, width, cover, ratios]);
  return <div ref={host} className="pdf-page" />;
}
