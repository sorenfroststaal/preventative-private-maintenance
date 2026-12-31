/**
 * Digital subscriptions (schemaVersion 41): streaming, music, audiobooks, cloud storage, backup …
 *
 * A subscription is a fixed expense with a `subscription_type`, so its amount is stored once and counts in
 * Faste udgifter and the budget. Its payments are the transactions linked to it (`transaction_link`).
 */
import type { DbAdapter } from "../db/adapter";
import type { Row } from "../domain/registry";
import { addMonths } from "../recurrence/dates";
import { createEntity, deleteLink, mustGet, updateEntity, ValidationError, withDb, type Ctx } from "./entities";
import { budgetVsActual, recurringSummary } from "./finance";
import { ensureBudget, setBudgetMonthly } from "./financeHistory";
import { nameMatches, recurringKey } from "./recurringDetect";
import { textListValues } from "./lists";

/** Well-known services by the words in their name or bank text; the types are those of the list "Abonnementstyper". */
const KNOWN: [string, RegExp][] = [
  ["Backup", /\b(backblaze|carbonite|idrive|acronis|crashplan|jottacloud|backup)\b/],
  ["Lydbøger og e-bøger", /\b(mofibo|storytel|audible|bookbeat|nextory|podimo|kindle|lydbog|lydbøger|saxo)\b/],
  ["Musik", /\b(spotify|tidal|deezer|apple music|youtube music|yousee musik|musiktjeneste)\b/],
  ["Streaming", /\b(netflix|hbo|disney|viaplay|tv ?2 play|prime video|skyshowtime|youtube|apple tv|filmstriben|paramount|streaming|streamingtjeneste)\b/],
  ["Cloud-lager", /\b(icloud|dropbox|google one|onedrive|pcloud|proton drive|cloud)\b/],
  ["Sikkerhed og VPN", /\b(vpn|nordvpn|expressvpn|1password|bitwarden|lastpass|dashlane|norton|mcafee)\b/],
  ["Spil", /\b(playstation|xbox|nintendo|ea play|steam|game pass)\b/],
  ["Software og apps", /\b(microsoft|office 365|adobe|github|canva|notion|openai|chatgpt|claude|anthropic|copilot)\b/],
  ["Aviser og nyheder", /\b(politiken|berlingske|jyllands|zetland|weekendavisen|børsen|avis|avisabonnement)\b/],
];

/** The likely type of a service from its name or bank text, or null when it is not known. */
export function guessSubscriptionType(name: string): string | null {
  const t = name.toLocaleLowerCase("da").replace(/[.,:;/\\*_-]+/g, " ");
  return KNOWN.find(([, re]) => re.test(t))?.[0] ?? null;
}

export interface SubscriptionRow extends Row {
  id: string;
  name: string;
  subscription_type: string;
  monthly_minor: number;
  ended: boolean;
  /** Linked payments: how many, the newest, and the sum of the last 12 months (positive amounts). */
  payments: number;
  last_date: string | null;
  last_minor: number | null;
  paid_12m_minor: number;
}

export interface SubscriptionBudgetRow {
  category_id: string;
  name: string;
  /** Subscriptions in the category, per month. */
  subscriptions_minor: number;
  /** Every fixed expense in the category (subscriptions included), per month. */
  fixed_minor: number;
  /** This month's budget; null when neither the category nor its parent has one. */
  budget_minor: number | null;
  /** The budget is the parent category's and covers more than this category. */
  budget_from: string | null;
  /** Spent this month according to the transactions (in the parent category when the budget is there). */
  actual_minor: number;
  /** The whole-year monthly amount that makes the budget cover the fixed expenses; null when it already does. */
  suggested_minor: number | null;
}

export interface SubscriptionOverview {
  items: SubscriptionRow[];
  /** Active subscriptions only. */
  active: number;
  monthly_minor: number;
  /** Priority 1–2 (rart at have, kan undværes) per month. */
  optional_minor: number;
  by_type: { type: string; count: number; monthly_minor: number }[];
  budget_id: string | null;
  budget: SubscriptionBudgetRow[];
  /** Active paid subscriptions without a category: they are not in any budget. */
  no_category: string[];
}

