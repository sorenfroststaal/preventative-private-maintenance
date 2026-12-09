/**
 * Data for the timeline on Overblik: a catalogue of data elements (sources) and the values of a
 * layout's series per period (bucket). Every source is computed here; the UI only draws.
 * Health events respect private health data through `timelineEvents`.
 */
import type { DbAdapter, SqlValue } from "../db/adapter";
import { addDays, addMonths, parseYmd } from "../recurrence/dates";
import { categoryWithChildren } from "../repo/financeHistory";
import { partySql } from "../repo/transactionParties";
import { TIMELINE_KINDS, timelineEvents, type TimelineEvent, type TimelineKind } from "../repo/timeline";
import type { Granularity, SeriesDisplay, TimelineLayout, TimelineRange, TimelineSeries } from "./layout";

export type TimelineUnit = "money" | "count" | "km";

export interface TimelineBucket {
  /** "2026-11", "2026-W48" or "2026-Q4". */
  key: string;
  /** First day (YYYY-MM-DD). */
  start: string;
  /** Last day, inclusive. */
  end: string;
}

export interface SourceParam {
  key: string;
  label: string;
  /** Required parameters must be chosen before the series can be added. */
  required: boolean;
  options: { value: string; label: string }[];
}

export interface TimelineSource {
  id: string;
  group: string;
  label: string;
  description: string;
  unit: TimelineUnit;
  /** Module colour token used when the series has no colour of its own. */
  module: string;
  /** How a new series from this source is shown at first. */
  display: SeriesDisplay;
  displays: SeriesDisplay[];
  params: SourceParam[];
}

const NUMERIC: SeriesDisplay[] = ["bar", "line", "area", "step"];
const EVENTS: SeriesDisplay[] = ["bar", "line", "area", "step", "markers"];

type Catalogue = Omit<TimelineSource, "params"> & { params?: (db: DbAdapter) => Promise<SourceParam[]> };

const categoryParam = (required: boolean) => async (db: DbAdapter): Promise<SourceParam[]> => {
  const cats = await db.select<{ id: string; name: string; parent_id: string | null; kind: string }>(
    "SELECT id, name, parent_id, kind FROM category WHERE archived_at IS NULL AND kind != 'transfer'",
  );
  const byId = new Map(cats.map((c) => [c.id, c]));
  const path = (c: (typeof cats)[number]) => {
    const parts = [c.name];
    const seen = new Set([c.id]);
    let p = c.parent_id ? byId.get(c.parent_id) : undefined;
    while (p && !seen.has(p.id)) {
      parts.unshift(p.name);
      seen.add(p.id);
      p = p.parent_id ? byId.get(p.parent_id) : undefined;
    }
    return parts.join(" › ");
  };
  const options = cats.map((c) => ({ value: c.id, label: `${path(c)}${c.kind === "income" ? " (indtægt)" : ""}` })).sort((a, b) => a.label.localeCompare(b.label, "da"));
  return [{ key: "categoryId", label: "Kategori", required, options }];
};

const vehicleParam = async (db: DbAdapter): Promise<SourceParam[]> => {
  const rows = await db.select<{ id: string; name: string }>("SELECT id, name FROM vehicle WHERE archived_at IS NULL ORDER BY name");
  return [{ key: "vehicleId", label: "Køretøj", required: false, options: rows.map((r) => ({ value: r.id, label: r.name })) }];
};

