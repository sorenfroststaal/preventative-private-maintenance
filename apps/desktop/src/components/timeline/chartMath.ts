/** Pure helpers for the timeline chart: scales, paths, labels and colours. */
import type { TimelineBucket, TimelineSeries, TimelineUnit } from "@ppm/core";
import { formatMoney } from "../../lib/format";

const MONTHS = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
const MONTHS_LONG = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"];
const dmy = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;

/** Short x-axis label: "nov", "jan 27", "u48", "K4 26". `first` adds the year to months. */
export function bucketShort(b: TimelineBucket, first: boolean): string {
  if (b.key.includes("-W")) return `u${Number(b.key.slice(-2))}`;
  if (b.key.includes("-Q")) return `K${b.key.slice(-1)} ${b.key.slice(2, 4)}`;
  const m = Number(b.key.slice(5, 7));
  return m === 1 || first ? `${MONTHS[m - 1]} ${b.key.slice(2, 4)}` : MONTHS[m - 1]!;
}

/** Long label for tooltips and the table. */
export function bucketLong(b: TimelineBucket): string {
  if (b.key.includes("-W")) return `Uge ${Number(b.key.slice(-2))}, ${b.key.slice(0, 4)} (${dmy(b.start)}–${dmy(b.end)})`;
  if (b.key.includes("-Q")) return `${b.key.slice(-1)}. kvartal ${b.key.slice(0, 4)}`;
  return `${MONTHS_LONG[Number(b.key.slice(5, 7)) - 1]} ${b.key.slice(0, 4)}`;
}

export const UNIT_LABEL: Record<TimelineUnit, string> = { money: "kr.", count: "antal", km: "km" };

/** A value in full ("1.234,50 kr.", "3", "1.200 km"). */
export function formatValue(v: number | null, unit: TimelineUnit): string {
  if (v === null) return "ingen data";
  if (unit === "money") return formatMoney(v);
  if (unit === "km") return `${Math.round(v).toLocaleString("da-DK")} km`;
  return Math.round(v).toLocaleString("da-DK");
}

/** A compact axis tick ("12.500", "1,2 mio."). Money is in øre. */
export function formatTick(v: number, unit: TimelineUnit): string {
  const n = unit === "money" ? v / 100 : v;
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toLocaleString("da-DK", { maximumFractionDigits: 1 })} mio.`;
  return Math.round(n).toLocaleString("da-DK");
}

/** The smallest "nice" step (1, 2, 2.5, 5 × 10ⁿ) at least `raw`. Whole numbers only when `integer`. */
export function niceStep(raw: number, integer = false): number {
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 2.5, 5, 10].filter((m) => !integer || mag >= 10 || m !== 2.5).map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  return integer ? Math.max(1, Math.round(step)) : step;
}

/** "Nice" ticks covering [min, max], always including 0. `intervals` forces the number of steps (to line up with another axis). */
export function niceTicks(min: number, max: number, count = 5, integer = false, intervals?: number): number[] {
  const lo = Math.min(0, min);
  let hi = Math.max(0, max);
  if (hi === lo) hi = lo + 1;
  if (intervals && lo === 0) {
    const step = niceStep(hi / intervals, integer);
    return Array.from({ length: intervals + 1 }, (_, i) => Math.round(i * step * 1e6) / 1e6);
  }
  const step = niceStep((hi - lo) / count, integer);
  const start = Math.floor(lo / step) * step;
  const end = Math.ceil(hi / step) * step;
  const out: number[] = [];
  for (let t = start; t <= end + step / 2; t += step) out.push(Math.round(t * 1e6) / 1e6);
  return out;
}

export type Pt = [number, number];

/** Splits points at gaps (null values), so a line is never drawn across missing data. */
export function segments(xs: number[], ys: (number | null)[]): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  ys.forEach((y, i) => {
    if (y === null) {
      if (cur.length) out.push(cur);
      cur = [];
    } else cur.push([xs[i]!, y]);
  });
  if (cur.length) out.push(cur);
  return out;
}

const f = (n: number) => n.toFixed(1);

/** Monotone cubic interpolation (Fritsch–Carlson): smooth, never overshoots the data. */
export function smoothPath(pts: Pt[]): string {
  if (pts.length < 3) return linePath(pts);
  const n = pts.length;
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1]![0] - pts[i]![0]);
    m.push((pts[i + 1]![1] - pts[i]![1]) / (dx[i] || 1));
  }
  const t: number[] = [m[0]!];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1]! * m[i]! <= 0 ? 0 : (m[i - 1]! + m[i]!) / 2);
  t.push(m[n - 2]!);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i]! / m[i]!;
    const b = t[i + 1]! / m[i]!;
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      t[i] = k * a * m[i]!;
      t[i + 1] = k * b * m[i]!;
    }
  }
  let d = `M${f(pts[0]![0])},${f(pts[0]![1])}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[i + 1]!;
    const h = dx[i]! / 3;
    d += ` C${f(x0 + h)},${f(y0 + h * t[i]!)} ${f(x1 - h)},${f(y1 - h * t[i + 1]!)} ${f(x1)},${f(y1)}`;
  }
  return d;
}

export const linePath = (pts: Pt[]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${f(x)},${f(y)}`).join(" ");

/** Steps that hold each value across its whole bucket. */
export function stepPath(pts: Pt[], half: number): string {
  return pts.map(([x, y], i) => `${i ? "L" : "M"}${f(x - half)},${f(y)} L${f(x + half)},${f(y)}`).join(" ");
}

/** Colours that are tried in order for series without their own colour. */
const AUTO_TOKENS = ["overview", "food", "finance", "tasks", "insurance", "home", "health", "vehicle", "maintenance", "ai", "calendar", "lists"];

/** A stored colour as CSS: hex as is, tokens as variables, so themes and custom colours (Udseende) apply. */
export function colorCss(color: string | null): string | null {
  if (!color) return null;
  if (color.startsWith("#")) return color;
  if (color.startsWith("module:")) return `var(--c-${color.slice(7)})`;
  return `var(--${color})`;
}

/**
 * The colour of every series: its own colour, otherwise its module's colour, otherwise the next unused
 * module colour. Follows the series, not its position among the visible ones (hiding one repaints nothing).
 */
export function seriesColors(series: TimelineSeries[], modules: Record<string, string>): Record<string, string> {
  const used = new Set<string>();
  const out: Record<string, string> = {};
  for (const s of series) if (s.color) used.add(colorCss(s.color)!);
  for (const s of series) {
    if (s.color) {
      out[s.id] = colorCss(s.color)!;
      continue;
    }
    const own = `var(--c-${modules[s.id] ?? "overview"})`;
    const pick = !used.has(own) ? own : (AUTO_TOKENS.map((t) => `var(--c-${t})`).find((c) => !used.has(c)) ?? own);
    used.add(pick);
    out[s.id] = pick;
  }
  return out;
}

export const COLOR_CHOICES: { value: string; label: string }[] = [
  { value: "module:overview", label: "Blå" },
  { value: "module:vehicle", label: "Himmelblå" },
  { value: "module:insurance", label: "Petrol" },
  { value: "module:finance", label: "Grøn" },
  { value: "module:lists", label: "Oliven" },
  { value: "module:maintenance", label: "Okker" },
  { value: "module:home", label: "Brun" },
  { value: "module:food", label: "Orange" },
  { value: "module:health", label: "Hindbær" },
  { value: "module:calendar", label: "Blomme" },
  { value: "module:ai", label: "Lilla" },
  { value: "module:tasks", label: "Violet" },
  { value: "module:documents", label: "Grå" },
  { value: "text", label: "Tekstfarve" },
];
