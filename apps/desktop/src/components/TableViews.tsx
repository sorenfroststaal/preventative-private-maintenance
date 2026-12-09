import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronUp, Columns3 } from "lucide-react";
import { STANDARD_VIEW_NAME, tableXlsx } from "@ppm/core";
import { errorText, SessionContext } from "../app/session";
import type { TableViewControl } from "./ColumnMenu";

/**
 * The view button in a table's last header cell (as SharePoint's view menu): choose a saved view,
 * show or hide columns, move them, reset widths, and save the table as a named view.
 */
export function ViewButton({ view }: { view: TableViewControl }) {
  return (
    <button
      ref={(el) => {
        if (el) view.anchor.current = el;
      }}
      type="button"
      className={`col-view-btn${view.modified ? " modified" : ""}`}
      aria-haspopup="dialog"
      aria-expanded={view.open}
      aria-label="Visninger og kolonner"
      title={`Visning: ${view.activeLabel}${view.modified ? " (ændret)" : ""}`}
      onClick={(e) => {
        e.stopPropagation();
        view.setOpen(!view.open);
      }}
    >
      <Columns3 size={15} aria-hidden="true" />
    </button>
  );
}

export function ViewMenu({ anchor, view, onClose }: { anchor: HTMLElement | null; view: TableViewControl; onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const session = useContext(SessionContext);
  const close = useRef(onClose);
  close.current = onClose;
  const labels = new Map(view.columns.map((c) => [c.key, c.label]));
  const visible = new Set(view.visible);
  const hasWidths = Object.keys(view.widths).some((k) => labels.has(k));

  // Below the button, right-aligned and kept inside the window.
  useLayoutEffect(() => {
    const r = anchor?.getBoundingClientRect();
    if (!r) return;
    const w = ref.current?.offsetWidth ?? 320;
    const h = ref.current?.offsetHeight ?? 480;
    const left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8));
    const below = r.bottom + 4;
    const top = below + h > window.innerHeight - 8 ? Math.max(8, window.innerHeight - h - 8) : below;
    setPos({ top, left });
  }, [anchor]);

  useEffect(() => {
    const outside = (e: Event) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || (t instanceof Element && t.closest(".col-view-btn"))) return;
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
  }, []);

  const run = async (fn: () => Promise<string | null>, after?: () => void) => {
    setBusy(true);
    const err = await fn();
    setBusy(false);
    setError(err);
    if (!err) after?.();
  };

  const views: (string | null)[] = [null, ...view.saved.map((v) => v.name)];

  return createPortal(
    <div
      ref={ref}
      className="col-menu view-menu"
      role="dialog"
      aria-label="Visninger og kolonner"
      style={{ top: pos.top, left: pos.left }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          e.preventDefault();
          onClose();
          anchor?.focus();
        }
      }}
    >
      <div className="view-menu-title">Visning</div>
      <div role="radiogroup" aria-label="Visning" className="view-menu-views">
        {views.map((v) => (
          <label key={v ?? ""} className="col-menu-check">
            <input
              type="radio"
              name="table-view"
              checked={view.active === v}
              onChange={() => {
                setError(null);
                setConfirmDelete(false);
                view.select(v);
              }}
            />
            <span>
              {v ?? STANDARD_VIEW_NAME}
              {view.active === v && view.modified && <span className="muted"> (ændret)</span>}
            </span>
          </label>
        ))}
      </div>
      <hr />
      <div className="view-menu-title">Kolonner</div>
      <ul className="view-menu-cols" aria-label="Kolonner">
        {view.order.map((k, i) => {
          const label = labels.get(k) ?? k;
          const on = visible.has(k);
          return (
            <li key={k}>
              <label className="col-menu-check">
                <input type="checkbox" aria-label={`Vis ${label}`} checked={on} disabled={on && visible.size === 1} onChange={() => view.toggle(k)} />
                <span>{label}</span>
              </label>
              {view.widths[k] && <span className="small muted">{view.widths[k]} px</span>}
              <button type="button" className="view-menu-move" aria-label={`Flyt ${label} til venstre`} title="Flyt til venstre" disabled={i === 0} onClick={() => view.move(k, view.order[i - 1]!)}>
                <ChevronUp size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="view-menu-move"
                aria-label={`Flyt ${label} til højre`}
                title="Flyt til højre"
                disabled={i === view.order.length - 1}
                onClick={() => view.move(k, view.order[i + 2] ?? null)}
              >
                <ChevronDown size={14} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" className="col-menu-item" disabled={!hasWidths} onClick={view.resetWidths}>
        Automatisk bredde på alle kolonner
      </button>
      {session && (
        <button
          type="button"
          className="col-menu-item"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              // Named after the page (and the view), e.g. "Økonomi – Åbne poster-20261209.xlsx".
              const page = document.querySelector(".page-header h1")?.textContent?.trim() || "Tabel";
              const title = view.active ? `${page} – ${view.active}` : page;
              const { columns, rows } = view.sheet();
              const dir = session.archive.path("eksport");
              await session.env.fs.mkdirp(dir);
              const path = session.env.fs.join(dir, `${title}-${session.env.clock.today().replace(/-/g, "")}.xlsx`.replace(/[<>:"/\\|?*]/g, "_"));
              await session.env.fs.writeFile(path, tableXlsx(title, columns, rows));
              setSaved(`${rows.length} rækker er gemt i ${path}`);
            } catch (e) {
              setError(errorText(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Eksportér til Excel
        </button>
      )}
      {saved && (
        <p className="small" role="status">
          {saved}
        </p>
      )}
      <hr />
      {view.canSave ? (
        <>
          {view.active && view.modified && (
            <button type="button" className="col-menu-item" disabled={busy} onClick={() => run(() => view.save(view.active!))}>
              Gem ændringer i “{view.active}”
            </button>
          )}
          <form
            className="view-menu-save"
            onSubmit={(e) => {
              e.preventDefault();
              void run(
                () => view.save(name),
                () => setName(""),
              );
            }}
          >
            <label className="col-menu-label">
              Gem som ny visning
              <input type="text" placeholder="Navn, fx Åbne sager" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
            </label>
            <button type="submit" disabled={busy || !name.trim()}>
              Gem visning
            </button>
          </form>
        </>
      ) : (
        <p className="small muted">Visninger kan ikke gemmes, fordi arkivet er åbnet skrivebeskyttet.</p>
      )}
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
      <div className="row view-menu-actions">
        <button type="button" disabled={!view.modified} onClick={view.reset}>
          Fortryd ændringer
        </button>
        {view.canSave && view.active && (
          <button
            type="button"
            className="danger"
            disabled={busy}
            onClick={() => {
              if (!confirmDelete) return setConfirmDelete(true);
              setConfirmDelete(false);
              void run(() => view.remove(view.active!));
            }}
          >
            {confirmDelete ? "Klik igen for at slette" : `Slet “${view.active}”`}
          </button>
        )}
      </div>
      <p className="small muted view-menu-hint">Træk i en kolonneoverskrift for at flytte den og i dens højre kant for at ændre bredden.</p>
    </div>,
    document.body,
  );
}
