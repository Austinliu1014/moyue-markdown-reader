import { useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist/legacy/build/pdf.mjs";
import workerSource from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?raw";
import { t } from "../../i18n";
import type { Locale } from "../../types/domain";
import { PageArrows } from "./DocumentPane";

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
  const canvas = useRef<HTMLCanvasElement>(null);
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

  useEffect(() => {
    if (!pdf || !width) return;
    let disposed = false;
    let render: RenderTask | undefined;
    setError("");
    pdf.getPage(index + 1).then(async (page) => {
      if (disposed || !canvas.current) return;
      const element = canvas.current;
      const base = page.getViewport({ scale: 1 });
      const display = Math.max(100, Math.min(1100, width - 32)) * zoom / 100;
      const scale = Math.min(display * (window.devicePixelRatio || 1) / base.width,
        Math.sqrt(12000000 / (base.width * base.height)), 8192 / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      element.width = Math.ceil(viewport.width);
      element.height = Math.ceil(viewport.height);
      element.style.width = `${display}px`;
      render = page.render({ canvas: element, viewport });
      await render.promise;
      if (!disposed) page.cleanup();
    }).catch((reason) => {
      if (!disposed) setError(`PDF 页面读取失败 · ${reason.message}`);
    });
    return () => { disposed = true; render?.cancel(); };
  }, [pdf, width, index, zoom]);

  function goTo(next: number) {
    if (!pdf) return;
    setIndex(Math.min(pdf.numPages - 1, Math.max(0, next)));
    scroll.current?.scrollTo(0, 0);
  }

  return <div className="paged-reader">
    {pdf && <div className="reader-tools">
      <PageArrows index={index} count={pdf.numPages} onChange={goTo} locale={locale} />
      <input type="number" aria-label={t(locale, "page")} min={1} max={pdf.numPages} key={index} defaultValue={index + 1}
        onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
        onBlur={(event) => {
          const page = Number(event.target.value);
          event.target.value = String(index + 1);
          if (Number.isInteger(page) && page > 0) goTo(page - 1);
        }} />
      <span>/ {pdf.numPages}</span>
      <button type="button" className="icon-button" disabled={zoom <= 50} aria-label={t(locale, "zoomOut")} onClick={() => setZoom(zoom - 25)}>
        <Minus size={16} />
      </button>
      <span>{zoom}%</span>
      <button type="button" className="icon-button" disabled={zoom >= 300} aria-label={t(locale, "zoomIn")} onClick={() => setZoom(zoom + 25)}>
        <Plus size={16} />
      </button>
    </div>}
    <div ref={scroll} className="reader-scroll">
      {error ? <p role="alert" className="reader-message render-error">{error}</p>
        : !pdf && <p className="reader-message">{t(locale, "opening")}</p>}
      <canvas hidden={!pdf || !!error} ref={canvas} className="pdf-page" aria-label={`PDF ${index + 1}`} />
    </div>
  </div>;
}
