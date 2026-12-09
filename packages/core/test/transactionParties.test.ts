import { describe, expect, it } from "vitest";
import {
  archiveEntity,
  createEntity,
  createUser,
  flowBreakdown,
  listTransactions,
  NO_PARTY,
  parseTimelineLayout,
  partiesLabel,
  partyOptions,
  setTransactionItem,
  setTransactionParties,
  setTransactionsItem,
  itemTransactions,
  setTransactionsParties,
  timelineData,
  transactionItemOptions,
  transactionItems,
  vehicleCostsByYear,
  transactionParties,
  ValidationError,
} from "../src";
import { ctxFor, newArchive } from "./helpers";

const T = (id: string) => `00000000-0000-4000-8000-00000000000${id.slice(1)}`;
const back = (id: unknown) => `t${String(id).slice(-1)}`;

async function setup() {
  const { env, archive } = await newArchive();
  const { user } = await createUser(ctxFor(env, archive), { name: "Anna", isAdmin: true });
  const ctx = ctxFor(env, archive, String(user.id));
  const home = String((await createEntity(ctx, "household", { name: "Hjemmet" })).id);
  const anna = String((await createEntity(ctx, "person", { name: "Anna", household_id: home })).id);
  const bo = String((await createEntity(ctx, "person", { name: "Bo", household_id: home })).id);
  const grandma = String((await createEntity(ctx, "person", { name: "Farmor", household: 0 })).id);
  const account = String((await createEntity(ctx, "account", { name: "Lønkonto" })).id);
  const food = String((await createEntity(ctx, "category", { name: "Dagligvarer", kind: "expense" })).id);
  // Transaction ids must be UUIDs; t1 … t5 are mapped to fixed ones.
  const ins = (id: string, date: string, amount: number, categoryId: string | null = null) =>
    archive.db.execute("INSERT INTO bank_transaction (id, account_id, booking_date, text, amount_minor, category_id, dedupe_hash) VALUES (?, ?, ?, ?, ?, ?, ?)", [
      T(id),
      account,
      date,
      `Postering ${id}`,
      amount,
      categoryId,
      `h-${id}`,
    ]);
  await ins("t1", "2026-10-03", -50000, food); // household
  await ins("t2", "2026-10-10", -20000); // Anna
  await ins("t3", "2026-11-05", -30000); // Anna and Bo
  await ins("t4", "2026-11-06", 100000); // Bo (income)
  await ins("t5", "2026-11-07", -7000); // nobody
  return { archive, ctx, userId: String(user.id), home, anna, bo, grandma, account, food };
}

