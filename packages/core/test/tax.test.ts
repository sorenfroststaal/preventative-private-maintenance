import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import {
  commuteDayDeduction,
  compareTaxReturns,
  createEntity,
  createTaxDeadlineTasks,
  deductionPostings,
  deductionSummary,
  getSchemaVersion,
  importDocument,
  investmentOverview,
  investmentYearSummary,
  linkDocument,
  migrate,
  mileageOverview,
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
  type Ctx,
} from "../src";
import { migrations } from "../src/db/migrations.generated";
import { ctxFor, newArchive, tempDir, testEnv, writeTempFile } from "./helpers";

let n = 0;
async function tx(ctx: Ctx, account: string, date: string, amount: number, extra: Record<string, unknown> = {}) {
  return createEntity(ctx, "bank_transaction", { account_id: account, booking_date: date, text: `Postering ${++n}`, amount_minor: amount, dedupe_hash: `h${n}`, ...extra });
}

async function setup() {
  const { env, archive } = await newArchive();
  const ctx = ctxFor(env, archive);
  const anna = String((await createEntity(ctx, "person", { name: "Anna Eksempel" })).id);
  const bo = String((await createEntity(ctx, "person", { name: "Bo Eksempel" })).id);
  const account = String((await createEntity(ctx, "account", { name: "Lønkonto" })).id);
  return { env, archive, ctx, anna, bo, account };
}

describe("migration 0035 – skat", () => {
  it("adds the tax tables and columns and lets documents link to a tax return", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v34.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 35));
    expect(await getSchemaVersion(db)).toBe(35);
    await db.execute("INSERT INTO person (id, name, created_at) VALUES ('p1', 'Anna', 'x')");
    await db.execute("INSERT INTO tax_return (id, person_id, tax_year, kind, created_at, updated_at) VALUES ('t1', 'p1', 2026, 'final', 'x', 'x')");
    await expect(db.execute("INSERT INTO tax_return (id, person_id, tax_year, kind, created_at, updated_at) VALUES ('t2', 'p1', 2026, 'other', 'x', 'x')")).rejects.toThrow();
    await expect(db.execute("INSERT INTO category (id, name, kind, tax_deduction) VALUES ('c1', 'X', 'expense', 'none')")).rejects.toThrow();
    await db.execute("INSERT INTO category (id, name, kind, tax_deduction) VALUES ('c2', 'Fagforening', 'expense', 'union')");
    await db.execute("INSERT INTO document (id, sha256, filename, ext, mime, size_bytes, source, created_at) VALUES ('d1', 'x', 'a.pdf', 'pdf', 'application/pdf', 1, 'drop', 'x')");
    await db.execute("INSERT INTO document_link (document_id, target_type, target_id, role) VALUES ('d1', 'tax_return', 't1', 'report')");
    await expect(db.execute("INSERT INTO mileage_trip (id, trip_date, km, created_at) VALUES ('m1', '2026-01-02', 0, 'x')")).rejects.toThrow();
  });
});

describe("Skat › rates", () => {
  it("uses published rates, falls back to an earlier year as estimated, and lets the user set own rates", async () => {
    const { archive, ctx } = await setup();
    const r26 = await taxRates(archive.db, 2026);
    expect(r26.rates).toMatchObject({ commute_low: 317, commute_high: 159, service_cap: 1_830_000, green_cap: 900_000 });
    expect(r26.estimated).toEqual([]);
    const r27 = await taxRates(archive.db, 2027);
    expect(r27.rates.commute_low).toBe(244);
    expect(r27.estimated).toContain("service_cap");
    expect(r27.rates.service_cap).toBe(1_830_000);
    await setTaxRates(ctx, 2027, { service_cap: 1_900_000 });
    const own = await taxRates(archive.db, 2027);
    expect(own.rates.service_cap).toBe(1_900_000);
    expect(own.own).toEqual(["service_cap"]);
    await setTaxRates(ctx, 2027, { service_cap: null });
    expect((await taxRates(archive.db, 2027)).rates.service_cap).toBe(1_830_000);
  });
});

