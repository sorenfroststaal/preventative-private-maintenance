/**
 * Companies (the `contact` table, shown as "Virksomheder"), the persons linked to them, and the debtor
 * and creditor of a transaction (schemaVersion 26). A debtor or creditor is either a company or a person.
 */
import type { DbAdapter } from "../db/adapter";
import { contactTree } from "./communication";
import { createEntity, deleteLink, updateEntity, ValidationError, type Ctx } from "./entities";

export interface Named {
  id: string;
  name: string;
}

/** Companies per person id (all persons), sorted by name; archived companies are left out. */
export async function personCompanies(db: DbAdapter): Promise<Map<string, Named[]>> {
  const rows = await db.select<{ person_id: string; id: string; name: string }>(
    `SELECT pc.person_id, c.id, c.name FROM person_company pc JOIN contact c ON c.id = pc.contact_id
      WHERE c.archived_at IS NULL ORDER BY c.name`,
  );
  const out = new Map<string, Named[]>();
  for (const r of rows) out.set(r.person_id, [...(out.get(r.person_id) ?? []), { id: r.id, name: r.name }]);
  return out;
}

/** Persons per company id (all companies), sorted by name; archived persons are left out. */
export async function companyPersons(db: DbAdapter): Promise<Map<string, Named[]>> {
  const rows = await db.select<{ contact_id: string; id: string; name: string }>(
    `SELECT pc.contact_id, p.id, p.name FROM person_company pc JOIN person p ON p.id = pc.person_id
      WHERE p.archived_at IS NULL ORDER BY p.name`,
  );
  const out = new Map<string, Named[]>();
  for (const r of rows) out.set(r.contact_id, [...(out.get(r.contact_id) ?? []), { id: r.id, name: r.name }]);
  return out;
}

/** The company ids of one person. */
export async function companyIdsOfPerson(db: DbAdapter, personId: string): Promise<string[]> {
  return (await db.select<{ contact_id: string }>("SELECT contact_id FROM person_company WHERE person_id = ?", [personId])).map((r) => r.contact_id);
}

/**
 * Links a person to exactly these companies, in one transaction with audit. Archived companies are
 * refused when they are added; links to them that already exist are kept only if they are still wanted.
 */
export async function setPersonCompanies(ctx: Ctx, personId: string, contactIds: string[]): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const c = { ...ctx, db: tx };
    const [p] = await tx.select<{ id: string }>("SELECT id FROM person WHERE id = ?", [personId]);
    if (!p) throw new ValidationError([{ path: "person_id", message: "Personen findes ikke" }], "person_company");
    const now = new Set(await companyIdsOfPerson(tx, personId));
    const want = new Set(contactIds);
    const added = [...want].filter((id) => !now.has(id));
    if (added.length) {
      const found = await tx.select<{ id: string; archived_at: string | null }>(`SELECT id, archived_at FROM contact WHERE id IN (${added.map(() => "?").join(",")})`, added);
      if (found.length !== added.length || found.some((r) => r.archived_at)) {
        throw new ValidationError([{ path: "contact_id", message: "En af virksomhederne findes ikke eller er arkiveret" }], "person_company");
      }
    }
    for (const id of added) await createEntity(c, "person_company", { person_id: personId, contact_id: id });
    for (const id of now) if (!want.has(id)) await deleteLink(c, "person_company", { person_id: personId, contact_id: id });
  });
}

// ---------- Debtor and creditor on transactions ----------

export type CounterpartyRole = "debtor" | "creditor";
export type CounterpartyKind = "contact" | "person";

export interface Counterparty {
  kind: CounterpartyKind;
  id: string;
}

export interface CounterpartyOption extends Counterparty {
  label: string;
}

/** Choices for debtor and creditor: companies (with their path, in tree order) first, then persons. */
export async function counterpartyOptions(db: DbAdapter): Promise<CounterpartyOption[]> {
  const companies = await contactTree(db);
  const persons = await db.select<{ id: string; name: string }>("SELECT id, name FROM person WHERE archived_at IS NULL ORDER BY household = 0, name");
  return [
    ...companies.map((c): CounterpartyOption => ({ kind: "contact", id: c.id, label: c.path })),
    ...persons.map((p): CounterpartyOption => ({ kind: "person", id: p.id, label: p.name })),
  ];
}

