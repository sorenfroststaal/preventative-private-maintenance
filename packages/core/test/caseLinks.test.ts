import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { caseForClaim, caseLinks, casesFor, createEntity, createUser, getSchemaVersion, linkCase, listCases, migrate, startInsuranceCase, startLinkedCase, unlinkCase } from "../src";
import { ctxFor, newArchive, tempDir, testEnv } from "./helpers";
import { migrations } from "../src/db/migrations.generated";

describe("migration 0033 – case links", () => {
  it("adds comm_case_link with its allowed targets", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v32.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 33));
    expect(await getSchemaVersion(db)).toBe(33);
    await db.execute("INSERT INTO comm_case (id, title, opened_date, created_at, updated_at) VALUES ('c1', 'Sag', '2026-12-14', 'x', 'x')");
    await expect(db.execute("INSERT INTO comm_case_link (case_id, target_type, target_id) VALUES ('c1', 'recipe', 'r1')")).rejects.toThrow();
    await db.execute("INSERT INTO comm_case_link (case_id, target_type, target_id) VALUES ('c1', 'item', 'i1')");
    await db.execute("DELETE FROM comm_case WHERE id = 'c1'");
    expect(await db.select("SELECT * FROM comm_case_link")).toEqual([]);
  });
});

describe("cases linked to what they are about (schemaVersion 33)", () => {
  it("Start forsikringssag creates the claim and the case, shown on the policy, the claim, the item and its parent", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const insurer = await createEntity(ctx, "contact", { name: "Tryg Eksempel", kind: "insurer" });
    const policy = await createEntity(ctx, "policy", { title: "Indbo", kind: "home_contents", insurer_contact_id: String(insurer.id) });
    const tv = await createEntity(ctx, "item", { name: "Fjernsyn" });
    const remote = await createEntity(ctx, "item", { name: "Fjernbetjening", parent_item_id: String(tv.id), component_role: "accessory" });
    const r = await startInsuranceCase(ctx, { policyId: String(policy.id), description: "Lynnedslag", incidentDate: "2026-12-10", claimNumber: "S-123", targets: [{ type: "item", id: String(remote.id) }] });
    expect(r.case).toMatchObject({ category: "insurance", contact_id: String(insurer.id), reference: "S-123", title: "Indbo: Lynnedslag", opened_date: "2026-12-10" });
    expect(r.claim).toMatchObject({ policy_id: String(policy.id), description: "Lynnedslag", claim_number: "S-123" });
    expect((await caseLinks(archive.db, String(r.case.id))).map((l) => [l.type_label, l.label])).toEqual([
      ["Genstand", "Fjernbetjening"],
      ["Police", "Indbo"],
      ["Skadesag", "S-123 – Lynnedslag"],
    ]);
    const ids = async (type: Parameters<typeof casesFor>[1], id: unknown) => (await casesFor(archive.db, type, String(id), null)).map((c) => c.id);
    expect(await ids("policy", policy.id)).toEqual([r.case.id]);
    expect(await ids("item", remote.id)).toEqual([r.case.id]);
    expect(await ids("item", tv.id)).toEqual([r.case.id]);
    expect((await caseForClaim(archive.db, String(r.claim.id), null))?.id).toBe(r.case.id);
    // It is a case under Kommunikation like any other.
    expect((await listCases(archive.db, { userId: null, category: "insurance" })).map((c) => c.id)).toEqual([r.case.id]);
    await expect(startInsuranceCase(ctx, { policyId: String(policy.id), description: " ", incidentDate: "2026-12-10" })).rejects.toThrow(/Beskriv/);
  });

  it("links a complaint to an item, unlinks it, and respects private cases", async () => {
    const { env, archive } = await newArchive();
    const admin = ctxFor(env, archive);
    const anna = (await createUser(admin, { name: "Anna", createPerson: false })).user;
    const bo = (await createUser(admin, { name: "Bo", createPerson: false })).user;
    const asAnna = ctxFor(env, archive, String(anna.id));
    const asBo = ctxFor(env, archive, String(bo.id));
    const kettle = await createEntity(asAnna, "item", { name: "Elkedel" });
    const kase = await startLinkedCase(asAnna, { title: "Reklamation: elkedel lækker", category: "complaint", openedDate: "2026-12-14", targets: [{ type: "item", id: String(kettle.id) }], privateUserId: String(anna.id) });
    expect((await casesFor(archive.db, "item", String(kettle.id), String(anna.id))).map((c) => c.title)).toEqual(["Reklamation: elkedel lækker"]);
    expect(await casesFor(archive.db, "item", String(kettle.id), String(bo.id))).toEqual([]);
    await expect(linkCase(asBo, String(kase.id), { type: "item", id: String(kettle.id) })).rejects.toThrow(/privat/);
    await expect(linkCase(asAnna, String(kase.id), { type: "recipe" as never, id: "x" })).rejects.toThrow();
    expect(await unlinkCase(asAnna, String(kase.id), { type: "item", id: String(kettle.id) })).toBe(true);
    expect(await casesFor(archive.db, "item", String(kettle.id), String(anna.id))).toEqual([]);
  });
});
