/**
 * What the household's things are worth now, and their warranties (ønske 19.12.2026).
 *
 * Depreciation is linear over the expected life (schemaVersion 39: `item.useful_life_years`, else the
 * default for the item's category) down to 0. It is an estimate of the used value, not a valuation, and not
 * the replacement value an insurance company pays.
 */
import type { DbAdapter } from "../db/adapter";
import type { Row } from "../domain/registry";
import { addDays, addMonths } from "../recurrence/dates";
import { NOTHING_HIDDEN, withoutHidden, type HiddenSet } from "./privacy";

/** Expected life in years per item category (Lister › Kategorier for genstande); other categories use the fallback. */
export const DEFAULT_LIFE_YEARS: Record<string, number> = {
  Hvidevarer: 10,
  Elektronik: 5,
  Møbler: 10,
  Køkken: 8,
  Værktøj: 10,
  Have: 8,
  Belysning: 10,
  "Sport og fritid": 7,
};
export const FALLBACK_LIFE_YEARS = 8;

/** Days before a warranty or complaint period ends that it counts as "udløber snart" (as the dashboard). */
export const WARRANTY_SOON_DAYS = 60;

export type LifeSource = "item" | "category" | "default";
export type DeadlineStatus = "none" | "active" | "soon" | "expired";

export interface ItemValue {
  purchase_minor: number;
  life_years: number;
  life_source: LifeSource;
  /** Age in whole years (rounded down), null without a purchase date. */
  age_years: number | null;
  /** Used value today; equals the purchase price without a purchase date or with a life of 0. */
  current_minor: number;
}

export function lifeYearsOf(item: Row): { years: number; source: LifeSource } {
  if (item.useful_life_years != null) return { years: Number(item.useful_life_years), source: "item" };
  const cat = String(item.category ?? "");
  if (cat in DEFAULT_LIFE_YEARS) return { years: DEFAULT_LIFE_YEARS[cat]!, source: "category" };
  return { years: FALLBACK_LIFE_YEARS, source: "default" };
}

/** Age in years with a fraction: whole years to the last anniversary plus the days since it / 365. */
export function ageInYears(from: string, to: string): number {
  if (to <= from) return 0;
  let years = Number(to.slice(0, 4)) - Number(from.slice(0, 4));
  if (to.slice(5) < from.slice(5)) years--;
  const anniversary = addMonths(from, years * 12);
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${anniversary}T00:00:00Z`)) / 86_400_000;
  return years + days / 365;
}

/** The item's used value on `today`, or null without a purchase price. */
export function itemValue(item: Row, today: string): ItemValue | null {
  if (item.purchase_price_minor == null) return null;
  const price = Number(item.purchase_price_minor);
  const { years, source } = lifeYearsOf(item);
  if (!item.purchase_date) return { purchase_minor: price, life_years: years, life_source: source, age_years: null, current_minor: price };
  const age = ageInYears(String(item.purchase_date), today);
  const current = years <= 0 ? price : Math.round(price * Math.max(0, 1 - age / years));
  return { purchase_minor: price, life_years: years, life_source: source, age_years: Math.floor(age), current_minor: current };
}

export function deadlineStatus(until: unknown, today: string, soonDays = WARRANTY_SOON_DAYS): DeadlineStatus {
  if (!until) return "none";
  const d = String(until);
  if (d < today) return "expired";
  if (d <= addDays(today, soonDays)) return "soon";
  return "active";
}

export interface ValuedItem {
  id: string;
  name: string;
  category: string | null;
  location_name: string | null;
  parent_name: string | null;
  purchase_date: string | null;
  warranty_until: string | null;
  complaint_until: string | null;
  warranty_status: DeadlineStatus;
  complaint_status: DeadlineStatus;
  value: ItemValue | null;
}

export interface InventoryValuation {
  items: ValuedItem[];
  purchase_total_minor: number;
  current_total_minor: number;
  /** Items with a purchase price. */
  priced: number;
  warranty_soon: number;
  complaint_soon: number;
}

/** All active items and components with value and warranty status, without what the user may not see. */
export async function inventoryValuation(db: DbAdapter, opts: { today: string; hidden?: HiddenSet }): Promise<InventoryValuation> {
  const rows = await db.select<Row>(
    `SELECT i.*, l.name AS location_name, p.name AS parent_name FROM item i
       LEFT JOIN location l ON l.id = i.location_id LEFT JOIN item p ON p.id = i.parent_item_id
      WHERE i.archived_at IS NULL ORDER BY i.name`,
  );
  const items = withoutHidden(opts.hidden ?? NOTHING_HIDDEN, "item", rows).map(
    (r): ValuedItem => ({
      id: String(r.id),
      name: String(r.name),
      category: (r.category as string | null) ?? null,
      location_name: (r.location_name as string | null) ?? null,
      parent_name: (r.parent_name as string | null) ?? null,
      purchase_date: (r.purchase_date as string | null) ?? null,
      warranty_until: (r.warranty_until as string | null) ?? null,
      complaint_until: (r.complaint_until as string | null) ?? null,
      warranty_status: deadlineStatus(r.warranty_until, opts.today),
      complaint_status: deadlineStatus(r.complaint_until, opts.today),
      value: itemValue(r, opts.today),
    }),
  );
  const priced = items.filter((i) => i.value);
  return {
    items,
    purchase_total_minor: priced.reduce((a, i) => a + i.value!.purchase_minor, 0),
    current_total_minor: priced.reduce((a, i) => a + i.value!.current_minor, 0),
    priced: priced.length,
    warranty_soon: items.filter((i) => i.warranty_status === "soon").length,
    complaint_soon: items.filter((i) => i.complaint_status === "soon").length,
  };
}
