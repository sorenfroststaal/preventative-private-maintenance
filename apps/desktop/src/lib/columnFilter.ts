/**
 * Excel-style column sort and filter for every table in the app: each column can be sorted ascending or
 * descending and filtered with a "contains" text filter and/or a checklist of its distinct values.
 * Pure functions, so the logic is tested without rendering (the header menu is in ColumnMenu.tsx).
 */

export type ColumnType = "text" | "number" | "date";
export type SortValue = string | number | null | undefined;

export interface ColumnDef<T> {
  key: string;
  label: string;
  /** The text the cell shows: what the text filter searches and what the checklist lists. "" is blank. */
  text: (row: T) => string;
  /** The value to sort by (a number, an ISO date). Default: the text. null/blank always sorts last. */
  value?: (row: T) => SortValue;
  /** Controls the wording of the sort commands and how the checklist groups values. Default "text". */
  type?: ColumnType;
  /**
   * The checklist entry of a row. Default: the text; for dates the year, as Excel groups dates. A list
   * for a cell with several values (a document linked to an item and a policy): the row is kept when
   * any of them is checked, and an empty list counts as blank.
   */
  group?: (row: T) => string | string[];
  /** Right-aligned header (amounts). */
  num?: boolean;
  /** Set false for a column without sort or filter (a photo, a button). */
  menu?: boolean;
  /** The first click on a sort in this column is descending in the default sort (amounts, dates). */
  descFirst?: boolean;
  /**
   * More checklist entries than the rows hold ("" = blank), e.g. every value in the database when the
   * rows are only the newest under a limit. Used while no other column is filtered, so the checklist
   * still only lists what the other filters leave.
   */
  options?: string[];
}

export interface ColumnFilter {
  /** Case-insensitive "contains" on the cell text. */
  text?: string;
  /** The checked checklist entries; undefined means all are checked. */
  values?: string[];
}

export interface SortState {
  key: string;
  dir: 1 | -1;
}

export interface TableState {
  sort: SortState | null;
  filters: Record<string, ColumnFilter>;
}

/** Shown in the checklist for blank cells, as Excel's "(Tomme)". */
export const BLANK_LABEL = "(Tomme)";

const norm = (s: string) => s.trim().toLowerCase();
const blank = (s: string) => s.trim() === "" || s.trim() === "–";

/** The checklist entries of a row in a column ("" for a blank cell). */
export function groupsOf<T>(col: ColumnDef<T>, row: T): string[] {
  if (col.group) {
    const g = col.group(row);
    if (Array.isArray(g)) return g.length ? g : [""];
    return [g];
  }
  return [groupOf(col, row)];
}

function groupOf<T>(col: ColumnDef<T>, row: T): string {
  const text = col.text(row);
  if (blank(text)) return "";
  if (col.type === "date") {
    const v = col.value?.(row);
    const year = String(v ?? "").match(/^\d{4}/)?.[0] ?? text.match(/\d{4}/)?.[0];
    return year ?? text;
  }
  return text.trim();
}

export function isActive(f: ColumnFilter | undefined): boolean {
  return !!f && (!!f.text?.trim() || f.values !== undefined);
}

export function anyActive(state: TableState): boolean {
  return Object.values(state.filters).some(isActive);
}

/** True when the row passes the filter of every column (except `skip`, used for the checklist itself). */
export function passes<T>(row: T, columns: ColumnDef<T>[], filters: Record<string, ColumnFilter>, skip?: string): boolean {
  for (const col of columns) {
    if (col.key === skip) continue;
    const f = filters[col.key];
    if (!isActive(f)) continue;
    const needle = norm(f!.text ?? "");
    if (needle && !norm(col.text(row)).includes(needle)) return false;
    if (f!.values && !groupsOf(col, row).some((g) => f!.values!.includes(g))) return false;
  }
  return true;
}

function compareValues(a: SortValue, b: SortValue): number {
  const emptyA = a == null || (typeof a === "string" && blank(a));
  const emptyB = b == null || (typeof b === "string" && blank(b));
  if (emptyA && emptyB) return 0;
  if (emptyA) return 1;
  if (emptyB) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "da", { numeric: true, sensitivity: "base" });
}

/** A comparator for one column; blanks stay at the bottom in both directions, as in Excel. */
export function comparator<T>(col: ColumnDef<T>, dir: 1 | -1): (a: T, b: T) => number {
  const value = col.value ?? col.text;
  return (x, y) => {
    const a = value(x);
    const b = value(y);
    const aEmpty = a == null || (typeof a === "string" && blank(a));
    const bEmpty = b == null || (typeof b === "string" && blank(b));
    if (aEmpty || bEmpty) return compareValues(a, b);
    return compareValues(a, b) * dir;
  };
}

/** Rows that pass every filter, sorted by the chosen column (stable: ties keep their order). */
export function applyTable<T>(rows: T[], columns: ColumnDef<T>[], state: TableState): T[] {
  const kept = anyActive(state) ? rows.filter((r) => passes(r, columns, state.filters)) : [...rows];
  const col = state.sort ? columns.find((c) => c.key === state.sort!.key) : undefined;
  return col ? kept.sort(comparator(col, state.sort!.dir)) : kept;
}

export interface ChecklistEntry {
  value: string;
  label: string;
}

/**
 * The checklist of a column: the distinct entries among the rows that pass the other columns' filters
 * (as Excel does), plus any entry that is checked now, sorted like the column; blanks last.
 */
export function checklist<T>(rows: T[], col: ColumnDef<T>, columns: ColumnDef<T>[], filters: Record<string, ColumnFilter>): ChecklistEntry[] {
  const seen = new Map<string, SortValue>();
  // Entries sort by the column's value when each is a cell's whole text; grouped entries by themselves.
  const byValue = col.type !== "date" && !col.group;
  for (const r of rows) {
    if (!passes(r, columns, filters, col.key)) continue;
    for (const g of groupsOf(col, r)) if (!seen.has(g)) seen.set(g, g === "" ? null : byValue ? (col.value ?? col.text)(r) : g);
  }
  const othersFiltered = columns.some((c) => c.key !== col.key && isActive(filters[c.key]));
  if (!othersFiltered) for (const v of col.options ?? []) if (!seen.has(v)) seen.set(v, v === "" ? null : v);
  for (const v of filters[col.key]?.values ?? []) if (!seen.has(v)) seen.set(v, v === "" ? null : v);
  const dir = col.type === "date" ? -1 : 1;
  return [...seen.entries()]
    .sort((a, b) => {
      if (a[0] === "") return 1;
      if (b[0] === "") return -1;
      return compareValues(a[1], b[1]) * dir;
    })
    .map(([v]) => ({ value: v, label: v === "" ? BLANK_LABEL : v }));
}

/** The wording of the two sort commands, as in Danish Excel. */
export function sortLabels(type: ColumnType = "text"): [string, string] {
  if (type === "number") return ["Sortér fra mindste til største", "Sortér fra største til mindste"];
  if (type === "date") return ["Sortér fra ældste til nyeste", "Sortér fra nyeste til ældste"];
  return ["Sortér fra A til Å", "Sortér fra Å til A"];
}
