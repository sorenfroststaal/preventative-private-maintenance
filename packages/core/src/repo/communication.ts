/**
 * Kommunikation (migration 0020): cases with public and private bodies, several contacts per case, a log of
 * every letter, mail, call and meeting, and nested contacts (a caseworker under a municipality).
 * A case with private_user_id is only shown to that user, like private health data (spec 03).
 */
import type { DbAdapter, SqlValue } from "../db/adapter";
import { recordDeletes } from "../db/journal";
import type { Row } from "../domain/registry";
import type { CommCategory, CommStatus } from "../domain/schemas";
import { addDays } from "../recurrence/dates";
import { createEntity, deleteLink, mustGet, registerAfterWrite, reindex, updateEntity, ValidationError, type Ctx } from "./entities";

// ---------- Nested contacts ----------

export interface ContactNode extends Row {
  id: string;
  name: string;
  kind: string;
  parent_id: string | null;
  role: string | null;
  phone: string | null;
  email: string | null;
  /** "Aarhus Kommune › Jobcenter › Mette Hansen". */
  path: string;
  /** 0 for a top-level contact. */
  depth: number;
}

/**
 * Active contacts in tree order (each contact directly after its parent), with their path. A contact whose
 * parent is archived is shown at the top level, so it never disappears.
 */
export async function contactTree(db: DbAdapter): Promise<ContactNode[]> {
  const rows = await db.select<Row & { id: string; name: string; parent_id: string | null }>("SELECT * FROM contact WHERE archived_at IS NULL");
  const ids = new Set(rows.map((r) => r.id));
  const children = new Map<string | null, typeof rows>();
  for (const r of rows) {
    const parent = r.parent_id && ids.has(r.parent_id) ? r.parent_id : null;
    children.set(parent, [...(children.get(parent) ?? []), r]);
  }
  const out: ContactNode[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, path: string[], depth: number) => {
    const list = (children.get(parent) ?? []).sort((a, b) => a.name.localeCompare(b.name, "da"));
    for (const r of list) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      const p = [...path, r.name];
      out.push({ ...(r as unknown as ContactNode), parent_id: r.parent_id, path: p.join(" › "), depth });
      walk(r.id, p, depth + 1);
    }
  };
  walk(null, [], 0);
  // Rows in a cycle (only possible in a database edited by hand) are never reached from the top; list them flat.
  for (const r of rows) if (!seen.has(r.id)) out.push({ ...(r as unknown as ContactNode), path: r.name, depth: 0 });
  return out;
}

/** Dropdown options for contacts: the path as the label, in tree order. */
export async function contactOptions(db: DbAdapter): Promise<Row[]> {
  return (await contactTree(db)).map((c) => ({ ...c, name: c.path }));
}

/** The contact and everything under it (ids), e.g. to find every case with a municipality. */
export async function contactWithChildren(db: DbAdapter, id: string): Promise<string[]> {
  const rows = await db.select<{ id: string; parent_id: string | null }>("SELECT id, parent_id FROM contact");
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const r of rows) if (r.parent_id && out.has(r.parent_id) && !out.has(r.id)) {
      out.add(r.id);
      grew = true;
    }
  }
  return [...out];
}

// ---------- Cases ----------

export interface CaseRow extends Row {
  id: string;
  title: string;
  category: CommCategory;
  status: CommStatus;
  contact_id: string | null;
  /** The body's path, e.g. "Aarhus Kommune › Jobcenter". */
  organization: string | null;
  person_id: string | null;
  person: string | null;
  reference: string | null;
  opened_date: string;
  closed_date: string | null;
  next_date: string | null;
  next_action: string | null;
  private_user_id: string | null;
  notes: string | null;
  entries: number;
  last_entry_date: string | null;
  contacts: number;
  /** The body and every contact on the case, by path (for the Kontakter column and its filter). */
  contact_paths: string[];
  archived_at: string | null;
}

/** SQL condition: the case is visible to the user (cases private to someone else are left out). */
const visibleTo = (alias: string) => `(${alias}.private_user_id IS NULL OR ${alias}.private_user_id IS ?)`;

