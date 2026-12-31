import { checkLocation } from "./locations";
import { safeParseDanish } from "../domain/messages";
import { z } from "zod";
import type { DbAdapter, SqlValue } from "../db/adapter";
import type { Clock } from "../env";
import { createSchema, fields, updateSchema, type EntityInput, type EntityType } from "../domain/schemas";
import { registry, type Row } from "../domain/registry";
import { recordDeletes, recordUndo } from "../db/journal";

export type Via = "ui" | "ai_draft" | "import" | "system";

/** Everything a write needs: the db (or transaction), who is writing and how. */
export interface Ctx {
  db: DbAdapter;
  clock: Clock;
  newId(): string;
  userId: string | null;
  via: Via;
}

export const withDb = (ctx: Ctx, db: DbAdapter): Ctx => ({ ...ctx, db });

export class ValidationError extends Error {
  constructor(
    readonly issues: { path: string; message: string }[],
    readonly entityType?: string,
  ) {
    super(issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)).join("; "));
    this.name = "ValidationError";
  }
  static fromZod(err: z.ZodError, entityType?: string) {
    return new ValidationError(
      err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      entityType,
    );
  }
}

export class NotFoundError extends Error {
  constructor(readonly entityType: string, readonly id: string) {
    super(`${entityType} ${id} findes ikke`);
    this.name = "NotFoundError";
  }
}

export function parseOrThrow<S extends z.ZodTypeAny>(schema: S, input: unknown, entityType?: string): z.output<S> {
  const r = safeParseDanish(schema, input);
  if (!r.success) throw ValidationError.fromZod(r.error, entityType);
  return r.data;
}

/** Hooks for derived rules (spec 03), run inside the write transaction. */
export type WriteAction = "create" | "update" | "archive" | "restore";
export type AfterWriteHook = (ctx: Ctx, row: Row, action: WriteAction, before: Row | null) => Promise<void>;
const afterWriteHooks = new Map<EntityType, AfterWriteHook[]>();
export function registerAfterWrite(type: EntityType, hook: AfterWriteHook) {
  afterWriteHooks.set(type, [...(afterWriteHooks.get(type) ?? []), hook]);
}

const columnsOf = (type: EntityType) => Object.keys(fields[type]);

export function entityKey(type: EntityType, row: Row): string {
  return registry[type].pk.map((k) => String(row[k])).join(":");
}

function toSql(v: unknown): SqlValue {
  if (v === undefined || v === null) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "number" || typeof v === "string") return v;
  return JSON.stringify(v);
}

export async function writeAudit(
  ctx: Ctx,
  entityType: string,
  entityId: string,
  action: "create" | "update" | "archive" | "restore" | "delete",
  diff: Record<string, [unknown, unknown]> | null,
): Promise<void> {
  await ctx.db.execute(
    "INSERT INTO audit_log (id, at, user_id, via, entity_type, entity_id, action, diff_json) VALUES (?,?,?,?,?,?,?,?)",
    [ctx.newId(), ctx.clock.nowIso(), ctx.userId, ctx.via, entityType, entityId, action, diff ? JSON.stringify(redact(diff)) : null],
  );
}

export async function reindex(db: DbAdapter, type: EntityType, row: Row): Promise<void> {
  const meta = registry[type];
  if (!meta.search) return;
  const id = String(row.id);
  await db.execute("DELETE FROM search_index WHERE entity_type = ? AND entity_id = ?", [type, id]);
  if (meta.archivable && row.archived_at) return;
  if (meta.search.hidden && (await meta.search.hidden(row, db))) return;
  await db.execute(
    "INSERT INTO search_index (entity_type, entity_id, module, title, body) VALUES (?,?,?,?,?)",
    [type, id, meta.module, meta.search.title(row), await meta.search.body(row, db)],
  );
}

