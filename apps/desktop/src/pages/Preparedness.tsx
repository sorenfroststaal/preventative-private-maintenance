import { useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  crisisPlan,
  generateEmergencyFolder,
  GRAB_BAG_CHECKLIST,
  saveScenario,
  updateEntity,
  type ScenarioPlan,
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
import { useToast } from "../layout/Shell";
import { Modal, Tabs } from "../components/ui";
import { NewButton, PageHeader, StatusBadge, TextIconButton } from "../components/visual";
import { EntityForm, RefSelect } from "../components/EntityForm";
import { ArchiveButton } from "../components/ArchiveButton";
import { FileDown } from "lucide-react";
import { DeathTab, RunbooksTab } from "../components/Runbooks";
import { formatDate } from "../lib/format";

const INVALIDATE = [["item"], ["preparedness"], ["task"], ["tasks"], ["dashboard"], ["location"]];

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
function Coverage({ onAdd }: { onAdd(c: PreparednessCategory): void }) {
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
    <>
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
                <button type="button" className="secondary" disabled={ro} onClick={() => onAdd(l.key)} aria-label={`Tilføj vare: ${l.label}`}>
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

    </>
  );
}

/**
 * Beredskab (wish 18.12.2026): stock measured against the authorities' advice (schemaVersion 35), the
 * crisis plan, contacts and places, the grab-and-go bag and the emergency folder as PDF (schemaVersion 36).
 */
