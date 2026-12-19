/**
 * Beredskab (schemaVersion 35): the household's stock for a crisis, measured against the authorities'
 * advice "Forberedt på kriser" (be able to manage for 3 days: 3 litres of drinking water per person per
 * day, food for 3 days, medicine and first aid, hygiene, heat, light, batteries/power banks, cash and an
 * FM radio; water for pets; iodine tablets for people under 40 and pregnant or breastfeeding women).
 * The number of days can be changed (setting preparedness.days). Expired items do not count.
 */
import type { DbAdapter } from "../db/adapter";
import type { Row } from "../domain/registry";
import { updateEntity, type Ctx } from "./entities";
import { getSetting, setSetting } from "./settings";
import { createTask } from "./tasks";

export const PREPAREDNESS_CATEGORIES = ["water", "food", "medicine", "first_aid", "hygiene", "heat", "light", "power", "cash", "radio", "iodine", "pet", "other"] as const;
export type PreparednessCategory = (typeof PREPAREDNESS_CATEGORIES)[number];

export const PREPAREDNESS_LABELS: Record<PreparednessCategory, string> = {
  water: "Drikkevand",
  food: "Mad",
  medicine: "Medicin",
  first_aid: "Førstehjælp",
  hygiene: "Hygiejne",
  heat: "Varme",
  light: "Lys",
  power: "Batterier og powerbanks",
  cash: "Kontanter og betalingskort",
  radio: "FM-radio på batterier",
  iodine: "Jodtabletter",
  pet: "Foder og vand til husdyr",
  other: "Andet",
};

/** What the authorities suggest for each category (shown as help). */
export const PREPAREDNESS_HINTS: Record<PreparednessCategory, string> = {
  water: "3 liter pr. person pr. døgn. Angiv antal i liter (l, dl, cl eller ml).",
  food: "Langtidsholdbar mad, der er let at tilberede. Angiv antal i døgnrationer (1 = én persons mad i ét døgn).",
  medicine: "Nødvendig medicin til mindst lige så mange døgn.",
  first_aid: "Førstehjælpskasse med plaster, forbindinger og smertestillende.",
  hygiene: "Toiletpapir, vådservietter, bleer, bind/tamponer, affaldsposer.",
  heat: "Tæpper, dyner og varmt tøj.",
  light: "Lommelygter, pandelamper og stearinlys.",
  power: "Batterier og opladte powerbanks.",
  cash: "Betalingskort (husk pinkoden) og kontanter i mønter og små sedler.",
  radio: "FM-radio, der kører på batterier eller håndsving.",
  iodine: "Til personer under 40 år samt gravide og ammende.",
  pet: "Foder og vand til husdyrene.",
  other: "Andet, der hører til beredskabet.",
};

export const DEFAULT_PREPAREDNESS_DAYS = 3;
export const WATER_LITRES_PER_PERSON_DAY = 3;
const LITRES: Record<string, number> = { l: 1, liter: 1, dl: 0.1, cl: 0.01, ml: 0.001 };

export async function getPreparednessDays(db: DbAdapter): Promise<number> {
  const d = Number(await getSetting<number>(db, "preparedness.days", DEFAULT_PREPAREDNESS_DAYS));
  return Number.isFinite(d) && d >= 1 && d <= 60 ? Math.round(d) : DEFAULT_PREPAREDNESS_DAYS;
}

export async function setPreparednessDays(ctx: Ctx, days: number): Promise<void> {
  const d = Math.round(Number(days));
  if (!Number.isFinite(d) || d < 1 || d > 60) throw new Error("Vælg mellem 1 og 60 døgn");
  await setSetting(ctx, "preparedness.days", d);
}

export interface PreparednessItem {
  id: string;
  name: string;
  quantity: number;
  unit: string | null;
  expiry_date: string | null;
  expired: boolean;
  /** Expires within 30 days. */
  expiring: boolean;
  place: string | null;
}

export interface PreparednessLine {
  key: PreparednessCategory;
  label: string;
  hint: string;
  /** Measured categories (water, food) have numbers; the rest only need at least one item. */
  need: number | null;
  have: number | null;
  unit: string | null;
  required: boolean;
  ok: boolean;
  items: PreparednessItem[];
  /** Items in a unit PPM cannot count (e.g. water in "stk."). */
  uncounted: string[];
}

