/**
 * Undo of deletions (Ctrl+Z). One undo journal per open archive and user; every save made
 * through a React Query mutation is one user action, so a deletion and its side effects are
 * undone together. The logic itself lives in core (UndoJournal, undoLast).
 */
import { UndoJournal, type DbAdapter } from "@ppm/core";

const journals = new WeakMap<DbAdapter, Map<string, UndoJournal>>();
let active: UndoJournal | null = null;

/** The journal for this archive and user; it becomes the one Ctrl+Z works on. */
export function journalFor(db: DbAdapter, userId: string): UndoJournal {
  let byUser = journals.get(db);
  if (!byUser) {
    byUser = new Map();
    journals.set(db, byUser);
  }
  let j = byUser.get(userId);
  if (!j) {
    j = new UndoJournal();
    byUser.set(userId, j);
  }
  active = j;
  return j;
}

export const activeJournal = (): UndoJournal | null => active;

const open = new Map<number, UndoJournal>();

/** Called when a mutation starts. */
export function beginUserAction(mutationId: number): void {
  if (!active || open.has(mutationId)) return;
  open.set(mutationId, active);
  active.begin();
}

/** Called when a mutation has finished (after its own onSuccess). */
export function endUserAction(mutationId: number): void {
  const j = open.get(mutationId);
  if (!j) return;
  open.delete(mutationId);
  j.end();
}
