import { describe, expect, it } from "vitest";
import { join } from "node:path";
import {
  createEntity,
  createWorkOrderForDefect,
  defectsForItem,
  defectsForWorkOrder,
  documentsFor,
  getEntity,
  getSchemaVersion,
  importDocument,
  linkDocument,
  migrate,
  openDefectCounts,
  search,
  updateEntity,
  ValidationError,
} from "../src";
import { ctxFor, newArchive, tempDir, testEnv, writeTempFile } from "./helpers";
import { migrations } from "../src/db/migrations.generated";

const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);

describe("migration 0023 – defects", () => {
  it("adds the defect table, keeps existing document links and allows documents on defects", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v14.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 14));
    await db.execute("INSERT INTO item (id, name, quantity, currency, created_at, updated_at) VALUES ('00000000-0000-4000-8000-000000000001', 'Vaskemaskine', 1, 'DKK', 'x', 'x')");
    await db.execute(
      "INSERT INTO document (id, sha256, filename, ext, mime, size_bytes, source, created_at) VALUES ('00000000-0000-4000-8000-000000000002', '" +
        "a".repeat(64) +
        "', 'kvit.pdf', 'pdf', 'application/pdf', 1, 'drop', 'x')",
    );
    await db.execute("INSERT INTO document_link VALUES ('00000000-0000-4000-8000-000000000002', 'item', '00000000-0000-4000-8000-000000000001', 'receipt')");
    await migrate(db, () => env.clock.nowIso());
    expect(await getSchemaVersion(db)).toBeGreaterThanOrEqual(23);
    expect(await db.select("SELECT target_type, role FROM document_link")).toEqual([{ target_type: "item", role: "receipt" }]);
    await db.execute(
      "INSERT INTO defect (id, item_id, title, found_date, created_at, updated_at) VALUES ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'Lækker ved døren', '2026-11-01', 'x', 'x')",
    );
    expect(await db.select("SELECT severity, status FROM defect")).toEqual([{ severity: "minor", status: "open" }]);
    await db.execute("INSERT INTO document_link VALUES ('00000000-0000-4000-8000-000000000002', 'defect', '00000000-0000-4000-8000-000000000003', 'photo')");
    await expect(db.execute("UPDATE defect SET status = 'fixed'")).rejects.toThrow();
    await expect(db.execute("UPDATE defect SET found_date = '01-11-2026'")).rejects.toThrow();
    // The rebuilt document_link also allows the types from migrations 0020 and 0021.
    for (const t of ["comm_case", "comm_entry", "pension", "testament"]) {
      await db.execute(`INSERT INTO document_link VALUES ('00000000-0000-4000-8000-000000000002', '${t}', '00000000-0000-4000-8000-000000000009', 'other')`);
    }
    expect(await db.select("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_doclink_target'")).toHaveLength(1);
  });
});