const CATALOGUE: Catalogue[] = [
  { id: "finance.expense", group: "Økonomi", label: "Udgifter", description: "Forbrug pr. periode (overførsler tæller ikke)", unit: "money", module: "food", display: "bar", displays: NUMERIC },
  { id: "finance.income", group: "Økonomi", label: "Indtægter", description: "Indtægter pr. periode", unit: "money", module: "finance", display: "bar", displays: NUMERIC },
  { id: "finance.net", group: "Økonomi", label: "Netto", description: "Indtægter minus udgifter", unit: "money", module: "overview", display: "line", displays: NUMERIC },
  { id: "finance.category", group: "Økonomi", label: "Kategori", description: "Én kategori med underkategorier", unit: "money", module: "finance", display: "line", displays: NUMERIC, params: categoryParam(true) },
  { id: "finance.budget", group: "Økonomi", label: "Budget", description: "Budgetteret forbrug (alle udgiftskategorier eller én)", unit: "money", module: "settings", display: "line", displays: NUMERIC, params: categoryParam(false) },
  { id: "home.purchases", group: "Bolig og bil", label: "Indkøb af ting", description: "Købspris for genstande efter købsdato", unit: "money", module: "home", display: "bar", displays: NUMERIC },
  { id: "vehicle.km", group: "Bolig og bil", label: "Kørte km", description: "Beregnet ud fra km-stande", unit: "km", module: "vehicle", display: "line", displays: NUMERIC, params: vehicleParam },
  { id: "tasks.completed", group: "Opgaver", label: "Udførte opgaver", description: "Antal udførte opgaver", unit: "count", module: "tasks", display: "bar", displays: NUMERIC },
  { id: "tasks.due", group: "Opgaver", label: "Opgaver med frist", description: "Antal åbne opgaver efter frist", unit: "count", module: "calendar", display: "bar", displays: NUMERIC },
  ...TIMELINE_KINDS.filter((k) => k.id !== "task").map(
    (k): Catalogue => ({ id: `events.${k.id}`, group: "Begivenheder", label: k.label, description: `Antal begivenheder: ${k.label.toLowerCase()}`, unit: "count", module: k.module, display: "markers", displays: EVENTS }),
  ),
];

const SOURCE_BY_ID = new Map(CATALOGUE.map((s) => [s.id, s]));

/** Every data element with its parameter choices (categories, vehicles …). */
export async function timelineSources(db: DbAdapter): Promise<TimelineSource[]> {
  const out: TimelineSource[] = [];
  for (const s of CATALOGUE) {
    const { params, ...rest } = s;
    out.push({ ...rest, params: params ? await params(db) : [] });
  }
  return out;
}

/** Accounts for the account filter. */
export const timelineAccounts = (db: DbAdapter) =>
  db.select<{ id: string; name: string }>("SELECT id, name FROM account WHERE archived_at IS NULL ORDER BY name");

// ---------- Periods ----------

const pad = (n: number) => String(n).padStart(2, "0");
const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
const monthEnd = (d: string) => addDays(addMonths(monthStart(d), 1), -1);
const weekday = (d: string) => {
  const { y, m, d: day } = parseYmd(d);
  return (new Date(Date.UTC(y, m - 1, day)).getUTCDay() + 6) % 7; // Monday = 0
};
const isoWeek = (monday: string) => {
  const thursday = addDays(monday, 3);
  const y = Number(thursday.slice(0, 4));
  const jan4 = `${y}-01-04`;
  const week1 = addDays(jan4, -weekday(jan4));
  const days = Math.round((Date.parse(`${monday}T00:00:00Z`) - Date.parse(`${week1}T00:00:00Z`)) / 86_400_000);
  return `${y}-W${pad(days / 7 + 1)}`;
};

/** The first and last day of a layout's period. */
export function rangeDates(range: TimelineRange, today: string): { from: string; to: string } {
  if (range.kind === "custom") return range.from <= range.to ? { from: range.from, to: range.to } : { from: range.to, to: range.from };
  const first = range.kind === "ytd" ? `${today.slice(0, 4)}-01-01` : addMonths(monthStart(today), -(range.back - 1));
  return { from: first, to: monthEnd(addMonths(monthStart(today), range.ahead)) };
}

