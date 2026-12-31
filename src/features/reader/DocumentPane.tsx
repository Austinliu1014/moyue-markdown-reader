import { lazy, Suspense, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { t } from "../../i18n";
import type { Locale, ReaderDocument, Topic } from "../../types/domain";
import type { OpenTab } from "../../stores/appStore";
import { useAppStore } from "../../stores/appStore";
import "./documents.css";

const PdfPane = lazy(() => import("./PdfPane"));

export function DocumentPane({ tab, reader }: { tab: OpenTab; reader: ReaderDocument }) {
  const { locale, fontSize, readingWidth, theme } = useAppStore();
  const [index, setIndex] = useState(0);
  const style = { fontSize, maxWidth: readingWidth };
  const empty = <p className="reader-message">{t(locale, "emptyFile")}</p>;

  if (reader.kind === "pdf") {
    return <Suspense fallback={<p className="reader-message">{t(locale, "opening")}</p>}>
      <PdfPane bytes={reader.bytes} locale={locale} />
    </Suspense>;
  }
  if (reader.kind === "txt") {
    return tab.content ? <article className="plain-reader" style={style}>{tab.content}</article> : empty;
  }
  if (reader.kind === "csv") {
    const { rows } = reader;
    if (!rows.length) return empty;
    const start = index * 100;
    return <div className="paged-reader">
      <div className="reader-tools">
        <span>{start + 1}–{Math.min(start + 100, rows.length)} / {rows.length} {t(locale, "rows")}</span>
        {rows.length > 100 && <PageArrows locale={locale} index={index} count={Math.ceil(rows.length / 100)} onChange={setIndex} />}
      </div>
      <div className="reader-scroll" key={index}>
        <table className="csv-table" style={{ fontSize }}>
          <tbody>
            {rows.slice(start, start + 100).map((row, i) => (
              <tr key={i}>
                <th scope="row">{start + i + 1}</th>
                {row.map((value, col) => <td key={col}>{value}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>;
  }

  const items = reader.kind === "epub" ? reader.chapters : reader.kind === "xmind" ? reader.sheets : [];
  const label = t(locale, reader.kind === "epub" ? "chapter" : "sheet");
  const html = reader.kind === "epub" ? reader.chapters[index].html : reader.kind === "xmind" ? "" : reader.html;
  return <div className="paged-reader">
    {items.length > 0 && <div className="reader-tools">
      <select aria-label={label} value={index} onChange={(event) => setIndex(Number(event.target.value))}>
        {items.map((item, i) => <option key={i} value={i}>{i + 1} · {item.title}</option>)}
      </select>
      <span>{index + 1} / {items.length}</span>
      {items.length > 1 && <PageArrows chapters={reader.kind === "epub"} locale={locale} index={index} count={items.length} onChange={setIndex} />}
    </div>}
    {reader.kind === "xmind"
      ? <div className="reader-scroll" key={index}><article className="mind-tree" style={style}>
          <TopicNode topic={reader.sheets[index]} />
        </article></div>
      : html.trim()
        ? <iframe
            title={tab.title}
            key={index}
            className="page-frame"
            referrerPolicy="no-referrer"
            sandbox=""
            srcDoc={frameDocument(html, fontSize, readingWidth, theme)}
          />
        : empty}
  </div>;
}

function TopicNode({ topic }: { topic: Topic }) {
  if (!topic.children.length) return <div className="topic-leaf">{topic.title}</div>;
  return <details open>
    <summary>{topic.title}</summary>
    <div className="topic-children">
      {topic.children.map((child, index) => <TopicNode key={index} topic={child} />)}
    </div>
  </details>;
}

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

function frameDocument(html: string, size: number, width: number, theme: string) {
  const policy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";
  const dark = theme === "dark";
  const bg = dark ? "#20231f" : theme === "sepia" ? "#fff8ea" : "#fff";
  const ink = dark ? "#ece8dd" : "#24211d";
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body { margin:0 auto; max-width:${width}px; padding:clamp(16px,5vw,56px); box-sizing:border-box; overflow-wrap:anywhere;
  font:${size}px/1.8 -apple-system,BlinkMacSystemFont,sans-serif; background:${bg}; color:${ink} }
h1,h2,h3 { line-height:1.35 } img,svg { max-width:100%; height:auto } table { border-collapse:collapse }
td,th { border:1px solid #8888; padding:6px 10px } td p,th p { margin:0 } pre { overflow:auto } a { color:inherit }
</style></head><body>${html}</body></html>`;
}
