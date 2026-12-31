import {
  Children,
  cloneElement,
  Fragment,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ArrowDownAZ, ArrowUpAZ, Filter, FilterX } from "lucide-react";
import {
  clampWidth,
  deleteTableView,
  FILTER_LIST_PAGE,
  getFilterShowAllValues,
  getTableViews,
  moveColumn,
  resolveColumns,
  sameLayout,
  saveTableView,
  setActiveTableView,
  STANDARD_VIEW_NAME,
  type SavedTableView,
  type TableLayout,
  type TableViews,
} from "@ppm/core";
import { SessionContext, errorText } from "../app/session";
import { ViewButton, ViewMenu } from "./TableViews";
import {
  anyActive,
  applyTable,
  checklist,
  comparator,
  isActive,
  passes,
  sortLabels,
  type ColumnDef,
  type ColumnFilter,
  type SortState,
  type TableState,
} from "../lib/columnFilter";

export type { ColumnDef } from "../lib/columnFilter";

/** The setting "Vis altid alle værdier i filtermenuer" as last read, so an opened menu does not flicker. */
let showAllValuesCache = false;

/** The view button's controls: columns shown, their order and width, and the saved views (SharePoint-like). */
export interface TableViewControl {
  columns: { key: string; label: string }[];
  /** The table as shown (visible columns in order, sorted and filtered), for "Eksportér til Excel". */
  sheet(): { columns: { label: string; type?: string; num?: boolean }[]; rows: string[][] };
  /** Every column key in display order (hidden ones too). */
  order: string[];
  visible: string[];
  widths: Record<string, number>;
  toggle(key: string): void;
  /** Moves a column before another column (null: last). */
  move(key: string, before: string | null): void;
  setWidth(key: string, width: number | null): void;
  resetWidths(): void;
  saved: SavedTableView[];
  /** The chosen saved view; null is the standard view. */
  active: string | null;
  activeLabel: string;
  /** The table differs from the chosen view. */
  modified: boolean;
  /** Views can be saved (a table id, an open archive that is not read-only). */
  canSave: boolean;
  select(name: string | null): void;
  /** Saves the current table as a view; resolves to an error text or null. */
  save(name: string): Promise<string | null>;
  remove(name: string): Promise<string | null>;
  /** Back to the chosen view as it was saved. */
  reset(): void;
  open: boolean;
  setOpen(open: boolean): void;
  /** The view button, which the menu opens under (it moves when the last column changes). */
  anchor: React.MutableRefObject<HTMLButtonElement | null>;
}

export interface ColumnTable<T> {
  /** The rows that pass every column filter, in the chosen sort order. */
  rows: T[];
  /** The number of rows before the column filters. */
  total: number;
  state: TableState;
  /** The header cell of a column, with the Excel-style menu. */
  head(key: string, opts?: { className?: string; children?: ReactNode }): ReactNode;
  /** The visible columns' header cells in the chosen order; the last one holds the view button. */
  heads(): ReactNode[];
  /**
   * A row's cells, given in the order of the column definitions (one per column), returned in the
   * chosen order without the hidden columns.
   */
  cells(cells: ReactNode[]): ReactNode[];
  /** The number of visible columns (for a colSpan). */
  span: number;
  /**
   * A totals row's cells: a value per column key; the empty columns are merged, and the first run of
   * them holds the label, so the totals stay under their columns in any order.
   */
  foot(
    label: ReactNode,
    values: Record<string, ReactNode>,
    opts?: { className?: (key: string) => string | undefined },
  ): ReactNode[];
  /** True while a column has a filter. */
  filtering: boolean;
  /** Clears every column filter (the sort stays). */
  clearFilters(): void;
  /** Sets or (with null) clears one column's filter, e.g. from a click elsewhere on the page. */
  setFilter(key: string, filter: ColumnFilter | null): void;
  /** For trees and other custom orders: does the row pass the column filters, and the sibling comparator. */
  keep(row: T): boolean;
  compare: ((a: T, b: T) => number) | undefined;
  view: TableViewControl;
}

interface Working {
  active: string | null;
  layout: TableLayout;
}

/** Saved views already read in this session, so a table does not flicker when a page is opened again. */
const savedCache = new Map<string, TableViews>();