/** Periods covering [from, to]. The first and last period may reach outside it (whole weeks, months, quarters). */
export function timelineBuckets(from: string, to: string, g: Granularity): TimelineBucket[] {
  const out: TimelineBucket[] = [];
  if (g === "week") {
    for (let s = addDays(from, -weekday(from)); s <= to && out.length < 600; s = addDays(s, 7)) out.push({ key: isoWeek(s), start: s, end: addDays(s, 6) });
  } else if (g === "month") {
    for (let s = monthStart(from); s <= to && out.length < 600; s = addMonths(s, 1)) out.push({ key: s.slice(0, 7), start: s, end: monthEnd(s) });
  } else {
    const q0 = Math.floor((Number(from.slice(5, 7)) - 1) / 3) * 3 + 1;
    for (let s = `${from.slice(0, 4)}-${pad(q0)}-01`; s <= to && out.length < 600; s = addMonths(s, 3)) {
      out.push({ key: `${s.slice(0, 4)}-Q${(Number(s.slice(5, 7)) - 1) / 3 + 1}`, start: s, end: addDays(addMonths(s, 3), -1) });
    }
  }
  return out;
}

/** Index of the bucket a date falls in, or -1. Buckets are sorted and contiguous. */
export function bucketIndex(buckets: TimelineBucket[], date: string): number {
  let lo = 0;
  let hi = buckets.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const b = buckets[mid]!;
    if (date < b.start) hi = mid - 1;
    else if (date > b.end) lo = mid + 1;
    else return mid;
  }
  return -1;
}

// ---------- Values ----------

export interface TimelineMarker {
  date: string;
  title: string;
  ref: { type: string; id: string };
}

export interface TimelineSeriesData {
  id: string;
  label: string;
  unit: TimelineUnit;
  module: string;
  /** One value per bucket; null = no data (for example no km readings around the period). */
  values: (number | null)[];
  /** Single events, for the "markers" display. */
  markers: TimelineMarker[];
  /** The source no longer exists (for example from a newer version). */
  unknown?: boolean;
}

/** True when a series has at least one point in the period: a value other than 0, or a marker. */
export function seriesHasPoints(s: TimelineSeriesData): boolean {
  return s.markers.length > 0 || s.values.some((v) => v !== null && v !== 0);
}

export interface TimelineData {
  from: string;
  to: string;
  buckets: TimelineBucket[];
  series: TimelineSeriesData[];
}

interface Opts {
  today: string;
  userId: string | null;
}

interface Ctx2 extends Opts {
  db: DbAdapter;
  buckets: TimelineBucket[];
  from: string;
  to: string;
  accountIds: string[];
  partyIds: string[];
  events: (kind: TimelineKind) => Promise<TimelineEvent[]>;
  flowMemo?: Promise<{ income: number[]; expense: number[] }>;
}

const zeros = (b: TimelineBucket[]) => b.map(() => 0);
const accountSql = (ids: string[]) => (ids.length ? { sql: ` AND t.account_id IN (${ids.map(() => "?").join(",")})`, params: ids as SqlValue[] } : { sql: "", params: [] as SqlValue[] });
/** Account and person/household filters of the layout, as " AND …" for bank_transaction t. */
const txFilterSql = (c: Ctx2) => {
  const acc = accountSql(c.accountIds);
  const party = partySql(c.partyIds);
  return { sql: acc.sql + (party.sql ? ` AND ${party.sql}` : ""), params: [...acc.params, ...party.params] };
};

/** Daily income/expense rows in the period (transfers left out), same rules as `monthlyFlow`. */
function flows(c: Ctx2): Promise<{ income: number[]; expense: number[] }> {
  return (c.flowMemo ??= loadFlows(c));
}

