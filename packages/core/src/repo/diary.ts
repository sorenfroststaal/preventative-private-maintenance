/**
 * Dagbog (schemaVersion 34): entries with date, title and text, private to the writer or visible to all
 * local users, linked to persons, things, cases …, with pictures and attachments via document_link.
 */
import type { DbAdapter, SqlValue } from "../db/adapter";
import type { Row } from "../domain/registry";
import { archiveEntity, createEntity, deleteLink, mustGet, updateEntity, ValidationError, withDb, type Ctx } from "./entities";

export const DIARY_TARGET_TYPES = ["person", "item", "building_part", "vehicle", "property", "pet", "comm_case", "policy", "work_order"] as const;
export type DiaryTargetType = (typeof DIARY_TARGET_TYPES)[number];

export const DIARY_TARGET_LABELS: Record<DiaryTargetType, string> = {
  person: "Person",
  item: "Genstand",
  building_part: "Bygningsdel",
  vehicle: "Bil",
  property: "Bolig",
  pet: "Husdyr",
  comm_case: "Sag",
  policy: "Police",
  work_order: "Arbejdsordre",
};

const NAME_COL: Record<DiaryTargetType, string> = {
  person: "name",
  item: "name",
  building_part: "name",
  vehicle: "name",
  property: "name",
  pet: "name",
  comm_case: "title",
  policy: "title",
  work_order: "title",
};

export interface DiaryTarget {
  type: DiaryTargetType;
  id: string;
}

export interface DiaryLink extends DiaryTarget {
  label: string;
  type_label: string;
}

export interface DiaryEntryRow {
  id: string;
  entry_date: string;
  title: string;
  body: string | null;
  private_user_id: string | null;
  author_user_id: string | null;
  author: string | null;
  links: DiaryLink[];
  /** Pictures and attachments on the entry. */
  documents: number;
  /** The first picture, for a thumbnail. */
  photo_id: string | null;
}

export interface DiaryInput {
  entry_date: string;
  title: string;
  body?: string | null;
  /** Only the writer sees it. */
  private?: boolean;
  targets?: DiaryTarget[];
}

const isTarget = (t: string): t is DiaryTargetType => (DIARY_TARGET_TYPES as readonly string[]).includes(t);

/** Whether the user may see (and change) the entry. */
const visible = (e: Row, userId: string | null) => !e.private_user_id || e.private_user_id === userId;

async function mustSee(ctx: Ctx, id: string): Promise<Row> {
  const e = await mustGet(ctx.db, "diary_entry", id);
  if (!visible(e, ctx.userId)) throw new ValidationError([{ path: "id", message: "Indlægget er privat for en anden bruger" }], "diary_entry");
  return e;
}

async function writeLinks(ctx: Ctx, entryId: string, targets: DiaryTarget[]): Promise<void> {
  const want = new Map<string, DiaryTarget>();
  for (const t of targets) {
    if (!isTarget(t.type)) throw new ValidationError([{ path: "targets", message: "Indlægget kan ikke kobles til den slags post" }], "diary_link");
    want.set(`${t.type}:${t.id}`, t);
  }
  const have = await ctx.db.select<{ target_type: DiaryTargetType; target_id: string }>("SELECT target_type, target_id FROM diary_link WHERE entry_id = ?", [entryId]);
  for (const h of have) {
    if (!want.delete(`${h.target_type}:${h.target_id}`)) await deleteLink(ctx, "diary_link", { entry_id: entryId, target_type: h.target_type, target_id: h.target_id });
  }
  for (const t of want.values()) {
    await mustGet(ctx.db, t.type, t.id);
    await createEntity(ctx, "diary_link", { entry_id: entryId, target_type: t.type, target_id: t.id });
  }
}

export async function createDiaryEntry(ctx: Ctx, input: DiaryInput): Promise<Row> {
  if (!input.title?.trim()) throw new ValidationError([{ path: "title", message: "Giv indlægget en titel" }], "diary_entry");
  if (input.private && !ctx.userId) throw new ValidationError([{ path: "private", message: "Log på for at skrive et privat indlæg" }], "diary_entry");
  return ctx.db.transaction(async (tx) => {
    const c = withDb(ctx, tx);
    const e = await createEntity(c, "diary_entry", {
      entry_date: input.entry_date,
      title: input.title.trim(),
      body: input.body?.trim() || null,
      private_user_id: input.private ? ctx.userId : null,
      author_user_id: ctx.userId,
    });
    await writeLinks(c, String(e.id), input.targets ?? []);
    return e;
  });
}

