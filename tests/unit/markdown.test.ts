import { describe, expect, it } from "vitest";
import {
  extractLinks,
  extractOutline,
  extractTags,
  renderMarkdown,
  slugifyHeading,
} from "../../src/markdown/renderer/markdown";
import { isDangerousUrl } from "../../src/markdown/sanitization/html";
import { normalizeRelativePath } from "../../src/markdown/resolvers/paths";

describe("markdown rendering", () => {
  it("renders basic markdown, tables, tasks, callouts, math, and wikilinks", () => {
    const rendered = renderMarkdown(`# 标题

| A | B |
|---|---|
| 1 | 2 |

- [x] done

> [!warning] 注意
> 内容

公式 $E=mc^2$

[[项目规划|规划]]
`);
    expect(rendered.html).toContain("<table>");
    expect(rendered.html).toContain("moyue-callout--warning");
    expect(rendered.html).toContain("moyue-wikilink");
    expect(rendered.html).toContain("katex");
    expect(rendered.metadata.outline[0].text).toBe("标题");
  });

  it("extracts wikilinks, embeds, markdown links, tags, and headings", () => {
    const markdown = `# A\n#AI #项目/进行中\n[[B#标题|别名]]\n![[C]]\n[local](docs/a.md)`;
    expect(extractOutline(markdown)).toHaveLength(1);
    expect(extractTags(markdown)).toEqual(["AI", "项目/进行中"]);
    expect(extractLinks(markdown, "/a.md").map((link) => link.kind)).toEqual([
      "wiki",
      "embed",
      "markdown",
    ]);
  });

  it("sanitizes unsafe html and dangerous urls", () => {
    const rendered = renderMarkdown(`<script>alert(1)</script><img src=x onerror=alert(1)>`);
    expect(rendered.html).not.toContain("<script");
    expect(rendered.html).not.toContain("onerror");
    expect(isDangerousUrl("javascript:alert(1)")).toBe(true);
  });

  it("normalizes paths and heading anchors", () => {
    expect(normalizeRelativePath("a/../中文 文件/./b.md")).toBe("中文 文件/b.md");
    expect(slugifyHeading("企业 AI 转型方案!")).toBe("企业-ai-转型方案");
  });
});
