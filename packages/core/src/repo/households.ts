/**
 * Households and payment channels (migration 0014). A person belongs to at most one household; the
 * household's kind decides person.household (1 internal, 0 external), so the schemaVersion 11 rules for
 * persons outside the household keep working. Payment channels say how a recurring expense is paid.
 */
import type { DbAdapter } from "../db/adapter";
import { registerAfterWrite, updateEntity, ValidationError, type Ctx } from "./entities";

export const HOUSEHOLD_KINDS: [string, string][] = [
  ["internal", "Intern (vores egen)"],
  ["external", "Ekstern (andres)"],
];

export const PAYMENT_KINDS: [string, string][] = [
  ["betalingsservice", "Betalingsservice (PBS)"],
  ["mobilepay", "MobilePay"],
  ["paypal", "PayPal"],
  ["card", "Betalingskort"],
  ["bank_transfer", "Bankoverførsel"],
  ["invoice", "Faktura"],
  ["cash", "Kontant"],
  ["other", "Andet"],
];
export const paymentKindLabel = (k: unknown) => PAYMENT_KINDS.find(([v]) => v === k)?.[1] ?? "";

const flagFor = (kind: unknown) => (kind === "external" ? 0 : 1);

// A person's household decides whether they are in the household (person.household).
registerAfterWrite("person", async (ctx, row, action, before) => {
  if (action !== "create" && action !== "update") return;
  if (!row.household_id) return;
  if (action === "update" && before?.household_id === row.household_id && before?.household === row.household) return;
  const [h] = await ctx.db.select<{ kind: string }>("SELECT kind FROM household WHERE id = ?", [String(row.household_id)]);
  if (!h) return;
  const flag = flagFor(h.kind);
  if (Number(row.household) !== flag) await updateEntity(ctx, "person", String(row.id), { household: flag });
});

// Changing a household's kind moves its persons in or out of the household.
registerAfterWrite("household", async (ctx, row, action, before) => {
  if (action !== "update" || before?.kind === row.kind) return;
  const flag = flagFor(row.kind);
  for (const p of await ctx.db.select<{ id: string }>("SELECT id FROM person WHERE household_id = ? AND household != ?", [String(row.id), flag])) {
    await updateEntity(ctx, "person", p.id, { household: flag });
  }
});

export interface HouseholdRow {
  id: string;
  name: string;
  kind: "internal" | "external";
  notes: string | null;
  address: string | null;
  persons: number;
  names: string | null;
}

/** Households with their persons, internal first. */
export async function listHouseholds(db: DbAdapter): Promise<HouseholdRow[]> {
  return db.select<HouseholdRow>(
    `SELECT h.id, h.name, h.kind, h.notes, h.address,
            (SELECT count(*) FROM person p WHERE p.household_id = h.id AND p.archived_at IS NULL) AS persons,
            (SELECT group_concat(name, ', ') FROM (SELECT name FROM person p WHERE p.household_id = h.id AND p.archived_at IS NULL ORDER BY name)) AS names
       FROM household h WHERE h.archived_at IS NULL
      ORDER BY h.kind = 'external', h.name`,
  );
}

export interface ItemHousehold {
  id: string;
  name: string;
}

/** The household that owns each item (migration 0027), by item id. Archived households are left out. */
export async function itemHouseholds(db: DbAdapter): Promise<Map<string, ItemHousehold>> {
  const rows = await db.select<{ item_id: string; id: string; name: string }>(
    "SELECT i.id AS item_id, h.id, h.name FROM item i JOIN household h ON h.id = i.household_id WHERE h.archived_at IS NULL",
  );
  return new Map(rows.map((r) => [r.item_id, { id: r.id, name: r.name }]));
}

/**
 * Sets (or clears with null) the household that owns an item or component, with audit. It can be
 * combined with owner persons (person_link). An archived household is refused when it is chosen.
 */
export async function setItemHousehold(ctx: Ctx, itemId: string, householdId: string | null): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const [item] = await tx.select<{ household_id: string | null }>("SELECT household_id FROM item WHERE id = ?", [itemId]);
    if (!item) throw new ValidationError([{ path: "item_id", message: "Genstanden findes ikke" }], "item");
    if ((householdId ?? null) === item.household_id) return;
    if (householdId) {
      const [h] = await tx.select<{ archived_at: string | null }>("SELECT archived_at FROM household WHERE id = ?", [householdId]);
      if (!h || h.archived_at) throw new ValidationError([{ path: "household_id", message: "Husstanden findes ikke eller er arkiveret" }], "item");
    }
    await updateEntity({ ...ctx, db: tx }, "item", itemId, { household_id: householdId ?? null });
  });
}

export interface PersonWithHousehold {
  id: string;
  name: string;
  relation: string | null;
  household: number;
  household_id: string | null;
  household_name: string | null;
  household_kind: string | null;
}

/** Persons with the name of their household (Lister › Personer). */
export async function personsWithHousehold(db: DbAdapter): Promise<PersonWithHousehold[]> {
  return db.select<PersonWithHousehold>(
    `SELECT p.id, p.name, p.relation, p.household, p.household_id, h.name AS household_name, h.kind AS household_kind
       FROM person p LEFT JOIN household h ON h.id = p.household_id
      WHERE p.archived_at IS NULL ORDER BY p.name`,
  );
}

export interface PaymentChannelRow {
  id: string;
  name: string;
  kind: string;
  account_id: string | null;
  account_name: string | null;
  notes: string | null;
  used: number;
}

/** Payment channels with their account and how many active recurring expenses use them. */
export async function listPaymentChannels(db: DbAdapter, opts: { accountId?: string } = {}): Promise<PaymentChannelRow[]> {
  const where = ["c.archived_at IS NULL"];
  const args: string[] = [];
  if (opts.accountId) {
    where.push("c.account_id = ?");
    args.push(opts.accountId);
  }
  return db.select<PaymentChannelRow>(
    `SELECT c.id, c.name, c.kind, c.account_id, c.notes, a.name AS account_name,
            (SELECT count(*) FROM recurring_expense r WHERE r.payment_channel_id = c.id AND r.archived_at IS NULL) AS used
       FROM payment_channel c LEFT JOIN account a ON a.id = c.account_id
      WHERE ${where.join(" AND ")} ORDER BY a.name IS NULL, a.name, c.name`,
    args,
  );
}
