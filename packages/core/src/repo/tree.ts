/**
 * Generic tree ordering for flat rows with a parent pointer (categories, contacts): each row directly
 * after its parent, siblings sorted by a comparator, and an optional filter that keeps the ancestors of
 * every match so the hierarchy stays readable.
 */

export interface TreeInput {
  id?: unknown;
  parent_id?: unknown;
}

export type TreeRow<T> = T & {
  /** 0 for a top-level row. */
  depth: number;
  /** False for an ancestor that is only shown because something below it matched the filter. */
  match: boolean;
};

export interface TreeOrderOptions<T> {
  /** Sorts siblings. Default: keeps the input order. */
  compare?: (a: T, b: T) => number;
  /** Keep rows for which this is true, plus their ancestors. Default: keep everything. */
  keep?: (row: T) => boolean;
}

/**
 * Rows in tree order. A row whose parent is missing (archived or filtered out by the caller) is shown at
 * the top level, so it never disappears. Rows in a parent cycle (only possible in a hand-edited database)
 * are listed flat at the end.
 */
export function treeOrder<T extends TreeInput>(rows: T[], opts: TreeOrderOptions<T> = {}): TreeRow<T>[] {
  const id = (r: T) => String(r.id);
  const ids = new Set(rows.map(id));
  const parentOf = (r: T) => (r.parent_id != null && r.parent_id !== "" && ids.has(String(r.parent_id)) ? String(r.parent_id) : null);
  const children = new Map<string | null, T[]>();
  for (const r of rows) {
    const p = parentOf(r);
    const list = children.get(p);
    if (list) list.push(r);
    else children.set(p, [r]);
  }
  if (opts.compare) for (const list of children.values()) list.sort(opts.compare);

  // Which rows survive the filter: the matches and every ancestor of a match.
  const matches = new Set(rows.filter((r) => !opts.keep || opts.keep(r)).map(id));
  const visible = new Set<string>();
  const byId = new Map(rows.map((r) => [id(r), r]));
  for (const m of matches) {
    let cur: string | null = m;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      visible.add(cur);
      const row = byId.get(cur);
      cur = row ? parentOf(row) : null;
    }
  }

  const out: TreeRow<T>[] = [];
  const done = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const r of children.get(parent) ?? []) {
      const rid = id(r);
      if (done.has(rid)) continue;
      done.add(rid);
      if (visible.has(rid)) out.push({ ...r, depth, match: matches.has(rid) });
      walk(rid, depth + 1);
    }
  };
  walk(null, 0);
  for (const r of rows) if (!done.has(id(r)) && matches.has(id(r))) out.push({ ...r, depth: 0, match: true });
  return out;
}

/**
 * Rows in tree order (as from treeOrder) without the descendants of a folded row: the + / − in the
 * lists. The folded row itself stays visible.
 */
export function hideFolded<T extends { id?: unknown; depth: number }>(rows: T[], folded: ReadonlySet<string>): T[] {
  const out: T[] = [];
  let below = Infinity;
  for (const r of rows) {
    if (r.depth > below) continue;
    below = folded.has(String(r.id)) ? r.depth : Infinity;
    out.push(r);
  }
  return out;
}
