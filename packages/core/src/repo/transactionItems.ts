/**
 * The item or component a transaction is a cost of (or income from), shown and chosen in its own
 * column on Posteringer. Stored as `transaction_link` rows with target_type 'item' (schemaVersion 1);
 * components are items with a parent (0012), so the same link covers both.
 */
import type { DbAdapter } from "../db/adapter";
import { createEntity, deleteLink, ValidationError, type Ctx } from "./entities";

export interface TransactionItem {
  id: string;
  /** "Printer › Hotend" for a component. */
  label: string;
}

/** Linked items per transaction id (all transactions), labelled with their path, sorted by label. */
export async function transactionItems(db: DbAdapter): Promise<Map<string, TransactionItem[]>> {
  const rows = await db.select<{ transaction_id: string; item_id: string }>("SELECT transaction_id, target_id AS item_id FROM transaction_link WHERE target_type = 'item'");
  const out = new Map<string, TransactionItem[]>();
  if (!rows.length) return out;
  const items = await db.select<{ id: string; name: string; parent_item_id: string | null }>("SELECT id, name, parent_item_id FROM item");
  const byId = new Map(items.map((i) => [i.id, i]));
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
    if (!byId.has(r.item_id)) continue;
    out.set(r.transaction_id, [...(out.get(r.transaction_id) ?? []), { id: r.item_id, label: label(r.item_id) }]);
  }
  for (const list of out.values()) list.sort((a, b) => a.label.localeCompare(b.label, "da"));
  return out;
}

/**
 * Sets the one item or component a transaction belongs to (null = none), replacing earlier item links
 * of the transaction. Links to vehicles, work orders, policies and the like are left alone.
 */
export async function setTransactionItem(ctx: Ctx, transactionId: string, itemId: string | null): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const c = { ...ctx, db: tx };
    if (itemId) {
      const [i] = await tx.select<{ archived_at: string | null }>("SELECT archived_at FROM item WHERE id = ?", [itemId]);
      if (!i || i.archived_at) throw new ValidationError([{ path: "target_id", message: "Genstanden findes ikke eller er arkiveret" }], "transaction_link");
    }
    const now = (await tx.select<{ target_id: string }>("SELECT target_id FROM transaction_link WHERE transaction_id = ? AND target_type = 'item'", [transactionId])).map((r) => r.target_id);
    for (const id of now) if (id !== itemId) await deleteLink(c, "transaction_link", { transaction_id: transactionId, target_type: "item", target_id: id });
    if (itemId && !now.includes(itemId)) await createEntity(c, "transaction_link", { transaction_id: transactionId, target_type: "item", target_id: itemId });
  });
}
