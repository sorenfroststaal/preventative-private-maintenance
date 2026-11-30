import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Tabs; uncontrolled by default, or controlled with `active`/`onChange` (e.g. from the URL). */
export function Tabs({
  tabs,
  initial,
  active: controlled,
  onChange,
}: {
  tabs: { id: string; label: string; content: () => ReactNode }[];
  initial?: string;
  active?: string;
  onChange?(id: string): void;
}) {
  const [own, setOwn] = useState(initial ?? tabs[0]?.id);
  const active = controlled ?? own;
  const setActive = (id: string) => {
    setOwn(id);
    onChange?.(id);
  };
  const current = tabs.find((t) => t.id === active) ?? tabs[0];
  return (
    <div>
      <div className="tabs" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={t.id === current?.id}
            className={t.id === current?.id ? "tab active" : "tab"}
            onClick={() => setActive(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">{current?.content()}</div>
    </div>
  );
}

/** Accessible modal dialog: focus trap entry, Escape closes. */
export function Modal({ title, onClose, children, wide }: { title: string; onClose(): void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  // The latest onClose, so the effect below runs only when the dialog opens and closes. Re-running it on
  // every parent render (onClose is usually a new arrow function) moved focus away from the field being
  // typed in and onto "Luk", where a space closed the dialog and lost the input.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first =
      ref.current?.querySelector<HTMLElement>("input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])") ??
      ref.current?.querySelector<HTMLElement>("button:not(.modal-close)");
    first?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus();
    };
  }, []);
  // Rendered in document.body, so a dialog with a form is never nested inside another form in the DOM
  // (WebKit/WebView2 then submit the inner form natively and reload the app).
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close.current()}>
      <div className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="header-row">
          <h2>{title}</h2>
          <button type="button" className="link modal-close" onClick={() => close.current()} aria-label="Luk">
            Luk
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="muted">{children}</p>;
}

/** Clickable, keyboard-accessible table row. */
export function rowProps(selected: boolean, onSelect: () => void) {
  return {
    className: selected ? "selected" : "",
    tabIndex: 0,
    onClick: onSelect,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onSelect();
      }
    },
  };
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange(v: string): void; placeholder?: string }) {
  return (
    <input
      type="search"
      className="searchbox"
      aria-label={placeholder ?? "Søg"}
      placeholder={placeholder ?? "Søg…"}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export const includesText = (row: Record<string, unknown>, keys: string[], q: string) =>
  !q || keys.some((k) => String(row[k] ?? "").toLowerCase().includes(q.toLowerCase()));

export interface SortState<K extends string> {
  key: K;
  dir: 1 | -1;
}

/**
 * Column sorting for a table: `head(key, label)` renders a clickable header (click again to reverse,
 * aria-sort for screen readers) and `sorted(rows, value)` sorts by the current column. `descFirst`
 * lists columns that start descending (amounts, sizes, dates).
 */
export function useSort<K extends string>(initial: SortState<K>, descFirst: K[] = []) {
  const [sort, setSort] = useState<SortState<K>>(initial);
  const head = (key: K, label: string, opts: { num?: boolean } = {}) => (
    <th className={opts.num ? "num" : undefined} aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" className="sort-head" onClick={() => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: descFirst.includes(key) ? -1 : 1 }))}>
        {label}
        <span aria-hidden="true">{sort.key === key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}</span>
      </button>
    </th>
  );
  function sorted<T>(rows: T[], value: (row: T, key: K) => string | number | null | undefined): T[] {
    return [...rows].sort((x, y) => {
      const a = value(x, sort.key);
      const b = value(y, sort.key);
      if (a == null && b == null) return 0;
      if (a == null) return 1;
      if (b == null) return -1;
      const c = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "da", { numeric: true });
      return c * sort.dir;
    });
  }
  return { sort, setSort, head, sorted };
}
