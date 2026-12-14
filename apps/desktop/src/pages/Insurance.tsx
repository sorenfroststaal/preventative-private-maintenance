import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { routeFor } from "../lib/routes";
import {
  annualAmount,
  coverageSummary,
  createEntity,
  deductibleStatus,
  deleteLink,
  generateInsuranceReport,
  listEntities,
  policyCoverages,
  hiddenFor,
  caseForClaim,
  type ClaimShare,
  type CoveredTarget,
  type Row,
} from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { EntityForm, RefSelect } from "../components/EntityForm";
import { DocumentsTab } from "../components/DetailTabs";
import { Empty, includesText, Modal, rowProps, Tabs } from "../components/ui";
import { DetailPanel } from "../components/DetailPanel";
import { NoMatchRow, TableToolbar } from "../components/TableToolbar";
import { Cells, useColumnTable, type ColumnDef } from "../components/ColumnMenu";
import { CLAIM_STATUS, optionLabel, POLICY_KIND } from "../lib/entityFields";
import { formatDate, formatMoney } from "../lib/format";
import { useToast } from "../layout/Shell";
import { ArchiveButton } from "../components/ArchiveButton";
import { Avatar, EmptyState, initials, PageTitle, NewButton } from "../components/visual";
import { Car, House, Package, PawPrint, ShieldCheck } from "lucide-react";
import { useRecordIcons } from "../components/RecordIcon";
import { RowThumb, useThumbnails } from "../components/RowThumb";
import { askConfirm } from "../components/Confirm";
import { QueryRow } from "../components/QueryState";
import { ALL_LABEL } from "../lib/choices";
import { useHideTargets } from "../app/privacy";
import { CasesTab, StartInsuranceCaseButton } from "../components/Cases";

const TARGET_ICON = { property: House, item: Package, vehicle: Car, pet: PawPrint } as const;

/** Round initials for covered persons, small icons for property, items, cars and pets. */
function CoveredAvatars({ targets }: { targets: CoveredTarget[] }) {
  const persons = targets.filter((t) => t.target_type === "person");
  const others = targets.filter((t) => t.target_type !== "person");
  const shown = others.slice(0, 3);
  return (
    <span className="avatars">
      {persons.map((t) => (
        <Avatar key={t.target_id} name={t.name ?? "?"} />
      ))}
      {shown.map((t) => (
        <Avatar key={t.target_id} name={`${COVER_TYPES.find(([k]) => k === t.target_type)?.[1] ?? ""}: ${t.name ?? "?"}`} icon={TARGET_ICON[t.target_type as keyof typeof TARGET_ICON] ?? Package} />
      ))}
      {others.length > shown.length && <span className="small muted">+{others.length - shown.length}</span>}
    </span>
  );
}

