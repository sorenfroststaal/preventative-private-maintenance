/**
 * Meters and readings (schemaVersion 38, ønske 19.12.2026): electricity, water, heat and gas, with the
 * consumption per year worked out from the readings.
 */
import type { DbAdapter } from "../db/adapter";
import type { Row } from "../domain/registry";
import { createEntity, ValidationError, type Ctx } from "./entities";

export const METER_KINDS: [string, string][] = [
  ["electricity", "El"],
  ["water", "Vand"],
  ["heat", "Varme"],
  ["gas", "Gas"],
  ["other", "Andet"],
];

/** Unit suggested for a new meter of each kind. */
export const METER_DEFAULT_UNIT: Record<string, string> = { electricity: "kWh", water: "m³", heat: "MWh", gas: "m³", other: "" };

export interface MeterReading {
  id: string;
  reading_date: string;
  value: number;
  reset: boolean;
  note: string | null;
}

export interface MeterYear {
  year: number;
  consumption: number;
  /** Days of the year that lie between two readings. */
  days_covered: number;
  /** Not the whole year lies between readings: the figure covers only part of it. */
  partial: boolean;
}

export interface MeterRow extends Row {
  property_name: string | null;
  last_reading_date: string | null;
  last_value: number | null;
  readings: number;
}

const DAY = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Active meters with their newest reading. */
export async function listMeters(db: DbAdapter): Promise<MeterRow[]> {
  return db.select<MeterRow>(
    `SELECT m.*, p.name AS property_name,
       (SELECT reading_date FROM meter_reading r WHERE r.meter_id = m.id AND r.archived_at IS NULL ORDER BY reading_date DESC, created_at DESC LIMIT 1) AS last_reading_date,
       (SELECT value FROM meter_reading r WHERE r.meter_id = m.id AND r.archived_at IS NULL ORDER BY reading_date DESC, created_at DESC LIMIT 1) AS last_value,
       (SELECT count(*) FROM meter_reading r WHERE r.meter_id = m.id AND r.archived_at IS NULL) AS readings
       FROM meter m LEFT JOIN property p ON p.id = m.property_id
      WHERE m.archived_at IS NULL ORDER BY m.name`,
  );
}

/** A meter's readings, oldest first. */
export async function meterReadings(db: DbAdapter, meterId: string): Promise<MeterReading[]> {
  const rows = await db.select<Row>(
    "SELECT id, reading_date, value, reset, note FROM meter_reading WHERE meter_id = ? AND archived_at IS NULL ORDER BY reading_date, created_at",
    [meterId],
  );
  return rows.map((r) => ({ id: String(r.id), reading_date: String(r.reading_date), value: Number(r.value), reset: Number(r.reset) === 1, note: (r.note as string | null) ?? null }));
}

/**
 * Consumption per calendar year. The consumption between two readings is spread evenly over the days
 * between them, so a reading on 15 January still gives a figure for the year before. After a reading
 * marked as reset (new meter), the consumption is the new reading itself.
 */
export function meterConsumption(readings: MeterReading[]): MeterYear[] {
  const sorted = [...readings].sort((a, b) => (a.reading_date < b.reading_date ? -1 : a.reading_date > b.reading_date ? 1 : 0));
  const years = new Map<number, { consumption: number; days: number }>();
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1]!;
    const b = sorted[i]!;
    const delta = b.reset ? b.value : b.value - a.value;
    const total = (ms(b.reading_date) - ms(a.reading_date)) / DAY;
    if (total <= 0) continue;
    let t = ms(a.reading_date);
    const end = ms(b.reading_date);
    while (t < end) {
      const y = new Date(t).getUTCFullYear();
      const next = Math.min(end, Date.UTC(y + 1, 0, 1));
      const days = (next - t) / DAY;
      const e = years.get(y) ?? { consumption: 0, days: 0 };
      e.consumption += (delta * days) / total;
      e.days += days;
      years.set(y, e);
      t = next;
    }
  }
  return [...years.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([year, e]) => ({
      year,
      consumption: Math.round(e.consumption * 100) / 100,
      days_covered: Math.round(e.days),
      partial: Math.round(e.days) < (isLeap(year) ? 366 : 365),
    }));
}

export async function meterYearlyConsumption(db: DbAdapter, meterId: string): Promise<MeterYear[]> {
  return meterConsumption(await meterReadings(db, meterId));
}

export interface MeterReadingInput {
  meter_id: string;
  reading_date: string;
  value: number;
  reset?: boolean;
  note?: string | null;
}

/**
 * Adds a reading. A value below the reading before it is refused unless it is marked as reset (new meter
 * or the counter started over), so a typo does not turn into a negative consumption.
 */
export async function addMeterReading(ctx: Ctx, input: MeterReadingInput): Promise<Row> {
  if (!input.reset) {
    const before = await ctx.db.select<{ value: number }>(
      "SELECT value FROM meter_reading WHERE meter_id = ? AND archived_at IS NULL AND reading_date <= ? ORDER BY reading_date DESC, created_at DESC LIMIT 1",
      [input.meter_id, input.reading_date],
    );
    if (before[0] && input.value < Number(before[0].value)) {
      throw new ValidationError(
        [{ path: "value", message: `Tællerstanden er lavere end aflæsningen før (${Number(before[0].value).toLocaleString("da-DK")}). Sæt flueben ved "Ny måler eller nulstillet", hvis tælleren er startet forfra.` }],
        "meter_reading",
      );
    }
  }
  return createEntity(ctx, "meter_reading", {
    meter_id: input.meter_id,
    reading_date: input.reading_date,
    value: input.value,
    reset: input.reset ? 1 : 0,
    note: input.note ?? null,
  });
}

/** Consumption of all active meters in one year (for the annual report). */
export async function metersInYear(db: DbAdapter, year: number): Promise<{ meter: MeterRow; kind: string; unit: string; year: MeterYear | null; previous: MeterYear | null }[]> {
  const out = [];
  for (const m of await listMeters(db)) {
    const ys = await meterYearlyConsumption(db, String(m.id));
    out.push({ meter: m, kind: String(m.kind), unit: String(m.unit ?? ""), year: ys.find((y) => y.year === year) ?? null, previous: ys.find((y) => y.year === year - 1) ?? null });
  }
  return out;
}
