/**
 * Økonomi › Skat (schemaVersion 35): forskuds- og årsopgørelser, fradrag, kørebog, bolig, værdipapirer,
 * udlejning, frister, satser and a year printout with Excel export. All figures come from core (repo/tax).
 */
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  compareTaxReturns,
  createTaxDeadlineTasks,
  deductionPostings,
  deductionSummary,
  investmentOverview,
  listEntities,
  listTaxReturns,
  mileageOverview,
  MILEAGE_PURPOSE_LABELS,
  INVESTMENT_KIND_LABELS,
  RENTAL_KIND_LABELS,
  parseDanishAmount,
  preliminaryCheck,
  propertyTaxOverview,
  rentalOverview,
  serviceDeductions,
  setTaxRates,
  setTransactionsDeduction,
  taxDeadlines,
  taxRates,
  taxYearHistory,
  taxYearReport,
  taxYearXlsx,
  TAX_DEDUCTION_LABELS,
  TAX_RATE_KEYS,
  TAX_RATE_LABELS,
  TAX_RETURN_KIND_LABELS,
  updateEntity,
  deleteRow,
  type EntityType,
  type Row,
  type TaxDeductionKind,
  type TaxRateKey,
} from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { EntityForm } from "../components/EntityForm";
import { DocumentsTab } from "../components/DetailTabs";
import { ArchiveButton } from "../components/ArchiveButton";
import { DetailPanel } from "../components/DetailPanel";
import { Empty, Modal, rowProps, Tabs } from "../components/ui";
import { NewButton, StatusBadge } from "../components/visual";
import { formatDate, formatMoney } from "../lib/format";
import { TAX_DEDUCTION_OPTIONS } from "../lib/entityFields";
import { printPage } from "../lib/printing";
import { revealFile } from "../platform/tauri";
import { askConfirm } from "../components/Confirm";

const TAX_KEY = ["tax"];

function Kpi({ n, label, title }: { n: string; label: string; title?: string }) {
  return (
    <div className="kpi kpi-static" style={{ ["--mc" as string]: "var(--c-finance)" }} title={title}>
      <div>
        <div className="kpi-n">{n}</div>
        <div className="kpi-label">{label}</div>
      </div>
    </div>
  );
}

const money = (v: unknown) => formatMoney(v === null || v === undefined ? null : Number(v));
const signed = (v: number | null) => (v === null ? "–" : `${v > 0 ? "+" : ""}${formatMoney(v)}`);

/** Opens a form for a new record of a type in a dialog; everything under "tax" is refreshed after saving. */
function useCreate() {
  const [creating, setCreating] = useState<{ type: EntityType; title: string; defaults?: Record<string, unknown>; fixed?: Record<string, unknown> } | null>(null);
  const dialog = creating && (
    <Modal title={creating.title} onClose={() => setCreating(null)} wide>
      <EntityForm type={creating.type} defaults={creating.defaults} fixed={creating.fixed} invalidate={[TAX_KEY]} onSaved={() => setCreating(null)} onCancel={() => setCreating(null)} />
    </Modal>
  );
  return { open: setCreating, dialog };
}

/** Edits an existing record in a side panel, with attachments where the type has them. */
function EditPanel({ type, row, title, label, onClose, docs }: { type: EntityType; row: Row; title: string; label: string; onClose(): void; docs?: Parameters<typeof DocumentsTab>[0]["targetType"] }) {
  const archivable = type !== "investment_year" && type !== "rental_entry";
  return (
    <DetailPanel
      key={String(row.id)}
      title={title}
      label={label}
      wide
      onClose={onClose}
      actions={archivable ? <ArchiveButton type={type} id={String(row.id)} label={label} onDone={onClose} /> : <DeleteButton type={type} id={String(row.id)} onDone={onClose} />}
    >
      {docs ? (
        <Tabs
          tabs={[
            { id: "info", label: "Oplysninger", content: () => <EntityForm type={type} row={row} invalidate={[TAX_KEY]} /> },
            { id: "docs", label: "Bilag", content: () => <DocumentsTab targetType={docs} targetId={String(row.id)} roles={["report", "letter", "receipt", "invoice", "contract", "other"]} /> },
          ]}
        />
      ) : (
        <EntityForm type={type} row={row} invalidate={[TAX_KEY]} />
      )}
    </DetailPanel>
  );
}

