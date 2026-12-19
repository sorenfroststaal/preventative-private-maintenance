import { describe, expect, it } from "vitest";
import { join } from "node:path";
import {
  acceptPriceChange,
  addMeterReading,
  annualReport,
  annualReportPdf,
  createEntity,
  createRecurringFromCandidate,
  deadlineStatus,
  detectRecurringCandidates,
  dismissPriceChange,
  dismissRecurringCandidate,
  documentTaxYears,
  exportTaxYear,
  getSchemaVersion,
  importDocument,
  inventoryValuation,
  itemValue,
  linkDocument,
  listMeters,
  loanPlan,
  meterConsumption,
  meterYearlyConsumption,
  migrate,
  planBalanceOn,
  recurringKey,
  recurringPriceChanges,
  updateEntity,
} from "../src";
import { migrations } from "../src/db/migrations.generated";
import { ctxFor, newArchive, tempDir, testEnv, writeTempFile } from "./helpers";
import type { Ctx } from "../src/repo/entities";

const TODAY = "2026-11-24";

describe("migration 0037 – meters and depreciation", () => {
  it("adds meter, meter_reading and item.useful_life_years", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v37.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 37));
    expect(await getSchemaVersion(db)).toBe(37);
    await db.execute("INSERT INTO meter (id, name, created_at) VALUES ('m1', 'Elmåler', 'x')");
    await db.execute("INSERT INTO meter_reading (id, meter_id, reading_date, value, created_at) VALUES ('r1', 'm1', '2026-01-01', 100.5, 'x')");
    await expect(db.execute("INSERT INTO meter_reading (id, meter_id, reading_date, value, created_at) VALUES ('r2', 'm1', '2026-01-02', -1, 'x')")).rejects.toThrow();
    await expect(db.execute("INSERT INTO meter (id, name, kind, created_at) VALUES ('m2', 'X', 'oil', 'x')")).rejects.toThrow();
    await db.execute("INSERT INTO item (id, name, created_at, updated_at, useful_life_years) VALUES ('i1', 'Ring', 'x', 'x', 0)");
  });
});

describe("Afdragsplan for lån", () => {
  it("pays an annuity loan off with interest each period and sums per year", () => {
    // 120.000 kr at 6 % with 10.327,97 kr a month is paid off in 12 months (annuity).
    const plan = loanPlan({ balance_minor: 12_000_000, balance_date: "2026-01-01", interest_rate: 6, payment_minor: 1_032_797, payment_period: "month" }, { today: TODAY })!;
    expect(plan.rows).toHaveLength(12);
    expect(plan.rows[0]).toMatchObject({ date: "2026-02-01", interest_minor: 60_000, principal_minor: 972_797 });
    expect(plan.payoff_date).toBe("2027-01-01");
    expect(plan.rows.at(-1)!.balance_minor).toBe(0);
    expect(plan.total_interest_minor).toBeGreaterThan(390_000);
    expect(plan.total_interest_minor).toBeLessThan(395_000);
    expect(plan.years.map((y) => y.year)).toEqual([2026, 2027]);
    expect(plan.years[0]!.balance_end_minor).toBe(plan.rows[10]!.balance_minor);
    expect(planBalanceOn(plan, "2026-02-15")).toBe(12_000_000 - 972_797);
    expect(planBalanceOn(plan, "2025-12-01")).toBe(12_000_000);
  });

  it("computes the payment from the last payment date, and shows what an extra payment saves", () => {
    const loan = { balance_minor: 10_000_000, balance_date: "2026-01-01", interest_rate: 4, payment_minor: null, end_date: "2036-01-01", payment_period: "quarter" };
    const plan = loanPlan(loan, { today: TODAY })!;
    expect(plan.computed_payment).toBe(true);
    expect(plan.rows).toHaveLength(40);
    expect(plan.payoff_date).toBe("2036-01-01");
    const faster = loanPlan(loan, { today: TODAY, extraMinor: 100_000 })!;
    expect(faster.rows.length).toBeLessThan(40);
    expect(faster.total_interest_minor).toBeLessThan(plan.total_interest_minor);
  });

  it("says when the payment does not cover the interest, and needs balance and rate", () => {
    const plan = loanPlan({ balance_minor: 10_000_000, interest_rate: 12, payment_minor: 50_000, payment_period: "month" }, { today: TODAY })!;
    expect(plan.payment_below_interest).toBe(true);
    expect(plan.payoff_date).toBeNull();
    expect(loanPlan({ balance_minor: 1000, interest_rate: null, payment_minor: 100 }, { today: TODAY })).toBeNull();
    expect(loanPlan({ balance_minor: 1000, interest_rate: 2 }, { today: TODAY })).toBeNull();
  });
});