export function Preparedness() {
  const session = useSession();
  const toast = useToast();
  const hidden = useHiddenSet();
  const ro = session.archive.readOnly;
  const [adding, setAdding] = useState<PreparednessCategory | null>(null);
  const [busy, setBusy] = useState(false);
  const [params, setParams] = useSearchParams();
  async function pdf() {
    setBusy(true);
    try {
      const today = session.env.clock.today();
      const bytes = await generateEmergencyFolder(session.archive.db, { today, userId: session.user.id, hiddenItems: hidden.items });
      const path = session.archive.path("eksport", `noedmappe-${today.replace(/-/g, "")}.pdf`);
      await session.env.fs.writeFile(path, bytes);
      toast(`Nødmappen er gemt: ${path}`);
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <PageHeader module="preparedness">
        <TextIconButton icon={FileDown} onClick={pdf} disabled={busy}>
          Lav nødmappe (PDF)
        </TextIconButton>
        <NewButton onClick={() => setAdding("water")} disabled={ro}>
          Ny beredskabsvare
        </NewButton>
      </PageHeader>
      <Tabs
        active={params.get("tab") ?? "stock"}
        onChange={(id) => setParams({ tab: id })}
        tabs={[
          { id: "stock", label: "Lager", content: () => <Coverage onAdd={setAdding} /> },
          { id: "plan", label: "Kriseplan", content: () => <PlanTab /> },
          { id: "contacts", label: "Kontakter og steder", content: () => <ContactsTab /> },
          { id: "bag", label: "Beredskabstaske", content: () => <BagTab /> },
          { id: "runbooks", label: "Køreplaner", content: () => <RunbooksTab /> },
          { id: "death", label: "Ved dødsfald", content: () => <DeathTab /> },
        ]}
      />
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

function usePlan() {
  const session = useSession();
  const hidden = useHiddenSet();
  const today = session.env.clock.today();
  return useQuery({
    queryKey: ["preparedness", "plan", session.user.id, today, [...hidden.items].join(",")],
    queryFn: () => crisisPlan(session.archive.db, { userId: session.user.id, today, hiddenItems: hidden.items }),
  });
}

function ScenarioCard({ s }: { s: ScenarioPlan }) {
  const session = useSession();
  const qc = useQueryClient();
  const ro = session.archive.readOnly;
  const [steps, setSteps] = useState(s.steps);
  const [meeting, setMeeting] = useState(s.meeting_point ?? "");
  const [responsible, setResponsible] = useState(s.responsible_person_id ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  async function save() {
    setMsg(null);
    try {
      await saveScenario(session.ctx(), s.scenario, { steps: s.suggested && steps === s.steps ? null : steps, meeting_point: meeting, responsible_person_id: responsible || null });
      await qc.invalidateQueries({ queryKey: ["preparedness"] });
      setMsg("Gemt");
    } catch (e) {
      setMsg(errorText(e));
    }
  }
  return (
    <div className="panel" data-scenario={s.scenario} style={{ marginBottom: "1rem" }}>
      <h2>{s.label}</h2>
      <label>
        Det gør vi {s.suggested && <span className="small muted">(forslag fra PPM – ret det til jeres hjem)</span>}
        <textarea rows={6} value={steps} disabled={ro} onChange={(e) => setSteps(e.target.value)} aria-label={`Trin: ${s.label}`} />
      </label>
      <div className="row">
        <label className="grow">
          Mødested
          <input value={meeting} disabled={ro} onChange={(e) => setMeeting(e.target.value)} aria-label={`Mødested: ${s.label}`} placeholder="Fx lygtepælen ved indkørslen" />
        </label>
        <label className="grow">
          Ansvarlig
          <RefSelect type="person" labelCol="name" value={responsible} onChange={setResponsible} where={{ household: "1" }} emptyLabel="Ingen" allowCreate={false} />
        </label>
      </div>
      {s.places.length > 0 && (
        <ul className="small">
          {s.places.map((p) => (
            <li key={p.id}>
              <strong>{p.label}:</strong> {[p.where, p.note].filter(Boolean).join(". ") || "ikke angivet"}
            </li>
          ))}
        </ul>
      )}
      <div className="row">
        <button type="button" className="primary" disabled={ro} onClick={save}>
          Gem {s.label.toLowerCase()}
        </button>
        {msg && <span className="small muted" role="status">{msg}</span>}
      </div>
    </div>
  );
}

function PlanTab() {
  const plan = usePlan();
  if (!plan.data) return <p className="muted">Henter …</p>;
  return (
    <>
      <p className="muted" style={{ maxWidth: "70ch" }}>
        Aftal i husstanden, hvad I gør, hvor I mødes, og hvem der gør hvad. Vigtige steder som hovedhane og sikringer tilføjes under <em>Kontakter og steder</em>. Planen kommer med i nødmappen og på
        telefonen.
      </p>
      {plan.data.scenarios.map((s) => (
        <ScenarioCard key={`${s.scenario}:${s.id ?? "new"}:${s.suggested}`} s={s} />
      ))}
    </>
  );
}

function SimpleTable({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <table className="list">
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

function ContactsTab() {
  const session = useSession();
  const plan = usePlan();
  const ro = session.archive.readOnly;
  const [editing, setEditing] = useState<{ type: "preparedness_contact" | "preparedness_place"; row: Record<string, unknown> | null } | null>(null);
  const d = plan.data;
  return (
    <>
      <h2>Kontakter</h2>
      <p className="small muted">Husstandens voksne med telefonnummer kommer altid med. Tilføj naboer, familie og forsyningsselskaber.</p>
      <SimpleTable head={["Navn", "Rolle", "Telefon", "Kontaktkort", ""]}>
        {d?.official.map((o) => (
          <tr key={o.phone}>
            <td>{o.label}</td>
            <td className="muted">Fast nummer</td>
            <td>{o.phone}</td>
            <td />
            <td />
          </tr>
        ))}
        {d?.householdContacts.map((c) => (
          <tr key={c.name}>
            <td>{c.name}</td>
            <td>{c.role}</td>
            <td>{c.phone}</td>
            <td>Ja</td>
            <td />
          </tr>
        ))}
        {d?.contacts.map((c) => (
          <tr key={c.id!}>
            <td>{c.name}</td>
            <td>{c.role ?? "–"}</td>
            <td>{c.phone ?? <span className="muted">–</span>}</td>
            <td>{c.on_child_card ? "Ja" : "Nej"}</td>
            <td className="row">
              <button type="button" className="secondary" disabled={ro} onClick={() => setEditing({ type: "preparedness_contact", row: { ...c, phone: c.own_phone, on_child_card: c.on_child_card ? 1 : 0 } })}>
                Ret
              </button>
              <ArchiveButton type="preparedness_contact" id={c.id!} label={c.name} />
            </td>
          </tr>
        ))}
      </SimpleTable>
      <NewButton onClick={() => setEditing({ type: "preparedness_contact", row: null })} disabled={ro}>
        Ny kontakt
      </NewButton>

      <h2 style={{ marginTop: "1.5rem" }}>Vigtige steder</h2>
      <p className="small muted">Hvor er hovedhanen, sikringerne, stopventilen og brandslukkeren? Kobl til en bygningsdel, et rum eller en genstand.</p>
      <SimpleTable head={["Hvad", "Hvor", "Scenarie", ""]}>
        {d?.places.map((p) => (
          <tr key={p.id}>
            <td>{p.label}</td>
            <td>{[p.where, p.note].filter(Boolean).join(". ") || <span className="muted">–</span>}</td>
            <td>{p.scenario ? d.scenarios.find((s) => s.scenario === p.scenario)?.label : "Alle"}</td>
            <td className="row">
              <button type="button" className="secondary" disabled={ro} onClick={() => setEditing({ type: "preparedness_place", row: { ...p } })}>
                Ret
              </button>
              <ArchiveButton type="preparedness_place" id={p.id} label={p.label} />
            </td>
          </tr>
        ))}
      </SimpleTable>
      <NewButton onClick={() => setEditing({ type: "preparedness_place", row: null })} disabled={ro}>
        Nyt sted
      </NewButton>
      {editing && (
        <Modal title={editing.type === "preparedness_contact" ? (editing.row ? "Ret kontakt" : "Ny kontakt") : editing.row ? "Ret sted" : "Nyt sted"} onClose={() => setEditing(null)}>
          <EntityForm
            type={editing.type}
            row={editing.row as never}
            invalidate={INVALIDATE}
            noIcon
            onSaved={() => setEditing(null)}
            onCancel={() => setEditing(null)}
          />
        </Modal>
      )}
    </>
  );
}

function BagTab() {
  const session = useSession();
  const qc = useQueryClient();
  const plan = usePlan();
  const ro = session.archive.readOnly;
  const [pick, setPick] = useState("");
  const [error, setError] = useState<string | null>(null);
  async function mark(id: string, on: boolean) {
    setError(null);
    try {
      await updateEntity(session.ctx(), "location", id, { grab_bag: on ? 1 : 0 });
      setPick("");
      for (const k of INVALIDATE) await qc.invalidateQueries({ queryKey: k });
    } catch (e) {
      setError(errorText(e));
    }
  }
  const bags = plan.data?.bags ?? [];
  const names = bags.flatMap((b) => b.items.map((i) => i.name.toLowerCase())).join(" ");
  return (
    <>
      <p className="muted" style={{ maxWidth: "70ch" }}>
        Beredskabstasken er det, I tager med, hvis I skal forlade hjemmet. Markér en opbevaring (fx en taske i bryggerset) som beredskabstaske, og læg tingene i den under Bolig og inventar.
      </p>
      <div className="row filters">
        <label className="grow">
          Opbevaring
          <RefSelect type="location" labelCol="name" value={pick} onChange={setPick} emptyLabel="Vælg" allowCreate={false} />
        </label>
        <button type="button" className="primary" disabled={ro || !pick} onClick={() => mark(pick, true)}>
          Markér som beredskabstaske
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {bags.map((b) => (
        <div key={b.id} className="panel" style={{ marginBottom: "1rem" }}>
          <h2>
            {b.name} {b.where && b.where !== b.name && <span className="small muted">{b.where}</span>}
          </h2>
          {b.items.length === 0 ? (
            <p className="muted">Tasken er tom.</p>
          ) : (
            <ul>
              {b.items.map((i) => (
                <li key={i.id}>
                  <Link to={`/bolig?id=${i.id}`}>{i.name}</Link>
                  {i.quantity ? <span className="small muted"> {formatQuantity(i.quantity, i.unit)}</span> : null}
                  {i.expiry_date && <span className="small muted"> · holdbar til {formatDate(i.expiry_date)}</span>}
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="secondary" disabled={ro} onClick={() => mark(b.id, false)}>
            Fjern markeringen
          </button>
        </div>
      ))}
      <div className="panel">
        <h2>Huskeliste</h2>
        <ul className="plain">
          {GRAB_BAG_CHECKLIST.map((t) => {
            const first = t.split(/[ ,]/)[0]!.toLowerCase();
            const has = names.includes(first);
            return (
              <li key={t} className="line">
                <span>{t}</span>
                {bags.length > 0 && (has ? <StatusBadge kind="done">I tasken</StatusBadge> : <span className="muted small">Ikke registreret</span>)}
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}
