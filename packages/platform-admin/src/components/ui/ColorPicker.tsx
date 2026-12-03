import { ConfigProvider } from "antd";
import { useRef } from "react";
import { ColorPicker as ArcColorPicker } from "@/registry/components/color-picker/color-picker";
import { ADMIN_DEFAULT_PRIMARY_COLOR } from "../../app/designTokens";
import { useLocale } from "../../app/locale";
import { Button } from "./Button";
import { ArcLocale } from "./ArcLocale";
import { useInputRadiusClip } from "./useInputRadiusClip";

/** 对齐 UIArc 官方 foundation.css 预设色板（默认 neutral 首位，适配 7 格色板宽度）。 */
const PRESET_THEME_SWATCHES = [
  { id: "neutral", color: "#353535" },
  { id: "blue", color: "#0562EF" },
  { id: "violet", color: "#7747FF" },
  { id: "green", color: "#0DB879" },
  { id: "amber", color: "#F3AD20" },
  { id: "coral", color: "#F15F55" },
  { id: "rose", color: "#ED4E9D" },
];

export function ColorPicker({ value, onChange, disabled, id, label }: { value?: string; onChange?: (value: string) => void; disabled?: boolean; id?: string; label?: string }) {
  const { t } = useLocale();
  const root = useRef<HTMLDivElement>(null);
  useInputRadiusClip(root);
  const { componentDisabled: formDisabled } = ConfigProvider.useConfig();
  const off = disabled ?? formDisabled;
  return <div ref={root} id={id} className="arc-color-field" inert={off || undefined} aria-disabled={off}>
    <ArcLocale><ArcColorPicker label={label ?? t("主题色")} value={value || ADMIN_DEFAULT_PRIMARY_COLOR} defaultSwatches={PRESET_THEME_SWATCHES} onValueChange={hex => { if (!off) onChange?.(hex.slice(0, 7).toUpperCase()); }} /></ArcLocale>
    {value && <Button size="small" onClick={() => onChange?.("")}>{t("恢复系统色")}</Button>}
    <span className="text-meta">{t("颜色不使用透明度")}</span>
  </div>;
}
