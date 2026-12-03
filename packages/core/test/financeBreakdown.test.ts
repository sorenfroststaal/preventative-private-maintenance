import { describe, expect, it } from "vitest";
import { createEntity, createUser, flowBreakdown, flowCategoryIds, UNCATEGORISED_LABEL } from "../src";
import { ctxFor, newArchive } from "./helpers";

async function setup() {
  const { env, archive } = await newArchive();
  const { user } = await createUser(ctxFor(env, archive), { name: "Anna", isAdmin: true });
  const ctx = ctxFor(env, archive, String(user.id));
  const a1 = String((await createEntity(ctx, "account", { name: "Lønkonto" })).id);
  const a2 = String((await createEntity(ctx, "account", { name: "Budgetkonto" })).id);
  const cat = async (name: string, kind: "expense" | "income" | "transfer", parent_id?: string) => String((await createEntity(ctx, "category", { name, kind, ...(parent_id ? { parent_id } : {}) })).id);
  const home = await cat("Boligudgifter", "expense");
  const power = await cat("Strøm", "expense", home);
  const water = await cat("Vandregning", "expense", home);
  const fun = await cat("Hobbyer", "expense");
  const salary = await cat("Lønindtægt", "income");
  const transfer = await cat("Til opsparing", "transfer");
  let n = 0;
  const tx = async (account: string, date: string, amount: number, categoryId: string | null) => {
    n++;
    await archive.db.execute(
      "INSERT INTO bank_transaction (id, account_id, booking_date, text, amount_minor, category_id, dedupe_hash) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [`t${n}`, account, date, `Postering ${n}`, amount, categoryId, `h${n}`],
    );
  };
  await tx(a1, "2026-06-01", 2350000, salary);
  await tx(a1, "2026-06-03", -60000, power);
  await tx(a1, "2026-06-04", -40000, water);
  await tx(a2, "2026-06-05", -200000, home);
  await tx(a1, "2026-06-06", 10000, power); // refund lowers the expense
  await tx(a1, "2026-06-07", -15000, fun);
  await tx(a1, "2026-06-08", -5000, null); // uncategorised: counts by sign
  await tx(a1, "2026-06-09", 3000, null);
  await tx(a1, "2026-06-10", -500000, transfer); // left out
  await tx(a1, "2026-05-28", -99999, fun); // outside June
  return { db: archive.db, a1, a2, home, power, water, fun, salary };
}

describe("expense and income breakdown (detail view of a month)", () => {
  it("lists a period's expenses and income and groups them by main and subcategory", async () => {
    const { db, home, power, water, fun, salary } = await setup();
    const b = await flowBreakdown(db, { from: "2026-06-01", to: "2026-06-30" });

    expect(b.transfers).toBe(1);
    expect(b.transactions.map((t) => t.booking_date)).toEqual(["2026-06-09", "2026-06-08", "2026-06-07", "2026-06-06", "2026-06-05", "2026-06-04", "2026-06-03", "2026-06-01"]);
    expect(b.expense).toMatchObject({ total_minor: 60000 + 40000 + 200000 - 10000 + 15000 + 5000, count: 6 });
    expect(b.income).toMatchObject({ total_minor: 2350000 + 3000, count: 2 });

    // Main category with its subcategories, largest first; "Uden kategori" last.
    const [top, second, none] = b.expense.categories;
    expect(top).toMatchObject({ id: home, name: "Boligudgifter", total_minor: 290000, count: 4 });
    expect(top!.children.map((c) => [c.id, c.total_minor, c.count])).toEqual([
      [power, 50000, 2],
      [water, 40000, 1],
    ]);
    expect(second).toMatchObject({ id: fun, total_minor: 15000, count: 1 });
    expect(none).toMatchObject({ id: null, name: UNCATEGORISED_LABEL, total_minor: 5000, count: 1 });
    expect(b.income.categories.map((c) => [c.id, c.total_minor])).toEqual([
      [salary, 2350000],
      [null, 3000],
    ]);

    // The list keeps the path and the value for its side.
    const refund = b.transactions.find((t) => t.booking_date === "2026-06-06")!;
    expect(refund).toMatchObject({ kind: "expense", amount_minor: 10000, value_minor: -10000, category_path: "Boligudgifter › Strøm" });
    expect(flowCategoryIds(top!)).toEqual(new Set([home, power, water]));
  });

  it("all periods and the account filter", async () => {
    const { db, a2 } = await setup();
    const all = await flowBreakdown(db);
    expect(all.expense.count).toBe(7);
    const one = await flowBreakdown(db, { from: "2026-06-01", to: "2026-06-30", accountIds: [a2] });
    expect(one.transactions.map((t) => t.value_minor)).toEqual([200000]);
    expect(one.income.count).toBe(0);
  });
});
