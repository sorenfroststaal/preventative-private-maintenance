import { describe, expect, it } from "vitest";
import { join } from "node:path";
import {
  archiveEntity,
  createEntity,
  documentLinkSummaries,
  documentsFor,
  getSchemaVersion,
  importDocument,
  linkDocument,
  migrate,
  pensionSummary,
  search,
  testamentList,
  updateEntity,
} from "../src";
import { migrations } from "../src/db/migrations.generated";
import { ctxFor, newArchive, tempDir, testEnv, writeTempFile } from "./helpers";

const kr = (n: number) => n * 100;

describe("migration 0021 – pension and testament", () => {
  it("adds the tables to an existing archive and keeps document links while allowing the new targets", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v14.sqlite"));
    await migrate(
      db,
      () => env.clock.nowIso(),
      migrations.filter((m) => m.version <= 14),
    );
    await db.execute(
      "INSERT INTO document (id, sha256, filename, ext, mime, size_bytes, source, created_at) VALUES ('00000000-0000-4000-8000-000000000001', 'abc', 'aftale.pdf', 'pdf', 'application/pdf', 1, 'drop', 'x')",
    );
    await db.execute(
      "INSERT INTO loan (id, name, created_at) VALUES ('00000000-0000-4000-8000-000000000002', 'Boliglån', 'x')",
    );
    await db.execute(
      "INSERT INTO document_link (document_id, target_type, target_id, role) VALUES ('00000000-0000-4000-8000-000000000001', 'loan', '00000000-0000-4000-8000-000000000002', 'contract')",
    );
    await migrate(db, () => env.clock.nowIso());
    expect(await getSchemaVersion(db)).toBeGreaterThanOrEqual(21);
    expect(await db.select("SELECT target_type, role FROM document_link")).toEqual([
      { target_type: "loan", role: "contract" },
    ]);
    await db.execute(
      "INSERT INTO pension (id, name, created_at) VALUES ('00000000-0000-4000-8000-000000000003', 'ATP', 'x')",
    );
    await db.execute(
      "INSERT INTO testament (id, title, created_at) VALUES ('00000000-0000-4000-8000-000000000004', 'Testamente', 'x')",
    );
    for (const [t, id] of [
      ["pension", "3"],
      ["testament", "4"],
    ] as const) {
      await db.execute(
        `INSERT INTO document_link (document_id, target_type, target_id, role) VALUES ('00000000-0000-4000-8000-000000000001', ?, '00000000-0000-4000-8000-00000000000${id}', 'other')`,
        [t],
      );
    }
    expect(await db.select("SELECT kind FROM pension")).toEqual([{ kind: "other" }]);
    expect(await db.select("SELECT kind, registered FROM testament")).toEqual([
      { kind: "will", registered: 0 },
    ]);
    await expect(db.execute("UPDATE pension SET value_date = '01-01-2026'")).rejects.toThrow();
    await expect(db.execute("UPDATE pension SET value_minor = -1")).rejects.toThrow();
    await expect(db.execute("UPDATE testament SET kind = 'gift'")).rejects.toThrow();
  });
});

describe("pension overview", () => {
  it("totals value, contributions, payouts and cover overall and per person, and flags old values", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const anna = await createEntity(ctx, "person", { name: "Anna Eksempel", birth_year: 1980 });
    const bo = await createEntity(ctx, "person", { name: "Bo Eksempel" });
    const co = await createEntity(ctx, "contact", { name: "Eksempel Pension", kind: "other" });
    await createEntity(ctx, "pension", {
      name: "Arbejdsmarkedspension",
      kind: "labour_market",
      person_id: String(anna.id),
      provider_contact_id: String(co.id),
      policy_number: "P-123",
      value_minor: kr(600000),
      value_date: "2026-01-01",
      contribution_monthly_minor: kr(4000),
      payout_monthly_minor: kr(9000),
      payout_start_age: 68,
      death_cover_minor: kr(500000),
      disability_monthly_minor: kr(18000),
    });
    await createEntity(ctx, "pension", {
      name: "ATP",
      kind: "atp",
      person_id: String(anna.id),
      value_minor: kr(100000),
      value_date: "2026-01-01",
      payout_monthly_minor: kr(2000),
    });
    const rate = await createEntity(ctx, "pension", {
      name: "Ratepension",
      kind: "rate",
      person_id: String(bo.id),
      value_minor: kr(200000),
      value_date: "2025-06-01",
      contribution_monthly_minor: kr(1500),
      payout_start_date: "2050-01-01",
      payout_years: 20,
      critical_illness_minor: kr(100000),
    });
    await createEntity(ctx, "pension", { name: "Gammel ordning", value_minor: kr(5000) });

    const s = await pensionSummary(archive.db, { today: "2026-12-01" });
    expect(s.items.map((i) => i.name)).toEqual([
      "Arbejdsmarkedspension",
      "ATP",
      "Ratepension",
      "Gammel ordning",
    ]);
    expect(s.totals).toEqual({
      value_minor: kr(905000),
      contribution_monthly_minor: kr(5500),
      payout_monthly_minor: kr(11000),
      death_cover_minor: kr(500000),
      disability_monthly_minor: kr(18000),
      critical_illness_minor: kr(100000),
    });
    expect(s.persons.map((g) => [g.person_name, g.count, g.value_minor])).toEqual([
      ["Anna Eksempel", 2, kr(700000)],
      ["Bo Eksempel", 1, kr(200000)],
      [null, 1, kr(5000)],
    ]);
    const by = Object.fromEntries(s.items.map((i) => [i.name, i]));
    expect(by["Arbejdsmarkedspension"]).toMatchObject({
      provider_name: "Eksempel Pension",
      person_name: "Anna Eksempel",
      payout_start_year: 2048,
      value_stale: false,
    });
    expect(by["Ratepension"]).toMatchObject({ payout_start_year: 2050, value_stale: true });
    // A value without a date counts as old.
    expect(by["Gammel ordning"]!.value_stale).toBe(true);
    expect(by["ATP"]!.payout_start_year).toBeNull();

    // Only one person's schemes, and archived schemes drop out.
    expect(
      (await pensionSummary(archive.db, { personId: String(bo.id) })).items.map((i) => i.name),
    ).toEqual(["Ratepension"]);
    await archiveEntity(ctx, "pension", String(rate.id));
    expect((await pensionSummary(archive.db)).totals.value_minor).toBe(kr(705000));
  });

  it("validates input and is searchable under finance", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const co = await createEntity(ctx, "contact", { name: "Eksempel Pension", kind: "other" });
    await createEntity(ctx, "pension", {
      name: "Arbejdsmarkedspension",
      provider_contact_id: String(co.id),
      policy_number: "P-987",
    });
    await expect(createEntity(ctx, "pension", { name: "" })).rejects.toThrow();
    await expect(createEntity(ctx, "pension", { name: "X", value_minor: -100 })).rejects.toThrow();
    await expect(
      createEntity(ctx, "pension", { name: "X", value_date: "2026-02-30" }),
    ).rejects.toThrow(/Ugyldig dato/);
    await expect(
      createEntity(ctx, "pension", { name: "X", payout_start_age: 20 }),
    ).rejects.toThrow();
    expect((await search(archive.db, "P-987")).map((h) => [h.type, h.module])).toEqual([
      ["pension", "finance"],
    ]);
    expect((await search(archive.db, "Eksempel Pension")).some((h) => h.type === "pension")).toBe(
      true,
    );
  });
});