describe("defects on items and components (01.12.2026)", () => {
  it("lists defects on an item and its components, open and severe first, with paths and complaint status", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const db = archive.db;
    const washer = await createEntity(ctx, "item", { name: "Vaskemaskine", purchase_date: "2025-06-01", complaint_until: "2027-06-01" });
    const pump = await createEntity(ctx, "item", { name: "Pumpe", parent_item_id: String(washer.id), component_role: "part" });
    const lamp = await createEntity(ctx, "item", { name: "Lampe" });
    const wid = String(washer.id);
    await createEntity(ctx, "defect", { item_id: wid, title: "Ridse i fronten", severity: "cosmetic", found_date: "2026-10-01" });
    await createEntity(ctx, "defect", { item_id: String(pump.id), title: "Pumpen larmer", severity: "major", found_date: "2026-11-15", description: "Høj brummen ved udpumpning" });
    const old = await createEntity(ctx, "defect", { item_id: wid, title: "Dør lukker dårligt", severity: "critical", found_date: "2026-01-10" });
    await updateEntity(ctx, "defect", String(old.id), { status: "resolved", resolved_date: "2026-02-01" });
    await createEntity(ctx, "defect", { item_id: String(lamp.id), title: "Flimrer", found_date: "2026-11-20" });

    const rows = await defectsForItem(db, wid);
    expect(rows.map((r) => [r.title, r.item_path, r.own, r.status])).toEqual([
      ["Pumpen larmer", "Vaskemaskine › Pumpe", false, "open"],
      ["Ridse i fronten", "Vaskemaskine", true, "open"],
      ["Dør lukker dårligt", "Vaskemaskine", true, "resolved"],
    ]);
    // Within the complaint period on the washer itself; the pump has no deadline of its own.
    expect(rows.find((r) => r.title === "Ridse i fronten")!.within_complaint).toBe(true);
    expect(rows.find((r) => r.title === "Pumpen larmer")!.within_complaint).toBe(false);
    expect((await defectsForItem(db, wid, { includeComponents: false })).map((r) => r.title)).toEqual(["Ridse i fronten", "Dør lukker dårligt"]);
    expect((await defectsForItem(db, String(pump.id))).map((r) => r.title)).toEqual(["Pumpen larmer"]);

    const counts = await openDefectCounts(db);
    expect(counts.get(wid)).toBe(1);
    expect(counts.get(String(pump.id))).toBe(1);
    expect(counts.get(String(lamp.id))).toBe(1);

    expect((await search(db, "brummen")).map((h) => h.type)).toContain("defect");
  });

  it("sets and clears the resolved date with the status and validates dates and the item", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const item = await createEntity(ctx, "item", { name: "Opvasker" });
    const d = await createEntity(ctx, "defect", { item_id: String(item.id), title: "Kurv knækket", found_date: "2026-11-01" });
    const id = String(d.id);
    await updateEntity(ctx, "defect", id, { status: "accepted" });
    expect((await getEntity(archive.db, "defect", id))!.resolved_date).toBe(env.clock.today());
    await updateEntity(ctx, "defect", id, { status: "open" });
    expect((await getEntity(archive.db, "defect", id))!.resolved_date).toBeNull();
    await expect(updateEntity(ctx, "defect", id, { status: "resolved", resolved_date: "2026-10-01" })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateEntity(ctx, "defect", id, { complaint_date: "2026-10-01" })).rejects.toBeInstanceOf(ValidationError);
    await expect(createEntity(ctx, "defect", { item_id: "00000000-0000-4000-8000-0000000000ff", title: "X", found_date: "2026-11-01" })).rejects.toThrow();
    await expect(createEntity(ctx, "defect", { item_id: String(item.id), title: "X", found_date: "2026-11-01", severity: "huge" as never })).rejects.toBeInstanceOf(ValidationError);
  });

  it("creates a work order from a defect, links it and moves the defect to Under udbedring", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const washer = await createEntity(ctx, "item", { name: "Vaskemaskine" });
    const pump = await createEntity(ctx, "item", { name: "Pumpe", parent_item_id: String(washer.id), component_role: "part" });
    const d = await createEntity(ctx, "defect", { item_id: String(pump.id), title: "Pumpen larmer", description: "Brummer", found_date: "2026-11-15" });
    const wo = await createWorkOrderForDefect(ctx, String(d.id));
    expect(wo).toMatchObject({ title: "Udbedring: Pumpen larmer", kind: "repair", target_type: "item", target_id: String(pump.id), description: "Brummer" });
    expect(await getEntity(archive.db, "defect", String(d.id))).toMatchObject({ work_order_id: String(wo.id), status: "in_progress" });
    expect((await defectsForItem(archive.db, String(washer.id)))[0]).toMatchObject({ work_order_title: "Udbedring: Pumpen larmer", work_order_status: "registered" });
    expect((await defectsForWorkOrder(archive.db, String(wo.id))).map((r) => [r.title, r.item_name])).toEqual([["Pumpen larmer", "Pumpe"]]);
    await expect(createWorkOrderForDefect(ctx, String(d.id))).rejects.toBeInstanceOf(ValidationError);
  });

  it("can have photos and documents", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const item = await createEntity(ctx, "item", { name: "Gulvvarme" });
    const d = await createEntity(ctx, "defect", { item_id: String(item.id), title: "Kold zone", found_date: "2026-11-01" });
    const photo = await importDocument(env, archive, ctx, await writeTempFile("zone.png", PNG), { source: "drop" });
    await linkDocument(ctx, { document_id: String(photo.document.id), target_type: "defect", target_id: String(d.id), role: "photo" });
    expect((await documentsFor(archive.db, "defect", String(d.id))).map((r) => r.role)).toEqual(["photo"]);
  });
});
