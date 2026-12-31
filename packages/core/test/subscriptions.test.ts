import { describe, expect, it } from "vitest";
import { join } from "node:path";
import {
  budgetForSubscriptions,
  budgetVsActual,
  consumeComponent,
  createEntity,
  createRecurringFromCandidate,
  crisisPlan,
  detectRecurringCandidates,
  getSchemaVersion,
  guessSubscriptionType,
  linkPayments,
  listTasksWithOpen,
  markAsSubscription,
  migrate,
  paymentCandidates,
  recurringPayments,
  recurringSummary,
  renameTextListValue,
  subscriptionOverview,
  subscriptionSuggestions,
  textListValues,
  unlinkPayment,
  updateEntity,
  createUser,
  type Ctx,
} from "../src";
import { migrations } from "../src/db/migrations.generated";
import { ctxFor, newArchive, tempDir, testEnv } from "./helpers";

const TODAY = "2026-11-24";

async function setup() {
  const { env, archive } = await newArchive();
  const ctx = ctxFor(env, archive);
  const account = String((await createEntity(ctx, "account", { name: "Budgetkonto" })).id);
  const parent = String((await createEntity(ctx, "category", { name: "Fornøjelser", kind: "expense" })).id);
  const category = String((await createEntity(ctx, "category", { name: "Digitalt", kind: "expense", parent_id: parent })).id);
  let n = 0;
  const tx = async (date: string, text: string, minor: number) =>
    String((await createEntity(ctx, "bank_transaction", { account_id: account, booking_date: date, text, amount_minor: minor, category_id: category, dedupe_hash: `s${n++}` })).id);
  return { ctx, db: archive.db, parent, category, tx };
}
const sub = (ctx: Ctx, name: string, extra: Record<string, unknown> = {}) =>
  createEntity(ctx, "recurring_expense", { name, amount_minor: 10_000, period: "month", subscription_type: "Streaming", ...extra }).then((r) => String(r.id));

describe("migration 0041 – subscriptions and rating", () => {
  it("keeps fixed expenses and items, unrated and without a type, and refuses a rating outside 1–5", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v40.sqlite"));
    const now = () => env.clock.nowIso();
    await migrate(db, now, migrations.filter((m) => m.version <= 40));
    await db.execute("INSERT INTO recurring_expense (id, name, amount_minor, period) VALUES ('r1', 'Husleje', 1, 'month')");
    await db.execute("INSERT INTO item (id, name, created_at, updated_at) VALUES ('i1', 'Printer', 'x', 'x')");
    await migrate(db, now, migrations.filter((m) => m.version <= 41));
    expect(await getSchemaVersion(db)).toBe(41);
    expect(await db.select("SELECT name, subscription_type FROM recurring_expense")).toEqual([{ name: "Husleje", subscription_type: null }]);
    expect(await db.select("SELECT quality, condition, rating_note FROM item")).toEqual([{ quality: null, condition: null, rating_note: null }]);
    await expect(db.execute("UPDATE item SET quality = 6")).rejects.toThrow();
    await expect(db.execute("UPDATE item SET condition = 0")).rejects.toThrow();
  });
});