async function loadFlows(c: Ctx2): Promise<{ income: number[]; expense: number[] }> {
  const acc = txFilterSql(c);
  const rows = await c.db.select<{ d: string; kind: string | null; pos: number; neg: number }>(
    `SELECT t.booking_date AS d, c.kind AS kind,
            SUM(CASE WHEN t.amount_minor > 0 THEN t.amount_minor ELSE 0 END) AS pos,
            SUM(CASE WHEN t.amount_minor < 0 THEN t.amount_minor ELSE 0 END) AS neg
       FROM bank_transaction t LEFT JOIN category c ON c.id = t.category_id
      WHERE t.booking_date BETWEEN ? AND ? AND (c.kind IS NULL OR c.kind != 'transfer')${acc.sql}
      GROUP BY t.booking_date, c.kind`,
    [c.buckets[0]!.start, c.buckets[c.buckets.length - 1]!.end, ...acc.params],
  );
  const income = zeros(c.buckets);
  const expense = zeros(c.buckets);
  for (const r of rows) {
    const i = bucketIndex(c.buckets, r.d);
    if (i < 0) continue;
    if (r.kind === "income") income[i]! += r.pos + r.neg;
    else if (r.kind === "expense") expense[i]! -= r.pos + r.neg;
    else {
      income[i]! += r.pos;
      expense[i]! -= r.neg;
    }
  }
  return { income, expense };
}

async function categoryValues(c: Ctx2, categoryId: string): Promise<number[]> {
  const [cat] = await c.db.select<{ kind: string }>("SELECT kind FROM category WHERE id = ?", [categoryId]);
  const out = zeros(c.buckets);
  if (!cat) return out;
  const ids = await categoryWithChildren(c.db, categoryId);
  const acc = txFilterSql(c);
  const rows = await c.db.select<{ d: string; s: number }>(
    `SELECT t.booking_date AS d, SUM(t.amount_minor) AS s FROM bank_transaction t
      WHERE t.category_id IN (${ids.map(() => "?").join(",")}) AND t.booking_date BETWEEN ? AND ?${acc.sql} GROUP BY t.booking_date`,
    [...ids, c.buckets[0]!.start, c.buckets[c.buckets.length - 1]!.end, ...acc.params],
  );
  const sign = cat.kind === "income" ? 1 : -1;
  for (const r of rows) {
    const i = bucketIndex(c.buckets, r.d);
    if (i >= 0) out[i]! += sign * r.s;
  }
  return out;
}

/**
 * Budget per bucket. Monthly amounts are spread over the days of the month, so weeks get their
 * share and quarters the sum. Without a category: every expense category with a budget line.
 */
async function budgetValues(c: Ctx2, categoryId: string | undefined): Promise<number[]> {
  let ids: string[];
  if (categoryId) ids = await categoryWithChildren(c.db, categoryId);
  else ids = (await c.db.select<{ id: string }>("SELECT id FROM category WHERE kind = 'expense'")).map((r) => r.id);
  const out = zeros(c.buckets);
  if (!ids.length) return out;
  const first = c.buckets[0]!.start;
  const last = c.buckets[c.buckets.length - 1]!.end;
  const years: number[] = [];
  for (let y = Number(first.slice(0, 4)); y <= Number(last.slice(0, 4)); y++) years.push(y);
  const lines = await c.db.select<{ year: number; month: number | null; amount_minor: number }>(
    `SELECT b.year, l.month, l.amount_minor FROM budget_line l JOIN budget b ON b.id = l.budget_id
      WHERE l.category_id IN (${ids.map(() => "?").join(",")}) AND b.year IN (${years.map(() => "?").join(",")})`,
    [...ids, ...years],
  );
  // Amount per calendar month.
  const perMonth = new Map<string, number>();
  for (const l of lines) {
    for (let m = 1; m <= 12; m++) {
      if (l.month !== null && l.month !== m) continue;
      const k = `${l.year}-${pad(m)}`;
      perMonth.set(k, (perMonth.get(k) ?? 0) + l.amount_minor);
    }
  }
  c.buckets.forEach((b, i) => {
    if (b.start === monthStart(b.start) && b.end >= monthEnd(b.start)) {
      // Whole months.
      let total = 0;
      for (let s = b.start; s <= b.end; s = addMonths(s, 1)) total += perMonth.get(s.slice(0, 7)) ?? 0;
      out[i] = total;
    } else {
      let total = 0;
      for (let d = b.start; d <= b.end; d = addDays(d, 1)) {
        const days = Number(monthEnd(d).slice(8, 10));
        total += (perMonth.get(d.slice(0, 7)) ?? 0) / days;
      }
      out[i] = Math.round(total);
    }
  });
  return out;
}