describe("Skat › fradrag", () => {
  it("finds deductions from the category (also a parent's), lets a posting override or exclude, and splits by person", async () => {
    const { archive, ctx, anna, bo, account } = await setup();
    const union = String((await createEntity(ctx, "category", { name: "Fagforening og A-kasse", kind: "expense", tax_deduction: "union" })).id);
    const sub = String((await createEntity(ctx, "category", { name: "Fagforening", kind: "expense", parent_id: union })).id);
    const food = String((await createEntity(ctx, "category", { name: "Mad", kind: "expense" })).id);
    const a = await tx(ctx, account, "2026-02-01", -50_000, { category_id: sub });
    await createEntity(ctx, "transaction_person", { transaction_id: String(a.id), person_id: anna });
    const b = await tx(ctx, account, "2026-03-01", -30_001, { category_id: food, tax_deduction: "charity" });
    await createEntity(ctx, "transaction_person", { transaction_id: String(b.id), person_id: anna });
    await createEntity(ctx, "transaction_person", { transaction_id: String(b.id), person_id: bo });
    const c = await tx(ctx, account, "2026-04-01", -10_000, { category_id: sub });
    await tx(ctx, account, "2025-12-31", -99_999, { category_id: sub });
    await setTransactionsDeduction(ctx, [String(c.id)], "none");

    const postings = await deductionPostings(archive.db, 2026);
    expect(postings.map((p) => [p.kind, p.source, p.deduction_minor])).toEqual([
      ["union", "category", 50_000],
      ["charity", "transaction", 30_001],
    ]);
    const sum = await deductionSummary(archive.db, 2026);
    const charity = sum.kinds.find((k) => k.kind === "charity")!;
    expect(charity.persons.map((p) => [p.person_name, p.amount_minor])).toEqual([
      ["Anna Eksempel", 15_001],
      ["Bo Eksempel", 15_000],
    ]);
    expect(sum.total_minor).toBe(80_001);
    expect(sum.persons.find((p) => p.person_id === anna)!.amount_minor).toBe(65_001);
  });

  it("takes servicefradrag from work orders, caps it per person, flags a missing invoice and does not count the linked posting twice", async () => {
    const { env, archive, ctx, anna, account } = await setup();
    const cat = String((await createEntity(ctx, "category", { name: "Håndværker", kind: "expense", tax_deduction: "service" })).id);
    const wo = await createEntity(ctx, "work_order", { title: "Vinduespudsning", kind: "service", reported_date: "2026-05-01", completed_date: "2026-05-02", cost_minor: 2_000_000, labour_minor: 1_500_000, tax_deduction: "service", tax_person_id: anna });
    const wo2 = await createEntity(ctx, "work_order", { title: "Havearbejde", kind: "service", reported_date: "2026-06-01", labour_minor: 600_000, tax_deduction: "service", tax_person_id: anna });
    await createEntity(ctx, "work_order", { title: "Varmepumpe", kind: "improvement", reported_date: "2026-07-01", labour_minor: 400_000, tax_deduction: "green" });
    const invoice = await importDocument(env, archive, ctx, await writeTempFile("faktura.pdf", "pdf"), { source: "drop" });
    await linkDocument(ctx, { document_id: String(invoice.document.id), target_type: "work_order", target_id: String(wo.id), role: "invoice" });
    const paid = await tx(ctx, account, "2026-05-10", -2_000_000, { category_id: cat });
    await createEntity(ctx, "transaction_link", { transaction_id: String(paid.id), target_type: "work_order", target_id: String(wo.id) });
    void wo2;

    const s = await serviceDeductions(archive.db, 2026);
    expect(s.orders.map((o) => [o.title, o.has_invoice, o.missing])).toEqual([
      ["Vinduespudsning", true, []],
      ["Havearbejde", false, ["faktura"]],
      ["Varmepumpe", false, ["faktura", "hvem der trækker det fra"]],
    ]);
    const annaService = s.persons.find((p) => p.person_id === anna && p.kind === "service")!;
    expect(annaService).toMatchObject({ labour_minor: 2_100_000, deductible_minor: 1_830_000 });

    const sum = await deductionSummary(archive.db, 2026);
    const service = sum.kinds.find((k) => k.kind === "service")!;
    expect(service.postings_count).toBe(0);
    expect(service.total_minor).toBe(1_830_000);
    expect(sum.kinds.find((k) => k.kind === "green")!.total_minor).toBe(400_000);
  });
});