async function txs(ctx: Ctx, account: string, rows: [string, string, number][]) {
  let i = 0;
  for (const [date, text, kr] of rows) {
    await createEntity(ctx, "bank_transaction", { account_id: account, booking_date: date, text, amount_minor: Math.round(kr * 100), dedupe_hash: `h${i++}-${date}-${text}` });
  }
}

const monthly = (text: string, kr: number, months: string[], day = "05") => months.map((m): [string, string, number] => [`${m}-${day}`, `${text} ${m.replace("-", "")}`, -kr]);
const MONTHS = ["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];

describe("Faste udgifter fundet i posteringerne", () => {
  it("normalises the text without numbers and references", () => {
    expect(recurringKey("Netflix.com 12-03 #4411")).toBe("netflix com");
    expect(recurringKey("BS BETALING Ørsted 0112")).toBe("bs betaling ørsted");
  });

  it("suggests regular expenses, registers them with their transactions, and hides dismissed ones", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const acc = String((await createEntity(ctx, "account", { name: "Budgetkonto" })).id);
    await txs(ctx, acc, [
      ...monthly("Netflix.com", 129, MONTHS),
      ...monthly("Fitness Eksempel", 299, MONTHS, "01"),
      ["2026-02-10", "Vandværket Eksempelby", -1200],
      ["2026-05-10", "Vandværket Eksempelby", -1200],
      ["2026-08-10", "Vandværket Eksempelby", -1260],
      ["2026-11-10", "Vandværket Eksempelby", -1260],
      ["2026-09-03", "Netto 4411", -312.5],
      ["2026-09-17", "Netto 4411", -88],
      ["2026-10-02", "Netto 4411", -410],
      // Stopped in the spring: not running any more.
      ...monthly("Gammelt abonnement", 50, ["2026-01", "2026-02", "2026-03", "2026-04"]),
    ]);
    const found = await detectRecurringCandidates(archive.db, { today: TODAY });
    expect(found.map((c) => [c.name, c.period])).toEqual([
      ["Vandværket Eksempelby", "quarter"],
      ["Fitness Eksempel", "month"],
      ["Netflix Com", "month"],
    ]);
    const water = found[0]!;
    expect(water).toMatchObject({ amount_minor: 126_000, amount_variable: false, count: 4, next_date: "2027-02-09" });
    const netflix = found[2]!;
    const rec = await createRecurringFromCandidate(ctx, netflix, { name: "Netflix" });
    expect(rec).toMatchObject({ name: "Netflix", amount_minor: 12_900, period: "month" });
    const links = await archive.db.select<{ n: number }>("SELECT count(*) AS n FROM transaction_link WHERE target_type = 'recurring_expense' AND target_id = ?", [String(rec.id)]);
    expect(links[0]!.n).toBe(7);
    await dismissRecurringCandidate(ctx, "fitness eksempel");
    expect((await detectRecurringCandidates(archive.db, { today: TODAY })).map((c) => c.name)).toEqual(["Vandværket Eksempelby"]);
  });

  it("reports a price increase on a registered expense until it is accepted or dismissed", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const acc = String((await createEntity(ctx, "account", { name: "Budgetkonto" })).id);
    await txs(ctx, acc, [...monthly("Streamingtjeneste", 99, MONTHS.slice(0, 5)), ...monthly("Streamingtjeneste", 119, MONTHS.slice(5))]);
    const rec = await createEntity(ctx, "recurring_expense", { name: "Streamingtjeneste", amount_minor: 9_900, period: "month" });
    await createEntity(ctx, "recurring_expense", { name: "El", amount_minor: 50_000, period: "month", amount_variable: 1 });
    const [change, ...rest] = await recurringPriceChanges(archive.db, { today: TODAY });
    expect(rest).toEqual([]);
    expect(change).toMatchObject({ recurring_id: String(rec.id), registered_minor: 9_900, previous_minor: 11_900, latest_minor: 11_900, latest_date: "2026-11-05", increase_pct: 20.2, yearly_increase_minor: 24_000 });
    await dismissPriceChange(ctx, change!);
    expect(await recurringPriceChanges(archive.db, { today: TODAY })).toEqual([]);
    // A newer payment shows it again; accepting sets the amount.
    await txs(ctx, acc, [["2026-12-05", "Streamingtjeneste 202612", -119]]);
    const again = await recurringPriceChanges(archive.db, { today: "2026-12-06" });
    expect(again).toHaveLength(1);
    await acceptPriceChange(ctx, again[0]!);
    expect(await recurringPriceChanges(archive.db, { today: "2026-12-06" })).toEqual([]);
  });
});

