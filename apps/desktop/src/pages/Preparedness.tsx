import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  formatQuantity,
  PREPAREDNESS_ROUTINES,
  preparednessRoutines,
  preparednessStatus,
  setPreparednessDays,
  setPreparednessRoutine,
  type PreparednessCategory,
  type PreparednessLine,
} from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useHiddenSet } from "../app/privacy";
import { Modal } from "../components/ui";
import { NewButton, PageHeader, StatusBadge } from "../components/visual";
import { EntityForm } from "../components/EntityForm";
import { formatDate } from "../lib/format";

const INVALIDATE = [["item"], ["preparedness"], ["task"], ["tasks"], ["dashboard"]];

const fmt = (n: number) => n.toLocaleString("da-DK", { maximumFractionDigits: 1 });

function Amount({ line }: { line: PreparednessLine }) {
  if (line.need === null) return <>{line.items.filter((i) => !i.expired && i.quantity > 0).length} varer</>;
  return (
    <>
      {fmt(line.have ?? 0)} af {fmt(line.need)} {line.unit}
    </>
  );
}

/**
 * Beredskab (wish 18.12.2026): the household's stock for a crisis measured against the authorities'
 * advice (3 days by default), items that expire, and the recurring check and charging reminders.
 */
export function Preparedness() {
  const session = useSession();
  const { archive } = session;
  const qc = useQueryClient();
  const hidden = useHiddenSet();
  const today = session.env.clock.today();
  const ro = archive.readOnly;
  const status = useQuery({
    queryKey: ["preparedness", "status", today, [...hidden.items].join(",")],
    queryFn: () => preparednessStatus(archive.db, today, { hiddenItems: hidden.items }),
  });
  const routines = useQuery({ queryKey: ["preparedness", "routines"], queryFn: () => preparednessRoutines(archive.db) });
  const [days, setDays] = useState("");
  const [adding, setAdding] = useState<PreparednessCategory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const savedDays = status.data?.days;
  useEffect(() => {
    if (savedDays !== undefined) setDays(String(savedDays));
  }, [savedDays]);

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      for (const k of INVALIDATE) await qc.invalidateQueries({ queryKey: k });
    } catch (e) {
      setError(errorText(e));
    }
  }

  const s = status.data;
  const shown = s?.lines.filter((l) => l.required || l.items.length > 0) ?? [];
  return (
    <section>
      <PageHeader module="preparedness">
        <NewButton onClick={() => setAdding("water")} disabled={ro}>
          Ny beredskabsvare
        </NewButton>
      </PageHeader>
      <p className="muted" style={{ maxWidth: "70ch" }}>
        Myndighederne anbefaler, at husstanden kan klare sig selv i 3 døgn ved fx strømsvigt, vandsvigt eller storm. PPM regner behovet ud fra husstandens personer og husdyr og
        tæller kun varer, der ikke er udløbet.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {s && (
        <div className="row filters" aria-label="Grundlag">
          <label className="row" style={{ gap: "0.4rem" }}>
            Antal døgn
            <input
              type="number"
              min={1}
              max={60}
              value={days}
              style={{ width: "5rem" }}
              disabled={ro}
              onChange={(e) => setDays(e.target.value)}
              onBlur={() => Number(days) !== s.days && act(() => setPreparednessDays(session.ctx(), Number(days)))}
            />
          </label>
          <span className="small muted">
            {s.persons} {s.persons === 1 ? "person" : "personer"} i husstanden{s.pets > 0 ? ` og ${s.pets} ${s.pets === 1 ? "husdyr" : "husdyr"}` : ""}.
            {s.persons === 0 && " Opret husstandens personer under Lister › Personer, så behovet kan regnes ud."}
          </span>
        </div>
      )}
      {s && (
        <p aria-live="polite">
          {s.missing.length === 0 ? (
            <StatusBadge kind="done">Beredskabet dækker {s.days} døgn</StatusBadge>
          ) : (
            <StatusBadge kind="missing">
              Mangler: {s.missing.map((k) => s.lines.find((l) => l.key === k)!.label.toLowerCase()).join(", ")}
            </StatusBadge>
          )}
        </p>
      )}
      <table className="list" aria-label="Dækning">
        <thead>
          <tr>
            <th>Kategori</th>
            <th>Har</th>
            <th>Status</th>
            <th>Varer</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {status.isLoading && (
            <tr>
              <td colSpan={5} className="muted">
                Henter …
              </td>
            </tr>
          )}
          {shown.map((l) => (
            <tr key={l.key} data-category={l.key}>
              <td>
                <strong>{l.label}</strong>
                <div className="small muted">{l.hint}</div>
              </td>
              <td className="num">
                <Amount line={l} />
              </td>
              <td>{!l.required ? <span className="muted">Valgfri</span> : l.ok ? <StatusBadge kind="done">OK</StatusBadge> : <StatusBadge kind="missing">Mangler</StatusBadge>}</td>
              <td>
                {l.items.length === 0 && <span className="muted">–</span>}
                {l.items.map((i) => (
                  <div key={i.id}>
                    <Link to={`/bolig?id=${i.id}`}>{i.name}</Link> <span className="small muted">{formatQuantity(i.quantity, i.unit)}</span>
                    {i.expiry_date && (
                      <span className={`small${i.expired ? " error" : i.expiring ? "" : " muted"}`}>
                        {" "}
                        · {i.expired ? "udløbet" : "holdbar til"} {formatDate(i.expiry_date)}
                      </span>
                    )}
                  </div>
                ))}
                {l.uncounted.length > 0 && (
                  <div className="small muted">
                    Tælles ikke med ({l.unit === "l" ? "angiv i liter" : "angiv i døgnrationer"}): {l.uncounted.join(", ")}
                  </div>
                )}
              </td>
              <td>
                <button type="button" className="secondary" disabled={ro} onClick={() => setAdding(l.key)} aria-label={`Tilføj vare: ${l.label}`}>
                  Tilføj
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {s && (s.expired.length > 0 || s.expiring.length > 0) && (
        <div className="panel" style={{ marginTop: "1rem" }}>
          <h2>Udløber</h2>
          <p className="small muted">Brug varer, der snart udløber, i madplanen, og køb nye. Ret antal og dato på genstanden.</p>
          <ul>
            {[...s.expired, ...s.expiring].map((i) => (
              <li key={i.id}>
                <Link to={`/bolig?id=${i.id}`}>{i.name}</Link> – {i.expired ? "udløb" : "udløber"} {formatDate(i.expiry_date!)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="panel" style={{ marginTop: "1rem" }}>
        <h2>Påmindelser</h2>
        <p className="small muted">Bliver til opgaver under Opgaver. Varer med holdbarhedsdato får af sig selv en opgave 30 dage før.</p>
        {PREPAREDNESS_ROUTINES.map((r) => (
          <label key={r.ref} className="row" style={{ gap: "0.5rem" }}>
            <input
              type="checkbox"
              checked={!!routines.data?.[r.ref]}
              disabled={ro || !routines.data}
              onChange={(e) => act(() => setPreparednessRoutine(session.ctx(), r.ref, e.target.checked))}
            />
            {r.title.replace("Beredskab: ", "")} – hver {r.every}. måned
          </label>
        ))}
      </div>

      <p className="small muted" style={{ marginTop: "1rem" }}>
        Kilder: borger.dk (Forberedt på kriser) og Beredskabsstyrelsen (brs.dk). Tjek dem for de nyeste råd.
      </p>

      {adding && (
        <Modal title="Ny beredskabsvare" onClose={() => setAdding(null)} wide>
          <EntityForm
            type="item"
            defaults={{ preparedness: adding, consumable: 1, unit: adding === "water" ? "l" : adding === "food" ? "døgnration" : "stk.", quantity: 1 }}
            invalidate={INVALIDATE}
            submitLabel="Opret"
            onSaved={() => setAdding(null)}
            onCancel={() => setAdding(null)}
          />
        </Modal>
      )}
    </section>
  );
}
