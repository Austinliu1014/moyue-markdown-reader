import { describe, expect, it } from "vitest";
import { renderMarkdown } from "../../src/markdown/renderer/markdown";

describe("reader compatibility", () => {
  it("renders the roadshow report shape with Chinese tables and ratings", () => {
    const markdown = `# 8月6日路演企业分析报告

> 资料来源：路演排期表（18 家企业，按出场顺序） + 公开信息
> 写作时间：2026-08-06

| 序号 | 公司全称 | 核心赛道 | 投资亮点评级 |
|---|---|---|---|
| 19 | 智瞰深鉴（北京）科技有限公司 | 具身智能 / XR / 能源机器人 | ⭐⭐⭐⭐ |

### 项目 19 · 智瞰深鉴（北京）科技有限公司

- **业务画像**：AI + IOT + XR + 行业的全栈技术开发商。
`;
    const rendered = renderMarkdown(markdown);
    expect(rendered.html).toContain("8月6日路演企业分析报告");
    expect(rendered.html).toContain("<table>");
    expect(rendered.html).toContain("⭐⭐⭐⭐");
    expect(rendered.metadata.outline.length).toBeGreaterThan(1);
  });
});