describe("Måleraflæsning", () => {
  it("spreads consumption between readings over the years and handles a new meter", () => {
    const years = meterConsumption([
      { id: "a", reading_date: "2025-01-01", value: 1000, reset: false, note: null },
      { id: "b", reading_date: "2026-01-01", value: 4650, reset: false, note: null },
      { id: "c", reading_date: "2026-07-02", value: 6475, reset: false, note: null },
      // New meter in July: consumption counted from 0.
      { id: "d", reading_date: "2027-01-01", value: 1840, reset: true, note: null },
    ]);
    expect(years).toEqual([
      { year: 2025, consumption: 3650, days_covered: 365, partial: false },
      { year: 2026, consumption: 1825 + 1840, days_covered: 365, partial: false },
    ]);
    const split = meterConsumption([
      { id: "a", reading_date: "2025-12-01", value: 0, reset: false, note: null },
      { id: "b", reading_date: "2026-01-31", value: 610, reset: false, note: null },
    ]);
    expect(split).toEqual([
      { year: 2025, consumption: 310, days_covered: 31, partial: true },
      { year: 2026, consumption: 300, days_covered: 30, partial: true },
    ]);
  });

  it("stores readings and refuses a lower value unless the meter was reset", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const meter = String((await createEntity(ctx, "meter", { name: "Elmåler", kind: "electricity", unit: "kWh" })).id);
    await addMeterReading(ctx, { meter_id: meter, reading_date: "2026-01-01", value: 12_000 });
    await addMeterReading(ctx, { meter_id: meter, reading_date: "2026-11-01", value: 15_000 });
    await expect(addMeterReading(ctx, { meter_id: meter, reading_date: "2026-11-20", value: 150 })).rejects.toThrow(/lavere end aflæsningen før/);
    await addMeterReading(ctx, { meter_id: meter, reading_date: "2026-11-20", value: 150, reset: true });
    const [m] = await listMeters(archive.db);
    expect(m).toMatchObject({ name: "Elmåler", last_value: 150, readings: 3 });
    const [y] = await meterYearlyConsumption(archive.db, meter);
    expect(y).toMatchObject({ year: 2026, consumption: 3150, partial: true });
  });
});

describe("Afskrivning og garantier", () => {
  it("writes a thing down linearly over its life, by item or by category", () => {
    expect(itemValue({ purchase_price_minor: 1_000_000, purchase_date: "2021-11-24", category: "Elektronik" }, TODAY)).toMatchObject({ life_years: 5, life_source: "category", age_years: 5, current_minor: 0 });
    expect(itemValue({ purchase_price_minor: 1_000_000, purchase_date: "2021-11-24", category: "Hvidevarer" }, TODAY)!.current_minor).toBeCloseTo(500_000, -3);
    expect(itemValue({ purchase_price_minor: 500_000, purchase_date: "2010-01-01", useful_life_years: 0 }, TODAY)).toMatchObject({ life_source: "item", current_minor: 500_000 });
    expect(itemValue({ purchase_price_minor: 800_000, purchase_date: "2022-11-24" }, TODAY)).toMatchObject({ life_years: 8, life_source: "default", current_minor: 400_000 });
    expect(itemValue({ purchase_price_minor: null }, TODAY)).toBeNull();
    expect(deadlineStatus("2026-12-31", TODAY)).toBe("soon");
    expect(deadlineStatus("2027-06-01", TODAY)).toBe("active");
    expect(deadlineStatus("2026-01-01", TODAY)).toBe("expired");
    expect(deadlineStatus(null, TODAY)).toBe("none");
  });

  it("sums the inventory's purchase price and value now and counts warranties ending soon", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    await createEntity(ctx, "item", { name: "Opvaskemaskine", category: "Hvidevarer", purchase_price_minor: 600_000, purchase_date: "2024-11-24", warranty_until: "2026-12-20" });
    await createEntity(ctx, "item", { name: "Maleri", purchase_price_minor: 200_000, purchase_date: "2000-01-01", useful_life_years: 0 });
    await createEntity(ctx, "item", { name: "Lampe" });
    const v = await inventoryValuation(archive.db, { today: TODAY });
    expect(v).toMatchObject({ purchase_total_minor: 800_000, priced: 2, warranty_soon: 1 });
    expect(v.current_total_minor).toBeCloseTo(480_000 + 200_000, -3);
  });
});

