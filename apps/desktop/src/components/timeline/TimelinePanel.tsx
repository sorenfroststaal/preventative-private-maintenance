/**
 * The timeline at the top of Overblik (AFVIGELSER F59): a combined chart with saved layouts, period and
 * bucket filters, an account filter, a person/household filter, a table view and an edit mode where data elements are dragged
 * (or added with a button) into the chart and each series' display is chosen.
 * All data and storage go through @ppm/core; layouts are settings and therefore part of every backup.
 */
import { useEffect, useMemo, useState, type DragEvent } from "react";
import { useNavigate } from "react-router-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  activeTimelineLayout,
  deleteTimelineLayout,
  listTimelineLayouts,
  saveTimelineLayout,
  seriesHasPoints,
  setActiveTimelineLayout,
  timelineAccounts,
  timelineData,
  timelineSources,
  type Granularity,
  type TimelineLayout,
  type TimelineRange,
  type TimelineSeries,
  type TimelineSource,
} from "@ppm/core";
import { ArrowDown, ArrowUp, BarChart3, Eye, EyeOff, GripVertical, Pencil, Plus, Table2, Trash2, ZoomOut } from "lucide-react";
import { errorText, useSession } from "../../app/session";
import { useToast } from "../../layout/Shell";
import { Modal } from "../ui";
import { moduleStyle } from "../visual";
import { PartyFilter } from "../PartyFilter";
import { DISPLAY_LABEL, SeriesDialog } from "./SeriesDialog";
import { TimelineChart, TimelineTable } from "./TimelineChart";
import { seriesColors } from "./chartMath";
import "./timeline.css";
import { Loading } from "../QueryState";

const SOURCE_MIME = "application/x-ppm-timeline-source";
const ROW_MIME = "application/x-ppm-timeline-row";
const READ_ONLY_HINT = "Arkivet er åbnet skrivebeskyttet, fordi det er lavet med en nyere version af programmet. Installér den nyeste version.";

const PERIODS: { id: string; label: string; range: (ahead: number) => TimelineRange }[] = [
  { id: "3", label: "3 mdr.", range: (ahead) => ({ kind: "relative", back: 3, ahead }) },
  { id: "6", label: "6 mdr.", range: (ahead) => ({ kind: "relative", back: 6, ahead }) },
  { id: "12", label: "12 mdr.", range: (ahead) => ({ kind: "relative", back: 12, ahead }) },
  { id: "24", label: "2 år", range: (ahead) => ({ kind: "relative", back: 24, ahead }) },
  { id: "60", label: "5 år", range: (ahead) => ({ kind: "relative", back: 60, ahead }) },
  { id: "ytd", label: "I år", range: (ahead) => ({ kind: "ytd", ahead }) },
];
const periodId = (r: TimelineRange) => (r.kind === "ytd" ? "ytd" : r.kind === "relative" ? String(r.back) : "custom");
const GRAN: { id: Granularity; label: string }[] = [
  { id: "week", label: "Uge" },
  { id: "month", label: "Måned" },
  { id: "quarter", label: "Kvartal" },
];

const strip = (l: TimelineLayout) => JSON.stringify({ ...l, updated_at: null });

