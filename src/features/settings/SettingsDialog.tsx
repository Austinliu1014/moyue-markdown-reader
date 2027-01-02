import * as Dialog from "@radix-ui/react-dialog";
import * as Switch from "@radix-ui/react-switch";
import { Check, ChevronDown, Palette, RotateCcw, X } from "lucide-react";
import { useAppStore, selectActiveTab } from "../../stores/appStore";
import { availableLayouts, currentLayout, layoutLabel, paperInk, papers, readingPreferences, readingStyle, scales, type Layout } from "../reader/reading";
import type { SessionState } from "../../types/domain";

export function ReadingModeSelect() {
  const { layout, locale } = useAppStore();
  const kind = useAppStore(selectActiveTab)?.reader?.kind;
  const zh = locale === "zh-CN";
  return <label className="reading-mode">
    <select aria-label={zh ? "浏览方式" : "Reading layout"} value={currentLayout(layout, kind)}
      onChange={(event) => useAppStore.setState({ layout: event.target.value as Layout })}>
      {availableLayouts(kind).map((mode) =>
        <option key={mode} value={mode}>{layoutLabel(mode, locale, kind)}</option>)}
    </select>
    <ChevronDown aria-hidden size={14} />
  </label>;
}

export function SettingsDialog({ open, onOpenChange }: { open: boolean; onOpenChange(open: boolean): void }) {
  const store = useAppStore();
  const { locale, theme, eyeCare, paperColor } = store;
  const kind = selectActiveTab(store)?.reader?.kind;
  const zh = locale === "zh-CN";
  const mode = currentLayout(store.layout, kind);
  const selectPaper = (color: string) => useAppStore.setState({ paperColor: color, eyeCare: true });
  const custom = !papers.some(([color]) => color === paperColor);
  return (
    <Dialog.Root onOpenChange={onOpenChange} open={open}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="settings-dialog" aria-describedby={undefined}>
          <div className="dialog-titlebar">
            <Dialog.Title>{zh ? "阅读设置" : "Reading settings"}</Dialog.Title>
            <button type="button" className="reset-reading" onClick={() => useAppStore.setState(readingPreferences())}>
              <RotateCcw size={14} />{zh ? "恢复默认" : "Reset reading"}
            </button>
            <Dialog.Close className="icon-button" type="button" aria-label={zh ? "关闭" : "Close"}><X size={17} /></Dialog.Close>
          </div>
          <div className="settings-body">
            <fieldset>
              <legend>{zh ? "浏览方式" : "Reading layout"}</legend>
              <div className="mode-options">
                {availableLayouts(kind).map((value) => <button type="button" key={value} aria-pressed={mode === value}
                  onClick={() => useAppStore.setState({ layout: value })}>
                  {layoutLabel(value, locale, kind)}
                </button>)}
              </div>
            </fieldset>
            <div className="paper-line">
              <label htmlFor="comfort">{zh ? "护眼底色" : "Comfort background"}</label>
              <Switch.Root id="comfort" className="switch" checked={eyeCare} onCheckedChange={(on) => useAppStore.setState({ eyeCare: on })}>
                <Switch.Thumb className="switch-thumb" />
              </Switch.Root>
            </div>
            <div className="paper-swatches">
              {papers.map(([color, name, en]) => <button key={color} type="button" onClick={() => selectPaper(color)}
                title={color} aria-pressed={eyeCare && color === paperColor}>
                <span style={{ background: color, color: paperInk(color) }}>
                  {eyeCare && color === paperColor && <Check size={17} strokeWidth={2.5} />}
                </span>{zh ? name : en}
              </button>)}
              <label className="paper-picker">
                <span style={{ background: custom ? paperColor : "var(--surface-2)", color: custom ? paperInk(paperColor) : "var(--ink)" }}>
                  <Palette size={17} />
                  <input type="color" value={paperColor} onChange={(e) => selectPaper(e.target.value)}
                    aria-label={zh ? "自定义背景颜色" : "Custom background color"} />
                </span>{zh ? "自定义" : "Custom"}
              </label>
            </div>
            <div className="type-sample" style={readingStyle(store)}>
              <p>{zh ? "风翻书页，树影落在窗前。" : "A breeze turns the page."}</p>
              <p>{zh ? "读到喜欢的句子，可以多停一会儿。" : "Pause on a line you love."}</p>
            </div>
            {kind === "pdf" && <p className="format-note">{zh ? "PDF 保留原版式，可用页面上方的 − / + 缩放。以下排版用于可重排文字。" : "PDF pages use zoom. Typography applies to reflowable text."}</p>}
            <div className="reading-sliders">
              {(Object.keys(scales) as (keyof typeof scales)[]).map((key) => {
                const [min, max, step, , cn, en, unit] = scales[key];
                return <label key={key}>
                  {zh ? cn : en}
                  <input type="range" min={min} max={max} step={step} value={store[key]} aria-label={zh ? cn : en}
                    onChange={(e) => useAppStore.setState({ [key]: e.target.valueAsNumber })} />
                  <span>{store[key]} {unit}</span>
                </label>;
              })}
            </div>
            <div className="appearance-row">
              <label>{zh ? "界面主题" : "Theme"}
                <select value={theme} onChange={(event) => store.setTheme(event.target.value as SessionState["theme"])}>
                  {(["system", "light", "dark", "sepia", "contrast"] as const).map((key, i) =>
                    <option key={key} value={key}>{(zh ? ["跟随系统", "浅色", "深色", "暖棕", "高对比"] : ["System", "Light", "Dark", "Sepia", "Contrast"])[i]}</option>)}
                </select>
              </label>
              <label>{zh ? "语言" : "Language"}
                <select value={locale} onChange={(event) => store.setLocale(event.target.value === "en" ? "en" : "zh-CN")}>
                  <option value="zh-CN">简体中文</option><option value="en">English</option>
                </select>
              </label>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
