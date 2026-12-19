/**
 * Skat (schemaVersion 37): Økonomi › Skat. Forskudsopgørelser and årsopgørelser per person and year,
 * deductions summed from postings (deduction type on categories and postings), servicefradrag and grøn
 * istandsættelse from work orders, a mileage log with befordringsfradrag, property valuations and
 * improvements, investments with return per year, rentals, tax deadlines and a printable/exportable
 * year report. PPM fetches nothing from Skattestyrelsen: the figures are typed in or summed here.
 */
import type { DbAdapter } from "../db/adapter";
import type { Row } from "../domain/registry";
import { TAX_DEDUCTION_KINDS, type TaxDeductionKind } from "../domain/schemas";
import { buildXlsx, type XlsxInput, type XlsxSheet } from "../report/xlsx";
import { getSetting, setSetting } from "./settings";
import { createTask } from "./tasks";
import { updateEntity, ValidationError, type Ctx } from "./entities";

// ---------- Labels ----------

export const TAX_DEDUCTION_LABELS: Record<TaxDeductionKind, string> = {
  commuting: "Befordring (kørsel til arbejde)",
  service: "Servicefradrag",
  green: "Grøn istandsættelse (håndværkerfradrag)",
  interest: "Renteudgifter",
  union: "Fagforening",
  unemployment_fund: "A-kasse",
  charity: "Gaver til foreninger",
  private_pension: "Private pensionsindbetalinger",
  other: "Andet fradrag",
};

export const TAX_RETURN_KIND_LABELS = { preliminary: "Forskudsopgørelse", final: "Årsopgørelse" } as const;

/** The figures on a forskuds- or årsopgørelse, in the order they are shown and compared. */
export const TAX_RETURN_FIELDS = [
  ["salary_minor", "Lønindkomst før AM-bidrag"],
  ["other_income_minor", "Anden personlig indkomst"],
  ["interest_income_minor", "Renteindtægter"],
  ["interest_expense_minor", "Renteudgifter"],
  ["deductions_minor", "Ligningsmæssige fradrag"],
  ["share_income_minor", "Aktieindkomst"],
  ["taxable_income_minor", "Skattepligtig indkomst"],
  ["total_tax_minor", "Skat i alt"],
  ["paid_tax_minor", "Betalt foreløbig skat"],
  ["result_minor", "Restskat (+) / overskydende skat (−)"],
] as const;
export type TaxReturnField = (typeof TAX_RETURN_FIELDS)[number][0];

export const INVESTMENT_KIND_LABELS: Record<string, string> = {
  share_savings: "Aktiesparekonto",
  free_funds: "Frie midler (depot)",
  pension: "Pension",
  child_savings: "Børneopsparing",
  savings: "Opsparing",
  other: "Andet",
};

export const RENTAL_KIND_LABELS: Record<string, string> = {
  room: "Værelse",
  summerhouse: "Sommerhus",
  property: "Bolig",
  parking: "Parkering/garage",
  item: "Ting",
  other: "Andet",
};

export const MILEAGE_PURPOSE_LABELS: Record<string, string> = {
  commute: "Til og fra arbejde",
  business: "Erhvervsmæssig",
  private: "Privat",
};

// ---------- Rates ----------

/** Rates for one income year. Per-km rates in øre, caps in øre per person. null = not known. */
export interface TaxRates {
  /** Befordringsfradrag per km for 25–120 km a day. */
  commute_low: number | null;
  /** Befordringsfradrag per km above 120 km a day. */
  commute_high: number | null;
  /** Skattefri kørselsgodtgørelse per km for the first 20.000 km a year. */
  allowance_low: number | null;
  /** Skattefri kørselsgodtgørelse per km above 20.000 km a year. */
  allowance_high: number | null;
  /** Servicefradrag, highest deduction per person. */
  service_cap: number | null;
  /** Grøn istandsættelse, highest deduction per person. */
  green_cap: number | null;
}
export const TAX_RATE_KEYS = ["commute_low", "commute_high", "allowance_low", "allowance_high", "service_cap", "green_cap"] as const;
export type TaxRateKey = (typeof TAX_RATE_KEYS)[number];

export const TAX_RATE_LABELS: Record<TaxRateKey, string> = {
  commute_low: "Befordringsfradrag 25–120 km (pr. km)",
  commute_high: "Befordringsfradrag over 120 km (pr. km)",
  allowance_low: "Skattefri kørselsgodtgørelse op til 20.000 km (pr. km)",
  allowance_high: "Skattefri kørselsgodtgørelse over 20.000 km (pr. km)",
  service_cap: "Servicefradrag, højst pr. person",
  green_cap: "Grøn istandsættelse, højst pr. person",
};

/**
 * Published rates (checked 19.12.2026 at Dansk Erhverv, Bolius and DI). 2026 has the temporarily raised
 * befordringsfradrag (3,17/1,59 kr.). Missing values fall back to the latest earlier year and are marked
 * as estimated; the user can correct every rate under Skat › Satser.
 */
export const KNOWN_TAX_RATES: Record<number, Partial<TaxRates>> = {
  2025: { commute_low: 223, commute_high: 112, allowance_low: 381, allowance_high: 223, service_cap: 1_750_000 },
  2026: { commute_low: 317, commute_high: 159, allowance_low: 394, allowance_high: 228, service_cap: 1_830_000, green_cap: 900_000 },
  2027: { commute_low: 244, commute_high: 122, allowance_low: 413, allowance_high: 244 },
};

export const TAX_RATES_KEY = "tax.rates";

export interface ResolvedTaxRates {
  year: number;
  rates: TaxRates;
  /** Keys whose value is not known for the year: taken from an earlier year or missing. */
  estimated: TaxRateKey[];
  /** Keys the user has set for the year. */
  own: TaxRateKey[];
}

type RateTable = Record<string, Partial<TaxRates>>;

async function ownRates(db: DbAdapter): Promise<RateTable> {
  const raw = await getSetting<unknown>(db, TAX_RATES_KEY);
  return raw && typeof raw === "object" ? (raw as RateTable) : {};
}

