import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { createEntity, getSchemaVersion, migrate, preparednessRoutines, preparednessStatus, setPreparednessDays, setPreparednessRoutine, stockList, updateEntity } from "../src";
import { migrations } from "../src/db/migrations.generated";
import { ctxFor, newArchive, tempDir, testEnv } from "./helpers";

describe("migration 0035 – preparedness", () => {
  it("adds item.preparedness and item.expiry_date with checks", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v35.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 35));
    expect(await getSchemaVersion(db)).toBe(35);
    await db.execute("INSERT INTO item (id, name, preparedness, expiry_date, created_at, updated_at) VALUES ('i1', 'Vand', 'water', '2027-06-01', 'x', 'x')");
    await expect(db.execute("INSERT INTO item (id, name, preparedness, created_at, updated_at) VALUES ('i2', 'X', 'guns', 'x', 'x')")).rejects.toThrow();
    await expect(db.execute("INSERT INTO item (id, name, expiry_date, created_at, updated_at) VALUES ('i3', 'X', '1/6', 'x', 'x')")).rejects.toThrow();
  });
});

describe("Beredskab (schemaVersion 35)", () => {
  it("computes the need from the household and counts only valid stock", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    await createEntity(ctx, "person", { name: "Anna Eksempel", birth_year: 1980 });
    await createEntity(ctx, "person", { name: "Noah Eksempel", birth_year: 2018 });
    await createEntity(ctx, "person", { name: "Gæst", household: 0 });
    const today = env.clock.today();
    let s = await preparednessStatus(archive.db, today);
    const persons = s.persons;
    expect(s.days).toBe(3);
    const water = () => s.lines.find((l) => l.key === "water")!;
    const food = () => s.lines.find((l) => l.key === "food")!;
    expect(water().need).toBe(3 * 3 * persons);
    expect(s.iodineSuggested).toBe(true);
    expect(s.missing).toEqual(expect.arrayContaining(["water", "food", "iodine", "radio"]));
    expect(s.missing).not.toContain("pet");

    const w = await createEntity(ctx, "item", { name: "Flaskevand", preparedness: "water", quantity: 100, unit: "l", expiry_date: "2027-10-01" });
    expect(w.consumable).toBe(1);
    await createEntity(ctx, "item", { name: "Gammelt vand", preparedness: "water", quantity: 50, unit: "l", expiry_date: "2026-01-01" });
    await createEntity(ctx, "item", { name: "Dåser", preparedness: "food", quantity: 3 * persons, unit: "døgnration", expiry_date: "2026-12-10" });
    await createEntity(ctx, "item", { name: "Knækbrød", preparedness: "food", quantity: 4, unit: "pakke" });
    s = await preparednessStatus(archive.db, today);
    expect(water().have).toBe(100);
    expect(water().ok).toBe(100 >= 9 * persons);
    expect(food().have).toBe(3 * persons);
    expect(food().ok).toBe(true);
    expect(food().uncounted).toEqual(["Knækbrød"]);
    expect(s.expired.map((i) => i.name)).toEqual(["Gammelt vand"]);
    expect(s.expiring.map((i) => i.name)).toEqual(["Dåser"]);

    await setPreparednessDays(ctx, 7);
    s = await preparednessStatus(archive.db, today);
    expect(food().need).toBe(7 * persons);
    expect(food().ok).toBe(false);
    await expect(setPreparednessDays(ctx, 0)).rejects.toThrow();

    await createEntity(ctx, "pet", { name: "Fido", species: "dog" });
    s = await preparednessStatus(archive.db, today);
    expect(s.missing).toContain("pet");
    expect((await stockList(archive.db, { preparedness: true })).map((r) => r.name)).toEqual(["Dåser", "Flaskevand", "Gammelt vand", "Knækbrød"]);
    s = await preparednessStatus(archive.db, today, { hiddenItems: new Set([String(w.id)]) });
    expect(water().have).toBe(0);
  });

  it("makes an expiry task 30 days ahead for preparedness items only, and recurring routines", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const w = await createEntity(ctx, "item", { name: "Vand", preparedness: "water", quantity: 10, unit: "l", expiry_date: "2027-03-01" });
    await createEntity(ctx, "item", { name: "Mælk", consumable: 1, expiry_date: "2027-03-01" });
    const tasks = () => archive.db.select<{ system_ref: string; reminder_days: number; status: string }>("SELECT system_ref, reminder_days, status FROM task WHERE system_ref LIKE 'item.expiry:%'");
    expect(await tasks()).toEqual([{ system_ref: `item.expiry:${w.id}`, reminder_days: 30, status: "active" }]);
    await updateEntity(ctx, "item", String(w.id), { preparedness: null });
    expect((await tasks())[0]!.status).toBe("archived");

    expect(await preparednessRoutines(archive.db)).toEqual({ "preparedness.check": false, "preparedness.power": false });
    await setPreparednessRoutine(ctx, "preparedness.check", true);
    await setPreparednessRoutine(ctx, "preparedness.power", true);
    await setPreparednessRoutine(ctx, "preparedness.power", false);
    expect(await preparednessRoutines(archive.db)).toEqual({ "preparedness.check": true, "preparedness.power": false });
    const [t] = await archive.db.select<{ recurrence_json: string }>("SELECT recurrence_json FROM task WHERE system_ref = 'preparedness.check'");
    expect(JSON.parse(t!.recurrence_json)).toEqual({ kind: "interval", unit: "month", every: 6 });
  });
});
