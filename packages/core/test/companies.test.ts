import { describe, expect, it } from "vitest";
import {
  archiveEntity,
  companyIdsOfPerson,
  companyPersons,
  counterpartyOf,
  counterpartyOptions,
  createEntity,
  createUser,
  listTransactions,
  masterListRows,
  personCompanies,
  setPersonCompanies,
  setTransactionCounterparty,
  setTransactionsCounterparty,
  shownCounterparty,
  shownCounterpartyName,
  updateEntity,
  ValidationError,
} from "../src";
import { ctxFor, newArchive } from "./helpers";

const TX = "00000000-0000-4000-8000-000000000001";

async function setup() {
  const { env, archive } = await newArchive();
  const { user } = await createUser(ctxFor(env, archive), { name: "Anna", isAdmin: true });
  const ctx = ctxFor(env, archive, String(user.id));
  const anna = String((await createEntity(ctx, "person", { name: "Anna" })).id);
  const bo = String((await createEntity(ctx, "person", { name: "Bo" })).id);
  // Synthetic CVR numbers only.
  const shop = String((await createEntity(ctx, "contact", { name: "Byggemarked A/S", kind: "shop", cvr: "12 34 56 78", address: "Testvej 1, 9999 Testby" })).id);
  const work = String((await createEntity(ctx, "contact", { name: "Arbejdsplads ApS", kind: "other" })).id);
  const account = String((await createEntity(ctx, "account", { name: "Lønkonto" })).id);
  await archive.db.execute("INSERT INTO bank_transaction (id, account_id, booking_date, text, amount_minor, dedupe_hash) VALUES (?, ?, ?, ?, ?, ?)", [
    TX,
    account,
    "2026-11-05",
    "Byggemarked",
    -30000,
    "h-1",
  ]);
  return { archive, ctx, anna, bo, shop, work };
}

