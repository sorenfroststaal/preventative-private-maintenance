/**
 * The item, component or car a transaction is a cost of (or income from), shown and chosen in the
 * Komponent column on Posteringer. Stored as one `transaction_link` row with target_type 'item'
 * (schemaVersion 1; components are items with a parent, 0012) or 'vehicle' (cars are shown under
 * Bolig og inventar too, so their costs can be booked the same way).
 */
import type { DbAdapter } from "../db/adapter";
import { createEntity, deleteLink, ValidationError, type Ctx } from "./entities";
import { itemOptions } from "./components";

export type TransactionItemType = "item" | "vehicle";

export interface TransactionItem {
  type: TransactionItemType;
  id: string;
  /** "Printer › Hotend" for a component, "Bil: Familiebil" for a car. */
  label: string;
}

/** The label of a car in the Komponent column and its picker. */
export const vehicleItemLabel = (name: string) => `Bil: ${name}`;

/** Linked items, components and cars per transaction id (all transactions), sorted by label. */
export async function transactionItems(db: DbAdapter): Promise<Map<string, TransactionItem[]>> {
  const rows = await db.select<{ transaction_id: string; target_type: TransactionItemType; target_id: string }>(
    "SELECT transaction_id, target_type, target_id FROM transaction_link WHERE target_type IN ('item','vehicle')",
  );
  const out = new Map<string, TransactionItem[]>();
  if (!rows.length) return out;
  const items = await db.select<{ id: string; name: string; parent_item_id: string | null }>("SELECT id, name, parent_item_id FROM item");
  const byId = new Map(items.map((i) => [i.id, i]));
  const vehicles = new Map((await db.select<{ id: string; name: string }>("SELECT id, name FROM vehicle")).map((v) => [v.id, v.name]));
  const label = (id: string) => {
    const parts: string[] = [];
    const seen = new Set<string>();
    let cur = byId.get(id);
    while (cur && !seen.has(cur.id)) {
      parts.unshift(cur.name);
      seen.add(cur.id);
      cur = cur.parent_item_id ? byId.get(cur.parent_item_id) : undefined;
    }
    return parts.join(" › ");
  };
  for (const r of rows) {
    let entry: TransactionItem;
    if (r.target_type === "vehicle") {
      const name = vehicles.get(r.target_id);
      if (name === undefined) continue;
      entry = { type: "vehicle", id: r.target_id, label: vehicleItemLabel(name) };
    } else {
      if (!byId.has(r.target_id)) continue;
      entry = { type: "item", id: r.target_id, label: label(r.target_id) };
    }
    out.set(r.transaction_id, [...(out.get(r.transaction_id) ?? []), entry]);
  }
  for (const list of out.values()) list.sort((a, b) => a.label.localeCompare(b.label, "da"));
  return out;
}

/**
 * Choices for the Komponent picker: active items and components, then active cars ("Bil: …") unless
 * `vehicles` is false (the Bil module is switched off), each group sorted by label.
 */
export async function transactionItemOptions(db: DbAdapter, opts: { vehicles?: boolean } = {}): Promise<TransactionItem[]> {
  const items = (await itemOptions(db)).map((o) => ({ type: "item" as const, ...o }));
  if (opts.vehicles === false) return items;
  const cars = await db.select<{ id: string; name: string }>("SELECT id, name FROM vehicle WHERE archived_at IS NULL");
  const carOptions = cars.map((v) => ({ type: "vehicle" as const, id: v.id, label: vehicleItemLabel(v.name) })).sort((a, b) => a.label.localeCompare(b.label, "da"));
  return [...items, ...carOptions];
}

async function checkItem(db: DbAdapter, itemId: string | null, type: TransactionItemType): Promise<void> {
  if (!itemId) return;
  const table = type === "vehicle" ? "vehicle" : "item";
  const [i] = await db.select<{ archived_at: string | null }>(`SELECT archived_at FROM ${table} WHERE id = ?`, [itemId]);
  if (!i || i.archived_at) {
    const what = type === "vehicle" ? "Bilen" : "Genstanden";
    throw new ValidationError([{ path: "target_id", message: `${what} findes ikke eller er arkiveret` }], "transaction_link");
  }
}

