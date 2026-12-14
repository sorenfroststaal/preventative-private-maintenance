/**
 * Cases linked to what they are about (schemaVersion 33): the Sager tab on a component, a policy or a
 * car, "Hører til" on a case under Kommunikation, and "Start forsikringssag" under Forsikring.
 */
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import {
  caseLinks,
  casesFor,
  listEntities,
  policiesForItem,
  startInsuranceCase,
  startLinkedCase,
  unlinkCase,
  type CaseTarget,
  type CaseTargetType,
  type CommCategory,
} from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { routeFor } from "../lib/routes";
import { formatDate } from "../lib/format";
import { COMM_CATEGORY_OPTIONS, optionLabel } from "../lib/entityFields";
import { Empty, Modal } from "./ui";
import { RefSelect } from "./EntityForm";

const STATUS: Record<string, string> = { open: "Åben", waiting: "Venter på svar", closed: "Lukket" };

const invalidateCases = async (qc: ReturnType<typeof useQueryClient>) => {
  for (const k of [["comm_case"], ["cases"], ["claim"], ["communication"]]) await qc.invalidateQueries({ queryKey: k });
};

/** The cases on a target, each with a link to Kommunikation, and "Ny sag". */
export function CasesTab({ type, id, name }: { type: CaseTargetType; id: string; name: string }) {
  const session = useSession();
  const [creating, setCreating] = useState(false);
  const q = useQuery({ queryKey: ["cases", type, id], queryFn: () => casesFor(session.archive.db, type, id, session.user.id) });
  return (
    <div>
      {q.data?.length === 0 && <Empty>Ingen sager endnu. En forsikringssag, en reklamation eller en sag med lægen vises både her og under Kommunikation.</Empty>}
      <ul className="plain">
        {(q.data ?? []).map((c) => (
          <li key={c.id} className="line">
            <span>
              <Link to={routeFor("comm_case", c.id)}>{c.title}</Link>
              <span className="small muted"> · {optionLabel(COMM_CATEGORY_OPTIONS, c.category)}</span>
            </span>
            <span className="muted">{STATUS[c.status] ?? c.status}</span>
            <span className="muted small">{formatDate(c.opened_date)}</span>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => setCreating(true)} disabled={session.archive.readOnly}>
        Ny sag
      </button>
      {creating && <NewCaseDialog target={{ type, id }} name={name} onClose={() => setCreating(false)} />}
    </div>
  );
}

/**
 * A case about a target: Forsikring (choose the policy; creates the claim too), Reklamation, Læge or another
 * category. The case lands under Kommunikation and on the target.
 */
function NewCaseDialog({ target, name, onClose }: { target: CaseTarget; name: string; onClose(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const today = session.env.clock.today();
  const [category, setCategory] = useState<CommCategory>(target.type === "policy" ? "insurance" : "complaint");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(today);
  const [policyId, setPolicyId] = useState(target.type === "policy" ? target.id : "");
  const [contactId, setContactId] = useState("");
  const [priv, setPriv] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const covering = useQuery({
    queryKey: ["policy", "for-item", target.id],
    queryFn: () => policiesForItem(session.archive.db, target.id),
    enabled: target.type === "item",
  });
  const policies = useQuery({ queryKey: ["policy", "list"], queryFn: () => listEntities(session.archive.db, "policy", { orderBy: "title" }) });
  const coveringIds = new Set((covering.data ?? []).map((p) => String(p.id)));
  const policyOptions = [...(policies.data ?? [])].sort((a, b) => Number(coveringIds.has(String(b.id))) - Number(coveringIds.has(String(a.id))));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const privateUserId = priv ? session.user.id : null;
      if (category === "insurance") {
        if (!policyId) throw new Error("Vælg den police, skaden hører under");
        await startInsuranceCase(session.ctx(), {
          policyId,
          description: title || `Skade på ${name}`,
          incidentDate: date,
          targets: target.type === "policy" ? [] : [target],
          privateUserId,
        });
      } else {
        await startLinkedCase(session.ctx(), {
          title: title || `${optionLabel(COMM_CATEGORY_OPTIONS, category)}: ${name}`,
          category,
          openedDate: date,
          contactId: contactId || null,
          targets: [target],
          privateUserId,
        });
      }
      await invalidateCases(qc);
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={`Ny sag om ${name}`} onClose={onClose}>
      <form className="entity-form" onSubmit={submit} aria-label="Ny sag">
        <div className="grid2">
          <div>
            <label htmlFor="nc-cat">Slags sag</label>
            <select id="nc-cat" value={category} onChange={(e) => setCategory(e.target.value as CommCategory)}>
              {COMM_CATEGORY_OPTIONS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="nc-date">{category === "insurance" ? "Skadedato" : "Startet"}</label>
            <input id="nc-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          {category === "insurance" ? (
            <div className="span2">
              <label htmlFor="nc-policy">Police *</label>
              <select id="nc-policy" required value={policyId} onChange={(e) => setPolicyId(e.target.value)} disabled={target.type === "policy"}>
                <option value="">Vælg …</option>
                {policyOptions.map((p) => (
                  <option key={String(p.id)} value={String(p.id)}>
                    {String(p.title)}
                    {coveringIds.has(String(p.id)) ? " (dækker genstanden)" : ""}
                  </option>
                ))}
              </select>
              <div className="small muted">Opretter også en skadesag på policen. Forsikringsselskabet bliver sagens instans.</div>
            </div>
          ) : (
            <div className="span2">
              <label htmlFor="nc-contact">Instans (fx butikken, lægen)</label>
              <RefSelect id="nc-contact" type="contact" labelCol="name" value={contactId} onChange={setContactId} />
            </div>
          )}
          <div className="span2">
            <label htmlFor="nc-title">{category === "insurance" ? "Hvad skete der?" : "Titel"}</label>
            <input id="nc-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={category === "insurance" ? `Fx vandskade på ${name}` : `Fx reklamation over ${name}`} />
          </div>
          <label className="span2 row" style={{ gap: 6, fontWeight: "normal" }}>
            <input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} /> Privat – kun synlig for mig
          </label>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="row">
          <button className="primary" type="submit" disabled={busy || session.archive.readOnly}>
            {category === "insurance" ? "Start forsikringssag" : "Opret sag"}
          </button>
          <button type="button" onClick={onClose}>
            Annullér
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** "Start forsikringssag" under a policy: the claim and the case in one go. */
export function StartInsuranceCaseButton({ policyId, policyTitle }: { policyId: string; policyTitle: string }) {
  const session = useSession();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="primary" onClick={() => setOpen(true)} disabled={session.archive.readOnly}>
        Start forsikringssag
      </button>
      {open && <NewCaseDialog target={{ type: "policy", id: policyId }} name={policyTitle} onClose={() => setOpen(false)} />}
    </>
  );
}

/** What a case is about, with links, under Kommunikation. */
export function CaseLinksPanel({ caseId }: { caseId: string }) {
  const session = useSession();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["comm_case", "links", caseId], queryFn: () => caseLinks(session.archive.db, caseId) });
  if (!q.data?.length) return null;
  return (
    <div className="case-links">
      <span className="small muted">Hører til:</span>
      {q.data.map((l) => (
        <span key={`${l.type}:${l.id}`} className="chip">
          {["claim", "defect", "health_visit"].includes(l.type) ? (
            <span title={l.type_label}>
              {l.type_label}: {l.label}
            </span>
          ) : (
            <Link to={routeFor(l.type, l.id)} title={l.type_label}>
              {l.type_label}: {l.label}
            </Link>
          )}
          {!session.archive.readOnly && (
            <button
              type="button"
              className="link"
              aria-label={`Fjern koblingen til ${l.label}`}
              onClick={async () => {
                await unlinkCase(session.ctx(), caseId, { type: l.type, id: l.id });
                await invalidateCases(qc);
              }}
            >
              <X size={12} aria-hidden="true" />
            </button>
          )}
        </span>
      ))}
    </div>
  );
}
