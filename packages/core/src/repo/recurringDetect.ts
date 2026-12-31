/**
 * Faste udgifter found in the transactions, and price increases (ønske 19.12.2026).
 *
 * Expenses with the same text (without numbers, dates and references) that come back at a regular interval
 * (month, quarter, half year or year) are suggested as fixed expenses. A registered fixed expense is matched
 * to its transactions by `transaction_link` or by its name, and a price increase is reported when the newest
 * payment is higher than the registered amount.
 */
import type { DbAdapter } from "../db/adapter";
import type { Row } from "../domain/registry";
import { addDays } from "../recurrence/dates";
import { createEntity, updateEntity, withDb, type Ctx } from "./entities";
import { getSetting, setSetting } from "./settings";

export type RecurringPeriod = "month" | "quarter" | "half_year" | "year";

/** Typical days between payments, and the accepted band, per period. */
const PERIOD_DAYS: [RecurringPeriod, number, number, number][] = [
  ["month", 30, 25, 36],
  ["quarter", 91, 80, 102],
  ["half_year", 182, 165, 200],
  ["year", 365, 345, 390],
];
const MIN_COUNT: Record<RecurringPeriod, number> = { month: 3, quarter: 3, half_year: 2, year: 2 };

export const RECURRING_DISMISSED_KEY = "finance.recurring_dismissed";
export const PRICE_CHANGE_SEEN_KEY = "finance.price_change_seen";

