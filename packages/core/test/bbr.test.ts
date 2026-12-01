import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { archiveEntity, bbrAttention, bbrLabel, bbrOverview, createEntity, getSchemaVersion, migrate, search, updateEntity, type BuildingRow } from "../src";
import { ctxFor, newArchive, tempDir, testEnv } from "./helpers";
import { migrations } from "../src/db/migrations.generated";

describe("migration 0022 – BBR on the property", () => {
  it("keeps existing properties and adds empty BBR columns and the building table", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v14.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 14));
    await db.execute("INSERT INTO property (id, name, kind, created_at) VALUES ('00000000-0000-4000-8000-000000000001', 'Eksempelvej 1', 'house', 'x')");
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 22));
    expect(await getSchemaVersion(db)).toBe(22);
    expect(await db.select("SELECT name, bfe_number, plot_area_m2 FROM property")).toEqual([{ name: "Eksempelvej 1", bfe_number: null, plot_area_m2: null }]);
    expect(await db.select("SELECT count(*) AS n FROM property_building")).toEqual([{ n: 0 }]);
  });
});

describe("BBR information", () => {
  it("stores property data and buildings, validates values and sums the areas", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const db = archive.db;
    const house = await createEntity(ctx, "property", { name: "Eksempelvej 1", kind: "house" });
    const pid = String(house.id);
    await updateEntity(ctx, "property", pid, { bfe_number: "1234567", cadastral_number: "12a Eksempelby By", municipality: "Eksempel Kommune", plot_area_m2: 812, bbr_date: "2026-11-01" });
    expect((await db.select("SELECT bfe_number, plot_area_m2, bbr_date FROM property"))[0]).toEqual({ bfe_number: "1234567", plot_area_m2: 812, bbr_date: "2026-11-01" });

    const main = await createEntity(ctx, "property_building", {
      property_id: pid,
      name: "Stuehus",
      bbr_building_number: 1,
      use_code: "detached_house",
      construction_year: 1972,
      built_area_m2: 142,
      residential_area_m2: 156,
      roof_material: "clay_tiles",
      wall_material: "brick",
      heating_installation: "district",
      rooms: 5,
      bathrooms: 1,
    });
    await createEntity(ctx, "property_building", { property_id: pid, name: "Garage", bbr_building_number: 2, use_code: "garage", construction_year: 1990, built_area_m2: 36 });
    const shed = await createEntity(ctx, "property_building", { property_id: pid, name: "Udhus", built_area_m2: 10 });

    // Invalid values are rejected by the shared schema.
    await expect(createEntity(ctx, "property_building", { property_id: pid, name: "X", built_area_m2: -5 })).rejects.toThrow();
    await expect(createEntity(ctx, "property_building", { property_id: pid, name: "X", roof_material: "chocolate" as never })).rejects.toThrow();
    await expect(createEntity(ctx, "property_building", { property_id: pid, name: "X", construction_year: 19 })).rejects.toThrow();

    let o = await bbrOverview(db, pid);
    expect(o.buildings.map((b) => b.name)).toEqual(["Stuehus", "Garage", "Udhus"]);
    expect(o.totals).toEqual({ buildings: 3, built_area_m2: 188, residential_area_m2: 156, commercial_area_m2: 0, oldest_construction_year: 1972 });

    // Archived buildings drop out of the overview.
    await archiveEntity(ctx, "property_building", String(shed.id));
    o = await bbrOverview(db, pid);
    expect(o.totals.buildings).toBe(2);
    expect(o.totals.built_area_m2).toBe(178);

    expect(bbrLabel("use_code", "detached_house")).toBe("Fritliggende enfamiliehus");
    expect((await search(db, "Stuehus")).some((h) => h.id === main.id)).toBe(true);
  });

  it("derives maintenance hints from materials, years, heating, water and drainage", () => {
    const b = (over: Partial<BuildingRow>): BuildingRow =>
      ({ id: "b1", name: "Hus", construction_year: null, rebuild_year: null, roof_material: null, wall_material: null, heating_medium: null, water_supply: null, drainage: null, ...over }) as BuildingRow;
    const keys = (rows: BuildingRow[]) => bbrAttention(rows).map((a) => a.key.split(":")[0]);

    expect(keys([b({ construction_year: 2005, roof_material: "clay_tiles" })])).toEqual([]);
    expect(keys([b({ construction_year: 1972 })])).toEqual(["asbestos_year", "pcb"]);
    expect(keys([b({ construction_year: 1930, rebuild_year: 1965 })])).toEqual(["asbestos_year", "pcb"]);
    expect(keys([b({ construction_year: 1982 })])).toEqual(["asbestos_year"]);
    // A registered asbestos material replaces the general year hint.
    const asb = bbrAttention([b({ construction_year: 1980, roof_material: "fibre_cement_asbestos", wall_material: "fibre_cement_asbestos" })]);
    expect(asb.map((a) => a.key)).toEqual(["asbestos_material:b1"]);
    expect(asb[0]!.text).toContain("taget og ydervæggene");
    expect(keys([b({ construction_year: 2000, roof_material: "thatch", heating_medium: "oil", water_supply: "own_borehole", drainage: "holding_tank" })])).toEqual([
      "thatch",
      "oil",
      "water",
      "drainage",
    ]);
    expect(keys([b({ construction_year: 2000, water_supply: "public", drainage: "sewer" })])).toEqual([]);
  });
});
