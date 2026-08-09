import MarkdownIt from "markdown-it";
import anchor from "markdown-it-anchor";
import taskLists from "markdown-it-task-lists";
import footnote from "markdown-it-footnote";
import deflist from "markdown-it-deflist";
import container from "markdown-it-container";
import attrs from "markdown-it-attrs";
import katex from "katex";
import { parse as parseYaml } from "yaml";
import { preprocessCallouts, preprocessEmbeds, wikiLinkPlugin } from "../plugins/obsidian";
import { resolveMarkdownAsset } from "../resolvers/paths";
import { sanitizeMarkdownHtml } from "../sanitization/html";
import type { DocumentMetadata, LinkInfo, OutlineItem } from "../../types/domain";
import "katex/dist/katex.min.css";

export interface RenderOptions {
  currentFilePath?: string;
  trustedHtml?: boolean;
  codeLineNumbers?: boolean;
}

export interface RenderedMarkdown {
  html: string;
  metadata: DocumentMetadata;
  rawBody: string;
}

export function createMarkdownIt(options: RenderOptions = {}) {
  const md = new MarkdownIt({
    html: true,
    linkify: true,
    typographer: true,
    breaks: false,
    highlight(code: string, lang: string): string {
      const safeLang = lang ? escapeHtml(lang) : "text";
      const lineCount = code.split(/\r?\n/).length;
      const lines = options.codeLineNumbers
        ? Array.from({ length: lineCount }, (_, index) => `<span>${index + 1}</span>`).join("")
        : "";
      return `<pre class="moyue-code" data-lang="${safeLang}"><div class="moyue-code__bar"><span>${safeLang}</span><button type="button" data-copy-code>Copy</button></div><div class="moyue-code__body">${options.codeLineNumbers ? `<div class="moyue-code__lines">${lines}</div>` : ""}<code class="language-${safeLang}">${escapeHtml(code)}</code></div></pre>`;
    },
  });

  md.use(anchor, {
    slugify: slugifyHeading,
    permalink: anchor.permalink.headerLink(),
  });
  md.use(taskLists, { enabled: true, label: true, labelAfter: true });
  md.use(footnote);
  md.use(deflist);
  md.use(container, "note");
  md.use(attrs);
  md.use(wikiLinkPlugin);

  const defaultImage = md.renderer.rules.image!;
  md.renderer.rules.image = (tokens: any[], idx: number, opts: any, env: any, self: any) => {
    const token = tokens[idx];
    const srcIndex = token.attrIndex("src");
    if (srcIndex >= 0 && token.attrs) {
      const source = token.attrs[srcIndex][1];
      token.attrs[srcIndex][1] = resolveMarkdownAsset(source, options.currentFilePath);
      token.attrSet("loading", "lazy");
      token.attrJoin("class", "moyue-image");
      token.attrSet("data-source", source);
    }
    return defaultImage(tokens, idx, opts, env, self);
  };

  const defaultFence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens: any[], idx: number, opts: any, env: any, self: any) => {
    const token = tokens[idx];
    const lang = token.info.trim().split(/\s+/)[0].toLowerCase();
    if (lang === "mermaid") {
      const source = escapeHtml(token.content);
      return `<figure class="moyue-mermaid"><div class="mermaid" data-source="${escapeAttribute(token.content)}">${source}</div><figcaption><button type="button" data-mermaid-copy>Copy</button><button type="button" data-mermaid-svg>SVG</button></figcaption></figure>`;
    }
    return defaultFence(tokens, idx, opts, env, self);
  };

  return md;
}

export function renderMarkdown(markdown: string, options: RenderOptions = {}): RenderedMarkdown {
  const parsed = parseFrontmatter(markdown);
  const body = preprocessMath(preprocessCallouts(preprocessEmbeds(parsed.content)));
  const md = createMarkdownIt(options);
  const html = sanitizeMarkdownHtml(md.render(body), options.trustedHtml);
  return {
    html,
    rawBody: parsed.content,
    metadata: extractMetadata(markdown, parsed.data),
  };
}