export interface CaseFilter {
  /** The logged-in user; cases private to another user are left out. */
  userId: string | null;
  status?: CommStatus | "active";
  category?: CommCategory;
  personId?: string;
  /** The case's body or any of the case's contacts is this contact or one under it. */
  contactId?: string;
  includeArchived?: boolean;
}

export async function listCases(db: DbAdapter, f: CaseFilter): Promise<CaseRow[]> {
  const where = [visibleTo("c")];
  const args: SqlValue[] = [f.userId];
  if (!f.includeArchived) where.push("c.archived_at IS NULL");
  if (f.status === "active") where.push("c.status != 'closed'");
  else if (f.status) {
    where.push("c.status = ?");
    args.push(f.status);
  }
  if (f.category) {
    where.push("c.category = ?");
    args.push(f.category);
  }
  if (f.personId) {
    where.push("c.person_id = ?");
    args.push(f.personId);
  }
  if (f.contactId) {
    const ids = await contactWithChildren(db, f.contactId);
    const marks = ids.map(() => "?").join(",");
    where.push(`(c.contact_id IN (${marks}) OR EXISTS (SELECT 1 FROM comm_case_contact cc WHERE cc.case_id = c.id AND cc.contact_id IN (${marks})))`);
    args.push(...ids, ...ids);
  }
  const rows = await db.select<CaseRow>(
    `SELECT c.*, p.name AS person,
            (SELECT count(*) FROM comm_entry e WHERE e.case_id = c.id) AS entries,
            (SELECT max(e.entry_date) FROM comm_entry e WHERE e.case_id = c.id) AS last_entry_date,
            (SELECT count(*) FROM comm_case_contact cc WHERE cc.case_id = c.id) AS contacts
       FROM comm_case c LEFT JOIN person p ON p.id = c.person_id
      WHERE ${where.join(" AND ")}
      ORDER BY c.status = 'closed', COALESCE(c.next_date, '9999') , COALESCE((SELECT max(e.entry_date) FROM comm_entry e WHERE e.case_id = c.id), c.opened_date) DESC`,
    args,
  );
  const paths = new Map((await contactTree(db)).map((c) => [c.id, c.path]));
  const linked = new Map<string, string[]>();
  for (const l of await db.select<{ case_id: string; contact_id: string }>("SELECT case_id, contact_id FROM comm_case_contact")) {
    const p = paths.get(l.contact_id);
    if (p) linked.set(l.case_id, [...(linked.get(l.case_id) ?? []), p]);
  }
  return rows.map((r) => {
    const organization = r.contact_id ? (paths.get(r.contact_id) ?? null) : null;
    const contact_paths = [...new Set([...(organization ? [organization] : []), ...(linked.get(r.id) ?? [])])].sort((a, b) => a.localeCompare(b, "da"));
    return { ...r, organization, contact_paths };
  });
}

/** One case, or null when it does not exist or is private to another user. */
export async function getCase(db: DbAdapter, id: string, userId: string | null): Promise<CaseRow | null> {
  const rows = await listCases(db, { userId, includeArchived: true });
  return rows.find((r) => r.id === id) ?? null;
}

async function assertVisible(ctx: Ctx, caseId: string): Promise<Row> {
  const c = await mustGet(ctx.db, "comm_case", caseId);
  if (c.private_user_id && c.private_user_id !== ctx.userId) throw new ValidationError([{ path: "case_id", message: "Sagen er privat for en anden bruger" }], "comm_case");
  return c;
}

export interface CaseInput {
  title: string;
  category?: CommCategory;
  status?: CommStatus;
  contact_id?: string | null;
  person_id?: string | null;
  reference?: string | null;
  opened_date: string;
  next_date?: string | null;
  next_action?: string | null;
  private_user_id?: string | null;
  notes?: string | null;
}

export async function createCase(ctx: Ctx, input: CaseInput): Promise<Row> {
  if (!input.title?.trim()) throw new ValidationError([{ path: "title", message: "Giv sagen en titel" }], "comm_case");
  return createEntity(ctx, "comm_case", { ...input, title: input.title.trim(), reference: input.reference?.trim() || null });
}

