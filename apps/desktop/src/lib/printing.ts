import { useSyncExternalStore } from "react";

/**
 * Page layout and printing: every view can be printed (the print stylesheet in styles.css hides
 * the menu, the status bar and buttons, and lets tables run over several pages), and the
 * "Sidelayout" view shows the content as a sheet of paper in the chosen orientation.
 * Both choices are kept per computer, like the zoom level.
 */
export type Orientation = "portrait" | "landscape";
export type ViewMode = "normal" | "page";

export interface PageSettings {
  view: ViewMode;
  orientation: Orientation;
}

const KEY = "ppm.page";
const STYLE_ID = "ppm-page-style";
export const DEFAULT_PAGE: PageSettings = { view: "normal", orientation: "portrait" };

let settings: PageSettings = DEFAULT_PAGE;
const listeners = new Set<() => void>();

export function normalizePage(v: unknown): PageSettings {
  const o = (v && typeof v === "object" ? v : {}) as Partial<PageSettings>;
  return {
    view: o.view === "page" ? "page" : "normal",
    orientation: o.orientation === "landscape" ? "landscape" : "portrait",
  };
}

/** The paper size for the chosen orientation; margins and page numbers are in styles.css. */
export function pageRule(orientation: Orientation): string {
  return `@page { size: A4 ${orientation}; }`;
}

function apply(s: PageSettings): void {
  const root = document.documentElement;
  root.dataset.view = s.view;
  root.dataset.orientation = s.orientation;
  let style = document.getElementById(STYLE_ID);
  if (!style) {
    style = document.createElement("style");
    style.id = STYLE_ID;
    document.head.appendChild(style);
  }
  style.textContent = pageRule(s.orientation);
}

export function getPage(): PageSettings {
  return settings;
}

export function setPage(patch: Partial<PageSettings>): void {
  const next = normalizePage({ ...settings, ...patch });
  if (next.view === settings.view && next.orientation === settings.orientation) return;
  settings = next;
  apply(settings);
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* storage unavailable */
  }
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function usePage(): PageSettings {
  return useSyncExternalStore(subscribe, getPage, getPage);
}

/** Opens the system print dialog for the current view (or the open dialog, if there is one). */
export function printPage(): void {
  apply(settings);
  window.print();
}

/** Ctrl/Cmd + P prints through printPage, so the chosen orientation always applies. */
export function handlePrintKey(e: KeyboardEvent): void {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "p") {
    e.preventDefault();
    printPage();
  }
}

let installed = false;

export function initPage(): void {
  try {
    const raw = localStorage.getItem(KEY);
    settings = raw ? normalizePage(JSON.parse(raw)) : DEFAULT_PAGE;
  } catch {
    settings = DEFAULT_PAGE;
  }
  apply(settings);
  if (installed) return;
  installed = true;
  window.addEventListener("keydown", handlePrintKey);
}

/** For tests. */
export function _resetPageForTests(): void {
  settings = DEFAULT_PAGE;
  apply(settings);
}