describe("Abonnementer (schemaVersion 41)", () => {
  it("sums active subscriptions per type; ordinary and ended expenses are left out, and all count as fixed expenses", async () => {
    const { ctx, db } = await setup();
    await sub(ctx, "Film A");
    await sub(ctx, "Film B", { amount_minor: 120_000, period: "year", priority: 1 });
    await sub(ctx, "Bøger", { subscription_type: "Lydbøger og e-bøger", amount_minor: 5_000 });
    await sub(ctx, "Gammel", { end_date: "2026-01-01" });
    await sub(ctx, "Husleje", { subscription_type: null, amount_minor: 900_000 });
    const o = await subscriptionOverview(db, { today: TODAY });
    expect(o.items.map((i) => i.name)).toEqual(["Bøger", "Film A", "Film B", "Gammel"]);
    expect(o).toMatchObject({ active: 3, monthly_minor: 25_000, optional_minor: 10_000, no_category: ["Bøger", "Film A", "Film B"] });
    expect(o.by_type).toEqual([
      { type: "Streaming", count: 2, monthly_minor: 20_000 },
      { type: "Lydbøger og e-bøger", count: 1, monthly_minor: 5_000 },
    ]);
    expect((await recurringSummary(db, { today: TODAY })).monthly_total_minor).toBe(925_000);
  });

  it("finds payments by name, then by the linked text; a transaction can pay only one expense", async () => {
    const { ctx, db, tx } = await setup();
    const id = await sub(ctx, "Netflix");
    const other = await sub(ctx, "Andet");
    const a = await tx("2026-09-03", "Netflix.com 1111", -9_900);
    const b = await tx("2026-10-03", "Netflix.com 2222", -10_000);
    const odd = await tx("2026-11-03", "PAYPAL *STREAM 100%", -10_000);
    await tx("2026-11-04", "Netto 33", -5_000);
    await tx("2026-11-05", "Netflix.com refusion", 9_900);
    expect((await paymentCandidates(db, id)).map((t) => t.id)).toEqual([b, a]);
    await linkPayments(ctx, id, [a, b]);
    expect(await paymentCandidates(db, id)).toEqual([]);
    expect((await paymentCandidates(db, id, { text: "stream 100%" })).map((t) => t.id)).toEqual([odd]);
    expect(await paymentCandidates(db, id, { text: "%zz" })).toEqual([]);
    await expect(linkPayments(ctx, other, [odd, a])).rejects.toThrow(/allerede koblet/);
    expect(await recurringPayments(db, other)).toEqual([]);
    const row = (await subscriptionOverview(db, { today: TODAY })).items.find((i) => i.id === id)!;
    expect(row).toMatchObject({ payments: 2, last_date: "2026-10-03", last_minor: 10_000, paid_12m_minor: 19_900 });
    await unlinkPayment(ctx, id, b);
    expect((await paymentCandidates(db, id)).map((t) => t.id)).toEqual([b]);
  });

  it("compares with the budget of the category, raises it to cover the fixed expenses, and shows a parent's budget as such", async () => {
    const { ctx, db, parent, category, tx } = await setup();
    await sub(ctx, "Film", { category_id: category });
    await sub(ctx, "Fitness", { category_id: category, subscription_type: null, amount_minor: 20_000 });
    await tx("2026-11-03", "Film", -10_000);
    const budgetRow = async () => (await subscriptionOverview(db, { today: TODAY })).budget[0]!;
    expect(await budgetRow()).toMatchObject({ name: "Fornøjelser › Digitalt", subscriptions_minor: 10_000, fixed_minor: 30_000, budget_minor: null, actual_minor: 10_000, suggested_minor: 30_000 });
    const budget = String((await createEntity(ctx, "budget", { year: 2026, name: "Familiebudget" })).id);
    await createEntity(ctx, "budget_line", { budget_id: budget, category_id: parent, amount_minor: 50_000 });
    expect(await budgetRow()).toMatchObject({ budget_minor: 50_000, budget_from: "Fornøjelser", actual_minor: 10_000, suggested_minor: null });
    // A line for November alone counts too: the whole-year line is only raised by what is missing.
    await createEntity(ctx, "budget_line", { budget_id: budget, category_id: category, amount_minor: 5_000 });
    await createEntity(ctx, "budget_line", { budget_id: budget, category_id: category, month: 11, amount_minor: 4_000 });
    expect(await budgetForSubscriptions(ctx, category)).toBe(26_000);
    expect(await budgetRow()).toMatchObject({ budget_minor: 30_000, budget_from: null, suggested_minor: null });
    expect((await budgetVsActual(db, budget)).find((r) => r.category_id === category)!.budget[10]).toBe(30_000);
    await expect(budgetForSubscriptions(ctx, category)).rejects.toThrow(/dækker allerede/);
  });

  it("creates the year's budget when there is none", async () => {
    const { ctx, db, category } = await setup();
    await sub(ctx, "Film", { category_id: category });
    await budgetForSubscriptions(ctx, category);
    expect(await db.select("SELECT b.year, l.amount_minor FROM budget b JOIN budget_line l ON l.budget_id = b.id")).toEqual([{ year: 2026, amount_minor: 10_000 }]);
  });

  it("suggests known services among fixed expenses and creates one from the transactions with its payments", async () => {
    const { ctx, db, tx } = await setup();
    const spotify = await sub(ctx, "Spotify Family", { subscription_type: null });
    await sub(ctx, "Husleje", { subscription_type: null });
    expect(await subscriptionSuggestions(db, { today: TODAY })).toMatchObject([{ id: spotify, type: "Musik" }]);
    await markAsSubscription(ctx, spotify, "Musik");
    expect(await subscriptionSuggestions(db, { today: TODAY })).toEqual([]);
    for (const m of ["08", "09", "10", "11"]) await tx(`2026-${m}-05`, `MOFIBO ${m}`, -12_900);
    const [c] = await detectRecurringCandidates(db, { today: TODAY });
    await createRecurringFromCandidate(ctx, c!, { subscription_type: guessSubscriptionType(c!.name) });
    const row = (await subscriptionOverview(db, { today: TODAY })).items.find((i) => i.name === "Mofibo")!;
    expect(row).toMatchObject({ subscription_type: "Lydbøger og e-bøger", payments: 4 });
  });

  it("knows services by whole words", () => {
    expect(guessSubscriptionType("Disney+")).toBe("Streaming");
    expect(guessSubscriptionType("TV2 Play")).toBe("Streaming");
    expect(guessSubscriptionType("BACKBLAZE.COM")).toBe("Backup");
    expect(guessSubscriptionType("Dropbox*AB12")).toBe("Cloud-lager");
    expect(guessSubscriptionType("Ejendomsskat")).toBeNull();
    expect(guessSubscriptionType("Avisen Danmarksgade 4")).toBeNull();
  });

  it("a trial ending gives a task, and the type list can be renamed", async () => {
    const { ctx, db } = await setup();
    const id = await sub(ctx, "Film", { trial_until: "2026-12-10" });
    expect((await listTasksWithOpen(db)).filter((t) => t.task_type === "Prøveperiode slutter")).toMatchObject([{ title: "Prøveperiode slutter: Film", due_date: "2026-12-10" }]);
    await renameTextListValue(ctx, "subscription_type", "Streaming", "Film og serier");
    expect((await subscriptionOverview(db, { today: TODAY })).items[0]!.subscription_type).toBe("Film og serier");
    expect((await textListValues(db, "subscription_type")).map((v) => v.value)).toContain("Backup");
    await updateEntity(ctx, "recurring_expense", id, { trial_until: null });
    expect((await listTasksWithOpen(db)).filter((t) => t.task_type === "Prøveperiode slutter")).toEqual([]);
  });
});