const validRate = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/** The rates for a year: the user's own, then the published ones, then the latest earlier year (estimated). */
export async function taxRates(db: DbAdapter, year: number): Promise<ResolvedTaxRates> {
  const own = await ownRates(db);
  const lookup = (y: number, k: TaxRateKey): number | undefined => {
    const o = own[String(y)]?.[k];
    if (validRate(o)) return o;
    const p = KNOWN_TAX_RATES[y]?.[k];
    return validRate(p) ? p : undefined;
  };
  const years = [...new Set([...Object.keys(KNOWN_TAX_RATES), ...Object.keys(own)].map(Number))].filter((y) => Number.isInteger(y)).sort((a, b) => b - a);
  const rates = {} as TaxRates;
  const estimated: TaxRateKey[] = [];
  const mine: TaxRateKey[] = [];
  for (const k of TAX_RATE_KEYS) {
    const exact = lookup(year, k);
    if (exact !== undefined) {
      rates[k] = exact;
      if (validRate(own[String(year)]?.[k])) mine.push(k);
      continue;
    }
    estimated.push(k);
    const earlier = years.find((y) => y < year && lookup(y, k) !== undefined);
    rates[k] = earlier !== undefined ? lookup(earlier, k)! : null;
  }
  return { year, rates, estimated, own: mine };
}

/** Saves the user's own rates for a year; null removes an own rate (the published one applies again). */
export async function setTaxRates(ctx: Ctx, year: number, patch: Partial<Record<TaxRateKey, number | null>>): Promise<void> {
  if (!Number.isInteger(year) || year < 1900 || year > 2200) throw new ValidationError([{ path: "year", message: "Ugyldigt år" }], "setting");
  const all = await ownRates(ctx.db);
  const cur = { ...(all[String(year)] ?? {}) };
  for (const k of TAX_RATE_KEYS) {
    if (!(k in patch)) continue;
    const v = patch[k];
    if (v === null || v === undefined) delete cur[k];
    else if (!validRate(v)) throw new ValidationError([{ path: k, message: "Satsen skal være 0 eller mere" }], "setting");
    else cur[k] = Math.round(v);
  }
  const next = { ...all };
  if (Object.keys(cur).length) next[String(year)] = cur;
  else delete next[String(year)];
  await setSetting(ctx, TAX_RATES_KEY, next);
}

// ---------- Helpers ----------

const yearRange = (year: number): [string, string] => [`${year}-01-01`, `${year}-12-31`];
const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));
const NO_PERSON = "Ikke fordelt";

export interface PersonAmount {
  person_id: string | null;
  person_name: string;
  amount_minor: number;
}

function addPerson(map: Map<string, PersonAmount>, id: string | null, name: string | null, amount: number) {
  const key = id ?? "";
  const cur = map.get(key) ?? { person_id: id, person_name: name ?? NO_PERSON, amount_minor: 0 };
  cur.amount_minor += amount;
  map.set(key, cur);
}
const sortedPersons = (m: Map<string, PersonAmount>) =>
  [...m.values()].sort((a, b) => (a.person_id === null ? 1 : b.person_id === null ? -1 : a.person_name.localeCompare(b.person_name, "da")));

// ---------- Deductions from postings ----------

export interface DeductionPosting {
  id: string;
  booking_date: string;
  text: string;
  amount_minor: number;
  /** The deduction: the expense as a positive amount (a refund is negative). */
  deduction_minor: number;
  kind: TaxDeductionKind;
  /** Where the type comes from. */
  source: "transaction" | "category";
  category_name: string | null;
  persons: { id: string; name: string }[];
}

/** The effective deduction type of each category: its own or the nearest parent's. */
export async function categoryDeductionMap(db: DbAdapter): Promise<Map<string, TaxDeductionKind>> {
  const cats = await db.select<{ id: string; parent_id: string | null; tax_deduction: TaxDeductionKind | null }>("SELECT id, parent_id, tax_deduction FROM category");
  const byId = new Map(cats.map((c) => [c.id, c]));
  const out = new Map<string, TaxDeductionKind>();
  for (const c of cats) {
    let cur: typeof c | undefined = c;
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      if (cur.tax_deduction) {
        out.set(c.id, cur.tax_deduction);
        break;
      }
      seen.add(cur.id);
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
    }
  }
  return out;
}

/**
 * Postings in the year that count as a deduction. A posting linked to a work order that is itself marked for
 * servicefradrag or grøn istandsættelse is left out, so the same invoice is not counted twice.
 */
export async function deductionPostings(db: DbAdapter, year: number, opts: { kind?: TaxDeductionKind } = {}): Promise<DeductionPosting[]> {
  const [from, to] = yearRange(year);
  const catMap = await categoryDeductionMap(db);
  const rows = await db.select<Row>(
    `SELECT t.id, t.booking_date, t.text, t.amount_minor, t.tax_deduction, t.category_id, c.name AS category_name
       FROM bank_transaction t LEFT JOIN category c ON c.id = t.category_id
      WHERE t.booking_date BETWEEN ? AND ?
        AND (t.tax_deduction IS NULL OR t.tax_deduction <> 'none')
        AND NOT EXISTS (SELECT 1 FROM transaction_link l JOIN work_order w ON w.id = l.target_id
                         WHERE l.transaction_id = t.id AND l.target_type = 'work_order' AND w.tax_deduction IS NOT NULL)
      ORDER BY t.booking_date, t.id`,
    [from, to],
  );
  const persons = await db.select<{ transaction_id: string; id: string; name: string }>(
    `SELECT tp.transaction_id, p.id, p.name FROM transaction_person tp JOIN person p ON p.id = tp.person_id
      JOIN bank_transaction t ON t.id = tp.transaction_id WHERE t.booking_date BETWEEN ? AND ? ORDER BY p.name`,
    [from, to],
  );
  const personsOf = new Map<string, { id: string; name: string }[]>();
  for (const p of persons) personsOf.set(p.transaction_id, [...(personsOf.get(p.transaction_id) ?? []), { id: p.id, name: p.name }]);
  const out: DeductionPosting[] = [];
  for (const r of rows) {
    const own = r.tax_deduction as TaxDeductionKind | null;
    const kind = own ?? (r.category_id ? catMap.get(String(r.category_id)) : undefined);
    if (!kind || (opts.kind && kind !== opts.kind)) continue;
    out.push({
      id: String(r.id),
      booking_date: String(r.booking_date),
      text: String(r.text),
      amount_minor: Number(r.amount_minor),
      deduction_minor: -Number(r.amount_minor),
      kind,
      source: own ? "transaction" : "category",
      category_name: (r.category_name as string | null) ?? null,
      persons: personsOf.get(String(r.id)) ?? [],
    });
  }
  return out;
}

