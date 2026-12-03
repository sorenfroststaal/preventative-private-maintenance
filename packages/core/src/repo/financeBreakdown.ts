/**
 * Expenses and income in a period, as a list and grouped by category (main category with its
 * subcategories). Used by the detail view that opens when a month is clicked in the timeline.
 * Same rules as `monthlyFlow`: transfers are left out, uncategorised transactions count by sign,
 * categorised ones by the category's kind (a refund in an expense category lowers the expense).
 */
import type { DbAdapter, SqlValue } from "../db/adapter";
import { categoryPathMap } from "./categories";
import { partySql } from "./transactionParties";

export type FlowKind = "expense" | "income";

export interface FlowTransaction {
  id: string;
  booking_date: string;
  text: string;
  note: string | null;
  account_id: string;
  account_name: string;
  /** The transaction's own amount (negative = money out). */
  amount_minor: number;
  /** What it adds to its side: positive = spent (expense) or received (income). */
  value_minor: number;
  kind: FlowKind;
  category_id: string | null;
  /** "Bolig › El", or null without a category. */
  category_path: string | null;
}

export interface FlowCategoryNode {
  /** null = "Uden kategori". */
  id: string | null;
  name: string;
  /** Own transactions plus every subcategory. */
  total_minor: number;
  count: number;
  children: FlowCategoryNode[];
}

export interface FlowSide {
  total_minor: number;
  count: number;
  categories: FlowCategoryNode[];
}

export interface FlowBreakdown {
  from: string | null;
  to: string | null;
  /** Newest first. */
  transactions: FlowTransaction[];
  expense: FlowSide;
  income: FlowSide;
  /** Transactions in a transfer category, left out of both sides. */
  transfers: number;
}

export const UNCATEGORISED_LABEL = "Uden kategori";

interface Cat {
  id: string;
  parent_id: string | null;
  name: string;
  kind: string;
}

/** All expenses and income in [from, to] (both optional), optionally limited to some accounts and to persons/households. */
export async function flowBreakdown(db: DbAdapter, f: { from?: string | null; to?: string | null; accountIds?: string[]; partyIds?: string[] } = {}): Promise<FlowBreakdown> {
  const conds: string[] = [];
  const params: SqlValue[] = [];
  if (f.from) {
    conds.push("t.booking_date >= ?");
    params.push(f.from);
  }
  if (f.to) {
    conds.push("t.booking_date <= ?");
    params.push(f.to);
  }
  if (f.accountIds?.length) {
    conds.push(`t.account_id IN (${f.accountIds.map(() => "?").join(",")})`);
    params.push(...f.accountIds);
  }
  const party = partySql(f.partyIds);
  if (party.sql) {
    conds.push(party.sql);
    params.push(...party.params);
  }
  const rows = await db.select<{
    id: string;
    booking_date: string;
    text: string;
    note: string | null;
    account_id: string;
    account_name: string;
    amount_minor: number;
    category_id: string | null;
    kind: string | null;
  }>(
    `SELECT t.id, t.booking_date, t.text, t.note, t.account_id, a.name AS account_name, t.amount_minor, t.category_id, c.kind AS kind
       FROM bank_transaction t JOIN account a ON a.id = t.account_id LEFT JOIN category c ON c.id = t.category_id
      ${conds.length ? `WHERE ${conds.join(" AND ")}` : ""}
      ORDER BY t.booking_date DESC, t.rowid DESC`,
    params,
  );
  const cats = await db.select<Cat>("SELECT id, parent_id, name, kind FROM category");
  const paths = categoryPathMap(cats);
  const byId = new Map(cats.map((c) => [c.id, c]));

  const transactions: FlowTransaction[] = [];
  let transfers = 0;
  for (const r of rows) {
    if (r.kind === "transfer") {
      transfers++;
      continue;
    }
    // A category whose row is missing counts like no category.
    const known = r.category_id && r.kind ? r.kind : null;
    const kind: FlowKind = known === "income" || known === "expense" ? known : r.amount_minor < 0 ? "expense" : "income";
    transactions.push({
      id: r.id,
      booking_date: r.booking_date,
      text: r.text,
      note: r.note,
      account_id: r.account_id,
      account_name: r.account_name,
      amount_minor: r.amount_minor,
      value_minor: kind === "expense" ? -r.amount_minor : r.amount_minor,
      kind,
      category_id: known ? r.category_id : null,
      category_path: known && r.category_id ? (paths.get(r.category_id) ?? null) : null,
    });
  }

  const side = (kind: FlowKind): FlowSide => {
    const list = transactions.filter((t) => t.kind === kind);
    const nodes = new Map<string, FlowCategoryNode>();
    const node = (c: Cat): FlowCategoryNode => {
      let n = nodes.get(c.id);
      if (!n) nodes.set(c.id, (n = { id: c.id, name: c.name, total_minor: 0, count: 0, children: [] }));
      return n;
    };
    const roots: FlowCategoryNode[] = [];
    const none: FlowCategoryNode = { id: null, name: UNCATEGORISED_LABEL, total_minor: 0, count: 0, children: [] };
    const linked = new Set<string>();
    for (const t of list) {
      if (!t.category_id) {
        none.total_minor += t.value_minor;
        none.count++;
        continue;
      }
      // Walk up to the root, adding to every level (a parent cycle stops the walk).
      const seen = new Set<string>();
      let cur = byId.get(t.category_id);
      let child: FlowCategoryNode | null = null;
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        const n = node(cur);
        n.total_minor += t.value_minor;
        n.count++;
        if (child && !linked.has(child.id!)) {
          n.children.push(child);
          linked.add(child.id!);
        }
        child = n;
        cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
      }
      if (child && !linked.has(child.id!) && !roots.includes(child)) roots.push(child);
    }
    const sort = (l: FlowCategoryNode[]) => {
      l.sort((a, b) => b.total_minor - a.total_minor || a.name.localeCompare(b.name, "da"));
      for (const n of l) sort(n.children);
      return l;
    };
    const categories = sort(roots);
    if (none.count) categories.push(none);
    return { total_minor: list.reduce((a, t) => a + t.value_minor, 0), count: list.length, categories };
  };

  return { from: f.from ?? null, to: f.to ?? null, transactions, expense: side("expense"), income: side("income"), transfers };
}

/** The category and every category below it in a breakdown tree (for filtering the list). */
export function flowCategoryIds(node: FlowCategoryNode): Set<string | null> {
  const out = new Set<string | null>([node.id]);
  for (const c of node.children) for (const id of flowCategoryIds(c)) out.add(id);
  return out;
}
