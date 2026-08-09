import { useEffect, useMemo, useRef } from "react";
import { renderMarkdown } from "../../markdown/renderer/markdown";
import type { OpenTab } from "../../stores/appStore";

interface Props {
  tab: OpenTab;
  trustedHtml: boolean;
  fontSize: number;
  readingWidth: number;
}

export function PreviewPane({ tab, trustedHtml, fontSize, readingWidth }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const rendered = useMemo(() => {
    try {
      const result = renderMarkdown(tab.content, {
        currentFilePath: tab.path,
        trustedHtml,
        codeLineNumbers: true,
      });
      if (!result.html.trim() && tab.content.trim()) {
        return {
          html: `<pre class="markdown-fallback">${escapeHtml(tab.content)}</pre>`,
          error: undefined,
        };
      }
      return { html: result.html, error: undefined };
    } catch (error) {
      return {
        html: `<section class="render-error"><strong>Markdown render failed</strong><pre>${escapeHtml(String(error))}</pre></section><pre class="markdown-fallback">${escapeHtml(tab.content)}</pre>`,
        error,
      };
    }
  }, [tab.content, tab.path, trustedHtml]);

  useEffect(() => {
    const elements = Array.from(ref.current?.querySelectorAll<HTMLElement>(".mermaid") ?? []);
    if (!elements.length) return;
    import("mermaid")
      .then(({ default: mermaid }) => {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: document.documentElement.classList.contains("dark") ? "dark" : "default",
        });
        elements.forEach((element, index) => {
          const source = element.dataset.source || element.textContent || "";
          mermaid
            .render(`moyue-mermaid-${index}-${Date.now()}`, source)
            .then(({ svg }) => {
              element.innerHTML = svg;
            })
            .catch((error) => {
              element.innerHTML = `<pre class="render-error">${escapeHtml(String(error))}</pre>`;
            });
        });
      })
      .catch((error) => {
        elements.forEach((element) => {
          element.innerHTML = `<pre class="render-error">${escapeHtml(String(error))}</pre>`;
        });
      });
  }, [rendered.html, rendered.error]);

  return (
    <article
      ref={ref}
      className="markdown-body"
      style={{ fontSize, maxWidth: readingWidth }}
      dangerouslySetInnerHTML={{ __html: rendered.html }}
    />
  );
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
