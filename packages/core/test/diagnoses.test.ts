import { describe, expect, it } from "vitest";
import { join } from "node:path";
import {
  createEntity,
  createUser,
  getSchemaVersion,
  HealthAccessError,
  healthRecords,
  migrate,
  search,
  updateEntity,
} from "../src";
import { migrations } from "../src/db/migrations.generated";
import { ctxFor, newArchive, tempDir, testEnv } from "./helpers";

describe("migration 0019 – health diagnoses", () => {
  it("adds the health_diagnosis table to an existing archive and checks the date format", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v14.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 14));
    await db.execute("INSERT INTO person (id, name, created_at) VALUES ('00000000-0000-4000-8000-000000000001', 'Anna Eksempel', 'x')");
    await migrate(db, () => env.clock.nowIso());
    expect(await getSchemaVersion(db)).toBeGreaterThanOrEqual(19);
    await db.execute(
      "INSERT INTO health_diagnosis (id, person_id, name, diagnosed_date, created_at) VALUES ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Astma', '2024-03-01', 'x')",
    );
    expect(await db.select("SELECT name, end_date FROM health_diagnosis")).toEqual([{ name: "Astma", end_date: null }]);
    await expect(db.execute("UPDATE health_diagnosis SET end_date = '01-03-2025'")).rejects.toThrow();
  });
});

describe("health diagnoses", () => {
  it("are validated, searchable and listed with active diagnoses first", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const p = await createEntity(ctx, "person", { name: "Ida Eksempel" });
    const doctor = await createEntity(ctx, "contact", { name: "Lægehuset Eksempel", kind: "doctor" });
    const pid = String(p.id);
    await createEntity(ctx, "health_diagnosis", { person_id: pid, name: "Mellemørebetændelse", diagnosed_date: "2022-01-10", end_date: "2022-02-01" });
    const asthma = await createEntity(ctx, "health_diagnosis", {
      person_id: pid,
      name: "Astma",
      code: "J45",
      diagnosed_date: "2024-03-01",
      contact_id: String(doctor.id),
      notes: "Syntetisk eksempel",
    });
    const eczema = await createEntity(ctx, "health_diagnosis", { person_id: pid, name: "Eksem", diagnosed_date: "2025-06-01" });
    expect(asthma.created_at).toBeTruthy();

    const names = async () => (await healthRecords(archive.db, "health_diagnosis", pid, null)).map((r) => r.name);
    expect(await names()).toEqual(["Eksem", "Astma", "Mellemørebetændelse"]);
    // Ending a diagnosis moves it below the active ones.
    await updateEntity(ctx, "health_diagnosis", String(eczema.id), { end_date: "2026-11-01" });
    expect(await names()).toEqual(["Astma", "Eksem", "Mellemørebetændelse"]);

    await expect(createEntity(ctx, "health_diagnosis", { person_id: pid, name: "" })).rejects.toThrow();
    await expect(createEntity(ctx, "health_diagnosis", { person_id: pid, name: "X", diagnosed_date: "2024-02-30" })).rejects.toThrow(/Ugyldig dato/);

    const hits = await search(archive.db, "J45");
    expect(hits.map((h) => [h.type, h.module])).toEqual([["health_diagnosis", "health"]]);
    expect((await search(archive.db, "Lægehuset")).some((h) => h.type === "health_diagnosis")).toBe(true);
    expect(await search(archive.db, "Astma", { modules: ["home"] })).toEqual([]);
  });

  it("respect private health data", async () => {
    const { env, archive } = await newArchive();
    const sys = ctxFor(env, archive);
    const { user: anna } = await createUser(sys, { name: "Anna" });
    const { user: bo, person: boP } = await createUser(sys, { name: "Bo" });
    await updateEntity(sys, "person", String(boP!.id), { health_private_user_id: String(bo.id) });
    await createEntity(sys, "health_diagnosis", { person_id: String(boP!.id), name: "Migræne" });
    await expect(healthRecords(archive.db, "health_diagnosis", String(boP!.id), String(anna.id))).rejects.toBeInstanceOf(HealthAccessError);
    expect(await healthRecords(archive.db, "health_diagnosis", String(boP!.id), String(bo.id))).toHaveLength(1);
  });
});
