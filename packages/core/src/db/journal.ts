/**
 * Undo journal (Ctrl+Z after a deletion). Writes made through a journaled adapter record
 * row-level changes (insert, update, delete) so that one user action can be reversed as a
 * whole, including links, cascaded child rows and side effects such as detached tasks.
 *
 * Recording is opt-in: only the desktop UI wraps its write adapter, and only while a user
 * action is open (begin/end). Changes inside a transaction are kept in a buffer that is
 * dropped if the transaction rolls back. Undo itself runs on the unwrapped adapter.
 */
import type { DbAdapter, SqlValue } from "./adapter";

type Values = Record<string, unknown>;

export type UndoOp =
  /** A row was inserted; undo deletes it. */
  | { kind: "insert"; table: string; key: Values }
  /** Columns changed; undo writes `before` back. `label` names the row (for messages). */
  | { kind: "update"; table: string; key: Values; before: Values; after: Values; label?: string | null }
  /** A row was deleted; undo inserts it again. */
  | { kind: "delete"; table: string; row: Values }
  /** Marks the action as undoable with a message, for deletions stored as updates (e.g. settings). */
  | { kind: "mark"; label: string };

export interface UndoGroup {
  id: number;
  at: number;
  ops: UndoOp[];
}

const RECORD: unique symbol = Symbol.for("ppm.undo.record");
const RECORDING: unique symbol = Symbol.for("ppm.undo.recording");
const INNER: unique symbol = Symbol.for("ppm.undo.inner");

interface Journaled {
  [RECORD]: (op: UndoOp) => void;
  [RECORDING]: () => boolean;
  [INNER]: DbAdapter;
}

const asJournaled = (db: DbAdapter) => db as DbAdapter & Partial<Journaled>;

/** True when writes through `db` are being journaled right now (lets callers skip snapshot reads). */
export function isRecording(db: DbAdapter): boolean {
  return asJournaled(db)[RECORDING]?.() ?? false;
}

/** Records a change if `db` is journaled; a no-op otherwise. */
export function recordUndo(db: DbAdapter, op: UndoOp): void {
  asJournaled(db)[RECORD]?.(op);
}

/** The adapter below any journal wrapper. */
export function unwrapJournal(db: DbAdapter): DbAdapter {
  return asJournaled(db)[INNER] ?? db;
}

interface CascadeRef {
  child: string;
  from: string;
  to: string;
}
const cascadeCache = new Map<string, CascadeRef[]>();

async function cascadeRefs(db: DbAdapter, table: string): Promise<CascadeRef[]> {
  const hit = cascadeCache.get(table);
  if (hit) return hit;
  const rows = await db.select<{ child: string; from: string; to: string | null }>(
    `SELECT m.name AS child, p."from" AS "from", p."to" AS "to"
       FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) p
      WHERE m.type = 'table' AND p."table" = ? AND upper(p.on_delete) = 'CASCADE' AND p.seq = 0`,
    [table],
  );
  const refs = rows.map((r) => ({ child: r.child, from: r.from, to: r.to ?? "id" }));
  cascadeCache.set(table, refs);
  return refs;
}

async function recordRowDelete(db: DbAdapter, table: string, row: Values, depth = 0): Promise<void> {
  // Child rows removed by ON DELETE CASCADE are recorded first, so undo inserts the parent before them.
  if (depth < 10) {
    for (const ref of await cascadeRefs(db, table)) {
      const kids = await db.select<Values>(`SELECT * FROM ${ref.child} WHERE ${ref.from} = ?`, [row[ref.to] as SqlValue]);
      for (const k of kids) await recordRowDelete(db, ref.child, k, depth + 1);
    }
  }
  recordUndo(db, { kind: "delete", table, row });
}

/**
 * Call right before `DELETE FROM table WHERE where`: records the rows (and their cascaded
 * children) so undo can put them back. Does nothing when `db` is not recording.
 */
export async function recordDeletes(db: DbAdapter, table: string, where: string, params: SqlValue[]): Promise<void> {
  if (!isRecording(db)) return;
  const rows = await db.select<Values>(`SELECT * FROM ${table} WHERE ${where}`, params);
  for (const r of rows) await recordRowDelete(db, table, r);
}

type Listener = (group: UndoGroup | null) => void;

