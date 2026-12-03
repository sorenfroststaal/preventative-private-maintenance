import { useSyncExternalStore } from "react";

/**
 * UI zoom, as in Office's status bar: 50–200 %, Ctrl + / Ctrl − / Ctrl 0 and Ctrl + wheel.
 * The level belongs to the screen, not the archive, so it is kept per computer (localStorage)
 * and applies to the start and login screens too.
 *
 * In the desktop app the webview's own zoom is used (like browser zoom), so every coordinate
 * (menus, charts, drag and drop) stays consistent and printing is never scaled. Outside Tauri
 * (tests, plain browser) CSS zoom on <html> (the --ui-zoom variable) is the fallback.
 */
export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 2;
/** The steps Ctrl +/− and the buttons move between, and the choices in the percentage menu. */
export const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;
const KEY = "ppm.zoom";

let level = 1;
const listeners = new Set<() => void>();

export function clampZoom(z: number): number {
  if (!Number.isFinite(z)) return 1;
  return Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)) * 100) / 100;
}

/** The next step above (dir 1) or below (dir −1) the current level, also from a level between steps. */
export function stepZoom(z: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_STEPS.find((s) => s > z + 0.001) ?? ZOOM_MAX;
  return [...ZOOM_STEPS].reverse().find((s) => s < z - 0.001) ?? ZOOM_MIN;
}

export const zoomPercent = (z: number) => `${Math.round(z * 100)} %`;

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Fallback: styles.css sets `zoom: var(--ui-zoom)` on <html>. */
function cssZoom(z: number): void {
  if (z === 1) document.documentElement.style.removeProperty("--ui-zoom");
  else document.documentElement.style.setProperty("--ui-zoom", String(z));
}

function apply(z: number): void {
  if (isTauri()) {
    void import("@tauri-apps/api/webview")
      .then(({ getCurrentWebview }) => getCurrentWebview().setZoom(z))
      .catch(() => cssZoom(z));
  } else {
    cssZoom(z);
  }
}

export function getZoom(): number {
  return level;
}

export function setZoom(z: number): void {
  const next = clampZoom(z);
  if (next === level) return;
  level = next;
  apply(level);
  try {
    localStorage.setItem(KEY, String(level));
  } catch {
    /* storage unavailable: the level holds until the app closes */
  }
  for (const l of listeners) l();
}

export const zoomIn = () => setZoom(stepZoom(level, 1));
export const zoomOut = () => setZoom(stepZoom(level, -1));
export const resetZoom = () => setZoom(1);

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The current zoom level, re-rendering on change. */
export function useZoom(): number {
  return useSyncExternalStore(subscribe, getZoom, getZoom);
}

/** Handles Ctrl/Cmd + "+", "−", "0" (also on the number pad). Returns true when the key was a zoom key. */
export function handleZoomKey(e: KeyboardEvent): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
  if (e.key === "+" || e.key === "=" || e.code === "NumpadAdd") zoomIn();
  else if (e.key === "-" || e.code === "NumpadSubtract") zoomOut();
  else if (e.key === "0" || e.code === "Numpad0") resetZoom();
  else return false;
  e.preventDefault();
  return true;
}

/** Ctrl + wheel zooms the whole window, as in Office. */
export function handleZoomWheel(e: WheelEvent): void {
  if (!e.ctrlKey || e.deltaY === 0) return;
  e.preventDefault();
  if (e.deltaY < 0) zoomIn();
  else zoomOut();
}

let installed = false;

/** Restores the saved level and installs the shortcuts; called once at start-up. */
export function initZoom(): void {
  let saved = 1;
  try {
    saved = clampZoom(Number(localStorage.getItem(KEY) ?? "1"));
  } catch {
    /* storage unavailable */
  }
  level = saved;
  if (saved !== 1) apply(saved);
  if (installed) return;
  installed = true;
  window.addEventListener("keydown", handleZoomKey);
  window.addEventListener("wheel", handleZoomWheel, { passive: false });
}

/** For tests: back to 100 % without touching storage or listeners. */
export function _resetZoomForTests(): void {
  level = 1;
  document.documentElement.style.removeProperty("--ui-zoom");
}
