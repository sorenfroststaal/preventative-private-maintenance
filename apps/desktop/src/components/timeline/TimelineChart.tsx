/**
 * The combined chart on Overblik: bars (grouped or stacked), lines, areas, steps and event markers over
 * the same periods, with a left axis and, when the series have different units, a right axis. Hover or
 * the arrow keys show a crosshair and a tooltip; dragging across the chart zooms in. The SVG carries a
 * text summary (aria-label), and a table view shows the same numbers.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import type { TimelineData, TimelineLayout, TimelineSeries, TimelineSeriesData, TimelineUnit } from "@ppm/core";
import { bucketLong, bucketShort, formatTick, formatValue, linePath, niceTicks, segments, smoothPath, stepPath, UNIT_LABEL } from "./chartMath";
import { Cells, useColumnTable, type ColumnDef } from "../ColumnMenu";

const HEIGHT = { s: 220, m: 300, l: 420 } as const;

interface Props {
  data: TimelineData;
  layout: TimelineLayout;
  colors: Record<string, string>;
  today: string;
  title: string;
  onZoom?(from: string, to: string): void;
  /** A click (or Enter) on a period: opens the detail view for it. */
  onPick?(index: number): void;
}

type Axis = "left" | "right";
interface Drawn {
  cfg: TimelineSeries;
  d: TimelineSeriesData;
  axis: Axis;
  color: string;
}

/** Which axis a series uses: its own choice, else the left for the first unit and the right for the others. */
export function assignAxes(series: { cfg: TimelineSeries; unit: TimelineUnit }[]): Record<string, Axis> {
  const first = series.find((s) => s.cfg.display !== "markers")?.unit;
  const out: Record<string, Axis> = {};
  for (const s of series) out[s.cfg.id] = s.cfg.axis !== "auto" ? s.cfg.axis : s.unit === first ? "left" : "right";
  return out;
}

