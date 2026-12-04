import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import {
  archiveEntity,
  companyKindOf,
  createEntity,
  createOutsidePerson,
  documentsFor,
  getSchemaVersion,
  importDocument,
  linkDocument,
  listDocuments,
  listGifts,
  listLendings,
  listTasksWithOpen,
  migrate,
  renameTextListValue,
  restoreEntity,
  taskTypeOf,
  textListValues,
  updateEntity,
  workOrdersWithNames,
} from "../src";
import { ctxFor, newArchive, tempDir, testEnv } from "./helpers";
import { migrations } from "../src/db/migrations.generated";

describe("migration 0028 – archiving more records and the user's own company types", () => {
  it("adds archived_at (empty) and gives existing companies the type that matches their kind", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v27.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 27));
    await db.execute("INSERT INTO contact (id, name, kind, created_at) VALUES ('00000000-0000-4000-8000-000000000001', 'Tømrer A/S', 'craftsman', 'x')");
    await db.execute("INSERT INTO contact (id, name, kind, created_at) VALUES ('00000000-0000-4000-8000-000000000002', 'Kommunen', 'other', 'x')");
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 28));
    expect(await getSchemaVersion(db)).toBe(28);
    expect(await db.select("SELECT name, company_type FROM contact ORDER BY name")).toEqual([
      { name: "Kommunen", company_type: "Andet" },
      { name: "Tømrer A/S", company_type: "Håndværker" },
    ]);
    for (const t of ["work_order", "lending", "gift", "document"]) {
      const cols = await db.select<{ name: string }>(`PRAGMA table_info(${t})`);
      expect(cols.map((c) => c.name)).toContain("archived_at");
    }
  });
});

describe("archiving work orders, lendings, gifts and documents", () => {
  it("leaves archived records out of the lists, keeps the data and can restore them", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const db = archive.db;
    const wo = await createEntity(ctx, "work_order", { title: "Rens tagrende", kind: "service", reported_date: "2026-10-01" });
    const lend = await createEntity(ctx, "lending", { title: "Stige", borrower_name: "Nabo", lent_date: "2026-10-01" });
    const friend = await createOutsidePerson(ctx, "Ven", "ven");
    const gift = await createEntity(ctx, "gift", { person_id: String(friend.id), title: "Bog", gift_date: "2026-05-01" });
    const item = await createEntity(ctx, "item", { name: "Sofa" });
    const f = join(tempDir(), "kvittering.pdf");
    writeFileSync(f, "%PDF-1.4 arkiv");
    const { document } = await importDocument(env, archive, ctx, f, { source: "drop" });
    await linkDocument(ctx, { document_id: String(document.id), target_type: "item", target_id: String(item.id), role: "receipt" });

    await archiveEntity(ctx, "work_order", String(wo.id));
    await archiveEntity(ctx, "lending", String(lend.id));
    await archiveEntity(ctx, "gift", String(gift.id));
    await archiveEntity(ctx, "document", String(document.id));

    expect(await workOrdersWithNames(db)).toEqual([]);
    expect(await listLendings(db, "2026-12-04")).toEqual([]);
    expect(await listGifts(db)).toEqual([]);
    expect(await listDocuments(db)).toEqual([]);
    expect(await documentsFor(db, "item", String(item.id))).toEqual([]);
    // The data is kept (and audited).
    expect(await db.select("SELECT count(*) AS n FROM work_order WHERE archived_at IS NOT NULL")).toEqual([{ n: 1 }]);
    expect(await db.select("SELECT count(*) AS n FROM audit_log WHERE action = 'archive' AND entity_type IN ('work_order','lending','gift','document')")).toEqual([{ n: 4 }]);

    await restoreEntity(ctx, "gift", String(gift.id));
    expect((await listGifts(db)).map((g) => g.title)).toEqual(["Bog"]);
  });
});

describe("company types (Lister › Virksomhedstyper)", () => {
  it("the type decides the kind, a kind alone gives its Danish type, and renaming a type updates the companies", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    expect(companyKindOf("Forsikringsselskab")).toBe("insurer");
    expect(companyKindOf("forsikringsselskab")).toBe("insurer");
    expect(companyKindOf("Revisor")).toBe("other");
    const shop = await createEntity(ctx, "contact", { name: "Elbutikken", company_type: "Butik" });
    expect(shop).toMatchObject({ kind: "shop", company_type: "Butik" });
    const insurer = await createEntity(ctx, "contact", { name: "Forsikring A/S", kind: "insurer" });
    expect(insurer).toMatchObject({ kind: "insurer", company_type: "Forsikringsselskab" });
    const own = await createEntity(ctx, "contact", { name: "Revisorhuset", company_type: "Revisor" });
    expect(own).toMatchObject({ kind: "other", company_type: "Revisor" });
    expect(await updateEntity(ctx, "contact", String(own.id), { company_type: "Bank" })).toMatchObject({ kind: "bank", company_type: "Bank" });

    const values = await textListValues(archive.db, "company_type");
    expect(values.map((v) => v.value)).toEqual(expect.arrayContaining(["Butik", "Håndværker", "Forsikringsselskab", "Andet"]));
    expect(values.find((v) => v.value === "Butik")?.used).toBe(1);
    expect(await renameTextListValue(ctx, "company_type", "Butik", "Forretning")).toBe(1);
    expect((await archive.db.select("SELECT company_type, kind FROM contact WHERE id = ?", [String(shop.id)]))[0]).toEqual({ company_type: "Forretning", kind: "other" });
  });
});

describe("task types (the Opgavetype column)", () => {
  it("names automatic deadlines, template tasks and the user's own tasks", async () => {
    expect(taskTypeOf({ system_ref: "item.complaint_until:x" })).toBe("Udløb af reklamationsret");
    expect(taskTypeOf({ system_ref: "item.warranty_until:x" })).toBe("Garanti udløber");
    expect(taskTypeOf({ system_ref: "policy.renewal:x" })).toBe("Forsikring fornyes");
    expect(taskTypeOf({ system_ref: null, source: "template" })).toBe("Fra skabelon");
    expect(taskTypeOf({ system_ref: null, source: "user" })).toBe("Egen opgave");
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    await createEntity(ctx, "item", { name: "Tv", complaint_until: "2028-01-10" });
    const types = (await listTasksWithOpen(archive.db)).map((t) => t.task_type);
    expect(types).toContain("Udløb af reklamationsret");
  });
});