function DeleteButton({ type, id, onDone }: { type: EntityType; id: string; onDone(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  return (
    <button
      type="button"
      className="link"
      disabled={session.archive.readOnly}
      onClick={async () => {
        if (!(await askConfirm({ title: "Slet linjen?", message: "Linjen slettes. Du kan fortryde bagefter.", confirmLabel: "Slet" }))) return;
        try {
          await deleteRow(session.ctx(), type, id);
          await qc.invalidateQueries({ queryKey: TAX_KEY });
          onDone();
        } catch (e) {
          toast(errorText(e), "error");
        }
      }}
    >
      Slet
    </button>
  );
}

export function Taxes() {
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const thisYear = Number(session.env.clock.today().slice(0, 4));
  const year = Number(params.get("aar")) || thisYear;
  const sub = params.get("sub") ?? "overview";
  const go = (patch: Record<string, string | null>) => {
    const next: Record<string, string> = { tab: "tax", sub, aar: String(year) };
    for (const [k, v] of Object.entries({ ...patch })) {
      if (v === null) delete next[k];
      else next[k] = v;
    }
    setParams(next);
  };
  const years = Array.from({ length: 8 }, (_, i) => thisYear + 1 - i);
  return (
    <div>
      <div className="row" style={{ gap: 8, alignItems: "center", marginBottom: 8 }}>
        <label htmlFor="tax-year">Indkomstår</label>
        <select id="tax-year" value={year} onChange={(e) => go({ aar: e.target.value, id: null })}>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>
      <Tabs
        active={sub}
        onChange={(id) => go({ sub: id, id: null })}
        tabs={[
          { id: "overview", label: "Overblik", content: () => <TaxOverview year={year} /> },
          { id: "returns", label: "Opgørelser", content: () => <TaxReturns year={year} /> },
          { id: "deductions", label: "Fradrag", content: () => <Deductions year={year} /> },
          { id: "mileage", label: "Kørebog", content: () => <Mileage year={year} /> },
          { id: "property", label: "Bolig", content: () => <PropertyTax /> },
          { id: "investments", label: "Værdipapirer", content: () => <Investments year={year} /> },
          { id: "rental", label: "Udlejning", content: () => <Rentals year={year} /> },
          { id: "report", label: "Årsudskrift", content: () => <YearReport year={year} /> },
          { id: "rates", label: "Satser", content: () => <Rates year={year} /> },
        ]}
      />
      <p className="small muted">
        PPM henter intet fra Skattestyrelsen. Tallene skriver du selv ind fra skat.dk (TastSelv), eller de summeres fra posteringer, arbejdsordrer og kørebogen. Tjek altid reglerne på skat.dk.
      </p>
    </div>
  );
}

// ---------- Overblik ----------

function TaxOverview({ year }: { year: number }) {
  const session = useSession();
  const db = session.archive.db;
  const today = session.env.clock.today();
  const qc = useQueryClient();
  const toast = useToast();
  const sum = useQuery({ queryKey: [...TAX_KEY, "deductions", year], queryFn: () => deductionSummary(db, year) });
  const check = useQuery({ queryKey: [...TAX_KEY, "check", year, today], queryFn: () => preliminaryCheck(db, year, today) });
  const cmp = useQuery({ queryKey: [...TAX_KEY, "compare", year], queryFn: () => compareTaxReturns(db, year) });
  const service = useQuery({ queryKey: [...TAX_KEY, "service", year], queryFn: () => serviceDeductions(db, year) });
  const tasks = useMutation({
    mutationFn: () => createTaxDeadlineTasks(session.ctx()),
    onSuccess: async (n) => {
      await qc.invalidateQueries();
      toast(n ? `${n} skattefrister er oprettet som årlige opgaver` : "Skattefristerne findes allerede som opgaver");
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  const result = (cmp.data ?? []).reduce<number | null>((a, c) => {
    const v = c.fields.find((f) => f.key === "result_minor")?.final ?? null;
    return v === null ? a : (a ?? 0) + v;
  }, null);
  const missing = (service.data?.orders ?? []).filter((o) => o.missing.length).length;
  return (
    <div>
      <div className="kpis" role="region" aria-label={`Skat ${year}`}>
        <Kpi n={formatMoney(sum.data?.total_minor ?? 0)} label={`Registrerede fradrag ${year}`} title="Fra posteringer, arbejdsordrer og kørebogen" />
        <Kpi n={result === null ? "–" : signed(result)} label={result !== null && result < 0 ? "Overskydende skat" : "Restskat (årsopgørelse)"} />
        <Kpi n={String(check.data?.filter((c) => c.correct).length ?? 0)} label="Forskudsopgørelser, der bør rettes" />
        <Kpi n={String(missing)} label="Arbejdsordrer med fradrag, der mangler noget" />
      </div>

      {(check.data?.length ?? 0) > 0 && (
        <>
          <h3>Forskudsopgørelse mod det registrerede</h3>
          <table className="list" aria-label="Forskudsopgørelse mod registrerede fradrag">
            <thead>
              <tr>
                <th>Person</th>
                <th className="num">Fradrag på forskudsopgørelsen</th>
                <th className="num">Registreret i PPM</th>
                <th className="num">Forventet for hele året</th>
                <th className="num">Forskel</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {check.data!.map((c) => (
                <tr key={c.person_id ?? "none"}>
                  <td>{c.person_name}</td>
                  <td className="num">{c.expected_minor === null ? <span className="muted">Ingen forskudsopgørelse</span> : formatMoney(c.expected_minor)}</td>
                  <td className="num">{formatMoney(c.registered_minor)}</td>
                  <td className="num">{formatMoney(c.projected_minor)}</td>
                  <td className="num">{signed(c.diff_minor)}</td>
                  <td>{c.correct && <StatusBadge kind="overdue" title="Forskellen er mindst 5.000 kr. og 10 %">Overvej at rette</StatusBadge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small muted">Renteudgifter står på deres egen linje på forskudsopgørelsen og er ikke med her. For indeværende år regnes det registrerede op til et helt år.</p>
        </>
      )}

      <h3>Frister</h3>
      <table className="list" aria-label="Skattefrister">
        <tbody>
          {taxDeadlines(today).map((d) => (
            <tr key={d.key}>
              <td style={{ whiteSpace: "nowrap" }}>{d.approximate ? `ca. ${formatDate(d.date)}` : formatDate(d.date)}</td>
              <td>
                <strong>{d.title}</strong>
                <div className="small muted">{d.description}</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" disabled={session.archive.readOnly || tasks.isPending} onClick={() => tasks.mutate()}>
        Opret fristerne som årlige opgaver
      </button>
      <p className="small muted">Så kommer de på Overblik og i kalenderen med påmindelse 14 dage før.</p>
    </div>
  );
}

// ---------- Opgørelser ----------

function TaxReturns({ year }: { year: number }) {
  const session = useSession();
  const db = session.archive.db;
  const [params, setParams] = useSearchParams();
  const { open, dialog } = useCreate();
  const list = useQuery({ queryKey: [...TAX_KEY, "returns", year], queryFn: () => listTaxReturns(db, { year }) });
  const cmp = useQuery({ queryKey: [...TAX_KEY, "compare", year], queryFn: () => compareTaxReturns(db, year) });
  const hist = useQuery({ queryKey: [...TAX_KEY, "history"], queryFn: () => taxYearHistory(db) });
  const selectedId = params.get("id");
  const sel = list.data?.find((r) => r.id === selectedId) ?? null;
  const select = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set("id", id);
    else next.delete("id");
    setParams(next);
  };
  return (
    <div>
      <div className="row" style={{ gap: 8 }}>
        <NewButton disabled={session.archive.readOnly} onClick={() => open({ type: "tax_return", title: "Ny forskudsopgørelse", defaults: { tax_year: year, kind: "preliminary" } })}>
          Ny forskudsopgørelse
        </NewButton>
        <NewButton disabled={session.archive.readOnly} onClick={() => open({ type: "tax_return", title: "Ny årsopgørelse", defaults: { tax_year: year, kind: "final" } })}>
          Ny årsopgørelse
        </NewButton>
      </div>
      {cmp.data?.map((c) => (
        <div key={c.person_id}>
          <h3>
            {c.person_name} – {year}
          </h3>
          <table className="list" aria-label={`Forskudsopgørelse og årsopgørelse for ${c.person_name}`}>
            <thead>
              <tr>
                <th />
                <th className="num">Forskudsopgørelse{c.preliminary?.statement_date ? ` (${formatDate(String(c.preliminary.statement_date))})` : ""}</th>
                <th className="num">Årsopgørelse</th>
                <th className="num">Forskel</th>
              </tr>
            </thead>
            <tbody>
              {c.fields
                .filter((f) => f.preliminary !== null || f.final !== null)
                .map((f) => (
                  <tr key={f.key}>
                    <td>{f.label}</td>
                    <td className="num">{formatMoney(f.preliminary)}</td>
                    <td className="num">{formatMoney(f.final)}</td>
                    <td className="num">{signed(f.diff)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ))}
      <div className="split">
        <table className="list" aria-label={`Opgørelser ${year}`}>
          <thead>
            <tr>
              <th>Person</th>
              <th>Slags</th>
              <th>Dato</th>
              <th className="num">Skat i alt</th>
              <th className="num">Restskat / overskydende</th>
            </tr>
          </thead>
          <tbody>
            {list.data?.map((r) => (
              <tr key={r.id} {...rowProps(r.id === selectedId, () => select(r.id))}>
                <td>{r.person_name}</td>
                <td>{TAX_RETURN_KIND_LABELS[r.kind]}</td>
                <td>{formatDate((r.statement_date as string | null) ?? null)}</td>
                <td className="num">{money(r.total_tax_minor)}</td>
                <td className="num">{r.kind === "final" ? signed(r.result_minor_effective) : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {sel && <EditPanel type="tax_return" row={sel} title={`${TAX_RETURN_KIND_LABELS[sel.kind]} ${sel.tax_year}`} label={TAX_RETURN_KIND_LABELS[sel.kind]} docs="tax_return" onClose={() => select(null)} />}
      </div>
      {list.data?.length === 0 && <Empty>Ingen opgørelser for {year}. Skriv tallene ind fra forskudsopgørelsen og årsopgørelsen i TastSelv, og gem PDF'en som bilag.</Empty>}

      {(hist.data?.length ?? 0) > 1 && (
        <>
          <h3>År for år</h3>
          <table className="list" aria-label="Skat år for år">
            <thead>
              <tr>
                <th>År</th>
                <th>Person</th>
                <th className="num">Skattepligtig indkomst</th>
                <th className="num">Fradrag</th>
                <th className="num">Skat i alt</th>
                <th className="num">Restskat / overskydende</th>
              </tr>
            </thead>
            <tbody>
              {hist.data!.map((h) => (
                <tr key={`${h.tax_year}-${h.person_id}`}>
                  <td>
                    {h.tax_year}
                    {h.source === "preliminary" && <div className="small muted">forskud</div>}
                  </td>
                  <td>{h.person_name}</td>
                  <td className="num">{formatMoney(h.taxable_income_minor)}</td>
                  <td className="num">{formatMoney(h.deductions_minor)}</td>
                  <td className="num">{formatMoney(h.total_tax_minor)}</td>
                  <td className="num">{signed(h.result_minor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {dialog}
    </div>
  );
}

// ---------- Fradrag ----------

function Deductions({ year }: { year: number }) {
  const session = useSession();
  const db = session.archive.db;
  const qc = useQueryClient();
  const toast = useToast();
  const [kind, setKind] = useState<TaxDeductionKind | "">("");
  const sum = useQuery({ queryKey: [...TAX_KEY, "deductions", year], queryFn: () => deductionSummary(db, year) });
  const postings = useQuery({ queryKey: [...TAX_KEY, "postings", year], queryFn: () => deductionPostings(db, year) });
  const service = useQuery({ queryKey: [...TAX_KEY, "service", year], queryFn: () => serviceDeductions(db, year) });
  const cats = useQuery({ queryKey: [...TAX_KEY, "categories"], queryFn: () => listEntities(db, "category", { orderBy: "name" }) });
  const refresh = () => qc.invalidateQueries({ queryKey: TAX_KEY });
  const setTx = async (id: string, v: string) => {
    try {
      await setTransactionsDeduction(session.ctx(), [id], v === "" ? null : (v as TaxDeductionKind | "none"));
      await refresh();
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  const setCat = async (id: string, v: string) => {
    try {
      await updateEntity(session.ctx(), "category", id, { tax_deduction: v === "" ? null : (v as TaxDeductionKind) });
      await refresh();
      await qc.invalidateQueries({ queryKey: ["category"] });
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  const shown = (postings.data ?? []).filter((p) => !kind || p.kind === kind);
  const ro = session.archive.readOnly;
  return (
    <div>
      <table className="list" aria-label={`Fradrag ${year}`}>
        <thead>
          <tr>
            <th>Fradrag</th>
            <th className="num">Fra posteringer</th>
            <th className="num">Fra arbejdsordrer/kørebog</th>
            <th className="num">Kan trækkes fra</th>
            <th>Pr. person</th>
          </tr>
        </thead>
        <tbody>
          {sum.data?.kinds.map((k) => (
            <tr key={k.kind} {...rowProps(kind === k.kind, () => setKind(kind === k.kind ? "" : k.kind))}>
              <td>{k.label}</td>
              <td className="num">
                {formatMoney(k.postings_minor)}
                <div className="small muted">{k.postings_count} posteringer</div>
              </td>
              <td className="num">{k.other_count ? formatMoney(k.other_minor) : "–"}</td>
              <td className="num">
                <strong>{formatMoney(k.total_minor)}</strong>
              </td>
              <td className="small">{k.persons.map((p) => `${p.person_name}: ${formatMoney(p.amount_minor)}`).join(" · ")}</td>
            </tr>
          ))}
          {sum.data && (
            <tr>
              <td>
                <strong>I alt</strong>
              </td>
              <td />
              <td />
              <td className="num">
                <strong>{formatMoney(sum.data.total_minor)}</strong>
              </td>
              <td />
            </tr>
          )}
        </tbody>
      </table>
      {sum.data?.kinds.length === 0 && (
        <Empty>
          Ingen fradrag for {year} endnu. Markér kategorier med en fradragstype nedenfor, markér arbejdsordrer til servicefradrag, eller skriv ture i kørebogen.
        </Empty>
      )}
      {sum.data && (sum.data.rates.estimated.includes("service_cap") || sum.data.rates.estimated.includes("green_cap")) && (
        <p className="small muted">Loftet for servicefradrag eller grøn istandsættelse for {year} er ikke kendt endnu; sidste kendte år bruges. Ret det under Satser.</p>
      )}

      <h3>Servicefradrag og grøn istandsættelse fra arbejdsordrer</h3>
      <table className="list" aria-label="Arbejdsordrer med fradrag">
        <thead>
          <tr>
            <th>Dato</th>
            <th>Arbejde</th>
            <th>Type</th>
            <th>Person</th>
            <th className="num">Arbejdsløn</th>
            <th>Mangler</th>
          </tr>
        </thead>
        <tbody>
          {service.data?.orders.map((o) => (
            <tr key={o.id}>
              <td>{formatDate(o.date)}</td>
              <td>
                <Link to={`/arbejdsordrer?id=${o.id}`}>{o.title}</Link>
                {o.contact_name && <div className="small muted">{o.contact_name}</div>}
              </td>
              <td>{o.kind === "service" ? "Servicefradrag" : "Grøn istandsættelse"}</td>
              <td>{o.person_name ?? "–"}</td>
              <td className="num">{formatMoney(o.labour_minor)}</td>
              <td>{o.missing.length ? <StatusBadge kind="missing">{o.missing.join(", ")}</StatusBadge> : <StatusBadge kind="done">Klar</StatusBadge>}</td>
            </tr>
          ))}
          {service.data?.orders.length === 0 && (
            <tr>
              <td colSpan={6} className="muted small">
                Ingen. Vælg "Skattefradrag" på en arbejdsordre, og skriv arbejdslønnen uden moms. Vedhæft fakturaen som bilag.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      <h3>Posteringer med fradrag{kind ? ` – ${TAX_DEDUCTION_LABELS[kind]}` : ""}</h3>
      {kind && (
        <button type="button" className="link" onClick={() => setKind("")}>
          Vis alle fradrag
        </button>
      )}
      <table className="list" aria-label="Posteringer med fradrag">
        <thead>
          <tr>
            <th>Dato</th>
            <th>Tekst</th>
            <th>Kategori</th>
            <th>Personer</th>
            <th className="num">Fradrag</th>
            <th>Fradragstype</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((p) => (
            <tr key={p.id}>
              <td>{formatDate(p.booking_date)}</td>
              <td>{p.text}</td>
              <td>{p.category_name ?? "–"}</td>
              <td>{p.persons.map((x) => x.name).join(", ") || <span className="muted">Ikke fordelt</span>}</td>
              <td className="num">{formatMoney(p.deduction_minor)}</td>
              <td>
                <select aria-label={`Fradragstype for ${p.text}`} disabled={ro} value={p.source === "transaction" ? p.kind : ""} onChange={(e) => void setTx(p.id, e.target.value)}>
                  <option value="">Fra kategorien{p.source === "category" ? ` (${TAX_DEDUCTION_LABELS[p.kind]})` : ""}</option>
                  {TAX_DEDUCTION_OPTIONS.map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                  <option value="none">Ikke et fradrag</option>
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted">Personerne på en postering vælges under Økonomi › Posteringer. En postering med flere personer deles ligeligt mellem dem.</p>

      <h3>Kategorier med fradrag</h3>
      <table className="list" aria-label="Kategorier og fradrag">
        <thead>
          <tr>
            <th>Kategori</th>
            <th>Fradragstype</th>
          </tr>
        </thead>
        <tbody>
          {(cats.data ?? [])
            .filter((c) => c.kind === "expense" && !c.archived_at)
            .map((c) => (
              <tr key={String(c.id)}>
                <td>{String(c.name)}</td>
                <td>
                  <select aria-label={`Fradrag for ${String(c.name)}`} disabled={ro} value={(c.tax_deduction as string | null) ?? ""} onChange={(e) => void setCat(String(c.id), e.target.value)}>
                    <option value="">Intet fradrag</option>
                    {TAX_DEDUCTION_OPTIONS.map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
        </tbody>
      </table>
      <p className="small muted">En underkategori arver fradraget fra sin overkategori, hvis den ikke har sit eget.</p>
    </div>
  );
}

// ---------- Kørebog ----------

function Mileage({ year }: { year: number }) {
  const session = useSession();
  const db = session.archive.db;
  const { open, dialog } = useCreate();
  const [selected, setSelected] = useState<string | null>(null);
  const q = useQuery({ queryKey: [...TAX_KEY, "mileage", year], queryFn: () => mileageOverview(db, year) });
  const sel = q.data?.trips.find((t) => t.id === selected) ?? null;
  const est = q.data?.rates.estimated.filter((k) => k.startsWith("commute") || k.startsWith("allowance")) ?? [];
  return (
    <div>
      <NewButton disabled={session.archive.readOnly} onClick={() => open({ type: "mileage_trip", title: "Ny tur i kørebogen", defaults: { trip_date: session.env.clock.today(), purpose: "commute", days: 1 } })}>
        Ny tur
      </NewButton>
      {(q.data?.persons.length ?? 0) > 0 && (
        <table className="list" aria-label={`Kørsel ${year} pr. person`}>
          <thead>
            <tr>
              <th>Person</th>
              <th className="num">Km til arbejde</th>
              <th className="num">Dage</th>
              <th className="num">Befordringsfradrag</th>
              <th className="num">Erhvervsmæssige km</th>
              <th className="num">Skattefri godtgørelse højst</th>
              <th className="num">Modtaget</th>
              <th className="num">Private km</th>
            </tr>
          </thead>
          <tbody>
            {q.data!.persons.map((p) => (
              <tr key={p.person_id ?? "none"}>
                <td>{p.person_name}</td>
                <td className="num">{p.commute_km.toLocaleString("da-DK")}</td>
                <td className="num">{p.commute_days}</td>
                <td className="num">{formatMoney(p.commute_deduction_minor)}</td>
                <td className="num">{p.business_km.toLocaleString("da-DK")}</td>
                <td className="num">{formatMoney(p.allowance_max_minor)}</td>
                <td className="num">
                  {formatMoney(p.allowance_received_minor)}
                  {p.allowance_received_minor > p.allowance_max_minor && (
                    <div>
                      <StatusBadge kind="overdue" title="Det, der er over statens takst, er skattepligtigt">
                        Over takst
                      </StatusBadge>
                    </div>
                  )}
                </td>
                <td className="num">{p.private_km.toLocaleString("da-DK")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {est.length > 0 && <p className="small muted">Satserne for {year} er ikke alle kendt; sidste kendte år bruges. Ret dem under Satser.</p>}
      <div className="split">
        <table className="list" aria-label={`Kørebog ${year}`}>
          <thead>
            <tr>
              <th>Dato</th>
              <th>Formål</th>
              <th>Fra – til</th>
              <th>Bil</th>
              <th>Person</th>
              <th className="num">Km pr. dag</th>
              <th className="num">Dage</th>
              <th className="num">Km i alt</th>
            </tr>
          </thead>
          <tbody>
            {q.data?.trips.map((t) => (
              <tr key={t.id} {...rowProps(t.id === selected, () => setSelected(t.id))}>
                <td>{formatDate(t.trip_date)}</td>
                <td>{MILEAGE_PURPOSE_LABELS[t.purpose]}</td>
                <td>{[t.from_place, t.to_place].filter(Boolean).join(" – ") || "–"}</td>
                <td>{t.vehicle_name ?? "–"}</td>
                <td>{t.person_name ?? "–"}</td>
                <td className="num">{t.km.toLocaleString("da-DK")}</td>
                <td className="num">{t.days}</td>
                <td className="num">{t.total_km.toLocaleString("da-DK")}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {sel && <EditPanel type="mileage_trip" row={sel} title={`Tur ${formatDate(sel.trip_date)}`} label="Turen" onClose={() => setSelected(null)} />}
      </div>
      {q.data?.trips.length === 0 && <Empty>Ingen ture i {year}. Skriv din faste tur til arbejde som én linje med antal dage, eller skriv hver tur for sig.</Empty>}
      <p className="small muted">
        Befordringsfradrag: de første 24 km om dagen giver intet fradrag, derefter en sats op til 120 km og en lavere over 120 km. Ture på samme dag lægges sammen. Ved erhvervsmæssig kørsel viser kørebogen, hvor meget
        arbejdsgiveren højst kan udbetale skattefrit efter statens takst.
      </p>
      {dialog}
    </div>
  );
}

// ---------- Bolig ----------

function PropertyTax() {
  const session = useSession();
  const db = session.archive.db;
  const { open, dialog } = useCreate();
  const [selected, setSelected] = useState<Row | null>(null);
  const q = useQuery({ queryKey: [...TAX_KEY, "property"], queryFn: () => propertyTaxOverview(db) });
  return (
    <div>
      {q.data?.map((p) => (
        <div key={p.id} className="card" style={{ marginBottom: 16 }}>
          <h3>
            <Link to={`/bolig?tab=properties&id=${p.id}`}>{p.name}</Link>
          </h3>
          <div className="kpis">
            <Kpi n={formatMoney(p.purchase_price_minor)} label={p.purchase_date ? `Købt ${formatDate(p.purchase_date)}` : "Købspris"} />
            <Kpi n={formatMoney(p.improvements_total_minor)} label="Forbedringer i alt" />
            <Kpi n={formatMoney(p.cost_basis_minor)} label="Købspris + forbedringer" />
            <Kpi n={formatMoney(p.valuations[0]?.property_value_minor as number | null | undefined)} label={p.valuations[0] ? `Ejendomsværdi ${p.valuations[0].valuation_year}` : "Ejendomsværdi"} />
          </div>
          <div className="row" style={{ gap: 8 }}>
            <NewButton disabled={session.archive.readOnly} onClick={() => open({ type: "property_valuation", title: `Ny vurdering – ${p.name}`, fixed: { property_id: p.id }, defaults: { valuation_year: Number(session.env.clock.today().slice(0, 4)), source: "assessment" } })}>
              Ny vurdering
            </NewButton>
          </div>
          {p.valuations.length > 0 && (
            <table className="list" aria-label={`Vurderinger for ${p.name}`}>
              <thead>
                <tr>
                  <th>År</th>
                  <th className="num">Ejendomsværdi</th>
                  <th className="num">Ændring</th>
                  <th className="num">Grundværdi</th>
                  <th className="num">Ejendomsværdiskat</th>
                  <th className="num">Grundskyld</th>
                </tr>
              </thead>
              <tbody>
                {p.valuations.map((v) => (
                  <tr key={v.id} {...rowProps(selected?.id === v.id, () => setSelected(v))}>
                    <td>{v.valuation_year}</td>
                    <td className="num">{money(v.property_value_minor)}</td>
                    <td className="num">{v.property_value_change_pct === null ? "–" : `${v.property_value_change_pct > 0 ? "+" : ""}${v.property_value_change_pct.toLocaleString("da-DK")} %`}</td>
                    <td className="num">{money(v.land_value_minor)}</td>
                    <td className="num">{money(v.property_tax_minor)}</td>
                    <td className="num">{money(v.land_tax_minor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {p.improvements.length > 0 && (
            <table className="list" aria-label={`Forbedringer på ${p.name}`}>
              <thead>
                <tr>
                  <th>Dato</th>
                  <th>Forbedring</th>
                  <th className="num">Beløb</th>
                </tr>
              </thead>
              <tbody>
                {p.improvements.map((w) => (
                  <tr key={w.id}>
                    <td>{formatDate(w.date)}</td>
                    <td>
                      <Link to={`/arbejdsordrer?id=${w.id}`}>{w.title}</Link>
                    </td>
                    <td className="num">{formatMoney(w.cost_minor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}
      {selected && <EditPanel type="property_valuation" row={selected} title={`Vurdering ${String(selected.valuation_year)}`} label="Vurderingen" docs="property_valuation" onClose={() => setSelected(null)} />}
      {q.data?.length === 0 && <Empty>Ingen boliger. Opret boligen under Bolig og inventar.</Empty>}
      <p className="small muted">
        Forbedringer er arbejdsordrer af typen Forbedring på boligen eller dens bygningsdele. Købsdato og købspris skrives på boligen under Bolig og inventar. Ejendoms- og grundværdien står på vurderingen fra
        Vurderingsstyrelsen og på årsopgørelsen.
      </p>
      {dialog}
    </div>
  );
}

// ---------- Værdipapirer ----------

function Investments({ year }: { year: number }) {
  const session = useSession();
  const db = session.archive.db;
  const { open, dialog } = useCreate();
  const [selected, setSelected] = useState<{ type: EntityType; row: Row } | null>(null);
  const q = useQuery({ queryKey: [...TAX_KEY, "investments"], queryFn: () => investmentOverview(db) });
  return (
    <div>
      <NewButton disabled={session.archive.readOnly} onClick={() => open({ type: "investment_account", title: "Nyt depot eller ny konto", defaults: { kind: "share_savings" } })}>
        Nyt depot
      </NewButton>
      {q.data?.map((a) => (
        <div key={a.id} className="card" style={{ marginBottom: 16 }}>
          <h3>
            <button type="button" className="link" onClick={() => setSelected({ type: "investment_account", row: a })}>
              {a.name}
            </button>
          </h3>
          <div className="small muted">{[INVESTMENT_KIND_LABELS[a.kind], a.person_name, a.provider_name].filter(Boolean).join(" · ")}</div>
          <table className="list" aria-label={`År for ${a.name}`}>
            <thead>
              <tr>
                <th>År</th>
                <th className="num">Værdi 1.1.</th>
                <th className="num">Værdi 31.12.</th>
                <th className="num">Indskud</th>
                <th className="num">Hævet</th>
                <th className="num">Afkast</th>
                <th className="num">Udbytte</th>
                <th className="num">Skat</th>
              </tr>
            </thead>
            <tbody>
              {a.years.map((y) => (
                <tr key={y.id} {...rowProps(selected?.row.id === y.id, () => setSelected({ type: "investment_year", row: y }))}>
                  <td>{y.tax_year === year ? <strong>{y.tax_year}</strong> : y.tax_year}</td>
                  <td className="num">{money(y.value_start_minor)}</td>
                  <td className="num">{money(y.value_end_minor)}</td>
                  <td className="num">{money(y.deposits_minor)}</td>
                  <td className="num">{money(y.withdrawals_minor)}</td>
                  <td className="num">
                    {signed(y.return_minor)}
                    {y.return_pct !== null && <div className="small muted">{y.return_pct.toLocaleString("da-DK")} %</div>}
                  </td>
                  <td className="num">{money(y.dividends_minor)}</td>
                  <td className="num">
                    {y.tax_minor != null ? money(y.tax_minor) : y.estimated_tax_minor != null ? <span title="Anslået: 17 % af et positivt afkast">ca. {formatMoney(y.estimated_tax_minor)}</span> : "–"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" disabled={session.archive.readOnly} onClick={() => open({ type: "investment_year", title: `Nyt år – ${a.name}`, fixed: { account_id: a.id }, defaults: { tax_year: year } })}>
            Tilføj år
          </button>
        </div>
      ))}
      {selected && (
        <EditPanel
          type={selected.type}
          row={selected.row}
          title={selected.type === "investment_account" ? String(selected.row.name) : `År ${String(selected.row.tax_year)}`}
          label={selected.type === "investment_account" ? "Depotet" : "Året"}
          docs={selected.type === "investment_account" ? "investment_account" : undefined}
          onClose={() => setSelected(null)}
        />
      )}
      {q.data?.length === 0 && <Empty>Ingen depoter. Opret fx din aktiesparekonto, dit depot med frie midler eller din pension, og skriv værdien ved årets start og slut.</Empty>}
      <p className="small muted">
        Afkast = værdi 31.12. − værdi 1.1. − indskud + hævet. Aktiesparekontoen lagerbeskattes med 17 % af afkastet (et tab føres videre til næste år). Årsoversigten fra banken kan gemmes som bilag på depotet.
      </p>
      {dialog}
    </div>
  );
}

// ---------- Udlejning ----------

function Rentals({ year }: { year: number }) {
  const session = useSession();
  const db = session.archive.db;
  const { open, dialog } = useCreate();
  const [selected, setSelected] = useState<{ type: EntityType; row: Row } | null>(null);
  const q = useQuery({ queryKey: [...TAX_KEY, "rentals", year], queryFn: () => rentalOverview(db, year) });
  return (
    <div>
      <NewButton disabled={session.archive.readOnly} onClick={() => open({ type: "rental", title: "Ny udlejning", defaults: { kind: "room" } })}>
        Ny udlejning
      </NewButton>
      {q.data?.map((r) => (
        <div key={r.id} className="card" style={{ marginBottom: 16 }}>
          <h3>
            <button type="button" className="link" onClick={() => setSelected({ type: "rental", row: r })}>
              {r.name}
            </button>
          </h3>
          <div className="small muted">{[RENTAL_KIND_LABELS[r.kind], r.property_name as string | null, r.item_name as string | null].filter(Boolean).join(" · ")}</div>
          <div className="kpis">
            <Kpi n={formatMoney(r.income_minor)} label={`Indtægter ${year}`} />
            <Kpi n={formatMoney(r.expense_minor)} label={`Udgifter ${year}`} />
            <Kpi n={formatMoney(r.net_minor)} label="Netto" />
          </div>
          {r.entries.length > 0 && (
            <table className="list" aria-label={`Posteringer for ${r.name}`}>
              <tbody>
                {r.entries.map((e) => (
                  <tr key={e.id} {...rowProps(selected?.row.id === e.id, () => setSelected({ type: "rental_entry", row: e }))}>
                    <td>{formatDate(String(e.entry_date))}</td>
                    <td>{String(e.text)}</td>
                    <td className="num">{e.kind === "income" ? formatMoney(Number(e.amount_minor)) : `−${formatMoney(Number(e.amount_minor))}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <button type="button" disabled={session.archive.readOnly} onClick={() => open({ type: "rental_entry", title: `Ny postering – ${r.name}`, fixed: { rental_id: r.id }, defaults: { entry_date: session.env.clock.today(), kind: "income" } })}>
            Tilføj indtægt eller udgift
          </button>
        </div>
      ))}
      {selected && (
        <EditPanel
          type={selected.type}
          row={selected.row}
          title={selected.type === "rental" ? String(selected.row.name) : String(selected.row.text)}
          label={selected.type === "rental" ? "Udlejningen" : "Posteringen"}
          docs={selected.type === "rental" ? "rental" : undefined}
          onClose={() => setSelected(null)}
        />
      )}
      {q.data?.length === 0 && <Empty>Ingen udlejning. Opret fx et værelse, sommerhuset eller en ting, du lejer ud.</Empty>}
      <p className="small muted">
        Skat af udlejning afhænger af, hvad du lejer ud (værelse, sommerhus, bolig) og hvilken metode du vælger (bundfradrag eller regnskab). Se reglerne på skat.dk; her samles indtægter og udgifter, så tallene er klar.
      </p>
      {dialog}
    </div>
  );
}

// ---------- Årsudskrift ----------

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ breakInside: "avoid-page" }}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function YearReport({ year }: { year: number }) {
  const session = useSession();
  const db = session.archive.db;
  const toast = useToast();
  const today = session.env.clock.today();
  const q = useQuery({ queryKey: [...TAX_KEY, "report", year, today], queryFn: () => taxYearReport(db, year, today) });
  const [saved, setSaved] = useState<string | null>(null);
  const exportXlsx = async () => {
    if (!q.data) return;
    try {
      const fs = session.env.fs;
      const dir = session.archive.path("eksport");
      await fs.mkdirp(dir);
      const path = fs.join(dir, `Skat-${year}-${today.replace(/-/g, "")}.xlsx`);
      await fs.writeFile(path, taxYearXlsx(q.data));
      setSaved(path);
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  const r = q.data;
  return (
    <div>
      <div className="row no-print" style={{ gap: 8 }}>
        <button type="button" onClick={() => printPage()}>
          Udskriv
        </button>
        <button type="button" disabled={!r} onClick={() => void exportXlsx()}>
          Eksportér til Excel
        </button>
        {saved && (
          <span className="small" role="status">
            Gemt: {saved}{" "}
            <button type="button" className="link" onClick={() => void revealFile(saved).catch(() => undefined)}>
              Vis filen
            </button>
          </span>
        )}
      </div>
      {r && (
        <article aria-label={`Skat ${year}`}>
          <h2>Skat {year}</h2>
          <p className="small muted">Udskrevet {formatDate(r.generated)} fra PPM. Brug den, når du tjekker årsopgørelsen på skat.dk.</p>
          {r.returns.length > 0 && (
            <Section title="Opgørelser">
              {r.returns.map((c) => (
                <table key={c.person_id} className="list" aria-label={`Opgørelser ${c.person_name}`}>
                  <thead>
                    <tr>
                      <th>{c.person_name}</th>
                      <th className="num">Forskud</th>
                      <th className="num">Årsopgørelse</th>
                      <th className="num">Forskel</th>
                    </tr>
                  </thead>
                  <tbody>
                    {c.fields
                      .filter((f) => f.preliminary !== null || f.final !== null)
                      .map((f) => (
                        <tr key={f.key}>
                          <td>{f.label}</td>
                          <td className="num">{formatMoney(f.preliminary)}</td>
                          <td className="num">{formatMoney(f.final)}</td>
                          <td className="num">{signed(f.diff)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              ))}
            </Section>
          )}
          <Section title="Fradrag">
            <table className="list">
              <tbody>
                {r.deductions.kinds.flatMap((k) =>
                  k.persons.map((p) => (
                    <tr key={`${k.kind}-${p.person_id ?? ""}`}>
                      <td>{k.label}</td>
                      <td>{p.person_name}</td>
                      <td className="num">{formatMoney(p.amount_minor)}</td>
                    </tr>
                  )),
                )}
                <tr>
                  <td>
                    <strong>I alt</strong>
                  </td>
                  <td />
                  <td className="num">
                    <strong>{formatMoney(r.deductions.total_minor)}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </Section>
          {r.service.orders.length > 0 && (
            <Section title="Servicefradrag og grøn istandsættelse">
              <table className="list">
                <tbody>
                  {r.service.orders.map((o) => (
                    <tr key={o.id}>
                      <td>{formatDate(o.date)}</td>
                      <td>
                        {o.title}
                        {o.contact_name ? ` (${o.contact_name})` : ""}
                      </td>
                      <td>{o.person_name ?? "–"}</td>
                      <td className="num">{formatMoney(o.labour_minor)}</td>
                      <td>{o.missing.length ? `Mangler: ${o.missing.join(", ")}` : "Faktura vedhæftet"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          )}
          {r.mileage.persons.length > 0 && (
            <Section title="Kørsel">
              <table className="list">
                <tbody>
                  {r.mileage.persons.map((p) => (
                    <tr key={p.person_id ?? "none"}>
                      <td>{p.person_name}</td>
                      <td>
                        {p.commute_km.toLocaleString("da-DK")} km til arbejde på {p.commute_days} dage
                      </td>
                      <td className="num">{formatMoney(p.commute_deduction_minor)}</td>
                      <td>{p.business_km.toLocaleString("da-DK")} km erhverv</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          )}
          {r.properties.some((p) => p.valuations.some((v) => v.valuation_year === year)) && (
            <Section title="Bolig">
              <table className="list">
                <tbody>
                  {r.properties.flatMap((p) =>
                    p.valuations
                      .filter((v) => v.valuation_year === year)
                      .map((v) => (
                        <tr key={v.id}>
                          <td>{p.name}</td>
                          <td>Ejendomsværdi {money(v.property_value_minor)}</td>
                          <td>Grundværdi {money(v.land_value_minor)}</td>
                          <td>Ejendomsværdiskat {money(v.property_tax_minor)}</td>
                          <td>Grundskyld {money(v.land_tax_minor)}</td>
                        </tr>
                      )),
                  )}
                </tbody>
              </table>
            </Section>
          )}
          {r.investments.length > 0 && (
            <Section title="Værdipapirer og opsparing">
              <table className="list">
                <tbody>
                  {r.investments.flatMap((a) =>
                    a.years
                      .filter((y) => y.tax_year === year)
                      .map((y) => (
                        <tr key={y.id}>
                          <td>{a.name}</td>
                          <td>{INVESTMENT_KIND_LABELS[a.kind]}</td>
                          <td className="num">Værdi {money(y.value_end_minor)}</td>
                          <td className="num">Afkast {signed(y.return_minor)}</td>
                          <td className="num">Skat {y.tax_minor != null ? money(y.tax_minor) : y.estimated_tax_minor != null ? `ca. ${formatMoney(y.estimated_tax_minor)}` : "–"}</td>
                        </tr>
                      )),
                  )}
                </tbody>
              </table>
            </Section>
          )}
          {r.rentals.length > 0 && (
            <Section title="Udlejning">
              <table className="list">
                <tbody>
                  {r.rentals.map((x) => (
                    <tr key={x.id}>
                      <td>{x.name}</td>
                      <td className="num">Indtægter {formatMoney(x.income_minor)}</td>
                      <td className="num">Udgifter {formatMoney(x.expense_minor)}</td>
                      <td className="num">Netto {formatMoney(x.net_minor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          )}
        </article>
      )}
    </div>
  );
}

// ---------- Satser ----------

function Rates({ year }: { year: number }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: [...TAX_KEY, "rates", year], queryFn: () => taxRates(session.archive.db, year) });
  const [edit, setEdit] = useState<Partial<Record<TaxRateKey, string>>>({});
  const isKr = (k: TaxRateKey) => k.endsWith("_cap");
  const show = (k: TaxRateKey, v: number | null) => (v === null ? "" : isKr(k) ? (v / 100).toLocaleString("da-DK") : (v / 100).toLocaleString("da-DK", { minimumFractionDigits: 2 }));
  const save = async () => {
    const patch: Partial<Record<TaxRateKey, number | null>> = {};
    for (const [k, raw] of Object.entries(edit) as [TaxRateKey, string][]) {
      if (raw.trim() === "") patch[k] = null;
      else {
        const v = parseDanishAmount(raw);
        if (v === null) {
          toast(`${TAX_RATE_LABELS[k]}: skriv et beløb som fx 3,17`, "error");
          return;
        }
        patch[k] = v;
      }
    }
    try {
      await setTaxRates(session.ctx(), year, patch);
      setEdit({});
      await qc.invalidateQueries({ queryKey: TAX_KEY });
      toast(`Satserne for ${year} er gemt`);
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  return (
    <div>
      <table className="list" aria-label={`Satser ${year}`}>
        <thead>
          <tr>
            <th>Sats</th>
            <th className="num">Kr.</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {q.data &&
            TAX_RATE_KEYS.map((k) => (
              <tr key={k}>
                <td>
                  <label htmlFor={`rate-${k}`}>{TAX_RATE_LABELS[k]}</label>
                </td>
                <td className="num">
                  <input id={`rate-${k}`} inputMode="decimal" style={{ width: 120, textAlign: "right" }} disabled={session.archive.readOnly} value={edit[k] ?? show(k, q.data.rates[k])} onChange={(e) => setEdit((x) => ({ ...x, [k]: e.target.value }))} />
                </td>
                <td className="small muted">{q.data.own.includes(k) ? "Din egen" : q.data.estimated.includes(k) ? "Ikke kendt for året – fra sidste kendte år" : "Offentliggjort sats"}</td>
              </tr>
            ))}
        </tbody>
      </table>
      <button type="button" className="primary" disabled={session.archive.readOnly || Object.keys(edit).length === 0} onClick={() => void save()}>
        Gem satser for {year}
      </button>
      <p className="small muted">Tøm et felt og gem for at bruge den offentliggjorte sats igen. Satserne for 2025–2027 er tjekket 19.12.2026; 2026 har det midlertidigt forhøjede befordringsfradrag.</p>
    </div>
  );
}
