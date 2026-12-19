import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { healthPersons, healthRecords, updateEntity, type HealthTable, type Row } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { EntityForm } from "../components/EntityForm";
import { DocumentsTab } from "../components/DetailTabs";
import { Empty, Modal, rowProps, Tabs } from "../components/ui";
import { DetailPanel } from "../components/DetailPanel";
import { NoMatchRow, TableToolbar } from "../components/TableToolbar";
import { Cells, useColumnTable, type ColumnDef } from "../components/ColumnMenu";
import { BLOOD_TYPE_OPTIONS, fieldsFor, optionLabel } from "../lib/entityFields";
import { formatDate, formatDateTime } from "../lib/format";
import { PageHeader, NewButton } from "../components/visual";
import { QueryRow } from "../components/QueryState";

const TABS: { id: HealthTable; label: string; columns: string[] }[] = [
  { id: "health_visit", label: "Besøg", columns: ["visit_date", "kind", "reason", "notes"] },
  { id: "health_diagnosis", label: "Diagnoser", columns: ["name", "code", "diagnosed_date", "end_date"] },
  { id: "health_screening", label: "Screeninger", columns: ["name", "screening_date", "result", "next_due_date"] },
  { id: "health_vaccination", label: "Vaccinationer", columns: ["vaccine", "dose", "given_date", "next_due_date"] },
  { id: "health_medication", label: "Medicin", columns: ["name", "strength", "dosage", "start_date", "end_date", "prescription_renewal_date"] },
  { id: "health_allergy", label: "Allergier", columns: ["substance", "reaction", "severity"] },
  { id: "health_measurement", label: "Målinger", columns: ["type", "value", "unit", "measured_at"] },
];

export function Health() {
  const session = useSession();
  const persons = useQuery({ queryKey: ["person", "health", session.user.id], queryFn: () => healthPersons(session.archive.db, session.user.id) });
  // The person and the tab are in the address, so Tilbage and a reload keep them (review 14).
  const [params, setParams] = useSearchParams();
  const personId = params.get("person") ?? "";
  const keep = (key: string, value: string) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.set(key, value);
      return next;
    });
  const setPersonId = (id: string) => keep("person", id);
  const current = persons.data?.find((p) => p.id === personId) ?? persons.data?.[0];
  return (
    <section>
      <PageHeader module="health" />
      <p className="notice">Dine egne noter og påmindelser. Erstatter ikke journal eller rådgivning fra sundhedspersonale.</p>
      <div className="row">
        <label className="inline-label">
          Person
          <select value={String(current?.id ?? "")} onChange={(e) => setPersonId(e.target.value)}>
            {(persons.data ?? []).map((p) => (
              <option key={String(p.id)} value={String(p.id)}>
                {String(p.name)}
                {p.health_private_user_id ? " (privat)" : ""}
              </option>
            ))}
          </select>
        </label>
        {current && <BloodType person={current} />}
      </div>
      {current?.health_private_user_id ? (
        <p className="small muted">
          Helbredsdata for {String(current.name)} vises kun for dig. Det er ikke en sikkerhedsgrænse, fordi arkivet ikke er krypteret.
        </p>
      ) : null}
      {current && (
        <Tabs
          key={String(current.id)}
          active={params.get("tab") ?? TABS[0]!.id}
          onChange={(tab) => keep("tab", tab)}
          tabs={TABS.map((t) => ({ id: t.id, label: t.label, content: () => <HealthTab table={t.id} columns={t.columns} personId={String(current.id)} /> }))}
        />
      )}
      {persons.data?.length === 0 && <Empty>Ingen personer. Opret personer under Indstillinger.</Empty>}
    </section>
  );
}

function cell(table: HealthTable, key: string, v: unknown): string {
  if (table === "health_diagnosis" && key === "end_date") return v ? `Ophørt ${formatDate(v as string)}` : "Aktiv";
  const f = fieldsFor(table).find((x) => x.key === key);
  if (!f) return String(v ?? "–");
  if (f.type === "date") return formatDate(v as string);
  if (f.type === "datetime") return formatDateTime(v as string);
  if (f.type === "select") return optionLabel(f.options!, v);
  if (typeof v === "number") return v.toLocaleString("da-DK");
  return String(v ?? "–");
}

