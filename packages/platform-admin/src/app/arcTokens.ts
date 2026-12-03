import { ADMIN_STATUS_COLORS, resolveAdminPrimaryColor } from "./designTokens";

/** The neutral/semantic values are the UIArc foundation's OKLCH values, converted
 * to sRGB for AntD's color algorithm. The original full palette lives in vendor/foundation.css. */
export function oklchToHex(lightness: number, chroma = 0, hue = 0) {
  const angle = hue * Math.PI / 180, a = chroma * Math.cos(angle), b = chroma * Math.sin(angle);
  const l = (lightness + .3963377774 * a + .2158037573 * b) ** 3;
  const m = (lightness - .1055613458 * a - .0638541728 * b) ** 3;
  const s = (lightness - .0894841775 * a - 1.291485548 * b) ** 3;
  return "#" + [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s,
    -.0041960863 * l - .7034186147 * m + 1.707614701 * s].map(value => {
    const linear = Math.max(0, Math.min(1, value));
    return Math.round(255 * (linear <= .0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - .055)).toString(16).padStart(2, "0");
  }).join("").toUpperCase();
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function hexToChannels(hex: string): [number, number, number] {
  const normalized = hex.replace(/^#/, "");
  return [
    parseInt(normalized.slice(0, 2), 16),
    parseInt(normalized.slice(2, 4), 16),
    parseInt(normalized.slice(4, 6), 16),
  ];
}

function toLinear(channel: number) {
  const normalized = channel / 255;
  return normalized <= .04045 ? normalized / 12.92 : ((normalized + .055) / 1.055) ** 2.4;
}

/** sRGB HEX 转感知均匀 OKLCH，供浅/深双模式分别校准明度与文字对比度。 */
function hexToOklch(hex: string) {
  const [r, g, b] = hexToChannels(hex);
  const lr = toLinear(r), lg = toLinear(g), lb = toLinear(b);
  const l = Math.cbrt(.4122214708 * lr + .5363325363 * lg + .0514459929 * lb);
  const m = Math.cbrt(.2119034982 * lr + .6806995451 * lg + .1073969566 * lb);
  const s = Math.cbrt(.0883024619 * lr + .2817188376 * lg + .6299787005 * lb);
  const L = .2104542553 * l + .793617785 * m - .0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s;
  const B = .0259040371 * l + .7827717662 * m - .808675766 * s;
  const C = Math.hypot(A, B);
  let H = Math.atan2(B, A) * 180 / Math.PI;
  if (H < 0) H += 360;
  return { l: L, c: C, h: C < .0005 ? 0 : H };
}

function relativeLuminance(hex: string) {
  const [r, g, b] = hexToChannels(hex);
  return toLinear(r) * .2126 + toLinear(g) * .7152 + toLinear(b) * .0722;
}

/** 蓝/紫/青/绿/红等饱和品牌色稳定使用白字；仅高明度浅色或亮黄/琥珀色使用深墨字，避免蓝底黑字与悬停闪色。 */
function contrastInk(hex: string) {
  const { l, h } = hexToOklch(hex);
  const luminance = relativeLuminance(hex);
  const brightYellow = h >= 62 && h <= 118 && l >= .68;
  if (luminance >= .40 || l >= .76 || brightYellow) return "#18181B";
  return "#FFFFFF";
}

/** 从默认品牌色或账户自定义色派生浅/深双模式色阶，避免一套 HEX 硬套两种底色。 */
function deriveAccentScale(baseHex: string, dark: boolean) {
  const { l, c, h } = hexToOklch(baseHex);
  const achromatic = c < .025;
  if (achromatic) {
    if (dark) {
      const accent = oklchToHex(.82, c, h);
      const solid = oklchToHex(.88, c, h);
      return {
        accent,
        hover: oklchToHex(.9, c, h),
        strong: oklchToHex(.92, c, h),
        solid,
        solidHover: oklchToHex(.95, c, h),
        controlOn: solid,
        foreground: "#18181B",
        solidForeground: "#18181B",
        controlGlyph: "#18181B",
        controlThumbOn: "#18181B",
        subtleAlpha: ".15",
        borderMix: "28%",
      };
    }
    const accent = oklchToHex(clamp(l, .22, .42), c, h);
    return {
      accent,
      hover: oklchToHex(Math.max(.16, clamp(l, .22, .42) - .06), c, h),
      strong: oklchToHex(Math.min(l, .26), c, h),
      solid: accent,
      solidHover: oklchToHex(Math.max(.16, clamp(l, .22, .42) - .06), c, h),
      controlOn: accent,
      foreground: "#FFFFFF",
      solidForeground: "#FFFFFF",
      controlGlyph: "#FFFFFF",
      controlThumbOn: "#FFFFFF",
      subtleAlpha: ".08",
      borderMix: "20%",
    };
  }

  if (dark) {
    const accentL = clamp(Math.max(l + .14, .69), .68, .77);
    const accentC = Math.min(c, .175);
    const accent = oklchToHex(accentL, accentC, h);
    const strong = oklchToHex(clamp(Math.max(l + .22, .8), .79, .86), Math.min(c, .135), h);
    const brightYellow = h >= 62 && h <= 118 && l >= .68;
    // 深色模式下亮黄/琥珀保留通透金色（配深字），其余饱和色保持饱满中深明度（配白字不漂白）。
    const solidL = brightYellow ? clamp(l - .02, .72, .80) : clamp(l < .50 ? l + .04 : l, .50, .57);
    const solid = oklchToHex(solidL, Math.min(c, .22), h);
    const solidHover = oklchToHex(brightYellow ? Math.min(.84, solidL + .04) : Math.min(.62, solidL + .045), Math.min(c, .21), h);
    const solidInk = contrastInk(solid);
    return {
      accent,
      hover: oklchToHex(Math.min(.84, accentL + .05), Math.min(c, .165), h),
      strong,
      solid,
      solidHover,
      controlOn: solid,
      foreground: contrastInk(accent),
      solidForeground: solidInk,
      controlGlyph: solidInk,
      controlThumbOn: "#FFFFFF",
      subtleAlpha: ".18",
      borderMix: "34%",
    };
  }

  const warmBrightHue = h >= 65 && h <= 155;
  const accent = l > .78 ? oklchToHex(.68, c, h) : baseHex;
  const accentL = hexToOklch(accent).l;
  const strongMaxL = warmBrightHue ? .45 : .48;
  const strong = accentL > strongMaxL ? oklchToHex(strongMaxL, Math.min(c, .22), h) : accent;
  const hover = oklchToHex(Math.max(.28, accentL - .055), Math.min(.28, c * 1.04), h);
  const controlOn = accentL > .72 ? oklchToHex(.64, c, h) : accent;
  const ink = contrastInk(accent);
  const controlInk = contrastInk(controlOn);
  return {
    accent,
    hover,
    strong,
    solid: accent,
    solidHover: hover,
    controlOn,
    foreground: ink,
    solidForeground: ink,
    controlGlyph: controlInk,
    controlThumbOn: "#FFFFFF",
    subtleAlpha: ".09",
    borderMix: "26%",
  };
}

const ACCENT_OVERRIDE_VARS = [
  "--accent",
  "--accent-hover",
  "--accent-strong",
  "--accent-solid",
  "--accent-solid-hover",
  "--accent-solid-foreground",
  "--accent-solid-hover-foreground",
  "--accent-subtle",
  "--accent-subtle-strong",
  "--accent-border",
  "--accent-foreground",
  "--control-on",
  "--control-glyph",
  "--control-thumb-on",
  "--control-fill",
] as const;

export function getArcPalette(dark: boolean, tenantColor?: string | null) {
  const custom = /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(tenantColor?.trim() ?? "");
  const neutralBase = {
    background: oklchToHex(dark ? .19 : 1), surface: oklchToHex(dark ? .215 : 1),
    raised: oklchToHex(dark ? .24 : 1), muted: oklchToHex(dark ? .26 : .978),
    foreground: oklchToHex(dark ? .96 : .15), secondary: oklchToHex(dark ? .77 : .46),
    border: oklchToHex(dark ? .29 : .935),
    success: oklchToHex(dark ? .78 : .49, dark ? .18 : .19, 150),
    warning: oklchToHex(dark ? .83 : .58, dark ? .17 : .18, dark ? 80 : 75),
    danger: oklchToHex(dark ? .76 : .54, dark ? .2 : .21, 25),
  };
  if (!custom) {
    // 默认态沿用 UIArc foundation.css 原版中性色阶（浅色 oklch(33% 0 0)=#353535，深色 oklch(80% 0 0)=#BEBEBE）。
    const accent = oklchToHex(dark ? .8 : .33);
    return {
      custom: false,
      primary: accent,
      link: oklchToHex(dark ? .91 : .24),
      accent,
      ...neutralBase,
    };
  }
  const resolved = resolveAdminPrimaryColor(tenantColor);
  const scale = deriveAccentScale(resolved, dark);
  return {
    custom: true,
    primary: scale.solid,
    link: scale.strong,
    accent: scale.accent,
    ...neutralBase,
  };
}

/** 从任意主题基色在 OKLCH 空间派生左右通透玻璃渐变、轻盈内高光与色晕投影（供渐变开关开启时使用）。 */
function deriveGradientTokens(solidHex: string, dark: boolean) {
  const { l, c, h } = hexToOklch(solidHex);
  const achromatic = c < .025;
  const foreground = contrastInk(solidHex);
  const whiteInk = foreground === "#FFFFFF";

  let left: string, mid: string, right: string;
  let hoverLeft: string, hoverMid: string, hoverRight: string;
  let activeLeft: string, activeRight: string;
  let border: string;

  if (achromatic) {
    // 中性色呈现类磨砂黑/珠光白通透玻璃质感（参考右上角深色光感控件）。
    left = oklchToHex(dark ? .84 : .17, 0, 0);
    mid = oklchToHex(dark ? .91 : .24, 0, 0);
    right = oklchToHex(dark ? .98 : .35, 0, 0);
    hoverLeft = oklchToHex(dark ? .88 : .21, 0, 0);
    hoverMid = oklchToHex(dark ? .94 : .29, 0, 0);
    hoverRight = oklchToHex(dark ? 1 : .41, 0, 0);
    activeLeft = oklchToHex(dark ? .80 : .14, 0, 0);
    activeRight = oklchToHex(dark ? .92 : .28, 0, 0);
    border = oklchToHex(dark ? .82 : .20, 0, 0);
  } else {
    // 彩色主题从左（饱满纯正主色）平滑过渡到右（高明度、柔饱和的通透亮色），避免暗沉发闷。
    const baseL = clamp(l, .42, .74);
    left = oklchToHex(clamp(baseL - .015, .36, .74), Math.min(.27, c * 1.04), h);
    mid = oklchToHex(clamp(baseL + .055, .44, .82), Math.max(0, c * .91), h);
    right = oklchToHex(clamp(baseL + .135, .52, .88), Math.max(0, c * .74), h);
    hoverLeft = oklchToHex(clamp(baseL + .01, .40, .78), Math.min(.27, c * 1.02), h);
    hoverMid = oklchToHex(clamp(baseL + .08, .48, .85), Math.max(0, c * .89), h);
    hoverRight = oklchToHex(clamp(baseL + .16, .56, .91), Math.max(0, c * .70), h);
    activeLeft = oklchToHex(clamp(baseL - .04, .32, .70), Math.min(.27, c * 1.05), h);
    activeRight = oklchToHex(clamp(baseL + .09, .46, .84), Math.max(0, c * .80), h);
    border = `color-mix(in oklab, ${left} ${dark ? "66%" : "72%"}, ${right})`;
  }

  const hoverForeground = contrastInk(hoverLeft);
  const sheen = whiteInk
    ? (achromatic ? "rgb(255 255 255 / .22)" : "rgb(255 255 255 / .30)")
    : "rgb(255 255 255 / .40)";
  const hoverSheen = whiteInk
    ? (achromatic ? "rgb(255 255 255 / .28)" : "rgb(255 255 255 / .38)")
    : "rgb(255 255 255 / .48)";
  const topRim = whiteInk
    ? (achromatic ? "rgb(255 255 255 / .30)" : "rgb(255 255 255 / .44)")
    : "rgb(255 255 255 / .62)";
  const bottomBounce = whiteInk ? "rgb(255 255 255 / .14)" : "rgb(255 255 255 / .28)";
  const glowColor = achromatic ? (dark ? "rgb(0 0 0 / .36)" : "rgb(0 0 0 / .16)") : left;
  const outerShadow = achromatic
    ? `0 1px 2px ${glowColor}, 0 4px 10px -4px ${glowColor}`
    : `0 1px 2px color-mix(in oklab, ${glowColor} ${dark ? "34%" : "24%"}, transparent), 0 4px 12px -4px color-mix(in oklab, ${glowColor} ${dark ? "40%" : "30%"}, transparent)`;
  const outerHoverShadow = achromatic
    ? `0 2px 4px ${glowColor}, 0 6px 14px -4px ${glowColor}`
    : `0 2px 4px color-mix(in oklab, ${glowColor} ${dark ? "40%" : "28%"}, transparent), 0 6px 16px -4px color-mix(in oklab, ${glowColor} ${dark ? "46%" : "36%"}, transparent)`;

  return {
    "--accent-gradient-surface": `radial-gradient(96% 150% at 88% 12%, ${sheen} 0%, rgb(255 255 255 / 0) 68%), linear-gradient(102deg, ${left} 0%, ${mid} 52%, ${right} 100%)`,
    "--accent-gradient-hover": `radial-gradient(96% 150% at 88% 12%, ${hoverSheen} 0%, rgb(255 255 255 / 0) 68%), linear-gradient(102deg, ${hoverLeft} 0%, ${hoverMid} 52%, ${hoverRight} 100%)`,
    "--accent-gradient-active": `linear-gradient(102deg, ${activeLeft} 0%, ${activeRight} 100%)`,
    "--accent-gradient-border": border,
    "--accent-gradient-foreground": foreground,
    "--accent-gradient-hover-foreground": hoverForeground,
    "--accent-gradient-text-shadow": whiteInk ? "0 1px 1px rgb(0 0 0 / .10)" : "none",
    "--accent-gradient-shadow": `inset 0 1px 0.5px ${topRim}, inset 0 -1px 0.5px ${bottomBounce}, ${outerShadow}`,
    "--accent-gradient-hover-shadow": `inset 0 1px 0.5px ${topRim}, inset 0 -1px 0.5px ${bottomBounce}, ${outerHoverShadow}`,
    "--accent-gradient-control": `radial-gradient(110% 150% at 86% 14%, ${sheen} 0%, rgb(255 255 255 / 0) 70%), linear-gradient(108deg, ${left} 0%, ${mid} 54%, ${right} 100%)`,
    "--accent-gradient-progress": `linear-gradient(90deg, ${left} 0%, ${mid} 55%, ${right} 100%)`,
  };
}

export function applyArcThemeTokens(root: HTMLElement, dark: boolean, tenantColor?: string | null) {
  const custom = /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(tenantColor?.trim() ?? "");
  root.dataset.theme = dark ? "dark" : "light";
  for (const [tone, [ink, surface]] of Object.entries(ADMIN_STATUS_COLORS[dark ? "dark" : "light"])) {
    root.style.setProperty(`--rental-status-${tone}-ink`, ink);
    root.style.setProperty(`--rental-status-${tone}-surface`, surface);
  }
  // 每次先清除内联强调色覆盖：未设自定义主题色时完全交还给 UIArc foundation.css 原版中性色。
  ACCENT_OVERRIDE_VARS.forEach(name => root.style.removeProperty(name));
  delete root.dataset.tenantAccent;
  if (!custom) {
    // 仅注入渐变专用变量（关闭渐变开关时零消费，不影响 UIArc 原版纯色；开启后默认中性色也可呈现高级顶光渐变）。
    const neutralSolid = oklchToHex(dark ? .92 : .24);
    Object.entries(deriveGradientTokens(neutralSolid, dark)).forEach(([key, value]) => root.style.setProperty(key, value));
    return;
  }
  const resolved = resolveAdminPrimaryColor(tenantColor);
  const scale = deriveAccentScale(resolved, dark);
  root.dataset.tenantAccent = "";
  const accentChannels = hexToChannels(scale.accent);
  const values: Record<string, string> = {
    "--accent": scale.accent,
    "--accent-hover": scale.hover,
    "--accent-strong": scale.strong,
    "--accent-solid": scale.solid,
    "--accent-solid-hover": scale.solidHover,
    "--accent-solid-foreground": scale.solidForeground,
    "--accent-solid-hover-foreground": contrastInk(scale.solidHover),
    "--accent-subtle": `rgb(${accentChannels.join(" ")} / ${scale.subtleAlpha})`,
    "--accent-subtle-strong": `color-mix(in oklab, var(--accent) ${dark ? "24%" : "14%"}, var(--surface))`,
    "--accent-border": `color-mix(in oklab, var(--accent) ${scale.borderMix}, var(--border))`,
    "--accent-foreground": scale.foreground,
    "--control-on": scale.controlOn,
    "--control-glyph": scale.controlGlyph,
    "--control-thumb-on": scale.controlThumbOn,
    "--control-fill": scale.controlOn,
    ...deriveGradientTokens(scale.solid, dark),
  };
  Object.entries(values).forEach(([key, value]) => root.style.setProperty(key, value));
}