/** The text of a transaction without numbers, dates and punctuation: "Netflix.com 12-03 #4411" → "netflix com". */
export function recurringKey(text: string): string {
  return text
    .toLocaleLowerCase("da")
    .split(/[\s.,:;/\\*#()'"_-]+/)
    .filter((w) => w && !/\d/.test(w))
    .slice(0, 4)
    .join(" ");
}

const pretty = (key: string) => key.replace(/(^|\s)\S/g, (c) => c.toLocaleUpperCase("da"));

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
};

export interface RecurringCandidate {
  key: string;
  name: string;
  period: RecurringPeriod;
  /** The newest payment as a positive amount. */
  amount_minor: number;
  /** The amounts differ by more than 5 %: an estimate (e.g. electricity on account). */
  amount_variable: boolean;
  count: number;
  first_date: string;
  last_date: string;
  /** Expected next payment. */
  next_date: string;
  category_id: string | null;
  account_id: string;
  transaction_ids: string[];
}

interface TxRow {
  id: string;
  booking_date: string;
  text: string;
  amount_minor: number;
  category_id: string | null;
  account_id: string;
}

interface Series {
  key: string;
  txs: TxRow[];
}

/** Expense transactions (not transfers) since `from`, grouped by their key and account. */
async function expenseSeries(db: DbAdapter, from: string): Promise<Series[]> {
  const txs = await db.select<TxRow>(
    `SELECT t.id, t.booking_date, t.text, t.amount_minor, t.category_id, t.account_id
       FROM bank_transaction t LEFT JOIN category c ON c.id = t.category_id
      WHERE t.amount_minor < 0 AND t.booking_date >= ? AND (c.kind IS NULL OR c.kind = 'expense')
      ORDER BY t.booking_date, t.id`,
    [from],
  );
  const groups = new Map<string, Series>();
  for (const t of txs) {
    const key = recurringKey(t.text);
    if (key.length < 3) continue;
    const g = `${t.account_id}\u0000${key}`;
    const s = groups.get(g) ?? { key, txs: [] };
    s.txs.push(t);
    groups.set(g, s);
  }
  return [...groups.values()];
}

/** The period of a series if its payments come at a regular interval, else null. */
function seriesPeriod(txs: TxRow[]): RecurringPeriod | null {
  if (txs.length < 2) return null;
  const gaps: number[] = [];
  for (let i = 1; i < txs.length; i++) gaps.push(daysBetween(txs[i - 1]!.booking_date, txs[i]!.booking_date));
  const m = median(gaps);
  for (const [p, , lo, hi] of PERIOD_DAYS) {
    if (m < lo || m > hi) continue;
    const regular = gaps.filter((g) => g >= lo && g <= hi).length;
    if (txs.length >= MIN_COUNT[p] && regular / gaps.length >= 0.75) return p;
  }
  return null;
}

const norm = (v: unknown) => recurringKey(String(v ?? ""));

/** True when a fixed expense's name and a transaction key name the same thing ("Netflix" ~ "netflix com"). */
export function nameMatches(recName: string, key: string): boolean {
  const n = norm(recName);
  if (n.length < 3) return false;
  return key === n || key.startsWith(`${n} `) || n.startsWith(`${key} `) || key.split(" ").includes(n);
}

/**
 * Fixed expenses suggested from the transactions of the last 15 months: regular, still running (the last
 * payment is at most 1½ periods old) and not already registered or dismissed.
 */
export async function detectRecurringCandidates(db: DbAdapter, opts: { today: string; months?: number }): Promise<RecurringCandidate[]> {
  const from = addDays(opts.today, -Math.round((opts.months ?? 15) * 30.5));
  const series = await expenseSeries(db, from);
  const recurring = await db.select<Row>("SELECT id, name FROM recurring_expense WHERE archived_at IS NULL");
  const linked = new Set(
    (await db.select<{ transaction_id: string }>("SELECT transaction_id FROM transaction_link WHERE target_type IN ('recurring_expense','loan')")).map((r) => r.transaction_id),
  );
  const dismissed = new Set((await getSetting<string[]>(db, RECURRING_DISMISSED_KEY)) ?? []);
  const out: RecurringCandidate[] = [];
  for (const s of series) {
    if (dismissed.has(s.key)) continue;
    if (s.txs.some((t) => linked.has(t.id))) continue;
    if (recurring.some((r) => nameMatches(String(r.name), s.key))) continue;
    const period = seriesPeriod(s.txs);
    if (!period) continue;
    const days = PERIOD_DAYS.find((p) => p[0] === period)![1];
    const last = s.txs.at(-1)!;
    if (daysBetween(last.booking_date, opts.today) > days * 1.5) continue;
    const amounts = s.txs.map((t) => -t.amount_minor);
    const mid = median(amounts);
    const cats = new Map<string, number>();
    for (const t of s.txs) if (t.category_id) cats.set(t.category_id, (cats.get(t.category_id) ?? 0) + 1);
    out.push({
      key: s.key,
      name: pretty(s.key),
      period,
      amount_minor: -last.amount_minor,
      amount_variable: amounts.some((a) => Math.abs(a - mid) > mid * 0.05),
      count: s.txs.length,
      first_date: s.txs[0]!.booking_date,
      last_date: last.booking_date,
      next_date: addDays(last.booking_date, days),
      category_id: [...cats.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
      account_id: last.account_id,
      transaction_ids: s.txs.map((t) => t.id),
    });
  }
  return out.sort((a, b) => b.amount_minor - a.amount_minor || a.name.localeCompare(b.name, "da"));
}

/** Registers a suggestion as a fixed expense and links its transactions to it. */
export async function createRecurringFromCandidate(ctx: Ctx, c: RecurringCandidate, overrides: { name?: string; subscription_type?: string | null } = {}): Promise<Row> {
  return ctx.db.transaction(async (tx) => {
    const t = withDb(ctx, tx);
    const row = await createEntity(t, "recurring_expense", {
      name: overrides.name?.trim() || c.name,
      amount_minor: c.amount_minor,
      period: c.period,
      next_date: c.next_date,
      category_id: c.category_id,
      amount_variable: c.amount_variable ? 1 : 0,
      subscription_type: overrides.subscription_type ?? null,
    });
    for (const id of c.transaction_ids) {
      await createEntity(t, "transaction_link", { transaction_id: id, target_type: "recurring_expense", target_id: String(row.id) });
    }
    return row;
  });
}

/** Hides a suggestion for good (it is not a fixed expense). */
export async function dismissRecurringCandidate(ctx: Ctx, key: string): Promise<void> {
  const list = (await getSetting<string[]>(ctx.db, RECURRING_DISMISSED_KEY)) ?? [];
  if (!list.includes(key)) await setSetting(ctx, RECURRING_DISMISSED_KEY, [...list, key]);
}

export interface PriceChange {
  recurring_id: string;
  name: string;
  /** The amount registered on the fixed expense. */
  registered_minor: number;
  /** The payment before the newest one, if any. */
  previous_minor: number | null;
  /** The newest payment. */
  latest_minor: number;
  latest_date: string;
  latest_transaction_id: string;
  /** Increase in percent against the registered amount, one decimal. */
  increase_pct: number;
  /** Increase per year in kroner/øre with the expense's period. */
  yearly_increase_minor: number;
}

const PER_YEAR: Record<string, number> = { month: 12, quarter: 4, half_year: 2, year: 1 };

/**
 * Active fixed expenses (not variable) whose newest payment is more than 1 % and 1 kr. above the registered
 * amount. Payments are the transactions linked to the expense, or else those whose text matches its name.
 * An increase the user has dismissed stays hidden until a newer payment arrives.
 */
export async function recurringPriceChanges(db: DbAdapter, opts: { today: string }): Promise<PriceChange[]> {
  const recurring = await db.select<Row>(
    "SELECT * FROM recurring_expense WHERE archived_at IS NULL AND amount_variable = 0 AND (end_date IS NULL OR end_date >= ?)",
    [opts.today],
  );
  if (!recurring.length) return [];
  const links = await db.select<{ target_id: string; id: string; booking_date: string; amount_minor: number }>(
    `SELECT l.target_id, t.id, t.booking_date, t.amount_minor FROM transaction_link l JOIN bank_transaction t ON t.id = l.transaction_id
      WHERE l.target_type = 'recurring_expense' AND t.amount_minor < 0 ORDER BY t.booking_date, t.id`,
  );
  const series = await expenseSeries(db, addDays(opts.today, -400));
  const seen = (await getSetting<Record<string, string>>(db, PRICE_CHANGE_SEEN_KEY)) ?? {};
  const out: PriceChange[] = [];
  for (const r of recurring) {
    const id = String(r.id);
    let txs = links.filter((l) => l.target_id === id).map((l) => ({ id: l.id, booking_date: l.booking_date, amount_minor: l.amount_minor }));
    if (!txs.length) {
      const s = series.filter((x) => nameMatches(String(r.name), x.key)).sort((a, b) => b.txs.length - a.txs.length)[0];
      txs = s?.txs ?? [];
    }
    const latest = txs.at(-1);
    if (!latest || seen[id] === latest.id) continue;
    const registered = Number(r.amount_minor);
    const now = -latest.amount_minor;
    if (now - registered < 100 || now <= registered * 1.01) continue;
    const prev = txs.length > 1 ? -txs.at(-2)!.amount_minor : null;
    out.push({
      recurring_id: id,
      name: String(r.name),
      registered_minor: registered,
      previous_minor: prev,
      latest_minor: now,
      latest_date: latest.booking_date,
      latest_transaction_id: latest.id,
      increase_pct: registered > 0 ? Math.round(((now - registered) / registered) * 1000) / 10 : 0,
      yearly_increase_minor: (now - registered) * (PER_YEAR[String(r.period)] ?? 1),
    });
  }
  return out.sort((a, b) => b.yearly_increase_minor - a.yearly_increase_minor);
}

/** Accepts the new price: the fixed expense gets the newest payment as its amount. */
export async function acceptPriceChange(ctx: Ctx, change: PriceChange): Promise<void> {
  await updateEntity(ctx, "recurring_expense", change.recurring_id, { amount_minor: change.latest_minor });
}

/** Hides a price increase until a newer payment arrives. */
export async function dismissPriceChange(ctx: Ctx, change: PriceChange): Promise<void> {
  const seen = (await getSetting<Record<string, string>>(ctx.db, PRICE_CHANGE_SEEN_KEY)) ?? {};
  await setSetting(ctx, PRICE_CHANGE_SEEN_KEY, { ...seen, [change.recurring_id]: change.latest_transaction_id });
}