export function extractMetadata(markdown: string, frontmatter: Record<string, unknown> = {}): DocumentMetadata {
  const parsed = parseFrontmatter(markdown);
  const content = parsed.content;
  const data = Object.keys(frontmatter).length ? frontmatter : parsed.data;
  const outline = extractOutline(content);
  const links = extractLinks(content, "");
  const bodyTags = extractTags(content);
  const fmTags = normalizeTagArray(data.tags);
  const aliases = normalizeTagArray(data.aliases);
  return {
    title: String(data.title || outline[0]?.text || "Untitled"),
    frontmatter: data,
    tags: Array.from(new Set([...fmTags, ...bodyTags])).sort(),
    aliases,
    links,
    outline,
  };
}

function parseFrontmatter(markdown: string): { content: string; data: Record<string, unknown> } {
  const withoutBom = markdown.startsWith("\uFEFF") ? markdown.slice(1) : markdown;
  const lines = withoutBom.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return { content: markdown, data: {} };

  const end = lines.findIndex((line, index) => index > 0 && line.trim() === "---");
  if (end < 0) return { content: markdown, data: {} };

  const raw = lines.slice(1, end).join("\n");
  const parsed = parseYaml(raw);
  return {
    content: lines.slice(end + 1).join("\n"),
    data: isRecord(parsed) ? parsed : {},
  };
}

export function extractOutline(markdown: string): OutlineItem[] {
  return markdown.split(/\r?\n/).flatMap((line, index) => {
    const match = line.match(/^(#{1,6})\s+(.+)$/);
    if (!match) return [];
    const text = match[2].replace(/\s+#*$/, "").trim();
    return [{ id: slugifyHeading(text), text, level: match[1].length, line: index + 1 }];
  });
}

export function extractTags(markdown: string) {
  const tags = new Set<string>();
  const tagPattern = /(^|\s)#([\p{L}\p{N}_/-]+)/gu;
  for (const match of markdown.matchAll(tagPattern)) {
    tags.add(match[2]);
  }
  return Array.from(tags).sort();
}

export function extractLinks(markdown: string, sourcePath: string): LinkInfo[] {
  const links: LinkInfo[] = [];
  markdown.split(/\r?\n/).forEach((line, index) => {
    for (const match of line.matchAll(/(!?)\[\[([^\]]+)]]/g)) {
      links.push({
        sourcePath,
        target: match[2].split("|")[0].trim(),
        kind: match[1] ? "embed" : "wiki",
        line: index + 1,
        context: line.trim(),
      });
    }
    for (const match of line.matchAll(/\[[^\]]+]\(([^)]+)\)/g)) {
      const target = match[1].trim();
      links.push({
        sourcePath,
        target,
        kind: /^https?:/i.test(target) ? "url" : "markdown",
        line: index + 1,
        context: line.trim(),
      });
    }
  });
  return links;
}

export function documentStats(markdown: string) {
  const text = markdown.replace(/```[\s\S]*?```/g, "").replace(/[#>*_`~\-[\]()]/g, " ");
  const cjk = text.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const words = text.match(/[A-Za-z0-9]+/g)?.length ?? 0;
  const characters = markdown.length;
  const wordCount = words + cjk;
  return {
    words: wordCount,
    characters,
    lines: markdown.split(/\r?\n/).length,
    readingMinutes: Math.max(1, Math.ceil(wordCount / 450)),
  };
}

export function slugifyHeading(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s+/g, "-");
}

function normalizeTagArray(value: unknown) {
  if (Array.isArray(value)) return value.map(String).map((tag) => tag.replace(/^#/, ""));
  if (typeof value === "string") return value.split(/[,\s]+/).filter(Boolean).map((tag) => tag.replace(/^#/, ""));
  return [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function preprocessMath(markdown: string) {
  return markdown
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, expression: string) => renderMath(expression, true))
    .replace(/(^|[^\\])\$([^\n$]+?)\$/g, (_, prefix: string, expression: string) => `${prefix}${renderMath(expression, false)}`);
}

function renderMath(expression: string, displayMode: boolean) {
  try {
    return katex.renderToString(expression.trim(), {
      displayMode,
      throwOnError: false,
      strict: "ignore",
    });
  } catch (error) {
    return `<code class="moyue-math-error" title="${escapeAttribute(String(error))}">${escapeHtml(expression)}</code>`;
  }
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function escapeAttribute(value: string) {
  return escapeHtml(value).replaceAll("'", "&#39;");
}
