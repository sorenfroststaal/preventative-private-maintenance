/**
 * Årsrapport (ønske 19.12.2026): one overview of a year's economy, loans, maintenance, consumption,
 * inventory and documents, as data for the screen and as a PDF made locally.
 */
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { DbAdapter } from "../db/adapter";
import type { Row } from "../domain/registry";
import { flowBreakdown } from "../repo/financeBreakdown";
import { budgetVsActual, fixedCostsWithLoans, getInterestDeductionPct } from "../repo/finance";
import { loanPlan } from "../repo/loanPlan";
import { metersInYear } from "../repo/meters";
import { recurringPriceChanges } from "../repo/recurringDetect";
import { documentTaxYears } from "../repo/docnames";
import { inventoryValuation } from "../repo/valuation";
import { NOTHING_HIDDEN, type HiddenSet } from "../repo/privacy";
import { PdfWriter, pdfDate, pdfMoney, pdfSafe } from "./insurance";

export interface AnnualReport {
  year: number;
  /** Names of the household's people, for the cover. */
  household: string | null;
  /** Date the figures are worked out for: 31 December, or today in the current year. */
  as_of: string;
  finance: {
    income_minor: number;
    expense_minor: number;
    net_minor: number;
    transactions: number;
    uncategorised: number;
    /** Top-level expense categories, largest first. */
    expense_categories: { name: string; total_minor: number }[];
    previous: { income_minor: number; expense_minor: number } | null;
  };
  budget: { name: string; budget_minor: number; actual_minor: number }[] | null;
  fixed: { monthly_minor: number; yearly_minor: number; price_increases: { name: string; from_minor: number; to_minor: number }[] };
  loans: { name: string; balance_minor: number | null; balance_date: string | null; interest_minor: number | null; principal_minor: number | null; payoff_date: string | null }[];
  interest_deduction: { pct: number; interest_minor: number; value_minor: number };
  maintenance: {
    tasks_done: number;
    tasks_skipped: number;
    work_orders: number;
    work_order_cost_minor: number;
    by_kind: { kind: string; count: number; cost_minor: number }[];
  };
  meters: { name: string; kind: string; unit: string; consumption: number | null; partial: boolean; previous: number | null }[];
  inventory: {
    items: number;
    purchase_total_minor: number;
    current_total_minor: number;
    bought_in_year: number;
    bought_in_year_minor: number;
    warranties_ending_next_year: number;
  };
  documents: { in_year: number; uncoupled: number };
}

export const WORK_ORDER_KIND_LABEL: Record<string, string> = {
  repair: "Reparation",
  service: "Service",
  damage: "Skade",
  improvement: "Forbedring",
  inspection: "Eftersyn",
};
export const METER_KIND_LABEL: Record<string, string> = { electricity: "El", water: "Vand", heat: "Varme", gas: "Gas", other: "Andet" };

async function flowsOf(db: DbAdapter, year: number) {
  return flowBreakdown(db, { from: `${year}-01-01`, to: `${year}-12-31` });
}

