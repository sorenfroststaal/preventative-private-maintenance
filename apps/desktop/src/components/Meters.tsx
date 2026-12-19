import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Archive } from "lucide-react";
import { addMeterReading, archiveEntity, listMeters, meterConsumption, meterReadings, METER_DEFAULT_UNIT, type MeterRow } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { formatDate } from "../lib/format";
import { METER_KIND_OPTIONS, optionLabel } from "../lib/entityFields";
import { codeOptions } from "../lib/codeListStore";
import { EntityForm } from "./EntityForm";
import { DetailPanel } from "./DetailPanel";
import { ArchiveButton } from "./ArchiveButton";
import { QueryRow } from "./QueryState";
import { Empty, Modal, rowProps, Tabs } from "./ui";
import { IconButton, NewButton } from "./visual";
import { askConfirm } from "./Confirm";

const num = (v: number | null | undefined) => (v == null ? "–" : v.toLocaleString("da-DK", { maximumFractionDigits: 2 }));

/** Bolig og inventar › Målere (schemaVersion 38): meters for electricity, water, heat and gas with readings and use per year. */
export function MetersTab() {
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const q = useQuery({ queryKey: ["meter", "list"], queryFn: () => listMeters(session.archive.db) });
  const selectedId = params.get("id");
  const sel = q.data?.find((m) => m.id === selectedId) ?? null;
  const select = (id: string | null) => setParams(id ? { tab: "meters", id } : { tab: "meters" });
  return (
    <div>
      <div className="row filters table-toolbar">
        <span className="table-toolbar-actions">
          <NewButton onClick={() => setCreating(true)} disabled={session.archive.readOnly}>
            Ny måler
          </NewButton>
        </span>
      </div>
      <div className="split">
        <table className="list" aria-label="Målere">
          <thead>
            <tr>
              <th>Måler</th>
              <th>Måler for</th>
              <th>Bolig</th>
              <th>Seneste aflæsning</th>
              <th className="num">Tællerstand</th>
            </tr>
          </thead>
          <tbody>
            <QueryRow query={q} what="Målerne" span={5} />
            {(q.data ?? []).map((m) => (
              <tr key={String(m.id)} {...rowProps(m.id === selectedId, () => select(String(m.id)))}>
                <td>
                  {String(m.name)}
                  {m.meter_number ? <div className="small muted">Nr. {String(m.meter_number)}</div> : null}
                </td>
                <td>{optionLabel(METER_KIND_OPTIONS, m.kind)}</td>
                <td>{m.property_name ?? ""}</td>
                <td>{m.last_reading_date ? formatDate(m.last_reading_date) : <span className="muted small">Ikke aflæst</span>}</td>
                <td className="num">{m.last_value == null ? "" : `${num(Number(m.last_value))} ${String(m.unit)}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {sel && (
          <DetailPanel
            key={String(sel.id)}
            title={String(sel.name)}
            label="Måler"
            wide
            onClose={() => select(null)}
            actions={<ArchiveButton type="meter" id={String(sel.id)} label="Måleren" onDone={() => select(null)} />}
          >
            <Tabs
              tabs={[
                { id: "readings", label: "Aflæsninger", content: () => <Readings meter={sel} /> },
                { id: "use", label: "Forbrug pr. år", content: () => <YearlyUse meter={sel} /> },
                { id: "info", label: "Oplysninger", content: () => <EntityForm type="meter" row={sel} /> },
              ]}
            />
          </DetailPanel>
        )}
      </div>
      {q.data?.length === 0 && <Empty>Ingen målere endnu. Opret fx elmåleren, vandmåleren og varmemåleren, og skriv tællerstanden ind, når du aflæser dem.</Empty>}
      {creating && (
        <Modal title="Ny måler" onClose={() => setCreating(false)}>
          <NewMeterForm
            onSaved={(id) => {
              setCreating(false);
              select(id);
            }}
            onCancel={() => setCreating(false)}
          />
        </Modal>
      )}
    </div>
  );
}

/** A new meter: the unit follows the kind until the user changes it. */
function NewMeterForm({ onSaved, onCancel }: { onSaved(id: string): void; onCancel(): void }) {
  const [kind, setKind] = useState("electricity");
  return (
    <>
      <label>
        Måler for
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Vælg type af måler">
          {codeOptions(METER_KIND_OPTIONS, kind).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <EntityForm
        key={kind}
        type="meter"
        defaults={{ kind, unit: METER_DEFAULT_UNIT[kind] ?? "", name: kind === "other" ? "" : `${optionLabel(METER_KIND_OPTIONS, kind)}måler` }}
        onSaved={(r) => onSaved(String(r.id))}
        onCancel={onCancel}
      />
    </>
  );
}

function Readings({ meter }: { meter: MeterRow }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const id = String(meter.id);
  const unit = String(meter.unit ?? "");
  const q = useQuery({ queryKey: ["meter", "readings", id], queryFn: () => meterReadings(session.archive.db, id) });
  const [date, setDate] = useState(session.env.clock.today());
  const [value, setValue] = useState("");
  const [reset, setReset] = useState(false);
  const [note, setNote] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["meter"] });
  const add = useMutation({
    mutationFn: () => {
      const v = Number(value.replace(/\./g, "").replace(",", "."));
      if (!value.trim() || !Number.isFinite(v)) throw new Error("Skriv tællerstanden som et tal, fx 12345,6");
      return addMeterReading(session.ctx(), { meter_id: id, reading_date: date, value: v, reset, note: note.trim() || null });
    },
    onSuccess: () => {
      setValue("");
      setNote("");
      setReset(false);
      void refresh();
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  const remove = useMutation({
    mutationFn: (readingId: string) => archiveEntity(session.ctx(), "meter_reading", readingId),
    onSuccess: () => void refresh(),
    onError: (e) => toast(errorText(e), "error"),
  });
  const rows = [...(q.data ?? [])].reverse();
  return (
    <div>
      <form
        className="row reading-form"
        aria-label="Ny aflæsning"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate();
        }}
      >
        <label>
          Dato
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <label>
          Tællerstand ({unit})
          <input inputMode="decimal" className="short" value={value} onChange={(e) => setValue(e.target.value)} required />
        </label>
        <label>
          Note
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <label className="inline">
          <input type="checkbox" checked={reset} onChange={(e) => setReset(e.target.checked)} /> Ny måler eller nulstillet
        </label>
        <button className="primary" type="submit" disabled={session.archive.readOnly || add.isPending}>
          Gem aflæsning
        </button>
      </form>
      <table className="list" aria-label="Aflæsninger">
        <thead>
          <tr>
            <th>Dato</th>
            <th className="num">Tællerstand</th>
            <th className="num">Forbrug siden forrige</th>
            <th>Note</th>
            <th>
              <span className="sr-only">Handlinger</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const before = rows[i + 1];
            const used = before ? (r.reset ? r.value : r.value - before.value) : null;
            return (
              <tr key={r.id}>
                <td>{formatDate(r.reading_date)}</td>
                <td className="num">
                  {num(r.value)} {unit}
                  {r.reset && <div className="small muted">Ny måler / nulstillet</div>}
                </td>
                <td className="num">{used == null ? "" : `${num(used)} ${unit}`}</td>
                <td>{r.note ?? ""}</td>
                <td>
                  <IconButton
                    icon={Archive}
                    label={`Fjern aflæsningen ${formatDate(r.reading_date)}`}
                    disabled={session.archive.readOnly || remove.isPending}
                    onClick={async () =>
                      (await askConfirm({ title: "Fjern aflæsningen?", message: "Den tælles ikke med i forbruget. Den gemmes i arkivet og kan findes i eksporten.", confirmLabel: "Fjern" })) &&
                      remove.mutate(r.id)
                    }
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {q.data?.length === 0 && <Empty>Ingen aflæsninger endnu. Skriv den første tællerstand ind ovenfor.</Empty>}
    </div>
  );
}

function YearlyUse({ meter }: { meter: MeterRow }) {
  const session = useSession();
  const id = String(meter.id);
  const unit = String(meter.unit ?? "");
  const q = useQuery({ queryKey: ["meter", "readings", id], queryFn: () => meterReadings(session.archive.db, id) });
  const years = meterConsumption(q.data ?? []);
  if (q.data && years.length === 0) return <Empty>Forbruget kan regnes ud, når der er mindst to aflæsninger.</Empty>;
  return (
    <div>
      <table className="list" aria-label="Forbrug pr. år">
        <thead>
          <tr>
            <th>År</th>
            <th className="num">Forbrug</th>
            <th className="num">Ændring fra året før</th>
          </tr>
        </thead>
        <tbody>
          {years
            .slice()
            .reverse()
            .map((y) => {
              const prev = years.find((p) => p.year === y.year - 1);
              const change = prev && !prev.partial && !y.partial && prev.consumption > 0 ? Math.round(((y.consumption - prev.consumption) / prev.consumption) * 1000) / 10 : null;
              return (
                <tr key={y.year}>
                  <td>{y.year}</td>
                  <td className="num">
                    {num(y.consumption)} {unit}
                    {y.partial && <div className="small muted">{y.days_covered} dage af året</div>}
                  </td>
                  <td className="num">{change == null ? "" : `${change > 0 ? "+" : ""}${change.toLocaleString("da-DK")} %`}</td>
                </tr>
              );
            })}
        </tbody>
      </table>
      <p className="small muted">
        Forbruget mellem to aflæsninger fordeles jævnt på dagene imellem, så en aflæsning i januar også giver et tal for året før. Et år, der kun delvis ligger mellem
        aflæsninger, viser antallet af dage. Aflæs fx 1. januar hvert år for de mest præcise tal.
      </p>
    </div>
  );
}