export function Insurance() {
  const { archive } = useSession();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [report, setReport] = useState(false);
  const [q, setQ] = useState("");
  const list = useQuery({ queryKey: ["policy", "list"], queryFn: () => listEntities(archive.db, "policy", { orderBy: "title" }) });
  const hideTargets = useHideTargets();
  const coverages = useQuery({ queryKey: ["policy_coverage", "all"], queryFn: async () => hideTargets(await policyCoverages(archive.db), (c) => [c.target_type, c.target_id]) });
  const thumbs = useThumbnails("policy");
  const icons = useRecordIcons("policy");
  const coverBy = new Map<string, CoveredTarget[]>();
  for (const c of coverages.data ?? []) coverBy.set(c.policy_id, [...(coverBy.get(c.policy_id) ?? []), c]);
  const coverText = (p: Row) =>
    (coverBy.get(String(p.id)) ?? []).map((t) => (t.target_type === "person" ? (t.name ?? "") : `${COVER_TYPES.find(([k]) => k === t.target_type)?.[1] ?? ""}: ${t.name ?? ""}`));
  // Sort and filter in every column header, as in all tables (Excel-style).
  const columns: ColumnDef<Row>[] = [
    { key: "title", label: "Police", text: (p) => String(p.title ?? "") },
    { key: "kind", label: "Type", text: (p) => (p.kind ? optionLabel(POLICY_KIND, p.kind) : "") },
    { key: "covers", label: "Dækker", text: (p) => coverText(p).join(", "), group: coverText },
    {
      key: "premium",
      label: "Præmie pr. år",
      type: "number",
      num: true,
      text: (p) => formatMoney(annualAmount(p.premium_minor as number, p.premium_period as string)),
      value: (p) => annualAmount(p.premium_minor as number, p.premium_period as string),
    },
    { key: "renewal", label: "Fornyelse", type: "date", text: (p) => formatDate(p.renewal_date as string), value: (p) => (p.renewal_date as string) ?? null },
    { key: "deductible", label: "Selvrisiko", type: "number", num: true, text: (p) => formatMoney(p.deductible_minor as number), value: (p) => (p.deductible_minor as number) ?? null },
  ];
  const all = list.data ?? [];
  const searched = all.filter((p) => includesText(p, ["title", "policy_number", "notes"], q) || coverText(p).some((t) => includesText({ t }, ["t"], q)));
  const table = useColumnTable(searched, columns, { id: "policies" });
  const filtering = Boolean(q) || table.filtering;
  const total = table.rows.reduce((a, p) => a + (annualAmount(p.premium_minor as number, p.premium_period as string) ?? 0), 0);
  const selectedId = params.get("id");
  const selected = list.data?.find((p) => p.id === selectedId);
  return (
    <section>
      <div className="page-header">
        <PageTitle module="insurance" />
        <div className="row">
          <button onClick={() => setReport(true)}>Forsikringsrapport…</button>
          <NewButton onClick={() => setCreating(true)} disabled={archive.readOnly}>
            Ny police
          </NewButton>
        </div>
      </div>
      {all.length > 0 && <TableToolbar search={q} onSearch={setQ} table={table} total={all.length} shown={table.rows.length} noun="policer" />}
      <div className="split">
        <table className="list">
          <thead>
            <tr>
              {table.heads()}
            </tr>
          </thead>
          <tbody>
            <QueryRow query={list} what="Policerne" span={table.span} />
            {table.rows.map((p) => (
              <tr key={String(p.id)} {...rowProps(p.id === selectedId, () => setParams({ id: String(p.id) }))}>
                <Cells table={table}>
                  <td>
                    <span className="with-thumb">
                      <RowThumb doc={thumbs?.get(String(p.id))} icon={ShieldCheck} custom={icons?.get(String(p.id))} />
                      <span className="text">{String(p.title)}</span>
                    </span>
                  </td>
                  <td>{optionLabel(POLICY_KIND, p.kind)}</td>
                  <td>
                    <CoveredAvatars targets={coverBy.get(String(p.id)) ?? []} />
                  </td>
                  <td className="num">{formatMoney(annualAmount(p.premium_minor as number, p.premium_period as string))}</td>
                  <td>{formatDate(p.renewal_date as string)}</td>
                  <td className="num">
                    {formatMoney(p.deductible_minor as number)}
                    {p.annual_deductible_minor != null && <div className="small muted">{formatMoney(p.annual_deductible_minor as number)} pr. periode</div>}
                  </td>
                </Cells>
              </tr>
            ))}
            <NoMatchRow span={table.span} noun="policer" show={all.length > 0 && table.rows.length === 0} />
          </tbody>
          <tfoot>
            <tr>
              {table.foot(filtering ? `Samlet præmie pr. år for de viste (${table.rows.length})` : "Samlet præmie pr. år", { premium: <strong>{formatMoney(total)}</strong> })}
            </tr>
          </tfoot>
        </table>
        {selected && <PolicyDetail key={String(selected.id)} policy={selected} onClose={() => setParams({})} />}
      </div>
      {list.data?.length === 0 && <EmptyState module="insurance" text="Saml policer med præmie, dækning og fornyelse, så du kan se, om noget er underforsikret." action="Opret din første police" onAction={() => setCreating(true)} disabled={archive.readOnly} />}
      {creating && (
        <Modal title="Ny police" onClose={() => setCreating(false)} wide>
          <EntityForm
            type="policy"
            onSaved={(r) => {
              setCreating(false);
              setParams({ id: String(r.id) });
            }}
            onCancel={() => setCreating(false)}
          />
        </Modal>
      )}
      {report && <ReportDialog onClose={() => setReport(false)} initialPolicy={selectedId ?? ""} />}
    </section>
  );
}

