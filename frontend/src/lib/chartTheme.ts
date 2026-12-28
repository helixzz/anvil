import { useMemo } from "react";
import { type ResolvedTheme, useTheme } from "@/lib/theme";

export interface ChartPalette {
  mode: ResolvedTheme;
  bg: string;
  text: string;
  textDim: string;
  axis: string;
  grid: string;
  tooltipBg: string;
  tooltipBorder: string;
  read: string;
  write: string;
  ok: string;
  warn: string;
  err: string;
  info: string;
  accent: string;
  purple: string;
  cyan: string;
  blue: string;
  series: string[];
  heatmap: string[];
  fontSans: string;
  fontMono: string;
}

const FONT_SANS =
  '"IBM Plex Sans", "Noto Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif';
const FONT_MONO =
  '"IBM Plex Mono", ui-monospace, "SF Mono", "Menlo", "Monaco", monospace';

/**
 * Pure theme palettes kept in lockstep with src/styles/tokens.css.
 * Computing palettes directly from `resolved` avoids reading stale
 * getComputedStyle() values during React's render phase before effects run.
 */
const DARK_PALETTE: ChartPalette = {
  mode: "dark",
  bg: "#151920",
  text: "#eaedf3",
  textDim: "#7e889b",
  axis: "#303746",
  grid: "#1e242e",
  tooltipBg: "#151920",
  tooltipBorder: "#363f4e",
  read: "#38c6b9",
  write: "#e6962c",
  ok: "#38c693",
  warn: "#e5b83b",
  err: "#e85c5c",
  info: "#5395ea",
  accent: "#e6962c",
  purple: "#9b8cff",
  cyan: "#2ec4d6",
  blue: "#5395ea",
  series: ["#5395ea", "#e6962c", "#38c693", "#9b8cff", "#e85c5c", "#2ec4d6", "#e5b83b", "#38c6b9"],
  heatmap: ["#151920", "#1b3036", "#1e5152", "#267872", "#38a397", "#d99a2c", "#e67e22", "#e85c5c"],
  fontSans: FONT_SANS,
  fontMono: FONT_MONO,
};

const LIGHT_PALETTE: ChartPalette = {
  mode: "light",
  bg: "#ffffff",
  text: "#141820",
  textDim: "#5a6475",
  axis: "#c5cedb",
  grid: "#e3e8f0",
  tooltipBg: "#ffffff",
  tooltipBorder: "#bfc7d4",
  read: "#0d857b",
  write: "#c96f0e",
  ok: "#15805b",
  warn: "#a36c00",
  err: "#c93b3b",
  info: "#1d5fb8",
  accent: "#a85605",
  purple: "#6b5bd2",
  cyan: "#0b8799",
  blue: "#1d5fb8",
  series: ["#1d5fb8", "#a85605", "#0f7a55", "#6b5bd2", "#b83232", "#0b8799", "#946200", "#0d857b"],
  heatmap: ["#e8edf2", "#c8e3df", "#92cbc2", "#51b0a3", "#2b8e82", "#d99628", "#cc6b14", "#b83232"],
  fontSans: FONT_SANS,
  fontMono: FONT_MONO,
};

export function getChartPalette(mode: ResolvedTheme): ChartPalette {
  return mode === "light" ? LIGHT_PALETTE : DARK_PALETTE;
}

/** React hook returning a synchronous, pure ECharts palette matching the active theme. */
export function useChartPalette(): ChartPalette {
  const { resolved } = useTheme();
  return useMemo(() => getChartPalette(resolved), [resolved]);
}

export function chartTooltipStyle(p: ChartPalette) {
  return {
    backgroundColor: p.tooltipBg,
    borderColor: p.tooltipBorder,
    borderWidth: 1,
    textStyle: { color: p.text, fontSize: 12, fontFamily: p.fontSans },
    extraCssText:
      p.mode === "light"
        ? "box-shadow: 0 10px 28px rgba(16,24,40,0.14); border-radius: 6px;"
        : "box-shadow: 0 12px 30px rgba(0,0,0,0.45); border-radius: 6px;",
  };
}

export function chartAxisStyle(p: ChartPalette) {
  return {
    axisLine: { lineStyle: { color: p.axis } },
    axisTick: { lineStyle: { color: p.axis } },
    axisLabel: { color: p.textDim, fontSize: 11, fontFamily: p.fontMono },
    nameTextStyle: { color: p.textDim, fontSize: 11, fontFamily: p.fontSans },
    splitLine: { lineStyle: { color: p.grid } },
  };
}

/** Escape untrusted text before interpolating into ECharts HTML tooltip formatters. */
export function escapeHtml(raw: unknown): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const m = hex.trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Interpolate a heatmap stop color for value t in [0, 1]. */
export function sampleRampColor(ramp: string[], t: number): string {
  if (ramp.length === 0) return "#151920";
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (ramp.length - 1);
  const lo = Math.floor(scaled);
  const hi = Math.min(ramp.length - 1, lo + 1);
  const f = scaled - lo;
  const c1 = parseHexRgb(ramp[lo]);
  const c2 = parseHexRgb(ramp[hi]);
  if (!c1 || !c2) return ramp[lo];
  const r = Math.round(c1[0] + (c2[0] - c1[0]) * f);
  const g = Math.round(c1[1] + (c2[1] - c1[1]) * f);
  const b = Math.round(c1[2] + (c2[2] - c1[2]) * f);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

/** Pick dark or light text with higher WCAG contrast ratio against a hex background. */
export function contrastTextForHex(bgHex: string): string {
  const rgb = parseHexRgb(bgHex);
  if (!rgb) return "#ffffff";
  const lum = relativeLuminance(rgb);
  const darkLum = relativeLuminance([20, 24, 32]); // #141820
  const whiteContrast = 1.05 / (lum + 0.05);
  const darkContrast = (lum + 0.05) / (darkLum + 0.05);
  return whiteContrast >= darkContrast ? "#ffffff" : "#141820";
}
