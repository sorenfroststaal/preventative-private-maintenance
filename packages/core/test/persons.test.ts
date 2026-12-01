import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { ageOn, createEntity, getSchemaVersion, migrate, personBirthText, updateEntity } from "../src";
import { ctxFor, newArchive, tempDir, testEnv } from "./helpers";
import { migrations } from "../src/db/migrations.generated";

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
