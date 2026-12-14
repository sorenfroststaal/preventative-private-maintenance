import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { createEntity, getSchemaVersion, itemCountsPerLocation, itemsForMobile, locationOptions, locationPaths, locationTree, migrate, textListValues, updateEntity } from "../src";
import { ctxFor, newArchive, tempDir, testEnv } from "./helpers";
import { migrations } from "../src/db/migrations.generated";

describe("migration 0030 – storage in rooms", () => {
  it("adds location.kind and keeps existing rooms as rooms", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v29.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 29));
    await db.execute("INSERT INTO property (id, name, kind, created_at) VALUES ('00000000-0000-4000-8000-000000000001', 'Hjem', 'house', 'x')");
    await db.execute("INSERT INTO location (id, property_id, name) VALUES ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Garage')");
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 30));
    expect(await getSchemaVersion(db)).toBe(30);
    expect(await db.select("SELECT name, kind FROM location")).toEqual([{ name: "Garage", kind: null }]);
  });
});

describe("storage in rooms (schemaVersion 30)", () => {
  it("nests storage in rooms and other storage, with paths for lists and pickers", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const home = await createEntity(ctx, "property", { name: "Hjem", kind: "house" });
    const garage = await createEntity(ctx, "location", { property_id: String(home.id), name: "Garage" });
    const cupboard = await createEntity(ctx, "location", { property_id: String(home.id), parent_id: String(garage.id), name: "Skab A", kind: "Skab" });
    const bucket = await createEntity(ctx, "location", { property_id: String(home.id), parent_id: String(cupboard.id), name: "Bøtte 3", kind: "Bøtte" });
    const screws = await createEntity(ctx, "item", { name: "Cylinderskrue M4", location_id: String(bucket.id) });

    const paths = await locationPaths(archive.db);
    expect(paths.get(String(bucket.id))).toMatchObject({ path: "Garage › Skab A › Bøtte 3", room: "Garage", room_id: String(garage.id), storage: "Skab A › Bøtte 3" });
    expect(paths.get(String(garage.id))).toMatchObject({ path: "Garage", room: "Garage", storage: null });
    expect((await locationTree(archive.db, String(home.id))).map((l) => [l.name, l.depth])).toEqual([
      ["Garage", 0],
      ["Skab A", 1],
      ["Bøtte 3", 2],
    ]);
    expect((await locationOptions(archive.db)).map((o) => o.label)).toEqual(["Garage", "Garage › Skab A", "Garage › Skab A › Bøtte 3"]);
    expect((await itemsForMobile(archive.db)).find((i) => i.id === screws.id)?.location).toBe("Garage › Skab A › Bøtte 3");
    expect((await itemCountsPerLocation(archive.db)).get(String(bucket.id))).toBe(1);
    // The storage types are a list under Lister, with the used ones counted.
    const kinds = await textListValues(archive.db, "storage_kind");
    expect(kinds.find((k) => k.value === "Bøtte")?.used).toBe(1);
    expect(kinds.map((k) => k.value)).toContain("Flyttekasse");
  });

  it("refuses storage without a place, places in another property and places inside themselves", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const home = await createEntity(ctx, "property", { name: "Hjem", kind: "house" });
    const cabin = await createEntity(ctx, "property", { name: "Sommerhus", kind: "summerhouse" });
    const garage = await createEntity(ctx, "location", { property_id: String(home.id), name: "Garage" });
    await expect(createEntity(ctx, "location", { property_id: String(home.id), name: "Kasse", kind: "Kasse" })).rejects.toThrow(/står i/);
    await expect(createEntity(ctx, "location", { property_id: String(cabin.id), parent_id: String(garage.id), name: "Kasse", kind: "Kasse" })).rejects.toThrow(/samme bolig/);
    const shelf = await createEntity(ctx, "location", { property_id: String(home.id), parent_id: String(garage.id), name: "Reol", kind: "Reol" });
    await expect(updateEntity(ctx, "location", String(garage.id), { parent_id: String(shelf.id) })).rejects.toThrow(/ligger i det/);
    await expect(updateEntity(ctx, "location", String(shelf.id), { parent_id: String(shelf.id) })).rejects.toThrow(/sig selv/);
    // A room can still be moved into another room, and a storage can become a room again.
    const loft = await createEntity(ctx, "location", { property_id: String(home.id), name: "Loft" });
    expect(await updateEntity(ctx, "location", String(shelf.id), { parent_id: String(loft.id) })).toMatchObject({ parent_id: String(loft.id) });
    expect(await updateEntity(ctx, "location", String(shelf.id), { kind: null, parent_id: null })).toMatchObject({ kind: null, parent_id: null });
  });
});
