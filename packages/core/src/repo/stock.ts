/**
 * Consumables in stock (schemaVersion 31): adjust the count up or down with a note, optionally
 * "used on" another item or component. Each adjustment is a stock_movement row, shown in Historik on
 * the consumable and on the item it was used on.
 */
import type { DbAdapter } from "../db/adapter";
import type { Row } from "../domain/registry";
import { createEntity, mustGet, updateEntity, ValidationError, withDb, type Ctx } from "./entities";
import { locationPaths } from "./locations";

export interface StockAdjustment {
  /** Positive = more in stock, negative = used or thrown out. */
  delta: number;
  note?: string | null;
  /** The item or component the consumable was used on (with a negative delta). */
  usedOnItemId?: string | null;
  /** YYYY-MM-DD; default today. */
  date?: string | null;
}

/** "2,5 m", "12 stk." – a count with its unit (stk. when none). */
export function formatQuantity(quantity: number | null | undefined, unit: string | null | undefined): string {
  const n = Number(quantity ?? 0);
  const text = Number.isInteger(n) ? String(n) : n.toLocaleString("da-DK", { maximumFractionDigits: 3 });
  return `${text} ${unit?.trim() || "stk."}`;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Changes the count of an item by `delta` and logs it. The count cannot go below 0. */
export async function adjustStock(ctx: Ctx, itemId: string, a: StockAdjustment): Promise<{ item: Row; movement: Row }> {
  const delta = round(Number(a.delta));
  const fail = (path: string, message: string) => {
    throw new ValidationError([{ path, message }], "stock_movement");
  };
  if (!Number.isFinite(delta) || delta === 0) fail("delta", "Skriv, hvor meget antallet skal op eller ned");
  if (a.usedOnItemId && a.usedOnItemId === itemId) fail("used_on_item_id", "En vare kan ikke bruges på sig selv");
  return ctx.db.transaction(async (tx) => {
    const c = withDb(ctx, tx);
    const before = await mustGet(tx, "item", itemId);
    const after = round(Number(before.quantity ?? 0) + delta);
    if (after < 0) fail("delta", `Der er kun ${formatQuantity(Number(before.quantity ?? 0), before.unit as string | null)} på lager`);
    if (a.usedOnItemId) await mustGet(tx, "item", a.usedOnItemId);
    const item = await updateEntity(c, "item", itemId, { quantity: after });
    const movement = await createEntity(c, "stock_movement", {
      item_id: itemId,
      movement_date: a.date || ctx.clock.today(),
      delta,
      quantity_after: after,
      note: a.note?.trim() || null,
      used_on_item_id: a.usedOnItemId || null,
      user_id: ctx.userId,
    });
    return { item, movement };
  });
}

/** Sets the count to `count` (counted on the shelf) and logs the difference. Nothing happens when unchanged. */
export async function setStockCount(ctx: Ctx, itemId: string, count: number, note?: string | null): Promise<{ item: Row; movement: Row | null }> {
  const item = await mustGet(ctx.db, "item", itemId);
  const delta = round(Number(count) - Number(item.quantity ?? 0));
  if (!Number.isFinite(delta)) throw new ValidationError([{ path: "quantity", message: "Skriv antallet som et tal" }], "item");
  if (delta === 0) return { item, movement: null };
  return adjustStock(ctx, itemId, { delta, note: note ?? "Optalt" });
}

export interface StockMovementRow {
  id: string;
  item_id: string;
  item: string;
  unit: string | null;
  movement_date: string;
  delta: number;
  quantity_after: number;
  note: string | null;
  used_on_item_id: string | null;
  used_on: string | null;
  user: string | null;
}

/** Adjustments of an item, and adjustments of consumables used on it, newest first. */
export async function stockMovementsFor(db: DbAdapter, itemId: string): Promise<StockMovementRow[]> {
  return db.select<StockMovementRow>(
    `SELECT m.id, m.item_id, i.name AS item, i.unit, m.movement_date, m.delta, m.quantity_after, m.note, m.used_on_item_id,
            u.name AS used_on, au.name AS user
       FROM stock_movement m JOIN item i ON i.id = m.item_id
       LEFT JOIN item u ON u.id = m.used_on_item_id LEFT JOIN app_user au ON au.id = m.user_id
      WHERE m.item_id = ? OR m.used_on_item_id = ?
      ORDER BY m.movement_date DESC, m.created_at DESC, m.rowid DESC`,
    [itemId, itemId],
  );
}

export type StockStatus = "in_stock" | "used" | "to_buy";

export interface StockRow {
  id: string;
  name: string;
  parent: string | null;
  consumable: 0 | 1;
  quantity: number;
  unit: string | null;
  stock_status: StockStatus | null;
  stock_checked_date: string | null;
  /** Beredskab (schemaVersion 35). */
  preparedness: string | null;
  expiry_date: string | null;
  location_id: string | null;
  /** The room, the storage inside it, and both as one path ("Garage › Reol › Bøtte 3"). */
  room: string | null;
  storage: string | null;
  place: string | null;
}

/**
 * Lagerstatus (schemaVersion 32): active consumables (or every active item) with count, unit, place and
 * when they were last checked off. A component without its own place takes its parent's.
 */
export async function stockList(db: DbAdapter, opts: { all?: boolean; preparedness?: boolean } = {}): Promise<StockRow[]> {
  const rows = await db.select<Omit<StockRow, "room" | "storage" | "place">>(
    `SELECT i.id, i.name, p.name AS parent, i.consumable, i.quantity, i.unit, i.stock_status, i.stock_checked_date,
            i.preparedness, i.expiry_date, COALESCE(i.location_id, p.location_id) AS location_id
       FROM item i LEFT JOIN item p ON p.id = i.parent_item_id
      WHERE i.archived_at IS NULL ${opts.preparedness ? "AND i.preparedness IS NOT NULL" : opts.all ? "" : "AND i.consumable = 1"}
      ORDER BY i.name`,
  );
  const paths = await locationPaths(db);
  return rows.map((r) => {
    const p = r.location_id ? paths.get(r.location_id) : undefined;
    return { ...r, quantity: Number(r.quantity ?? 0), room: p?.room ?? null, storage: p?.storage ?? null, place: p?.path ?? null };
  });
}

/** Checks an item off in a count (today), or removes the check. */
export async function checkStock(ctx: Ctx, itemId: string, checked: boolean, date?: string): Promise<Row> {
  return updateEntity(ctx, "item", itemId, { stock_checked_date: checked ? date || ctx.clock.today() : null });
}

/** Marks an item as "Skal købes" (or back to on stock). */
export async function setStockStatus(ctx: Ctx, itemId: string, status: StockStatus | null): Promise<Row> {
  return updateEntity(ctx, "item", itemId, { stock_status: status });
}