/** Changes an entry the user may see; `targets` replaces the links when given. */
export async function updateDiaryEntry(ctx: Ctx, id: string, input: Partial<DiaryInput>): Promise<Row> {
  const before = await mustSee(ctx, id);
  if (input.title !== undefined && !input.title.trim()) throw new ValidationError([{ path: "title", message: "Giv indlægget en titel" }], "diary_entry");
  return ctx.db.transaction(async (tx) => {
    const c = withDb(ctx, tx);
    const changes: Record<string, unknown> = {};
    if (input.entry_date !== undefined) changes.entry_date = input.entry_date;
    if (input.title !== undefined) changes.title = input.title.trim();
    if (input.body !== undefined) changes.body = input.body?.trim() || null;
    // Only the writer (or anyone, for an entry nobody owns) can change who sees it.
    if (input.private !== undefined) {
      if (before.author_user_id && before.author_user_id !== ctx.userId) {
        throw new ValidationError([{ path: "private", message: "Kun den, der skrev indlægget, kan gøre det privat eller fælles" }], "diary_entry");
      }
      changes.private_user_id = input.private ? ctx.userId : null;
    }
    const e = Object.keys(changes).length ? await updateEntity(c, "diary_entry", id, changes as never) : before;
    if (input.targets) await writeLinks(c, id, input.targets);
    return e;
  });
}

export interface DiaryFilter {
  userId: string | null;
  /** Only entries linked to this target. */
  target?: DiaryTarget;
  q?: string;
  includeArchived?: boolean;
  limit?: number;
}

/** Entries the user may see, newest first, with their links. */
export async function listDiary(db: DbAdapter, f: DiaryFilter): Promise<DiaryEntryRow[]> {
  const where = ["(e.private_user_id IS NULL OR e.private_user_id IS ?)"];
  const args: SqlValue[] = [f.userId];
  if (!f.includeArchived) where.push("e.archived_at IS NULL");
  if (f.target) {
    where.push("EXISTS (SELECT 1 FROM diary_link l WHERE l.entry_id = e.id AND l.target_type = ? AND l.target_id = ?)");
    args.push(f.target.type, f.target.id);
  }
  if (f.q?.trim()) {
    where.push("(e.title LIKE ? OR e.body LIKE ?)");
    const like = `%${f.q.trim()}%`;
    args.push(like, like);
  }
  const rows = await db.select<Omit<DiaryEntryRow, "links">>(
    `SELECT e.id, e.entry_date, e.title, e.body, e.private_user_id, e.author_user_id, u.name AS author,
            (SELECT count(*) FROM document_link d WHERE d.target_type = 'diary_entry' AND d.target_id = e.id) AS documents,
            (SELECT d.document_id FROM document_link d JOIN document doc ON doc.id = d.document_id
              WHERE d.target_type = 'diary_entry' AND d.target_id = e.id AND doc.mime LIKE 'image/%' LIMIT 1) AS photo_id
       FROM diary_entry e LEFT JOIN app_user u ON u.id = e.author_user_id
      WHERE ${where.join(" AND ")}
      ORDER BY e.entry_date DESC, e.created_at DESC, e.rowid DESC
      ${f.limit ? `LIMIT ${Math.max(1, Math.floor(f.limit))}` : ""}`,
    args,
  );
  const out: DiaryEntryRow[] = [];
  for (const r of rows) out.push({ ...r, links: await diaryLinks(db, r.id) });
  return out;
}

export async function getDiaryEntry(db: DbAdapter, id: string, userId: string | null): Promise<DiaryEntryRow | null> {
  return (await listDiary(db, { userId, includeArchived: true })).find((e) => e.id === id) ?? null;
}

export async function diaryLinks(db: DbAdapter, entryId: string): Promise<DiaryLink[]> {
  const rows = await db.select<{ target_type: string; target_id: string }>("SELECT target_type, target_id FROM diary_link WHERE entry_id = ?", [entryId]);
  const out: DiaryLink[] = [];
  for (const r of rows) {
    if (!isTarget(r.target_type)) continue;
    const [n] = await db.select<{ v: string | null }>(`SELECT ${NAME_COL[r.target_type]} AS v FROM ${r.target_type} WHERE id = ?`, [r.target_id]);
    out.push({ type: r.target_type, id: r.target_id, label: n?.v ?? "(slettet)", type_label: DIARY_TARGET_LABELS[r.target_type] });
  }
  return out.sort((a, b) => a.type_label.localeCompare(b.type_label, "da") || a.label.localeCompare(b.label, "da"));
}

/** Archives an entry the user may see (entries are not deleted). */
export async function archiveDiaryEntry(ctx: Ctx, id: string): Promise<void> {
  await mustSee(ctx, id);
  await archiveEntity(ctx, "diary_entry", id);
}

/** The name of a target, for a link that was just chosen. */
export async function diaryTargetLabel(db: DbAdapter, type: DiaryTargetType, id: string): Promise<string> {
  if (!isTarget(type)) return "";
  const [n] = await db.select<{ v: string | null }>(`SELECT ${NAME_COL[type]} AS v FROM ${type} WHERE id = ?`, [id]);
  return n?.v ?? "";
}
