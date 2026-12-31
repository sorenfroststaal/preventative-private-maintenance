/**
 * Private items and gifts with an end date (schemaVersion 29, spec 03 "Privat med udløbsdato").
 *
 * An item or gift with private_user_id is shown only to that user until and including
 * private_until (NULL = until the mark is removed). The mark spreads:
 * - from an item to its components (all levels) and to a gift that points to it,
 * - from a gift to the item it points to,
 * - from a hidden item to the documents linked to it and the transactions linked to it,
 * - from a gift or a gift card (schemaVersion 42) to the documents linked to it,
 * - from an event that is private for another user (schemaVersion 40) to the documents linked to it.
 * Like private health data this is not a security boundary: the archive is not encrypted.
 */
import type { DbAdapter } from "../db/adapter";

export interface PrivateMark {
  private_user_id?: unknown;
  private_until?: unknown;
}

/** Whether the mark is still in force on `today` (YYYY-MM-DD). */
export function privateActive(row: PrivateMark, today: string): boolean {
  if (!row.private_user_id) return false;
  const until = row.private_until;
  return typeof until !== "string" || !until || until >= today;
}

/** Whether `row` itself is hidden from `userId` on `today` (the mark only, not what it spreads from). */
export function privateForOthers(row: PrivateMark, userId: string | null, today: string): boolean {
  return privateActive(row, today) && row.private_user_id !== userId;
}

/** What one user may not see on one day. */
export interface HiddenSet {
  items: Set<string>;
  gifts: Set<string>;
  documents: Set<string>;
  transactions: Set<string>;
  /** Private events (schemaVersion 40); the mark spreads to their tickets and invitations. */
  events: Set<string>;
  /** Private gift cards (schemaVersion 42); the mark spreads to their photos and receipts. */
  giftCards: Set<string>;
  /** Nothing is hidden: callers can skip filtering. */
  empty: boolean;
}

export const NOTHING_HIDDEN: HiddenSet = {
  items: new Set(),
  gifts: new Set(),
  documents: new Set(),
  transactions: new Set(),
  events: new Set(),
  giftCards: new Set(),
  empty: true,
};

/** SQL condition: the mark on `alias` hides the row from user ? on day ? (two parameters, in that order). */
export const hiddenMarkSql = (alias: string) =>
  `(${alias}.private_user_id IS NOT NULL AND ${alias}.private_user_id IS NOT ? AND (${alias}.private_until IS NULL OR ${alias}.private_until >= ?))`;

/** Everything `userId` may not see on `today`. */
export async function hiddenFor(db: DbAdapter, userId: string | null, today: string): Promise<HiddenSet> {
  const marked = await db.select<{ kind: string; id: string; item_id: string | null }>(
    `SELECT 'item' AS kind, i.id, NULL AS item_id FROM item i WHERE ${hiddenMarkSql("i")}
     UNION ALL
     SELECT 'gift' AS kind, g.id, g.item_id FROM gift g WHERE ${hiddenMarkSql("g")}
     UNION ALL
     SELECT 'gift_card' AS kind, c.id, NULL AS item_id FROM gift_card c WHERE ${hiddenMarkSql("c")}`,
    [userId, today, userId, today, userId, today],
  );
  const events = new Set(
    (await db.select<{ id: string }>("SELECT id FROM event WHERE private_user_id IS NOT NULL AND private_user_id IS NOT ?", [userId])).map((e) => e.id),
  );
  if (marked.length === 0 && events.size === 0) return NOTHING_HIDDEN;

  const items = new Set<string>();
  const gifts = new Set<string>();
  const giftCards = new Set<string>();
  for (const m of marked) {
    if (m.kind === "item") items.add(m.id);
    else if (m.kind === "gift_card") giftCards.add(m.id);
    else {
      gifts.add(m.id);
      if (m.item_id) items.add(m.item_id);
    }
  }
  // Components of hidden items, all levels.
  const children = await db.select<{ id: string; parent_item_id: string }>("SELECT id, parent_item_id FROM item WHERE parent_item_id IS NOT NULL");
  const byParent = new Map<string, string[]>();
  for (const c of children) byParent.set(c.parent_item_id, [...(byParent.get(c.parent_item_id) ?? []), c.id]);
  const queue = [...items];
  while (queue.length) {
    for (const child of byParent.get(queue.pop()!) ?? []) {
      if (!items.has(child)) {
        items.add(child);
        queue.push(child);
      }
    }
  }
  // Gifts that point to a hidden item.
  for (const g of await db.select<{ id: string; item_id: string }>("SELECT id, item_id FROM gift WHERE item_id IS NOT NULL")) {
    if (items.has(g.item_id)) gifts.add(g.id);
  }
  const documents = new Set<string>();
  for (const l of await db.select<{ document_id: string; target_id: string }>(
    "SELECT document_id, target_id FROM document_link WHERE target_type IN ('item','item_part','event','gift','gift_card')",
  )) {
    if ([items, events, gifts, giftCards].some((s) => s.has(l.target_id))) documents.add(l.document_id);
  }
  const transactions = new Set<string>();
  for (const l of await db.select<{ transaction_id: string; target_id: string }>("SELECT transaction_id, target_id FROM transaction_link WHERE target_type = 'item'")) {
    if (items.has(l.target_id)) transactions.add(l.transaction_id);
  }
  // Receipts and invoices on a hidden transaction are hidden with it.
  if (transactions.size) {
    for (const l of await db.select<{ document_id: string; target_id: string }>(
      "SELECT document_id, target_id FROM document_link WHERE target_type = 'bank_transaction'",
    )) {
      if (transactions.has(l.target_id)) documents.add(l.document_id);
    }
  }
  return { items, gifts, documents, transactions, events, giftCards, empty: false };
}

/** The hidden set of the entity type, or null for types the mark does not reach. */
export function hiddenIdsOf(hidden: HiddenSet, type: string): Set<string> | null {
  switch (type) {
    case "item":
    case "item_part":
      return hidden.items;
    case "gift":
      return hidden.gifts;
    case "document":
      return hidden.documents;
    case "bank_transaction":
      return hidden.transactions;
    case "event":
      return hidden.events;
    case "gift_card":
      return hidden.giftCards;
    default:
      return null;
  }
}

/** Whether a row of `type` with `id` is hidden. */
export function isHidden(hidden: HiddenSet, type: string, id: unknown): boolean {
  if (hidden.empty) return false;
  return hiddenIdsOf(hidden, type)?.has(String(id)) ?? false;
}

/** Rows of `type` without the hidden ones. */
export function withoutHidden<T>(hidden: HiddenSet, type: string, rows: T[]): T[] {
  if (hidden.empty) return rows;
  const set = hiddenIdsOf(hidden, type);
  return set ? rows.filter((r) => !set.has(String((r as { id?: unknown }).id))) : rows;
}

/**
 * Whether a link target (task, work order, lending, defect …) is hidden: a hidden item, gift,
 * document or transaction.
 */
export function targetHidden(hidden: HiddenSet, targetType: unknown, targetId: unknown): boolean {
  if (hidden.empty || !targetType || !targetId) return false;
  return isHidden(hidden, String(targetType), targetId);
}