export async function annualReport(db: DbAdapter, opts: { year: number; today: string; hidden?: HiddenSet }): Promise<AnnualReport> {
  const { year } = opts;
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const asOf = opts.today < to ? opts.today : to;
  const hidden = opts.hidden ?? NOTHING_HIDDEN;

  // Economy
  const flow = await flowsOf(db, year);
  const prev = await flowsOf(db, year - 1);
  const uncategorised = flow.transactions.filter((t) => t.category_id == null).length;
  const finance: AnnualReport["finance"] = {
    income_minor: flow.income.total_minor,
    expense_minor: flow.expense.total_minor,
    net_minor: flow.income.total_minor - flow.expense.total_minor,
    transactions: flow.transactions.length,
    uncategorised,
    expense_categories: flow.expense.categories.map((c) => ({ name: c.name, total_minor: c.total_minor })).sort((a, b) => b.total_minor - a.total_minor),
    previous: prev.transactions.length ? { income_minor: prev.income.total_minor, expense_minor: prev.expense.total_minor } : null,
  };
  const [b] = await db.select<{ id: string }>("SELECT id FROM budget WHERE year = ? ORDER BY rowid LIMIT 1", [year]);
  const budget = b
    ? (await budgetVsActual(db, b.id))
        .filter((r) => r.kind === "expense" && r.budget_total > 0 && !r.parent_name)
        .map((r) => ({ name: r.name, budget_minor: r.budget_total, actual_minor: r.actual_total }))
    : null;

  // Fixed costs and loans
  const fixedAll = await fixedCostsWithLoans(db, { today: asOf });
  const increases = (await recurringPriceChanges(db, { today: asOf })).map((p) => ({ name: p.name, from_minor: p.registered_minor, to_minor: p.latest_minor }));
  const loanRows = await db.select<Row>("SELECT * FROM loan WHERE archived_at IS NULL ORDER BY name");
  const loans = loanRows.map((l) => {
    const plan = loanPlan(l, { today: asOf });
    const y = plan?.years.find((x) => x.year === year) ?? null;
    return {
      name: String(l.name),
      balance_minor: l.balance_minor == null ? null : Number(l.balance_minor),
      balance_date: (l.balance_date as string | null) ?? null,
      interest_minor: y?.interest_minor ?? null,
      principal_minor: y?.principal_minor ?? null,
      payoff_date: plan?.payoff_date ?? null,
    };
  });
  const pct = await getInterestDeductionPct(db);
  const interest = loans.reduce((a, l) => a + (l.interest_minor ?? 0), 0);

  // Maintenance
  const occ = await db.select<{ status: string; n: number }>(
    "SELECT status, count(*) AS n FROM task_occurrence WHERE status IN ('done','skipped') AND completed_date BETWEEN ? AND ? GROUP BY status",
    [from, to],
  );
  const wo = await db.select<{ kind: string; n: number; cost: number | null }>(
    `SELECT kind, count(*) AS n, sum(cost_minor) AS cost FROM work_order
      WHERE status NOT IN ('cancelled') AND COALESCE(completed_date, reported_date) BETWEEN ? AND ? GROUP BY kind ORDER BY kind`,
    [from, to],
  );

  // Meters
  const meters = (await metersInYear(db, year)).map((m) => ({
    name: String(m.meter.name),
    kind: m.kind,
    unit: m.unit,
    consumption: m.year?.consumption ?? null,
    partial: m.year?.partial ?? false,
    previous: m.previous && !m.previous.partial ? m.previous.consumption : null,
  }));

  // Inventory
  const inv = await inventoryValuation(db, { today: asOf, hidden });
  const bought = inv.items.filter((i) => i.purchase_date && i.purchase_date >= from && i.purchase_date <= to);
  const nextYear = String(year + 1);

  // Documents
  const years = await documentTaxYears(db);
  const inYear = [...years.entries()].filter(([, y]) => y === year).map(([id]) => id);
  const linked = new Set((await db.select<{ document_id: string }>("SELECT DISTINCT document_id FROM document_link")).map((r) => r.document_id));

  const people = await db.select<{ name: string }>("SELECT name FROM person WHERE archived_at IS NULL AND household = 1 ORDER BY name");
  return {
    year,
    household: people.map((p) => p.name).join(", ") || null,
    as_of: asOf,
    finance,
    budget,
    fixed: { monthly_minor: fixedAll.total_monthly_minor, yearly_minor: fixedAll.total_monthly_minor * 12, price_increases: increases },
    loans,
    interest_deduction: { pct, interest_minor: interest, value_minor: Math.round((interest * pct) / 100) },
    maintenance: {
      tasks_done: occ.find((o) => o.status === "done")?.n ?? 0,
      tasks_skipped: occ.find((o) => o.status === "skipped")?.n ?? 0,
      work_orders: wo.reduce((a, w) => a + Number(w.n), 0),
      work_order_cost_minor: wo.reduce((a, w) => a + Number(w.cost ?? 0), 0),
      by_kind: wo.map((w) => ({ kind: w.kind, count: Number(w.n), cost_minor: Number(w.cost ?? 0) })),
    },
    meters,
    inventory: {
      items: inv.items.length,
      purchase_total_minor: inv.purchase_total_minor,
      current_total_minor: inv.current_total_minor,
      bought_in_year: bought.length,
      bought_in_year_minor: bought.reduce((a, i) => a + (i.value?.purchase_minor ?? 0), 0),
      warranties_ending_next_year: inv.items.filter((i) => i.warranty_until?.startsWith(nextYear)).length,
    },
    documents: { in_year: inYear.length, uncoupled: inYear.filter((id) => !linked.has(id)).length },
  };
}

