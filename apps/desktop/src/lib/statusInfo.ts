import { useEffect, useSyncExternalStore } from "react";

/**
 * A short text a page can show in the status bar while it is open (wish 13.12.2026: the
 * transaction list shows "Viser X af Y posteringer"). Only one page is open at a time.
 */
let text: string | null = null;
const listeners = new Set<() => void>();

export function setStatusInfo(next: string | null): void {
  if (next === text) return;
  text = next;
  listeners.forEach((l) => l());
}

export function getStatusInfo(): string | null {
  return text;
}

export function useStatusInfo(): string | null {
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
export function usePublishStatusInfo(info: string | null): void {
  useEffect(() => {
    setStatusInfo(info);
  }, [info]);
  useEffect(() => () => setStatusInfo(null), []);
}

/** "Viser 5.000 af 12.345 posteringer" (or "Viser 120 posteringer" when everything is shown). */
export function transactionCountText(shown: number, total: number | undefined): string {
  const n = (v: number) => v.toLocaleString("da-DK");
  const noun = (v: number) => (v === 1 ? "postering" : "posteringer");
  if (total === undefined || total <= shown) return `Viser ${n(shown)} ${noun(shown)}`;
  return `Viser ${n(shown)} af ${n(total)} ${noun(total)}`;
}
