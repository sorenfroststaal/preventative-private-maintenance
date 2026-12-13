import type { DbAdapter } from "./db/adapter";
import type { Ctx } from "./repo/entities";
import { getSetting, setSetting } from "./repo/settings";

/**
 * Saved views for the app's tables, as in SharePoint: which columns are shown, in which order and how
 * wide, plus the sort and the Excel-style column filters. Per user and per table, stored as a setting
 * (`table_views:<user>:<table>`), so no migration is needed.
 */

export interface TableColumnFilter {
  text?: string;
  values?: string[];
}

export interface TableLayout {
  /** Column keys in display order; keys that are missing keep their default place. */
  order?: string[];
  /** Hidden column keys. */
  hidden?: string[];
  /** Column widths in pixels; a missing column is sized automatically. */
  widths?: Record<string, number>;
  sort?: { key: string; dir: 1 | -1 } | null;
  filters?: Record<string, TableColumnFilter>;
}

export interface SavedTableView {
  name: string;
  layout: TableLayout;
}

export interface TableViews {
  views: SavedTableView[];
  /** The view chosen last; null is the built-in standard view. */
  active: string | null;
}

/** The built-in view: every column in the default order, the default sort and no filters. */
export const STANDARD_VIEW_NAME = "Standard";
export const MIN_COLUMN_WIDTH = 40;
export const MAX_COLUMN_WIDTH = 1200;
const MAX_NAME = 60;
const MAX_VIEWS = 50;

export const tableViewsKey = (userId: string, tableId: string): string =>
  `table_views:${userId}:${tableId}`;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] =>
  Array.isArray(v)
    ? [...new Set(v.filter((x): x is string => typeof x === "string" && x !== ""))]
    : [];

export const clampWidth = (w: number): number =>
  Math.round(Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, w)));

/** Drops invalid data from a stored layout (it is JSON from the archive). Empty parts are left out. */
export function normalizeLayout(raw: unknown): TableLayout {
  if (!isObj(raw)) return {};
  const out: TableLayout = {};
  const order = strings(raw.order);
  if (order.length) out.order = order;
  const hidden = strings(raw.hidden);
  if (hidden.length) out.hidden = hidden;
  if (isObj(raw.widths)) {
    const widths: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw.widths))
      if (typeof v === "number" && Number.isFinite(v)) widths[k] = clampWidth(v);
    if (Object.keys(widths).length) out.widths = widths;
  }
  if (
    isObj(raw.sort) &&
    typeof raw.sort.key === "string" &&
    (raw.sort.dir === 1 || raw.sort.dir === -1)
  )
    out.sort = { key: raw.sort.key, dir: raw.sort.dir };
  else if (raw.sort === null) out.sort = null;
  if (isObj(raw.filters)) {
    const filters: Record<string, TableColumnFilter> = {};
    for (const [k, f] of Object.entries(raw.filters)) {
      if (!isObj(f)) continue;
      const clean: TableColumnFilter = {};
      if (typeof f.text === "string" && f.text.trim()) clean.text = f.text.trim();
      // An empty list is a real filter (nothing ticked), so only a missing list means "all".
      if (Array.isArray(f.values))
        clean.values = [...new Set(f.values.filter((x): x is string => typeof x === "string"))];
      if (clean.text !== undefined || clean.values !== undefined) filters[k] = clean;
    }
    if (Object.keys(filters).length) out.filters = filters;
  }
  return out;
}

export function normalizeTableViews(raw: unknown): TableViews {
  if (!isObj(raw)) return { views: [], active: null };
  const views: SavedTableView[] = [];
  const seen = new Set<string>();
  for (const v of Array.isArray(raw.views) ? raw.views : []) {
    if (!isObj(v) || typeof v.name !== "string") continue;
    const name = v.name.trim().slice(0, MAX_NAME);
    if (
      !name ||
      seen.has(name.toLowerCase()) ||
      name.toLowerCase() === STANDARD_VIEW_NAME.toLowerCase()
    )
      continue;
    seen.add(name.toLowerCase());
    views.push({ name, layout: normalizeLayout(v.layout) });
  }
  const active =
    typeof raw.active === "string" && views.some((v) => v.name === raw.active) ? raw.active : null;
  return { views: views.slice(0, MAX_VIEWS), active };
}

/**
 * The column order and the visible columns for the current columns of a table. Unknown keys in the
 * layout are ignored (a column was removed); a new column keeps its place after its neighbour in the
 * default order. At least one column stays visible.
 */
export function resolveColumns(
  keys: string[],
  layout: TableLayout,
): { order: string[]; visible: string[] } {
  const known = new Set(keys);
  const order = (layout.order ?? []).filter((k) => known.has(k));
  const placed = new Set(order);
  keys.forEach((k, i) => {
    if (placed.has(k)) return;
    // After the nearest preceding column in the default order that is already placed; else first.
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const idx = order.indexOf(keys[j]!);
      if (idx >= 0) {
        at = idx + 1;
        break;
      }
    }
    order.splice(at, 0, k);
    placed.add(k);
  });
  const hidden = new Set(layout.hidden ?? []);
  let visible = order.filter((k) => !hidden.has(k));
  if (!visible.length && order.length) visible = [order[0]!];
  return { order, visible };
}

