import type { DbAdapter } from "./db/adapter";
import type { Ctx } from "./repo/entities";
import { getSetting, setSetting } from "./repo/settings";

/**
 * Per-user appearance: light/dark mode and custom colours for the accent and the
 * module colour tokens (spec 04 "Farver"). Stored as a setting, so no migration.
 */
export type ThemeMode = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_MODES: ThemeMode[] = ["system", "light", "dark"];
export const THEME_MODE_LABELS: Record<ThemeMode, string> = {
  system: "Følg Windows",
  light: "Lyst",
  dark: "Mørkt",
};

export const COLOR_TOKENS = [
  "accent",
  "overview",
  "tasks",
  "calendar",
  "events",
  "gifts",
  "home",
  "maintenance",
  "vehicle",
  "finance",
  "food",
  "insurance",
  "health",
  "documents",
  "communication",
  "preparedness",
  "ai",
  "lists",
  "export",
  "settings",
] as const;
export type ColorToken = (typeof COLOR_TOKENS)[number];

export type ColorOverrides = Partial<Record<ColorToken, string>>;

export interface Appearance {
  mode: ThemeMode;
  /** Custom colours per theme; a token that is missing uses the built-in colour. */
  colors: Record<ResolvedTheme, ColorOverrides>;
}

export const DEFAULT_APPEARANCE: Appearance = { mode: "system", colors: { light: {}, dark: {} } };

/** Built-in colours; kept equal to apps/desktop/src/styles.css (checked by a desktop test). */
export const DEFAULT_THEME_COLORS: Record<ResolvedTheme, Record<ColorToken, string>> = {
  light: {
    accent: "#1f5e54",
    overview: "#34557a",
    tasks: "#5a4a8c",
    calendar: "#7a3b5e",
    events: "#3a4fa3",
    gifts: "#9b2c5a",
    home: "#8a4f24",
    maintenance: "#6b5713",
    vehicle: "#2f5d8a",
    finance: "#1f6b4a",
    food: "#a13d1c",
    insurance: "#2b5f73",
    health: "#a12a4a",
    documents: "#545b66",
    communication: "#0e6e6e",
    preparedness: "#8a4b00",
    ai: "#7a3f9a",
    lists: "#4f5a1f",
    export: "#2e6b2a",
    settings: "#4d5754",
  },
  dark: {
    accent: "#5bb3a2",
    overview: "#9cbbe0",
    tasks: "#bfb0ef",
    calendar: "#eab0cf",
    events: "#a9b8f5",
    gifts: "#f5a9c6",
    home: "#e6b48a",
    maintenance: "#dcc66a",
    vehicle: "#92bfe9",
    finance: "#7fd0a8",
    food: "#f2a283",
    insurance: "#8cc8dc",
    health: "#f19ab2",
    documents: "#c1c7d0",
    communication: "#7fd6d2",
    preparedness: "#f3c46b",
    ai: "#d6a8ee",
    lists: "#cdd68f",
    export: "#9fd69a",
    settings: "#b8c2be",
  },
};

/** Surface colour per theme (styles.css --surface); custom colours are checked against it. */
export const THEME_SURFACE: Record<ResolvedTheme, string> = { light: "#ffffff", dark: "#1e2422" };

/** Light and dark foreground candidates for text and icons on a custom colour. */
const ON_LIGHT = "#ffffff";
const ON_DARK = "#111816";

const HEX = /^#[0-9a-f]{6}$/;

/** "#ABC" or "#AABBCC" → "#aabbcc"; anything else → null. */
export function normalizeHex(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let v = value.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(v)) v = `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  return HEX.test(v) ? v : null;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const f = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** WCAG 2.x contrast ratio between two "#rrggbb" colours (1–21). */
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

/** White or near-black, whichever reads best on the background. */
export function readableOn(bg: string): string {
  return contrastRatio(ON_LIGHT, bg) >= contrastRatio(ON_DARK, bg) ? ON_LIGHT : ON_DARK;
}

/** Drops unknown keys and invalid colours, so a damaged setting never breaks the UI. */
export function normalizeAppearance(raw: unknown): Appearance {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const mode = THEME_MODES.includes(r.mode as ThemeMode) ? (r.mode as ThemeMode) : "system";
  const colorsRaw = (r.colors && typeof r.colors === "object" ? r.colors : {}) as Record<
    string,
    unknown
  >;
  const colors: Appearance["colors"] = { light: {}, dark: {} };
  for (const theme of ["light", "dark"] as const) {
    const src = (
      colorsRaw[theme] && typeof colorsRaw[theme] === "object" ? colorsRaw[theme] : {}
    ) as Record<string, unknown>;
    for (const token of COLOR_TOKENS) {
      const hex = normalizeHex(src[token]);
      if (hex && hex !== DEFAULT_THEME_COLORS[theme][token]) colors[theme][token] = hex;
    }
  }
  return { mode, colors };
}

export function resolveTheme(mode: ThemeMode, systemPrefersDark: boolean): ResolvedTheme {
  return mode === "system" ? (systemPrefersDark ? "dark" : "light") : mode;
}

/** CSS variable of a token: accent → --accent, a module → --c-<module>. */
export const tokenVar = (token: ColorToken): string =>
  token === "accent" ? "--accent" : `--c-${token}`;

/** Colour of a token in a theme, custom or built-in. */
export function effectiveColor(a: Appearance, theme: ResolvedTheme, token: ColorToken): string {
  return a.colors[theme][token] ?? DEFAULT_THEME_COLORS[theme][token];
}

/**
 * CSS custom properties to set on the root element for the custom colours of a theme.
 * Each custom colour also gets a foreground (--accent-text or --c-<module>-on) with the best contrast.
 */
export function appearanceVars(a: Appearance, theme: ResolvedTheme): Record<string, string> {
  const out: Record<string, string> = {};
  for (const token of COLOR_TOKENS) {
    const c = a.colors[theme][token];
    if (!c) continue;
    out[tokenVar(token)] = c;
    out[token === "accent" ? "--accent-text" : `--c-${token}-on`] = readableOn(c);
  }
  return out;
}

export interface ColorWarning {
  token: ColorToken;
  ratio: number;
  message: string;
}

/**
 * Custom colours that are hard to see on the page background. The accent is used for link
 * text (needs 4.5:1); module colours are used for icons and borders (needs 3:1, WCAG 1.4.11).
 */
export function colorWarnings(a: Appearance, theme: ResolvedTheme): ColorWarning[] {
  const out: ColorWarning[] = [];
  for (const token of COLOR_TOKENS) {
    const c = a.colors[theme][token];
    if (!c) continue;
    const ratio = contrastRatio(c, THEME_SURFACE[theme]);
    const min = token === "accent" ? 4.5 : 3;
    if (ratio < min) {
      out.push({
        token,
        ratio,
        message: `Kontrasten mod baggrunden er ${ratio.toFixed(1).replace(".", ",")}:1 (mindst ${String(min).replace(".", ",")}:1 anbefales). Farven kan være svær at se.`,
      });
    }
  }
  return out;
}

export const appearanceKey = (userId: string): string => `appearance:${userId}`;

export async function getAppearance(db: DbAdapter, userId: string): Promise<Appearance> {
  return normalizeAppearance(await getSetting<unknown>(db, appearanceKey(userId)));
}

export async function setAppearance(ctx: Ctx, userId: string, a: Appearance): Promise<Appearance> {
  const clean = normalizeAppearance(a);
  await setSetting(ctx, appearanceKey(userId), clean);
  return clean;
}