export function TimelinePanel() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const today = session.env.clock.today();
  const readOnly = session.archive.readOnly;
  const db = session.archive.db;

  const layoutsQ = useQuery({ queryKey: ["timeline-layouts"], queryFn: () => listTimelineLayouts(db) });
  const activeQ = useQuery({ queryKey: ["timeline-active", session.user.id], queryFn: () => activeTimelineLayout(db, session.user.id) });
  const sourcesQ = useQuery({ queryKey: ["timeline-sources"], queryFn: () => timelineSources(db) });
  const accountsQ = useQuery({ queryKey: ["timeline-accounts"], queryFn: () => timelineAccounts(db) });

  const [work, setWork] = useState<TimelineLayout | null>(null);
  const navigate = useNavigate();
  const [zoom, setZoom] = useState<{ from: string; to: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [table, setTable] = useState(false);
  const [dialog, setDialog] = useState<{ series: TimelineSeries; isNew: boolean } | null>(null);
  const [dropOver, setDropOver] = useState(false);
  const [saveAs, setSaveAs] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [rowDrag, setRowDrag] = useState<string | null>(null);

  // A newly chosen (or reloaded) layout replaces the working copy.
  const active = activeQ.data;
  useEffect(() => {
    if (active) {
      setWork(active);
      setZoom(null);
    }
  }, [active]);

  const saved = layoutsQ.data?.find((l) => l.id === work?.id);
  const dirty = !!work && (!saved || strip(saved) !== strip(work));
  const sources = useMemo(() => sourcesQ.data ?? [], [sourcesQ.data]);
  const sourceById = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);

  const dataQ = useQuery({
    queryKey: ["timeline-data", work, zoom, today, session.user.id],
    queryFn: () => timelineData(db, work!, { today, userId: session.user.id, override: zoom ?? undefined }),
    enabled: !!work,
    placeholderData: keepPreviousData,
  });

  const refreshLayouts = () => Promise.all([qc.invalidateQueries({ queryKey: ["timeline-layouts"] }), qc.invalidateQueries({ queryKey: ["timeline-active"] })]);
  const save = useMutation({
    mutationFn: async (l: TimelineLayout) => {
      const stored = await saveTimelineLayout(session.ctx(), l);
      await setActiveTimelineLayout(session.ctx(), stored.id);
      return stored;
    },
    onSuccess: async (l) => {
      toast(`Visningen "${l.name}" er gemt`);
      setSaveAs(null);
      await refreshLayouts();
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  const choose = useMutation({
    mutationFn: async (id: string) => {
      if (!readOnly) await setActiveTimelineLayout(session.ctx(), id);
      return layoutsQ.data?.find((l) => l.id === id);
    },
    onSuccess: async (l) => {
      if (readOnly && l) setWork(l);
      await qc.invalidateQueries({ queryKey: ["timeline-active"] });
    },
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      await deleteTimelineLayout(session.ctx(), id);
    },
    onSuccess: async () => {
      setConfirmDelete(false);
      toast("Visningen er slettet");
      await refreshLayouts();
    },
    onError: (e) => toast(errorText(e), "error"),
  });

  if (!work) {
    return (
      <div className="panel module ot-panel" style={moduleStyle("overview")}>
        <h2>Tidslinje</h2>
        <Loading />
      </div>
    );
  }

  const update = (patch: Partial<TimelineLayout>) => setWork((w) => (w ? { ...w, ...patch } : w));
  const updateSeries = (id: string, patch: Partial<TimelineSeries>) => update({ series: work.series.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const modules = Object.fromEntries(work.series.map((s) => [s.id, sourceById.get(s.source)?.module ?? "overview"]));
  const colors = seriesColors(work.series, modules);
  // A click on a period opens the expense/income detail view when the chart shows money from Økonomi.
  const hasFinance = work.series.some((s) => s.visible && s.source.startsWith("finance."));
  const openPeriod = (i: number) => {
    const b = dataQ.data?.buckets[i];
    if (!b) return;
    const q = new URLSearchParams({ fra: b.start, til: b.end });
    if (work.filters.accountIds.length) q.set("konti", work.filters.accountIds.join(","));
    if (work.filters.partyIds.length) q.set("personer", work.filters.partyIds.join(","));
    navigate(`/okonomi/detaljer?${q.toString()}`);
  };
  // "Skjul kategorier uden punkter": series without a point in the period are left out of chart, table and legend.
  const hasPoints = (s: TimelineSeries) => {
    const d = dataQ.data?.series.find((x) => x.id === s.id);
    return !d || seriesHasPoints(d);
  };
  const shownSeries = work.options.hideEmpty ? work.series.filter(hasPoints) : work.series;
  const shownLayout = shownSeries.length === work.series.length ? work : { ...work, series: shownSeries };
  // The dates in the inputs: a typed period at once, otherwise the period of the data shown (preset or zoom).
  const dates = work.range.kind === "custom" && !zoom ? { from: work.range.from, to: work.range.to } : dataQ.data ? { from: dataQ.data.from, to: dataQ.data.to } : null;
  const setDates = (from: string, to: string) => {
    if (!from || !to) return;
    setZoom(null);
    update({ range: { kind: "custom", from, to } });
  };
  const labelOf = (s: TimelineSeries) => dataQ.data?.series.find((d) => d.id === s.id)?.label ?? s.label ?? sourceById.get(s.source)?.label ?? s.source;
  const ahead = work.range.kind === "custom" ? 0 : work.range.ahead;

  const startAdd = (src: TimelineSource) => {
    if (work.series.length >= 24) {
      toast("Højst 24 serier i en visning", "error");
      return;
    }
    const firstParam = src.params.find((p) => p.required);
    setDialog({
      isNew: true,
      series: {
        id: session.env.newId(),
        source: src.id,
        params: firstParam && firstParam.options[0] ? { [firstParam.key]: firstParam.options[0].value } : {},
        label: null,
        display: src.display,
        color: null,
        axis: "auto",
        cumulative: false,
        dashed: false,
        smooth: true,
        visible: true,
      },
    });
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDropOver(false);
    const src = sourceById.get(e.dataTransfer.getData(SOURCE_MIME));
    if (src) startAdd(src);
  };
  const acceptsSource = (e: DragEvent) => Array.from(e.dataTransfer.types).includes(SOURCE_MIME);

  const move = (id: string, to: number) => {
    const list = [...work.series];
    const from = list.findIndex((s) => s.id === id);
    if (from < 0 || to < 0 || to >= list.length) return;
    const [x] = list.splice(from, 1);
    list.splice(to, 0, x!);
    update({ series: list });
  };

  const groups = [...new Set(sources.map((s) => s.group))];
  const dialogSource = dialog ? sourceById.get(dialog.series.source) : undefined;
  const autoColorFor = (s: TimelineSeries) => seriesColors([...work.series.filter((x) => x.id !== s.id), { ...s, color: null }], { ...modules, [s.id]: sourceById.get(s.source)?.module ?? "overview" })[s.id]!;

  return (
    <div className={`panel module ot-panel${editing ? " editing" : ""}`} style={moduleStyle("overview")} aria-label="Tidslinje" role="region">
      <div className="ot-head">
        <h2>
          <BarChart3 size={18} aria-hidden="true" /> Tidslinje
        </h2>
        <label className="inline ot-layout-pick">
          <span className="sr-only">Visning</span>
          <select value={work.id} onChange={(e) => choose.mutate(e.target.value)} aria-label="Visning">
            {(layoutsQ.data ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        {dirty && <span className="badge ot-dirty">Ikke gemt</span>}
        <span className="ot-head-actions">
          {dirty && (
            <button type="button" onClick={() => saved && setWork(saved)} disabled={!saved}>
              Fortryd
            </button>
          )}
          <button type="button" className={dirty ? "primary" : undefined} onClick={() => save.mutate(work)} disabled={readOnly || !dirty || save.isPending} title={readOnly ? READ_ONLY_HINT : undefined}>
            Gem visning
          </button>
          <button type="button" onClick={() => setSaveAs(`${work.name} (kopi)`)} disabled={readOnly} title={readOnly ? READ_ONLY_HINT : undefined}>
            Gem som ny…
          </button>
          <button type="button" className="ot-icon" aria-pressed={table} onClick={() => setTable(!table)} aria-label="Vis som tabel" title="Vis som tabel">
            <Table2 size={16} aria-hidden="true" />
          </button>
          <button type="button" className="ot-icon" aria-pressed={editing} onClick={() => setEditing(!editing)} aria-label="Tilpas tidslinjen" title="Tilpas tidslinjen">
            <Pencil size={16} aria-hidden="true" />
          </button>
        </span>
      </div>

      <div className="ot-filters">
        <div className="segmented" role="group" aria-label="Periode">
          {PERIODS.map((p) => (
            <button type="button" key={p.id} aria-pressed={!zoom && periodId(work.range) === p.id} onClick={() => (setZoom(null), update({ range: p.range(ahead) }))}>
              {p.label}
            </button>
          ))}
        </div>
        <label className="inline-label">
          Fra
          <input type="date" aria-label="Fra dato" value={dates?.from ?? ""} max={dates?.to} onChange={(e) => setDates(e.target.value, dates?.to ?? e.target.value)} />
        </label>
        <label className="inline-label">
          Til
          <input type="date" aria-label="Til dato" value={dates?.to ?? ""} min={dates?.from} onChange={(e) => setDates(dates?.from ?? e.target.value, e.target.value)} />
        </label>
        <label className="inline">
          Frem
          <select value={ahead} onChange={(e) => update({ range: work.range.kind === "custom" ? work.range : { ...work.range, ahead: Number(e.target.value) } })} disabled={work.range.kind === "custom"} aria-label="Måneder frem i tiden">
            {[0, 1, 3, 6, 12].map((m) => (
              <option key={m} value={m}>
                {m === 0 ? "Ingen" : `${m} mdr.`}
              </option>
            ))}
          </select>
        </label>
        <div className="segmented" role="group" aria-label="Opdeling">
          {GRAN.map((g) => (
            <button type="button" key={g.id} aria-pressed={work.granularity === g.id} onClick={() => update({ granularity: g.id })}>
              {g.label}
            </button>
          ))}
        </div>
        {(accountsQ.data?.length ?? 0) > 1 && (
          <details className="ot-accounts">
            <summary>{work.filters.accountIds.length ? `Konti (${work.filters.accountIds.length})` : "Alle konti"}</summary>
            <div className="ot-pop">
              {accountsQ.data!.map((a) => (
                <label key={a.id} className="inline">
                  <input
                    type="checkbox"
                    checked={work.filters.accountIds.includes(a.id)}
                    onChange={(e) => update({ filters: { ...work.filters, accountIds: e.target.checked ? [...work.filters.accountIds, a.id] : work.filters.accountIds.filter((x) => x !== a.id) } })}
                  />
                  {a.name}
                </label>
              ))}
              {work.filters.accountIds.length > 0 && (
                <button type="button" className="link" onClick={() => update({ filters: { ...work.filters, accountIds: [] } })}>
                  Vis alle konti
                </button>
              )}
            </div>
          </details>
        )}
        <PartyFilter value={work.filters.partyIds} onChange={(ids) => update({ filters: { ...work.filters, partyIds: ids } })} />
        <label className="inline ot-hide-empty">
          <input type="checkbox" checked={work.options.hideEmpty} onChange={(e) => update({ options: { ...work.options, hideEmpty: e.target.checked } })} /> Skjul kategorier uden punkter
        </label>
        {zoom && (
          <button type="button" className="ot-zoom" onClick={() => setZoom(null)}>
            <ZoomOut size={14} aria-hidden="true" /> Nulstil zoom
          </button>
        )}
      </div>

      <div className="ot-body">
        {editing && (
          <aside className="ot-palette" aria-label="Dataelementer">
            <h3>Dataelementer</h3>
            <p className="small muted">Træk et element ind i tidslinjen, eller tryk på plus.</p>
            {groups.map((g) => (
              <div key={g} className="ot-group">
                <h4>{g}</h4>
                {sources
                  .filter((s) => s.group === g)
                  .map((s) => (
                    <div
                      key={s.id}
                      className="ot-chip"
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(SOURCE_MIME, s.id);
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      title={s.description}
                      style={{ ["--mc" as string]: `var(--c-${s.module})` }}
                    >
                      <GripVertical size={14} aria-hidden="true" className="ot-grip" />
                      <span className="ot-chip-dot" aria-hidden="true" />
                      <span className="ot-chip-label">{s.label}</span>
                      <button type="button" className="ot-icon small" onClick={() => startAdd(s)} aria-label={`Tilføj ${s.label}`} title={`Tilføj ${s.label}`}>
                        <Plus size={14} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
              </div>
            ))}
          </aside>
        )}
        <div
          className={`ot-stage${dropOver ? " drop-over" : ""}`}
          onDragOver={(e) => {
            if (!acceptsSource(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
            setDropOver(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropOver(false);
          }}
          onDrop={onDrop}
        >
          {dropOver && <div className="ot-drop-hint">Slip for at tilføje til tidslinjen</div>}
          {work.series.length === 0 ? (
            <div className="ot-empty">
              <p>Tidslinjen er tom.</p>
              <button type="button" className="primary" onClick={() => setEditing(true)}>
                Tilføj dataelementer
              </button>
            </div>
          ) : dataQ.data ? (
            table ? (
              <TimelineTable data={dataQ.data} layout={shownLayout} />
            ) : (
              <TimelineChart key={JSON.stringify([work.series, work.range, work.granularity, work.filters, work.options, zoom])} data={dataQ.data} layout={shownLayout} colors={colors} today={today} title={`Tidslinje: ${work.name}`} onZoom={(from, to) => setZoom({ from, to })} onPick={hasFinance ? openPeriod : undefined} />
            )
          ) : (
            <Loading />
          )}
          {work.series.length > 0 && (
            <div className="ot-legend" role="group" aria-label="Serier">
              {shownSeries.map((s) => (
                <button
                  type="button"
                  key={s.id}
                  className={`ot-legend-item ot-d-${s.display}${s.dashed ? " dashed" : ""}`}
                  aria-pressed={s.visible}
                  onClick={() => updateSeries(s.id, { visible: !s.visible })}
                  title={s.visible ? "Skjul serien" : "Vis serien"}
                >
                  <span className="ot-glyph" style={{ color: colors[s.id] }} aria-hidden="true" />
                  {labelOf(s)}
                </button>
              ))}
              {!table && <span className="small muted ot-legend-hint">{hasFinance ? "Klik på en måned for detaljer · træk for at zoome" : "Træk hen over grafen for at zoome"}</span>}
            </div>
          )}
        </div>
      </div>

      {editing && (
        <div className="ot-editor">
          <div className="ot-series-list">
            <h3>Serier</h3>
            {work.series.length === 0 && <p className="small muted">Ingen serier endnu.</p>}
            <ol className="plain">
              {work.series.map((s, i) => (
                <li
                  key={s.id}
                  className={`ot-row${rowDrag === s.id ? " dragging" : ""}`}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(ROW_MIME, s.id);
                    setRowDrag(s.id);
                  }}
                  onDragEnd={() => setRowDrag(null)}
                  onDragOver={(e) => {
                    if (Array.from(e.dataTransfer.types).includes(ROW_MIME)) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    const id = e.dataTransfer.getData(ROW_MIME);
                    if (id) {
                      e.preventDefault();
                      move(id, i);
                    }
                  }}
                >
                  <GripVertical size={14} aria-hidden="true" className="ot-grip" />
                  <span className="ot-swatch" style={{ background: colors[s.id] }} aria-hidden="true" />
                  <span className="ot-row-label">
                    {labelOf(s)}
                    <span className="small muted"> · {DISPLAY_LABEL[s.display]}{s.cumulative ? " · kumuleret" : ""}{!sourceById.has(s.source) ? " · ukendt dataelement" : ""}</span>
                  </span>
                  <span className="row tight">
                    <button type="button" className="ot-icon small" onClick={() => move(s.id, i - 1)} disabled={i === 0} aria-label={`Flyt ${labelOf(s)} op`} title="Flyt op">
                      <ArrowUp size={14} aria-hidden="true" />
                    </button>
                    <button type="button" className="ot-icon small" onClick={() => move(s.id, i + 1)} disabled={i === work.series.length - 1} aria-label={`Flyt ${labelOf(s)} ned`} title="Flyt ned">
                      <ArrowDown size={14} aria-hidden="true" />
                    </button>
                    <button type="button" className="ot-icon small" onClick={() => updateSeries(s.id, { visible: !s.visible })} aria-label={s.visible ? `Skjul ${labelOf(s)}` : `Vis ${labelOf(s)}`} title={s.visible ? "Skjul" : "Vis"}>
                      {s.visible ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
                    </button>
                    <button type="button" className="ot-icon small" onClick={() => setDialog({ series: s, isNew: false })} aria-label={`Visning af ${labelOf(s)}`} title="Visning">
                      <Pencil size={14} aria-hidden="true" />
                    </button>
                    <button type="button" className="ot-icon small" onClick={() => update({ series: work.series.filter((x) => x.id !== s.id) })} aria-label={`Fjern ${labelOf(s)}`} title="Fjern">
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </span>
                </li>
              ))}
            </ol>
          </div>
          <div className="ot-options">
            <h3>Visning</h3>
            <label>
              Navn
              <input value={work.name} maxLength={60} onChange={(e) => update({ name: e.target.value })} />
            </label>
            <label>
              Højde
              <select value={work.options.height} onChange={(e) => update({ options: { ...work.options, height: e.target.value as TimelineLayout["options"]["height"] } })}>
                <option value="s">Lav</option>
                <option value="m">Mellem</option>
                <option value="l">Høj</option>
              </select>
            </label>
            {(
              [
                ["stackBars", "Stabl søjler"],
                ["grid", "Vis gitterlinjer"],
                ["today", "Vis linje for i dag"],
                ["animate", "Animationer"],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="inline">
                <input type="checkbox" checked={work.options[k]} onChange={(e) => update({ options: { ...work.options, [k]: e.target.checked } })} /> {label}
              </label>
            ))}
            <button type="button" className="ot-delete" onClick={() => setConfirmDelete(true)} disabled={readOnly || !saved || (layoutsQ.data?.length ?? 0) < 2} title={readOnly ? READ_ONLY_HINT : undefined}>
              <Trash2 size={14} aria-hidden="true" /> Slet visning
            </button>
          </div>
        </div>
      )}

      {dialog && (
        <SeriesDialog
          series={dialog.series}
          source={dialogSource}
          isNew={dialog.isNew}
          autoColor={autoColorFor(dialog.series)}
          onClose={() => setDialog(null)}
          onSave={(s) => {
            update({ series: dialog.isNew ? [...work.series, s] : work.series.map((x) => (x.id === s.id ? s : x)) });
            setDialog(null);
          }}
        />
      )}
      {saveAs !== null && (
        <Modal title="Gem som ny visning" onClose={() => setSaveAs(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate({ ...work, id: session.env.newId(), name: saveAs.trim() });
            }}
          >
            <label>
              Navn
              <input value={saveAs} maxLength={60} onChange={(e) => setSaveAs(e.target.value)} />
            </label>
            <button className="primary" type="submit" disabled={!saveAs.trim() || save.isPending}>
              Gem
            </button>
          </form>
        </Modal>
      )}
      {confirmDelete && (
        <Modal title={`Slet visningen "${work.name}"?`} onClose={() => setConfirmDelete(false)}>
          <p>Visningen slettes for alle brugere. Data i arkivet ændres ikke.</p>
          <div className="row">
            <button className="primary" type="button" onClick={() => remove.mutate(work.id)}>
              Slet visning
            </button>
            <button type="button" onClick={() => setConfirmDelete(false)}>
              Annullér
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
