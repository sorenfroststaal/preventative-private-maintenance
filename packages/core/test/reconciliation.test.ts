import { describe, expect, it } from "vitest";
import {
  createEntity,
  listTransactions,
  reconcilePeriod,
  reconciledMonths,
  setTransactionCounterparty,
  unreconcilePeriod,
  updateEntity,
  ValidationError,
} from "../src";
import { ctxFor, newArchive } from "./helpers";

async function setup() {
  const { env, archive } = await newArchive();
  const ctx = ctxFor(env, archive);
  const acc = String((await createEntity(ctx, "account", { name: "Budget" })).id);
  const cats = Object.fromEntries((await archive.db.select<{ id: string; name: string }>("SELECT id, name FROM category")).map((c) => [c.name, c.id]));
  const shop = String((await createEntity(ctx, "contact", { name: "Købmand A/S", kind: "shop" })).id);
  const tx = async (date: string, text: string, amount: number, category?: string) =>
    String((await createEntity(ctx, "bank_transaction", { account_id: acc, booking_date: date, text, amount_minor: amount, category_id: category ?? null, dedupe_hash: `${date}${text}` })).id);
  return { archive, ctx, cats, shop, tx };
}

describe("reconciliation (afstemning)", () => {
  it("freezes a month's totals per category and per debtor/creditor and hides its rows from the list", async () => {
    const { archive, ctx, cats, shop, tx } = await setup();
    const a = await tx("2026-10-03", "Købmand 1", -10000, cats["Transport"]);
    await tx("2026-10-04", "Købmand 2", -5000, cats["Transport"]);
    await tx("2026-10-05", "Løn", 300000);
    await tx("2026-11-01", "Åben", -100);
    await setTransactionCounterparty(ctx, a, "creditor", { kind: "contact", id: shop });

    expect(await reconcilePeriod(ctx, "2026-10")).toEqual(["2026-10"]);
    const [oct] = await reconciledMonths(archive.db);
    expect(oct).toMatchObject({ month: "2026-10", count: 3, total_minor: 285000, income_minor: 300000, expense_minor: -15000, changed: false });
    expect(oct!.categories).toEqual([
      { category_id: cats["Transport"], name: "Transport", amount_minor: -15000, count: 2 },
      { category_id: null, name: "Uden kategori", amount_minor: 300000, count: 1 },
    ]);
    expect(oct!.parties).toEqual([
      { role: "creditor", name: "Købmand A/S", amount_minor: -10000, count: 1 },
      { role: "creditor", name: "Ukendt", amount_minor: -5000, count: 1 },
      { role: "debtor", name: "Ukendt", amount_minor: 300000, count: 1 },
    ]);

    const months = (await reconciledMonths(archive.db)).map((m) => m.month);
    expect((await listTransactions(archive.db, { excludeMonths: months, limit: 1 })).map((t) => t.text)).toEqual(["Åben"]);
    expect(await reconciledMonths(archive.db, { from: "2026-11-01", to: "2026-11-30" })).toEqual([]);
  });

  it("marks a month changed when its transactions change after reconciling, and reconciles again", async () => {
    const { archive, ctx, tx } = await setup();
    const id = await tx("2026-09-10", "Husleje", -800000);
    await reconcilePeriod(ctx, "2026-09");
    await updateEntity(ctx, "bank_transaction", id, { amount_minor: -810000 });
    expect((await reconciledMonths(archive.db))[0]!.changed).toBe(true);
    await reconcilePeriod(ctx, "2026-09");
    expect((await reconciledMonths(archive.db))[0]).toMatchObject({ changed: false, total_minor: -810000 });
  });

  it("a year reconciles every month with transactions, and can be opened again", async () => {
    const { archive, ctx, tx } = await setup();
    await tx("2025-01-15", "Jan", -100);
    await tx("2025-06-15", "Jun", -200);
    expect(await reconcilePeriod(ctx, "2025")).toEqual(["2025-01", "2025-06"]);
    expect(await unreconcilePeriod(ctx, "2025-06")).toEqual(["2025-06"]);
    expect((await reconciledMonths(archive.db)).map((m) => m.month)).toEqual(["2025-01"]);
    expect(await unreconcilePeriod(ctx, "2025")).toEqual(["2025-01"]);
    expect(await reconciledMonths(archive.db)).toEqual([]);
    await expect(reconcilePeriod(ctx, "2025-13")).rejects.toBeInstanceOf(ValidationError);
  });
});
