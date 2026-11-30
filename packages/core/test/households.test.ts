import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { createEntity, getSchemaVersion, listHouseholds, listPaymentChannels, migrate, personsWithHousehold, recurringSummary, setPersonLinks, updateEntity } from "../src";
import { ctxFor, newArchive, tempDir, testEnv } from "./helpers";
import { migrations } from "../src/db/migrations.generated";

describe("migration 0014 – households and payment channels", () => {
  it("creates 'Husstanden' for the household's persons and adds payment channels", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v13.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 13));
    await db.execute("INSERT INTO person (id, name, created_at) VALUES ('00000000-0000-4000-8000-000000000001', 'Anna Eksempel', 'x')");
    await db.execute("INSERT INTO person (id, name, household, created_at) VALUES ('00000000-0000-4000-8000-000000000002', 'Karl Ven', 0, 'x')");
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 14));
    expect(await getSchemaVersion(db)).toBe(14);
    const [h] = await db.select<{ id: string; name: string; kind: string }>("SELECT id, name, kind FROM household");
    expect(h).toMatchObject({ name: "Husstanden", kind: "internal" });
    expect(h!.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(await db.select("SELECT name, household_id FROM person ORDER BY name")).toEqual([
      { name: "Anna Eksempel", household_id: h!.id },
      { name: "Karl Ven", household_id: null },
    ]);
    await expect(db.execute("INSERT INTO household (id, name, kind, created_at) VALUES ('x', 'Y', 'other', 'x')")).rejects.toThrow();
    await expect(db.execute("INSERT INTO payment_channel (id, name, kind, created_at) VALUES ('x', 'Y', 'swish', 'x')")).rejects.toThrow();
  });

  it("creates no household in an archive without persons", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "empty.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations);
    expect(await db.select("SELECT count(*) AS n FROM household")).toEqual([{ n: 0 }]);
  });
});

describe("households", () => {
  it("a person's household decides whether they are in the household, also when the household changes kind", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const db = archive.db;
    const home = await createEntity(ctx, "household", { name: "Bragesvej", kind: "internal" });
    const grandparents = await createEntity(ctx, "household", { name: "Mormor og morfar", kind: "external" });
    const anna = await createEntity(ctx, "person", { name: "Anna Eksempel", household_id: String(home.id) });
    const mormor = await createEntity(ctx, "person", { name: "Mormor Eksempel", household_id: String(grandparents.id) });
    expect(await db.select("SELECT name, household FROM person ORDER BY name")).toEqual([
      { name: "Anna Eksempel", household: 1 },
      { name: "Mormor Eksempel", household: 0 },
    ]);
    // External persons are kept out of household choices (schemaVersion 11 rule).
    const bike = await createEntity(ctx, "item", { name: "Cykel" });
    await expect(setPersonLinks(ctx, "item", String(bike.id), [String(mormor.id)])).rejects.toThrow(/ikke med i husstanden/);
    // Moving Anna to the grandparents' household moves her out; making that household internal moves both in.
    await updateEntity(ctx, "person", String(anna.id), { household_id: String(grandparents.id) });
    expect((await db.select<{ household: number }>("SELECT household FROM person WHERE id = ?", [String(anna.id)]))[0]!.household).toBe(0);
    await updateEntity(ctx, "household", String(grandparents.id), { kind: "internal" });
    expect(await db.select("SELECT household FROM person ORDER BY name")).toEqual([{ household: 1 }, { household: 1 }]);
    expect((await listHouseholds(db)).map((h) => [h.name, h.persons, h.names])).toEqual([
      ["Bragesvej", 0, null],
      ["Mormor og morfar", 2, "Anna Eksempel, Mormor Eksempel"],
    ]);
    expect((await personsWithHousehold(db)).map((p) => [p.name, p.household_name])).toEqual([
      ["Anna Eksempel", "Mormor og morfar"],
      ["Mormor Eksempel", "Mormor og morfar"],
    ]);
  });
});

describe("payment channels", () => {
  it("are listed with their account and shown on the recurring expenses that use them", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const db = archive.db;
    const acc = await createEntity(ctx, "account", { name: "Budgetkonto" });
    const pbs = await createEntity(ctx, "payment_channel", { name: "Betalingsservice", kind: "betalingsservice", account_id: String(acc.id) });
    await createEntity(ctx, "payment_channel", { name: "MobilePay", kind: "mobilepay" });
    await createEntity(ctx, "recurring_expense", { name: "El", amount_minor: 60000, period: "month", payment_channel_id: String(pbs.id) });
    expect((await listPaymentChannels(db)).map((c) => [c.name, c.account_name, c.used])).toEqual([
      ["Betalingsservice", "Budgetkonto", 1],
      ["MobilePay", null, 0],
    ]);
    expect((await listPaymentChannels(db, { accountId: String(acc.id) })).map((c) => c.name)).toEqual(["Betalingsservice"]);
    const [el] = (await recurringSummary(db)).items;
    expect(el).toMatchObject({ payment_channel_name: "Betalingsservice", payment_channel_kind: "betalingsservice", payment_account_name: "Budgetkonto" });
  });
});

