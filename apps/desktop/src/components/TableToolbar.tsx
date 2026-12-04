import type { ReactNode } from "react";
import type { ColumnTable } from "./ColumnMenu";
import { SearchBox } from "./ui";

type AnyTable = Pick<ColumnTable<unknown>, "filtering" | "clearFilters" | "span">;

/**
 * The bar above every table, the same on every page: free-text search, the page's own controls,
 * "x af y …" and "Nulstil filtre" (clears the search and every column filter; the sort stays).
 */
export function TableToolbar({
  search,
  onSearch,
  table,
  total,
  shown,
  noun,
  placeholder,
  onReset,
  children,
  actions,
}: {
  search: string;
  onSearch(v: string): void;
  table: AnyTable;
  /** Rows before the search and the column filters. */
  total: number;
  /** Rows shown. */
  shown: number;
  /** Plural noun for the count, e.g. "arbejdsordrer". */
  noun: string;
  placeholder?: string;
  /** Also clears the page's own filters (e.g. a checkbox). */
  onReset?(): void;
  /** The page's own filters, after the search box. */
  children?: ReactNode;
  /** Buttons at the end of the bar (e.g. "Ny …"). */
  actions?: ReactNode;
}) {
  const filtering = Boolean(search) || table.filtering;
  return (
    <div className="row filters table-toolbar">
      <SearchBox value={search} onChange={onSearch} placeholder={placeholder} />
      {children}
      {total > 0 && <span className="small muted table-count">{filtering ? `${shown} af ${total} ${noun}` : `${total} ${noun}`}</span>}
      {filtering && (
        <button
          type="button"
          className="link"
          onClick={() => {
            onSearch("");
            table.clearFilters();
            onReset?.();
          }}
        >
          Nulstil filtre
        </button>
      )}
      {actions && <span className="table-toolbar-actions">{actions}</span>}
    </div>
  );
}

/** The table row shown when the search and the filters hide every row: "Ingen … passer til filtrene." */
export function NoMatchRow({ span, noun, show }: { span: number; noun: string; show: boolean }) {
  if (!show) return null;
  return (
    <tr className="no-match">
      <td colSpan={span} className="muted">
        Ingen {noun} passer til filtrene.
      </td>
    </tr>
  );
}
