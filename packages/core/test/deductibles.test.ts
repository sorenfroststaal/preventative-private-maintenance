import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { createEntity, deductibleStatus, getSchemaVersion, migrate, policyPeriod } from "../src";
import { ctxFor, newArchive, tempDir, testEnv } from "./helpers";
import { migrations } from "../src/db/migrations.generated";

describe("migration 0018 – deductibles, caps and sub-items", () => {
  it("adds the columns and the policy_section table with checks", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v18.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations);
    expect(await getSchemaVersion(db)).toBeGreaterThanOrEqual(18);
    await db.execute("INSERT INTO policy (id, kind, title, created_at, annual_deductible_minor, period_reset_md) VALUES ('p', 'health', 'Tand', 'x', 100000, '04-01')");
    await expect(db.execute("UPDATE policy SET period_reset_md = '1. april' WHERE id = 'p'")).rejects.toThrow();
    await expect(db.execute("UPDATE policy SET period_cap_minor = -1 WHERE id = 'p'")).rejects.toThrow();
    await db.execute("INSERT INTO policy_section (id, policy_id, name, deductible_minor, created_at) VALUES ('s', 'p', 'Tandrensning', 0, 'x')");
    await expect(db.execute("INSERT INTO policy_section (id, policy_id, name, annual_deductible, created_at) VALUES ('t', 'p', 'X', 2, 'x')")).rejects.toThrow();
    await db.execute("INSERT INTO claim (id, policy_id, incident_date, description, created_at, amount_minor, section_id) VALUES ('c', 'p', '2026-05-01', 'Rens', 'x', 50000, 's')");
  });

  it("applies a lower migration that was added after a higher one (out-of-order merges)", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "gap.sqlite"));
    // Pretend the archive got the highest migration before a lower one was merged.
    const max = Math.max(...migrations.map((m) => m.version));
    const lower = migrations.filter((m) => m.version > 1 && m.version < max).map((m) => m.version).slice(-1)[0]!;
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version !== lower));
    expect(await getSchemaVersion(db)).toBe(max);
    const r = await migrate(db, () => env.clock.nowIso(), migrations);
    expect(r.applied).toEqual([lower]);
    expect((await db.select("SELECT version FROM schema_migrations")).length).toBe(migrations.length);
    expect((await migrate(db, () => env.clock.nowIso(), migrations)).applied).toEqual([]);
  });
});

describe("policy periods", () => {
  it("resets on 1 January by default, or on the policy's day", () => {
    expect(policyPeriod("2026-12-01", null)).toEqual({ start: "2026-01-01", end: "2026-12-31" });
    expect(policyPeriod("2026-03-31", "04-01")).toEqual({ start: "2025-04-01", end: "2026-03-31" });
    expect(policyPeriod("2026-04-01", "04-01")).toEqual({ start: "2026-04-01", end: "2027-03-31" });
    expect(policyPeriod("2027-03-01", "02-29")).toEqual({ start: "2027-02-28", end: "2028-02-28" });
  });
});