// ---------- Contacts on a case ----------

export interface CaseContactRow extends Row {
  case_id: string;
  contact_id: string;
  /** Role on the case, or the contact's own role. */
  role: string | null;
  name: string;
  path: string;
  phone: string | null;
  email: string | null;
  kind: string;
}

export async function caseContacts(db: DbAdapter, caseId: string): Promise<CaseContactRow[]> {
  const rows = await db.select<CaseContactRow & { contact_role: string | null }>(
    `SELECT cc.case_id, cc.contact_id, cc.role, c.role AS contact_role, c.name, c.phone, c.email, c.kind
       FROM comm_case_contact cc JOIN contact c ON c.id = cc.contact_id WHERE cc.case_id = ?`,
    [caseId],
  );
  const paths = new Map((await contactTree(db)).map((c) => [c.id, c.path]));
  return rows
    .map(({ contact_role, ...r }) => ({ ...r, role: r.role ?? contact_role, path: paths.get(r.contact_id) ?? r.name }))
    .sort((a, b) => a.path.localeCompare(b.path, "da"));
}

/** Adds a contact to a case, or changes its role when it is already there. */
export async function addCaseContact(ctx: Ctx, caseId: string, contactId: string, role?: string | null): Promise<void> {
  await assertVisible(ctx, caseId);
  const r = role?.trim() || null;
  const existing = await ctx.db.select<Row>("SELECT * FROM comm_case_contact WHERE case_id = ? AND contact_id = ?", [caseId, contactId]);
  await ctx.db.transaction(async (tx) => {
    const c = { ...ctx, db: tx };
    if (existing[0]) {
      if ((existing[0].role ?? null) === r) return;
      await deleteLink(c, "comm_case_contact", { case_id: caseId, contact_id: contactId });
    }
    await createEntity(c, "comm_case_contact", { case_id: caseId, contact_id: contactId, role: r });
    await reindex(tx, "comm_case", await mustGet(tx, "comm_case", caseId));
  });
}

export async function removeCaseContact(ctx: Ctx, caseId: string, contactId: string): Promise<boolean> {
  await assertVisible(ctx, caseId);
  return ctx.db.transaction(async (tx) => {
    const done = await deleteLink({ ...ctx, db: tx }, "comm_case_contact", { case_id: caseId, contact_id: contactId });
    await reindex(tx, "comm_case", await mustGet(tx, "comm_case", caseId));
    return done;
  });
}

// ---------- The log ----------

export interface EntryInput {
  case_id: string;
  entry_date: string;
  direction?: "in" | "out" | "note";
  channel?: "email" | "letter" | "digital_post" | "phone" | "meeting" | "sms" | "portal" | "other";
  contact_id?: string | null;
  subject: string;
  summary?: string | null;
}

export interface EntryRow extends Row {
  id: string;
  case_id: string;
  entry_date: string;
  direction: "in" | "out" | "note";
  channel: string;
  contact_id: string | null;
  contact: string | null;
  subject: string;
  summary: string | null;
  documents: number;
}

export async function createEntry(ctx: Ctx, input: EntryInput, opts: { waitForReply?: boolean } = {}): Promise<Row> {
  const c = await assertVisible(ctx, input.case_id);
  if (!input.subject?.trim()) throw new ValidationError([{ path: "subject", message: "Skriv et emne" }], "comm_entry");
  return ctx.db.transaction(async (tx) => {
    const t = { ...ctx, db: tx };
    const row = await createEntity(t, "comm_entry", { ...input, subject: input.subject.trim() });
    if (opts.waitForReply) await markWaiting(t, String(c.id));
    return row;
  });
}

/** Sending something and waiting for a reply puts an open case on "Afventer svar". */
export async function markWaiting(ctx: Ctx, caseId: string): Promise<void> {
  const c = await assertVisible(ctx, caseId);
  if (c.status === "open") await updateEntity(ctx, "comm_case", caseId, { status: "waiting" });
}

