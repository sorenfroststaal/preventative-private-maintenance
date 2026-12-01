import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { ageOn, createEntity, getSchemaVersion, importDocument, migrate, personBirthText, personContactText, setPersonPhoto, thumbnailsFor, updateEntity } from "../src";
import { ctxFor, newArchive, tempDir, testEnv, writeTempFile } from "./helpers";
import { migrations } from "../src/db/migrations.generated";

// 1x1 PNG, and a second one with a different hash (a trailing byte after IEND).
const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);
const PNG2 = Uint8Array.from([...PNG, 0]);

describe("migration 0015 – person birth date", () => {
  it("adds an empty birth_date and keeps existing birth years", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v14.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 14));
    await db.execute("INSERT INTO person (id, name, birth_year, created_at) VALUES ('00000000-0000-4000-8000-000000000001', 'Anna Eksempel', 1985, 'x')");
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 15));
    expect(await getSchemaVersion(db)).toBe(15);
    expect(await db.select("SELECT birth_year, birth_date FROM person")).toEqual([{ birth_year: 1985, birth_date: null }]);
    await expect(db.execute("UPDATE person SET birth_date = '12-03-1985'")).rejects.toThrow();
  });
});

describe("person birth date", () => {
  it("is validated, and keeps birth_year equal to its year", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const p = await createEntity(ctx, "person", { name: "Ida Eksempel", birth_date: "2018-05-20" });
    expect(await archive.db.select("SELECT birth_date, birth_year FROM person WHERE id = ?", [String(p.id)])).toEqual([{ birth_date: "2018-05-20", birth_year: 2018 }]);
    await updateEntity(ctx, "person", String(p.id), { birth_date: "2019-01-02", birth_year: 2010 });
    expect(await archive.db.select("SELECT birth_date, birth_year FROM person WHERE id = ?", [String(p.id)])).toEqual([{ birth_date: "2019-01-02", birth_year: 2019 }]);
    // Clearing the date keeps the year.
    await updateEntity(ctx, "person", String(p.id), { birth_date: null });
    expect(await archive.db.select("SELECT birth_date, birth_year FROM person WHERE id = ?", [String(p.id)])).toEqual([{ birth_date: null, birth_year: 2019 }]);
    await expect(createEntity(ctx, "person", { name: "X", birth_date: "2018-02-30" })).rejects.toThrow(/Ugyldig dato/);
  });

  it("is shown with the age, falling back to the birth year", () => {
    expect(ageOn("2018-05-20", "2026-05-19")).toBe(7);
    expect(ageOn("2018-05-20", "2026-05-20")).toBe(8);
    expect(ageOn("2030-01-01", "2026-05-20")).toBeNull();
    expect(personBirthText({ birth_date: "2018-05-20", birth_year: 2018 }, "2026-12-01")).toBe("f. 20.05.2018 (8 år)");
    expect(personBirthText({ birth_date: null, birth_year: 1985 }, "2026-12-01")).toBe("f. 1985");
    expect(personBirthText({}, "2026-12-01")).toBe("");
  });
});

describe("migration 0016 – person contact information", () => {
  it("adds empty phone, email and address to existing persons", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v15.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 15));
    await db.execute("INSERT INTO person (id, name, created_at) VALUES ('00000000-0000-4000-8000-000000000002', 'Bo Eksempel', 'x')");
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 16));
    expect(await getSchemaVersion(db)).toBe(16);
    expect(await db.select("SELECT name, phone, email, address FROM person")).toEqual([{ name: "Bo Eksempel", phone: null, email: null, address: null }]);
  });

  it("is saved on the person and shown as one line", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const p = await createEntity(ctx, "person", { name: "Ida Eksempel", phone: "12 34 56 78", email: "ida@example.invalid", address: "Eksempelvej 1\n1234 Eksempelby" });
    expect(await archive.db.select("SELECT phone, email, address FROM person WHERE id = ?", [String(p.id)])).toEqual([
      { phone: "12 34 56 78", email: "ida@example.invalid", address: "Eksempelvej 1\n1234 Eksempelby" },
    ]);
    expect(personContactText(p)).toBe("12 34 56 78 · ida@example.invalid");
    expect(personContactText({ phone: " ", email: null })).toBe("");
  });
});

describe("person photo", () => {
  it("links an image as the person's photo, replaces it and removes it without deleting the document", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const p = await createEntity(ctx, "person", { name: "Ida Eksempel" });
    const pid = String(p.id);
    const first = (await importDocument(env, archive, ctx, await writeTempFile("ida1.png", PNG), { source: "drop" })).document;
    const second = (await importDocument(env, archive, ctx, await writeTempFile("ida2.png", PNG2), { source: "drop" })).document;

    await setPersonPhoto(ctx, pid, String(first.id));
    expect((await thumbnailsFor(archive.db, "person")).get(pid)?.id).toBe(first.id);

    await setPersonPhoto(ctx, pid, String(second.id));
    expect((await thumbnailsFor(archive.db, "person")).get(pid)?.id).toBe(second.id);
    expect(await archive.db.select("SELECT document_id FROM document_link WHERE target_type = 'person' AND target_id = ?", [pid])).toEqual([{ document_id: second.id }]);

    await setPersonPhoto(ctx, pid, null);
    expect((await thumbnailsFor(archive.db, "person")).has(pid)).toBe(false);
    expect(await archive.db.select("SELECT count(*) AS n FROM document WHERE id IN (?, ?)", [String(first.id), String(second.id)])).toEqual([{ n: 2 }]);
    const audit = await archive.db.select<{ action: string }>("SELECT action FROM audit_log WHERE entity_type = 'document_link' ORDER BY rowid");
    expect(audit.map((a) => a.action)).toEqual(["create", "delete", "create", "delete"]);
  });

  it("only accepts JPG and PNG images", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const p = await createEntity(ctx, "person", { name: "Ida Eksempel" });
    const txt = (await importDocument(env, archive, ctx, await writeTempFile("ida.heic", "not really heic"), { source: "drop" })).document;
    await expect(setPersonPhoto(ctx, String(p.id), String(txt.id))).rejects.toThrow(/JPG- eller PNG/);
  });
});
