import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { annualReport, annualReportPdf, hiddenFor, METER_KIND_LABEL } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { revealFile } from "../platform/tauri";
import { isMac } from "../platform/os";
import { formatDate, formatMoney } from "../lib/format";
import { QueryStatus } from "./QueryState";

const num = (v: number) => v.toLocaleString("da-DK", { maximumFractionDigits: 1 });

/**
 * Eksport › Årsrapport (ønske 19.12.2026): the year's economy, loans, maintenance, meters, inventory and
 * documents on one page, saved as a PDF in the export folder.
 */
export function AnnualReportPanel({ folder }: { folder: string }) {
  const session = useSession();
  const toast = useToast();
  const today = session.env.clock.today();
  const thisYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const years = Array.from({ length: 6 }, (_, i) => thisYear - i);
  const q = useQuery({
    queryKey: ["annual-report", year, today, session.user.id],
    queryFn: async () => annualReport(session.archive.db, { year, today, hidden: await hiddenFor(session.archive.db, session.user.id, today) }),
  });
  const r = q.data;
  const save = async () => {
    if (!r) return;
    setBusy(true);
    try {
      const bytes = await annualReportPdf(r, { today });
      await session.env.fs.mkdirp(folder);
      const path = session.env.fs.join(folder, `aarsrapport-${year}.pdf`);
      await session.env.fs.writeFile(path, bytes);
      setSaved(path);
      toast(`Årsrapporten er gemt: ${path}`);
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="panel annual-report">
      <h2>Årsrapport</h2>
      <p className="small muted">Ét samlet overblik over årets økonomi, lån, vedligehold, forbrug, inventar og bilag – fx som bilag til jeres årlige økonomimøde.</p>
      <div className="row">
        <label className="inline-label">
          År
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="År for årsrapporten">
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        <button className="primary" disabled={busy || !r} onClick={() => void save()}>
          {busy ? "Danner rapport…" : "Gem som PDF"}
        </button>
        {saved && (
          <button type="button" className="link" onClick={() => void revealFile(saved).catch(() => undefined)}>
            Vis i {isMac() ? "Finder" : "Stifinder"}
          </button>
        )}
      </div>
      <QueryStatus query={q} what="Årsrapporten" />
      {r && (
        <dl className="facts annual-facts" aria-label={`Årsrapport ${r.year}`}>
          {r.as_of < `${r.year}-12-31` && (
            <>
              <dt>Tallene gælder til</dt>
              <dd>{formatDate(r.as_of)} (året er ikke slut)</dd>
            </>
          )}
          <dt>Indtægter</dt>
          <dd>{formatMoney(r.finance.income_minor)}</dd>
          <dt>Udgifter</dt>
          <dd>{formatMoney(r.finance.expense_minor)}</dd>
          <dt>Netto</dt>
          <dd>
            <strong>{formatMoney(r.finance.net_minor)}</strong>
          </dd>
          {r.finance.expense_categories[0] && (
            <>
              <dt>Største udgift</dt>
              <dd>
                {r.finance.expense_categories[0].name}: {formatMoney(r.finance.expense_categories[0].total_minor)}
              </dd>
            </>
          )}
          {r.budget && (
            <>
              <dt>Over budget</dt>
              <dd>{r.budget.filter((b) => b.actual_minor > b.budget_minor).map((b) => b.name).join(", ") || "Ingen kategorier"}</dd>
            </>
          )}
          <dt>Faste udgifter inkl. lån</dt>
          <dd>
            {formatMoney(r.fixed.monthly_minor)} pr. måned{r.fixed.price_increases.length ? `, ${r.fixed.price_increases.length} prisstigning(er)` : ""}
          </dd>
          {r.interest_deduction.interest_minor > 0 && (
            <>
              <dt>Renter (skøn)</dt>
              <dd>
                {formatMoney(r.interest_deduction.interest_minor)}, rentefradrag ca. {formatMoney(r.interest_deduction.value_minor)}
              </dd>
            </>
          )}
          <dt>Vedligehold</dt>
          <dd>
            {r.maintenance.tasks_done} opgaver udført, {r.maintenance.work_orders} arbejdsordrer for {formatMoney(r.maintenance.work_order_cost_minor)}
          </dd>
          {r.meters.map((m) => (
            <MeterFact key={m.name} m={m} />
          ))}
          <dt>Inventarets værdi</dt>
          <dd>
            ca. {formatMoney(r.inventory.current_total_minor)} (købt for {formatMoney(r.inventory.purchase_total_minor)})
          </dd>
          <dt>Bilag i skatteåret</dt>
          <dd>
            {r.documents.in_year}
            {r.documents.uncoupled ? `, heraf ${r.documents.uncoupled} ikke koblet` : ""}
          </dd>
        </dl>
      )}
    </div>
  );
}

function MeterFact({ m }: { m: { name: string; kind: string; unit: string; consumption: number | null; partial: boolean } }) {
  return (
    <>
      <dt>
        {METER_KIND_LABEL[m.kind] ?? m.kind} ({m.name})
      </dt>
      <dd>{m.consumption == null ? "Ingen aflæsninger i året" : `${num(m.consumption)} ${m.unit}${m.partial ? " (del af året)" : ""}`}</dd>
    </>
  );
}