/** The columns as left on this computer: order, hidden columns and widths, and the chosen view. */
function readLocal(key: string | null): Working | null {
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw) as Working;
    if (!v || typeof v !== "object" || !v.layout || typeof v.layout !== "object") return null;
    const { order, hidden, widths } = v.layout;
    return {
      active: typeof v.active === "string" ? v.active : null,
      layout: { order, hidden, widths },
    };
  } catch {
    return null;
  }
}

function writeLocal(key: string | null, w: Working) {
  if (!key) return;
  try {
    const { order, hidden, widths } = w.layout;
    localStorage.setItem(
      key,
      JSON.stringify({ active: w.active, layout: { order, hidden, widths } }),
    );
  } catch {
    // Storage can be full or blocked; the table still works.
  }
}

/**
 * The table to show: the chosen view (the one left on this computer, else the one chosen last in the
 * archive) with its sort and filters, and the columns as left on this computer.
 */
function compose(
  views: TableViews | undefined,
  local: Working | null,
  defaults: TableLayout,
): Working {
  const active = local ? local.active : (views?.active ?? null);
  const base = viewLayout(views, active, defaults);
  if (!local) return { active, layout: base };
  return {
    active,
    layout: {
      ...base,
      order: local.layout.order,
      hidden: local.layout.hidden,
      widths: local.layout.widths,
    },
  };
}

/**
 * Sort and filter for a table, the same way in every table: click a column header to sort A–Å or Å–A,
 * filter on text, tick values in a checklist or clear the column's filter (as in Excel). With an `id`,
 * the table also gets views: columns can be hidden, dragged to a new place and resized, and the whole
 * table (columns, sort and filters) saved as a named view per user in the archive. Column changes that
 * are not saved are kept on this computer; an unsaved sort or filter lasts until the page is left.
 */