/** True when undoing the ops would bring back something the user deleted or archived. */
export function isDestructive(ops: UndoOp[]): boolean {
  return ops.some(
    (o) =>
      o.kind === "delete" ||
      o.kind === "mark" ||
      (o.kind === "update" && ((o.after.archived_at && !o.before.archived_at) || (o.after.status === "archived" && o.before.status !== "archived"))),
  );
}

/**
 * Keeps the undo stack for one archive and user. Only actions that deleted or archived
 * something are kept; other actions are not undoable (and are not needed for undo).
 */
export class UndoJournal {
  private depth = 0;
  private open: UndoOp[] = [];
  private stack: UndoGroup[] = [];
  private nextId = 1;
  private readonly listeners = new Set<Listener>();
  private wrapped = new WeakMap<DbAdapter, DbAdapter>();

  constructor(private readonly max = 20) {}

  /** A write adapter that records into this journal. The same wrapper is returned for the same db. */
  wrap(db: DbAdapter): DbAdapter {
    let w = this.wrapped.get(db);
    if (!w) {
      w = new JournaledDb(db, this);
      this.wrapped.set(db, w);
    }
    return w;
  }

  get recording(): boolean {
    return this.depth > 0;
  }

  /** Starts a user action. Overlapping actions are merged into one undo step. */
  begin(): void {
    if (this.depth++ === 0) this.open = [];
  }

  /** Ends a user action; if it deleted or archived something it becomes the newest undo step. */
  end(): void {
    if (this.depth === 0) return;
    if (--this.depth > 0) return;
    const ops = this.open;
    this.open = [];
    if (!isDestructive(ops)) return;
    const group: UndoGroup = { id: this.nextId++, at: Date.now(), ops };
    this.stack.push(group);
    if (this.stack.length > this.max) this.stack.shift();
    this.emit(group);
  }

  /** @internal Called by the journaled adapter with committed changes. */
  push(ops: UndoOp[]): void {
    if (this.depth > 0) this.open.push(...ops);
  }

  peek(): UndoGroup | null {
    return this.stack[this.stack.length - 1] ?? null;
  }

  /** Removes and returns the newest undo step. */
  pop(): UndoGroup | null {
    const g = this.stack.pop() ?? null;
    if (g) this.emit(null);
    return g;
  }

  clear(): void {
    this.stack = [];
    this.emit(null);
  }

  /** Notified with the new step when one is added, and with null when the stack changes otherwise. */
  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private emit(g: UndoGroup | null) {
    for (const l of this.listeners) l(g);
  }
}

class JournaledDb implements DbAdapter, Journaled {
  readonly [INNER]: DbAdapter;
  constructor(
    inner: DbAdapter,
    private readonly journal: UndoJournal,
  ) {
    this[INNER] = inner;
  }
  [RECORD] = (op: UndoOp) => this.journal.push([op]);
  [RECORDING] = () => this.journal.recording;
  select<T = Record<string, unknown>>(sql: string, params?: SqlValue[]) {
    return this[INNER].select<T>(sql, params);
  }
  execute(sql: string, params?: SqlValue[]) {
    return this[INNER].execute(sql, params);
  }
  executeScript(sql: string) {
    return this[INNER].executeScript(sql);
  }
  async transaction<T>(fn: (tx: DbAdapter) => Promise<T>): Promise<T> {
    const buffer: UndoOp[] = [];
    const result = await this[INNER].transaction((tx) => fn(new JournaledTx(tx, buffer, this.journal)));
    // Only committed changes reach the journal.
    this.journal.push(buffer);
    return result;
  }
}

class JournaledTx implements DbAdapter, Journaled {
  readonly [INNER]: DbAdapter;
  constructor(
    inner: DbAdapter,
    private readonly buffer: UndoOp[],
    private readonly journal: UndoJournal,
  ) {
    this[INNER] = inner;
  }
  [RECORD] = (op: UndoOp) => {
    this.buffer.push(op);
  };
  [RECORDING] = () => this.journal.recording;
  select<T = Record<string, unknown>>(sql: string, params?: SqlValue[]) {
    return this[INNER].select<T>(sql, params);
  }
  execute(sql: string, params?: SqlValue[]) {
    return this[INNER].execute(sql, params);
  }
  executeScript(sql: string) {
    return this[INNER].executeScript(sql);
  }
  transaction<T>(fn: (tx: DbAdapter) => Promise<T>): Promise<T> {
    return this[INNER].transaction(() => fn(this));
  }
}