export async function subscriptionOverview(db: DbAdapter, opts: { today: string }): Promise<SubscriptionOverview> {
  const { today } = opts;
  const all = (await recurringSummary(db, { today })).items as (Row & { monthly_minor: number; ended: boolean })[];
  const paid = await db.select<{ id: string; booking_date: string; amount_minor: number }>(
    `SELECT l.target_id AS id, t.booking_date, t.amount_minor
       FROM transaction_link l JOIN bank_transaction t ON t.id = l.transaction_id
      WHERE l.target_type = 'recurring_expense' ORDER BY t.booking_date, t.rowid`,
  );
  const since = addMonths(today, -12);
  const items = all
    .filter((r) => r.subscription_type)
    .map((r) => {
      const mine = paid.filter((p) => p.id === r.id);
      const last = mine.at(-1);
      return {
        ...r,
        payments: mine.length,
        last_date: last?.booking_date ?? null,
        last_minor: last ? -last.amount_minor : null,
        paid_12m_minor: mine.filter((p) => p.booking_date > since && p.booking_date <= today).reduce((a, p) => a - p.amount_minor, 0),
      } as SubscriptionRow;
    });
  const active = items.filter((i) => !i.ended);
  const types = new Map<string, { type: string; count: number; monthly_minor: number }>();
  for (const i of active) {
    const t = types.get(i.subscription_type) ?? { type: i.subscription_type, count: 0, monthly_minor: 0 };
    t.count++;
    t.monthly_minor += i.monthly_minor;
    types.set(i.subscription_type, t);
  }

  // The year's budget is the first one, as everywhere else (ensureBudget).
  const [budget] = await db.select<{ id: string }>("SELECT id FROM budget WHERE year = ? ORDER BY rowid LIMIT 1", [Number(today.slice(0, 4))]);
  const month = Number(today.slice(5, 7)) - 1;
  const budgetRows = budget ? new Map((await budgetVsActual(db, budget.id, { allCategories: true })).map((r) => [r.category_id, r])) : new Map();
  const lines = budget ? await db.select<{ category_id: string }>("SELECT DISTINCT category_id FROM budget_line WHERE budget_id = ?", [budget.id]) : [];
  const budgeted = new Set(lines.map((l) => l.category_id));
  const parents = new Map(
    (await db.select<{ id: string; parent_id: string | null }>("SELECT id, parent_id FROM category")).map((c) => [c.id, c.parent_id]),
  );
  const spent = new Map(
    (
      await db.select<{ category_id: string; s: number }>(
        "SELECT category_id, SUM(amount_minor) AS s FROM bank_transaction WHERE category_id IS NOT NULL AND substr(booking_date, 1, 7) = ? GROUP BY category_id",
        [today.slice(0, 7)],
      )
    ).map((r) => [r.category_id, -r.s]),
  );
  const rows = new Map<string, SubscriptionBudgetRow>();
  for (const i of active) {
    if (!i.category_id) continue;
    const id = String(i.category_id);
    const r = rows.get(id) ?? {
      category_id: id,
      name: String(i.category_name ?? ""),
      subscriptions_minor: 0,
      fixed_minor: all.filter((x) => x.category_id === id && !x.ended).reduce((a, x) => a + x.monthly_minor, 0),
      budget_minor: null,
      budget_from: null,
      actual_minor: spent.get(id) ?? 0,
      suggested_minor: null,
    };
    r.subscriptions_minor += i.monthly_minor;
    rows.set(id, r);
  }
  for (const r of rows.values()) {
    const parent = parents.get(r.category_id) ?? null;
    const own = budgetRows.get(r.category_id);
    if (budgeted.has(r.category_id) && own) {
      r.budget_minor = own.budget[month]!;
      const short = r.fixed_minor - own.budget[month]!;
      if (short > 0) r.suggested_minor = (own.per_month ?? 0) + short;
    } else if (parent && budgeted.has(parent) && budgetRows.get(parent)) {
      const p = budgetRows.get(parent)!;
      r.budget_minor = p.budget[month]!;
      r.budget_from = p.name;
      r.actual_minor = p.actual[month]!;
    } else if (r.fixed_minor > 0) r.suggested_minor = r.fixed_minor;
  }
  return {
    items,
    active: active.length,
    monthly_minor: active.reduce((a, i) => a + i.monthly_minor, 0),
    optional_minor: active.filter((i) => i.priority != null && Number(i.priority) <= 2).reduce((a, i) => a + i.monthly_minor, 0),
    by_type: [...types.values()].sort((a, b) => b.monthly_minor - a.monthly_minor || a.type.localeCompare(b.type, "da")),
    budget_id: budget?.id ?? null,
    budget: [...rows.values()].sort((a, b) => a.name.localeCompare(b.name, "da")),
    no_category: active.filter((i) => !i.category_id && i.monthly_minor > 0).map((i) => i.name),
  };
}

/** Raises (or creates) the category's monthly budget so it covers its fixed expenses. Returns the new monthly line. */
export async function budgetForSubscriptions(ctx: Ctx, categoryId: string): Promise<number> {
  return ctx.db.transaction(async (tx) => {
    const c = withDb(ctx, tx);
    const today = ctx.clock.today();
    const row = (await subscriptionOverview(tx, { today })).budget.find((b) => b.category_id === categoryId);
    if (!row || row.suggested_minor === null) throw new ValidationError([{ path: "category_id", message: "Budgettet dækker allerede de faste udgifter i kategorien" }], "budget_line");
    await setBudgetMonthly(c, await ensureBudget(c, Number(today.slice(0, 4))), categoryId, row.suggested_minor);
    return row.suggested_minor;
  });
}