/** Sets (or with null clears, or with "none" excludes) the deduction type on postings. */
export async function setTransactionsDeduction(ctx: Ctx, ids: string[], kind: TaxDeductionKind | "none" | null): Promise<number> {
  if (kind !== null && kind !== "none" && !(TAX_DEDUCTION_KINDS as readonly string[]).includes(kind)) {
    throw new ValidationError([{ path: "tax_deduction", message: "Ukendt fradragstype" }], "bank_transaction");
  }
  let n = 0;
  await ctx.db.transaction(async (tx) => {
    for (const id of ids) {
      await updateEntity({ ...ctx, db: tx }, "bank_transaction", id, { tax_deduction: kind });
      n++;
    }
  });
  return n;
}

// ---------- Servicefradrag from work orders ----------

export interface ServiceWorkOrder {
  id: string;
  title: string;
  kind: "service" | "green";
  date: string;
  labour_minor: number | null;
  cost_minor: number | null;
  person_id: string | null;
  person_name: string | null;
  contact_name: string | null;
  /** An invoice (or receipt) is attached. */
  has_invoice: boolean;
  /** What is missing before it can be reported. */
  missing: string[];
}

export interface ServiceSummary {
  orders: ServiceWorkOrder[];
  /** Labour per person and kind, before and after the cap. */
  persons: { person_id: string | null; person_name: string; kind: "service" | "green"; labour_minor: number; cap_minor: number | null; deductible_minor: number }[];
}

/** Work orders marked for servicefradrag/grøn istandsættelse, by the year they were done (else registered). */
export async function serviceDeductions(db: DbAdapter, year: number, rates?: TaxRates): Promise<ServiceSummary> {
  const [from, to] = yearRange(year);
  const r = rates ?? (await taxRates(db, year)).rates;
  const rows = await db.select<Row>(
    `SELECT w.id, w.title, w.tax_deduction, COALESCE(w.completed_date, w.reported_date) AS d, w.labour_minor, w.cost_minor,
            w.tax_person_id, p.name AS person_name, c.name AS contact_name,
            EXISTS (SELECT 1 FROM document_link dl WHERE dl.target_type = 'work_order' AND dl.target_id = w.id AND dl.role IN ('invoice','receipt')) AS has_invoice
       FROM work_order w LEFT JOIN person p ON p.id = w.tax_person_id LEFT JOIN contact c ON c.id = w.contact_id
      WHERE w.tax_deduction IS NOT NULL AND w.archived_at IS NULL AND w.status <> 'cancelled'
        AND COALESCE(w.completed_date, w.reported_date) BETWEEN ? AND ?
      ORDER BY d, w.title`,
    [from, to],
  );
  const orders: ServiceWorkOrder[] = rows.map((w) => {
    const missing: string[] = [];
    if (w.labour_minor == null) missing.push("arbejdsløn");
    if (!w.has_invoice) missing.push("faktura");
    if (!w.tax_person_id) missing.push("hvem der trækker det fra");
    return {
      id: String(w.id),
      title: String(w.title),
      kind: w.tax_deduction as "service" | "green",
      date: String(w.d),
      labour_minor: num(w.labour_minor),
      cost_minor: num(w.cost_minor),
      person_id: (w.tax_person_id as string | null) ?? null,
      person_name: (w.person_name as string | null) ?? null,
      contact_name: (w.contact_name as string | null) ?? null,
      has_invoice: Boolean(w.has_invoice),
      missing,
    };
  });
  const groups = new Map<string, ServiceSummary["persons"][number]>();
  for (const o of orders) {
    const key = `${o.person_id ?? ""}:${o.kind}`;
    const cap = o.kind === "service" ? r.service_cap : r.green_cap;
    const g = groups.get(key) ?? { person_id: o.person_id, person_name: o.person_name ?? NO_PERSON, kind: o.kind, labour_minor: 0, cap_minor: cap, deductible_minor: 0 };
    g.labour_minor += o.labour_minor ?? 0;
    groups.set(key, g);
  }
  for (const g of groups.values()) g.deductible_minor = g.cap_minor == null || g.person_id === null ? g.labour_minor : Math.min(g.labour_minor, g.cap_minor);
  return { orders, persons: [...groups.values()].sort((a, b) => a.person_name.localeCompare(b.person_name, "da") || a.kind.localeCompare(b.kind)) };
}

// ---------- Mileage log ----------

export interface MileageTrip extends Row {
  id: string;
  trip_date: string;
  purpose: "commute" | "business" | "private";
  km: number;
  days: number;
  vehicle_name: string | null;
  person_name: string | null;
  /** km × days. */
  total_km: number;
}

export interface MileagePerson {
  person_id: string | null;
  person_name: string;
  commute_km: number;
  commute_days: number;
  /** Befordringsfradrag: per day, nothing for the first 24 km, then the two rates. */
  commute_deduction_minor: number;
  business_km: number;
  /** The highest tax-free allowance for the business km at the state rates. */
  allowance_max_minor: number;
  allowance_received_minor: number;
  private_km: number;
}

export interface MileageOverview {
  trips: MileageTrip[];
  persons: MileagePerson[];
  totals: { commute_km: number; business_km: number; private_km: number; commute_deduction_minor: number };
  rates: ResolvedTaxRates;
}

/** Befordringsfradrag for one day's round trip in whole øre. */
export function commuteDayDeduction(km: number, rates: Pick<TaxRates, "commute_low" | "commute_high">): number {
  const low = Math.max(0, Math.min(km, 120) - 24);
  const high = Math.max(0, km - 120);
  return Math.round(low * (rates.commute_low ?? 0) + high * (rates.commute_high ?? 0));
}