function PolicyDetail({ policy, onClose }: { policy: Row; onClose(): void }) {
  const id = String(policy.id);
  return (
    <DetailPanel title={String(policy.title)} label="Police" wide onClose={onClose} actions={<ArchiveButton type="policy" id={id} label="Policen" onDone={onClose} />}>
      <Tabs
        tabs={[
          { id: "info", label: "Oplysninger", content: () => <EntityForm type="policy" row={policy} /> },
          { id: "cov", label: "Dækning", content: () => <Coverage policyId={id} /> },
          { id: "deductible", label: "Selvrisiko og dækning", content: () => <DeductiblePanel policyId={id} /> },
          { id: "claims", label: "Skadesager", content: () => <Claims policyId={id} policyTitle={String(policy.title)} /> },
          { id: "cases", label: "Sager", content: () => <CasesTab type="policy" id={id} name={String(policy.title)} /> },
          { id: "docs", label: "Bilag", content: () => <DocumentsTab targetType="policy" targetId={id} roles={["policy_terms", "contract", "letter", "invoice", "certificate", "other"]} /> },
        ]}
      />
    </DetailPanel>
  );
}

const COVER_TYPES: [string, string, string][] = [
  ["property", "Bolig", "name"],
  ["item", "Genstand", "name"],
  ["vehicle", "Bil", "name"],
  ["person", "Person", "name"],
  ["pet", "Husdyr", "name"],
];
/** Persons and pets are chosen with the buttons above; the dropdown adds the rest. */
const PICK_TYPES = COVER_TYPES.filter(([k]) => k !== "person" && k !== "pet");

