function parseWikiTarget(raw: string) {
  const [targetWithHeading, alias] = raw.split("|");
  const [target, heading] = targetWithHeading.split("#");
  return {
    target: target.trim(),
    heading: heading?.trim(),
    alias: alias?.trim(),
  };
}

export function wikiLinkPlugin(md: any) {
  md.inline.ruler.before("emphasis", "moyue_wikilink", (state: any, silent: boolean) => {
    const start = state.pos;
    if (state.src.charCodeAt(start) !== 0x5b || state.src.charCodeAt(start + 1) !== 0x5b) {
      return false;
    }
    const end = state.src.indexOf("]]", start + 2);
    if (end < 0) return false;
    if (!silent) {
      const raw = state.src.slice(start + 2, end);
      const parsed = parseWikiTarget(raw);
      const token = state.push("moyue_wikilink", "a", 0);
      token.attrs = [
        ["href", `moyue://wikilink/${encodeURIComponent(parsed.target)}${parsed.heading ? `#${encodeURIComponent(parsed.heading)}` : ""}`],
        ["class", "moyue-wikilink"],
        ["data-target", parsed.target],
      ];
      token.content = parsed.alias || parsed.heading || parsed.target;
    }
    state.pos = end + 2;
    return true;
  });

  md.renderer.rules.moyue_wikilink = (tokens: any[], idx: number) => {
    const token = tokens[idx];
    const attrs = token.attrs?.map(([key, value]: [string, string]) => `${key}="${md.utils.escapeHtml(value)}"`).join(" ") ?? "";
    return `<a ${attrs}>${md.utils.escapeHtml(token.content)}</a>`;
  };
}

export function preprocessEmbeds(markdown: string) {
  return markdown.replace(/^!\[\[([^\]]+)]]$/gm, (_, raw: string) => {
    const parsed = parseWikiTarget(raw);
    const label = parsed.alias || parsed.heading || parsed.target;
    return `<section class="moyue-embed" data-target="${escapeAttribute(parsed.target)}"><div class="moyue-embed__title">${escapeHtml(label)}</div><div class="moyue-embed__body">!embed:${escapeHtml(parsed.target)}</div></section>`;
  });
}

export function preprocessCallouts(markdown: string) {
  const lines = markdown.split(/\r?\n/);
  const output: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(/^>\s*\[!([a-zA-Z0-9_-]+)]([+-])?\s*(.*)$/);
    if (!match) {
      output.push(lines[index]);
      continue;
    }
    const [, type, fold, title] = match;
    const body: string[] = [];
    while (index + 1 < lines.length && lines[index + 1].startsWith(">")) {
      index += 1;
      body.push(lines[index].replace(/^>\s?/, ""));
    }
    const collapsed = fold === "-";
    output.push(
      `<details class="moyue-callout moyue-callout--${escapeAttribute(type.toLowerCase())}" data-callout="${escapeAttribute(type.toLowerCase())}" ${collapsed ? "" : "open"}><summary>${escapeHtml(title || type)}</summary>\n\n${body.join("\n")}\n\n</details>`,
    );
  }
  return output.join("\n");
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
