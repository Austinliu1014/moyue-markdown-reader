import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MoyueApp } from "../../src/app/MoyueApp";
import { availableLayouts, currentLayout, paperInk, papers, readingPreferences } from "../../src/features/reader/reading";
import { pageRange } from "../../src/features/reader/navigation";
import { useAppStore } from "../../src/stores/appStore";
import { parseDocument } from "../../src/services/documents";

const sample = (name: string, text: string) => parseDocument(name, new TextEncoder().encode(text).buffer);

beforeEach(() => {
  localStorage.clear();
  useAppStore.setState({ ...useAppStore.getInitialState(), locale: "zh-CN" }, true);
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("adds reading preferences to old desktop sessions without dropping library or tab data", () => {
  const store = useAppStore.getState();
  store.hydrateSession({ fontSize: 22, readingWidth: 940, theme: "sepia" });
  expect(store.session()).toMatchObject({ ...readingPreferences(), fontSize: 22, readingWidth: 940, theme: "sepia" });
  useAppStore.setState({ eyeCare: true, paperColor: "#20282a", lineHeight: 2, paragraphSpacing: 1.1, layout: "cover", letterSpacing: 2 });
  const saved = store.session();
  useAppStore.setState(readingPreferences());
  store.hydrateSession(saved);
  expect(store.session()).toEqual(saved);
});

it("validates stored colors, layout and numeric limits before using them in styles", () => {
  const p = readingPreferences({ fontSize: 400, lineHeight: -5, paragraphSpacing: NaN,
    paperColor: "#fff;}body{display:none", layout: "other" as never });
  expect(p).toMatchObject({ fontSize: 40, lineHeight: 1.2, paragraphSpacing: 0.8, paperColor: papers[2][0], layout: "auto" });
  expect(new Set(papers.map(([color]) => color)).size).toBe(6);
  expect(paperInk("#010101")).not.toEqual(paperInk("#fafafa"));
});

describe("reading layouts", () => {
  it("keeps a complete last spread, an odd last page and a single page reachable", () => {
    expect(pageRange(1, 6, 2)).toEqual({ first: 0, last: 1, groups: 3 });
    expect(pageRange(5, 6, 2)).toEqual({ first: 4, last: 5, groups: 3 });
    expect(pageRange(4, 5, 2)).toEqual({ first: 4, last: 4, groups: 3 });
    expect(pageRange(0, 1, 2)).toEqual({ first: 0, last: 0, groups: 1 });
  });

  it("keeps original chapters available, and limits tables and sheets to meaningful choices", () => {
    expect(currentLayout("auto", "epub")).toBe("auto");
    expect(currentLayout("auto", "pdf")).toBe("scroll");
    expect(availableLayouts("pdf")).toEqual(["scroll", "single", "spread", "cover"]);
    expect(availableLayouts("csv")).toEqual(["scroll", "single"]);
    expect(currentLayout("spread", "xmind")).toBe("single");
  });

  it("applies live typography, stores only web preferences, and resets without editing the text", async () => {
    useAppStore.getState().openTab(await sample("private.txt", "第一段\n第二段"));
    render(<MoyueApp desktop={false} />);
    expect(document.querySelectorAll(".plain-reader p")).toHaveLength(2);
    fireEvent.change(screen.getByLabelText("浏览方式"), { target: { value: "spread" } });
    expect(document.querySelector(".flow-view")?.getAttribute("data-spread")).toBe("true");
    fireEvent.click(screen.getByLabelText("设置"));
    fireEvent.click(screen.getByRole("button", { name: "豆绿" }));
    for (const [name, value] of [["字号", "24"], ["字距", "1.5"], ["行距", "2"], ["段距", "1.4"]]) {
      fireEvent.change(screen.getByLabelText(name), { target: { value } });
    }
    const saved = localStorage.getItem("moyue.reading.v1")!;
    expect(JSON.parse(saved)).toMatchObject({ layout: "spread", fontSize: 24, letterSpacing: 1.5,
      paragraphSpacing: 1.4, lineHeight: 2, eyeCare: true, paperColor: "#dcebd9" });
    expect(saved).not.toMatch(/private|第一段|openTabs|activePath|workspaceRoot/);
    fireEvent.change(screen.getByLabelText("自定义背景颜色"), { target: { value: "#192835" } });
    expect(document.querySelector<HTMLElement>(".document-surface")!.style.getPropertyValue("--paper")).toBe("#192835");
    fireEvent.click(screen.getByText("恢复默认"));
    expect(useAppStore.getState()).toMatchObject(readingPreferences());
    expect(useAppStore.getState().tabs[0].content).toBe("第一段\n第二段");
  });

  it("only reflows safe HTML, and keeps the original page isolated when switching back", async () => {
    useAppStore.getState().openTab(await sample("page.html",
      '<style>p{color:red}</style><p id="title" onclick="bad()" style="position:fixed">安全段落</p><form><input></form><img src="https://example.invalid/a"><script>bad()</script>'));
    render(<MoyueApp desktop={false} />);
    const layout = screen.getByLabelText("浏览方式");
    fireEvent.change(layout, { target: { value: "cover" } });
    const page = document.querySelector(".book-text")!;
    expect(page).toHaveTextContent("安全段落");
    expect(page.querySelector("style, [style], [id], [onclick], [src], input, form, script")).toBeNull();
    fireEvent.change(layout, { target: { value: "auto" } });
    const frame = document.querySelector('iframe[title="page.html"]')!;
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.getAttribute("srcdoc")).toContain("p{color:red}");
  });
});