export function useColumnTable<T>(
  rows: T[],
  columns: ColumnDef<T>[],
  opts: {
    sort?: SortState | null;
    id?: string;
    /** Column filters of the standard view, e.g. closed cases left out; "Nulstil filtre" clears them too. */
    filters?: Record<string, ColumnFilter>;
  } = {},
): ColumnTable<T> {
  const session = useContext(SessionContext);
  const keys = useMemo(() => columns.map((c) => c.key), [columns]);
  const defSortKey = opts.sort?.key;
  const defSortDir = opts.sort?.dir;
  const defFilters = opts.filters ? JSON.stringify(opts.filters) : "";
  const defaults = useMemo<TableLayout>(
    () => ({
      sort: defSortKey && defSortDir ? { key: defSortKey, dir: defSortDir } : null,
      ...(defFilters ? { filters: JSON.parse(defFilters) as Record<string, ColumnFilter> } : {}),
    }),
    [defSortKey, defSortDir, defFilters],
  );
  const scope = session && opts.id ? `${session.archive.root}|${session.user.id}|${opts.id}` : null;
  const localKey = scope ? `ppm.tableView:${scope}` : null;

  const initial = (): Working =>
    compose(scope ? savedCache.get(scope) : undefined, readLocal(localKey), defaults);
  const [work, setWorkRaw] = useState<Working>(initial);
  const [saved, setSaved] = useState<TableViews>(
    () => (scope && savedCache.get(scope)) || { views: [], active: null },
  );
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement | null>(null);
  // A sort or filter chosen before the saved views are read is kept when they arrive.
  const touched = useRef(false);
  // The same component can show another table (a list, a health table): start over with that table's views.
  const [shownScope, setShownScope] = useState(scope);
  if (shownScope !== scope) {
    setShownScope(scope);
    setWorkRaw(initial());
    setSaved((scope && savedCache.get(scope)) || { views: [], active: null });
    setOpen(false);
    touched.current = false;
  }
  const setWork = useCallback(
    (fn: (w: Working) => Working) => {
      setWorkRaw((w) => {
        const next = fn(w);
        writeLocal(localKey, next);
        return next;
      });
    },
    [localKey],
  );

  // Reads the saved views and opens the chosen one.
  useEffect(() => {
    if (!session || !scope || !opts.id) return;
    let live = true;
    getTableViews(session.archive.db, session.user.id, opts.id)
      .then((v) => {
        if (!live) return;
        savedCache.set(scope, v);
        setSaved(v);
        setWorkRaw((w) => {
          const next = compose(v, readLocal(localKey), defaults);
          return touched.current
            ? {
                ...next,
                layout: { ...next.layout, sort: w.layout.sort, filters: w.layout.filters },
              }
            : next;
        });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  const state = useMemo<TableState>(
    () => ({
      sort: work.layout.sort ?? null,
      filters: (work.layout.filters ?? {}) as Record<string, ColumnFilter>,
    }),
    [work.layout.sort, work.layout.filters],
  );
  const setState = useCallback<React.Dispatch<React.SetStateAction<TableState>>>(
    (action) => {
      touched.current = true;
      setWork((w) => {
        const cur: TableState = {
          sort: w.layout.sort ?? null,
          filters: (w.layout.filters ?? {}) as Record<string, ColumnFilter>,
        };
        const next = typeof action === "function" ? action(cur) : action;
        return { ...w, layout: { ...w.layout, sort: next.sort, filters: next.filters } };
      });
    },
    [setWork],
  );
  const { order, visible } = useMemo(() => resolveColumns(keys, work.layout), [keys, work.layout]);
  const widths = work.layout.widths ?? {};
  const baseline = viewLayout(saved, work.active, defaults);
  const modified = !sameLayout(keys, work.layout, baseline);
  const [drop, setDrop] = useState<{ key: string; at: number } | null>(null);

  const shown = useMemo(() => applyTable(rows, columns, state), [rows, columns, state]);
  const sortCol = state.sort ? columns.find((c) => c.key === state.sort!.key) : undefined;
  const canSave = !!session && !!opts.id && !session.archive.readOnly;

  const view: TableViewControl = {
    columns: columns.map((c) => ({ key: c.key, label: c.label })),
    sheet: () => {
      const cols = visible.map((k) => columns.find((c) => c.key === k)!).filter(Boolean);
      return {
        columns: cols.map((c) => ({ label: c.label, type: c.type, num: c.num })),
        rows: shown.map((r) => cols.map((c) => c.text(r))),
      };
    },
    order,
    visible,
    widths,
    toggle: (key) =>
      setWork((w) => {
        const hidden = new Set(w.layout.hidden ?? []);
        if (hidden.has(key)) hidden.delete(key);
        else if (resolveColumns(keys, w.layout).visible.length > 1) hidden.add(key);
        return { ...w, layout: { ...w.layout, hidden: [...hidden] } };
      }),
    move: (key, before) =>
      setWork((w) => {
        const cur = resolveColumns(keys, w.layout).order;
        const to = before ? cur.indexOf(before) : cur.length;
        return {
          ...w,
          layout: { ...w.layout, order: moveColumn(cur, key, to < 0 ? cur.length : to) },
        };
      }),
    setWidth: (key, width) =>
      setWork((w) => {
        const next = { ...(w.layout.widths ?? {}) };
        if (width == null) delete next[key];
        else next[key] = clampWidth(width);
        return { ...w, layout: { ...w.layout, widths: next } };
      }),
    resetWidths: () => setWork((w) => ({ ...w, layout: { ...w.layout, widths: {} } })),
    saved: saved.views,
    active: work.active,
    activeLabel: work.active ?? STANDARD_VIEW_NAME,
    modified,
    canSave,
    select: (name) => {
      setWork(() => ({ active: name, layout: viewLayout(saved, name, defaults) }));
      if (canSave)
        setActiveTableView(session!.ctx(), session!.user.id, opts.id!, name)
          .then((v) => {
            savedCache.set(scope!, v);
            setSaved(v);
          })
          .catch(() => undefined);
    },
    save: async (name) => {
      if (!canSave) return "Visninger kan ikke gemmes her.";
      try {
        const v = await saveTableView(
          session!.ctx(),
          session!.user.id,
          opts.id!,
          name,
          work.layout,
        );
        savedCache.set(scope!, v);
        setSaved(v);
        setWork((w) => ({ ...w, active: v.active }));
        return null;
      } catch (e) {
        return errorText(e);
      }
    },
    remove: async (name) => {
      if (!canSave) return "Visninger kan ikke gemmes her.";
      try {
        const v = await deleteTableView(session!.ctx(), session!.user.id, opts.id!, name);
        savedCache.set(scope!, v);
        setSaved(v);
        setWork((w) =>
          w.active === name ? { active: null, layout: viewLayout(v, null, defaults) } : w,
        );
        return null;
      } catch (e) {
        return errorText(e);
      }
    },
    reset: () => setWork((w) => ({ ...w, layout: viewLayout(saved, w.active, defaults) })),
    open,
    setOpen,
    anchor,
  };

  const head = (
    key: string,
    o: { className?: string; children?: ReactNode; viewButton?: boolean } = {},
  ) => {
    const col = columns.find((c) => c.key === key);
    if (!col) return null;
    const at = visible.indexOf(key);
    return (
      <ColumnHeader
        key={key}
        col={col}
        rows={rows}
        columns={columns}
        state={state}
        setState={setState}
        className={o.className}
        extra={o.children}
        width={widths[key]}
        onWidth={(w) => view.setWidth(key, w)}
        onMove={(before) => view.move(key, before)}
        onDrop={setDrop}
        dropClass={
          drop && drop.key !== key
            ? drop.at === at
              ? " col-drop-before"
              : drop.at === visible.length && at === visible.length - 1
                ? " col-drop-after"
                : ""
            : ""
        }
        viewButton={o.viewButton ? <ViewButton view={view} /> : null}
      />
    );
  };
  const byKey = new Map(keys.map((k, i) => [k, i]));
  return {
    rows: shown,
    total: rows.length,
    state,
    head,
    // The menu is keyed beside the headers, so it stays open when its button moves to another column.
    heads: () => [
      ...visible.map((k, i) => head(k, { viewButton: i === visible.length - 1 })),
      open ? (
        <ViewMenu
          key="view-menu-portal"
          anchor={anchor.current}
          view={view}
          onClose={() => setOpen(false)}
        />
      ) : null,
    ],
    cells: (cells) => {
      if (import.meta.env.DEV && cells.length !== keys.length)
        console.warn(`Table ${opts.id ?? "?"}: ${cells.length} cells for ${keys.length} columns`);
      return visible.map((k) => <Fragment key={k}>{emptyCell(cells[byKey.get(k)!])}</Fragment>);
    },
    span: visible.length,
    foot: (label, values, o = {}) => {
      const out: ReactNode[] = [];
      let run = 0;
      let labelled = false;
      const flush = (at: number) => {
        if (!run) return;
        out.push(
          <td key={`gap-${at}`} colSpan={run > 1 ? run : undefined}>
            {labelled ? null : label}
          </td>,
        );
        labelled = true;
        run = 0;
      };
      visible.forEach((k, i) => {
        if (values[k] === undefined) {
          run++;
          return;
        }
        flush(i);
        out.push(
          <td
            key={k}
            className={
              o.className?.(k) ?? (columns.find((c) => c.key === k)?.num ? "num" : undefined)
            }
          >
            {values[k]}
          </td>,
        );
      });
      flush(visible.length);
      return out;
    },
    filtering: anyActive(state),
    clearFilters: () => setState((s) => ({ ...s, filters: {} })),
    setFilter: (key, filter) =>
      setState((s) => {
        const filters = { ...s.filters };
        if (filter) filters[key] = filter;
        else delete filters[key];
        return { ...s, filters };
      }),
    keep: (r) => passes(r, columns, state.filters),
    compare: sortCol && state.sort ? comparator(sortCol, state.sort.dir) : undefined,
    view,
  };
}

/** A row's cells in the column definitions' order, shown in the table's chosen order without hidden columns. */
const isEmptyContent = (c: unknown) =>
  c === undefined ||
  c === null ||
  c === false ||
  (typeof c === "string" && (c.trim() === "" || c.trim() === "–"));

/** The mark of an empty cell, the same in every table: a grey "–" (review 12). */
export const EMPTY_CELL = (
  <span className="muted empty-cell" aria-label="tom">
    –
  </span>
);

/** A <td> without content (or only "–") gets the grey dash, so empty cells look the same everywhere. data-blank keeps it blank. */
export function emptyCell(node: ReactNode): ReactNode {
  if (!isValidElement<{ children?: ReactNode; "data-blank"?: boolean }>(node) || node.type !== "td" || node.props["data-blank"]) return node;
  return isEmptyContent(node.props.children) ? cloneElement(node, undefined, EMPTY_CELL) : node;
}

export function Cells({
  table,
  children,
}: {
  table: { cells(cells: ReactNode[]): ReactNode[] };
  children: ReactNode;
}) {
  return <>{table.cells(Children.toArray(children))}</>;
}

/** The layout of a saved view, or the default layout for the standard view (or a view that is gone). */
function viewLayout(
  saved: TableViews | undefined,
  name: string | null,
  defaults: TableLayout,
): TableLayout {
  const v = name ? saved?.views.find((x) => x.name === name) : undefined;
  if (!v) return defaults;
  // A view saved without a sort keeps no sort; the default sort only belongs to the standard view.
  return { sort: null, ...v.layout };
}

/** Drags a header to a new place (pointer events: HTML drag and drop is taken by Tauri's file drop on Windows). */
function startColumnDrag(
  e: React.PointerEvent<HTMLTableCellElement>,
  key: string,
  onDrop: (d: { key: string; at: number } | null) => void,
  onMove: (before: string | null) => void,
) {
  if (e.button > 0) return;
  if ((e.target as HTMLElement).closest(".col-resize, .col-view-btn, input, select")) return;
  const tr = e.currentTarget.parentElement;
  if (!tr) return;
  const startX = e.clientX;
  let dragging = false;
  let target = -1;
  let heads: HTMLElement[] = [];
  const move = (ev: PointerEvent) => {
    if (!dragging && Math.abs(ev.clientX - startX) < 6) return;
    if (!dragging) {
      dragging = true;
      heads = [...tr.querySelectorAll<HTMLElement>(":scope > th[data-col-key]")];
      document.body.classList.add("col-dragging");
    }
    let at = heads.length;
    for (let i = 0; i < heads.length; i++) {
      const r = heads[i]!.getBoundingClientRect();
      if (ev.clientX < r.left + r.width / 2) {
        at = i;
        break;
      }
    }
    if (at !== target) {
      target = at;
      onDrop({ key, at });
    }
  };
  const stopClick = (ev: Event) => {
    ev.stopPropagation();
    ev.preventDefault();
  };
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    document.body.classList.remove("col-dragging");
    onDrop(null);
    if (!dragging) return;
    // The click that follows the drag must not open the column menu.
    window.addEventListener("click", stopClick, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", stopClick, { capture: true }), 0);
    const before = heads[target]?.dataset.colKey ?? null;
    if (before !== key) onMove(before);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}

/** The handle at a header's right edge: drag to resize, double-click for automatic width, arrow keys by 16 px. */
function ResizeHandle({
  label,
  width,
  onWidth,
}: {
  label: string;
  width: number | undefined;
  onWidth(w: number | null): void;
}) {
  return (
    <span
      className="col-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label={`Bredde på ${label}`}
      aria-valuenow={width}
      title="Træk for at ændre bredden. Dobbeltklik for automatisk bredde."
      tabIndex={0}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onWidth(null);
      }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        const th = e.currentTarget.closest("th");
        const cur = width ?? (th?.getBoundingClientRect().width || 120);
        onWidth(cur + (e.key === "ArrowRight" ? 16 : -16));
      }}
      onPointerDown={(e) => {
        if (e.button > 0) return;
        e.stopPropagation();
        e.preventDefault();
        const th = e.currentTarget.closest("th");
        if (!th) return;
        const startX = e.clientX;
        const startW = th.getBoundingClientRect().width;
        let w = startW;
        document.body.classList.add("col-resizing");
        const move = (ev: PointerEvent) => {
          w = clampWidth(startW + ev.clientX - startX);
          th.style.width = `${w}px`;
          th.style.minWidth = `${w}px`;
        };
        const up = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
          window.removeEventListener("pointercancel", up);
          document.body.classList.remove("col-resizing");
          if (w !== startW) onWidth(w);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", up);
      }}
    />
  );
}

function ColumnHeader<T>({
  col,
  rows,
  columns,
  state,
  setState,
  className,
  extra,
  width,
  onWidth,
  onMove,
  onDrop,
  dropClass,
  viewButton,
}: {
  col: ColumnDef<T>;
  rows: T[];
  columns: ColumnDef<T>[];
  state: TableState;
  setState: React.Dispatch<React.SetStateAction<TableState>>;
  className?: string;
  extra?: ReactNode;
  width?: number;
  onWidth(w: number | null): void;
  onMove(before: string | null): void;
  onDrop(d: { key: string; at: number } | null): void;
  dropClass: string;
  viewButton: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const sorted = state.sort?.key === col.key ? state.sort.dir : 0;
  const filtered = isActive(state.filters[col.key]);
  const cls =
    [className, col.num ? "num" : "", "col-th", viewButton ? "col-th-last" : ""]
      .filter(Boolean)
      .join(" ") + dropClass;
  const style = width ? { width, minWidth: width } : undefined;
  const common = {
    // The header's name is the column's, not the view button's or the resize handle's.
    "aria-label": col.label,
    className: cls,
    style,
    "data-col-key": col.key,
    onPointerDown: (e: React.PointerEvent<HTMLTableCellElement>) =>
      startColumnDrag(e, col.key, onDrop, onMove),
  };
  const tail = (
    <>
      {viewButton}
      <ResizeHandle label={col.label} width={width} onWidth={onWidth} />
    </>
  );
  if (col.menu === false)
    return (
      <th {...common}>
        {col.label}
        {extra}
        {tail}
      </th>
    );
  return (
    <th {...common} aria-sort={sorted === 1 ? "ascending" : sorted === -1 ? "descending" : "none"}>
      <button
        ref={btn}
        type="button"
        className={`sort-head col-head${filtered ? " filtered" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Sortér og filtrér. Træk for at flytte kolonnen."
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
      >
        {col.label}
        <span aria-hidden="true">{sorted === 1 ? " ▲" : sorted === -1 ? " ▼" : ""}</span>
        {filtered && (
          <Filter className="col-head-filter" size={12} role="img" aria-label="filtreret" />
        )}
        <span className="col-head-caret" aria-hidden="true" />
      </button>
      {extra}
      {tail}
      {open && (
        <ColumnMenu
          anchor={btn.current}
          col={col}
          rows={rows}
          columns={columns}
          state={state}
          onSort={(dir) => setState((s) => ({ ...s, sort: { key: col.key, dir } }))}
          onFilter={(f) =>
            setState((s) => {
              const filters = { ...s.filters };
              if (f && isActive(f)) filters[col.key] = f;
              else delete filters[col.key];
              return { ...s, filters };
            })
          }
          onClose={() => {
            setOpen(false);
            btn.current?.focus();
          }}
        />
      )}
    </th>
  );
}

function ColumnMenu<T>({
  anchor,
  col,
  rows,
  columns,
  state,
  onSort,
  onFilter,
  onClose,
}: {
  anchor: HTMLElement | null;
  col: ColumnDef<T>;
  rows: T[];
  columns: ColumnDef<T>[];
  state: TableState;
  onSort(dir: 1 | -1): void;
  onFilter(f: ColumnFilter | null): void;
  onClose(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const current = state.filters[col.key];
  const entries = useMemo(
    () => checklist(rows, col, columns, state.filters),
    [rows, col, columns, state.filters],
  );
  const [text, setText] = useState(current?.text ?? "");
  const [search, setSearch] = useState("");
  const [checked, setChecked] = useState<Set<string>>(
    () => new Set(current?.values ?? entries.map((e) => e.value)),
  );
  const visible = search.trim()
    ? entries.filter((e) => e.label.toLowerCase().includes(search.trim().toLowerCase()))
    : entries;
  // A long checklist (a transaction list has thousands of values) lists the first ones and "Vis alle",
  // unless the setting under Indstillinger says to list them all (wish 13.12.2026).
  const session = useContext(SessionContext);
  const [showAllSetting, setShowAllSetting] = useState(showAllValuesCache);
  useEffect(() => {
    if (!session) return;
    let live = true;
    getFilterShowAllValues(session.archive.db)
      .then((on) => {
        showAllValuesCache = on;
        if (live) setShowAllSetting(on);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [session]);
  const [expanded, setExpanded] = useState(false);
  const listed = showAllSetting || expanded ? visible : visible.slice(0, FILTER_LIST_PAGE);
  const allVisibleChecked = visible.length > 0 && visible.every((e) => checked.has(e.value));
  const someVisibleChecked = visible.some((e) => checked.has(e.value));
  const [asc, desc] = sortLabels(col.type);
  const close = useRef(onClose);
  close.current = onClose;

  // Below the header, kept inside the window.
  useLayoutEffect(() => {
    const r = anchor?.getBoundingClientRect();
    const w = ref.current?.offsetWidth ?? 280;
    const h = ref.current?.offsetHeight ?? 400;
    if (!r) return;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    const below = r.bottom + 4;
    const top =
      below + h > window.innerHeight - 8 ? Math.max(8, window.innerHeight - h - 8) : below;
    setPos({ top, left });
  }, [anchor]);

  // Closes on a click outside, on scrolling the page behind it and when the window is resized.
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("button")?.focus();
    const outside = (e: Event) => {
      if (ref.current?.contains(e.target as Node) || anchor?.contains(e.target as Node)) return;
      close.current();
    };
    const resize = () => close.current();
    document.addEventListener("mousedown", outside);
    document.addEventListener("scroll", outside, true);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("scroll", outside, true);
      window.removeEventListener("resize", resize);
    };
  }, [anchor]);

  const apply = () => {
    const all = entries.map((e) => e.value);
    // With a search, OK keeps the checked entries among the search results (as in Excel).
    const chosen = search.trim()
      ? visible.filter((e) => checked.has(e.value)).map((e) => e.value)
      : all.filter((v) => checked.has(v));
    const values = !search.trim() && chosen.length === all.length ? undefined : chosen;
    onFilter({ text: text.trim() || undefined, values });
    onClose();
  };
  const toggleVisible = (on: boolean) =>
    setChecked((s) => {
      const next = new Set(s);
      for (const e of visible) {
        if (on) next.add(e.value);
        else next.delete(e.value);
      }
      return next;
    });

  return createPortal(
    <div
      ref={ref}
      className="col-menu"
      role="dialog"
      aria-label={`Sortér og filtrér ${col.label}`}
      style={{ top: pos.top, left: pos.left }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          // Only the menu closes, not a dialog the table is in.
          e.stopPropagation();
          e.preventDefault();
          onClose();
        }
      }}
    >
      <button
        type="button"
        className="col-menu-item"
        onClick={() => {
          onSort(1);
          onClose();
        }}
      >
        <ArrowDownAZ size={16} aria-hidden="true" />
        {asc}
      </button>
      <button
        type="button"
        className="col-menu-item"
        onClick={() => {
          onSort(-1);
          onClose();
        }}
      >
        <ArrowUpAZ size={16} aria-hidden="true" />
        {desc}
      </button>
      <hr />
      <button
        type="button"
        className="col-menu-item"
        disabled={!isActive(current)}
        onClick={() => {
          onFilter(null);
          onClose();
        }}
      >
        <FilterX size={16} aria-hidden="true" />
        Ryd filter fra “{col.label}”
      </button>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <label className="col-menu-label">
          Tekstfilter (indeholder)
          <input
            type="search"
            aria-label={`Tekstfilter for ${col.label}`}
            placeholder="Indeholder…"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <input
          type="search"
          className="col-menu-search"
          aria-label={`Søg i værdier for ${col.label}`}
          placeholder="Søg"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="col-menu-list" role="group" aria-label={`Værdier for ${col.label}`}>
          <label className="col-menu-check">
            <input
              type="checkbox"
              checked={allVisibleChecked}
              ref={(el) => {
                if (el) el.indeterminate = someVisibleChecked && !allVisibleChecked;
              }}
              onChange={(e) => toggleVisible(e.target.checked)}
            />
            {search.trim() ? "(Markér alle søgeresultater)" : "(Markér alle)"}
          </label>
          {listed.map((e) => (
            <label key={e.value} className="col-menu-check">
              <input
                type="checkbox"
                checked={checked.has(e.value)}
                onChange={(ev) =>
                  setChecked((s) => {
                    const next = new Set(s);
                    if (ev.target.checked) next.add(e.value);
                    else next.delete(e.value);
                    return next;
                  })
                }
              />
              <span>{e.label}</span>
            </label>
          ))}
          {visible.length > listed.length && (
            <p className="small muted">
              Viser {listed.length.toLocaleString("da-DK")} af{" "}
              {visible.length.toLocaleString("da-DK")}.{" "}
              <button type="button" className="link" onClick={() => setExpanded(true)}>
                Vis alle
              </button>{" "}
              eller søg for at finde flere.
            </p>
          )}
          {visible.length === 0 && <p className="small muted">Ingen værdier.</p>}
        </div>
        <div className="row col-menu-actions">
          <button type="submit" className="primary">
            OK
          </button>
          <button type="button" onClick={onClose}>
            Annullér
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
