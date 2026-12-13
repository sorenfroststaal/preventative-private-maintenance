import { FileText, Minus, Monitor, Plus, Printer } from "lucide-react";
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
import { useStatusInfo } from "../lib/statusInfo";

/**
 * The status bar at the bottom of the window, as in Office: version on the left, then a page's
 * own info (e.g. "Viser X af Y posteringer"); view
 * (Normal/Sidelayout), orientation, print and zoom on the right.
 */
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
      {info && (
        <span className="statusbar-info" role="status" title="Antal posteringer, der vises, ud af alle, der passer til perioden og søgningen">
          {info}
        </span>
      )}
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