export function TimelineChart({ data, layout, colors, today, title, onZoom, onPick }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(960);
  const [hover, setHover] = useState<number | null>(null);
  const [brush, setBrush] = useState<{ a: number; b: number } | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(360, Math.round(entry!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const byId = useMemo(() => new Map(data.series.map((s) => [s.id, s])), [data]);
  const all = layout.series.filter((s) => byId.has(s.id)).map((cfg) => ({ cfg, d: byId.get(cfg.id)!, unit: byId.get(cfg.id)!.unit }));
  const axes = assignAxes(all);
  const shown: Drawn[] = all.filter((s) => s.cfg.visible).map((s) => ({ cfg: s.cfg, d: s.d, axis: axes[s.cfg.id]!, color: colors[s.cfg.id] ?? "var(--accent)" }));
  const numeric = shown.filter((s) => s.cfg.display !== "markers");
  const markerSeries = shown.filter((s) => s.cfg.display === "markers");
  const bars = numeric.filter((s) => s.cfg.display === "bar");
  const n = data.buckets.length;

  const unitOf = (axis: Axis) => numeric.find((s) => s.axis === axis)?.d.unit;
  const leftUnit = unitOf("left");
  const rightUnit = unitOf("right");
  const height = HEIGHT[layout.options.height];
  const band = markerSeries.length ? 14 + markerSeries.length * 14 : 0;
  const pad = { l: leftUnit ? 64 : 16, r: rightUnit ? 60 : 16, t: 26, b: 26 + band };
  const plotW = Math.max(10, width - pad.l - pad.r);
  const plotH = Math.max(40, height - pad.t - pad.b);
  const bw = n ? plotW / n : plotW;
  const cx = (i: number) => pad.l + bw * (i + 0.5);

  // Stacks: in stacked mode, all bars on one axis form one stack (positive and negative separately).
  const stackGroups = layout.options.stackBars ? [...new Set(bars.map((b) => b.axis))] : bars.map((b) => b.cfg.id);
  const extent = (axis: Axis, intervals?: number) => {
    let lo = 0;
    let hi = 0;
    for (const s of numeric.filter((x) => x.axis === axis && !(layout.options.stackBars && x.cfg.display === "bar")))
      for (const v of s.d.values) if (v !== null) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
    if (layout.options.stackBars) {
      const own = bars.filter((b) => b.axis === axis);
      for (let i = 0; i < n; i++) {
        let p = 0;
        let q = 0;
        for (const b of own) {
          const v = b.d.values[i] ?? 0;
          if (v >= 0) p += v;
          else q += v;
        }
        [lo, hi] = [Math.min(lo, q), Math.max(hi, p)];
      }
    }
    return niceTicks(lo, hi * 1.04, 5, unitOf(axis) !== "money", intervals);
  };
  const leftTicks = extent("left");
  // The right axis uses as many steps as the left one, so both share the grid lines.
  const ticks = { left: leftTicks, right: extent("right", leftUnit && leftTicks[0] === 0 ? leftTicks.length - 1 : undefined) };
  const scale = (axis: Axis) => {
    const t = ticks[axis];
    const lo = t[0]!;
    const hi = t[t.length - 1]!;
    return (v: number) => pad.t + (1 - (v - lo) / (hi - lo || 1)) * plotH;
  };
  const y = { left: scale("left"), right: scale("right") };

  const gw = bw * (stackGroups.length > 1 ? 0.78 : 0.62);
  const slot = stackGroups.length ? gw / stackGroups.length : gw;
  const barW = Math.max(1.5, slot - (stackGroups.length > 1 ? 2 : 0));

  const barRects = (() => {
    const out: { key: string; x: number; y: number; h: number; neg: boolean; color: string; i: number }[] = [];
    for (let i = 0; i < n; i++) {
      const acc = new Map<string, { p: number; q: number }>();
      for (const b of bars) {
        const v = b.d.values[i];
        if (v === null || v === undefined || v === 0) continue;
        const group = layout.options.stackBars ? b.axis : b.cfg.id;
        const gi = stackGroups.indexOf(group);
        const x = cx(i) - gw / 2 + gi * slot + (slot - barW) / 2;
        const sc = y[b.axis];
        const a = acc.get(group) ?? { p: 0, q: 0 };
        const base = layout.options.stackBars ? (v >= 0 ? a.p : a.q) : 0;
        const top = base + v;
        if (v >= 0) a.p = top;
        else a.q = top;
        acc.set(group, a);
        const y0 = sc(base);
        const y1 = sc(top);
        out.push({ key: `${b.cfg.id}:${i}`, x, y: Math.min(y0, y1), h: Math.max(1, Math.abs(y1 - y0) - (layout.options.stackBars ? 1 : 0)), neg: v < 0, color: b.color, i });
      }
    }
    return out;
  })();

  const xs = data.buckets.map((_, i) => cx(i));
  const dayNo = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
  const first = data.buckets[0];
  const last = data.buckets[n - 1];
  const xOfDate = (d: string) => (first && last ? pad.l + ((dayNo(d) - dayNo(first.start) + 0.5) / (dayNo(last.end) - dayNo(first.start) + 1)) * plotW : pad.l);
  const todayX = first && last && today >= first.start && today <= last.end ? xOfDate(today) : null;
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(plotW / 54))));

  const indexAt = (e: MouseEvent<SVGElement>) => {
    const svg = e.currentTarget.ownerSVGElement ?? (e.currentTarget as SVGSVGElement);
    const r = svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / (r.width || width)) * width;
    return Math.min(n - 1, Math.max(0, Math.floor((x - pad.l) / bw)));
  };

  const summary = `${title}. ${shown
    .map((s) => (s.cfg.display === "markers" ? `${s.d.label}: ${s.d.markers.length} begivenheder` : `${s.d.label}: ${data.buckets.map((b, i) => `${bucketShort(b, i === 0)} ${formatValue(s.d.values[i] ?? null, s.d.unit)}`).join(", ")}`))
    .join(". ")}`;

  const onKey = (e: KeyboardEvent) => {
    if (!n) return;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      setHover((h) => Math.min(n - 1, Math.max(0, (h ?? (e.key === "ArrowRight" ? -1 : n)) + (e.key === "ArrowRight" ? 1 : -1))));
    } else if (e.key === "Home") setHover(0);
    else if (e.key === "End") setHover(n - 1);
    else if (e.key === "Escape") setHover(null);
    else if (e.key === "Enter" && onPick && hover !== null) {
      e.preventDefault();
      onPick(hover);
    }
  };

  const hb = hover !== null ? data.buckets[hover] : undefined;
  const tipLeft = hover !== null ? cx(hover) : 0;
  const markersIn = hb ? markerSeries.flatMap((s) => s.d.markers.filter((m) => m.date >= hb.start && m.date <= hb.end).map((m) => ({ ...m, color: s.color }))) : [];

  return (
    <div className="ot-chart" ref={wrap} tabIndex={0} onKeyDown={onKey} aria-describedby="ot-help" onBlur={() => setHover(null)}>
      <span id="ot-help" className="sr-only">
        Brug venstre og højre piletast for at se værdierne for hver periode.{onPick ? " Tryk Enter for at se detaljer for perioden." : ""}
      </span>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={summary} className={layout.options.animate ? "ot-anim" : "ot-static"}>
        <defs>
          {numeric
            .filter((s) => s.cfg.display === "area")
            .map((s) => (
              <linearGradient key={s.cfg.id} id={`ot-grad-${s.cfg.id}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" style={{ stopColor: s.color, stopOpacity: 0.42 }} />
                <stop offset="100%" style={{ stopColor: s.color, stopOpacity: 0.02 }} />
              </linearGradient>
            ))}
        </defs>
        {/* Grid and axes */}
        {(leftUnit ? ticks.left : rightUnit ? ticks.right : []).map((t) => {
          const yy = (leftUnit ? y.left : y.right)(t);
          return (
            <g key={`g${t}`}>
              {layout.options.grid && <line className={t === 0 ? "ot-zero" : "ot-grid"} x1={pad.l} x2={width - pad.r} y1={yy} y2={yy} />}
              {leftUnit && (
                <text className="ot-tick" x={pad.l - 8} y={yy + 4} textAnchor="end">
                  {formatTick(t, leftUnit)}
                </text>
              )}
            </g>
          );
        })}
        {rightUnit &&
          ticks.right.map((t) => (
            <text key={`r${t}`} className="ot-tick" x={width - pad.r + 8} y={y.right(t) + 4} textAnchor="start">
              {formatTick(t, rightUnit)}
            </text>
          ))}
        {leftUnit && (
          <text className="ot-unit" x={pad.l - 8} y={pad.t - 14} textAnchor="end">
            {UNIT_LABEL[leftUnit]}
          </text>
        )}
        {rightUnit && (
          <text className="ot-unit" x={width - pad.r + 8} y={pad.t - 14} textAnchor="start">
            {UNIT_LABEL[rightUnit]}
          </text>
        )}
        {data.buckets.map((b, i) =>
          i % labelEvery === 0 ? (
            <text key={b.key} className="ot-tick" x={cx(i)} y={pad.t + plotH + 17} textAnchor="middle">
              {bucketShort(b, i === 0)}
            </text>
          ) : null,
        )}
        {hover !== null && <rect className="ot-hover-band" x={pad.l + bw * hover} y={pad.t} width={bw} height={plotH} />}

        {/* Bars */}
        {barRects.map((r) => (
          <rect
            key={r.key}
            className={`ot-bar${r.neg ? " neg" : ""}${hover !== null && hover !== r.i ? " dim" : ""}`}
            x={r.x}
            y={r.y}
            width={barW}
            height={r.h}
            rx={Math.min(4, barW / 3)}
            style={{ fill: r.color, ["--i" as string]: r.i }}
          />
        ))}

        {/* Lines, areas and steps */}
        {numeric
          .filter((s) => s.cfg.display !== "bar")
          .map((s) => {
            const sc = y[s.axis];
            const segs = segments(xs, s.d.values).map((seg) => seg.map(([x, v]) => [x, sc(v)] as [number, number]));
            const path = (seg: [number, number][]) => (s.cfg.display === "step" ? stepPath(seg, bw / 2) : s.cfg.smooth ? smoothPath(seg) : linePath(seg));
            const zero = sc(0);
            return (
              <g key={s.cfg.id} className={`ot-series ot-${s.cfg.display}${s.cfg.dashed ? " dashed" : ""}`} style={{ color: s.color }}>
                {s.cfg.display === "area" &&
                  segs.map((seg, k) => {
                    const d = path(seg);
                    const x0 = s.cfg.display === "area" ? seg[0]![0] : 0;
                    const x1 = seg[seg.length - 1]![0];
                    return <path key={`a${k}`} className="ot-area-fill" d={`${d} L${x1.toFixed(1)},${zero.toFixed(1)} L${x0.toFixed(1)},${zero.toFixed(1)} Z`} fill={`url(#ot-grad-${s.cfg.id})`} />;
                  })}
                {segs.map((seg, k) => (
                  <path key={`l${k}`} className="ot-line" d={path(seg)} pathLength={1} fill="none" />
                ))}
                {s.cfg.display !== "step" &&
                  !s.cfg.dashed &&
                  segs.flat().length <= 60 &&
                  segs.flat().map(([x, yy]) => {
                    const i = xs.indexOf(x);
                    return <circle key={`c${x}`} className={`ot-dot${hover === i ? " on" : ""}`} cx={x} cy={yy} r={hover === i ? 5 : 3.2} style={{ ["--i" as string]: i }} />;
                  })}
              </g>
            );
          })}

        {/* Today */}
        {layout.options.today && todayX !== null && (
          <g className="ot-today">
            <line x1={todayX} x2={todayX} y1={pad.t} y2={pad.t + plotH} />
            <text x={todayX + 4} y={pad.t + 10}>
              I dag
            </text>
          </g>
        )}

        {/* Event markers in a band under the axis */}
        {markerSeries.map((s, k) => {
          const yy = pad.t + plotH + 30 + k * 14;
          return (
            <g key={s.cfg.id} className="ot-markers" style={{ color: s.color }}>
              <line className="ot-marker-track" x1={pad.l} x2={width - pad.r} y1={yy} y2={yy} />
              {s.d.markers.map((m, j) => {
                const x = xOfDate(m.date);
                return (
                  <path key={`${m.ref.id}${j}`} className="ot-marker" d={`M${x.toFixed(1)},${yy - 5} l5,5 l-5,5 l-5,-5 Z`} style={{ ["--i" as string]: j }}>
                    <title>{`${m.title} – ${m.date.slice(8, 10)}.${m.date.slice(5, 7)}.${m.date.slice(0, 4)}`}</title>
                  </path>
                );
              })}
            </g>
          );
        })}

        {/* Crosshair, brush and the hit area */}
        {hover !== null && <line className="ot-cross" x1={cx(hover)} x2={cx(hover)} y1={pad.t} y2={pad.t + plotH + band} />}
        {brush && (
          <rect className="ot-brush" x={pad.l + bw * Math.min(brush.a, brush.b)} y={pad.t} width={bw * (Math.abs(brush.b - brush.a) + 1)} height={plotH} />
        )}
        {n > 0 && (
          <rect
            className={`ot-hit${onPick ? " pickable" : ""}`}
            x={pad.l}
            y={pad.t}
            width={plotW}
            height={plotH + band}
            onMouseMove={(e) => {
              const i = indexAt(e);
              setHover(i);
              if (brush) setBrush({ ...brush, b: i });
            }}
            onMouseLeave={() => {
              setHover(null);
              setBrush(null);
            }}
            onMouseDown={(e) => {
              if (onZoom && n > 2) setBrush({ a: indexAt(e), b: indexAt(e) });
            }}
            onMouseUp={(e) => {
              if (brush && onZoom && Math.abs(brush.b - brush.a) >= 1) {
                const a = Math.min(brush.a, brush.b);
                const b = Math.max(brush.a, brush.b);
                onZoom(data.buckets[a]!.start, data.buckets[b]!.end);
              } else if (onPick) onPick(indexAt(e));
              setBrush(null);
            }}
          />
        )}
      </svg>
      {hb && (
        <div className={`ot-tip${tipLeft > width * 0.6 ? " left" : ""}`} style={{ left: tipLeft }} role="status">
          <strong>{bucketLong(hb)}</strong>
          {onPick && <span className="ot-tip-hint">Klik for detaljer</span>}
          <ul>
            {numeric.map((s) => (
              <li key={s.cfg.id}>
                <span className="ot-swatch" style={{ background: s.color }} aria-hidden="true" />
                <span>{s.d.label}</span>
                <span className="num">{formatValue(s.d.values[hover!] ?? null, s.d.unit)}</span>
              </li>
            ))}
          </ul>
          {markersIn.length > 0 && (
            <ul className="ot-tip-events">
              {markersIn.slice(0, 6).map((m, j) => (
                <li key={`${m.ref.id}${j}`}>
                  <span className="ot-swatch diamond" style={{ background: m.color }} aria-hidden="true" />
                  <span>
                    {m.date.slice(8, 10)}.{m.date.slice(5, 7)}. {m.title}
                  </span>
                </li>
              ))}
              {markersIn.length > 6 && <li className="muted">og {markersIn.length - 6} mere</li>}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** The same numbers as a table (accessibility and exact values). */
export function TimelineTable({ data, layout }: { data: TimelineData; layout: TimelineLayout }) {
  const shown = layout.series.filter((s) => s.visible).map((s) => data.series.find((d) => d.id === s.id)).filter((d): d is TimelineSeriesData => !!d);
  // Sort and filter in every column header, as in all tables (Excel-style).
  const rows = data.buckets.map((b, i) => ({ b, i }));
  const columns: ColumnDef<{ b: TimelineData["buckets"][number]; i: number }>[] = [
    { key: "period", label: "Periode", text: (r) => bucketLong(r.b), value: (r) => r.i },
    ...shown.map(
      (s): ColumnDef<{ b: TimelineData["buckets"][number]; i: number }> => ({
        key: s.id,
        label: s.label,
        type: "number",
        num: true,
        text: (r) => formatValue(s.values[r.i] ?? null, s.unit),
        value: (r) => s.values[r.i] ?? null,
      }),
    ),
  ];
  const table = useColumnTable(rows, columns, { id: "timeline_table" });
  return (
    <div className="ot-table-wrap">
      <table className="ot-table">
        <thead>
          <tr>
            {table.heads()}
          </tr>
        </thead>
        <tbody>
          {table.rows.map(({ b, i }) => (
            <tr key={b.key}>
              <Cells table={table}>
                <td>{bucketLong(b)}</td>
                {shown.map((s) => (
                  <td key={s.id} className="num">
                    {formatValue(s.values[i] ?? null, s.unit)}
                  </td>
                ))}
              </Cells>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