describe("testaments", () => {
  it("list valid ones first with status, include the co-testator, and can carry documents", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const anna = await createEntity(ctx, "person", { name: "Anna Eksempel" });
    const bo = await createEntity(ctx, "person", { name: "Bo Eksempel" });
    const lawyer = await createEntity(ctx, "contact", { name: "Advokat Eksempel", kind: "other" });
    await createEntity(ctx, "testament", {
      title: "Testamente 2015",
      person_id: String(anna.id),
      signed_date: "2015-03-01",
      revoked_date: "2021-05-10",
    });
    const mutual = await createEntity(ctx, "testament", {
      title: "Gensidigt testamente",
      kind: "mutual_will",
      person_id: String(anna.id),
      co_person_id: String(bo.id),
      form: "notarial",
      signed_date: "2021-05-10",
      registered: 1,
      storage_location: "Brandboksen",
      lawyer_contact_id: String(lawyer.id),
      heirs: "Længstlevende arver alt",
      review_date: "2027-05-10",
    });
    await createEntity(ctx, "testament", {
      title: "Fremtidsfuldmagt",
      kind: "power_of_attorney",
      person_id: String(bo.id),
      signed_date: "2024-01-15",
      review_date: "2026-06-01",
    });

    const list = await testamentList(archive.db, { today: "2026-12-01" });
    expect(list.map((t) => [t.title, t.status])).toEqual([
      ["Fremtidsfuldmagt", "review_due"],
      ["Gensidigt testamente", "active"],
      ["Testamente 2015", "revoked"],
    ]);
    expect(list[1]).toMatchObject({
      person_name: "Anna Eksempel",
      co_person_name: "Bo Eksempel",
      lawyer_name: "Advokat Eksempel",
      registered: 1,
    });
    // Bo's list includes the mutual will where Bo is the co-testator.
    expect(
      (await testamentList(archive.db, { personId: String(bo.id) })).map((t) => t.title),
    ).toEqual(["Fremtidsfuldmagt", "Gensidigt testamente"]);

    await updateEntity(ctx, "testament", String(mutual.id), { review_date: "2026-11-30" });
    expect(
      (await testamentList(archive.db, { today: "2026-12-01" })).find((t) => t.id === mutual.id)!
        .status,
    ).toBe("review_due");

    await expect(
      createEntity(ctx, "testament", { title: "X", kind: "gift" as never }),
    ).rejects.toThrow();
    expect((await search(archive.db, "Brandboksen")).map((h) => [h.type, h.module])).toEqual([
      ["testament", "finance"],
    ]);

    const src = await writeTempFile("testamente.pdf", "%PDF-1.4 syntetisk testamente");
    const { document } = await importDocument(env, archive, ctx, src, { source: "drop" });
    await linkDocument(ctx, {
      document_id: String(document.id),
      target_type: "testament",
      target_id: String(mutual.id),
      role: "contract",
    });
    expect(
      (await documentsFor(archive.db, "testament", String(mutual.id))).map((d) => d.role),
    ).toEqual(["contract"]);
    expect((await documentLinkSummaries(archive.db)).get(String(document.id))).toEqual([
      { type: "testament", id: mutual.id, role: "contract", name: "Gensidigt testamente" },
    ]);
  });
});