/** A short human name for a row, used in undo messages. */
export function rowLabel(row: Row): string | null {
  for (const k of ["name", "title", "subject", "filename", "text", "vaccine", "substance"]) {
    const v = row[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

/** Rebuilds the search index for every row of a type (used after migrations that change searchable data). */
export async function reindexAll(db: DbAdapter, type: EntityType): Promise<void> {
  for (const row of await db.select<Row>(`SELECT * FROM ${type}`)) await reindex(db, type, row);
}

async function runHooks(ctx: Ctx, type: EntityType, row: Row, action: WriteAction, before: Row | null) {
  for (const h of afterWriteHooks.get(type) ?? []) await h(ctx, row, action, before);
}

/** Fields whose values must never be written to audit_log (spec 03). */
const REDACTED_FIELDS = new Set(["pin_hash", "card_code", "card_pin"]);
const REDACTED = "[skjult]";

function redact(diff: Record<string, [unknown, unknown]>): Record<string, [unknown, unknown]> {
  const out: Record<string, [unknown, unknown]> = {};
  for (const [k, [a, b]] of Object.entries(diff)) {
    out[k] = REDACTED_FIELDS.has(k)
      ? [a === null || a === undefined ? null : REDACTED, b === null || b === undefined ? null : REDACTED]
      : [a, b];
  }
  return out;
}

export async function getEntity<T extends Row = Row>(db: DbAdapter, type: EntityType, id: string): Promise<T | null> {
  const r = await db.select<T>(`SELECT * FROM ${type} WHERE id = ?`, [id]);
  return r[0] ?? null;
}

export async function mustGet<T extends Row = Row>(db: DbAdapter, type: EntityType, id: string): Promise<T> {
  const r = await getEntity<T>(db, type, id);
  if (!r) throw new NotFoundError(type, id);
  return r;
}

export interface ListOptions {
  where?: Record<string, SqlValue>;
  includeArchived?: boolean;
  orderBy?: string;
  desc?: boolean;
  limit?: number;
}

export async function listEntities<T extends Row = Row>(
  db: DbAdapter,
  type: EntityType,
  opts: ListOptions = {},
): Promise<T[]> {
  const cols = new Set([...columnsOf(type), "id", "created_at", "updated_at", "archived_at"]);
  const conds: string[] = [];
  const params: SqlValue[] = [];
  for (const [k, v] of Object.entries(opts.where ?? {})) {
    if (!cols.has(k)) throw new Error(`Unknown column ${type}.${k}`);
    if (v === null) conds.push(`${k} IS NULL`);
    else {
      conds.push(`${k} = ?`);
      params.push(v);
    }
  }
  if (registry[type].archivable && !opts.includeArchived) conds.push("archived_at IS NULL");
  let sql = `SELECT * FROM ${type}`;
  if (conds.length) sql += ` WHERE ${conds.join(" AND ")}`;
  if (opts.orderBy) {
    if (!cols.has(opts.orderBy)) throw new Error(`Unknown column ${type}.${opts.orderBy}`);
    sql += ` ORDER BY ${opts.orderBy}${opts.desc ? " DESC" : ""}`;
  }
  if (opts.limit) sql += ` LIMIT ${Math.max(1, Math.floor(opts.limit))}`;
  return db.select<T>(sql, params);
}

/**
 * The private mark on items and gifts (schemaVersion 29) gift cards (42) and events (40, without an end date): a user can only mark a post private for
 * themselves, an end date needs the mark, removing the mark removes the end date, and a post that is
 * private for another user cannot be changed.
 */
function checkPrivateMark(ctx: Ctx, type: EntityType, parsed: Row, before: Row | null, today: string): Row {
  if (type !== "item" && type !== "gift" && type !== "event" && type !== "gift_card") return parsed;
  const fail = (message: string) => {
    throw new ValidationError([{ path: "private_user_id", message }], type);
  };
  if (before && before.private_user_id && before.private_user_id !== ctx.userId) {
    const until = before.private_until as string | null;
    if (!until || until >= today) fail("Posten er privat for en anden bruger");
  }
  const out = { ...parsed };
  if (out.private_user_id !== undefined && out.private_user_id !== null && out.private_user_id !== (before?.private_user_id ?? null) && out.private_user_id !== ctx.userId) {
    fail("Du kan kun gøre en post privat for dig selv");
  }
  const owner = out.private_user_id !== undefined ? out.private_user_id : (before?.private_user_id ?? null);
  if (!owner) {
    if (out.private_until) fail("Sæt flueben ved Privat for at vælge en udløbsdato");
    if (before?.private_until) out.private_until = null;
  }
  return out;
}

/** Roles that make a component a consumable counted in stock (schemaVersion 31). */
const STOCK_ROLES = new Set(["consumable", "spare_part"]);

/**
 * Consumables (schemaVersion 31): a component with the role consumable or spare part is checked as a
 * consumable unless the user chose otherwise in the same change; a new item without the flag gets 0.
 */
function withConsumable(type: EntityType, parsed: Row, before: Row | null): Row {
  if (type !== "item") return parsed;
  const out = { ...parsed };
  // A preparedness item (schemaVersion 35) is always a consumable counted in stock.
  if (out.preparedness) out.consumable = 1;
  if (out.consumable === undefined || out.consumable === null) {
    const roleChanged = out.component_role !== undefined && out.component_role !== (before?.component_role ?? null);
    if (roleChanged && STOCK_ROLES.has(String(out.component_role))) out.consumable = 1;
    else if (!before) out.consumable = STOCK_ROLES.has(String(out.component_role)) ? 1 : 0;
    else delete out.consumable;
  }
  return out;
}

/**
 * Events (schemaVersion 40): the dates must fit together, only an invitation has an answer (a new one is
 * unanswered), and the day of the answer follows the answer unless it is set in the same change.
 */
function withEventRules(type: EntityType, parsed: Row, before: Row | null, today: string): Row {
  if (type !== "event") return parsed;
  const out = { ...parsed };
  const now = (k: string) => (out[k] !== undefined ? out[k] : before?.[k]) ?? null;
  const start = String(now("start_date"));
  const issues: { path: string; message: string }[] = [];
  const end = now("end_date") as string | null;
  if (end && end < start) issues.push({ path: "end_date", message: "Slutdatoen kan ikke være før startdatoen" });
  const invitation = now("kind") === "invitation";
  const rsvp = now("rsvp_date") as string | null;
  if (invitation && rsvp && rsvp > (end ?? start)) issues.push({ path: "rsvp_date", message: "Svarfristen kan ikke være efter eventet" });
  if (issues.length) throw new ValidationError(issues, type);
  if (!invitation) {
    if (now("response") !== null) out.response = null;
    if (now("answered_date") !== null) out.answered_date = null;
    return out;
  }
  const response = now("response") ?? "pending";
  if (response !== (before?.response ?? null)) {
    out.response = response;
    if (response === "pending") out.answered_date = null;
    else if (!out.answered_date || out.answered_date === before?.answered_date) out.answered_date = today;
  }
  return out;
}

/**
 * Gift cards (schemaVersion 42): only a received card has a balance. It starts as the whole amount, follows
 * a corrected amount while nothing is spent, and `used_date` follows it to and from zero. A card without an
 * amount (an experience) is used when `used_date` is set.
 */
function withGiftCardRules(type: EntityType, parsed: Row, before: Row | null, today: string): Row {
  if (type !== "gift_card") return parsed;
  const out = { ...parsed };
  const now = (k: string) => (out[k] !== undefined ? out[k] : before?.[k]) ?? null;
  const issues: { path: string; message: string }[] = [];
  const got = now("card_date") as string | null;
  const expiry = now("expiry_date") as string | null;
  if (got && expiry && expiry < got) issues.push({ path: "expiry_date", message: "Udløbsdatoen kan ikke være før datoen, kortet er fra" });
  const amount = now("amount_minor") as number | null;
  if (now("direction") === "given") {
    out.balance_minor = null;
    out.used_date = null;
  } else if (amount === null) {
    out.balance_minor = null;
  } else {
    const old = (before?.balance_minor ?? null) as number | null;
    let balance = now("balance_minor") as number | null;
    const untouched = balance === old && old === ((before?.amount_minor ?? null) as number | null);
    if (balance === null || untouched) balance = amount;
    if (balance > amount) issues.push({ path: "balance_minor", message: "Restbeløbet kan ikke være større end beløbet" });
    out.balance_minor = balance;
    out.used_date = balance > 0 ? null : (now("used_date") ?? today);
  }
  if (issues.length) throw new ValidationError(issues, type);
  return out;
}

/** Creates an entity: validate, insert, audit, reindex, derived rules (spec 03). */
/** The fixed company kinds and their Danish names, the defaults of the list "Virksomhedstyper" (schemaVersion 28). */
export const COMPANY_KIND_NAMES: [string, string][] = [
  ["shop", "Butik"],
  ["craftsman", "Håndværker"],
  ["insurer", "Forsikringsselskab"],
  ["doctor", "Læge"],
  ["dentist", "Tandlæge"],
  ["workshop", "Værksted"],
  ["bank", "Bank"],
  ["other", "Andet"],
];

/** contact.kind for a company type: the fixed kind with that name, else 'other'. */
export function companyKindOf(companyType: string | null | undefined): string {
  const t = (companyType ?? "").trim().toLocaleLowerCase("da");
  return COMPANY_KIND_NAMES.find(([, n]) => n.toLocaleLowerCase("da") === t)?.[0] ?? "other";
}

/** Keeps contact.kind and contact.company_type in step: the type decides the kind; a new company with only a kind gets its name as type. */
function withCompanyKind(type: EntityType, parsed: Row, creating: boolean): Row {
  if (type !== "contact") return parsed;
  const companyType = typeof parsed.company_type === "string" ? parsed.company_type.trim() : parsed.company_type;
  if (typeof companyType === "string" && companyType) return { ...parsed, company_type: companyType, kind: companyKindOf(companyType) };
  if (creating) {
    const kind = typeof parsed.kind === "string" ? parsed.kind : "other";
    return { ...parsed, kind, company_type: COMPANY_KIND_NAMES.find(([k]) => k === kind)?.[1] ?? "Andet" };
  }
  return parsed;
}

export async function createEntity<T extends EntityType>(
  ctx: Ctx,
  type: T,
  input: EntityInput<T>,
  opts: { id?: string } = {},
): Promise<Row> {
  const today = ctx.clock.today();
  const parsed = withGiftCardRules(type, withEventRules(type, withConsumable(type, checkPrivateMark(ctx, type, withCompanyKind(type, parseOrThrow(createSchema(type), input, type) as Row, true), null, today), null), null, today), null, today);
  const meta = registry[type];
  return ctx.db.transaction(async (tx) => {
    const c = withDb(ctx, tx);
    if (type === "location") await checkLocation(tx, parsed, null);
    const now = ctx.clock.nowIso();
    const row: Row = {};
    if (meta.pk.length === 1) row.id = opts.id ?? ctx.newId();
    for (const k of columnsOf(type)) row[k] = parsed[k] ?? null;
    if (meta.createdAt) row.created_at = now;
    if (meta.updatedAt) row.updated_at = now;
    const keys = Object.keys(row);
    await tx.execute(
      `INSERT INTO ${type} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`,
      keys.map((k) => toSql(row[k])),
    );
    recordUndo(tx, { kind: "insert", table: type, key: Object.fromEntries(meta.pk.map((k) => [k, row[k]])) });
    const diff: Record<string, [unknown, unknown]> = {};
    for (const k of columnsOf(type)) if (row[k] !== null) diff[k] = [null, row[k]];
    await writeAudit(c, type, entityKey(type, row), "create", diff);
    if (meta.pk.length === 1) {
      const stored = await mustGet(tx, type, String(row.id));
      await reindex(tx, type, stored);
      await runHooks(c, type, stored, "create", null);
      return stored;
    }
    return row;
  });
}

/** Updates selected fields. Only changed fields are audited. */
export async function updateEntity<T extends EntityType>(
  ctx: Ctx,
  type: T,
  id: string,
  changes: Partial<EntityInput<T>>,
): Promise<Row> {
  const raw = withCompanyKind(type, parseOrThrow(updateSchema(type), changes, type) as Row, false);
  const meta = registry[type];
  return ctx.db.transaction(async (tx) => {
    const c = withDb(ctx, tx);
    const before = await mustGet(tx, type, id);
    const today = ctx.clock.today();
    const parsed = withGiftCardRules(type, withEventRules(type, withConsumable(type, checkPrivateMark(ctx, type, raw, before, today), before), before, today), before, today);
    if (type === "location" && ("parent_id" in parsed || "kind" in parsed || "property_id" in parsed)) {
      const merged: Row = { ...before };
      for (const [k, v] of Object.entries(parsed)) if (v !== undefined) merged[k] = v;
      await checkLocation(tx, merged, id);
    }
    const diff: Record<string, [unknown, unknown]> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v === undefined) continue;
      const next = v ?? null;
      if (before[k] !== next) diff[k] = [before[k], next];
    }
    if (Object.keys(diff).length === 0) return before;
    const sets = Object.keys(diff);
    const params = sets.map((k) => toSql(diff[k]![1]));
    let sql = `UPDATE ${type} SET ${sets.map((k) => `${k} = ?`).join(", ")}`;
    if (meta.updatedAt) {
      sql += ", updated_at = ?";
      params.push(ctx.clock.nowIso());
    }
    await tx.execute(`${sql} WHERE id = ?`, [...params, id]);
    const undoBefore: Row = Object.fromEntries(sets.map((k) => [k, before[k] ?? null]));
    const undoAfter: Row = Object.fromEntries(sets.map((k) => [k, diff[k]![1]]));
    if (meta.updatedAt) undoBefore.updated_at = before.updated_at ?? null;
    recordUndo(tx, { kind: "update", table: type, key: { id }, before: undoBefore, after: undoAfter, label: rowLabel(before) });
    await writeAudit(c, type, id, "update", diff);
    const after = await mustGet(tx, type, id);
    await reindex(tx, type, after);
    await runHooks(c, type, after, "update", before);
    return after;
  });
}

async function setArchived(ctx: Ctx, type: EntityType, id: string, archived: boolean): Promise<Row> {
  if (!registry[type].archivable) throw new Error(`${type} kan ikke arkiveres`);
  return ctx.db.transaction(async (tx) => {
    const c = withDb(ctx, tx);
    const before = await mustGet(tx, type, id);
    if (Boolean(before.archived_at) === archived) return before;
    const value = archived ? ctx.clock.nowIso() : null;
    await tx.execute(`UPDATE ${type} SET archived_at = ? WHERE id = ?`, [value, id]);
    recordUndo(tx, {
      kind: "update",
      table: type,
      key: { id },
      before: { archived_at: before.archived_at ?? null },
      after: { archived_at: value },
      label: rowLabel(before),
    });
    await writeAudit(c, type, id, archived ? "archive" : "restore", {
      archived_at: [before.archived_at ?? null, value],
    });
    const after = await mustGet(tx, type, id);
    await reindex(tx, type, after);
    await runHooks(c, type, after, archived ? "archive" : "restore", before);
    return after;
  });
}

export const archiveEntity = (ctx: Ctx, type: EntityType, id: string) => setArchived(ctx, type, id, true);
export const restoreEntity = (ctx: Ctx, type: EntityType, id: string) => setArchived(ctx, type, id, false);

/** Archives several records of one type at once (all or none), e.g. the rows chosen in a table. Returns how many changed. */
export async function archiveEntities(ctx: Ctx, type: EntityType, ids: string[]): Promise<number> {
  if (!registry[type].archivable) throw new Error(`${type} kan ikke arkiveres`);
  return ctx.db.transaction(async (tx) => {
    const c = withDb(ctx, tx);
    let changed = 0;
    for (const id of new Set(ids)) {
      const before = await mustGet(tx, type, id);
      if (before.archived_at) continue;
      await setArchived(c, type, id, true);
      changed++;
    }
    return changed;
  });
}

/** Deletes a `deletable` child row by id (see deleteLink). */
export const deleteRow = (ctx: Ctx, type: EntityType, id: string) => deleteLink(ctx, type, { id });

/**
 * Physically deletes a link row (only link tables and drafts may be deleted, spec README).
 * Child rows marked `deletable` in the registry (ingredients, plan entries, shopping items)
 * are treated like links: they have no archived_at and are replaced as a whole.
 */
export async function deleteLink(ctx: Ctx, type: EntityType, key: Row): Promise<boolean> {
  const meta = registry[type];
  if (meta.pk.length === 1 && !meta.deletable) throw new Error(`${type} må ikke slettes; arkivér i stedet`);
  return ctx.db.transaction(async (tx) => {
    const where = meta.pk.map((k) => `${k} = ?`).join(" AND ");
    const params = meta.pk.map((k) => toSql(key[k]));
    const existing = await tx.select<Row>(`SELECT * FROM ${type} WHERE ${where}`, params);
    if (!existing[0]) return false;
    await recordDeletes(tx, type, where, params);
    await tx.execute(`DELETE FROM ${type} WHERE ${where}`, params);
    const diff: Record<string, [unknown, unknown]> = {};
    for (const [k, v] of Object.entries(existing[0])) diff[k] = [v, null];
    await writeAudit(withDb(ctx, tx), type, entityKey(type, existing[0]), "delete", diff);
    if (meta.search) await tx.execute("DELETE FROM search_index WHERE entity_type = ? AND entity_id = ?", [type, String(existing[0].id)]);
    return true;
  });
}