export interface PreparednessStatus {
  days: number;
  persons: number;
  pets: number;
  iodineSuggested: boolean;
  lines: PreparednessLine[];
  missing: PreparednessCategory[];
  expired: PreparednessItem[];
  expiring: PreparednessItem[];
}

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** How well the stock covers the household for the chosen number of days. */
export async function preparednessStatus(db: DbAdapter, today: string, opts: { hiddenItems?: Set<string> } = {}): Promise<PreparednessStatus> {
  const days = await getPreparednessDays(db);
  const persons = (await db.select<{ n: number }>("SELECT count(*) AS n FROM person WHERE household = 1 AND archived_at IS NULL"))[0]?.n ?? 0;
  const pets = (await db.select<{ n: number }>("SELECT count(*) AS n FROM pet WHERE archived_at IS NULL"))[0]?.n ?? 0;
  const year = Number(today.slice(0, 4));
  const young = await db.select<{ n: number }>(
    "SELECT count(*) AS n FROM person WHERE household = 1 AND archived_at IS NULL AND ((birth_year IS NOT NULL AND ? - birth_year < 40) OR (birth_date IS NOT NULL AND ? - CAST(substr(birth_date,1,4) AS INTEGER) < 40))",
    [year, year],
  );
  const iodineSuggested = (young[0]?.n ?? 0) > 0;
  const rows = await db.select<{ id: string; name: string; quantity: number | null; unit: string | null; expiry_date: string | null; preparedness: PreparednessCategory; location: string | null }>(
    `SELECT i.id, i.name, i.quantity, i.unit, i.expiry_date, i.preparedness, l.name AS location
       FROM item i LEFT JOIN location l ON l.id = i.location_id
      WHERE i.archived_at IS NULL AND i.preparedness IS NOT NULL ORDER BY i.name`,
  );
  const soon = addDays(today, 30);
  const byCat = new Map<PreparednessCategory, PreparednessItem[]>();
  for (const r of rows) {
    if (opts.hiddenItems?.has(r.id)) continue;
    const it: PreparednessItem = {
      id: r.id,
      name: r.name,
      quantity: Number(r.quantity ?? 0),
      unit: r.unit,
      expiry_date: r.expiry_date,
      expired: !!r.expiry_date && r.expiry_date < today,
      expiring: !!r.expiry_date && r.expiry_date >= today && r.expiry_date <= soon,
      place: r.location,
    };
    byCat.set(r.preparedness, [...(byCat.get(r.preparedness) ?? []), it]);
  }
  const lines: PreparednessLine[] = PREPAREDNESS_CATEGORIES.map((key) => {
    const items = byCat.get(key) ?? [];
    const valid = items.filter((i) => !i.expired && i.quantity > 0);
    const uncounted: string[] = [];
    let need: number | null = null;
    let have: number | null = null;
    let unit: string | null = null;
    if (key === "water") {
      unit = "l";
      need = WATER_LITRES_PER_PERSON_DAY * persons * days;
      have = 0;
      for (const i of valid) {
        const f = LITRES[(i.unit ?? "").trim().toLowerCase()];
        if (f === undefined) uncounted.push(i.name);
        else have += i.quantity * f;
      }
      have = Math.round(have * 10) / 10;
    } else if (key === "food") {
      unit = "døgnrationer";
      need = persons * days;
      have = 0;
      for (const i of valid) {
        if ((i.unit ?? "").trim().toLowerCase().startsWith("døgnration")) have += i.quantity;
        else uncounted.push(i.name);
      }
    }
    const required = key === "other" ? false : key === "iodine" ? iodineSuggested : key === "pet" ? pets > 0 : key === "water" || key === "food" ? persons > 0 : true;
    const ok = need !== null ? have! >= need : valid.length > 0;
    return { key, label: PREPAREDNESS_LABELS[key], hint: PREPAREDNESS_HINTS[key], need, have, unit, required, ok: !required || ok, items, uncounted };
  });
  const all = [...byCat.values()].flat();
  return {
    days,
    persons,
    pets,
    iodineSuggested,
    lines,
    missing: lines.filter((l) => l.required && !l.ok).map((l) => l.key),
    expired: all.filter((i) => i.expired),
    expiring: all.filter((i) => i.expiring),
  };
}

/** The recurring preparedness tasks: half-yearly check and charging the power banks. */
export const PREPAREDNESS_ROUTINES = [
  {
    ref: "preparedness.check",
    title: "Beredskab: halvårligt eftersyn",
    description:
      "Gå beredskabet igennem: udskift vand og mad, der snart udløber (brug det i madplanen), tjek medicin og førstehjælpskasse, test lommelygter og radio, og gennemgå kriseplanen med husstanden.",
    every: 6,
    unit: "month" as const,
  },
  {
    ref: "preparedness.power",
    title: "Beredskab: oplad powerbanks",
    description: "Oplad powerbanks og tjek batterier til lommelygter og radio.",
    every: 3,
    unit: "month" as const,
  },
];

/** Which routines exist (active). */
export async function preparednessRoutines(db: DbAdapter): Promise<Record<string, boolean>> {
  const rows = await db.select<{ system_ref: string }>("SELECT system_ref FROM task WHERE system_ref LIKE 'preparedness.%' AND status = 'active'");
  const on = new Set(rows.map((r) => r.system_ref));
  return Object.fromEntries(PREPAREDNESS_ROUTINES.map((r) => [r.ref, on.has(r.ref)]));
}

/** Turns a routine on (creates or reactivates its recurring task) or off (archives it). */
export async function setPreparednessRoutine(ctx: Ctx, ref: string, on: boolean): Promise<void> {
  const def = PREPAREDNESS_ROUTINES.find((r) => r.ref === ref);
  if (!def) throw new Error("Ukendt påmindelse");
  const [existing] = await ctx.db.select<Row>("SELECT * FROM task WHERE system_ref = ?", [ref]);
  if (existing) {
    await updateEntity(ctx, "task", String(existing.id), { status: on ? "active" : "archived" });
    return;
  }
  if (!on) return;
  await createTask(ctx, {
    title: def.title,
    description: def.description,
    module: "home",
    source: "system",
    system_ref: ref,
    reminder_days: 14,
    recurrence: { kind: "interval", unit: def.unit, every: def.every },
    firstDueDate: addDays(ctx.clock.today(), 14),
  });
}