describe("deductibles and coverage caps", () => {
  it("dental: a yearly deductible over several treatments, then covered until the reset; free sub-items stay outside", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const p = await createEntity(ctx, "policy", { kind: "health", title: "Tandforsikring", annual_deductible_minor: 100000, period_cap_minor: 500000 });
    const pid = String(p.id);
    const rens = await createEntity(ctx, "policy_section", { policy_id: pid, name: "Tandrensning", deductible_minor: 0, annual_deductible: 0 });
    const claim = (date: string, amount: number, extra: Record<string, unknown> = {}) =>
      createEntity(ctx, "claim", { policy_id: pid, incident_date: date, description: "Behandling", amount_minor: amount, ...extra });
    await claim("2025-11-01", 90000); // last year: own deductible only
    await claim("2026-02-01", 60000);
    await claim("2026-03-01", 70000); // 400 kr. left of the deductible, 300 kr. covered
    await claim("2026-04-01", 20000, { section_id: String(rens.id) }); // free, does not touch the deductible
    await claim("2026-05-01", 30000, { status: "rejected" });
    await claim("2026-06-01", 50000);

    const s = await deductibleStatus(archive.db, pid, "2026-12-01");
    expect(s.period).toEqual({ start: "2026-01-01", end: "2026-12-31" });
    expect(s.annual_deductible_used_minor).toBe(100000);
    expect(s.annual_deductible_left_minor).toBe(0);
    expect(s.covered_in_period_minor).toBe(30000 + 20000 + 50000);
    expect(s.period_cap_left_minor).toBe(400000);
    expect(s.claims_in_period).toBe(4);
    const byDate = Object.fromEntries(s.claims.map((c) => [c.incident_date, [c.period_deductible_minor, c.covered_minor, c.own_minor]]));
    expect(byDate).toEqual({
      "2025-11-01": [90000, 0, 90000],
      "2026-02-01": [60000, 0, 60000],
      "2026-03-01": [40000, 30000, 40000],
      "2026-04-01": [0, 20000, 0],
      "2026-05-01": [0, 0, 30000],
      "2026-06-01": [0, 50000, 0],
    });
    expect(s.claims.find((c) => c.incident_date === "2026-04-01")!.section_name).toBe("Tandrensning");

    // Last year's period had its own deductible.
    const last = await deductibleStatus(archive.db, pid, "2025-12-31");
    expect([last.annual_deductible_used_minor, last.annual_deductible_left_minor]).toEqual([90000, 10000]);
  });

  it("per-claim deductible, a sub-item with a higher one, per-claim and per-period caps, and known payouts", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const p = await createEntity(ctx, "policy", { kind: "home_contents", title: "Indbo", deductible_minor: 150000, claim_cap_minor: 1000000, period_cap_minor: 1500000, period_reset_md: "07-01" });
    const pid = String(p.id);
    const cykel = await createEntity(ctx, "policy_section", { policy_id: pid, name: "Cykeltyveri", deductible_minor: 300000, claim_cap_minor: 800000 });
    const claim = (date: string, amount: number | null, extra: Record<string, unknown> = {}) =>
      createEntity(ctx, "claim", { policy_id: pid, incident_date: date, description: "Skade", amount_minor: amount, ...extra });
    await claim("2026-07-10", 100000); // below the deductible
    await claim("2026-08-01", 2000000); // capped at 10.000 kr. per claim
    await claim("2026-09-01", 500000, { section_id: String(cykel.id), payout_minor: 150000 }); // known payout
    await claim("2026-10-01", 1500000, { section_id: String(cykel.id) }); // 12.000 after deductible, sub-item cap 8.000, but only 3.500 left of the period
    await claim("2026-11-01", null, { payout_minor: 10000 }); // payout without an amount still counts

    const s = await deductibleStatus(archive.db, pid, "2026-12-01");
    expect(s.period).toEqual({ start: "2026-07-01", end: "2027-06-30" });
    const rows = [...s.claims].reverse().map((c) => [c.claim_deductible_minor, c.covered_minor, c.own_minor, c.capped_by, c.estimated]);
    expect(rows).toEqual([
      [100000, 0, 100000, null, true],
      [150000, 1000000, 1000000, "claim", true],
      [300000, 150000, 350000, null, false],
      [300000, 350000, 1150000, "period", true],
      [0, 10000, null, null, false],
    ]);
    expect(s.covered_in_period_minor).toBe(1510000);
    expect(s.period_cap_left_minor).toBe(0);
    expect(s.annual_deductible_minor).toBeNull();
  });

  it("a policy without deductibles or caps covers the whole amount", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const p = await createEntity(ctx, "policy", { kind: "travel", title: "Rejse" });
    await createEntity(ctx, "claim", { policy_id: String(p.id), incident_date: "2026-06-01", description: "Bagage", amount_minor: 120000 });
    const s = await deductibleStatus(archive.db, String(p.id), "2026-12-01");
    expect(s.claims[0]).toMatchObject({ covered_minor: 120000, own_minor: 0 });
    expect(s.period_cap_left_minor).toBeNull();
    expect(s.annual_deductible_left_minor).toBeNull();
  });
});
