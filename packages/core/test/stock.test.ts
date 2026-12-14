import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { adjustStock, checkStock, createEntity, setStockStatus, stockList, formatQuantity, getHistory, getSchemaVersion, migrate, setStockCount, stockMovementsFor, textListValues, updateEntity } from "../src";
import { ctxFor, newArchive, tempDir, testEnv } from "./helpers";
import { migrations } from "../src/db/migrations.generated";

describe("migration 0031 – consumables", () => {
  it("marks existing consumables and spare parts and adds stock movements", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v30.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 30));
    await db.execute("INSERT INTO item (id, name, created_at, updated_at) VALUES ('00000000-0000-4000-8000-000000000001', 'Printer', 'x', 'x')");
    await db.execute(
      "INSERT INTO item (id, name, parent_item_id, component_role, quantity, created_at, updated_at) VALUES ('00000000-0000-4000-8000-000000000002', 'Dyse', '00000000-0000-4000-8000-000000000001', 'spare_part', 3, 'x', 'x')",
    );
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 31));
    expect(await getSchemaVersion(db)).toBe(31);
    expect(await db.select("SELECT name, consumable, unit FROM item ORDER BY name")).toEqual([
      { name: "Dyse", consumable: 1, unit: null },
      { name: "Printer", consumable: 0, unit: null },
    ]);
    await expect(db.execute("INSERT INTO stock_movement (id, item_id, movement_date, delta, quantity_after, created_at) VALUES ('m', '00000000-0000-4000-8000-000000000002', '2026-12-14', 0, 3, 'x')")).rejects.toThrow();
  });
});

describe("consumables in stock (schemaVersion 31)", () => {
  it("checks consumable from the role unless chosen, and keeps a unit from the list", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const printer = await createEntity(ctx, "item", { name: "3D-printer" });
    expect(printer.consumable).toBe(0);
    const filament = await createEntity(ctx, "item", { name: "PLA-filament", parent_item_id: String(printer.id), component_role: "consumable", unit: "kg", quantity: 2.5 });
    expect(filament).toMatchObject({ consumable: 1, unit: "kg", quantity: 2.5 });
    const hotend = await createEntity(ctx, "item", { name: "Hotend", parent_item_id: String(printer.id), component_role: "part" });
    expect(hotend.consumable).toBe(0);
    expect((await updateEntity(ctx, "item", String(hotend.id), { component_role: "spare_part" })).consumable).toBe(1);
    // The user's own choice wins.
    expect((await createEntity(ctx, "item", { name: "Reservenøgle", component_role: "spare_part", parent_item_id: String(printer.id), consumable: 0 })).consumable).toBe(0);
    expect((await textListValues(archive.db, "unit")).find((u) => u.value === "kg")?.used).toBe(1);
    expect(formatQuantity(2.5, "kg")).toBe("2,5 kg");
    expect(formatQuantity(12, null)).toBe("12 stk.");
  });

  it("adjusts the count with a note, used on another item, and shows it in both histories", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const screws = await createEntity(ctx, "item", { name: "Cylinderskrue M4", consumable: 1, quantity: 6 });
    const shelf = await createEntity(ctx, "item", { name: "Reol i garagen" });
    await adjustStock(ctx, String(screws.id), { delta: -4, note: "Ophæng", usedOnItemId: String(shelf.id) });
    const r = await adjustStock(ctx, String(screws.id), { delta: 10, note: "Købt nye" });
    expect(r.item.quantity).toBe(12);
    await expect(adjustStock(ctx, String(screws.id), { delta: -20 })).rejects.toThrow(/kun 12 stk\. på lager/);
    await expect(adjustStock(ctx, String(screws.id), { delta: 0 })).rejects.toThrow();
    await expect(adjustStock(ctx, String(screws.id), { delta: -1, usedOnItemId: String(screws.id) })).rejects.toThrow(/sig selv/);
    expect((await setStockCount(ctx, String(screws.id), 11)).item.quantity).toBe(11);
    expect((await setStockCount(ctx, String(screws.id), 11)).movement).toBeNull();

    const moves = await stockMovementsFor(archive.db, String(screws.id));
    expect(moves.map((m) => [m.delta, m.quantity_after, m.note, m.used_on])).toEqual([
      [-1, 11, "Optalt", null],
      [10, 12, "Købt nye", null],
      [-4, 2, "Ophæng", "Reol i garagen"],
    ]);
    const own = (await getHistory(archive.db, "item", String(screws.id))).filter((h) => h.kind === "stock").map((h) => h.title);
    expect(own).toContain("−4 stk. brugt på Reol i garagen (nu 2 stk.) – Ophæng");
    const usedOn = (await getHistory(archive.db, "item", String(shelf.id))).map((h) => h.title);
    expect(usedOn).toEqual(["Brugt 4 stk. Cylinderskrue M4 – Ophæng"]);
    // Every adjustment is audited on the item.
    expect((await archive.db.select<{ n: number }>("SELECT count(*) AS n FROM audit_log WHERE entity_type = 'stock_movement'"))[0]!.n).toBe(3);
  });
});

describe("Lagerstatus (schemaVersion 32)", () => {
  it("lists consumables with room and storage, checks them off and marks them to buy", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const home = await createEntity(ctx, "property", { name: "Hjem", kind: "house" });
    const garage = await createEntity(ctx, "location", { property_id: String(home.id), name: "Garage" });
    const bucket = await createEntity(ctx, "location", { property_id: String(home.id), parent_id: String(garage.id), name: "Bøtte 3", kind: "Bøtte" });
    const printer = await createEntity(ctx, "item", { name: "3D-printer", location_id: String(garage.id) });
    await createEntity(ctx, "item", { name: "Skruer", consumable: 1, quantity: 40, location_id: String(bucket.id) });
    const nozzle = await createEntity(ctx, "item", { name: "Dyse", parent_item_id: String(printer.id), component_role: "spare_part", quantity: 2 });
    const rows = await stockList(archive.db);
    expect(rows.map((r) => [r.name, r.room, r.storage, r.parent, r.quantity])).toEqual([
      ["Dyse", "Garage", null, "3D-printer", 2],
      ["Skruer", "Garage", "Bøtte 3", null, 40],
    ]);
    expect((await stockList(archive.db, { all: true })).length).toBe(3);
    await checkStock(ctx, String(nozzle.id), true);
    await setStockStatus(ctx, String(nozzle.id), "to_buy");
    expect((await stockList(archive.db)).find((r) => r.name === "Dyse")).toMatchObject({ stock_checked_date: "2026-11-24", stock_status: "to_buy" });
    await checkStock(ctx, String(nozzle.id), false);
    expect((await stockList(archive.db)).find((r) => r.name === "Dyse")?.stock_checked_date).toBeNull();
  });
});
