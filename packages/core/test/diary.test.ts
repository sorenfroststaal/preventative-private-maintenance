import { describe, expect, it } from "vitest";
import { archiveDiaryEntry, createDiaryEntry, createEntity, createUser, getSchemaVersion, importDocument, linkDocument, listDiary, migrate, search, updateDiaryEntry } from "../src";
import { join } from "node:path";
import { ctxFor, newArchive, tempDir, testEnv, writeTempFile } from "./helpers";
import { migrations } from "../src/db/migrations.generated";

describe("migration 0034 – diary", () => {
  it("adds diary_entry and diary_link and lets documents link to an entry", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v33.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 34));
    expect(await getSchemaVersion(db)).toBe(34);
    await db.execute("INSERT INTO diary_entry (id, entry_date, title, created_at, updated_at) VALUES ('e1', '2026-12-14', 'Første', 'x', 'x')");
    await expect(db.execute("INSERT INTO diary_link (entry_id, target_type, target_id) VALUES ('e1', 'recipe', 'r')")).rejects.toThrow();
    await db.execute("INSERT INTO document (id, sha256, filename, ext, mime, size_bytes, source, created_at) VALUES ('d1', 'x', 'a.jpg', 'jpg', 'image/jpeg', 1, 'drop', 'x')");
    await db.execute("INSERT INTO document_link (document_id, target_type, target_id, role) VALUES ('d1', 'diary_entry', 'e1', 'photo')");
  });
});

describe("Dagbog (schemaVersion 34)", () => {
  it("writes private and shared entries with links and pictures, and filters per user and per target", async () => {
    const { env, archive } = await newArchive();
    const admin = ctxFor(env, archive);
    const anna = String((await createUser(admin, { name: "Anna", createPerson: false })).user.id);
    const bo = String((await createUser(admin, { name: "Bo", createPerson: false })).user.id);
    const asAnna = ctxFor(env, archive, anna);
    const asBo = ctxFor(env, archive, bo);
    const noah = await createEntity(asAnna, "person", { name: "Noah Eksempel" });
    const bike = await createEntity(asAnna, "item", { name: "Cykel" });
    const shared = await createDiaryEntry(asAnna, { entry_date: "2026-12-14", title: "Noah lærte at cykle", body: "Uden støttehjul!", targets: [{ type: "person", id: String(noah.id) }, { type: "item", id: String(bike.id) }] });
    const own = await createDiaryEntry(asAnna, { entry_date: "2026-12-13", title: "Hemmelige juleplaner", private: true });
    const photo = await importDocument(env, archive, asAnna, await writeTempFile("cykel.png", "png"), { source: "drop" });
    await linkDocument(asAnna, { document_id: String(photo.document.id), target_type: "diary_entry", target_id: String(shared.id), role: "photo" });

    const titles = async (userId: string, target?: { type: "person" | "item"; id: string }) => (await listDiary(archive.db, { userId, target })).map((e) => e.title);
    expect(await titles(anna)).toEqual(["Noah lærte at cykle", "Hemmelige juleplaner"]);
    expect(await titles(bo)).toEqual(["Noah lærte at cykle"]);
    expect(await titles(bo, { type: "person", id: String(noah.id) })).toEqual(["Noah lærte at cykle"]);
    const [entry] = await listDiary(archive.db, { userId: bo, target: { type: "item", id: String(bike.id) } });
    expect(entry).toMatchObject({ author: "Anna", documents: 1 });
    expect(entry!.links.map((l) => `${l.type_label}: ${l.label}`)).toEqual(["Genstand: Cykel", "Person: Noah Eksempel"]);

    // Private entries are not in the shared search; shared ones are.
    expect((await search(archive.db, "juleplaner")).length).toBe(0);
    expect((await search(archive.db, "cykle")).map((h) => h.id)).toContain(String(shared.id));

    // Bo can edit the shared entry but not make it private or touch Anna's private one.
    await updateDiaryEntry(asBo, String(shared.id), { body: "Uden støttehjul! (Bo var der også)", targets: [{ type: "person", id: String(noah.id) }] });
    expect((await listDiary(archive.db, { userId: bo }))[0]!.links.map((l) => l.label)).toEqual(["Noah Eksempel"]);
    await expect(updateDiaryEntry(asBo, String(shared.id), { private: true })).rejects.toThrow(/Kun den, der skrev/);
    await expect(updateDiaryEntry(asBo, String(own.id), { title: "x" })).rejects.toThrow(/privat/);
    await expect(createDiaryEntry(asAnna, { entry_date: "2026-12-14", title: " " })).rejects.toThrow(/titel/);
    await archiveDiaryEntry(asAnna, String(own.id));
    expect(await titles(anna)).toEqual(["Noah lærte at cykle"]);
  });
});