/** Moves a column to a new position in the display order. */
export function moveColumn(order: string[], key: string, to: number): string[] {
  const from = order.indexOf(key);
  if (from < 0) return order;
  const next = order.filter((k) => k !== key);
  next.splice(Math.max(0, Math.min(to > from ? to - 1 : to, next.length)), 0, key);
  return next;
}

/** True when two layouts give the same table for these columns (the saved view is "unchanged"). */
export function sameLayout(keys: string[], a: TableLayout, b: TableLayout): boolean {
  const ra = resolveColumns(keys, a);
  const rb = resolveColumns(keys, b);
  const known = new Set(keys);
  const widths = (l: TableLayout) =>
    Object.entries(l.widths ?? {})
      .filter(([k]) => known.has(k))
      .sort(([x], [y]) => x.localeCompare(y));
  const filters = (l: TableLayout) =>
    Object.entries(normalizeLayout({ filters: l.filters }).filters ?? {})
      .filter(([k]) => known.has(k))
      .map(([k, f]) => [k, f.text ?? null, f.values ? [...f.values].sort() : null] as const)
      .sort(([x], [y]) => x.localeCompare(y));
  const sort = (l: TableLayout) =>
    l.sort && known.has(l.sort.key) ? `${l.sort.key}:${l.sort.dir}` : "";
  return (
    ra.order.join("\u0000") === rb.order.join("\u0000") &&
    ra.visible.join("\u0000") === rb.visible.join("\u0000") &&
    JSON.stringify(widths(a)) === JSON.stringify(widths(b)) &&
    sort(a) === sort(b) &&
    JSON.stringify(filters(a)) === JSON.stringify(filters(b))
  );
}

/** A Danish error message for an invalid view name, or null when the name can be used. */
export function viewNameError(name: string): string | null {
  const n = name.trim();
  if (!n) return "Giv visningen et navn.";
  if (n.length > MAX_NAME) return `Navnet må højst være ${MAX_NAME} tegn.`;
  if (n.toLowerCase() === STANDARD_VIEW_NAME.toLowerCase())
    return `Navnet "${STANDARD_VIEW_NAME}" bruges af standardvisningen.`;
  return null;
}

export async function getTableViews(
  db: DbAdapter,
  userId: string,
  tableId: string,
): Promise<TableViews> {
  return normalizeTableViews(await getSetting<unknown>(db, tableViewsKey(userId, tableId)));
}

async function write(
  ctx: Ctx,
  userId: string,
  tableId: string,
  views: TableViews,
): Promise<TableViews> {
  const clean = normalizeTableViews(views);
  await setSetting(ctx, tableViewsKey(userId, tableId), clean);
  return clean;
}

/** Saves a view under a name (replacing a view with the same name, ignoring case) and makes it active. */
export async function saveTableView(
  ctx: Ctx,
  userId: string,
  tableId: string,
  name: string,
  layout: TableLayout,
): Promise<TableViews> {
  const error = viewNameError(name);
  if (error) throw new Error(error);
  const n = name.trim();
  const current = await getTableViews(ctx.db, userId, tableId);
  const at = current.views.findIndex((v) => v.name.toLowerCase() === n.toLowerCase());
  if (at < 0 && current.views.length >= MAX_VIEWS)
    throw new Error(`Der kan højst gemmes ${MAX_VIEWS} visninger pr. tabel.`);
  const view = { name: n, layout: normalizeLayout(layout) };
  const views =
    at >= 0 ? current.views.map((v, i) => (i === at ? view : v)) : [...current.views, view];
  return write(ctx, userId, tableId, { views, active: n });
}

/** Deletes a saved view; the standard view becomes active if it was the active one. */
export async function deleteTableView(
  ctx: Ctx,
  userId: string,
  tableId: string,
  name: string,
): Promise<TableViews> {
  const current = await getTableViews(ctx.db, userId, tableId);
  const views = current.views.filter((v) => v.name !== name);
  return write(ctx, userId, tableId, {
    views,
    active: current.active === name ? null : current.active,
  });
}

/** Chooses the view that opens next time (null: the standard view). */
export async function setActiveTableView(
  ctx: Ctx,
  userId: string,
  tableId: string,
  name: string | null,
): Promise<TableViews> {
  const current = await getTableViews(ctx.db, userId, tableId);
  const active = name && current.views.some((v) => v.name === name) ? name : null;
  if (active === current.active) return current;
  return write(ctx, userId, tableId, { ...current, active });
}

// ---------- Checklists in the column filters ----------

/**
 * Whether the checklist in a column's filter menu lists every value at once (true) or the first
 * `FILTER_LIST_PAGE` and a "Vis alle" button (false, the default) (wish 13.12.2026). Stored archive-wide.
 */
export const FILTER_SHOW_ALL_VALUES_SETTING = "tables.filter_show_all_values";

/** Values a filter checklist lists before "Vis alle" (a long transaction list has thousands). */
export const FILTER_LIST_PAGE = 300;

export async function getFilterShowAllValues(db: DbAdapter): Promise<boolean> {
  return (await getSetting<unknown>(db, FILTER_SHOW_ALL_VALUES_SETTING, false)) === true;
}

export async function setFilterShowAllValues(ctx: Ctx, on: boolean): Promise<void> {
  await setSetting(ctx, FILTER_SHOW_ALL_VALUES_SETTING, on);
}