describe("companies (migration 0026)", () => {
  it("stores address and CVR number; spaces are removed and other values refused", async () => {
    const { archive, ctx, shop, work } = await setup();
    const [row] = await archive.db.select<{ cvr: string; address: string }>("SELECT cvr, address FROM contact WHERE id = ?", [shop]);
    expect(row).toEqual({ cvr: "12345678", address: "Testvej 1, 9999 Testby" });
    await expect(updateEntity(ctx, "contact", work, { cvr: "1234" })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateEntity(ctx, "contact", work, { cvr: "1234567A" })).rejects.toBeInstanceOf(ValidationError);
    // An empty value clears the field.
    await updateEntity(ctx, "contact", shop, { cvr: "" });
    expect((await archive.db.select<{ cvr: string | null }>("SELECT cvr FROM contact WHERE id = ?", [shop]))[0]!.cvr).toBeNull();
  });

  it("links a person to several companies, with audit, and shows the links in both lists", async () => {
    const { archive, ctx, anna, bo, shop, work } = await setup();
    await setPersonCompanies(ctx, anna, [shop, work]);
    await setPersonCompanies(ctx, bo, [work]);
    expect((await companyIdsOfPerson(archive.db, anna)).sort()).toEqual([shop, work].sort());
    expect((await personCompanies(archive.db)).get(anna)!.map((c) => c.name)).toEqual(["Arbejdsplads ApS", "Byggemarked A/S"]);
    expect((await companyPersons(archive.db)).get(work)!.map((p) => p.name)).toEqual(["Anna", "Bo"]);

    const persons = await masterListRows(archive.db, "person");
    expect(persons.find((p) => p.id === anna)!.company_names).toEqual(["Arbejdsplads ApS", "Byggemarked A/S"]);
    const companies = await masterListRows(archive.db, "contact");
    expect(companies.find((c) => c.id === work)!.person_names).toEqual(["Anna", "Bo"]);

    // Replacing: Anna leaves the shop.
    await setPersonCompanies(ctx, anna, [work]);
    expect(await companyIdsOfPerson(archive.db, anna)).toEqual([work]);
    const audit = await archive.db.select<{ action: string }>("SELECT action FROM audit_log WHERE entity_type = 'person_company' ORDER BY rowid");
    expect(audit.map((a) => a.action)).toEqual(["create", "create", "create", "delete"]);
  });

  it("refuses archived or unknown companies", async () => {
    const { ctx, anna, shop } = await setup();
    await archiveEntity(ctx, "contact", shop);
    await expect(setPersonCompanies(ctx, anna, [shop])).rejects.toBeInstanceOf(ValidationError);
    await expect(setPersonCompanies(ctx, anna, ["00000000-0000-4000-8000-0000000000ff"])).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("debtor and creditor on transactions (migration 0026)", () => {
  it("sets a company or a person, never both, and lists the names", async () => {
    const { archive, ctx, anna, bo, shop } = await setup();
    await setTransactionCounterparty(ctx, TX, "debtor", { kind: "person", id: anna });
    await setTransactionCounterparty(ctx, TX, "creditor", { kind: "contact", id: shop });
    let [t] = await listTransactions(archive.db);
    expect(t!.debtor_name).toBe("Anna");
    expect(t!.creditor_name).toBe("Byggemarked A/S");
    expect(counterpartyOf(t!, "debtor")).toEqual({ kind: "person", id: anna });
    expect(counterpartyOf(t!, "creditor")).toEqual({ kind: "contact", id: shop });

    // Switching the creditor from a company to a person clears the company.
    await setTransactionCounterparty(ctx, TX, "creditor", { kind: "person", id: bo });
    [t] = await listTransactions(archive.db);
    expect(t!.creditor_contact_id).toBeNull();
    expect(t!.creditor_name).toBe("Bo");

    await setTransactionCounterparty(ctx, TX, "debtor", null);
    [t] = await listTransactions(archive.db);
    expect(t!.debtor_name).toBeNull();
    expect(counterpartyOf(t!, "debtor")).toBeNull();

    const audit = await archive.db.select<{ n: number }>("SELECT count(*) AS n FROM audit_log WHERE entity_type = 'bank_transaction' AND entity_id = ?", [TX]);
    expect(audit[0]!.n).toBe(4);
  });

  it("refuses archived parties and offers companies before persons", async () => {
    const { archive, ctx, anna, shop, work } = await setup();
    await archiveEntity(ctx, "contact", work);
    await expect(setTransactionCounterparty(ctx, TX, "creditor", { kind: "contact", id: work })).rejects.toBeInstanceOf(ValidationError);
    const options = await counterpartyOptions(archive.db);
    // The archived company is left out; the user's own person comes with the persons.
    expect(options.filter((o) => o.kind === "contact").map((o) => o.id)).toEqual([shop]);
    expect(options.findIndex((o) => o.kind === "person")).toBe(1);
    expect(options[0]).toEqual({ kind: "contact", id: shop, label: "Byggemarked A/S" });
    expect(options.some((o) => o.id === anna)).toBe(true);
  });
});

describe("the combined Debitor/Kreditor column (ønske 09.12.2026)", () => {
  const TX2 = "00000000-0000-4000-8000-000000000002";
  it("shows the creditor, else the debtor, and sets one counterparty on several transactions at once", async () => {
    const { archive, ctx, anna, shop } = await setup();
    const [first] = await archive.db.select<{ account_id: string }>("SELECT account_id FROM bank_transaction WHERE id = ?", [TX]);
    await archive.db.execute("INSERT INTO bank_transaction (id, account_id, booking_date, text, amount_minor, dedupe_hash) VALUES (?, ?, ?, ?, ?, ?)", [
      TX2,
      first!.account_id,
      "2026-11-06",
      "Løn",
      100000,
      "h-2",
    ]);
    // An older debtor is shown when there is no creditor, so nothing stored earlier is hidden.
    await setTransactionCounterparty(ctx, TX2, "debtor", { kind: "person", id: anna });
    let rows = await listTransactions(archive.db);
    const byId = (id: string) => rows.find((r) => r.id === id)!;
    expect(shownCounterparty(byId(TX2))).toEqual({ kind: "person", id: anna });
    expect(shownCounterpartyName(byId(TX2))).toBe("Anna");
    expect(shownCounterparty(byId(TX))).toBeNull();

    expect(await setTransactionsCounterparty(ctx, [TX, TX2, TX], { kind: "contact", id: shop })).toBe(2);
    rows = await listTransactions(archive.db);
    for (const id of [TX, TX2]) {
      expect(shownCounterparty(byId(id))).toEqual({ kind: "contact", id: shop });
      expect(shownCounterpartyName(byId(id))).toBe("Byggemarked A/S");
      expect(counterpartyOf(byId(id), "debtor")).toBeNull();
    }

    expect(await setTransactionsCounterparty(ctx, [TX2], null)).toBe(1);
    rows = await listTransactions(archive.db);
    expect(shownCounterparty(byId(TX2))).toBeNull();
    expect(shownCounterparty(byId(TX))).toEqual({ kind: "contact", id: shop });
  });

  it("refuses an archived party and changes nothing", async () => {
    const { archive, ctx, work } = await setup();
    await archiveEntity(ctx, "contact", work);
    await expect(setTransactionsCounterparty(ctx, [TX], { kind: "contact", id: work })).rejects.toBeInstanceOf(ValidationError);
    const [t] = await listTransactions(archive.db);
    expect(shownCounterparty(t!)).toBeNull();
  });
});