describe("persons and household on transactions (migration 0025)", () => {
  it("sets and replaces persons and household, with audit", async () => {
    const { archive, ctx, home, anna, bo, grandma } = await setup();
    await setTransactionParties(ctx, T("t1"), { personIds: [], householdId: home });
    await setTransactionParties(ctx, T("t3"), { personIds: [bo, anna], householdId: null });
    // Persons outside the household may be chosen too.
    await setTransactionParties(ctx, T("t5"), { personIds: [grandma], householdId: null });

    let map = await transactionParties(archive.db);
    expect(map.get(T("t1"))).toEqual({ persons: [], household: { id: home, name: "Hjemmet" } });
    expect(partiesLabel(map.get(T("t3")))).toBe("Anna, Bo");
    expect(partiesLabel(map.get(T("t5")))).toBe("Farmor");
    expect(map.has(T("t2"))).toBe(false);

    // Replacing: Bo removed, household added.
    await setTransactionParties(ctx, T("t3"), { personIds: [anna], householdId: home });
    await setTransactionParties(ctx, T("t5"), { personIds: [], householdId: null });
    map = await transactionParties(archive.db, [T("t3"), T("t5")]);
    expect(partiesLabel(map.get(T("t3")))).toBe("Hjemmet, Anna");
    expect(map.has(T("t5"))).toBe(false);

    const audit = await archive.db.select<{ entity_type: string; action: string }>(
      "SELECT entity_type, action FROM audit_log WHERE entity_type IN ('transaction_person', 'bank_transaction') ORDER BY rowid",
    );
    expect(audit.filter((a) => a.entity_type === "transaction_person").map((a) => a.action)).toEqual(["create", "create", "create", "delete", "delete"]);
    expect(audit.filter((a) => a.entity_type === "bank_transaction").length).toBe(2);
  });

  it("refuses archived or unknown persons and households", async () => {
    const { ctx, anna, home } = await setup();
    await archiveEntity(ctx, "person", anna);
    await expect(setTransactionParties(ctx, T("t2"), { personIds: [anna], householdId: null })).rejects.toBeInstanceOf(ValidationError);
    await expect(setTransactionParties(ctx, T("t2"), { personIds: ["nope"], householdId: null })).rejects.toBeInstanceOf(ValidationError);
    await archiveEntity(ctx, "household", home);
    await expect(setTransactionParties(ctx, T("t2"), { personIds: [], householdId: home })).rejects.toBeInstanceOf(ValidationError);
    await expect(setTransactionParties(ctx, "00000000-0000-4000-8000-0000000000ff", { personIds: [], householdId: null })).rejects.toBeInstanceOf(ValidationError);
  });

  it("filters the list, the period detail and the timeline on persons and household", async () => {
    const { archive, ctx, userId, home, anna, bo } = await setup();
    await setTransactionParties(ctx, T("t1"), { personIds: [], householdId: home });
    await setTransactionParties(ctx, T("t2"), { personIds: [anna], householdId: null });
    await setTransactionParties(ctx, T("t3"), { personIds: [anna, bo], householdId: null });
    await setTransactionParties(ctx, T("t4"), { personIds: [bo], householdId: null });

    const ids = async (parties: string[]) => (await listTransactions(archive.db, { parties })).map((t) => back(t.id)).sort();
    expect(await ids([anna])).toEqual(["t2", "t3"]);
    expect(await ids([home])).toEqual(["t1"]);
    expect(await ids([home, bo])).toEqual(["t1", "t3", "t4"]);
    expect(await ids([NO_PARTY])).toEqual(["t5"]);
    expect(await ids([])).toEqual(["t1", "t2", "t3", "t4", "t5"]);

    const b = await flowBreakdown(archive.db, { from: "2026-11-01", to: "2026-11-30", partyIds: [bo] });
    expect(b.expense.total_minor).toBe(30000);
    expect(b.income.total_minor).toBe(100000);

    const series = [
      { id: "e", source: "finance.expense", display: "bar" },
      { id: "i", source: "finance.income", display: "bar" },
    ];
    const run = (partyIds: string[]) =>
      timelineData(archive.db, parseTimelineLayout({ id: "l", name: "T", range: { kind: "custom", from: "2026-10-01", to: "2026-11-30" }, series, filters: { partyIds } }), {
        today: "2026-11-24",
        userId,
      });
    const ann = await run([anna]);
    expect(ann.series.find((s) => s.id === "e")!.values).toEqual([20000, 30000]);
    const hh = await run([home]);
    expect(hh.series.find((s) => s.id === "e")!.values).toEqual([50000, 0]);
    const all = await run([]);
    expect(all.series.find((s) => s.id === "e")!.values).toEqual([70000, 37000]);
    expect(all.series.find((s) => s.id === "i")!.values).toEqual([0, 100000]);
  });

  it("offers households, then household members, then others, then none", async () => {
    const { archive, home, bo, grandma } = await setup();
    const o = (await partyOptions(archive.db)).map((x) => x.id);
    // The app user's own person is a household member too.
    expect(o[0]).toBe(home);
    expect(o.indexOf(bo)).toBeLessThan(o.indexOf(grandma));
    expect(o.slice(-2)).toEqual([grandma, NO_PARTY]);
    const opts = await partyOptions(archive.db);
    expect(opts[0]!.label).toBe("Husstand: Hjemmet");
  });
});

