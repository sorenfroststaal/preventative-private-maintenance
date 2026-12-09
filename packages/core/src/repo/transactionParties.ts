/**
 * Persons and household on a transaction (migration 0025): an expense or income can belong to one or
 * more persons, to a whole household, or to both. The same "party" ids filter the transaction list,
 * the timeline on Overblik and the month detail view.
 */
import type { DbAdapter, SqlValue } from "../db/adapter";
import { createEntity, deleteLink, updateEntity, ValidationError, type Ctx } from "./entities";

export interface TransactionParties {
  persons: { id: string; name: string }[];
  household: { id: string; name: string } | null;
}

/** Filter value for transactions without persons and without household. */
export const NO_PARTY = "none";

export interface PartyOption {
  /** Person or household id, or `NO_PARTY`. */
  id: string;
  label: string;
  kind: "household" | "person" | "none";
}

/** Choices for a person filter: households first, then persons (household members before others), then "Ingen". */
export async function partyOptions(db: DbAdapter): Promise<PartyOption[]> {
  const households = await db.select<{ id: string; name: string }>(
    "SELECT id, name FROM household WHERE archived_at IS NULL ORDER BY kind = 'external', name",
  );
  const persons = await db.select<{ id: string; name: string }>("SELECT id, name FROM person WHERE archived_at IS NULL ORDER BY household = 0, name");
  return [
    ...households.map((h): PartyOption => ({ id: h.id, label: `Husstand: ${h.name}`, kind: "household" })),
    ...persons.map((p): PartyOption => ({ id: p.id, label: p.name, kind: "person" })),
    { id: NO_PARTY, label: "Ingen personer eller husstand", kind: "none" },
  ];
}

/**
 * SQL condition (with params) that keeps transactions belonging to any of `ids` (persons or
 * households; `NO_PARTY` = neither). Empty `ids` = no condition. `alias` is the bank_transaction alias.
 */
export function partySql(ids: readonly string[] | undefined, alias = "t"): { sql: string; params: SqlValue[] } {
  if (!ids?.length) return { sql: "", params: [] };
  const real = ids.filter((id) => id !== NO_PARTY);
  const parts: string[] = [];
  const params: SqlValue[] = [];
  if (real.length) {
    const marks = real.map(() => "?").join(",");
    parts.push(`${alias}.household_id IN (${marks})`);
    parts.push(`EXISTS (SELECT 1 FROM transaction_person tp WHERE tp.transaction_id = ${alias}.id AND tp.person_id IN (${marks}))`);
    params.push(...real, ...real);
  }
  if (real.length !== ids.length) {
    parts.push(`(${alias}.household_id IS NULL AND NOT EXISTS (SELECT 1 FROM transaction_person tp WHERE tp.transaction_id = ${alias}.id))`);
  }
  return { sql: `(${parts.join(" OR ")})`, params };
}

/** Persons and household per transaction id, for the given transactions (all when `ids` is omitted). */
export async function transactionParties(db: DbAdapter, ids?: readonly string[]): Promise<Map<string, TransactionParties>> {
  const out = new Map<string, TransactionParties>();
  if (ids && ids.length === 0) return out;
  const get = (id: string) => {
    let p = out.get(id);
    if (!p) out.set(id, (p = { persons: [], household: null }));
    return p;
  };
  // Chunks keep the number of SQL variables below SQLite's limit.
  const chunks: (readonly string[] | null)[] = [];
  if (!ids) chunks.push(null);
  else for (let i = 0; i < ids.length; i += 500) chunks.push(ids.slice(i, i + 500));
  for (const chunk of chunks) {
    const where = chunk ? ` IN (${chunk.map(() => "?").join(",")})` : null;
    const persons = await db.select<{ transaction_id: string; id: string; name: string }>(
      `SELECT tp.transaction_id, p.id, p.name FROM transaction_person tp JOIN person p ON p.id = tp.person_id
        ${where ? `WHERE tp.transaction_id${where}` : ""} ORDER BY p.name`,
      chunk ? [...chunk] : [],
    );
    for (const r of persons) get(r.transaction_id).persons.push({ id: r.id, name: r.name });
    const households = await db.select<{ transaction_id: string; id: string; name: string }>(
      `SELECT t.id AS transaction_id, h.id, h.name FROM bank_transaction t JOIN household h ON h.id = t.household_id
        ${where ? `WHERE t.id${where}` : ""}`,
      chunk ? [...chunk] : [],
    );
    for (const r of households) get(r.transaction_id).household = { id: r.id, name: r.name };
  }
  return out;
}