export async function listEntries(db: DbAdapter, caseId: string): Promise<EntryRow[]> {
  const rows = await db.select<EntryRow>(
    `SELECT e.*, (SELECT count(*) FROM document_link d WHERE d.target_type = 'comm_entry' AND d.target_id = e.id) AS documents
       FROM comm_entry e WHERE e.case_id = ? ORDER BY e.entry_date DESC, e.created_at DESC`,
    [caseId],
  );
  const paths = new Map((await contactTree(db)).map((c) => [c.id, c.path]));
  return rows.map((r) => ({ ...r, contact: r.contact_id ? (paths.get(r.contact_id) ?? null) : null }));
}

export async function deleteEntry(ctx: Ctx, id: string): Promise<boolean> {
  const e = await mustGet(ctx.db, "comm_entry", id);
  await assertVisible(ctx, String(e.case_id));
  return ctx.db.transaction(async (tx) => {
    await recordDeletes(tx, "document_link", "target_type = 'comm_entry' AND target_id = ?", [id]);
    await tx.execute("DELETE FROM document_link WHERE target_type = 'comm_entry' AND target_id = ?", [id]);
    return deleteLink({ ...ctx, db: tx }, "comm_entry", { id });
  });
}

// ---------- Overblik ----------

export interface CommOverview {
  /** Active cases with a deadline in the past or within `days` days, soonest first. */
  due: CaseRow[];
  /** Cases waiting for a reply. */
  waiting: CaseRow[];
  active: number;
}

export async function commOverview(db: DbAdapter, o: { today: string; userId: string | null; days?: number }): Promise<CommOverview> {
  const active = await listCases(db, { userId: o.userId, status: "active" });
  const until = addDays(o.today, o.days ?? 14);
  return {
    due: active.filter((c) => c.next_date && c.next_date <= until).sort((a, b) => a.next_date!.localeCompare(b.next_date!)),
    waiting: active.filter((c) => c.status === "waiting" && !(c.next_date && c.next_date <= until)),
    active: active.length,
  };
}

// ---------- Rules ----------

let registered = false;

/** Contacts can not be nested under themselves; closing a case sets its closing date; privacy is reindexed. */
export function registerCommunicationRules(): void {
  if (registered) return;
  registered = true;

  registerAfterWrite("contact", async (ctx, row, action, before) => {
    if (action !== "create" && action !== "update") return;
    if (!row.parent_id || (before && before.parent_id === row.parent_id)) return;
    const seen = new Set<string>([String(row.id)]);
    let p: string | null = String(row.parent_id);
    while (p) {
      if (seen.has(p)) throw new ValidationError([{ path: "parent_id", message: "En kontakt kan ikke ligge under sig selv" }], "contact");
      seen.add(p);
      const r: { parent_id: string | null }[] = await ctx.db.select<{ parent_id: string | null }>("SELECT parent_id FROM contact WHERE id = ?", [p]);
      p = r[0]?.parent_id ?? null;
    }
    // The children's search text holds the parent's name; a moved contact keeps its own.
  });

  // A reply (an entry received) moves a case waiting for one back to open.
  registerAfterWrite("comm_entry", async (ctx, row, action) => {
    if (action !== "create" || row.direction !== "in") return;
    const c = await mustGet(ctx.db, "comm_case", String(row.case_id));
    if (c.status === "waiting") await updateEntity(ctx, "comm_case", String(c.id), { status: "open" });
  });

  registerAfterWrite("comm_case", async (ctx, row, action, before) => {
    if (row.status === "closed" && !row.closed_date && (action === "create" || action === "update")) {
      await updateEntity(ctx, "comm_case", String(row.id), { closed_date: ctx.clock.today() });
    }
    // Private or shared: the case's entries enter or leave the search index with it.
    if (action === "update" && before && before.private_user_id !== row.private_user_id) {
      for (const e of await ctx.db.select<Row>("SELECT * FROM comm_entry WHERE case_id = ?", [String(row.id)])) await reindex(ctx.db, "comm_entry", e);
    }
  });
}
