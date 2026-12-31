/**
 * Undo of the newest deletion (Ctrl+Z in the app). The changes are recorded by the undo
 * journal (db/journal.ts); this module reverses one recorded user action in a single
 * transaction, restores the search index and audits what was put back.
 */
import type { DbAdapter, SqlValue } from "../db/adapter";
import { unwrapJournal, type UndoGroup, type UndoJournal, type UndoOp } from "../db/journal";
import { registry, type Row } from "../domain/registry";
import type { EntityType } from "../domain/schemas";
import { reindex, rowLabel, withDb, writeAudit, type Ctx } from "./entities";

export { UndoJournal, isDestructive, type UndoGroup, type UndoOp } from "../db/journal";

type Values = Record<string, unknown>;

const sqlValue = (v: unknown): SqlValue => (v === undefined ? null : (v as SqlValue));
const whereOf = (key: Values) => Object.keys(key).map((k) => `${k} = ?`).join(" AND ");
const keyParams = (key: Values) => Object.values(key).map(sqlValue);
const keyText = (key: Values) => Object.values(key).map(String).join(":");

function keyOfRow(table: string, row: Values): Values {
  const meta = registry[table as EntityType];
  const cols = meta ? meta.pk : table === "setting" ? ["key"] : ["id"];
  return Object.fromEntries(cols.map((c) => [c, row[c]]));
}

const LINK_LABELS: Record<string, string> = {
  document_link: "Bilaget er fjernet",
  person_link: "Personen er fjernet",
  policy_coverage: "Dækningen er fjernet",
  event_person: "Personen er fjernet fra eventet",
  comm_case_contact: "Kontakten er fjernet fra sagen",
};

/** A Danish message for an undo step, e.g. `"Printer" er slettet`. */
export function undoLabel(group: Pick<UndoGroup, "ops">): string {
  const ops = group.ops;
  const mark = ops.find((o) => o.kind === "mark");
  if (mark?.kind === "mark") return mark.label;
  type Main = { verb: string; name: string | null };
  const main: Main[] = [];
  const links: string[] = [];
  for (const o of ops) {
    if (o.kind === "delete") {
      const meta = registry[o.table as EntityType];
      if (!meta || meta.pk.length > 1) links.push(o.table);
      else main.push({ verb: "slettet", name: rowLabel(o.row as Row) });
    } else if (o.kind === "update") {
      if (o.after.archived_at && !o.before.archived_at) main.push({ verb: "arkiveret", name: o.label ?? null });
      else if (o.after.status === "archived" && o.before.status !== "archived" && !ops.some((x) => x.kind === "delete")) {
        main.push({ verb: "arkiveret", name: o.label ?? null });
      }
    }
  }
  if (main.length) {
    // Deletions are recorded children first, archiving parent first: name the parent.
    const first = main[0]!.verb === "slettet" ? main[main.length - 1]! : main[0]!;
    const what = first.name ? `"${first.name}"` : "Posten";
    const more = main.length > 1 ? ` og ${main.length - 1} til` : "";
    return `${what}${more} er ${first.verb}`;
  }
  if (links.length) return LINK_LABELS[links[0]!] ?? "Koblingen er fjernet";
  return "Sletningen";
}

async function reindexTouched(tx: DbAdapter, touched: Map<string, Set<string>>) {
  for (const [table, ids] of touched) {
    const meta = registry[table as EntityType];
    if (!meta?.search) continue;
    for (const id of ids) {
      const [row] = await tx.select<Row>(`SELECT * FROM ${table} WHERE id = ?`, [id]);
      if (row) await reindex(tx, table as EntityType, row);
      else await tx.execute("DELETE FROM search_index WHERE entity_type = ? AND entity_id = ?", [table, id]);
    }
  }
}

async function reverse(ctx: Ctx, tx: DbAdapter, op: UndoOp, touched: Map<string, Set<string>>) {
  const c = withDb(ctx, tx);
  const touch = (table: string, key: Values) => {
    if (typeof key.id !== "string") return;
    if (!touched.has(table)) touched.set(table, new Set());
    touched.get(table)!.add(key.id);
  };
  switch (op.kind) {
    case "mark":
      return;
    case "insert": {
      const [row] = await tx.select<Values>(`SELECT * FROM ${op.table} WHERE ${whereOf(op.key)}`, keyParams(op.key));
      if (!row) return;
      await tx.execute(`DELETE FROM ${op.table} WHERE ${whereOf(op.key)}`, keyParams(op.key));
      touch(op.table, op.key);
      await writeAudit(c, op.table, keyText(op.key), "delete", Object.fromEntries(Object.entries(row).map(([k, v]) => [k, [v, null] as [unknown, unknown]])));
      return;
    }
    case "update": {
      const cols = Object.keys(op.before);
      if (!cols.length) return;
      const { rowsAffected } = await tx.execute(
        `UPDATE ${op.table} SET ${cols.map((k) => `${k} = ?`).join(", ")} WHERE ${whereOf(op.key)}`,
        [...cols.map((k) => sqlValue(op.before[k])), ...keyParams(op.key)],
      );
      if (!rowsAffected) return;
      touch(op.table, op.key);
      const restored = "archived_at" in op.after && op.after.archived_at && !op.before.archived_at;
      const diff = Object.fromEntries(cols.filter((k) => k !== "updated_at").map((k) => [k, [op.after[k] ?? null, op.before[k] ?? null] as [unknown, unknown]]));
      await writeAudit(c, op.table, keyText(op.key), restored ? "restore" : "update", diff);
      return;
    }
    case "delete": {
      const key = keyOfRow(op.table, op.row);
      const exists = await tx.select(`SELECT 1 FROM ${op.table} WHERE ${whereOf(key)}`, keyParams(key));
      if (exists.length) return;
      const cols = Object.keys(op.row);
      await tx.execute(
        `INSERT INTO ${op.table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
        cols.map((k) => sqlValue(op.row[k])),
      );
      touch(op.table, key);
      const diff = Object.fromEntries(cols.filter((k) => op.row[k] !== null).map((k) => [k, [null, op.row[k]] as [unknown, unknown]]));
      await writeAudit(c, op.table, keyText(key), "create", diff);
      return;
    }
  }
}

/** Reverses the ops of one undo step (newest change first) in one transaction. */
export async function applyUndo(ctx: Ctx, group: Pick<UndoGroup, "ops">): Promise<void> {
  const db = unwrapJournal(ctx.db);
  await db.transaction(async (tx) => {
    const touched = new Map<string, Set<string>>();
    for (const op of [...group.ops].reverse()) await reverse(ctx, tx, op, touched);
    await reindexTouched(tx, touched);
  });
}

/**
 * Undoes the newest deletion in `journal`. Returns its message, or null when there is
 * nothing to undo. If the undo fails, nothing is changed and the step is dropped.
 */
export async function undoLast(journal: UndoJournal, ctx: Ctx): Promise<string | null> {
  const group = journal.pop();
  if (!group) return null;
  await applyUndo(ctx, group);
  return undoLabel(group);
}
