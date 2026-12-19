/**
 * Beredskab on the phone (schemaVersion 35–36): the crisis plan, numbers and contacts, important places,
 * health and what is missing. The last copy is kept on the phone, so the plan can be read when the
 * computer or the net is down (the service worker keeps the app itself).
 */
import { useEffect, useState } from "react";
import { FileDown, Phone } from "lucide-react";
import { api, getToken } from "./api";
import { Header } from "./ui";

const CACHE_KEY = "ppm.preparedness";

interface Contact {
  name: string;
  role: string | null;
  phone: string | null;
}
interface Plan {
  scenarios: { scenario: string; label: string; steps: string; meeting_point: string | null; responsible: string | null; places: { id: string; label: string; where: string | null; note: string | null }[] }[];
  official: { label: string; phone: string }[];
  contacts: Contact[];
  householdContacts: Contact[];
  health: { person_id: string; name: string; blood_type: string | null; medication: string[]; allergies: string[]; hidden: boolean }[];
  policies: { id: string; title: string; insurer: string | null; policy_number: string | null; phone: string | null }[];
  bags: { id: string; name: string; where: string | null; items: { id: string; name: string }[] }[];
  status: { days: number; missing: string[]; lines: { key: string; label: string; ok: boolean; required: boolean }[] };
  saved_at: string;
}

function readCache(): Plan | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as Plan) : null;
  } catch {
    return null;
  }
}

const tel = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

function ContactRow({ c }: { c: Contact }) {
  return (
    <li className="row">
      <div className="grow">
        <div>{c.name}</div>
        {c.role && <div className="small muted">{c.role}</div>}
      </div>
      {c.phone && (
        <a className="pill" href={tel(c.phone)} aria-label={`Ring til ${c.name}`}>
          <Phone size={16} aria-hidden="true" /> {c.phone}
        </a>
      )}
    </li>
  );
}

export function PreparednessScreen({ onBack }: { onBack(): void }) {
  const [plan, setPlan] = useState<Plan | null>(() => readCache());
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    api<Plan>("/api/preparedness")
      .then((p) => {
        if (!live) return;
        setPlan(p);
        setOffline(false);
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(p));
        } catch {
          // Storage full or private mode: the plan is still shown now.
        }
      })
      .catch(() => live && setOffline(true))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, []);

  async function openPdf() {
    const res = await fetch("/api/preparedness/pdf", { headers: { authorization: `Bearer ${getToken() ?? ""}` } });
    if (!res.ok) return;
    const url = URL.createObjectURL(await res.blob());
    window.open(url, "_blank");
  }

  return (
    <>
      <Header title="Beredskab" onBack={onBack} />
      {offline && plan && (
        <p className="banner">
          Kan ikke nå computeren. Viser kopien fra {new Date(plan.saved_at).toLocaleString("da-DK", { dateStyle: "short", timeStyle: "short" })}.
        </p>
      )}
      {offline && !plan && <p className="banner error">Kan ikke nå computeren, og der er ingen gemt kopi endnu. Åbn Beredskab, mens telefonen er på hjemmets wifi.</p>}
      {loading && !plan && <p className="muted">Henter …</p>}
      {plan && (
        <>
          <section className="card">
            <h2>Ring</h2>
            <ul className="rows">
              {plan.official.map((o) => (
                <ContactRow key={o.phone} c={{ name: o.label, role: null, phone: o.phone }} />
              ))}
              {[...plan.householdContacts, ...plan.contacts].map((c) => (
                <ContactRow key={`${c.name}${c.phone}`} c={c} />
              ))}
            </ul>
          </section>
          {plan.scenarios.map((s) => (
            <details key={s.scenario} className="card" data-scenario={s.scenario}>
              <summary>
                <b>{s.label}</b>
              </summary>
              {s.meeting_point && (
                <p>
                  <b>Mødested:</b> {s.meeting_point}
                </p>
              )}
              {s.responsible && <p className="small muted">Ansvarlig: {s.responsible}</p>}
              <ol>
                {s.steps
                  .split("\n")
                  .filter((x) => x.trim())
                  .map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
              </ol>
              {s.places.map((p) => (
                <p key={p.id} className="small">
                  <b>{p.label}:</b> {[p.where, p.note].filter(Boolean).join(". ") || "ikke angivet"}
                </p>
              ))}
            </details>
          ))}
          <section className="card">
            <h2>Lager til {plan.status.days} døgn</h2>
            {plan.status.missing.length === 0 ? (
              <p>Beredskabet dækker {plan.status.days} døgn.</p>
            ) : (
              <p className="danger">Mangler: {plan.status.lines.filter((l) => l.required && !l.ok).map((l) => l.label.toLowerCase()).join(", ")}</p>
            )}
            {plan.bags.map((b) => (
              <p key={b.id} className="small">
                <b>{b.name}</b>
                {b.where && b.where !== b.name ? ` (${b.where})` : ""}: {b.items.map((i) => i.name).join(", ") || "tom"}
              </p>
            ))}
          </section>
          <section className="card">
            <h2>Helbred</h2>
            {plan.health.map((h) => (
              <div key={h.person_id} className="small" style={{ marginBottom: "0.5rem" }}>
                <b>{h.name}</b>
                {h.hidden ? (
                  <div className="muted">Private oplysninger</div>
                ) : (
                  <>
                    <div>Blodtype: {h.blood_type ?? "–"}</div>
                    {h.medication.length > 0 && <div>Medicin: {h.medication.join("; ")}</div>}
                    {h.allergies.length > 0 && <div>Allergier: {h.allergies.join("; ")}</div>}
                  </>
                )}
              </div>
            ))}
          </section>
          {plan.policies.length > 0 && (
            <section className="card">
              <h2>Forsikringer</h2>
              <ul className="rows">
                {plan.policies.map((p) => (
                  <ContactRow key={p.id} c={{ name: p.title, role: [p.insurer, p.policy_number ? `police ${p.policy_number}` : null].filter(Boolean).join(", ") || null, phone: p.phone }} />
                ))}
              </ul>
            </section>
          )}
          {!offline && (
            <button className="pill" onClick={openPdf}>
              <FileDown size={18} aria-hidden="true" /> Åbn nødmappen (PDF)
            </button>
          )}
        </>
      )}
    </>
  );
}