async function purchaseValues(c: Ctx2): Promise<number[]> {
  const rows = await c.db.select<{ d: string; s: number }>(
    "SELECT purchase_date AS d, SUM(COALESCE(purchase_price_minor, 0)) AS s FROM item WHERE archived_at IS NULL AND purchase_date BETWEEN ? AND ? GROUP BY purchase_date",
    [c.buckets[0]!.start, c.buckets[c.buckets.length - 1]!.end],
  );
  const out = zeros(c.buckets);
  for (const r of rows) {
    const i = bucketIndex(c.buckets, r.d);
    if (i >= 0) out[i]! += r.s;
  }
  return out;
}

const dayNo = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

/**
 * Km driven per bucket from odometer readings, interpolated linearly between readings. A bucket
 * outside the readings of every vehicle has no value (null); nothing is extrapolated.
 */
export async function kmValues(db: DbAdapter, buckets: TimelineBucket[], vehicleId?: string): Promise<(number | null)[]> {
  const rows = await db.select<{ vehicle_id: string; d: string; km: number }>(
    `SELECT r.vehicle_id, r.reading_date AS d, MAX(r.km) AS km FROM odometer_reading r JOIN vehicle v ON v.id = r.vehicle_id
      WHERE v.archived_at IS NULL${vehicleId ? " AND r.vehicle_id = ?" : ""} GROUP BY r.vehicle_id, r.reading_date ORDER BY r.vehicle_id, r.reading_date`,
    vehicleId ? [vehicleId] : [],
  );
  const byVehicle = new Map<string, { x: number; km: number }[]>();
  for (const r of rows) {
    const list = byVehicle.get(r.vehicle_id) ?? [];
    // Keep the curve non-decreasing (a typo in one reading must not give negative km).
    const prev = list[list.length - 1];
    list.push({ x: dayNo(r.d), km: prev ? Math.max(prev.km, r.km) : r.km });
    byVehicle.set(r.vehicle_id, list);
  }
  const at = (pts: { x: number; km: number }[], x: number): number | null => {
    if (!pts.length || x < pts[0]!.x || x > pts[pts.length - 1]!.x) return null;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      if (x <= b.x) return a.km + ((b.km - a.km) * (x - a.x)) / (b.x - a.x || 1);
    }
    return pts[pts.length - 1]!.km;
  };
  return buckets.map((b) => {
    let total: number | null = null;
    for (const pts of byVehicle.values()) {
      // Clip the bucket to the readings, so a bucket half covered counts the covered part.
      const x0 = Math.max(dayNo(b.start), pts[0]!.x);
      const x1 = Math.min(dayNo(b.end) + 1, pts[pts.length - 1]!.x);
      if (x1 <= x0) continue;
      const k0 = at(pts, x0);
      const k1 = at(pts, x1);
      if (k0 === null || k1 === null) continue;
      total = (total ?? 0) + Math.round(k1 - k0);
    }
    return total;
  });
}

function countEvents(c: Ctx2, events: TimelineEvent[]): { values: number[]; markers: TimelineMarker[] } {
  const values = zeros(c.buckets);
  const markers: TimelineMarker[] = [];
  for (const e of events) {
    // Periods (loans, lending, work orders) count where they start, or at the first bucket if they started earlier.
    const date = e.start < c.buckets[0]!.start ? c.buckets[0]!.start : e.start;
    const i = bucketIndex(c.buckets, date);
    if (i < 0) continue;
    values[i]! += 1;
    markers.push({ date, title: e.detail ? `${e.title} (${e.detail})` : e.title, ref: e.ref });
  }
  return { values, markers };
}

