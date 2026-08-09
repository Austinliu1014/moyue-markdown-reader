import * as Dialog from "@radix-ui/react-dialog";
import * as Switch from "@radix-ui/react-switch";
import * as Slider from "@radix-ui/react-slider";
import { X } from "lucide-react";
import type { Locale, SessionState } from "../../types/domain";

interface Props {
  open: boolean;
  locale: Locale;
  theme: SessionState["theme"];
  fontSize: number;
  readingWidth: number;
  onOpenChange(open: boolean): void;
  onLocale(locale: Locale): void;
  onTheme(theme: SessionState["theme"]): void;
  onFontSize(size: number): void;
  onReadingWidth(width: number): void;
}

export function SettingsDialog({
  open,
  locale,
  theme,
  fontSize,
  readingWidth,
  onOpenChange,
  onLocale,
  onTheme,
  onFontSize,
  onReadingWidth,
}: Props) {
  return (
    <Dialog.Root onOpenChange={onOpenChange} open={open}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="settings-dialog">
          <div className="dialog-titlebar">
            <Dialog.Title>Settings</Dialog.Title>
            <Dialog.Close className="icon-button" type="button">
              <X size={17} />
            </Dialog.Close>
          </div>
          <div className="settings-grid">
            <label>
              Language
              <select onChange={(event) => onLocale(event.target.value as Locale)} value={locale}>
                <option value="zh-CN">简体中文</option>
                <option value="en">English</option>
              </select>
            </label>
            <label>
              Theme
              <select onChange={(event) => onTheme(event.target.value as SessionState["theme"])} value={theme}>
                <option value="system">System</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
                <option value="sepia">Sepia</option>
                <option value="contrast">Contrast</option>
              </select>
            </label>
            <label>
              Font size
              <Slider.Root className="slider" max={22} min={13} onValueChange={([value]) => onFontSize(value)} step={1} value={[fontSize]}>
                <Slider.Track className="slider-track">
                  <Slider.Range className="slider-range" />
                </Slider.Track>
                <Slider.Thumb className="slider-thumb" />
              </Slider.Root>
            </label>
            <label>
              Reading width
              <Slider.Root className="slider" max={1200} min={620} onValueChange={([value]) => onReadingWidth(value)} step={20} value={[readingWidth]}>
                <Slider.Track className="slider-track">
                  <Slider.Range className="slider-range" />
                </Slider.Track>
                <Slider.Thumb className="slider-thumb" />
              </Slider.Root>
            </label>
            <div className="setting-row">
              <span>Safe HTML</span>
              <Switch.Root checked className="switch">
                <Switch.Thumb className="switch-thumb" />
              </Switch.Root>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
