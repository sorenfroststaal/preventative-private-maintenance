/** Økonomi › Pension and Økonomi › Testamente (schemaVersion 21). */
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { pensionSummary, testamentList, type PensionItem, type PensionPersonGroup, type TestamentItem } from "@ppm/core";
import { useSession } from "../app/session";
import { EntityForm } from "../components/EntityForm";
import { DocumentsTab } from "../components/DetailTabs";
import { ArchiveButton } from "../components/ArchiveButton";
import { Empty, includesText, Modal, rowProps, Tabs } from "../components/ui";
import { DetailPanel } from "../components/DetailPanel";
import { NoMatchRow, TableToolbar } from "../components/TableToolbar";
import { Cells, useColumnTable, type ColumnDef } from "../components/ColumnMenu";
import { StatusBadge } from "../components/visual";
import { formatDate, formatMoney } from "../lib/format";
import { optionLabel, PENSION_KINDS, TESTAMENT_FORMS, TESTAMENT_KINDS } from "../lib/entityFields";
import { QueryRow } from "../components/QueryState";

function Kpi({ n, label }: { n: string; label: string }) {
  return (
    <div className="kpi kpi-static" style={{ ["--mc" as string]: "var(--c-finance)" }}>
      <div>
        <div className="kpi-n">{n}</div>
        <div className="kpi-label">{label}</div>
      </div>
    </div>
  );
}

function payoutFrom(p: PensionItem): string {
  if (p.payout_start_date) return formatDate(p.payout_start_date as string);
  if (p.payout_start_year != null)
    return `${p.payout_start_year} (${String(p.payout_start_age)} år)`;
  if (p.payout_start_age != null) return `${String(p.payout_start_age)} år`;
  return "–";
}

function coverText(p: PensionItem): string {
  const parts: string[] = [];
  if (p.death_cover_minor) parts.push(`Død ${formatMoney(p.death_cover_minor as number)}`);
  if (p.disability_monthly_minor)
    parts.push(`Erhvervsevne ${formatMoney(p.disability_monthly_minor as number)}/md.`);
  if (p.critical_illness_minor)
    parts.push(`Kritisk sygdom ${formatMoney(p.critical_illness_minor as number)}`);
  return parts.join(" · ") || "–";
}

/** Pension schemes with totals overall and per person, and a detail pane with form and documents. */
/** An amount column with the shared sort and filter menu. */
function moneyCol<T>(key: string, label: string, get: (r: T) => number | null | undefined): ColumnDef<T> {
  return { key, label, type: "number", num: true, text: (r) => formatMoney(get(r) ?? null), value: (r) => get(r) ?? null };
}

const PERSON_COLUMNS: ColumnDef<PensionPersonGroup>[] = [
  { key: "person", label: "Person", text: (g) => g.person_name ?? "Ingen ejer angivet" },
  { key: "count", label: "Ordninger", type: "number", num: true, text: (g) => String(g.count), value: (g) => g.count },
  moneyCol("value", "Depotværdi", (g) => g.value_minor),
  moneyCol("contribution", "Indbetaling pr. md.", (g) => g.contribution_monthly_minor),
  moneyCol("payout", "Udbetaling pr. md.", (g) => g.payout_monthly_minor),
  moneyCol("death", "Ved død", (g) => g.death_cover_minor),
  moneyCol("disability", "Erhvervsevne pr. md.", (g) => g.disability_monthly_minor),
  moneyCol("critical", "Kritisk sygdom", (g) => g.critical_illness_minor),
];

const PENSION_COLUMNS: ColumnDef<PensionItem>[] = [
  { key: "name", label: "Ordning", text: (p) => String(p.name ?? "") },
  { key: "owner", label: "Ejer", text: (p) => p.person_name ?? "" },
  { key: "kind", label: "Type", text: (p) => (p.kind ? optionLabel(PENSION_KINDS, p.kind) : "") },
  moneyCol("value", "Depotværdi", (p) => p.value_minor as number | null),
  moneyCol("contribution", "Indbetaling pr. md.", (p) => p.contribution_monthly_minor as number | null),
  moneyCol("payout", "Udbetaling pr. md.", (p) => p.payout_monthly_minor as number | null),
  { key: "from", label: "Udbetaling fra", text: (p) => payoutFrom(p) },
  { key: "covers", label: "Dækninger", text: (p) => coverText(p) },
];

