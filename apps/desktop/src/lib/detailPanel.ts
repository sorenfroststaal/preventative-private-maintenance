/**
 * The detail panel to the right of a list (ønske 14.12.2026): which panel is open, and the last one
 * the user closed on each page, so *Detaljepanel* under Visning in the status bar can open it again.
 * Kept in memory for the session; a page is identified by its path (e.g. /forsikring).
 */
import { useSyncExternalStore } from "react";

interface OpenPanel {
  id: number;
  close(): void;
}

let open: OpenPanel[] = [];
const closed = new Map<string, string>();
let version = 0;
const listeners = new Set<() => void>();
const emit = () => {
  version++;
  for (const l of listeners) l();
};

/** Called by DetailPanel while it is shown; returns the function to call when it goes away. */
export function registerPanel(close: () => void): () => void {
  const entry = { id: version + Math.random(), close };
  open = [...open, entry];
  emit();
  return () => {
    open = open.filter((p) => p !== entry);
    emit();
  };
}

/** Remembers the address of a panel the user closed: the page path and its query (?id=…&tab=…). */
export function rememberClosed(path: string, search: string) {
  if (!search) return;
  closed.set(path, search);
  emit();
}

/** The query that reopens the last closed panel on `path`, or null. */
export const lastClosed = (path: string): string | null => closed.get(path) ?? null;

/** Closes the panel that is open (the last one shown). */
export function closeOpenPanel() {
  open[open.length - 1]?.close();
}

export function useDetailPanelState(): { open: boolean; version: number } {
  const v = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
  return { open: open.length > 0, version: v };
}