describe("Kvalitet og stand (schemaVersion 41)", () => {
  it("accepts 1–5 or nothing, and a used part keeps the rating", async () => {
    const { ctx, db } = await setup();
    const printer = String((await createEntity(ctx, "item", { name: "Printer" })).id);
    const part = String((await createEntity(ctx, "item", { name: "Dyse", parent_item_id: printer, component_role: "spare_part", quantity: 2, quality: 4, condition: 5, rating_note: "Original" })).id);
    for (const bad of [0, 6, 2.5]) await expect(updateEntity(ctx, "item", part, { quality: bad })).rejects.toThrow();
    await consumeComponent(ctx, part, { quantity: 1 });
    expect(await db.select("SELECT quality, condition, rating_note FROM item WHERE name = 'Dyse'")).toEqual(Array(2).fill({ quality: 4, condition: 5, rating_note: "Original" }));
    expect(await updateEntity(ctx, "item", part, { quality: null })).toMatchObject({ quality: null, condition: 5 });
  });
});

describe("Kontakter i kriseplanen", () => {
  it("a contact carries its own number and links apart from the number shown", async () => {
    const { ctx, db } = await setup();
    const { user } = await createUser(ctx, { name: "Anna", isAdmin: true });
    const person = String((await createEntity(ctx, "person", { name: "Mormor", household: 0, phone: "11 11 11 11" })).id);
    await createEntity(ctx, "preparedness_contact", { name: "Mormor", person_id: person });
    const [c] = (await crisisPlan(db, { userId: String(user.id), today: TODAY })).contacts;
    expect(c).toMatchObject({ phone: "11 11 11 11", own_phone: null, person_id: person, contact_id: null, on_child_card: false });
  });
});
