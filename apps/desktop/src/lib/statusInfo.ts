import { useEffect, useSyncExternalStore, type ComponentType } from "react";

/**
 * A short text a page can show in the status bar while it is open (wish 13.12.2026: the
 * transaction list shows "Viser X af Y posteringer"). With a `menu`, clicking the text opens it
 * above the status bar (the list's settings). Only one page is open at a time.
 */
export interface StatusInfo {
  text: string;
  /** Title of the menu and its accessible name. */
  menuTitle?: string;
  /** Rendered in the menu; must be a stable reference (a module-level component). */
  menu?: ComponentType;
}

let current: StatusInfo | null = null;
const listeners = new Set<() => void>();

export function setStatusInfo(next: StatusInfo | string | null): void {
  const v = typeof next === "string" ? { text: next } : next;
  if (v?.text === current?.text && v?.menu === current?.menu && v?.menuTitle === current?.menuTitle) return;
  current = v;
  listeners.forEach((l) => l());
}

export function getStatusInfo(): StatusInfo | null {
  return current;
}

export function useStatusInfo(): StatusInfo | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getStatusInfo,
    getStatusInfo,
  );
}

/** Shows `info` in the status bar while the calling component is mounted. */
export function usePublishStatusInfo(info: StatusInfo | null): void {
  const text = info?.text;
  const menu = info?.menu;
  const menuTitle = info?.menuTitle;
  useEffect(() => {
    setStatusInfo(text === undefined ? null : { text, menu, menuTitle });
  }, [text, menu, menuTitle]);
  useEffect(() => () => setStatusInfo(null), []);
}

/** "Viser 5.000 af 12.345 posteringer" (or "Viser 120 posteringer" when everything is shown). */
export function transactionCountText(shown: number, total: number | undefined): string {
  const n = (v: number) => v.toLocaleString("da-DK");
  const noun = (v: number) => (v === 1 ? "postering" : "posteringer");
  if (total === undefined || total <= shown) return `Viser ${n(shown)} ${noun(shown)}`;
  return `Viser ${n(shown)} af ${n(total)} ${noun(total)}`;
}
