import type { DbAdapter } from "../db/adapter";
import { ValidationError, type Ctx } from "./entities";
import { getSetting, setSetting } from "./settings";

/**
 * Fixed value lists (wish 05.12.2026): dropdowns whose values are codes the program works with
 * (status, type, period …, enforced by CHECK in the schema). New codes cannot be added without a
 * migration, but under Lister › Faste værdier each value can get its own name and be hidden from
 * new choices. Stored as one setting, so no migration. The lists themselves are defined by the UI.
 */
export interface CodeListOverride {
  /** Own names per code; a code that is missing keeps its built-in name. */
  labels: Record<string, string>;
  /** Codes left out of dropdowns (a record that already has the value still shows it). */
  hidden: string[];
}
export type CodeListOverrides = Record<string, CodeListOverride>;

export const CODE_LISTS_SETTING = "lists.codes";
const LIST_KEY = /^[a-z_]+(\.[a-z_]+)?$/;
const CODE = /^[A-Za-z0-9_]+$/;
export const CODE_LABEL_MAX = 60;

/** Drops anything malformed, so a damaged setting never breaks a dropdown. */
export function normalizeCodeListOverrides(raw: unknown): CodeListOverrides {
  const out: CodeListOverrides = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!LIST_KEY.test(key) || !v || typeof v !== "object") continue;
    const o = v as Record<string, unknown>;
    const labels: Record<string, string> = {};
    if (o.labels && typeof o.labels === "object") {
      for (const [code, label] of Object.entries(o.labels as Record<string, unknown>)) {
        if (CODE.test(code) && typeof label === "string" && label.trim()) labels[code] = label.trim().slice(0, CODE_LABEL_MAX);
      }
    }
    const hidden = Array.isArray(o.hidden) ? [...new Set(o.hidden.filter((c): c is string => typeof c === "string" && CODE.test(c)))] : [];
    if (Object.keys(labels).length || hidden.length) out[key] = { labels, hidden };
  }
  return out;
}

export async function getCodeListOverrides(db: DbAdapter): Promise<CodeListOverrides> {
  return normalizeCodeListOverrides(await getSetting<unknown>(db, CODE_LISTS_SETTING));
}

function check(list: string, code: string) {
  if (!LIST_KEY.test(list)) throw new ValidationError([{ path: "list", message: "Ukendt liste" }]);
  if (!CODE.test(code)) throw new ValidationError([{ path: "code", message: "Ukendt værdi" }]);
}

async function update(ctx: Ctx, list: string, f: (o: CodeListOverride) => CodeListOverride): Promise<CodeListOverrides> {
  const all = await getCodeListOverrides(ctx.db);
  const next = f(all[list] ?? { labels: {}, hidden: [] });
  const out = { ...all };
  if (Object.keys(next.labels).length || next.hidden.length) out[list] = next;
  else delete out[list];
  await setSetting(ctx, CODE_LISTS_SETTING, out);
  return out;
}

/** Gives a value its own name; an empty name (or null) restores the built-in name. */
export async function setCodeListLabel(ctx: Ctx, list: string, code: string, label: string | null): Promise<CodeListOverrides> {
  check(list, code);
  const v = (label ?? "").trim();
  if (v.length > CODE_LABEL_MAX) throw new ValidationError([{ path: "label", message: `Højst ${CODE_LABEL_MAX} tegn` }]);
  return update(ctx, list, (o) => {
    const labels = { ...o.labels };
    if (v) labels[code] = v;
    else delete labels[code];
    return { ...o, labels };
  });
}

/** Hides a value from new choices in dropdowns, or shows it again. */
export async function setCodeListHidden(ctx: Ctx, list: string, code: string, hidden: boolean): Promise<CodeListOverrides> {
  check(list, code);
  return update(ctx, list, (o) => ({ ...o, hidden: hidden ? [...new Set([...o.hidden, code])] : o.hidden.filter((c) => c !== code) }));
}

/**
 * A list's options as dropdowns show them: own names applied and hidden values left out,
 * except `keep` (the record's current value), which is always offered.
 */
export function applyCodeList(options: readonly (readonly [string, string])[], o: CodeListOverride | undefined, keep?: unknown): [string, string][] {
  return options
    .filter(([k]) => !o?.hidden.includes(k) || (keep !== undefined && keep !== null && String(keep) === k))
    .map(([k, l]) => [k, o?.labels[k] ?? l]);
}