/** The debtor or creditor stored on a transaction row from `listTransactions` (or null). */
export function counterpartyOf(row: Record<string, unknown>, role: CounterpartyRole): Counterparty | null {
  const contact = row[`${role}_contact_id`];
  if (contact) return { kind: "contact", id: String(contact) };
  const person = row[`${role}_person_id`];
  if (person) return { kind: "person", id: String(person) };
  return null;
}

async function checkCounterparty(db: DbAdapter, role: CounterpartyRole, party: Counterparty | null): Promise<void> {
  if (!party) return;
  const table = party.kind === "contact" ? "contact" : "person";
  const [r] = await db.select<{ archived_at: string | null }>(`SELECT archived_at FROM ${table} WHERE id = ?`, [party.id]);
  if (!r || r.archived_at) {
    const what = party.kind === "contact" ? "Virksomheden" : "Personen";
    throw new ValidationError([{ path: `${role}_${party.kind}_id`, message: `${what} findes ikke eller er arkiveret` }], "bank_transaction");
  }
}

async function transactionExists(db: DbAdapter, transactionId: string): Promise<void> {
  const [t] = await db.select<{ id: string }>("SELECT id FROM bank_transaction WHERE id = ?", [transactionId]);
  if (!t) throw new ValidationError([{ path: "transaction_id", message: "Posteringen findes ikke" }], "bank_transaction");
}

/**
 * Sets the debtor (payer) or creditor (payee) of a transaction to a company or a person (null = none),
 * with audit. The other kind's column is cleared, so a party is never both. Archived parties are refused.
 */
export async function setTransactionCounterparty(ctx: Ctx, transactionId: string, role: CounterpartyRole, party: Counterparty | null): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    await transactionExists(tx, transactionId);
    await checkCounterparty(tx, role, party);
    await updateEntity({ ...ctx, db: tx }, "bank_transaction", transactionId, {
      [`${role}_contact_id`]: party?.kind === "contact" ? party.id : null,
      [`${role}_person_id`]: party?.kind === "person" ? party.id : null,
    });
  });
}

/**
 * The one counterparty shown in the combined Debitor/Kreditor column on Posteringer (ønske 09.12.2026):
 * the creditor, or the debtor when no creditor is set, so nothing stored earlier is hidden.
 */
export function shownCounterparty(row: Record<string, unknown>): Counterparty | null {
  return counterpartyOf(row, "creditor") ?? counterpartyOf(row, "debtor");
}

/** Name of the counterparty in `shownCounterparty` (from the `listTransactions` columns), or "". */
export function shownCounterpartyName(row: Record<string, unknown>): string {
  if (counterpartyOf(row, "creditor")) return String(row.creditor_name ?? "");
  return String(row.debtor_name ?? "");
}

/**
 * Sets the counterparty of the combined Debitor/Kreditor column on one or more transactions (null =
 * none) in one database transaction, so a single Ctrl+Z undoes all of them. The value is stored as the
 * creditor and the debtor is cleared, so each transaction has exactly the one counterparty that the
 * column shows (AFVIGELSER F74). Archived parties are refused. Returns how many were changed.
 */
export async function setTransactionsCounterparty(ctx: Ctx, transactionIds: string[], party: Counterparty | null): Promise<number> {
  const ids = [...new Set(transactionIds)];
  if (ids.length === 0) return 0;
  return ctx.db.transaction(async (tx) => {
    await checkCounterparty(tx, "creditor", party);
    for (const id of ids) {
      await transactionExists(tx, id);
      await updateEntity({ ...ctx, db: tx }, "bank_transaction", id, {
        creditor_contact_id: party?.kind === "contact" ? party.id : null,
        creditor_person_id: party?.kind === "person" ? party.id : null,
        debtor_contact_id: null,
        debtor_person_id: null,
      });
    }
    return ids.length;
  });
}
