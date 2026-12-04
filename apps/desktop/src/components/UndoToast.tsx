import { undoLabel, undoLast } from "@ppm/core";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { errorText, useSession } from "../app/session";
import { journalFor } from "../app/undo";
import { useToast } from "../layout/Shell";
import { isMac } from "../platform/os";

const SHOW_MS = 10_000;
const NOT_TEXT = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"]);

/** True for fields where Ctrl+Z belongs to the field's own text undo. */
export function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) return !NOT_TEXT.has(target.type);
  return false;
}

/**
 * After a deletion: a message with "Fortryd". Ctrl+Z (Cmd+Z) undoes the newest deletion anywhere
 * in the program, except while typing in a text field, where the field's own undo is kept.
 */
export function UndoToast() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const journal = useMemo(() => journalFor(session.archive.db, session.user.id), [session.archive.db, session.user.id]);
  const [shown, setShown] = useState<{ id: number; text: string } | null>(null);
  const busy = useRef(false);

  useEffect(
    () =>
      journal.subscribe((g) => {
        if (g) setShown({ id: g.id, text: undoLabel(g) });
        else setShown((s) => (s && journal.peek()?.id === s.id ? s : null));
      }),
    [journal],
  );

  useEffect(() => {
    if (!shown) return;
    const t = setTimeout(() => setShown(null), SHOW_MS);
    return () => clearTimeout(t);
  }, [shown]);

  const undo = useCallback(async () => {
    if (busy.current || session.archive.readOnly) return;
    busy.current = true;
    try {
      const label = await undoLast(journal, session.ctx());
      if (label === null) {
        toast("Der er ikke noget slettet at fortryde.");
        return;
      }
      setShown(null);
      await qc.invalidateQueries();
      toast(`Fortrudt: ${label}`);
    } catch (e) {
      toast(`Kunne ikke fortryde: ${errorText(e)}`, "error");
    } finally {
      busy.current = false;
    }
  }, [journal, qc, session, toast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z") return;
      if (e.defaultPrevented || isTextField(e.target)) return;
      e.preventDefault();
      void undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo]);

  if (!shown) return null;
  return (
    <div className="toast info undo-toast" role="status">
      <span>{shown.text}.</span>
      <button className="link" onClick={() => void undo()}>
        Fortryd
      </button>
      <kbd>{isMac() ? "⌘Z" : "Ctrl+Z"}</kbd>
    </div>
  );
}