async function sourceValues(c: Ctx2, s: TimelineSeries): Promise<{ values: (number | null)[]; markers: TimelineMarker[] }> {
  const none = { markers: [] as TimelineMarker[] };
  switch (s.source) {
    case "finance.expense":
      return { values: (await flows(c)).expense, ...none };
    case "finance.income":
      return { values: (await flows(c)).income, ...none };
    case "finance.net": {
      const f = await flows(c);
      return { values: f.income.map((v, i) => v - f.expense[i]!), ...none };
    }
    case "finance.category":
      return { values: s.params.categoryId ? await categoryValues(c, s.params.categoryId) : zeros(c.buckets), ...none };
    case "finance.budget":
      return { values: await budgetValues(c, s.params.categoryId || undefined), ...none };
    case "home.purchases":
      return { values: await purchaseValues(c), ...none };
    case "vehicle.km":
      return { values: await kmValues(c.db, c.buckets, s.params.vehicleId || undefined), ...none };
    case "tasks.completed":
      return countEvents(c, (await c.events("task")).filter((e) => e.status === "done"));
    case "tasks.due":
      return countEvents(c, (await c.events("task")).filter((e) => e.status !== "done"));
  }
  if (s.source.startsWith("events.")) {
    const kind = s.source.slice(7) as TimelineKind;
    if (TIMELINE_KINDS.some((k) => k.id === kind)) return countEvents(c, await c.events(kind));
  }
  return { values: c.buckets.map(() => null), ...none };
}

/** Default label: "Kategori: Bolig › El", "Kørte km: Familiebil" … */
async function defaultLabel(db: DbAdapter, s: TimelineSeries): Promise<string> {
  const src = SOURCE_BY_ID.get(s.source);
  if (!src) return "Ukendt dataelement";
  if (s.params.categoryId) {
    const [c] = await db.select<{ name: string }>("SELECT name FROM category WHERE id = ?", [s.params.categoryId]);
    return c ? `${src.label}: ${c.name}` : src.label;
  }
  if (s.params.vehicleId) {
    const [v] = await db.select<{ name: string }>("SELECT name FROM vehicle WHERE id = ?", [s.params.vehicleId]);
    return v ? `${src.label}: ${v.name}` : src.label;
  }
  return src.label;
}

/** All series of a layout, computed over its period (or over `override` when the user zooms). */
export async function timelineData(db: DbAdapter, layout: TimelineLayout, o: Opts & { override?: { from: string; to: string } }): Promise<TimelineData> {
  const { from, to } = o.override ?? rangeDates(layout.range, o.today);
  const buckets = timelineBuckets(from, to, layout.granularity);
  const cache = new Map<TimelineKind, Promise<TimelineEvent[]>>();
  const c: Ctx2 = {
    db,
    today: o.today,
    userId: o.userId,
    buckets,
    from,
    to,
    accountIds: layout.filters.accountIds,
    partyIds: layout.filters.partyIds,
    events: (kind) => {
      let p = cache.get(kind);
      if (!p) {
        p = timelineEvents(db, { from: buckets[0]!.start, to: buckets[buckets.length - 1]!.end, kinds: [kind], today: o.today, userId: o.userId });
        cache.set(kind, p);
      }
      return p;
    },
  };
  const series: TimelineSeriesData[] = [];
  for (const s of layout.series) {
    const src = SOURCE_BY_ID.get(s.source);
    const r = buckets.length ? await sourceValues(c, s) : { values: [], markers: [] };
    let values = r.values;
    if (s.cumulative) {
      let run = 0;
      values = values.map((v) => (v === null ? null : (run += v)));
    }
    series.push({
      id: s.id,
      label: s.label?.trim() || (await defaultLabel(db, s)),
      unit: src?.unit ?? "count",
      module: src?.module ?? "settings",
      values,
      markers: r.markers,
      ...(src ? {} : { unknown: true }),
    });
  }
  return { from, to, buckets, series };
}
