import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FileText, Minus, Monitor, PanelRight, Plus, Printer, X } from "lucide-react";
import { closeOpenPanel, currentAddress, lastClosed, reopenPanel, useDetailPanelState } from "../lib/detailPanel";
import { printPage, setPage, usePage, type Orientation } from "../lib/printing";
import {
  setZoom,
  useZoom,
  zoomIn,
  zoomOut,
  zoomPercent,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_STEPS,
} from "../lib/zoom";
import { useStatusInfo, type StatusInfo } from "../lib/statusInfo";

/**
 * The status bar at the bottom of the window, as in Office: version on the left, then a page's
 * own info (e.g. "Viser X af Y posteringer"); view
 * (Normal/Sidelayout), orientation, print and zoom on the right.
 */
/**
 * Detaljepanel: shows whether the detail panel is open, closes it, and opens the last closed one on this
 * page again (ønske 14.12.2026). Disabled when the page has no panel to show.
 */
function DetailPanelToggle() {
  const { open } = useDetailPanelState();
  // Re-render when the page changes, so the button knows whether this page has a closed panel.
  const [, setHash] = useState(0);
  useEffect(() => {
    const on = () => setHash((n) => n + 1);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const again = lastClosed(currentAddress().path);
  const title = open ? "Luk detaljepanelet" : again ? "Vis detaljepanelet igen" : "Detaljepanel: vælg en række for at åbne det";
  return (
    <button
      type="button"
      aria-pressed={open}
      aria-label="Detaljepanel"
      title={title}
      disabled={!open && !again}
      onClick={() => (open ? closeOpenPanel() : reopenPanel())}
    >
      <PanelRight size={16} aria-hidden="true" />
    </button>
  );
}

export function StatusBar({ version }: { version: string }) {
  const zoom = useZoom();
  const page = usePage();
  const info = useStatusInfo();
  const steps: number[] = ZOOM_STEPS.includes(zoom as (typeof ZOOM_STEPS)[number])
    ? [...ZOOM_STEPS]
    : [...ZOOM_STEPS, zoom].sort((a, b) => a - b);
  return (
    <footer className="statusbar" aria-label="Statuslinje">
      <span className="statusbar-version" title="Programversion">
        PPM version {version}
      </span>
      {info && <StatusInfoArea info={info} />}
      <div className="statusbar-tools">
        <div className="statusbar-group" role="group" aria-label="Visning">
          <button
            type="button"
            aria-pressed={page.view === "normal"}
            aria-label="Normal visning"
            title="Normal visning"
            onClick={() => setPage({ view: "normal" })}
          >
            <Monitor size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-pressed={page.view === "page"}
            aria-label="Sidelayout"
            title="Sidelayout: vis siden, som den bliver udskrevet"
            onClick={() => setPage({ view: "page" })}
          >
            <FileText size={16} aria-hidden="true" />
          </button>
          <DetailPanelToggle />
        </div>
        <span className="statusbar-sep" aria-hidden="true" />
        <select
          aria-label="Papirretning"
          title="Papirretning ved udskrift"
          value={page.orientation}
          onChange={(e) => setPage({ orientation: e.target.value as Orientation })}
        >
          <option value="portrait">Stående</option>
          <option value="landscape">Liggende</option>
        </select>
        <button
          type="button"
          className="statusbar-print"
          title="Udskriv det, der vises (Ctrl+P)"
          onClick={printPage}
        >
          <Printer size={16} aria-hidden="true" /> Udskriv
        </button>
        <span className="statusbar-sep" aria-hidden="true" />
        <div className="statusbar-group statusbar-zoom" role="group" aria-label="Zoom">
          <button
            type="button"
            aria-label="Zoom ud"
            title="Zoom ud (Ctrl+−)"
            disabled={zoom <= ZOOM_MIN}
            onClick={zoomOut}
          >
            <Minus size={16} aria-hidden="true" />
          </button>
          <input
            type="range"
            aria-label="Zoomniveau"
            aria-valuetext={zoomPercent(zoom)}
            min={ZOOM_MIN * 100}
            max={ZOOM_MAX * 100}
            step={5}
            value={Math.round(zoom * 100)}
            onChange={(e) => setZoom(Number(e.target.value) / 100)}
            onDoubleClick={() => setZoom(1)}
            title="Træk for at zoome; dobbeltklik for 100 %"
          />
          <button
            type="button"
            aria-label="Zoom ind"
            title="Zoom ind (Ctrl++)"
            disabled={zoom >= ZOOM_MAX}
            onClick={zoomIn}
          >
            <Plus size={16} aria-hidden="true" />
          </button>
          <select
            aria-label="Zoom i procent"
            title="Zoom (Ctrl+0 giver 100 %)"
            value={String(zoom)}
            onChange={(e) => setZoom(Number(e.target.value))}
          >
            {steps.map((s) => (
              <option key={s} value={String(s)}>
                {zoomPercent(s)}
              </option>
            ))}
          </select>
        </div>
      </div>
    </footer>
  );
}

/**
 * A page's info in the status bar. With a menu it is a button that opens the menu above the
 * status bar (wish 13.12.2026: click "Viser X af Y posteringer" to change the list's limit).
 * Escape, the close button or a click outside closes it.
 */
function StatusInfoArea({ info }: { info: StatusInfo }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const Menu = info.menu;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !menu.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);
  if (!Menu) {
    return (
      <span className="statusbar-info" role="status">
        {info.text}
      </span>
    );
  }
  const title = info.menuTitle ?? "Indstillinger";
  return (
    <div className="statusbar-info" ref={box}>
      <button
        type="button"
        className="statusbar-info-button"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`${title}: klik for at ændre`}
        onClick={() => setOpen((o) => !o)}
      >
        <span role="status">{info.text}</span>
      </button>
      {/* In a portal, so the status bar's compact button styles don't reach the menu. */}
      {open &&
        createPortal(
          <div className="statusbar-menu" role="dialog" aria-label={title} ref={menu}>
            <button
              type="button"
              className="statusbar-menu-close"
              aria-label="Luk"
              title="Luk (Escape)"
              onClick={() => setOpen(false)}
            >
              <X size={16} aria-hidden="true" />
            </button>
            <Menu />
          </div>,
          document.body,
        )}
    </div>
  );
}
