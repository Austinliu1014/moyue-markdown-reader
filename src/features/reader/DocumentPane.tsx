import { lazy, Suspense, useMemo, useState } from "react";
import DOMPurify from "dompurify";
import { t } from "../../i18n";
import type { ReaderDocument, Topic } from "../../types/domain";
import { useAppStore, type AppStoreState, type OpenTab } from "../../stores/appStore";
import { FlowReader } from "./FlowReader";
import { PageArrows } from "./navigation";
import { currentLayout, paperInk } from "./reading";
import "./documents.css";

const PdfPane = lazy(() => import("./PdfPane"));

export function DocumentPane({ tab, reader }: { tab: OpenTab; reader: ReaderDocument }) {
  const store = useAppStore();
  const { locale, layout } = store;
  const [index, setIndex] = useState(0);
  const mode = currentLayout(layout, reader.kind);
  const original = mode === "auto";
  const content = useMemo(() => {
    if (reader.kind === "txt") {
      return <article className="plain-reader">{tab.content.split(/\r\n?|\n/).map((line, i) =>
        <p key={i}>{line || <br />}</p>)}</article>;
    }
    if (original) return null;
    if (reader.kind === "epub") {
      return <article className="book-text">{reader.chapters.map((chapter, i) =>
        <section key={i} data-chapter={i} dangerouslySetInnerHTML={{ __html: reflowHtml(chapter.html) }} />
      )}</article>;
    }
    if (reader.kind === "html" || reader.kind === "docx") {
      return <article className="book-text" dangerouslySetInnerHTML={{ __html: reflowHtml(reader.html) }} />;
    }
  }, [reader, tab.content, original]);
  const empty = <p className="reader-message">{t(locale, "emptyFile")}</p>;

  if (reader.kind === "pdf") {
    return <Suspense fallback={<p className="reader-message">{t(locale, "opening")}</p>}>
      <PdfPane bytes={reader.bytes} locale={locale} />
    </Suspense>;
  }
  if (reader.kind === "txt") return tab.content ? <FlowReader>{content}</FlowReader> : empty;
  if (reader.kind === "csv") {
    if (!reader.rows.length) return empty;
    return <CsvReader key={mode} rows={reader.rows} continuous={mode === "scroll"} />;
  }

  const items = reader.kind === "epub" ? reader.chapters : reader.kind === "xmind" ? reader.sheets : [];
  const label = t(locale, reader.kind === "epub" ? "chapter" : "sheet");
  const html = reader.kind === "epub" ? reader.chapters[index].html : reader.kind === "xmind" ? "" : reader.html;
  if (reader.kind === "xmind" && mode === "scroll") {
    return <div className="reader-scroll mind-scroll">{reader.sheets.map((sheet, i) =>
      <article className="mind-tree" key={i}><TopicNode topic={sheet} /></article>)}</div>;
  }
  return <div className="paged-reader">
    {items.length > 0 && <div className="reader-tools">
      <select aria-label={label} value={index} onChange={(event) => setIndex(Number(event.target.value))}>
        {items.map((item, i) => <option key={i} value={i}>{i + 1} · {item.title}</option>)}
      </select>
      <span>{index + 1} / {items.length}</span>
      {items.length > 1 && <PageArrows chapters={reader.kind === "epub"} locale={locale} index={index} count={items.length} onChange={setIndex} />}
    </div>}
    {reader.kind === "xmind"
      ? <div className="reader-scroll" key={index}><article className="mind-tree">
          <TopicNode topic={reader.sheets[index]} />
        </article></div>
      : !original
        ? <FlowReader chapter={index} onChapter={reader.kind === "epub" ? setIndex : undefined}>{content}</FlowReader>
        : html.trim()
          ? <iframe title={tab.title} key={index} className="page-frame" referrerPolicy="no-referrer" sandbox=""
              srcDoc={frameDocument(html, store)} />
          : empty}
  </div>;
}

function CsvReader({ rows, continuous }: { rows: string[][]; continuous: boolean }) {
  const locale = useAppStore((state) => state.locale);
  const [index, setIndex] = useState(0);
  const start = continuous ? 0 : index * 100;
  const end = Math.min((index + 1) * 100, rows.length);
  return <div className="paged-reader">
    <div className="reader-tools">
      <span>{start + 1}–{end} / {rows.length} {t(locale, "rows")}</span>
      {!continuous && rows.length > 100 && <PageArrows locale={locale} index={index} count={Math.ceil(rows.length / 100)} onChange={setIndex} />}
    </div>
    <div className="reader-scroll" key={start} onScroll={({ currentTarget: el }) => {
      if (continuous && end < rows.length && el.scrollTop + el.clientHeight >= el.scrollHeight - 400) setIndex(index + 1);
    }}>
      <table className="csv-table">
        <tbody>{rows.slice(start, end).map((row, i) => <tr key={i}>
          <th scope="row">{start + i + 1}</th>
          {row.map((value, col) => <td key={col}>{value}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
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

// Reflow only inert text structure and embedded images. Original styles stay in the sandbox.
function reflowHtml(html: string) {
  const fragment = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ["article", "section", "div", "span", "p", "h1", "h2", "h3", "h4", "h5", "h6",
      "strong", "em", "b", "i", "u", "s", "br", "hr", "ul", "ol", "li", "dl", "dt", "dd", "pre", "code",
      "sub", "sup", "ruby", "rt", "blockquote", "figure", "figcaption", "img", "table", "thead", "tbody",
      "tfoot", "tr", "th", "td", "caption"],
    ALLOWED_ATTR: ["alt", "src", "colspan", "rowspan"], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  });
  for (const img of fragment.querySelectorAll("img")) {
    if (!/^data:image\/(png|gif|jpeg|webp|avif|bmp|svg\+xml);base64,/i.test(img.getAttribute("src") ?? "")) img.removeAttribute("src");
  }
  const container = document.createElement("div");
  container.append(fragment);
  return container.innerHTML;
}

function frameDocument(html: string, store: AppStoreState) {
  const { fontSize, readingWidth, theme, eyeCare, paperColor, letterSpacing, lineHeight, paragraphSpacing } = store;
  const policy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";
  const dark = theme === "dark" || (theme === "system" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  const bg = eyeCare ? paperColor : dark ? "#20231f" : theme === "sepia" ? "#fff8ea" : "#fff";
  const ink = eyeCare ? paperInk(paperColor) : dark ? "#ece8dd" : "#24211d";
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
html { background:${bg} }
body { margin:0 auto; max-width:${readingWidth}px; padding:clamp(16px,5vw,56px); box-sizing:border-box; overflow-wrap:anywhere;
  font:${fontSize}px/${lineHeight} -apple-system,BlinkMacSystemFont,sans-serif; letter-spacing:${letterSpacing}px; background:${bg}; color:${ink} }
p { margin:0 0 ${paragraphSpacing}em }
${eyeCare ? "html body, body :is(p, div, section, article, span, h1, h2, h3, li, td, th) { background-color:" + bg + "!important;color:" + ink + "!important }" : ""}
h1,h2,h3 { line-height:1.35 } img,svg { max-width:100%; height:auto } table { border-collapse:collapse }
td,th { border:1px solid #8888; padding:6px 10px } td p,th p { margin:0 } pre { overflow:auto } a { color:inherit }
</style></head><body>${html}</body></html>`;
}