describe("Skat › kørebog", () => {
  it("computes befordringsfradrag per day above 24 km and the tax-free allowance for business driving", async () => {
    expect(commuteDayDeduction(24, { commute_low: 317, commute_high: 159 })).toBe(0);
    expect(commuteDayDeduction(50, { commute_low: 317, commute_high: 159 })).toBe(26 * 317);
    expect(commuteDayDeduction(150, { commute_low: 317, commute_high: 159 })).toBe(96 * 317 + 30 * 159);

    const { archive, ctx, anna } = await setup();
    const car = String((await createEntity(ctx, "vehicle", { name: "Familiebilen" })).id);
    // Two single trips on the same day are added up before the 24 km limit: 15 + 15 = 30 → 6 km.
    await createEntity(ctx, "mileage_trip", { trip_date: "2026-03-02", person_id: anna, vehicle_id: car, km: 15, purpose: "commute" });
    await createEntity(ctx, "mileage_trip", { trip_date: "2026-03-02", person_id: anna, vehicle_id: car, km: 15, purpose: "commute" });
    await createEntity(ctx, "mileage_trip", { trip_date: "2026-01-05", person_id: anna, km: 60, days: 200, purpose: "commute" });
    await createEntity(ctx, "mileage_trip", { trip_date: "2026-04-01", person_id: anna, km: 100, purpose: "business", allowance_minor: 20_000 });
    await createEntity(ctx, "mileage_trip", { trip_date: "2026-04-02", person_id: anna, km: 40, purpose: "private" });
    const m = await mileageOverview(archive.db, 2026);
    const p = m.persons[0]!;
    expect(p).toMatchObject({ commute_km: 12_030, commute_days: 201, business_km: 100, private_km: 40, allowance_max_minor: 39_400, allowance_received_minor: 20_000 });
    expect(p.commute_deduction_minor).toBe(6 * 317 + 200 * 36 * 317);
    const sum = await deductionSummary(archive.db, 2026);
    expect(sum.kinds.find((k) => k.kind === "commuting")!.total_minor).toBe(p.commute_deduction_minor);
  });
});

describe("Skat › opgørelser", () => {
  it("compares the latest forskudsopgørelse with the årsopgørelse, works out the result and lists years", async () => {
    const { archive, ctx, anna } = await setup();
    await createEntity(ctx, "tax_return", { person_id: anna, tax_year: 2025, kind: "final", taxable_income_minor: 40_000_000, total_tax_minor: 15_000_000, paid_tax_minor: 14_000_000 });
    await createEntity(ctx, "tax_return", { person_id: anna, tax_year: 2026, kind: "preliminary", statement_date: "2025-11-15", deductions_minor: 2_000_000, total_tax_minor: 15_500_000 });
    await createEntity(ctx, "tax_return", { person_id: anna, tax_year: 2026, kind: "preliminary", statement_date: "2026-03-01", deductions_minor: 3_000_000, total_tax_minor: 16_000_000 });
    await createEntity(ctx, "tax_return", { person_id: anna, tax_year: 2026, kind: "final", deductions_minor: 2_500_000, total_tax_minor: 16_200_000, paid_tax_minor: 16_500_000 });
    const [c] = await compareTaxReturns(archive.db, 2026);
    expect(c!.preliminary!.statement_date).toBe("2026-03-01");
    expect(c!.fields.find((f) => f.key === "deductions_minor")).toMatchObject({ preliminary: 3_000_000, final: 2_500_000, diff: -500_000 });
    expect(c!.fields.find((f) => f.key === "result_minor")!.final).toBe(-300_000);
    const hist = await taxYearHistory(archive.db);
    expect(hist.map((h) => [h.tax_year, h.source, h.result_minor])).toEqual([
      [2026, "final", -300_000],
      [2025, "final", 1_000_000],
    ]);
  });

  it("flags a forskudsopgørelse whose deductions are far from what PPM has registered", async () => {
    const { archive, ctx, anna } = await setup();
    await createEntity(ctx, "tax_return", { person_id: anna, tax_year: 2026, kind: "preliminary", deductions_minor: 100_000 });
    await createEntity(ctx, "mileage_trip", { trip_date: "2026-01-05", person_id: anna, km: 80, days: 100, purpose: "commute" });
    // Today is 24.11.2026 (test clock): the registered 56 × 317 × 100 øre is scaled to a whole year.
    const [p] = await preliminaryCheck(archive.db, 2026, "2026-11-24");
    expect(p!.registered_minor).toBe(56 * 317 * 100);
    expect(p!.projected_minor).toBeGreaterThan(p!.registered_minor);
    expect(p!.correct).toBe(true);
    const [past] = await preliminaryCheck(archive.db, 2026, "2027-02-01");
    expect(past!.projected_minor).toBe(past!.registered_minor);
  });
});

