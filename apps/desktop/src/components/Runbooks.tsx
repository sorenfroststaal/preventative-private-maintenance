import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addRunbookStep,
  closeRunbookEvent,
  deathNotifyList,
  estateOverview,
  funeralWish,
  getEntity,
  FUNERAL_CEREMONIES,
  FUNERAL_FORMS,
  generateRunbookPdf,
  PHASE_LABELS,
  PHASES,
  resetRunbookStep,
  RUNBOOK_INTRO,
  RUNBOOK_LABELS,
  RUNBOOKS,
  runbookEvents,
  runbookSteps,
  saveRunbookStep,
  setRunbookStepDone,
  setRunbookStepResponsible,
  startRunbook,
  type EstateLine,
  type Phase,
  type Runbook,
  type RunbookEvent,
  type RunbookLink,
  type RunbookStep,
} from "@ppm/core";
import { FileDown } from "lucide-react";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { formatDate } from "../lib/format";
import { routeFor } from "../lib/routes";
import { Modal } from "./ui";
import { NewButton, StatusBadge, TextIconButton } from "./visual";
import { EntityForm, RefSelect } from "./EntityForm";
import { ArchiveButton } from "./ArchiveButton";

const INVALIDATE = [["runbook"], ["funeral_wish"], ["death_notify"]];

/** Where a step's information is in PPM. */
const LINKS: Record<RunbookLink, { to: string; label: string }> = {
  testament: { to: "/okonomi?tab=testament", label: "Testamente" },
  pension: { to: "/okonomi?tab=pension", label: "Pension" },
  policy: { to: "/forsikring", label: "Forsikringer" },
  loan: { to: "/okonomi?tab=loans", label: "Lån" },
  recurring: { to: "/okonomi?tab=recurring", label: "Faste udgifter" },
  property: { to: "/bolig", label: "Boliger" },
  account: { to: "/okonomi?tab=accounts", label: "Konti" },
  vehicle: { to: "/bil", label: "Biler" },
  health: { to: "/helbred", label: "Helbred" },
  funeral: { to: "/beredskab?tab=death", label: "Ønsker til begravelsen" },
  notify: { to: "/beredskab?tab=death", label: "Hvem skal have besked" },
  crisis_plan: { to: "/beredskab?tab=plan", label: "Kriseplan" },
  items: { to: "/bolig", label: "Bolig og inventar" },
};

function StepLink({ link }: { link: RunbookLink | null }) {
  if (!link) return null;
  const l = LINKS[link];
  return (
    <Link className="small" to={l.to}>
      {l.label}
    </Link>
  );
}

const dueText = (days: number | null) => (days === null ? "–" : days === 0 ? "Samme dag" : `${days} ${days === 1 ? "dag" : "dage"}`);

async function savePdf(session: ReturnType<typeof useSession>, toast: ReturnType<typeof useToast>, name: string, make: () => Promise<Uint8Array>) {
  try {
    const path = session.archive.path("eksport", `${name}-${session.env.clock.today().replace(/-/g, "")}.pdf`);
    await session.env.fs.writeFile(path, await make());
    toast(`Køreplanen er gemt: ${path}`);
  } catch (e) {
    toast(errorText(e), "error");
  }
}

/**
 * Beredskab › Køreplaner (schemaVersion 37): what the household does after a death, in serious illness and
 * after a fire or water damage. PPM's steps until the household adjusts them, who does what, and a running
 * checklist with dates when it happens.
 */
export function RunbooksTab() {
  const session = useSession();
  const today = session.env.clock.today();
  const [runbook, setRunbook] = useState<Runbook>("death");
  const events = useQuery({ queryKey: ["runbook", "events", today], queryFn: () => runbookEvents(session.archive.db, { today }) });
  return (
    <>
      {(events.data ?? []).map((e) => (
        <EventPanel key={e.id} ev={e} />
      ))}
      <div className="row filters" role="group" aria-label="Køreplan">
        {RUNBOOKS.map((r) => (
          <button key={r} type="button" className={r === runbook ? "primary" : "secondary"} aria-pressed={r === runbook} onClick={() => setRunbook(r)}>
            {RUNBOOK_LABELS[r]}
          </button>
        ))}
      </div>
      <p className="small muted">
        Strømsvigt, storm og andre kortvarige kriser står i <Link to="/beredskab?tab=plan">Kriseplan</Link>.
      </p>
      <RunbookPlan key={runbook} runbook={runbook} />
    </>
  );
}