function HealthTab({ table, columns, personId }: { table: HealthTable; columns: string[]; personId: string }) {
  const session = useSession();
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [search, setSearch] = useState("");
  const q = useQuery({ queryKey: [table, personId, session.user.id], queryFn: () => healthRecords(session.archive.db, table, personId, session.user.id) });
  const labels = Object.fromEntries(fieldsFor(table).map((f) => [f.key, f.label]));
  // Sort and filter in every column header, as in all tables (Excel-style).
  const defs = useMemo(
    (): ColumnDef<Row>[] =>
      columns.map((c) => {
        const f = fieldsFor(table).find((x) => x.key === c);
        const dated = f?.type === "date" || f?.type === "datetime";
        return {
          key: c,
          label: table === "health_diagnosis" && c === "end_date" ? "Status" : (labels[c] ?? c),
          type: dated ? "date" : f?.type === "number" ? "number" : "text",
          text: (r: Row) => cell(table, c, r[c]),
          value: dated || f?.type === "number" ? (r: Row) => (r[c] as string | number | null) ?? null : undefined,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [table, columns],
  );
  const all = q.data ?? [];
  const needle = search.trim().toLowerCase();
  const searched = needle ? all.filter((r) => [...columns, "notes"].some((c) => cell(table, c, r[c]).toLowerCase().includes(needle))) : all;
  const grid = useColumnTable(searched, defs, { id: `health_${table}` });
  if (q.error) return <p className="error">{errorText(q.error)}</p>;
  return (
    <div>
      <TableToolbar
        search={search}
        onSearch={setSearch}
        table={grid}
        total={all.length}
        shown={grid.rows.length}
        noun="registreringer"
        actions={
          <NewButton onClick={() => setEditing("new")} disabled={session.archive.readOnly}>
            Ny registrering
          </NewButton>
        }
      />
      {table === "health_measurement" && q.data && q.data.length > 0 && <MeasurementCharts rows={q.data} />}
      <div className="split">
      <table className="list">
        <thead>
          <tr>
            {grid.heads()}
          </tr>
        </thead>
        <tbody>
          <QueryRow query={q} what="Oplysningerne" span={grid.span} />
          {grid.rows.map((r) => (
            <tr key={String(r.id)} {...rowProps(editing !== "new" && editing?.id === r.id, () => setEditing(r))}>
              <Cells table={grid}>
                {columns.map((c) => (
                  <td key={c}>{cell(table, c, r[c])}</td>
                ))}
              </Cells>
            </tr>
          ))}
          <NoMatchRow span={grid.span} noun="registreringer" show={all.length > 0 && grid.rows.length === 0} />
          {q.data?.length === 0 && (
            <tr>
              <td colSpan={grid.span} className="muted">
                Intet registreret.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {editing && editing !== "new" && (
        <DetailPanel key={String(editing.id)} title={cell(table, columns[0]!, editing[columns[0]!]) || "Registrering"} onClose={() => setEditing(null)} wide>
          <EntityForm
            type={table}
            row={editing}
            fixed={{ person_id: personId }}
            onSaved={() => setEditing(null)}
            onCancel={() => setEditing(null)}
          />
          {(table === "health_visit" || table === "health_screening" || table === "health_vaccination" || table === "health_medication") && (
            <>
              <h3>Bilag</h3>
              <DocumentsTab targetType={table} targetId={String(editing.id)} roles={["letter", "report", "other"]} />
            </>
          )}
        </DetailPanel>
      )}
      </div>
      {editing === "new" && (
        <Modal title="Ny registrering" onClose={() => setEditing(null)} wide>
          <EntityForm
            type={table}
            row={null}
            fixed={{ person_id: personId }}
            defaults={table === "health_measurement" ? { measured_at: session.env.clock.nowIso() } : undefined}
            onSaved={() => setEditing(null)}
            onCancel={() => setEditing(null)}
          />
        </Modal>
      )}
    </div>
  );
}

/** Simple SVG line chart per measurement type (spec 04). */
function MeasurementCharts({ rows }: { rows: Row[] }) {
  const byType = new Map<string, Row[]>();
  for (const r of rows) byType.set(String(r.type), [...(byType.get(String(r.type)) ?? []), r]);
  return (
    <div className="charts">
      {[...byType.entries()].map(([type, list]) => {
        const pts = [...list].sort((a, b) => String(a.measured_at).localeCompare(String(b.measured_at)));
        const vals = pts.map((p) => Number(p.value));
        const min = Math.min(...vals);
        const max = Math.max(...vals);
        const w = 320;
        const h = 90;
        const span = max - min || 1;
        const path = pts
          .map((p, i) => {
            const x = pts.length === 1 ? w / 2 : 10 + (i * (w - 20)) / (pts.length - 1);
            const y = h - 10 - ((Number(p.value) - min) / span) * (h - 20);
            return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(" ");
        return (
          <figure key={type} className="chart">
            <figcaption>
              {type} ({String(pts[0]?.unit ?? "")}) · {min.toLocaleString("da-DK")}–{max.toLocaleString("da-DK")}
            </figcaption>
            <svg width={w} height={h} role="img" aria-label={`Udvikling i ${type}`}>
              <path d={path} fill="none" stroke="currentColor" strokeWidth="2" />
              {path.split(/[ML]/).filter(Boolean).map((xy, i) => {
                const [x, y] = xy.split(",").map(Number);
                return <circle key={i} cx={x} cy={y} r="3" fill="currentColor" />;
              })}
            </svg>
          </figure>
        );
      })}
    </div>
  );
}

/** Blodtype (schemaVersion 36): part of health, shown in the emergency folder under Beredskab. */
function BloodType({ person }: { person: Row }) {
  const session = useSession();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  return (
    <label className="inline-label">
      Blodtype
      <select
        value={String(person.blood_type ?? "")}
        disabled={session.archive.readOnly}
        onChange={async (e) => {
          setError(null);
          try {
            await updateEntity(session.ctx(), "person", String(person.id), { blood_type: (e.target.value || null) as "A+" | null });
            await qc.invalidateQueries({ queryKey: ["person"] });
          } catch (err) {
            setError(errorText(err));
          }
        }}
      >
        <option value="">Ikke angivet</option>
        {BLOOD_TYPE_OPTIONS.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
      {error && <span className="error small">{error}</span>}
    </label>
  );
}