export async function mileageOverview(db: DbAdapter, year: number): Promise<MileageOverview> {
  const [from, to] = yearRange(year);
  const rates = await taxRates(db, year);
  const rows = await db.select<Row>(
    `SELECT m.*, v.name AS vehicle_name, p.name AS person_name
       FROM mileage_trip m LEFT JOIN vehicle v ON v.id = m.vehicle_id LEFT JOIN person p ON p.id = m.person_id
      WHERE m.archived_at IS NULL AND m.trip_date BETWEEN ? AND ?
      ORDER BY m.trip_date DESC, m.created_at DESC`,
    [from, to],
  );
  const trips: MileageTrip[] = rows.map((r) => ({ ...r, id: String(r.id), trip_date: String(r.trip_date), purpose: r.purpose as MileageTrip["purpose"], km: Number(r.km), days: Number(r.days), vehicle_name: (r.vehicle_name as string | null) ?? null, person_name: (r.person_name as string | null) ?? null, total_km: Number(r.km) * Number(r.days) }));
  const persons = new Map<string, MileagePerson>();
  const get = (t: MileageTrip) => {
    const key = String(t.person_id ?? "");
    let p = persons.get(key);
    if (!p) {
      p = { person_id: (t.person_id as string | null) ?? null, person_name: t.person_name ?? NO_PERSON, commute_km: 0, commute_days: 0, commute_deduction_minor: 0, business_km: 0, allowance_max_minor: 0, allowance_received_minor: 0, private_km: 0 };
      persons.set(key, p);
    }
    return p;
  };
  // Commuting: trips of one day (days = 1) on the same date are added up before the 24 km limit; a row for
  // several days is the same round trip each day.
  const singleDays = new Map<string, number>();
  for (const t of trips) {
    const p = get(t);
    if (t.purpose === "commute") {
      p.commute_km += t.total_km;
      if (t.days > 1) {
        p.commute_days += t.days;
        p.commute_deduction_minor += commuteDayDeduction(t.km, rates.rates) * t.days;
      } else {
        const key = `${String(t.person_id ?? "")}|${t.trip_date}`;
        singleDays.set(key, (singleDays.get(key) ?? 0) + t.km);
      }
    } else if (t.purpose === "business") {
      p.business_km += t.total_km;
      p.allowance_received_minor += Number(t.allowance_minor ?? 0);
    } else p.private_km += t.total_km;
  }
  for (const [key, km] of singleDays) {
    const p = persons.get(key.split("|")[0]!)!;
    p.commute_days += 1;
    p.commute_deduction_minor += commuteDayDeduction(km, rates.rates);
  }
  for (const p of persons.values()) {
    const low = Math.min(p.business_km, 20_000);
    const high = Math.max(0, p.business_km - 20_000);
    p.allowance_max_minor = Math.round(low * (rates.rates.allowance_low ?? 0) + high * (rates.rates.allowance_high ?? 0));
  }
  const list = [...persons.values()].sort((a, b) => (a.person_id === null ? 1 : b.person_id === null ? -1 : a.person_name.localeCompare(b.person_name, "da")));
  const sum = (k: "commute_km" | "business_km" | "private_km" | "commute_deduction_minor") => list.reduce((a, p) => a + p[k], 0);
  return { trips, persons: list, totals: { commute_km: sum("commute_km"), business_km: sum("business_km"), private_km: sum("private_km"), commute_deduction_minor: sum("commute_deduction_minor") }, rates };
}

// ---------- Deduction summary ----------

export interface DeductionKindSummary {
  kind: TaxDeductionKind;
  label: string;
  /** From postings with the type. */
  postings_minor: number;
  postings_count: number;
  /** From work orders (service, green) or the mileage log (commuting). */
  other_minor: number;
  other_count: number;
  /** What can be deducted: the sum, with the per-person cap for service and green. */
  total_minor: number;
  persons: PersonAmount[];
}

export interface DeductionSummary {
  year: number;
  kinds: DeductionKindSummary[];
  total_minor: number;
  persons: PersonAmount[];
  rates: ResolvedTaxRates;
}

/**
 * Deductions for a year per type and person. Postings with several persons are split evenly between them;
 * postings without persons are "Ikke fordelt". Servicefradrag and grøn istandsættelse from postings and work
 * orders are capped per person at the year's highest deduction.
 */
export async function deductionSummary(db: DbAdapter, year: number): Promise<DeductionSummary> {
  const rates = await taxRates(db, year);
  const postings = await deductionPostings(db, year);
  const service = await serviceDeductions(db, year, rates.rates);
  const mileage = await mileageOverview(db, year);
  const kinds: DeductionKindSummary[] = [];
  const allPersons = new Map<string, PersonAmount>();
  for (const kind of TAX_DEDUCTION_KINDS) {
    const persons = new Map<string, PersonAmount>();
    const mine = postings.filter((p) => p.kind === kind);
    for (const p of mine) {
      if (!p.persons.length) addPerson(persons, null, null, p.deduction_minor);
      else {
        const share = Math.trunc(p.deduction_minor / p.persons.length);
        p.persons.forEach((x, i) => addPerson(persons, x.id, x.name, i === 0 ? p.deduction_minor - share * (p.persons.length - 1) : share));
      }
    }
    let otherMinor = 0;
    let otherCount = 0;
    if (kind === "service" || kind === "green") {
      for (const o of service.orders.filter((o) => o.kind === kind)) {
        otherMinor += o.labour_minor ?? 0;
        otherCount++;
        addPerson(persons, o.person_id, o.person_name, o.labour_minor ?? 0);
      }
      const cap = kind === "service" ? rates.rates.service_cap : rates.rates.green_cap;
      if (cap != null) for (const p of persons.values()) if (p.person_id !== null) p.amount_minor = Math.min(p.amount_minor, cap);
    }
    if (kind === "commuting") {
      for (const p of mileage.persons) {
        if (!p.commute_deduction_minor) continue;
        otherMinor += p.commute_deduction_minor;
        otherCount += p.commute_days;
        addPerson(persons, p.person_id, p.person_name, p.commute_deduction_minor);
      }
    }
    const list = sortedPersons(persons);
    const total = list.reduce((a, p) => a + p.amount_minor, 0);
    if (!mine.length && !otherCount) continue;
    for (const p of list) addPerson(allPersons, p.person_id, p.person_name, p.amount_minor);
    kinds.push({
      kind,
      label: TAX_DEDUCTION_LABELS[kind],
      postings_minor: mine.reduce((a, p) => a + p.deduction_minor, 0),
      postings_count: mine.length,
      other_minor: otherMinor,
      other_count: otherCount,
      total_minor: total,
      persons: list,
    });
  }
  return { year, kinds, total_minor: kinds.reduce((a, k) => a + k.total_minor, 0), persons: sortedPersons(allPersons), rates };
}

// ---------- Forskuds- og årsopgørelser ----------

export type TaxReturnRow = Row & { id: string; person_id: string; person_name: string; tax_year: number; kind: "preliminary" | "final"; result_minor_effective: number | null };

