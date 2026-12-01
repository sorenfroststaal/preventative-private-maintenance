/** Dialog that decides how a data element is shown: name, parameter, display, colour, axis and style. */
import { useState } from "react";
import type { SeriesDisplay, TimelineSeries, TimelineSource } from "@ppm/core";
import { Modal } from "../ui";
import { colorCss, COLOR_CHOICES } from "./chartMath";

export const DISPLAY_LABEL: Record<SeriesDisplay, string> = { bar: "Søjler", line: "Kurve", area: "Område", step: "Trappe", markers: "Markører" };

const toHex = (c: string | null): string => (c && c.startsWith("#") ? c : "#3366aa");

export function SeriesDialog({
  series,
  source,
  isNew,
  autoColor,
  onSave,
  onClose,
}: {
  series: TimelineSeries;
  source: TimelineSource | undefined;
  isNew: boolean;
  /** The colour the series gets when it has none of its own. */
  autoColor: string;
  onSave(s: TimelineSeries): void;
  onClose(): void;
}) {
  const [s, setS] = useState<TimelineSeries>(series);
  const set = (patch: Partial<TimelineSeries>) => setS((x) => ({ ...x, ...patch }));
  const missing = source?.params.find((p) => p.required && !s.params[p.key]);
  const displays = source?.displays ?? ["bar", "line", "area", "step"];
  const preview = colorCss(s.color) ?? autoColor;

  return (
    <Modal title={isNew ? `Tilføj ${source?.label ?? "dataelement"}` : `Visning: ${s.label || source?.label || "serie"}`} onClose={onClose}>
      <form
        className="ot-dialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (!missing) onSave({ ...s, label: s.label?.trim() ? s.label.trim() : null });
        }}
      >
        {source && <p className="muted small">{source.description}</p>}
        {source?.params.map((p) => (
          <label key={p.key}>
            {p.label}
            <select value={s.params[p.key] ?? ""} onChange={(e) => set({ params: { ...s.params, [p.key]: e.target.value } })}>
              <option value="">{p.required ? "Vælg …" : "Alle"}</option>
              {p.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            {p.required && p.options.length === 0 && <span className="small muted">Der er ingen at vælge imellem endnu.</span>}
          </label>
        ))}
        <label>
          Navn i forklaringen
          <input value={s.label ?? ""} placeholder="Automatisk" maxLength={80} onChange={(e) => set({ label: e.target.value })} />
        </label>
        <fieldset className="ot-fieldset">
          <legend>Visning</legend>
          <div className="segmented" role="group" aria-label="Visning">
            {displays.map((d) => (
              <button type="button" key={d} aria-pressed={s.display === d} onClick={() => set({ display: d })}>
                {DISPLAY_LABEL[d]}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="ot-fieldset">
          <legend>Farve</legend>
          <div className="ot-colors" role="group" aria-label="Farve">
            <button type="button" className="ot-color auto" aria-pressed={s.color === null} onClick={() => set({ color: null })} aria-label="Automatisk farve" title="Automatisk farve">
              <span style={{ background: autoColor }} />
            </button>
            {COLOR_CHOICES.map((c) => (
              <button type="button" key={c.value} className="ot-color" aria-pressed={s.color === c.value} onClick={() => set({ color: c.value })} aria-label={c.label} title={c.label}>
                <span style={{ background: colorCss(c.value)! }} />
              </button>
            ))}
            <label className="inline ot-custom-color" title="Egen farve">
              <input type="color" value={toHex(s.color)} onChange={(e) => set({ color: e.target.value })} aria-label="Egen farve" />
              Egen
            </label>
          </div>
          <div className="ot-preview" aria-hidden="true">
            <svg width="120" height="28">
              {s.display === "bar" ? (
                <>
                  <rect x="10" y="12" width="14" height="14" rx="3" style={{ fill: preview }} />
                  <rect x="34" y="6" width="14" height="20" rx="3" style={{ fill: preview }} />
                  <rect x="58" y="16" width="14" height="10" rx="3" style={{ fill: preview }} />
                </>
              ) : s.display === "markers" ? (
                [16, 48, 70, 100].map((x) => <path key={x} d={`M${x},9 l5,5 l-5,5 l-5,-5 Z`} style={{ fill: preview }} />)
              ) : (
                <path d="M4,22 C30,4 50,24 70,12 S100,6 116,10" fill="none" strokeWidth="2.5" strokeDasharray={s.dashed ? "6 4" : undefined} style={{ stroke: preview }} />
              )}
            </svg>
          </div>
        </fieldset>
        {s.display !== "markers" && (
          <>
            <label>
              Akse
              <select value={s.axis} onChange={(e) => set({ axis: e.target.value as TimelineSeries["axis"] })}>
                <option value="auto">Automatisk (efter enhed)</option>
                <option value="left">Venstre</option>
                <option value="right">Højre</option>
              </select>
            </label>
            <div className="ot-checks">
              <label className="inline">
                <input type="checkbox" checked={s.cumulative} onChange={(e) => set({ cumulative: e.target.checked })} /> Løbende total (kumuleret)
              </label>
              {s.display !== "bar" && (
                <>
                  <label className="inline">
                    <input type="checkbox" checked={s.dashed} onChange={(e) => set({ dashed: e.target.checked })} /> Stiplet linje
                  </label>
                  <label className="inline">
                    <input type="checkbox" checked={s.smooth} onChange={(e) => set({ smooth: e.target.checked })} /> Blød kurve
                  </label>
                </>
              )}
            </div>
          </>
        )}
        <div className="row">
          <button className="primary" type="submit" disabled={!!missing} title={missing ? `Vælg ${missing.label.toLowerCase()} først` : undefined}>
            {isNew ? "Tilføj til tidslinjen" : "Gem visning"}
          </button>
          <button type="button" onClick={onClose}>
            Annullér
          </button>
        </div>
      </form>
    </Modal>
  );
}
