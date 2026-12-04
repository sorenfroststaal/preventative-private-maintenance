import { describe, expect, it } from "vitest";
import { createEntity, itemIdsInProperty, itemPropertyNames } from "../src";
import { ctxFor, newArchive } from "./helpers";

describe("itemIdsInProperty", () => {
  it("includes items in the property's rooms, nested rooms and unplaced components of those items", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const db = archive.db;
    const house = await createEntity(ctx, "property", { name: "Testhus", kind: "house" });
    const cabin = await createEntity(ctx, "property", { name: "Testsommerhus", kind: "summerhouse" });
    const basement = await createEntity(ctx, "location", { property_id: String(house.id), name: "Kælder" });
    const shelf = await createEntity(ctx, "location", { property_id: String(house.id), parent_id: String(basement.id), name: "Reol" });
    const terrace = await createEntity(ctx, "location", { property_id: String(cabin.id), name: "Terrasse" });
    const washer = await createEntity(ctx, "item", { name: "Vaskemaskine", location_id: String(basement.id) });
    const drill = await createEntity(ctx, "item", { name: "Boremaskine", location_id: String(shelf.id) });
    const bit = await createEntity(ctx, "item", { name: "Bor", parent_item_id: String(drill.id), component_role: "accessory" });
    const grill = await createEntity(ctx, "item", { name: "Grill", location_id: String(terrace.id) });
    await createEntity(ctx, "item", { name: "Uden placering" });

    expect([...(await itemIdsInProperty(db, String(house.id)))].sort()).toEqual([washer.id, drill.id, bit.id].map(String).sort());
    expect([...(await itemIdsInProperty(db, String(cabin.id)))]).toEqual([String(grill.id)]);
    // The Bolig column of the item list: the same placement rule, one property per item.
    const names = await itemPropertyNames(db);
    expect(Object.fromEntries([washer, drill, bit, grill].map((i) => [String(i.name), names.get(String(i.id))]))).toEqual({
      Vaskemaskine: "Testhus",
      Boremaskine: "Testhus",
      Bor: "Testhus",
      Grill: "Testsommerhus",
    });
    expect(names.size).toBe(4);
  });
});