function Coverage({ policyId }: { policyId: string }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [type, setType] = useState("property");
  const [target, setTarget] = useState("");
  const hideCov = useHideTargets();
  const covered = useQuery({
    queryKey: ["policy_coverage", policyId],
    queryFn: async () => hideCov(await policyCoverages(session.archive.db, policyId), (c) => [c.target_type, c.target_id]),
  });
  const persons = useQuery({ queryKey: ["person", "list", "household"], queryFn: () => listEntities(session.archive.db, "person", { where: { household: 1 }, orderBy: "name" }) });
  const coveredPersons = new Set((covered.data ?? []).filter((c) => c.target_type === "person").map((c) => c.target_id));
  const pets = useQuery({ queryKey: ["pet", "list"], queryFn: () => listEntities(session.archive.db, "pet", { orderBy: "name" }) });
  const coveredPets = new Set((covered.data ?? []).filter((c) => c.target_type === "pet").map((c) => c.target_id));
  const togglePet = useMutation({
    mutationFn: async (petId: string) => {
      if (coveredPets.has(petId)) await deleteLink(session.ctx(), "policy_coverage", { policy_id: policyId, target_type: "pet", target_id: petId });
      else await createEntity(session.ctx(), "policy_coverage", { policy_id: policyId, target_type: "pet", target_id: petId });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["policy_coverage"] }).then(() => qc.invalidateQueries({ queryKey: ["pet"] })),
    onError: (e) => toast(errorText(e), "error"),
  });
  const togglePerson = useMutation({
    mutationFn: async (personId: string): Promise<unknown> =>
      coveredPersons.has(personId)
        ? deleteLink(session.ctx(), "policy_coverage", { policy_id: policyId, target_type: "person", target_id: personId })
        : createEntity(session.ctx(), "policy_coverage", { policy_id: policyId, target_type: "person", target_id: personId }),
    onSuccess: () => refresh(),
    onError: (e) => toast(errorText(e), "error"),
  });
  const summary = useQuery({ queryKey: ["policy_coverage", "summary", policyId], queryFn: () => coverageSummary(session.archive.db, policyId) });
  const refresh = () => qc.invalidateQueries({ queryKey: ["policy_coverage"] }).then(() => qc.invalidateQueries({ queryKey: ["policy"] }));
  const add = useMutation({
    mutationFn: () => createEntity(session.ctx(), "policy_coverage", { policy_id: policyId, target_type: type as never, target_id: target }),
    onSuccess: async () => {
      setTarget("");
      await refresh();
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  const remove = useMutation({
    mutationFn: (c: CoveredTarget) => deleteLink(session.ctx(), "policy_coverage", c as unknown as Row),
    onSuccess: refresh,
  });
  return (
    <div>
      {summary.data && (
        <div className={summary.data.underinsured ? "warning" : "panel"}>
          <p>
            Dækkede genstande: {summary.data.items} · Samlet købspris {formatMoney(summary.data.items_value_minor)} · Dækningssum{" "}
            {formatMoney(summary.data.coverage_sum_minor)}
          </p>
          {summary.data.underinsured && <p role="alert">Den samlede købspris er større end dækningssummen. Du kan være underforsikret.</p>}
        </div>
      )}
      {(persons.data ?? []).length > 0 && (
        <div>
          <div className="small">Personer, policen dækker (klik for at til- eller fravælge)</div>
          <div className="row" role="group" aria-label="Dækkede personer">
            {(persons.data ?? []).map((p) => {
              const on = coveredPersons.has(String(p.id));
              return (
                <button
                  key={String(p.id)}
                  className="person-toggle"
                  aria-pressed={on}
                  disabled={session.archive.readOnly || togglePerson.isPending}
                  onClick={() => togglePerson.mutate(String(p.id))}
                >
                  <span className={`avatar${on ? "" : " other"}`} aria-hidden="true">
                    {initials(String(p.name))}
                  </span>
                  {String(p.name)}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {(pets.data ?? []).length > 0 && (
        <div>
          <div className="small">Husdyr, policen dækker (klik for at til- eller fravælge)</div>
          <div className="row" role="group" aria-label="Dækkede husdyr">
            {(pets.data ?? []).map((p) => {
              const on = coveredPets.has(String(p.id));
              return (
                <button key={String(p.id)} className="person-toggle" aria-pressed={on} disabled={session.archive.readOnly || togglePet.isPending} onClick={() => togglePet.mutate(String(p.id))}>
                  <span className={`avatar${on ? "" : " other"}`} aria-hidden="true">
                    <PawPrint size={14} />
                  </span>
                  {String(p.name)}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <ul className="plain">
        {(covered.data ?? []).filter((c) => c.target_type !== "person" && c.target_type !== "pet").map((c) => (
          <li key={`${c.target_type}:${c.target_id}`} className="line">
            <span>{String(c.name ?? "?")}</span>
            <span className="muted">{COVER_TYPES.find(([k]) => k === c.target_type)?.[1]}</span>
            <button className="link" onClick={async () => (await askConfirm({ title: `Fjern "${String(c.name ?? "?")}" fra policen?`, confirmLabel: "Fjern" })) && remove.mutate(c)} aria-label={`Fjern ${String(c.name ?? "?")} fra policen`}>
              Fjern
            </button>
          </li>
        ))}
      </ul>
      <div className="row">
        <label>
          Dækker
          <select value={type} onChange={(e) => (setType(e.target.value), setTarget(""))}>
            {PICK_TYPES.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          Hvad
          <RefSelect type={type as never} labelCol="name" value={target} onChange={setTarget} />
        </label>
        <button onClick={() => add.mutate()} disabled={!target || session.archive.readOnly}>
          Tilføj dækning
        </button>
      </div>
      <p className="small muted">Genstande i en dækket bolig regnes med automatisk.</p>
    </div>
  );
}

/** Used and remaining deductible and coverage in the current period, and the policy's sub-items (schemaVersion 18). */
function DeductiblePanel({ policyId }: { policyId: string }) {
  const session = useSession();
  const today = session.env.clock.today();
  const [key, setKey] = useState(0);
  const [editing, setEditing] = useState<Row | null>(null);
  const status = useQuery({ queryKey: ["claim", "deductible", policyId, today], queryFn: () => deductibleStatus(session.archive.db, policyId, today) });
  const sections = useQuery({
    queryKey: ["policy_section", policyId],
    queryFn: () => listEntities(session.archive.db, "policy_section", { where: { policy_id: policyId }, orderBy: "name" }),
  });
  const s = status.data;
  const meter = (label: string, used: number, total: number | null, left: number | null, usedText: string) =>
    total !== null && (
      <div>
        <div className="row">
          <strong>{label}</strong>
          <span className="muted">
            {formatMoney(used)} {usedText} af {formatMoney(total)} · {formatMoney(left ?? 0)} tilbage
          </span>
        </div>
        <progress max={Math.max(total, 1)} value={Math.min(used, total)} aria-label={label} />
      </div>
    );
  return (
    <div>
      {s && (
        <div className="panel" aria-label="Selvrisiko og dækning i perioden">
          <p>
            Periode: {formatDate(s.period.start)} – {formatDate(s.period.end)} · {s.claims_in_period} {s.claims_in_period === 1 ? "skadesag" : "skadesager"}
          </p>
          <p className="small">
            Selvrisiko pr. skade: {s.claim_deductible_minor === null ? "ingen" : formatMoney(s.claim_deductible_minor)}
            {s.claim_cap_minor !== null && <> · Maks. pr. skade: {formatMoney(s.claim_cap_minor)}</>}
          </p>
          {meter("Samlet selvrisiko", s.annual_deductible_used_minor, s.annual_deductible_minor, s.annual_deductible_left_minor, "betalt")}
          {s.annual_deductible_minor !== null && s.annual_deductible_left_minor === 0 && (
            <p className="small">Selvrisikoen er nået. Policen dækker resten af perioden (til {formatDate(s.period.end)}).</p>
          )}
          {meter("Dækning", s.covered_in_period_minor, s.period_cap_minor, s.period_cap_left_minor, "brugt")}
          {s.period_cap_minor === null && <p className="small">Dækket i perioden: {formatMoney(s.covered_in_period_minor)}</p>}
          <p className="small muted">Udfyld beløbet på skadesagerne, så regner PPM selvrisiko og dækning ud. En registreret udbetaling bruges i stedet for det beregnede.</p>
        </div>
      )}
      <h3>Underpunkter</h3>
      <p className="small muted">Dele af policen med en anden selvrisiko, fx gratis tandrensning eller en dyrere selvrisiko på cykeltyveri.</p>
      <ul className="plain" aria-label="Underpunkter">
        {(sections.data ?? []).map((x) => (
          <li key={String(x.id)} className="line">
            <span>{String(x.name)}</span>
            <span className="muted">
              {x.deductible_minor == null ? "Policens selvrisiko" : Number(x.deductible_minor) === 0 ? "Gratis" : `Selvrisiko ${formatMoney(x.deductible_minor as number)}`}
              {Number(x.annual_deductible) === 0 && " · uden om samlet selvrisiko"}
              {x.claim_cap_minor != null && ` · maks. ${formatMoney(x.claim_cap_minor as number)}`}
            </span>
            <button className="link" onClick={() => setEditing(x)}>
              Ret
            </button>
            <ArchiveButton type="policy_section" id={String(x.id)} label="Underpunktet" />
          </li>
        ))}
      </ul>
      {sections.data?.length === 0 && <Empty>Ingen underpunkter.</Empty>}
      <EntityForm key={key} type="policy_section" fixed={{ policy_id: policyId }} title="Nyt underpunkt" invalidate={[["claim"]]} onSaved={() => setKey((k) => k + 1)} />
      {editing && (
        <Modal title="Ret underpunkt" onClose={() => setEditing(null)}>
          <EntityForm type="policy_section" row={editing} invalidate={[["claim"]]} onSaved={() => setEditing(null)} onCancel={() => setEditing(null)} />
        </Modal>
      )}
    </div>
  );
}

function ShareText({ share }: { share: ClaimShare }) {
  if (share.rejected || share.amount_minor === null) return null;
  const own = share.claim_deductible_minor + share.period_deductible_minor;
  return (
    <span className="small muted">
      Selvrisiko {formatMoney(own)} · dækket {formatMoney(share.covered_minor)}
      {share.estimated && " (beregnet)"}
      {share.capped_by === "claim" && " · begrænset af loftet pr. skade"}
      {share.capped_by === "period" && " · begrænset af loftet for perioden"}
    </span>
  );
}

function Claims({ policyId, policyTitle }: { policyId: string; policyTitle: string }) {
  const { archive, env, user } = useSession();
  // The case under Kommunikation for each claim (Start forsikringssag, schemaVersion 33).
  const cases = useQuery({
    queryKey: ["claim", "cases", policyId],
    queryFn: async () => {
      const claims = await listEntities(archive.db, "claim", { where: { policy_id: policyId } });
      const m = new Map<string, string>();
      for (const c of claims) {
        const k = await caseForClaim(archive.db, String(c.id), user.id);
        if (k) m.set(String(c.id), k.id);
      }
      return m;
    },
  });
  const [key, setKey] = useState(0);
  const [editing, setEditing] = useState<Row | null>(null);
  const q = useQuery({ queryKey: ["claim", policyId], queryFn: () => listEntities(archive.db, "claim", { where: { policy_id: policyId }, orderBy: "incident_date", desc: true }) });
  const today = env.clock.today();
  const status = useQuery({ queryKey: ["claim", "deductible", policyId, today], queryFn: () => deductibleStatus(archive.db, policyId, today) });
  const shares = new Map((status.data?.claims ?? []).map((c) => [c.claim_id, c]));
  return (
    <div>
      <ul className="plain">
        {(q.data ?? []).map((c) => {
          const share = shares.get(String(c.id));
          return (
            <li key={String(c.id)} className="line">
              <span>
                {formatDate(c.incident_date as string)} · {String(c.description)}
                {share?.section_name && <span className="muted"> · {share.section_name}</span>}
                {share && (
                  <>
                    <br />
                    <ShareText share={share} />
                  </>
                )}
              </span>
              <span className="muted">
                {optionLabel(CLAIM_STATUS, c.status)}
                {cases.data?.get(String(c.id)) && (
                  <>
                    {" · "}
                    <Link to={routeFor("comm_case", cases.data.get(String(c.id))!)}>Sag</Link>
                  </>
                )}
              </span>
              <span className="num">{formatMoney((c.amount_minor ?? c.payout_minor) as number)}</span>
              <button className="link" onClick={() => setEditing(c)}>
                Ret
              </button>
            </li>
          );
        })}
      </ul>
      {q.data?.length === 0 && <Empty>Ingen skadesager.</Empty>}
      <div className="row">
        <StartInsuranceCaseButton policyId={policyId} policyTitle={policyTitle} />
        <span className="small muted">Opretter skadesagen her og en sag under Kommunikation til korrespondancen med selskabet.</span>
      </div>
      <details>
        <summary className="small muted">Registrér kun en skadesag (uden sag under Kommunikation)</summary>
        <EntityForm key={key} type="claim" fixed={{ policy_id: policyId }} title="Ny skadesag" invalidate={[["claim"]]} onSaved={() => setKey((k) => k + 1)} />
      </details>
      {editing && (
        <Modal title="Ret skadesag" onClose={() => setEditing(null)}>
          <EntityForm type="claim" row={editing} invalidate={[["claim"]]} onSaved={() => setEditing(null)} onCancel={() => setEditing(null)} />
        </Modal>
      )}
    </div>
  );
}

/** Insurance report dialog (spec 05). */
export function ReportDialog({ onClose, initialPolicy = "" }: { onClose(): void; initialPolicy?: string }) {
  const session = useSession();
  const toast = useToast();
  const [propertyId, setPropertyId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [policyId, setPolicyId] = useState(initialPolicy);
  const [archived, setArchived] = useState(false);
  const [attachments, setAttachments] = useState(true);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    try {
      const r = await generateInsuranceReport(
        session.env,
        session.archive,
        {
          propertyId: propertyId || null,
          locationId: locationId || null,
          policyId: policyId || null,
          includeArchived: archived,
          includeAttachments: attachments,
          hidden: await hiddenFor(session.archive.db, session.user.id, session.env.clock.today()),
        },
        { today: session.env.clock.today() },
      );
      const name = `forsikringsrapport-${session.env.clock.today().replace(/-/g, "")}.pdf`;
      const path = session.archive.path("eksport", name);
      await session.env.fs.writeFile(path, r.bytes);
      toast(`Rapport gemt (${r.items} genstande, ${formatMoney(r.totalMinor)}): ${path}`);
      onClose();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Forsikringsrapport" onClose={onClose}>
      <p className="small muted">Liste over genstande med fotos, købspris, dato og kvitteringer – fx til forsikringsselskabet efter indbrud eller brand.</p>
      <label>
        Bolig
        <RefSelect type="property" labelCol="name" value={propertyId} onChange={setPropertyId} emptyLabel={ALL_LABEL} />
      </label>
      <label>
        Lokation
        <RefSelect type="location" labelCol="name" value={locationId} onChange={setLocationId} emptyLabel={ALL_LABEL} />
      </label>
      <label>
        Police
        <RefSelect type="policy" labelCol="title" value={policyId} onChange={setPolicyId} emptyLabel={ALL_LABEL} />
      </label>
      <label className="inline">
        <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Medtag arkiverede genstande
      </label>
      <label className="inline">
        <input type="checkbox" checked={attachments} onChange={(e) => setAttachments(e.target.checked)} /> Vedlæg kvitteringer som bilag
      </label>
      <button className="primary" onClick={run} disabled={busy}>
        {busy ? "Danner rapport…" : "Dan rapport"}
      </button>
      <p className="small muted">Rapporten gemmes i arkivets eksport-mappe og dannes helt lokalt.</p>
    </Modal>
  );
}