const effectiveResult = (r: Row): number | null =>
  r.result_minor != null ? Number(r.result_minor) : r.total_tax_minor != null && r.paid_tax_minor != null ? Number(r.total_tax_minor) - Number(r.paid_tax_minor) : null;

export async function listTaxReturns(db: DbAdapter, opts: { year?: number; personId?: string } = {}): Promise<TaxReturnRow[]> {
  const where = ["r.archived_at IS NULL"];
  const params: (string | number)[] = [];
  if (opts.year !== undefined) {
    where.push("r.tax_year = ?");
    params.push(opts.year);
  }
  if (opts.personId) {
    where.push("r.person_id = ?");
    params.push(opts.personId);
  }
  const rows = await db.select<Row>(
    `SELECT r.*, p.name AS person_name FROM tax_return r JOIN person p ON p.id = r.person_id
      WHERE ${where.join(" AND ")}
      ORDER BY r.tax_year DESC, p.name, r.kind DESC, COALESCE(r.statement_date, '') DESC, r.created_at DESC`,
    params,
  );
  return rows.map((r) => ({ ...r, id: String(r.id), person_id: String(r.person_id), person_name: String(r.person_name), tax_year: Number(r.tax_year), kind: r.kind as TaxReturnRow["kind"], result_minor_effective: effectiveResult(r) }));
}

/** The one that counts of each kind: the newest statement (by date, then by when it was registered). */
function latest(rows: TaxReturnRow[], kind: "preliminary" | "final"): TaxReturnRow | null {
  return rows.find((r) => r.kind === kind) ?? null;
}

export interface TaxReturnComparison {
  person_id: string;
  person_name: string;
  tax_year: number;
  preliminary: TaxReturnRow | null;
  final: TaxReturnRow | null;
  /** Field by field: forskud, årsopgørelse and the difference (final − preliminary). */
  fields: { key: TaxReturnField; label: string; preliminary: number | null; final: number | null; diff: number | null }[];
}

/** Forskudsopgørelse against årsopgørelse for every person with either in the year. */
export async function compareTaxReturns(db: DbAdapter, year: number): Promise<TaxReturnComparison[]> {
  const rows = await listTaxReturns(db, { year });
  const persons = [...new Map(rows.map((r) => [r.person_id, r.person_name])).entries()];
  return persons.map(([pid, name]) => {
    const mine = rows.filter((r) => r.person_id === pid);
    const pre = latest(mine, "preliminary");
    const fin = latest(mine, "final");
    const value = (r: TaxReturnRow | null, k: TaxReturnField) => (r ? (k === "result_minor" ? r.result_minor_effective : num(r[k])) : null);
    return {
      person_id: pid,
      person_name: name,
      tax_year: year,
      preliminary: pre,
      final: fin,
      fields: TAX_RETURN_FIELDS.map(([key, label]) => {
        const p = value(pre, key);
        const f = value(fin, key);
        return { key, label, preliminary: p, final: f, diff: p != null && f != null ? f - p : null };
      }),
    };
  });
}

export interface TaxYearRow {
  tax_year: number;
  person_id: string;
  person_name: string;
  taxable_income_minor: number | null;
  total_tax_minor: number | null;
  deductions_minor: number | null;
  result_minor: number | null;
  /** From the årsopgørelse, or from the forskudsopgørelse when the year has none yet. */
  source: "final" | "preliminary";
}

/** One row per person and year, for comparing years: the årsopgørelse, else the latest forskudsopgørelse. */
export async function taxYearHistory(db: DbAdapter): Promise<TaxYearRow[]> {
  const rows = await listTaxReturns(db);
  const out: TaxYearRow[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const key = `${r.person_id}|${r.tax_year}`;
    if (seen.has(key)) continue;
    const mine = rows.filter((x) => x.person_id === r.person_id && x.tax_year === r.tax_year);
    const pick = latest(mine, "final") ?? latest(mine, "preliminary")!;
    seen.add(key);
    out.push({
      tax_year: r.tax_year,
      person_id: r.person_id,
      person_name: r.person_name,
      taxable_income_minor: num(pick.taxable_income_minor),
      total_tax_minor: num(pick.total_tax_minor),
      deductions_minor: num(pick.deductions_minor),
      result_minor: pick.kind === "final" ? pick.result_minor_effective : null,
      source: pick.kind,
    });
  }
  return out;
}

export interface PreliminaryCheck {
  person_id: string | null;
  person_name: string;
  /** Ligningsmæssige fradrag on the latest forskudsopgørelse. */
  expected_minor: number | null;
  /** Deductions registered in PPM for the year (postings, work orders, mileage log). */
  registered_minor: number;
  /** For the current year: registered so far, scaled to a whole year. Else the registered. */
  projected_minor: number;
  diff_minor: number | null;
  /** The difference is so large that the forskudsopgørelse should probably be corrected. */
  correct: boolean;
}

/** Differences of at least 5.000 kr. and 10 % are flagged. */
export const PRELIMINARY_TOLERANCE_MINOR = 500_000;

/**
 * Forskudsopgørelse against what PPM has registered: the deductions on the latest forskudsopgørelse
 * against deductions from postings, work orders and the mileage log (scaled to a whole year while the year runs).
 * Interest is left out of the PPM side, because the forskudsopgørelse has it on its own line.
 */