async function replaceItem(c: Ctx, transactionId: string, itemId: string | null, type: TransactionItemType): Promise<void> {
  const now = await c.db.select<{ target_type: TransactionItemType; target_id: string }>(
    "SELECT target_type, target_id FROM transaction_link WHERE transaction_id = ? AND target_type IN ('item','vehicle')",
    [transactionId],
  );
  const same = (r: { target_type: string; target_id: string }) => r.target_type === type && r.target_id === itemId;
  for (const r of now)
    if (!same(r))
      await deleteLink(c, "transaction_link", {
        transaction_id: transactionId,
        target_type: r.target_type,
        target_id: r.target_id,
      });
  if (itemId && !now.some(same))
    await createEntity(c, "transaction_link", {
      transaction_id: transactionId,
      target_type: type,
      target_id: itemId,
    });
}

/**
 * Sets the one item, component or car a transaction belongs to (null = none), replacing earlier item
 * and car links of the transaction. Links to work orders, policies and the like are left alone.
 */
export async function setTransactionItem(ctx: Ctx, transactionId: string, itemId: string | null, type: TransactionItemType = "item"): Promise<void> {
  await setTransactionsItem(ctx, [transactionId], itemId, type);
}

/**
 * The same as `setTransactionItem` on several transactions at once (multi-select in Posteringer), in one
 * database transaction, so a single Ctrl+Z undoes all of them. Returns how many were changed.
 */
export async function setTransactionsItem(ctx: Ctx, transactionIds: string[], itemId: string | null, type: TransactionItemType = "item"): Promise<number> {
  const ids = [...new Set(transactionIds)];
  if (ids.length === 0) return 0;
  return ctx.db.transaction(async (tx) => {
    const c = { ...ctx, db: tx };
    await checkItem(tx, itemId, type);
    for (const id of ids) await replaceItem(c, id, itemId, type);
    return ids.length;
  });
}

export interface ItemTransaction {
  id: string;
  booking_date: string;
  text: string;
  amount_minor: number;
  account_name: string | null;
  category_name: string | null;
  note: string | null;
  /** The item the transaction is chosen on: the item itself or one of its components. */
  item_id: string;
  /** "Printer › Dyse" when the transaction is on a component, otherwise null. */
  component_label: string | null;
}

/**
 * The transactions that have this item, or one of its components (any depth), chosen in the Komponent
 * column on Posteringer: the Posteringer tab of an item (ønske 09.12.2026). Newest first.
 */
export async function itemTransactions(db: DbAdapter, itemId: string): Promise<ItemTransaction[]> {
  const rows = await db.select<Omit<ItemTransaction, "component_label">>(
    `WITH RECURSIVE tree(id) AS (
       SELECT ? UNION SELECT i.id FROM item i JOIN tree ON i.parent_item_id = tree.id
     )
     SELECT t.id, t.booking_date, t.text, t.amount_minor, a.name AS account_name, c.name AS category_name, t.note, l.target_id AS item_id
       FROM transaction_link l
       JOIN tree ON tree.id = l.target_id
       JOIN bank_transaction t ON t.id = l.transaction_id
       LEFT JOIN account a ON a.id = t.account_id
       LEFT JOIN category c ON c.id = t.category_id
      WHERE l.target_type = 'item'
      ORDER BY t.booking_date DESC, t.text`,
    [itemId],
  );
  if (!rows.length) return [];
  const labels = new Map<string, string>();
  for (const list of (await transactionItems(db)).values()) for (const i of list) if (i.type === "item") labels.set(i.id, i.label);
  return rows.map((r) => ({ ...r, component_label: r.item_id === itemId ? null : (labels.get(r.item_id) ?? null) }));
}