describe("Dokumentarkiv pr. skatteår", () => {
  it("puts documents in the year of their date or their transaction, and exports one year", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const a = await importDocument(env, archive, ctx, await writeTempFile("kvittering-a.pdf", "%PDF-1.4 a"), { source: "drop" });
    const b = await importDocument(env, archive, ctx, await writeTempFile("kvittering-b.pdf", "%PDF-1.4 b"), { source: "drop" });
    const c = await importDocument(env, archive, ctx, await writeTempFile("kvittering-c.pdf", "%PDF-1.4 c"), { source: "drop" });
    await updateEntity(ctx, "document", String(a.document.id), { doc_date: "2025-03-01" });
    const acc = String((await createEntity(ctx, "account", { name: "K" })).id);
    const tx = await createEntity(ctx, "bank_transaction", { account_id: acc, booking_date: "2025-12-30", text: "Tømrer", amount_minor: -500_000, dedupe_hash: "t1" });
    await linkDocument(ctx, { document_id: String(b.document.id), target_type: "bank_transaction", target_id: String(tx.id), role: "invoice" });
    const years = await documentTaxYears(archive.db);
    expect(years.get(String(a.document.id))).toBe(2025);
    expect(years.get(String(b.document.id))).toBe(2025);
    expect(years.get(String(c.document.id))).toBe(2026);
    const r = await exportTaxYear(env, archive, 2025);
    expect(r.written).toHaveLength(2);
    expect(r.written.every((p) => p.startsWith("eksport/skatteaar/2025/"))).toBe(true);
  });
});

describe("Årsrapport", () => {
  it("collects economy, loans, maintenance, meters, inventory and documents for a year and makes a PDF", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const acc = String((await createEntity(ctx, "account", { name: "Budgetkonto" })).id);
    const cats = new Map((await archive.db.select<{ id: string; name: string }>("SELECT id, name FROM category")).map((c) => [c.name, c.id]));
    await createEntity(ctx, "bank_transaction", { account_id: acc, booking_date: "2026-03-01", text: "Løn", amount_minor: 3_000_000, dedupe_hash: "l1", category_id: cats.get("Indtægt") });
    await createEntity(ctx, "bank_transaction", { account_id: acc, booking_date: "2026-03-02", text: "Husleje", amount_minor: -1_000_000, dedupe_hash: "h1", category_id: cats.get("Bolig") });
    await createEntity(ctx, "bank_transaction", { account_id: acc, booking_date: "2026-03-03", text: "Ukendt", amount_minor: -50_000, dedupe_hash: "u1" });
    await createEntity(ctx, "loan", { name: "Billån", balance_minor: 10_000_000, balance_date: "2026-01-01", interest_rate: 5, payment_minor: 300_000, payment_period: "month" });
    await createEntity(ctx, "work_order", { title: "Ny tagrende", kind: "repair", status: "done", reported_date: "2026-04-01", completed_date: "2026-04-10", cost_minor: 450_000 });
    const meter = String((await createEntity(ctx, "meter", { name: "Vandmåler", kind: "water", unit: "m³" })).id);
    await addMeterReading(ctx, { meter_id: meter, reading_date: "2026-01-01", value: 100 });
    await addMeterReading(ctx, { meter_id: meter, reading_date: "2026-11-01", value: 180 });
    await createEntity(ctx, "item", { name: "Vaskemaskine", category: "Hvidevarer", purchase_price_minor: 500_000, purchase_date: "2026-06-01", warranty_until: "2027-06-01" });

    const r = await annualReport(archive.db, { year: 2026, today: TODAY });
    expect(r.as_of).toBe(TODAY);
    expect(r.finance).toMatchObject({ income_minor: 3_000_000, expense_minor: 1_050_000, net_minor: 1_950_000, uncategorised: 1, previous: null });
    expect(r.finance.expense_categories[0]).toEqual({ name: "Bolig", total_minor: 1_000_000 });
    expect(r.loans[0]!.interest_minor).toBeGreaterThan(350_000);
    expect(r.loans[0]!.principal_minor).toBeGreaterThan(2_500_000);
    expect(r.interest_deduction.pct).toBe(33);
    expect(r.maintenance).toMatchObject({ work_orders: 1, work_order_cost_minor: 450_000 });
    expect(r.meters[0]).toMatchObject({ name: "Vandmåler", consumption: 80, partial: true });
    expect(r.inventory).toMatchObject({ items: 1, bought_in_year: 1, bought_in_year_minor: 500_000, warranties_ending_next_year: 1 });
    const pdf = await annualReportPdf(r, { today: TODAY, household: "Familien Eksempel" });
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(1500);
  });
});