export function Pensions() {
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const today = session.env.clock.today();
  const q = useQuery({
    queryKey: ["pension", "summary", today],
    queryFn: () => pensionSummary(session.archive.db, { today }),
  });
  const selectedId = params.get("pension");
  const sel = q.data?.items.find((p) => p.id === selectedId) ?? null;
  const select = (id: string | null) =>
    setParams(id ? { tab: "pension", pension: id } : { tab: "pension" });
  const t = q.data?.totals;
  const persons = q.data?.persons ?? [];
  const perPerson = useColumnTable(persons, PERSON_COLUMNS, { id: "pension_per_person" });
  const [search, setSearch] = useState("");
  const items = q.data?.items ?? [];
  const table = useColumnTable(
    items.filter((p) => includesText(p as unknown as Record<string, unknown>, ["name", "provider_name", "person_name", "policy_number", "notes"], search)),
    PENSION_COLUMNS,
    { id: "pensions" },
  );
  return (
    <div>
      <div className="row">
        <button
          className="primary"
          onClick={() => setCreating(true)}
          disabled={session.archive.readOnly}
        >
          Ny pensionsordning
        </button>
      </div>
      {t && q.data!.items.length > 0 && (
        <div className="kpis" role="region" aria-label="Pension i alt">
          <Kpi n={formatMoney(t.value_minor)} label="Samlet depotværdi" />
          <Kpi n={formatMoney(t.contribution_monthly_minor)} label="Indbetaling pr. måned" />
          <Kpi
            n={formatMoney(t.payout_monthly_minor)}
            label="Forventet udbetaling pr. måned (før skat)"
          />
          <Kpi n={formatMoney(t.death_cover_minor)} label="Udbetales ved død" />
        </div>
      )}
      {persons.length > 1 && (
        <table className="list" aria-label="Pension pr. person">
          <thead>
            <tr>
              {perPerson.heads()}
            </tr>
          </thead>
          <tbody>
            {perPerson.rows.map((g) => (
              <tr key={g.person_id ?? "none"}>
                <Cells table={perPerson}>
                  <td>{g.person_name ?? <span className="muted">Ingen ejer angivet</span>}</td>
                  <td className="num">{g.count}</td>
                  <td className="num">{formatMoney(g.value_minor)}</td>
                  <td className="num">{formatMoney(g.contribution_monthly_minor)}</td>
                  <td className="num">{formatMoney(g.payout_monthly_minor)}</td>
                  <td className="num">{formatMoney(g.death_cover_minor)}</td>
                  <td className="num">{formatMoney(g.disability_monthly_minor)}</td>
                  <td className="num">{formatMoney(g.critical_illness_minor)}</td>
                </Cells>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {items.length > 0 && <TableToolbar search={search} onSearch={setSearch} table={table} total={items.length} shown={table.rows.length} noun="pensionsordninger" />}
      <div className="split">
        <table className="list" aria-label="Pensionsordninger">
          <thead>
            <tr>
              {table.heads()}
            </tr>
          </thead>
          <tbody>
            <QueryRow query={q} what="Pensionsordningerne" span={table.span} />
            {table.rows.map((p) => (
              <tr key={String(p.id)} {...rowProps(p.id === selectedId, () => select(String(p.id)))}>
                <Cells table={table}>
                  <td>
                    {String(p.name)}
                    {p.provider_name && <div className="small muted">{p.provider_name}</div>}
                  </td>
                  <td>{p.person_name ?? "–"}</td>
                  <td>{optionLabel(PENSION_KINDS, p.kind)}</td>
                  <td className="num">
                    {formatMoney(p.value_minor as number | null)}
                    {p.value_date ? (
                      <div className="small muted">pr. {formatDate(p.value_date as string)}</div>
                    ) : null}
                    {p.value_stale && (
                      <div>
                        <StatusBadge kind="overdue" title="Hent en ny oversigt fra PensionsInfo.dk">
                          Over et år gammel
                        </StatusBadge>
                      </div>
                    )}
                  </td>
                  <td className="num">
                    {formatMoney(p.contribution_monthly_minor as number | null)}
                  </td>
                  <td className="num">
                    {formatMoney(p.payout_monthly_minor as number | null)}
                    {p.payout_monthly_minor != null && (
                      <div className="small muted">
                        {p.payout_years ? `i ${String(p.payout_years)} år` : "livsvarig/ukendt"}
                      </div>
                    )}
                  </td>
                  <td>{payoutFrom(p)}</td>
                  <td className="small">{coverText(p)}</td>
                </Cells>
              </tr>
            ))}
            <NoMatchRow span={table.span} noun="pensionsordninger" show={items.length > 0 && table.rows.length === 0} />
          </tbody>
        </table>
        {sel && (
          <DetailPanel
            key={String(sel.id)}
            title={String(sel.name)}
            label="Pensionsordning"
            wide
            onClose={() => select(null)}
            actions={<ArchiveButton type="pension" id={String(sel.id)} label="Pensionsordningen" onDone={() => select(null)} />}
          >
            <Tabs
              tabs={[
                {
                  id: "info",
                  label: "Oplysninger",
                  content: () => <EntityForm type="pension" row={sel} />,
                },
                {
                  id: "docs",
                  label: "Bilag",
                  content: () => (
                    <DocumentsTab
                      targetType="pension"
                      targetId={String(sel.id)}
                      roles={["report", "policy_terms", "contract", "letter", "other"]}
                    />
                  ),
                },
              ]}
            />
          </DetailPanel>
        )}
      </div>
      {q.data?.items.length === 0 && (
        <Empty>
          Ingen pensionsordninger registreret. Opret fx din arbejdsmarkedspension, ratepension,
          aldersopsparing og ATP.
        </Empty>
      )}
      <p className="small muted">
        Log ind på PensionsInfo.dk med MitID for at se alle dine ordninger samlet: depotværdi,
        indbetalinger, forventede udbetalinger og dækninger. Skriv tallene ind her, og gem
        PDF-oversigten som bilag på ordningen. Værdien markeres, når den er over et år gammel.
      </p>
      {creating && (
        <Modal title="Ny pensionsordning" onClose={() => setCreating(false)} wide>
          <EntityForm
            type="pension"
            defaults={{ kind: "labour_market" }}
            onSaved={(r) => {
              setCreating(false);
              select(String(r.id));
            }}
            onCancel={() => setCreating(false)}
          />
        </Modal>
      )}
    </div>
  );
}

const STATUS_LABEL: Record<TestamentItem["status"], string> = {
  active: "Gældende",
  review_due: "Gennemgå",
  revoked: "Tilbagekaldt",
};

function persons(t: TestamentItem): string {
  return [t.person_name, t.co_person_name].filter(Boolean).join(" og ") || "–";
}

const TESTAMENT_COLUMNS: ColumnDef<TestamentItem>[] = [
  { key: "title", label: "Titel", text: (t) => String(t.title ?? "") },
  { key: "kind", label: "Type", text: (t) => (t.kind ? optionLabel(TESTAMENT_KINDS, t.kind) : "") },
  { key: "person", label: "Person", text: (t) => persons(t) },
  { key: "signed", label: "Underskrevet", type: "date", text: (t) => formatDate(t.signed_date as string | null), value: (t) => (t.signed_date as string | null) ?? null },
  { key: "storage", label: "Originalen opbevares", text: (t) => (t.storage_location as string | null) ?? "" },
  { key: "status", label: "Status", text: (t) => STATUS_LABEL[t.status] },
];

/** Testaments and related arrangements (ægtepagt, fremtidsfuldmagt), valid ones first. */
export function Testaments() {
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const today = session.env.clock.today();
  const q = useQuery({
    queryKey: ["testament", "list", today],
    queryFn: () => testamentList(session.archive.db, { today }),
  });
  const [search, setSearch] = useState("");
  const items = q.data ?? [];
  const table = useColumnTable(
    items.filter((t) => includesText(t as unknown as Record<string, unknown>, ["title", "person_name", "co_person_name", "storage_location", "notes"], search)),
    TESTAMENT_COLUMNS,
    { id: "testaments" },
  );
  const selectedId = params.get("testamente");
  const sel = q.data?.find((t) => t.id === selectedId) ?? null;
  const select = (id: string | null) =>
    setParams(id ? { tab: "testament", testamente: id } : { tab: "testament" });
  return (
    <div>
      <div className="row">
        <button
          className="primary"
          onClick={() => setCreating(true)}
          disabled={session.archive.readOnly}
        >
          Nyt testamente
        </button>
      </div>
      {items.length > 0 && <TableToolbar search={search} onSearch={setSearch} table={table} total={items.length} shown={table.rows.length} noun="testamenter" />}
      <div className="split">
        <table className="list" aria-label="Testamenter">
          <thead>
            <tr>
              {table.heads()}
            </tr>
          </thead>
          <tbody>
            <QueryRow query={q} what="Testamenterne" span={table.span} />
            {table.rows.map((t) => (
              <tr
                key={String(t.id)}
                {...rowProps(t.id === selectedId, () => select(String(t.id)))}
                className={`${t.id === selectedId ? "selected" : ""}${t.status === "revoked" ? " muted" : ""}`}
              >
                <Cells table={table}>
                  <td>
                    {String(t.title)}
                    {t.form ? (
                      <div className="small muted">{optionLabel(TESTAMENT_FORMS, t.form)}</div>
                    ) : null}
                  </td>
                  <td>{optionLabel(TESTAMENT_KINDS, t.kind)}</td>
                  <td>{persons(t)}</td>
                  <td>
                    {formatDate(t.signed_date as string | null)}
                    {t.registered ? <div className="small muted">Registreret</div> : null}
                  </td>
                  <td>{(t.storage_location as string | null) ?? "–"}</td>
                  <td>
                    {t.status === "review_due" ? (
                      <StatusBadge
                        kind="today"
                        title={`Gennemgå senest ${formatDate(t.review_date as string)}`}
                      >
                        {STATUS_LABEL[t.status]}
                      </StatusBadge>
                    ) : t.status === "revoked" ? (
                      `${STATUS_LABEL.revoked} ${formatDate(t.revoked_date as string)}`
                    ) : (
                      STATUS_LABEL.active
                    )}
                  </td>
                </Cells>
              </tr>
            ))}
            <NoMatchRow span={table.span} noun="testamenter" show={items.length > 0 && table.rows.length === 0} />
          </tbody>
        </table>
        {sel && (
          <DetailPanel
            key={String(sel.id)}
            title={String(sel.title)}
            label="Testamente"
            wide
            onClose={() => select(null)}
            actions={<ArchiveButton type="testament" id={String(sel.id)} label="Testamentet" onDone={() => select(null)} />}
          >
            <Tabs
              tabs={[
                {
                  id: "info",
                  label: "Oplysninger",
                  content: () => <EntityForm type="testament" row={sel} />,
                },
                {
                  id: "docs",
                  label: "Bilag",
                  content: () => (
                    <DocumentsTab
                      targetType="testament"
                      targetId={String(sel.id)}
                      roles={["contract", "certificate", "letter", "other"]}
                    />
                  ),
                },
              ]}
            />
          </DetailPanel>
        )}
      </div>
      {q.data?.length === 0 && (
        <Empty>
          Intet testamente registreret. Opret testamenter, ægtepagter og fremtidsfuldmagter, og
          skriv, hvor originalen ligger.
        </Empty>
      )}
      <p className="small muted">
        Et notartestamente registreres i Centralregistret for Testamenter. Skriv, hvor originalen
        opbevares, og gem en scannet kopi som bilag. Sæt en dato for næste gennemgang, fx efter
        flytning, skilsmisse eller et nyt barn.
      </p>
      {creating && (
        <Modal title="Nyt testamente" onClose={() => setCreating(false)} wide>
          <EntityForm
            type="testament"
            defaults={{ kind: "will", registered: 0 }}
            onSaved={(r) => {
              setCreating(false);
              select(String(r.id));
            }}
            onCancel={() => setCreating(false)}
          />
        </Modal>
      )}
    </div>
  );
}