export async function preliminaryCheck(db: DbAdapter, year: number, today: string): Promise<PreliminaryCheck[]> {
  const returns = (await listTaxReturns(db, { year })).filter((r) => r.kind === "preliminary");
  const summary = await deductionSummary(db, year);
  const registered = new Map<string, PersonAmount>();
  for (const k of summary.kinds) if (k.kind !== "interest") for (const p of k.persons) addPerson(registered, p.person_id, p.person_name, p.amount_minor);
  const thisYear = Number(today.slice(0, 4)) === year;
  const start = Date.UTC(year, 0, 1);
  const dayOfYear = Math.floor((Date.parse(`${today}T00:00:00Z`) - start) / 86_400_000) + 1;
  const daysInYear = (Date.UTC(year + 1, 0, 1) - start) / 86_400_000;
  const scale = thisYear && dayOfYear > 0 ? daysInYear / dayOfYear : 1;
  const out: PreliminaryCheck[] = [];
  const persons = new Map<string, { id: string | null; name: string }>();
  for (const r of returns) persons.set(r.person_id, { id: r.person_id, name: r.person_name });
  for (const p of registered.values()) if (p.person_id !== null && !persons.has(p.person_id)) persons.set(p.person_id, { id: p.person_id, name: p.person_name });
  for (const { id, name } of persons.values()) {
    const pre = returns.find((r) => r.person_id === id) ?? null;
    const reg = id ? (registered.get(id)?.amount_minor ?? 0) : 0;
    const projected = Math.round(reg * scale);
    const expected = pre ? num(pre.deductions_minor) : null;
    const diff = expected == null ? null : projected - expected;
    const correct = diff != null && Math.abs(diff) >= PRELIMINARY_TOLERANCE_MINOR && Math.abs(diff) >= Math.abs(expected ?? 0) * 0.1;
    out.push({ person_id: id, person_name: name, expected_minor: expected, registered_minor: reg, projected_minor: projected, diff_minor: diff, correct });
  }
  return out.sort((a, b) => a.person_name.localeCompare(b.person_name, "da"));
}

// ---------- Deadlines ----------

export interface TaxDeadline {
  key: string;
  date: string;
  title: string;
  description: string;
  /** The date is approximate: Skattestyrelsen announces the exact day each year. */
  approximate: boolean;
  month: number;
  day: number;
}

/** The yearly deadlines (the dates Skattestyrelsen normally uses; checked 19.12.2026 on skat.dk). */
export const TAX_DEADLINE_DEFS: Omit<TaxDeadline, "date">[] = [
  { key: "final_ready", month: 3, day: 15, approximate: true, title: "Årsopgørelsen er klar", description: "Årsopgørelsen for sidste år kommer i TastSelv omkring midten af marts. Tjek fradrag, renter og kørsel." },
  { key: "final_correct", month: 5, day: 1, approximate: false, title: "Frist for at rette årsopgørelsen", description: "Normalt 1. maj (enkelte år forlænges fristen). Ret fejl og manglende fradrag inden da." },
  { key: "restskat", month: 7, day: 1, approximate: false, title: "Betal restskat uden procenttillæg", description: "Frist for at betale restskat uden procenttillæg og for oplysningsskemaet (selvstændige)." },
  { key: "preliminary", month: 11, day: 15, approximate: true, title: "Tjek forskudsopgørelsen for næste år", description: "Forskudsopgørelsen for næste år kommer i november. Ret løn, renter og fradrag, så du undgår restskat." },
];

/** The next date of each deadline from today, soonest first. */
export function taxDeadlines(today: string): TaxDeadline[] {
  const y = Number(today.slice(0, 4));
  const pad = (n: number) => String(n).padStart(2, "0");
  return TAX_DEADLINE_DEFS.map((d) => {
    let date = `${y}-${pad(d.month)}-${pad(d.day)}`;
    if (date < today) date = `${y + 1}-${pad(d.month)}-${pad(d.day)}`;
    return { ...d, date };
  }).sort((a, b) => a.date.localeCompare(b.date));
}

export const taxDeadlineRef = (key: string) => `tax.deadline:${key}`;

/**
 * Creates the deadlines as yearly tasks under Økonomi, so they come on the dashboard and in the calendar with
 * reminders. Deadlines that already have a task are left as they are. Returns the number created.
 */
export async function createTaxDeadlineTasks(ctx: Ctx): Promise<number> {
  const existing = new Set(
    (await ctx.db.select<{ system_ref: string }>("SELECT system_ref FROM task WHERE system_ref LIKE 'tax.deadline:%' AND status <> 'archived'")).map((r) => r.system_ref),
  );
  let n = 0;
  for (const d of taxDeadlines(ctx.clock.today())) {
    const ref = taxDeadlineRef(d.key);
    if (existing.has(ref)) continue;
    const old = await ctx.db.select<{ id: string }>("SELECT id FROM task WHERE system_ref = ?", [ref]);
    if (old[0]) {
      // An archived deadline task is brought back rather than created again (system_ref is unique).
      await updateEntity(ctx, "task", old[0].id, { status: "active" });
      n++;
      continue;
    }
    await createTask(ctx, {
      title: d.title,
      description: d.description,
      module: "finance",
      source: "system",
      system_ref: ref,
      reminder_days: 14,
      recurrence: { kind: "fixed", unit: "year", every: 1, month: d.month, day: d.day },
      firstDueDate: d.date,
    });
    n++;
  }
  return n;
}

// ---------- Bolig ----------

export interface PropertyImprovement {
  id: string;
  title: string;
  date: string;
  cost_minor: number | null;
}

export interface PropertyTaxItem {
  id: string;
  name: string;
  kind: string;
  purchase_date: string | null;
  purchase_price_minor: number | null;
  valuations: (Row & { id: string; valuation_year: number; property_value_change_pct: number | null })[];
  improvements: PropertyImprovement[];
  improvements_total_minor: number;
  /** Purchase price plus improvements: what the home has cost (null without a purchase price). */
  cost_basis_minor: number | null;
}

/**
 * Owned homes with valuations per year and improvements: work orders of the kind "Forbedring" on the home or one
 * of its building parts (not cancelled), by the date they were done.
 */
export async function propertyTaxOverview(db: DbAdapter): Promise<PropertyTaxItem[]> {
  const props = await db.select<Row>("SELECT * FROM property WHERE archived_at IS NULL ORDER BY owned DESC, name");
  const vals = await db.select<Row>("SELECT * FROM property_valuation WHERE archived_at IS NULL ORDER BY valuation_year DESC, created_at DESC");
  const imps = await db.select<Row>(
    `SELECT w.id, w.title, COALESCE(w.completed_date, w.reported_date) AS d, w.cost_minor,
            CASE WHEN w.target_type = 'property' THEN w.target_id ELSE b.property_id END AS property_id
       FROM work_order w LEFT JOIN building_part b ON w.target_type = 'building_part' AND b.id = w.target_id
      WHERE w.kind = 'improvement' AND w.archived_at IS NULL AND w.status <> 'cancelled'
        AND w.target_type IN ('property','building_part')
      ORDER BY d DESC`,
  );
  return props.map((p) => {
    const mine = vals.filter((v) => v.property_id === p.id);
    const valuations = mine.map((v, i) => {
      const prev = mine.slice(i + 1).find((x) => x.property_value_minor != null);
      const change = v.property_value_minor != null && prev && Number(prev.property_value_minor) > 0 ? ((Number(v.property_value_minor) - Number(prev.property_value_minor)) / Number(prev.property_value_minor)) * 100 : null;
      return { ...v, id: String(v.id), valuation_year: Number(v.valuation_year), property_value_change_pct: change == null ? null : Math.round(change * 10) / 10 };
    });
    const improvements = imps.filter((w) => w.property_id === p.id).map((w) => ({ id: String(w.id), title: String(w.title), date: String(w.d), cost_minor: num(w.cost_minor) }));
    const total = improvements.reduce((a, w) => a + (w.cost_minor ?? 0), 0);
    const price = num(p.purchase_price_minor);
    return {
      id: String(p.id),
      name: String(p.name),
      kind: String(p.kind),
      purchase_date: (p.purchase_date as string | null) ?? null,
      purchase_price_minor: price,
      valuations,
      improvements,
      improvements_total_minor: total,
      cost_basis_minor: price == null ? null : price + total,
    };
  });
}