describe("item, component or car on a transaction", () => {
  it("links one item or component and replaces it, leaving work order links alone", async () => {
    const { archive, ctx } = await setup();
    const printer = String((await createEntity(ctx, "item", { name: "Printer" })).id);
    const hotend = String((await createEntity(ctx, "item", { name: "Hotend", parent_item_id: printer, component_role: "part" })).id);
    const wo = String((await createEntity(ctx, "work_order", { title: "Service", kind: "repair", status: "registered", reported_date: "2026-01-01" })).id);
    await createEntity(ctx, "transaction_link", { transaction_id: T("t2"), target_type: "work_order", target_id: wo });

    await setTransactionItem(ctx, T("t2"), hotend);
    expect((await transactionItems(archive.db)).get(T("t2"))).toEqual([{ type: "item", id: hotend, label: "Printer › Hotend" }]);

    await setTransactionItem(ctx, T("t2"), printer);
    expect((await transactionItems(archive.db)).get(T("t2"))).toEqual([{ type: "item", id: printer, label: "Printer" }]);

    await setTransactionItem(ctx, T("t2"), null);
    expect((await transactionItems(archive.db)).has(T("t2"))).toBe(false);
    const rest = await archive.db.select<{ target_type: string }>("SELECT target_type FROM transaction_link WHERE transaction_id = ?", [T("t2")]);
    expect(rest).toEqual([{ target_type: "work_order" }]);

    await archiveEntity(ctx, "item", hotend);
    await expect(setTransactionItem(ctx, T("t2"), hotend)).rejects.toBeInstanceOf(ValidationError);
  });

  it("books a cost on a car, which then counts in the car's costs, and swaps it for an item", async () => {
    const { archive, ctx } = await setup();
    const printer = String((await createEntity(ctx, "item", { name: "Printer" })).id);
    const car = String((await createEntity(ctx, "vehicle", { name: "Familiebil" })).id);

    const opts = await transactionItemOptions(archive.db);
    expect(opts.map((o) => o.label)).toEqual(["Printer", "Bil: Familiebil"]);
    expect(opts[1]).toEqual({ type: "vehicle", id: car, label: "Bil: Familiebil" });
    expect((await transactionItemOptions(archive.db, { vehicles: false })).map((o) => o.label)).toEqual(["Printer"]);

    await setTransactionItem(ctx, T("t2"), car, "vehicle");
    expect((await transactionItems(archive.db)).get(T("t2"))).toEqual([{ type: "vehicle", id: car, label: "Bil: Familiebil" }]);
    const costs = await vehicleCostsByYear(archive.db, car);
    expect(costs.reduce((s, y) => s + Math.abs(y.transactions_minor), 0)).toBeGreaterThan(0);

    await setTransactionItem(ctx, T("t2"), printer);
    expect((await transactionItems(archive.db)).get(T("t2"))).toEqual([{ type: "item", id: printer, label: "Printer" }]);

    await archiveEntity(ctx, "vehicle", car);
    expect((await transactionItemOptions(archive.db)).map((o) => o.label)).toEqual(["Printer"]);
    await expect(setTransactionItem(ctx, T("t2"), car, "vehicle")).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("persons and component on several transactions at once (ønske 09.12.2026)", () => {
  it("sets the same persons and household on all chosen transactions", async () => {
    const { archive, ctx, home, anna, bo } = await setup();
    await setTransactionParties(ctx, T("t3"), { personIds: [bo], householdId: null });
    expect(
      await setTransactionsParties(ctx, [T("t2"), T("t3"), T("t2")], {
        personIds: [anna],
        householdId: home,
      }),
    ).toBe(2);
    let parties = await transactionParties(archive.db);
    for (const id of ["t2", "t3"]) {
      expect(parties.get(T(id))!.persons.map((p) => p.id)).toEqual([anna]);
      expect(parties.get(T(id))!.household?.id).toBe(home);
    }
    expect(parties.get(T("t4"))).toBeUndefined();
    await setTransactionsParties(ctx, [T("t2"), T("t3")], { personIds: [], householdId: null });
    parties = await transactionParties(archive.db);
    expect(partiesLabel(parties.get(T("t2")))).toBe("");
    expect(partiesLabel(parties.get(T("t3")))).toBe("");
  });

  it("links the same component to all chosen transactions and can remove it again", async () => {
    const { archive, ctx } = await setup();
    const printer = String((await createEntity(ctx, "item", { name: "Printer" })).id);
    expect(await setTransactionsItem(ctx, [T("t1"), T("t2")], printer)).toBe(2);
    let items = await transactionItems(archive.db);
    expect(items.get(T("t1"))!.map((i) => i.label)).toEqual(["Printer"]);
    expect(items.get(T("t2"))!.map((i) => i.label)).toEqual(["Printer"]);
    await setTransactionsItem(ctx, [T("t1"), T("t2")], null);
    items = await transactionItems(archive.db);
    expect(items.get(T("t1"))).toBeUndefined();
    expect(items.get(T("t2"))).toBeUndefined();
  });
});

describe("the Posteringer tab of an item (ønske 09.12.2026)", () => {
  it("lists the transactions chosen on the item or on its components, newest first", async () => {
    const { ctx, archive } = await setup();
    const printer = String((await createEntity(ctx, "item", { name: "Printer" })).id);
    const hotend = String((await createEntity(ctx, "item", { name: "Dyse", parent_item_id: printer, component_role: "part" })).id);
    const other = String((await createEntity(ctx, "item", { name: "Lampe" })).id);
    await setTransactionsItem(ctx, [T("t1")], printer);
    await setTransactionsItem(ctx, [T("t3")], hotend);
    await setTransactionsItem(ctx, [T("t2")], other);
    const list = await itemTransactions(archive.db, printer);
    expect(list.map((r) => [back(r.id), r.component_label])).toEqual([
      ["t3", "Printer › Dyse"],
      ["t1", null],
    ]);
    expect(list[1]).toMatchObject({ amount_minor: -50000, account_name: "Lønkonto", category_name: "Dagligvarer" });
    expect((await itemTransactions(archive.db, hotend)).map((r) => [back(r.id), r.component_label])).toEqual([["t3", null]]);
    // Removing the component from the transaction removes it from the tab.
    await setTransactionsItem(ctx, [T("t3")], null);
    expect((await itemTransactions(archive.db, printer)).map((r) => back(r.id))).toEqual(["t1"]);
  });
});
