import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  appearanceVars,
  DEFAULT_APPEARANCE,
  getAppearance,
  normalizeAppearance,
  resolveTheme,
  type Appearance,
  type ResolvedTheme,
} from "@ppm/core";
import { useSession } from "../app/session";

/** The last appearance, so the start and login screens use it before an archive is open. */
const CACHE_KEY = "ppm.appearance";
const DARK_QUERY = "(prefers-color-scheme: dark)";

let appliedVars: string[] = [];

export function systemPrefersDark(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(DARK_QUERY).matches
  );
}

export function currentTheme(a: Appearance): ResolvedTheme {
  return resolveTheme(a.mode, systemPrefersDark());
}

/** Sets data-theme and the custom colour variables on <html>. */
export function applyAppearance(a: Appearance, root: HTMLElement = document.documentElement): void {
  if (a.mode === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", a.mode);
  for (const name of appliedVars) root.style.removeProperty(name);
  const vars = appearanceVars(a, currentTheme(a));
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
  appliedVars = Object.keys(vars);
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(a));
  } catch {
    /* storage unavailable: the archive setting still applies after login */
  }
}

export function cachedAppearance(): Appearance {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? normalizeAppearance(JSON.parse(raw)) : DEFAULT_APPEARANCE;
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

/** Applies the cached appearance at start-up and follows Windows when the mode is "system". */
export function initAppearance(): void {
  applyAppearance(cachedAppearance());
  if (typeof window.matchMedia !== "function") return;
  window
    .matchMedia(DARK_QUERY)
    .addEventListener?.("change", () => applyAppearance(cachedAppearance()));
}

export const appearanceQueryKey = (userId: string) => ["appearance", userId] as const;

/** The signed-in user's appearance (per user in the archive). */
export function useAppearance(): Appearance {
  const session = useSession();
  const q = useQuery({
    queryKey: appearanceQueryKey(session.user.id),
    queryFn: () => getAppearance(session.archive.db, session.user.id),
  });
  return q.data ?? cachedAppearance();
}

/** Keeps <html> in step with the signed-in user's appearance; used once in the shell. */
export function useApplyAppearance(): void {
  const a = useAppearance();
  useEffect(() => applyAppearance(a), [a]);
}
