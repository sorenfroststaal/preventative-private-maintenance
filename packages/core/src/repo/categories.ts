/** Category hierarchy helpers: full paths ("Bil › Service") and a guard against parent cycles. */
import type { DbAdapter } from "../db/adapter";
import { registerAfterWrite, ValidationError } from "./entities";

export const CATEGORY_PATH_SEP = " › ";

interface CatNode {
  id: string;
  name: string;
  parent_id: string | null;
}

/**
 * Full path per category id, root first ("Bil › Service"). A parent cycle in stored data
 * (which the write guard below prevents but old archives may contain) stops the walk.
 */
export function categoryPathMap(cats: CatNode[]): Map<string, string> {
  const byId = new Map(cats.map((c) => [String(c.id), c]));
  const out = new Map<string, string>();
  for (const c of cats) {
    const names: string[] = [];
    const seen = new Set<string>();
    let cur: CatNode | undefined = c;
    while (cur && !seen.has(String(cur.id))) {
      seen.add(String(cur.id));
      names.unshift(String(cur.name));
      cur = cur.parent_id ? byId.get(String(cur.parent_id)) : undefined;
    }
    out.set(String(c.id), names.join(CATEGORY_PATH_SEP));
  }
  return out;
}

/** Full path for every category, archived ones included (old rows may point at them). */
export async function categoryPaths(db: DbAdapter): Promise<Map<string, string>> {
  return categoryPathMap(await db.select<CatNode>("SELECT id, name, parent_id FROM category"));
}

/** Replaces `category_name` on each row with the category's full path. */
export async function withCategoryPaths<T extends Record<string, unknown>>(db: DbAdapter, rows: T[], idKey = "category_id", nameKey = "category_name"): Promise<T[]> {
  if (!rows.some((r) => r[idKey])) return rows;
  const paths = await categoryPaths(db);
  return rows.map((r) => (r[idKey] && paths.has(String(r[idKey])) ? { ...r, [nameKey]: paths.get(String(r[idKey])) } : r));
}

// A category may not be its own parent or sit under one of its own subcategories.
registerAfterWrite("category", async (ctx, row, action, before) => {
  if (!row.parent_id) return;
  if (action !== "create" && before?.parent_id === row.parent_id) return;
  const seen = new Set<string>([String(row.id)]);
  let cur: string | null = String(row.parent_id);
  while (cur) {
    if (seen.has(cur)) throw new ValidationError([{ path: "parent_id", message: "En kategori kan ikke ligge under sig selv eller sine egne underkategorier" }], "category");
    seen.add(cur);
    const [p]: { parent_id: string | null }[] = await ctx.db.select("SELECT parent_id FROM category WHERE id = ?", [cur]);
    if (!p) throw new ValidationError([{ path: "parent_id", message: "Den overordnede kategori findes ikke" }], "category");
    cur = p.parent_id;
  }
});
