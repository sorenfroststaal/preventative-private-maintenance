import { useEffect, useRef, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { X } from "lucide-react";
import { registerPanel, rememberClosed } from "../lib/detailPanel";

/**
 * The detail panel to the right of a list, the same on every page: the title, the page's own
 * actions (e.g. Arkivér), and Luk. Escape closes it too, unless a dialog or a menu is open or a
 * field has focus (there Escape belongs to the field).
 */
export function DetailPanel({
  title,
  label,
  onClose,
  actions,
  wide,
  className,
  children,
}: {
  title: ReactNode;
  /** The panel's accessible name; default the title when it is text. */
  label?: string;
  onClose(): void;
  /** Buttons next to Luk, typically <ArchiveButton />. */
  actions?: ReactNode;
  wide?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  // Closing remembers the panel, so Detaljepanel in the status bar can open it again (ønske 14.12.2026).
  const location = useLocation();
  const where = useRef({ path: location.pathname, search: location.search });
  where.current = { path: location.pathname, search: location.search };
  const close = useRef(onClose);
  close.current = () => {
    rememberClosed(where.current.path, where.current.search);
    onClose();
  };
  useEffect(() => registerPanel(() => close.current()), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector(".modal-backdrop, .col-menu, .view-menu, .party-pop")) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName))) return;
      close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const name = label ?? (typeof title === "string" ? title : undefined);
  return (
    <aside className={["detail", wide ? "wide-detail" : "", className ?? ""].filter(Boolean).join(" ")} aria-label={name}>
      <div className="header-row detail-header">
        <h2>{title}</h2>
        <div className="detail-actions">
          {actions}
          <button type="button" className="icon-button detail-close no-print" onClick={() => close.current()} aria-label="Luk panelet" title="Luk (Esc)">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      {children}
    </aside>
  );
}
