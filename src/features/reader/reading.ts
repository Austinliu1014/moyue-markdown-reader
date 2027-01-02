import type { CSSProperties } from "react";
import type { Locale, ReaderDocument } from "../../types/domain";

export const layouts = {
  scroll: ["上下滑动", "Continuous"],
  single: ["单页", "Single page"],
  spread: ["双页", "Two pages"],
  cover: ["覆盖翻页", "Cover"],
  auto: ["原版", "Original"],
} as const;
export type Layout = keyof typeof layouts;

export const papers = [
  ["#f6edd8", "米纸", "Rice paper"], ["#f5e0ce", "杏仁", "Almond"],
  ["#dcebd9", "豆绿", "Sage"], ["#dfeaf1", "雾蓝", "Mist"],
  ["#eae4f1", "浅藤", "Lilac"], ["#20282a", "夜墨", "Ink"],
] as const;

export const scales = {
  fontSize: [12, 40, 1, 16, "字号", "Font size", "px"],
  letterSpacing: [0, 6, 0.5, 0, "字距", "Letter spacing", "px"],
  lineHeight: [1.2, 2.6, 0.1, 1.8, "行距", "Line height", "×"],
  paragraphSpacing: [0, 2.5, 0.1, 0.8, "段距", "Paragraph gap", "em"],
  readingWidth: [420, 1440, 20, 860, "阅读宽度", "Text width", "px"],
} as const;
export type ReadingPreferences = Record<keyof typeof scales, number> & {
  layout: Layout;
  eyeCare: boolean;
  paperColor: string;
};

export function readingPreferences(input: Partial<ReadingPreferences> = {}): ReadingPreferences {
  const numbers = {} as Record<keyof typeof scales, number>;
  for (const key of Object.keys(scales) as (keyof typeof scales)[]) {
    const [min, max, , fallback] = scales[key];
    const n = input[key];
    numbers[key] = typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  }
  return {
    ...numbers,
    layout: typeof input.layout === "string" && Object.hasOwn(layouts, input.layout) ? input.layout : "auto",
    eyeCare: input.eyeCare === true,
    paperColor: typeof input.paperColor === "string" && /^#[a-f0-9]{6}$/i.test(input.paperColor)
      ? input.paperColor.toLowerCase() : papers[2][0],
  };
}

export function availableLayouts(kind?: ReaderDocument["kind"]): Layout[] {
  if (kind === "csv" || kind === "xmind") return ["scroll", "single"];
  const modes: Layout[] = ["scroll", "single", "spread", "cover"];
  if (kind === "epub" || kind === "html" || kind === "docx") modes.push("auto");
  return modes;
}

export function currentLayout(layout: Layout, kind?: ReaderDocument["kind"]): Layout {
  if (kind === "csv" || kind === "xmind") return layout === "scroll" ? "scroll" : "single";
  return availableLayouts(kind).includes(layout) ? layout : "scroll";
}

export function layoutLabel(mode: Layout, locale: Locale, kind?: ReaderDocument["kind"]) {
  if (mode === "auto" && kind === "epub") return locale === "zh-CN" ? "按章" : "By chapter";
  return layouts[mode][locale === "zh-CN" ? 0 : 1];
}

export function paperInk(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (luminance > 0.28) return "#272923";
  if (luminance < 0.12) return "#f3f2e8";
  return luminance > 0.179 ? "#000000" : "#ffffff";
}

export function readingStyle(p: ReadingPreferences): CSSProperties {
  return {
    "--paper": p.eyeCare ? p.paperColor : "var(--bg)",
    "--text": p.eyeCare ? paperInk(p.paperColor) : "var(--ink)",
    "--type-size": p.fontSize + "px",
    "--tracking": p.letterSpacing + "px",
    "--leading": p.lineHeight,
    "--paragraph": p.paragraphSpacing + "em",
    "--measure": p.readingWidth + "px",
  } as CSSProperties;
}
