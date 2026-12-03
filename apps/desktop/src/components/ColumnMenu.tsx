import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowDownAZ, ArrowUpAZ, Filter, FilterX } from "lucide-react";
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

/** Entries shown in a checklist before the user has to search (a long transaction list has thousands). */
const MAX_ENTRIES = 300;

export interface ColumnTable<T> {
  /** The rows that pass every column filter, in the chosen sort order. */
  rows: T[];
  /** The number of rows before the column filters. */
  total: number;
  state: TableState;
  /** The header cell of a column, with the Excel-style menu. */
  head(key: string, opts?: { className?: string; children?: ReactNode }): ReactNode;
  /** Every column's header cell, in order. */
  heads(): ReactNode[];
  /** True while a column has a filter. */
  filtering: boolean;
  /** Clears every column filter (the sort stays). */
  clearFilters(): void;
  /** For trees and other custom orders: does the row pass the column filters, and the sibling comparator. */
  keep(row: T): boolean;
  compare: ((a: T, b: T) => number) | undefined;
}

/**
 * Sort and filter for a table, the same way in every table: click a column header to sort A–Å or Å–A,
 * filter on text, tick values in a checklist or clear the column's filter (as in Excel).
 */
export function useColumnTable<T>(rows: T[], columns: ColumnDef<T>[], opts: { sort?: SortState | null } = {}): ColumnTable<T> {
  const [state, setState] = useState<TableState>({ sort: opts.sort ?? null, filters: {} });
  const shown = useMemo(() => applyTable(rows, columns, state), [rows, columns, state]);
  const sortCol = state.sort ? columns.find((c) => c.key === state.sort!.key) : undefined;
  const head = (key: string, o: { className?: string; children?: ReactNode } = {}) => {
    const col = columns.find((c) => c.key === key);
    if (!col) return null;
    return <ColumnHeader key={key} col={col} rows={rows} columns={columns} state={state} setState={setState} className={o.className} extra={o.children} />;
  };
  return {
    rows: shown,
    total: rows.length,
    state,
    head,
    heads: () => columns.map((c) => head(c.key)),
    filtering: anyActive(state),
    clearFilters: () => setState((s) => ({ ...s, filters: {} })),
    keep: (r) => passes(r, columns, state.filters),
    compare: sortCol && state.sort ? comparator(sortCol, state.sort.dir) : undefined,
  };
}

function ColumnHeader<T>({
  col,
  rows,
  columns,
  state,
  setState,
  className,
  extra,
}: {
  col: ColumnDef<T>;
  rows: T[];
  columns: ColumnDef<T>[];
  state: TableState;
  setState: React.Dispatch<React.SetStateAction<TableState>>;
  className?: string;
  extra?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const sorted = state.sort?.key === col.key ? state.sort.dir : 0;
  const filtered = isActive(state.filters[col.key]);
  const cls = [className, col.num ? "num" : ""].filter(Boolean).join(" ") || undefined;
  if (col.menu === false)
    return (
      <th className={cls}>
        {col.label}
        {extra}
      </th>
    );
  return (
    <th className={cls} aria-sort={sorted === 1 ? "ascending" : sorted === -1 ? "descending" : "none"}>
      <button
        ref={btn}
        type="button"
        className={`sort-head col-head${filtered ? " filtered" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Sortér og filtrér"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
      >
        {col.label}
        <span aria-hidden="true">{sorted === 1 ? " ▲" : sorted === -1 ? " ▼" : ""}</span>
        {filtered && <Filter className="col-head-filter" size={12} aria-label="filtreret" />}
        <span className="col-head-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {extra}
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
  const entries = useMemo(() => checklist(rows, col, columns, state.filters), [rows, col, columns, state.filters]);
  const [text, setText] = useState(current?.text ?? "");
  const [search, setSearch] = useState("");
  const [checked, setChecked] = useState<Set<string>>(() => new Set(current?.values ?? entries.map((e) => e.value)));
  const visible = search.trim() ? entries.filter((e) => e.label.toLowerCase().includes(search.trim().toLowerCase())) : entries;
  const listed = visible.slice(0, MAX_ENTRIES);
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
    const top = below + h > window.innerHeight - 8 ? Math.max(8, window.innerHeight - h - 8) : below;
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
    const chosen = search.trim() ? visible.filter((e) => checked.has(e.value)).map((e) => e.value) : all.filter((v) => checked.has(v));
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
          <input type="search" aria-label={`Tekstfilter for ${col.label}`} placeholder="Indeholder…" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <input type="search" className="col-menu-search" aria-label={`Søg i værdier for ${col.label}`} placeholder="Søg" value={search} onChange={(e) => setSearch(e.target.value)} />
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
          {visible.length > listed.length && <p className="small muted">Viser {listed.length} af {visible.length}. Søg for at finde flere.</p>}
          {visible.length === 0 && <p className="small muted">Ingen værdier.</p>}
        </div>
        <div className="row col-menu-actions">
          <button type="submit" className="primary">
            OK
          </button>
          <button type="button" onClick={onClose}>
            Annuller
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

/** The "x af y" line and a button that clears every column filter; shown above a filtered table. */
export function FilterStatus({ table, noun }: { table: ColumnTable<unknown> | ColumnTable<never>; noun: string }) {
  const t = table as ColumnTable<unknown>;
  if (!t.filtering) return null;
  return (
    <span className="small muted col-filter-status">
      {t.rows.length} af {t.total} {noun}{" "}
      <button type="button" className="link" onClick={t.clearFilters}>
        Ryd alle filtre
      </button>
    </span>
  );
}
