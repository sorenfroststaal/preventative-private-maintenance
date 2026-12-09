import type { DbAdapter } from "../db/adapter";
import { ValidationError, type Ctx } from "./entities";
import { getSetting, setSetting } from "./settings";

/**
 * Afstemning (wish 09.12.2026): a month (or every month of a year) is marked reconciled, and its
 * totals per category and per debtor/creditor are frozen as a snapshot. Økonomi › Posteringer shows
 * a reconciled month as these totals instead of fetching every transaction, so the list limit only
 * counts open months. Stored archive-wide as the setting `finance.reconciled`, so no migration.
 */
export const RECONCILED_SETTING = "finance.reconciled";

export interface ReconciledCategory {
  category_id: string | null;
  name: string;
  amount_minor: number;
  count: number;
}

export interface ReconciledParty {
  /** The creditor for money out, the debtor for money in. */
  role: "creditor" | "debtor";
  name: string;
  amount_minor: number;
  count: number;
}

export interface ReconciledMonth {
  month: string; // YYYY-MM
  reconciled_at: string;
  count: number;
  total_minor: number;
  income_minor: number;
  expense_minor: number;
  categories: ReconciledCategory[];
  parties: ReconciledParty[];
}

/** A reconciled month whose transactions have changed since (count or sum differ). */
export interface ReconciledMonthStatus extends ReconciledMonth {
  changed: boolean;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const YEAR = /^\d{4}$/;

type Stored = Record<string, ReconciledMonth>;

async function readStored(db: DbAdapter): Promise<Stored> {
  const raw = await getSetting<unknown>(db, RECONCILED_SETTING, {});
  if (!raw || typeof raw !== "object") return {};
  const out: Stored = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (MONTH.test(k) && v && typeof v === "object" && Array.isArray((v as ReconciledMonth).categories)) out[k] = v as ReconciledMonth;
  }
  return out;
}

/** Totals for one month, computed from the transactions as they are now. */
export async function monthTotals(db: DbAdapter, month: string): Promise<Omit<ReconciledMonth, "reconciled_at">> {
  const like = `${month}-%`;
  const [tot] = await db.select<{ n: number; s: number | null; inc: number | null; exp: number | null }>(
    `SELECT COUNT(*) AS n, SUM(amount_minor) AS s,
            SUM(CASE WHEN amount_minor > 0 THEN amount_minor ELSE 0 END) AS inc,
            SUM(CASE WHEN amount_minor < 0 THEN amount_minor ELSE 0 END) AS exp
       FROM bank_transaction WHERE booking_date LIKE ?`,
    [like],
  );
  const categories = await db.select<{ category_id: string | null; name: string | null; amount_minor: number; count: number }>(
    `SELECT t.category_id, c.name, SUM(t.amount_minor) AS amount_minor, COUNT(*) AS count
       FROM bank_transaction t LEFT JOIN category c ON c.id = t.category_id
      WHERE t.booking_date LIKE ? GROUP BY t.category_id ORDER BY SUM(t.amount_minor)`,
    [like],
  );
  const parties = await db.select<{ role: "creditor" | "debtor"; name: string | null; amount_minor: number; count: number }>(
    `SELECT role, name, SUM(amount_minor) AS amount_minor, COUNT(*) AS count FROM (
       SELECT CASE WHEN t.amount_minor < 0 THEN 'creditor' ELSE 'debtor' END AS role,
              CASE WHEN t.amount_minor < 0 THEN COALESCE(cc.name, cp.name) ELSE COALESCE(dc.name, dp.name) END AS name,
              t.amount_minor
         FROM bank_transaction t
         LEFT JOIN contact dc ON dc.id = t.debtor_contact_id LEFT JOIN person dp ON dp.id = t.debtor_person_id
         LEFT JOIN contact cc ON cc.id = t.creditor_contact_id LEFT JOIN person cp ON cp.id = t.creditor_person_id
        WHERE t.booking_date LIKE ?)
      GROUP BY role, name ORDER BY role, SUM(amount_minor)`,
    [like],
  );
  return {
    month,
    count: Number(tot?.n ?? 0),
    total_minor: Number(tot?.s ?? 0),
    income_minor: Number(tot?.inc ?? 0),
    expense_minor: Number(tot?.exp ?? 0),
    categories: categories.map((c) => ({ category_id: c.category_id, name: c.name ?? "Uden kategori", amount_minor: Number(c.amount_minor), count: Number(c.count) })),
    parties: parties.map((p) => ({ role: p.role, name: p.name ?? "Ukendt", amount_minor: Number(p.amount_minor), count: Number(p.count) })),
  };
}

/** The months a period stands for: `2026-11` is one month, `2026` is the twelve months of the year. */
function monthsOf(period: string): string[] {
  if (MONTH.test(period)) return [period];
  if (YEAR.test(period)) return Array.from({ length: 12 }, (_, i) => `${period}-${String(i + 1).padStart(2, "0")}`);
  throw new ValidationError([{ path: "period", message: "Vælg en måned (ÅÅÅÅ-MM) eller et år (ÅÅÅÅ)" }]);
}

/**
 * Reconcile a month or a year (again). Months of a year without transactions are skipped.
 * Returns the months that were reconciled.
 */
export async function reconcilePeriod(ctx: Ctx, period: string): Promise<string[]> {
  const months = monthsOf(period);
  const stored = await readStored(ctx.db);
  const at = new Date().toISOString();
  const done: string[] = [];
  for (const m of months) {
    const totals = await monthTotals(ctx.db, m);
    if (totals.count === 0 && months.length > 1) continue;
    stored[m] = { ...totals, reconciled_at: at };
    done.push(m);
  }
  if (done.length) await setSetting(ctx, RECONCILED_SETTING, stored);
  return done;
}

/** Undo the reconciliation of a month or a year. Returns the months that were opened again. */
export async function unreconcilePeriod(ctx: Ctx, period: string): Promise<string[]> {
  const months = monthsOf(period);
  const stored = await readStored(ctx.db);
  const removed = months.filter((m) => m in stored);
  for (const m of removed) delete stored[m];
  if (removed.length) await setSetting(ctx, RECONCILED_SETTING, stored);
  return removed;
}

/** Reconciled months, newest first, each marked `changed` when its transactions differ from the snapshot. */
export async function reconciledMonths(db: DbAdapter, f: { from?: string; to?: string } = {}): Promise<ReconciledMonthStatus[]> {
  const stored = await readStored(db);
  const months = Object.keys(stored)
    .filter((m) => (!f.from || m >= f.from.slice(0, 7)) && (!f.to || m <= f.to.slice(0, 7)))
    .sort()
    .reverse();
  if (!months.length) return [];
  const now = await db.select<{ m: string; n: number; s: number }>(
    `SELECT substr(booking_date, 1, 7) AS m, COUNT(*) AS n, SUM(amount_minor) AS s
       FROM bank_transaction WHERE substr(booking_date, 1, 7) IN (${months.map(() => "?").join(", ")}) GROUP BY m`,
    months,
  );
  const byMonth = new Map(now.map((r) => [r.m, r]));
  return months.map((m) => {
    const snap = stored[m]!;
    const cur = byMonth.get(m);
    const changed = Number(cur?.n ?? 0) !== snap.count || Number(cur?.s ?? 0) !== snap.total_minor;
    return { ...snap, changed };
  });
}