function EventPanel({ ev }: { ev: RunbookEvent }) {
  const session = useSession();
  const toast = useToast();
  const qc = useQueryClient();
  const ro = session.archive.readOnly;
  const [error, setError] = useState<string | null>(null);
  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ["runbook"] });
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <div className="panel" data-event={ev.id} style={{ marginBottom: "1rem" }}>
      <h2>
        {ev.label}
        {ev.person ? `: ${ev.person}` : ""} <span className="small muted">{formatDate(ev.event_date)}</span>
      </h2>
      <p aria-live="polite">
        {ev.done} af {ev.total} trin gjort{" "}
        {ev.overdue > 0 && (
          <StatusBadge kind="overdue">
            {ev.overdue} {ev.overdue === 1 ? "frist" : "frister"} overskredet
          </StatusBadge>
        )}
      </p>
      {ev.note && <p className="small">{ev.note}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {PHASES.map((phase) => {
        const steps = ev.steps.filter((s) => s.phase === phase);
        if (!steps.length) return null;
        return (
          <div key={phase}>
            <h3>{PHASE_LABELS[phase]}</h3>
            <table className="list" aria-label={`${ev.label}: ${PHASE_LABELS[phase]}`}>
              <tbody>
                {steps.map((s) => (
                  <tr key={s.id}>
                    <td style={{ width: "2rem" }}>
                      <input type="checkbox" checked={!!s.done_date} disabled={ro} aria-label={`Gjort: ${s.title}`} onChange={(e) => act(() => setRunbookStepDone(session.ctx(), s.id, e.target.checked))} />
                    </td>
                    <td>
                      <span style={s.done_date ? { textDecoration: "line-through" } : undefined}>{s.title}</span>
                      {s.note && <div className="small muted">{s.note}</div>}
                      <StepLink link={s.link} />
                    </td>
                    <td>
                      {s.due_date && (s.overdue ? <StatusBadge kind="overdue">{formatDate(s.due_date)}</StatusBadge> : <span className="small">senest {formatDate(s.due_date)}</span>)}
                      {s.done_date && <div className="small muted">gjort {formatDate(s.done_date)}</div>}
                    </td>
                    <td style={{ minWidth: "10rem" }}>
                      <RefSelect
                        type="person"
                        labelCol="name"
                        value={s.responsible_person_id ?? ""}
                        onChange={(v) => act(() => setRunbookStepResponsible(session.ctx(), s.id, v || null))}
                        emptyLabel="Ingen ansvarlig"
                        allowCreate={false}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
      <div className="row" style={{ marginTop: "0.5rem" }}>
        <TextIconButton icon={FileDown} onClick={() => savePdf(session, toast, `koereplan-${ev.runbook}`, () => generateRunbookPdf(session.archive.db, { today: session.env.clock.today(), runbook: ev.runbook, eventId: ev.id }))}>
          Udskriv tjeklisten (PDF)
        </TextIconButton>
        <button type="button" className="secondary" disabled={ro} onClick={() => act(() => closeRunbookEvent(session.ctx(), ev.id))}>
          Afslut køreplanen
        </button>
      </div>
    </div>
  );
}

function RunbookPlan({ runbook }: { runbook: Runbook }) {
  const session = useSession();
  const toast = useToast();
  const qc = useQueryClient();
  const ro = session.archive.readOnly;
  const [showHidden, setShowHidden] = useState(false);
  const [editing, setEditing] = useState<RunbookStep | "new" | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const steps = useQuery({ queryKey: ["runbook", "steps", runbook, showHidden], queryFn: () => runbookSteps(session.archive.db, runbook, { includeHidden: showHidden }) });
  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ["runbook"] });
    } catch (e) {
      setError(errorText(e));
    }
  }
  const label = RUNBOOK_LABELS[runbook];
  return (
    <div data-runbook={runbook}>
      <h2>Køreplan: {label.toLowerCase()}</h2>
      <p className="muted" style={{ maxWidth: "70ch" }}>
        {RUNBOOK_INTRO[runbook]} Trinnene er PPM's forslag – ret dem, skjul dem, I ikke har brug for, og vælg, hvem der gør hvad.
      </p>
      <div className="row">
        <button type="button" className="primary" disabled={ro} onClick={() => setStarting(true)}>
          Sæt køreplanen i gang
        </button>
        <TextIconButton icon={FileDown} onClick={() => savePdf(session, toast, `koereplan-${runbook}`, () => generateRunbookPdf(session.archive.db, { today: session.env.clock.today(), runbook }))}>
          Lav køreplan (PDF)
        </TextIconButton>
        <label className="row" style={{ gap: "0.4rem" }}>
          <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
          Vis skjulte trin
        </label>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {PHASES.map((phase) => {
        const inPhase = (steps.data ?? []).filter((s) => s.phase === phase);
        if (!inPhase.length) return null;
        return (
          <div key={phase}>
            <h3>{PHASE_LABELS[phase]}</h3>
            <table className="list" aria-label={`${label}: ${PHASE_LABELS[phase]}`}>
              <thead>
                <tr>
                  <th>Trin</th>
                  <th>Frist</th>
                  <th>Ansvarlig</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {inPhase.map((s) => (
                  <tr key={s.ref} data-step={s.ref} className={s.hidden ? "muted" : undefined}>
                    <td>
                      {s.title} {s.own && <span className="small muted">(eget trin)</span>}
                      {s.hidden && <span className="small muted"> (skjult)</span>}
                      {s.note && <div className="small muted">{s.note}</div>}
                      <StepLink link={s.link} />
                    </td>
                    <td className="small">{dueText(s.due_days)}</td>
                    <td style={{ minWidth: "10rem" }}>
                      <RefSelect
                        type="person"
                        labelCol="name"
                        value={s.responsible_person_id ?? ""}
                        onChange={(v) => act(() => saveRunbookStep(session.ctx(), runbook, s.ref, { responsible_person_id: v || null }))}
                        where={{ household: "1" }}
                        emptyLabel="Ingen"
                        allowCreate={false}
                      />
                    </td>
                    <td className="row">
                      <button type="button" className="secondary" disabled={ro} onClick={() => setEditing(s)} aria-label={`Ret trin: ${s.title}`}>
                        Ret
                      </button>
                      <button type="button" className="secondary" disabled={ro} onClick={() => act(() => saveRunbookStep(session.ctx(), runbook, s.ref, { hidden: !s.hidden }))}>
                        {s.hidden ? "Vis" : "Skjul"}
                      </button>
                      {!s.own && s.id && (
                        <button type="button" className="secondary" disabled={ro} onClick={() => act(() => resetRunbookStep(session.ctx(), runbook, s.ref))}>
                          Brug forslaget
                        </button>
                      )}
                      {s.own && <ArchiveButton type="runbook_step" id={s.ref} label={s.title} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
      <NewButton onClick={() => setEditing("new")} disabled={ro}>
        Nyt trin
      </NewButton>
      <p className="small muted" style={{ marginTop: "1rem" }}>
        Kilde: borger.dk (Når livet slutter). Frister og regler kan ændre sig – tjek dem for jeres egen situation.
      </p>
      {editing && <StepDialog runbook={runbook} step={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {starting && <StartDialog runbook={runbook} onClose={() => setStarting(false)} />}
    </div>
  );
}

function StepDialog({ runbook, step, onClose }: { runbook: Runbook; step: RunbookStep | null; onClose(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const [title, setTitle] = useState(step?.title ?? "");
  const [note, setNote] = useState(step?.note ?? "");
  const [phase, setPhase] = useState<Phase>(step?.phase ?? "week");
  const [due, setDue] = useState(step?.due_days === null || step?.due_days === undefined ? "" : String(step.due_days));
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setError(null);
    try {
      const patch = { title, note, phase, due_days: due.trim() === "" ? null : Number(due) };
      if (!title.trim()) throw new Error("Skriv, hvad der skal gøres");
      if (patch.due_days !== null && (!Number.isInteger(patch.due_days) || patch.due_days < 0)) throw new Error("Fristen skal være et helt antal dage");
      if (step) await saveRunbookStep(session.ctx(), runbook, step.ref, patch);
      else await addRunbookStep(session.ctx(), runbook, patch);
      await qc.invalidateQueries({ queryKey: ["runbook"] });
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <Modal title={step ? "Ret trin" : "Nyt trin"} onClose={onClose}>
      <label>
        Hvad skal gøres
        <input value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label>
        Note
        <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="row">
        <label className="grow">
          Hvornår
          <select value={phase} onChange={(e) => setPhase(e.target.value as Phase)}>
            {PHASES.map((p) => (
              <option key={p} value={p}>
                {PHASE_LABELS[p]}
              </option>
            ))}
          </select>
        </label>
        <label className="grow">
          Frist (dage efter)
          <input type="number" min={0} value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="row">
        <button type="button" className="primary" onClick={save}>
          Gem
        </button>
        <button type="button" className="secondary" onClick={onClose}>
          Annullér
        </button>
      </div>
    </Modal>
  );
}

function StartDialog({ runbook, onClose }: { runbook: Runbook; onClose(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const [person, setPerson] = useState("");
  const [date, setDate] = useState(session.env.clock.today());
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  async function start() {
    setError(null);
    try {
      await startRunbook(session.ctx(), { runbook, event_date: date, person_id: person || null, note });
      await qc.invalidateQueries({ queryKey: ["runbook"] });
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <Modal title={`Sæt køreplanen i gang: ${RUNBOOK_LABELS[runbook].toLowerCase()}`} onClose={onClose}>
      <p className="small muted">Trinnene kopieres til en tjekliste med frister ud fra datoen. I kan krydse af og skifte ansvarlig undervejs.</p>
      <label>
        {runbook === "death" ? "Hvem er død" : runbook === "illness" ? "Hvem er syg" : "Hvem gælder det (valgfrit)"}
        <RefSelect type="person" labelCol="name" value={person} onChange={setPerson} where={{ household: "1" }} emptyLabel="Ingen" allowCreate={false} />
      </label>
      <label>
        Dato
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <label>
        Note
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="row">
        <button type="button" className="primary" onClick={start}>
          Sæt i gang
        </button>
        <button type="button" className="secondary" onClick={onClose}>
          Annullér
        </button>
      </div>
    </Modal>
  );
}

// ---------- Ved dødsfald: wishes, who to tell and what PPM knows ----------

const ESTATE_SECTIONS: { key: keyof Awaited<ReturnType<typeof estateOverview>>; label: string }[] = [
  { key: "testaments", label: "Testamente, ægtepagt og fuldmagt" },
  { key: "pensions", label: "Pension og livsforsikring" },
  { key: "policies", label: "Forsikringer" },
  { key: "loans", label: "Lån" },
  { key: "recurring", label: "Faste udgifter og abonnementer" },
  { key: "properties", label: "Boliger" },
  { key: "accounts", label: "Konti" },
  { key: "vehicles", label: "Biler" },
];

const estateRoute = (l: EstateLine) => (l.type === "property" ? "/bolig" : l.type === "account" ? "/okonomi?tab=accounts" : routeFor(l.type, l.id));

/**
 * Beredskab › Ved dødsfald (schemaVersion 37): a person's funeral wishes, who should be told, and what PPM
 * knows that the survivors need – gathered in one place.
 */
export function DeathTab() {
  const session = useSession();
  const toast = useToast();
  const ro = session.archive.readOnly;
  const [person, setPerson] = useState("");
  const [editWish, setEditWish] = useState(false);
  const [notifyEdit, setNotifyEdit] = useState<string | null>(null);
  const wish = useQuery({ queryKey: ["funeral_wish", person], queryFn: () => funeralWish(session.archive.db, person), enabled: !!person });
  const notify = useQuery({ queryKey: ["death_notify", "list", person], queryFn: () => deathNotifyList(session.archive.db, person || null) });
  const estate = useQuery({ queryKey: ["runbook", "estate", person], queryFn: () => estateOverview(session.archive.db, person || null) });
  const w = wish.data;
  return (
    <>
      <p className="muted" style={{ maxWidth: "70ch" }}>
        Skriv ønskerne til begravelsen og listen over, hvem der skal have besked, mens I kan. Nederst samler PPM det, de efterladte skal bruge: testamente, pension, forsikringer, lån og faste
        udgifter.
      </p>
      <div className="row filters">
        <label className="grow">
          Person
          <RefSelect type="person" labelCol="name" value={person} onChange={setPerson} where={{ household: "1" }} emptyLabel="Hele husstanden" allowCreate={false} />
        </label>
        <TextIconButton
          icon={FileDown}
          onClick={() => savePdf(session, toast, "koereplan-doedsfald", () => generateRunbookPdf(session.archive.db, { today: session.env.clock.today(), runbook: "death", personId: person || null }))}
        >
          Lav køreplan ved dødsfald (PDF)
        </TextIconButton>
      </div>

      {person && (
        <div className="panel" style={{ marginBottom: "1rem" }}>
          <h2>Ønsker til begravelsen</h2>
          {!w ? (
            <p className="muted">Ingen ønsker er skrevet ned endnu.</p>
          ) : (
            <dl className="facts">
              {w.form ? (
                <>
                  <dt>Form</dt>
                  <dd>{FUNERAL_FORMS[String(w.form)]}</dd>
                </>
              ) : null}
              {w.ceremony ? (
                <>
                  <dt>Ceremoni</dt>
                  <dd>{FUNERAL_CEREMONIES[String(w.ceremony)]}</dd>
                </>
              ) : null}
              {(
                [
                  ["Sted", w.place],
                  ["Gravsted", w.resting_place],
                  ["Musik og salmer", w.music],
                  ["Bedemand", [w.undertaker, w.undertaker_phone].filter(Boolean).join(", ")],
                  ["Øvrige ønsker", w.wishes],
                ] as [string, unknown][]
              )
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <span key={k} style={{ display: "contents" }}>
                    <dt>{k}</dt>
                    <dd style={{ whiteSpace: "pre-wrap" }}>{String(v)}</dd>
                  </span>
                ))}
            </dl>
          )}
          {w?.registered === 1 && <p className="small muted">Også registreret hos myndighederne.</p>}
          <button type="button" className="secondary" disabled={ro} onClick={() => setEditWish(true)}>
            {w ? "Ret ønskerne" : "Skriv ønskerne"}
          </button>
          <p className="small muted">Ønskerne kan også registreres digitalt på borger.dk, så kirkekontoret kan se dem.</p>
        </div>
      )}

      <h2>Hvem skal have besked</h2>
      <table className="list" aria-label="Hvem skal have besked">
        <thead>
          <tr>
            <th>Navn</th>
            <th>Relation</th>
            <th>Telefon</th>
            <th>E-mail</th>
            <th>Gælder</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {(notify.data ?? []).length === 0 && (
            <tr>
              <td colSpan={6} className="muted">
                Ingen endnu.
              </td>
            </tr>
          )}
          {(notify.data ?? []).map((n) => (
            <tr key={n.id}>
              <td>{n.name}</td>
              <td>{n.relation ?? "–"}</td>
              <td>{n.phone ?? "–"}</td>
              <td>{n.email ?? "–"}</td>
              <td>{n.everyone ? "Alle i husstanden" : "Kun denne person"}</td>
              <td className="row">
                <button type="button" className="secondary" disabled={ro} onClick={() => setNotifyEdit(n.id)}>
                  Ret
                </button>
                <ArchiveButton type="death_notify" id={n.id} label={n.name} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <NewButton onClick={() => setNotifyEdit("new")} disabled={ro}>
        Ny på listen
      </NewButton>

      <h2 style={{ marginTop: "1.5rem" }}>Det ved PPM</h2>
      <p className="small muted">{person ? "Testamenter, pensioner og faste udgifter er dem, der hører til personen. Resten er husstandens." : "Alt, der hører til husstanden."}</p>
      {estate.data &&
        ESTATE_SECTIONS.map(({ key, label }) => (
          <div key={key} className="panel" style={{ marginBottom: "0.75rem" }} data-estate={key}>
            <h3>{label}</h3>
            {estate.data[key].length === 0 ? (
              <p className="small muted">Intet registreret.</p>
            ) : (
              <ul>
                {estate.data[key].map((l) => (
                  <li key={l.id}>
                    <Link to={estateRoute(l)}>{l.title}</Link>
                    {l.detail && <span className="small muted"> – {l.detail}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}

      {editWish && person && (
        <Modal title="Ønsker til begravelsen" onClose={() => setEditWish(false)} wide>
          <EntityForm
            type="funeral_wish"
            row={w ?? null}
            fixed={{ person_id: person }}
            invalidate={INVALIDATE}
            noIcon
            onSaved={() => setEditWish(false)}
            onCancel={() => setEditWish(false)}
          />
        </Modal>
      )}
      {notifyEdit && <NotifyDialog id={notifyEdit === "new" ? null : notifyEdit} person={person} onClose={() => setNotifyEdit(null)} />}
    </>
  );
}

function NotifyDialog({ id, person, onClose }: { id: string | null; person: string; onClose(): void }) {
  const session = useSession();
  const row = useQuery({
    queryKey: ["death_notify", "row", id],
    queryFn: () => getEntity(session.archive.db, "death_notify", id!),
    enabled: !!id,
  });
  if (id && !row.data) return null;
  return (
    <Modal title={id ? "Ret" : "Ny på listen"} onClose={onClose}>
      <EntityForm type="death_notify" row={id ? row.data : null} defaults={{ person_id: person || null }} invalidate={INVALIDATE} noIcon onSaved={onClose} onCancel={onClose} />
    </Modal>
  );
}
