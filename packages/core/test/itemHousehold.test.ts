import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { archiveEntity, createEntity, getSchemaVersion, itemHouseholds, listHouseholds, migrate, personLinks, setItemHousehold, setPersonLinks, updateEntity } from "../src";
import { ctxFor, newArchive, tempDir, testEnv } from "./helpers";
import { migrations } from "../src/db/migrations.generated";

describe("migration 0026 – household address and household as owner", () => {
  it("adds household.address and item.household_id, empty on existing rows", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v25.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 25));
    await db.execute("INSERT INTO household (id, name, created_at) VALUES ('00000000-0000-4000-8000-000000000001', 'Hjemmet', 'x')");
    await db.execute("INSERT INTO item (id, name, created_at, updated_at) VALUES ('00000000-0000-4000-8000-000000000002', 'Cykel', 'x', 'x')");
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 26));
    expect(await getSchemaVersion(db)).toBe(26);
    expect(await db.select("SELECT address FROM household")).toEqual([{ address: null }]);
    expect(await db.select("SELECT household_id FROM item")).toEqual([{ household_id: null }]);
  });
});

describe("household address", () => {
  it("is saved and listed under Lister › Husstande", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const home = await createEntity(ctx, "household", { name: "Hjemmet", address: "Eksempelvej 1, 8000 Aarhus C" });
    await createEntity(ctx, "household", { name: "Sommerhuset" });
    expect((await listHouseholds(archive.db)).map((h) => [h.name, h.address])).toEqual([
      ["Hjemmet", "Eksempelvej 1, 8000 Aarhus C"],
      ["Sommerhuset", null],
    ]);
    await updateEntity(ctx, "household", String(home.id), { address: "Prøvegade 2, 5000 Odense C" });
    expect((await listHouseholds(archive.db))[0]!.address).toBe("Prøvegade 2, 5000 Odense C");
  });
});

describe("household as owner of an item or component", () => {
  it("sets, replaces and clears the household, alongside owner persons, with audit", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const db = archive.db;
    const home = String((await createEntity(ctx, "household", { name: "Hjemmet" })).id);
    const summer = String((await createEntity(ctx, "household", { name: "Sommerhuset" })).id);
    const anna = String((await createEntity(ctx, "person", { name: "Anna", household_id: home })).id);
    const tv = String((await createEntity(ctx, "item", { name: "TV" })).id);
    const remote = String((await createEntity(ctx, "item", { name: "Fjernbetjening", parent_item_id: tv, component_role: "accessory" })).id);

    await setItemHousehold(ctx, tv, home);
    await setItemHousehold(ctx, remote, summer);
    await setPersonLinks(ctx, "item", remote, [anna]);
    let map = await itemHouseholds(db);
    expect(map.get(tv)).toEqual({ id: home, name: "Hjemmet" });
    expect(map.get(remote)).toEqual({ id: summer, name: "Sommerhuset" });
    expect((await personLinks(db, "item")).get(remote)?.map((p) => p.name)).toEqual(["Anna"]);

    // Setting the same household again changes nothing; null clears it.
    await setItemHousehold(ctx, tv, home);
    await setItemHousehold(ctx, tv, null);
    map = await itemHouseholds(db);
    expect(map.has(tv)).toBe(false);

    const audit = await db.select<{ entity_id: string }>("SELECT entity_id FROM audit_log WHERE entity_type = 'item' AND action = 'update' ORDER BY rowid");
    expect(audit.map((a) => a.entity_id)).toEqual([tv, remote, tv]);
  });

  it("refuses an archived or unknown household and an unknown item", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const old = String((await createEntity(ctx, "household", { name: "Gammel adresse" })).id);
    const bike = String((await createEntity(ctx, "item", { name: "Cykel" })).id);
    await archiveEntity(ctx, "household", old);
    await expect(setItemHousehold(ctx, bike, old)).rejects.toThrow(/arkiveret/);
    await expect(setItemHousehold(ctx, bike, "00000000-0000-4000-8000-000000000099")).rejects.toThrow(/arkiveret/);
    await expect(setItemHousehold(ctx, "00000000-0000-4000-8000-000000000098", null)).rejects.toThrow(/findes ikke/);
  });
});