/** Short text for a list cell: "Husstanden, Anna, Bo" or "" when nothing is set. */
export function partiesLabel(p: TransactionParties | undefined): string {
  if (!p) return "";
  return [...(p.household ? [p.household.name] : []), ...p.persons.map((x) => x.name)].join(", ");
}

/**
 * Sets exactly these persons and this household on a transaction, in one transaction with audit.
 * Archived persons and households are refused when they are added.
 */
export async function setTransactionParties(ctx: Ctx, transactionId: string, v: { personIds: string[]; householdId: string | null }): Promise<void> {
  await setTransactionsParties(ctx, [transactionId], v);
}

/**
 * The same as `setTransactionParties` on several transactions at once (multi-select in Posteringer), in
 * one database transaction, so a single Ctrl+Z undoes all of them. Returns how many were changed.
 */
export async function setTransactionsParties(ctx: Ctx, transactionIds: string[], v: { personIds: string[]; householdId: string | null }): Promise<number> {
  const ids = [...new Set(transactionIds)];
  if (ids.length === 0) return 0;
  return ctx.db.transaction(async (tx) => {
    const c = { ...ctx, db: tx };
    for (const transactionId of ids) await setParties(c, transactionId, v);
    return ids.length;
  });
}

async function setParties(c: Ctx, transactionId: string, v: { personIds: string[]; householdId: string | null }): Promise<void> {
  const tx = c.db;
  const [t] = await tx.select<{ household_id: string | null }>("SELECT household_id FROM bank_transaction WHERE id = ?", [transactionId]);
  if (!t) throw new ValidationError([{ path: "transaction_id", message: "Posteringen findes ikke" }], "transaction_person");
  const now = new Set(
    (await tx.select<{ person_id: string }>("SELECT person_id FROM transaction_person WHERE transaction_id = ?", [transactionId])).map((r) => r.person_id),
  );
  const want = new Set(v.personIds);
  const added = [...want].filter((id) => !now.has(id));
  if (added.length) {
    const found = await tx.select<{ id: string; archived_at: string | null }>(
      `SELECT id, archived_at FROM person WHERE id IN (${added.map(() => "?").join(",")})`,
      added,
    );
    if (found.length !== added.length || found.some((p) => p.archived_at)) {
      throw new ValidationError([{ path: "person_id", message: "En af personerne findes ikke eller er arkiveret" }], "transaction_person");
    }
  }
  if (v.householdId && v.householdId !== t.household_id) {
    const [h] = await tx.select<{ archived_at: string | null }>("SELECT archived_at FROM household WHERE id = ?", [v.householdId]);
    if (!h || h.archived_at) throw new ValidationError([{ path: "household_id", message: "Husstanden findes ikke eller er arkiveret" }], "bank_transaction");
  }
  for (const id of want) if (!now.has(id)) await createEntity(c, "transaction_person", { transaction_id: transactionId, person_id: id });
  for (const id of now) if (!want.has(id)) await deleteLink(c, "transaction_person", { transaction_id: transactionId, person_id: id });
  if ((v.householdId ?? null) !== t.household_id)
    await updateEntity(c, "bank_transaction", transactionId, {
      household_id: v.householdId ?? null,
    });
}
