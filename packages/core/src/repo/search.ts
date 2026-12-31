import type { DbAdapter, SqlValue } from "../db/adapter";
import type { Module } from "../domain/registry";
import { isHidden, targetHidden, type HiddenSet } from "./privacy";

/** Hit types that point at an item: hidden with a hidden item (e.g. "Reklamationsret udløber: <genstand>"). */
const ABOUT_ITEM: Record<string, string> = {
  task: "SELECT target_type AS t, target_id AS i FROM task WHERE id = ?",
  work_order: "SELECT target_type AS t, target_id AS i FROM work_order WHERE id = ?",
  lending: "SELECT 'item' AS t, item_id AS i FROM lending WHERE id = ?",
  defect: "SELECT 'item' AS t, item_id AS i FROM defect WHERE id = ?",
};

export interface SearchHit {
  type: string;
  id: string;
  module: Module;
  title: string;
  snippet: string;
}

/** Turns free text into a safe FTS5 query: every term quoted and prefix-matched. */
export function toFtsQuery(input: string): string | null {
  const terms = input
    .split(/\s+/)
    .map((t) => t.replace(/"/g, "").trim())
    .filter(Boolean);
  if (terms.length === 0) return null;
  return terms.map((t) => `"${t}"*`).join(" ");
}

export async function search(
  db: DbAdapter,
  query: string,
  opts: { modules?: Module[]; limit?: number; hidden?: HiddenSet } = {},
): Promise<SearchHit[]> {
  const q = toFtsQuery(query);
  if (!q) return [];
  if (opts.modules && opts.modules.length === 0) return [];
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
  const params: SqlValue[] = [q];
  let sql =
    "SELECT entity_type AS type, entity_id AS id, module, title, " +
    "snippet(search_index, 4, '[', ']', '…', 12) AS snippet " +
    "FROM search_index WHERE search_index MATCH ?";
  if (opts.modules) {
    sql += ` AND module IN (${opts.modules.map(() => "?").join(",")})`;
    params.push(...opts.modules);
  }
  // A match in the title weighs ten times a match in the body (a dishwasher before its rinse aid).
  sql += " ORDER BY bm25(search_index, 0, 0, 0, 10.0, 1.0) LIMIT ?";
  // Hits the user may not see (private items and what they spread to, schemaVersion 29) are left out
  // after the query, so fetch enough extra rows to still fill the limit.
  const hidden = opts.hidden;
  const extra = hidden && !hidden.empty ? limit + hidden.items.size * 4 + hidden.gifts.size + hidden.giftCards.size + hidden.documents.size + hidden.transactions.size : 0;
  params.push(limit + extra);
  const hits = await db.select<SearchHit>(sql, params);
  if (!hidden || hidden.empty) return hits.slice(0, limit);
  const out: SearchHit[] = [];
  for (const h of hits) {
    if (out.length >= limit) break;
    if (isHidden(hidden, h.type, h.id)) continue;
    const about = ABOUT_ITEM[h.type];
    if (about) {
      const [r] = await db.select<{ t: string | null; i: string | null }>(about, [h.id]);
      if (r && targetHidden(hidden, r.t, r.i)) continue;
    }
    out.push(h);
  }
  return out;
}
