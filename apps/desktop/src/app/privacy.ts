/**
 * Private items and gifts of other users (schemaVersion 29) in the desktop app: every list that can
 * show items, gifts, documents or transactions leaves out what the logged-in user may not see.
 */
import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { hiddenFor, isHidden, NOTHING_HIDDEN, targetHidden, withoutHidden, type HiddenSet } from "@ppm/core";
import { useSession } from "./session";

/** Filters rows of an entity type after a query: `queryFn: async () => hide("item", await listEntities(...))`. */
export function useHide() {
  const { archive, user, env } = useSession();
  return useCallback(
    async <T,>(type: string, rows: T[]): Promise<T[]> => withoutHidden(await hiddenFor(archive.db, user.id, env.clock.today()), type, rows),
    [archive, user.id, env],
  );
}

/** Filters rows that point at a target (tasks, work orders, lendings) after a query. */
export function useHideTargets() {
  const { archive, user, env } = useSession();
  return useCallback(
    async <T,>(rows: T[], target: (r: T) => [unknown, unknown]): Promise<T[]> => {
      const hidden = await hiddenFor(archive.db, user.id, env.clock.today());
      return hidden.empty ? rows : rows.filter((r) => !targetHidden(hidden, ...target(r)));
    },
    [archive, user.id, env],
  );
}

/** The hidden set for rendering (empty until loaded). Key under "item" so item changes refresh it. */
export function useHiddenSet(): HiddenSet {
  const { archive, user, env } = useSession();
  const today = env.clock.today();
  const q = useQuery({ queryKey: ["item", "hidden", user.id, today], queryFn: () => hiddenFor(archive.db, user.id, today) });
  return q.data ?? NOTHING_HIDDEN;
}

export { isHidden };