// ---------- Investments ----------

/** Aktiesparekonto: lagerbeskatning at 17 % of the year's return. */
export const SHARE_SAVINGS_TAX_PCT = 17;

export interface InvestmentYearRow extends Row {
  id: string;
  account_id: string;
  tax_year: number;
  /** End value − start value − deposits + withdrawals; null without both values. */
  return_minor: number | null;
  return_pct: number | null;
  /** Aktiesparekonto: 17 % of a positive return (an estimate; a loss is carried forward). */
  estimated_tax_minor: number | null;
}

export interface InvestmentAccountItem extends Row {
  id: string;
  name: string;
  kind: string;
  person_name: string | null;
  provider_name: string | null;
  years: InvestmentYearRow[];
  latest_value_minor: number | null;
}

export function investmentReturn(y: Row, kind: string): Pick<InvestmentYearRow, "return_minor" | "return_pct" | "estimated_tax_minor"> {
  const start = num(y.value_start_minor);
  const end = num(y.value_end_minor);
  if (start == null || end == null) return { return_minor: null, return_pct: null, estimated_tax_minor: null };
  const ret = end - start - Number(y.deposits_minor ?? 0) + Number(y.withdrawals_minor ?? 0);
  const base = start + Number(y.deposits_minor ?? 0);
  return {
    return_minor: ret,
    return_pct: base > 0 ? Math.round((ret / base) * 1000) / 10 : null,
    estimated_tax_minor: kind === "share_savings" ? Math.round((Math.max(0, ret) * SHARE_SAVINGS_TAX_PCT) / 100) : null,
  };
}

export async function investmentOverview(db: DbAdapter): Promise<InvestmentAccountItem[]> {
  const accounts = await db.select<Row>(
    `SELECT a.*, p.name AS person_name, c.name AS provider_name FROM investment_account a
       LEFT JOIN person p ON p.id = a.person_id LEFT JOIN contact c ON c.id = a.provider_contact_id
      WHERE a.archived_at IS NULL ORDER BY p.name IS NULL, p.name, a.name`,
  );
  const years = await db.select<Row>("SELECT * FROM investment_year ORDER BY tax_year DESC");
  return accounts.map((a) => {
    const mine = years
      .filter((y) => y.account_id === a.id)
      .map((y): InvestmentYearRow => ({ ...y, id: String(y.id), account_id: String(y.account_id), tax_year: Number(y.tax_year), ...investmentReturn(y, String(a.kind)) }));
    const latestValue = mine.find((y) => y.value_end_minor != null);
    return { ...a, id: String(a.id), name: String(a.name), kind: String(a.kind), person_name: (a.person_name as string | null) ?? null, provider_name: (a.provider_name as string | null) ?? null, years: mine, latest_value_minor: latestValue ? Number(latestValue.value_end_minor) : null };
  });
}

/** Return, dividends, realised gain and tax per kind for one year. */
export async function investmentYearSummary(db: DbAdapter, year: number) {
  const accounts = await investmentOverview(db);
  const kinds = new Map<string, { kind: string; label: string; accounts: number; value_end_minor: number; return_minor: number; dividends_minor: number; realized_gain_minor: number; tax_minor: number; estimated_tax_minor: number }>();
  for (const a of accounts) {
    const y = a.years.find((x) => x.tax_year === year);
    if (!y) continue;
    const k = kinds.get(a.kind) ?? { kind: a.kind, label: INVESTMENT_KIND_LABELS[a.kind] ?? a.kind, accounts: 0, value_end_minor: 0, return_minor: 0, dividends_minor: 0, realized_gain_minor: 0, tax_minor: 0, estimated_tax_minor: 0 };
    k.accounts++;
    k.value_end_minor += Number(y.value_end_minor ?? 0);
    k.return_minor += y.return_minor ?? 0;
    k.dividends_minor += Number(y.dividends_minor ?? 0);
    k.realized_gain_minor += Number(y.realized_gain_minor ?? 0);
    k.tax_minor += Number(y.tax_minor ?? 0);
    k.estimated_tax_minor += y.estimated_tax_minor ?? 0;
    kinds.set(a.kind, k);
  }
  return [...kinds.values()];
}

// ---------- Rental ----------

export interface RentalItem extends Row {
  id: string;
  name: string;
  kind: string;
  income_minor: number;
  expense_minor: number;
  net_minor: number;
  entries: (Row & { id: string })[];
}

/** Rentals with income, expenses and net for the year, and the year's entries. */
export async function rentalOverview(db: DbAdapter, year: number): Promise<RentalItem[]> {
  const [from, to] = yearRange(year);
  const rentals = await db.select<Row>(
    `SELECT r.*, p.name AS property_name, i.name AS item_name, ps.name AS person_name FROM rental r
       LEFT JOIN property p ON p.id = r.property_id LEFT JOIN item i ON i.id = r.item_id LEFT JOIN person ps ON ps.id = r.person_id
      WHERE r.archived_at IS NULL ORDER BY r.name`,
  );
  const entries = await db.select<Row>("SELECT * FROM rental_entry WHERE entry_date BETWEEN ? AND ? ORDER BY entry_date DESC, created_at DESC", [from, to]);
  return rentals.map((r) => {
    const mine = entries.filter((e) => e.rental_id === r.id).map((e): Row & { id: string } => ({ ...e, id: String(e.id) }));
    const income = mine.filter((e) => e.kind === "income").reduce((a, e) => a + Number(e.amount_minor), 0);
    const expense = mine.filter((e) => e.kind === "expense").reduce((a, e) => a + Number(e.amount_minor), 0);
    return { ...r, id: String(r.id), name: String(r.name), kind: String(r.kind), income_minor: income, expense_minor: expense, net_minor: income - expense, entries: mine };
  });
}