describe("Skat › frister", () => {
  it("lists the next deadlines and creates them once as yearly tasks", async () => {
    const d = taxDeadlines("2026-12-19");
    expect(d.map((x) => x.date)).toEqual(["2027-03-15", "2027-05-01", "2027-07-01", "2027-11-15"]);
    const { archive, ctx } = await setup();
    expect(await createTaxDeadlineTasks(ctx)).toBe(4);
    expect(await createTaxDeadlineTasks(ctx)).toBe(0);
    const tasks = await archive.db.select<{ module: string; recurrence_json: string }>("SELECT module, recurrence_json FROM task WHERE system_ref LIKE 'tax.deadline:%'");
    expect(tasks).toHaveLength(4);
    expect(tasks.every((t) => t.module === "finance" && JSON.parse(t.recurrence_json).unit === "year")).toBe(true);
  });
});

describe("Skat › bolig, værdipapirer og udlejning", () => {
  it("shows valuations with change, improvements from work orders and the cost basis", async () => {
    const { archive, ctx } = await setup();
    const house = String((await createEntity(ctx, "property", { name: "Huset", kind: "house", purchase_price_minor: 200_000_000, purchase_date: "2015-06-01" })).id);
    const roof = String((await createEntity(ctx, "building_part", { property_id: house, name: "Tag" })).id);
    await createEntity(ctx, "property_valuation", { property_id: house, valuation_year: 2024, property_value_minor: 250_000_000 });
    await createEntity(ctx, "property_valuation", { property_id: house, valuation_year: 2026, property_value_minor: 275_000_000, land_value_minor: 60_000_000 });
    await createEntity(ctx, "work_order", { title: "Nyt tag", kind: "improvement", target_type: "building_part", target_id: roof, reported_date: "2023-05-01", cost_minor: 15_000_000 });
    await createEntity(ctx, "work_order", { title: "Tilbygning", kind: "improvement", target_type: "property", target_id: house, reported_date: "2024-05-01", cost_minor: 35_000_000 });
    await createEntity(ctx, "work_order", { title: "Reparation", kind: "repair", target_type: "property", target_id: house, reported_date: "2024-05-01", cost_minor: 1_000_000 });
    const [p] = await propertyTaxOverview(archive.db);
    expect(p!.valuations.map((v) => [v.valuation_year, v.property_value_change_pct])).toEqual([
      [2026, 10],
      [2024, null],
    ]);
    expect(p!.improvements_total_minor).toBe(50_000_000);
    expect(p!.cost_basis_minor).toBe(250_000_000);
  });

  it("works out the return per year and estimates the aktiesparekonto tax", async () => {
    const { archive, ctx, anna } = await setup();
    const ask = String((await createEntity(ctx, "investment_account", { name: "Aktiesparekonto", kind: "share_savings", person_id: anna })).id);
    await createEntity(ctx, "investment_year", { account_id: ask, tax_year: 2026, value_start_minor: 10_000_000, value_end_minor: 13_000_000, deposits_minor: 2_000_000 });
    const [a] = await investmentOverview(archive.db);
    expect(a!.years[0]).toMatchObject({ return_minor: 1_000_000, return_pct: 8.3, estimated_tax_minor: 170_000 });
    expect(a!.latest_value_minor).toBe(13_000_000);
    const [k] = await investmentYearSummary(archive.db, 2026);
    expect(k).toMatchObject({ kind: "share_savings", return_minor: 1_000_000, estimated_tax_minor: 170_000 });
  });

  it("sums rental income and expenses per year and exports the year report to Excel", async () => {
    const { archive, ctx } = await setup();
    const r = String((await createEntity(ctx, "rental", { name: "Værelse til studerende", kind: "room" })).id);
    await createEntity(ctx, "rental_entry", { rental_id: r, entry_date: "2026-02-01", kind: "income", amount_minor: 400_000, text: "Husleje februar" });
    await createEntity(ctx, "rental_entry", { rental_id: r, entry_date: "2026-02-10", kind: "expense", amount_minor: 50_000, text: "Ny madras" });
    await createEntity(ctx, "rental_entry", { rental_id: r, entry_date: "2025-12-01", kind: "income", amount_minor: 400_000, text: "Husleje december" });
    const [x] = await rentalOverview(archive.db, 2026);
    expect(x).toMatchObject({ income_minor: 400_000, expense_minor: 50_000, net_minor: 350_000 });

    const report = await taxYearReport(archive.db, 2026, "2026-12-19");
    expect(report.rentals).toHaveLength(1);
    const files = unzipSync(taxYearXlsx(report));
    const book = strFromU8(files["xl/workbook.xml"]!);
    for (const name of ["Opgørelser", "Fradrag", "Servicefradrag", "Kørebog", "Bolig", "Værdipapirer", "Udlejning"]) expect(book).toContain(name);
  });
});