/** Registered fixed expenses that look like a digital subscription but have no type yet. */
export async function subscriptionSuggestions(db: DbAdapter, opts: { today: string }): Promise<{ id: string; name: string; type: string; amount_minor: number; period: string }[]> {
  const listed = new Set((await textListValues(db, "subscription_type")).map((v) => v.value));
  const { items } = await recurringSummary(db, { today: opts.today });
  return (items as (Row & { ended: boolean })[]).flatMap((r) => {
    const type = r.subscription_type || r.ended ? null : guessSubscriptionType(String(r.name));
    if (!type) return [];
    return [{ id: String(r.id), name: String(r.name), type: listed.has(type) ? type : "Andet", amount_minor: Number(r.amount_minor), period: String(r.period) }];
  });
}

export interface PaymentRow extends Row {
  id: string;
  booking_date: string;
  text: string;
  amount_minor: number;
  category_name: string | null;
  account_name: string | null;
}

const PAYMENT_SQL = `SELECT t.id, t.booking_date, t.text, t.note, t.amount_minor, c.name AS category_name, a.name AS account_name
  FROM bank_transaction t LEFT JOIN category c ON c.id = t.category_id LEFT JOIN account a ON a.id = t.account_id`;

/** The transactions linked to a fixed expense, newest first. */
export const recurringPayments = (db: DbAdapter, recurringId: string): Promise<PaymentRow[]> =>
  db.select<PaymentRow>(
    `${PAYMENT_SQL} JOIN transaction_link l ON l.transaction_id = t.id AND l.target_type = 'recurring_expense' AND l.target_id = ?
      ORDER BY t.booking_date DESC, t.rowid DESC`,
    [recurringId],
  );

/** Not already the payment of a fixed expense or a loan. */
const FREE = "NOT EXISTS (SELECT 1 FROM transaction_link l WHERE l.transaction_id = t.id AND l.target_type IN ('recurring_expense','loan'))";

/**
 * Expenses that can be linked to a fixed expense, newest first. Without `text`: those whose bank text matches
 * the payments already linked or, when there are none, the name. With `text`: every free expense containing it.
 */
export async function paymentCandidates(db: DbAdapter, recurringId: string, opts: { text?: string; limit?: number } = {}): Promise<PaymentRow[]> {
  const limit = opts.limit ?? 50;
  const text = opts.text?.trim();
  if (text) {
    const like = `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return db.select<PaymentRow>(
      `${PAYMENT_SQL} WHERE t.amount_minor < 0 AND ${FREE} AND (t.text LIKE ? ESCAPE '\\' OR t.note LIKE ? ESCAPE '\\') ORDER BY t.booking_date DESC, t.rowid DESC LIMIT ?`,
      [like, like, limit],
    );
  }
  const rec = await mustGet(db, "recurring_expense", recurringId);
  const keys = new Set((await recurringPayments(db, recurringId)).map((p) => recurringKey(p.text)).filter((k) => k.length >= 3));
  const free = await db.select<PaymentRow>(`${PAYMENT_SQL} WHERE t.amount_minor < 0 AND ${FREE} ORDER BY t.booking_date DESC, t.rowid DESC`);
  return free
    .filter((t) => {
      const k = recurringKey(t.text);
      return k.length >= 3 && (keys.size ? keys.has(k) : nameMatches(String(rec.name), k));
    })
    .slice(0, limit);
}

/** Links transactions to a fixed expense as its payments (all or none). A transaction pays one fixed expense or loan. */
export async function linkPayments(ctx: Ctx, recurringId: string, transactionIds: string[]): Promise<number> {
  return ctx.db.transaction(async (tx) => {
    const c = withDb(ctx, tx);
    await mustGet(tx, "recurring_expense", recurringId);
    for (const id of new Set(transactionIds)) {
      const t = await mustGet(tx, "bank_transaction", id);
      const [taken] = await tx.select("SELECT 1 FROM transaction_link WHERE transaction_id = ? AND target_type IN ('recurring_expense','loan')", [id]);
      if (taken) throw new ValidationError([{ path: "transaction_id", message: `Posteringen "${String(t.text)}" er allerede koblet til en fast udgift eller et lån` }], "transaction_link");
      await createEntity(c, "transaction_link", { transaction_id: id, target_type: "recurring_expense", target_id: recurringId });
    }
    return new Set(transactionIds).size;
  });
}

export const unlinkPayment = (ctx: Ctx, recurringId: string, transactionId: string): Promise<boolean> =>
  deleteLink(ctx, "transaction_link", { transaction_id: transactionId, target_type: "recurring_expense", target_id: recurringId });

/** Marks a registered fixed expense as a digital subscription. */
export const markAsSubscription = (ctx: Ctx, recurringId: string, type: string) => updateEntity(ctx, "recurring_expense", recurringId, { subscription_type: type });