const num = (v: number) => v.toLocaleString("da-DK", { maximumFractionDigits: 1 });

/** The annual report as a PDF (A4), made locally with pdf-lib like the insurance report. */
export async function annualReportPdf(r: AnnualReport, opts: { today: string; household?: string }): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Årsrapport ${r.year}`);
  doc.setCreator("PPM");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const w = new PdfWriter(doc, font, bold);
  const grey: [number, number, number] = [0.4, 0.4, 0.4];
  /** A label with an amount right-aligned in a column. */
  const row = (label: string, value: string, o: { bold?: boolean } = {}) => {
    const f = o.bold ? bold : font;
    w.ensure(14);
    const l = pdfSafe(f, label);
    const v = pdfSafe(f, value);
    w.page.drawText(l.length > 70 ? `${l.slice(0, 69)}…`.replace("…", "...") : l, { x: w.margin, y: w.y - 10, size: 10, font: f, color: rgb(0.1, 0.1, 0.1) });
    w.page.drawText(v, { x: 545 - f.widthOfTextAtSize(v, 10), y: w.y - 10, size: 10, font: f, color: rgb(0.1, 0.1, 0.1) });
    w.y -= 14;
  };
  const heading = (t: string) => {
    w.ensure(60);
    w.gap(14);
    w.text(t, { size: 15, bold: true });
    w.gap(2);
  };

  w.text(`Årsrapport ${r.year}`, { size: 24, bold: true });
  w.gap(4);
  w.text(`Dannet ${pdfDate(opts.today)}${r.as_of < `${r.year}-12-31` ? ` – året er ikke slut, tallene gælder til ${pdfDate(r.as_of)}` : ""}`, { size: 10, color: grey });
  const household = opts.household ?? r.household;
  if (household) w.text(`Husstand: ${household}`, { size: 10, color: grey });

  heading("Økonomi");
  row("Indtægter", pdfMoney(r.finance.income_minor));
  row("Udgifter", pdfMoney(r.finance.expense_minor));
  row("Netto (indtægter minus udgifter)", pdfMoney(r.finance.net_minor), { bold: true });
  if (r.finance.previous) {
    row(`Sidste år: indtægter / udgifter`, `${pdfMoney(r.finance.previous.income_minor)} / ${pdfMoney(r.finance.previous.expense_minor)}`);
  }
  w.text(`${r.finance.transactions} posteringer, heraf ${r.finance.uncategorised} uden kategori. Overførsler tælles ikke med.`, { size: 9, color: grey });
  if (r.finance.expense_categories.length) {
    w.gap(6);
    w.text("Udgifter pr. kategori", { size: 11, bold: true });
    for (const c of r.finance.expense_categories.slice(0, 15)) row(c.name, pdfMoney(c.total_minor));
  }
  if (r.budget?.length) {
    w.gap(6);
    w.text("Budget og faktisk forbrug", { size: 11, bold: true });
    for (const b of r.budget) row(`${b.name}${b.actual_minor > b.budget_minor ? " (over budget)" : ""}`, `${pdfMoney(b.budget_minor)} / ${pdfMoney(b.actual_minor)}`);
  }

  heading("Faste udgifter og lån");
  row("Faste udgifter inkl. låneydelser pr. måned", pdfMoney(r.fixed.monthly_minor));
  row("Det svarer til pr. år", pdfMoney(r.fixed.yearly_minor));
  for (const p of r.fixed.price_increases) row(`Prisstigning: ${p.name}`, `${pdfMoney(p.from_minor)} -> ${pdfMoney(p.to_minor)}`);
  for (const l of r.loans) {
    w.gap(4);
    w.text(l.name, { size: 11, bold: true });
    row(`Restgæld${l.balance_date ? ` pr. ${pdfDate(l.balance_date)}` : ""}`, pdfMoney(l.balance_minor));
    if (l.interest_minor != null) row(`Renter i ${r.year} (skøn efter afdragsplanen)`, pdfMoney(l.interest_minor));
    if (l.principal_minor != null) row(`Afdrag i ${r.year} (skøn)`, pdfMoney(l.principal_minor));
    if (l.payoff_date) row("Forventet indfriet", pdfDate(l.payoff_date));
  }
  if (r.interest_deduction.interest_minor > 0) {
    w.gap(4);
    row(`Rentefradrag: værdi ca. ${num(r.interest_deduction.pct)} % af renterne`, pdfMoney(r.interest_deduction.value_minor), { bold: true });
    w.text("Skøn. Den endelige opgørelse står på årsopgørelsen fra Skattestyrelsen.", { size: 9, color: grey });
  }

  heading("Vedligehold");
  row("Opgaver udført", String(r.maintenance.tasks_done));
  row("Opgaver sprunget over", String(r.maintenance.tasks_skipped));
  row("Arbejdsordrer", String(r.maintenance.work_orders));
  for (const k of r.maintenance.by_kind) row(`  ${WORK_ORDER_KIND_LABEL[k.kind] ?? k.kind} (${k.count})`, pdfMoney(k.cost_minor));
  row("Udgifter til arbejdsordrer i alt", pdfMoney(r.maintenance.work_order_cost_minor), { bold: true });

  if (r.meters.length) {
    heading("Forbrug (målere)");
    for (const m of r.meters) {
      const now = m.consumption == null ? "–" : `${num(m.consumption)} ${m.unit}${m.partial ? " (del af året)" : ""}`;
      const before = m.previous == null ? "" : ` (sidste år ${num(m.previous)} ${m.unit})`;
      row(`${METER_KIND_LABEL[m.kind] ?? m.kind}: ${m.name}`, `${now}${before}`);
    }
  }

  heading("Inventar");
  row("Genstande og komponenter", String(r.inventory.items));
  row("Samlet købspris", pdfMoney(r.inventory.purchase_total_minor));
  row(`Anslået værdi pr. ${pdfDate(r.as_of)} (afskrevet)`, pdfMoney(r.inventory.current_total_minor), { bold: true });
  row(`Købt i ${r.year}`, `${r.inventory.bought_in_year} for ${pdfMoney(r.inventory.bought_in_year_minor)}`);
  row(`Garantier, der udløber i ${r.year + 1}`, String(r.inventory.warranties_ending_next_year));
  w.text("Værdien er købsprisen afskrevet lineært over den forventede levetid. Den er ikke en vurdering og ikke genanskaffelsesprisen.", { size: 9, color: grey });

  heading("Dokumenter");
  row(`Bilag i skatteåret ${r.year}`, String(r.documents.in_year));
  row("Heraf ikke koblet til noget", String(r.documents.uncoupled));
  w.gap(16);
  w.text("Rapporten er dannet lokalt ud fra husstandens egne registreringer.", { size: 9, color: grey });
  return doc.save();
}