// ---------- Year report ----------

export interface TaxYearReport {
  year: number;
  generated: string;
  returns: TaxReturnComparison[];
  deductions: DeductionSummary;
  postings: DeductionPosting[];
  service: ServiceSummary;
  mileage: MileageOverview;
  properties: PropertyTaxItem[];
  investments: InvestmentAccountItem[];
  rentals: RentalItem[];
  preliminary: PreliminaryCheck[];
}

/** Everything for one income year, for the printout and the Excel export (to have ready on skat.dk). */
export async function taxYearReport(db: DbAdapter, year: number, today: string): Promise<TaxYearReport> {
  return {
    year,
    generated: today,
    returns: await compareTaxReturns(db, year),
    deductions: await deductionSummary(db, year),
    postings: await deductionPostings(db, year),
    service: await serviceDeductions(db, year),
    mileage: await mileageOverview(db, year),
    properties: await propertyTaxOverview(db),
    investments: (await investmentOverview(db)).filter((a) => a.years.some((y) => y.tax_year === year)),
    rentals: (await rentalOverview(db, year)).filter((r) => r.entries.length > 0),
    preliminary: await preliminaryCheck(db, year, today),
  };
}

const kr = (minor: number | null | undefined): number | null => (minor == null ? null : Math.round(minor) / 100);

/** The year report as an Excel workbook: one sheet per section, amounts in kroner. */
export function taxYearXlsx(r: TaxYearReport): Uint8Array {
  const sheets: XlsxSheet[] = [];
  const opg: XlsxInput[][] = [];
  for (const c of r.returns) for (const f of c.fields) opg.push([c.person_name, f.label, kr(f.preliminary), kr(f.final), kr(f.diff)]);
  sheets.push({ name: "Opgørelser", columns: ["Person", "Felt", "Forskudsopgørelse (kr.)", "Årsopgørelse (kr.)", "Forskel (kr.)"], rows: opg });
  const fr: XlsxInput[][] = [];
  for (const k of r.deductions.kinds) for (const p of k.persons) fr.push([k.label, p.person_name, kr(p.amount_minor)]);
  sheets.push({ name: "Fradrag", columns: ["Fradrag", "Person", "Beløb (kr.)"], rows: fr });
  sheets.push({
    name: "Posteringer med fradrag",
    columns: ["Dato", "Tekst", "Kategori", "Fradrag", "Personer", "Beløb (kr.)"],
    rows: r.postings.map((p) => [{ value: p.booking_date, date: true }, p.text, p.category_name, TAX_DEDUCTION_LABELS[p.kind], p.persons.map((x) => x.name).join(", "), kr(p.deduction_minor)]),
  });
  sheets.push({
    name: "Servicefradrag",
    columns: ["Dato", "Arbejde", "Håndværker", "Type", "Person", "Arbejdsløn (kr.)", "I alt (kr.)", "Faktura", "Mangler"],
    rows: r.service.orders.map((o) => [{ value: o.date, date: true }, o.title, o.contact_name, o.kind === "service" ? "Servicefradrag" : "Grøn istandsættelse", o.person_name, kr(o.labour_minor), kr(o.cost_minor), o.has_invoice ? "Ja" : "Nej", o.missing.join(", ")]),
  });
  sheets.push({
    name: "Kørebog",
    columns: ["Dato", "Formål", "Fra", "Til", "Bil", "Person", "Km pr. dag", "Dage", "Km i alt", "Godtgørelse (kr.)"],
    rows: r.mileage.trips.map((t) => [{ value: t.trip_date, date: true }, MILEAGE_PURPOSE_LABELS[t.purpose], t.from_place as string | null, t.to_place as string | null, t.vehicle_name, t.person_name, t.km, t.days, t.total_km, kr(num(t.allowance_minor))]),
  });
  const bolig: XlsxInput[][] = [];
  for (const p of r.properties) {
    for (const v of p.valuations) bolig.push([p.name, "Vurdering", v.valuation_year, kr(num(v.property_value_minor)), kr(num(v.land_value_minor)), kr(num(v.property_tax_minor)), kr(num(v.land_tax_minor))]);
    for (const w of p.improvements) bolig.push([p.name, `Forbedring: ${w.title}`, Number(w.date.slice(0, 4)), kr(w.cost_minor), null, null, null]);
  }
  sheets.push({ name: "Bolig", columns: ["Bolig", "Post", "År", "Ejendomsværdi / beløb (kr.)", "Grundværdi (kr.)", "Ejendomsværdiskat (kr.)", "Grundskyld (kr.)"], rows: bolig });
  sheets.push({
    name: "Værdipapirer",
    columns: ["Depot", "Type", "Person", "Værdi 1.1. (kr.)", "Værdi 31.12. (kr.)", "Indskud (kr.)", "Hævet (kr.)", "Afkast (kr.)", "Udbytte (kr.)", "Realiseret (kr.)", "Skat (kr.)"],
    rows: r.investments.flatMap((a) =>
      a.years.filter((y) => y.tax_year === r.year).map((y) => [a.name, INVESTMENT_KIND_LABELS[a.kind] ?? a.kind, a.person_name, kr(num(y.value_start_minor)), kr(num(y.value_end_minor)), kr(num(y.deposits_minor)), kr(num(y.withdrawals_minor)), kr(y.return_minor), kr(num(y.dividends_minor)), kr(num(y.realized_gain_minor)), kr(num(y.tax_minor) ?? y.estimated_tax_minor)]),
    ),
  });
  sheets.push({
    name: "Udlejning",
    columns: ["Udlejning", "Dato", "Tekst", "Indtægt (kr.)", "Udgift (kr.)"],
    rows: r.rentals.flatMap((x) => x.entries.map((e) => [x.name, { value: String(e.entry_date), date: true }, String(e.text), e.kind === "income" ? kr(Number(e.amount_minor)) : null, e.kind === "expense" ? kr(Number(e.amount_minor)) : null])),
  });
  return buildXlsx(sheets);
}
