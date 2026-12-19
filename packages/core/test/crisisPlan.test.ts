import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { createEntity, createUser, crisisPlan, generateEmergencyFolder, getSchemaVersion, migrate, saveScenario, SCENARIO_DEFAULT_STEPS } from "../src";
import { nodePdfText } from "../src/node/pdftext";
import { migrations } from "../src/db/migrations.generated";
import { ctxFor, newArchive, tempDir, testEnv } from "./helpers";

describe("migration 0036 – crisis plan", () => {
  it("adds the scenario, place and contact tables, the grab bag flag, blood type and claims phone", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v36.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 36));
    expect(await getSchemaVersion(db)).toBe(36);
    await db.execute("INSERT INTO preparedness_scenario (id, scenario, created_at, updated_at) VALUES ('s1', 'fire', 'x', 'x')");
    await expect(db.execute("INSERT INTO preparedness_scenario (id, scenario, created_at, updated_at) VALUES ('s2', 'fire', 'x', 'x')")).rejects.toThrow();
    await expect(db.execute("INSERT INTO preparedness_scenario (id, scenario, created_at, updated_at) VALUES ('s3', 'zombies', 'x', 'x')")).rejects.toThrow();
    await expect(db.execute("INSERT INTO person (id, name, blood_type, created_at) VALUES ('p1', 'X', 'C+', 'x')")).rejects.toThrow();
  });
});

describe("Kriseplan og nødmappe (schemaVersion 36)", () => {
  it("builds the plan with suggestions, own steps, places, contacts, bag and hides another user's private health", async () => {
    const { env, archive } = await newArchive();
    const admin = ctxFor(env, archive);
    const anna = String((await createUser(admin, { name: "Anna", createPerson: false })).user.id);
    const bo = String((await createUser(admin, { name: "Bo", createPerson: false })).user.id);
    const ctx = ctxFor(env, archive, anna);
    const today = env.clock.today();
    const mor = await createEntity(ctx, "person", { name: "Mor Eksempel", birth_year: 1985, phone: "11 22 33 44", relation: "mor", blood_type: "A+" });
    await createEntity(ctx, "health_medication", { person_id: String(mor.id), name: "Testmedicin", strength: "10 mg" });
    const far = await createEntity(ctx, "person", { name: "Far Eksempel", birth_year: 1983, phone: "55 66 77 88", health_private_user_id: bo, blood_type: "0-" });
    await createEntity(ctx, "health_allergy", { person_id: String(far.id), substance: "Hemmelig allergi" });
    await createEntity(ctx, "person", { name: "Barn Eksempel", birth_date: "2017-05-01" });
    const prop = await createEntity(ctx, "property", { name: "Hjem", kind: "house", address: "Eksempelvej 1, 9999 Eksempelby" });
    const kitchen = await createEntity(ctx, "location", { property_id: String(prop.id), name: "Bryggers" });
    const valve = await createEntity(ctx, "building_part", { property_id: String(prop.id), name: "Hovedhane" });
    await createEntity(ctx, "preparedness_place", { label: "Luk for vandet", scenario: "weather", building_part_id: String(valve.id), location_id: String(kitchen.id), note: "Under vasken" });
    await createEntity(ctx, "preparedness_contact", { name: "Nabo Nielsen", role: "Nabo", phone: "99 99 99 99", on_child_card: 1 });
    const bag = await createEntity(ctx, "location", { property_id: String(prop.id), parent_id: String(kitchen.id), name: "Rød taske", kind: "Taske", grab_bag: 1 });
    const pocket = await createEntity(ctx, "location", { property_id: String(prop.id), parent_id: String(bag.id), name: "Lomme", kind: "Lomme" });
    await createEntity(ctx, "item", { name: "Lommelygte", location_id: String(pocket.id) });
    const ins = await createEntity(ctx, "contact", { name: "Eksempel Forsikring", kind: "insurer", phone: "70 00 00 00" });
    await createEntity(ctx, "policy", { title: "Indbo", kind: "home_contents", insurer_contact_id: String(ins.id), claims_phone: "70 11 11 11" });

    await saveScenario(ctx, "fire", { steps: "Ud!\nRing 112", meeting_point: "Lygtepælen ved vejen", responsible_person_id: String(mor.id) });
    const plan = await crisisPlan(archive.db, { userId: anna, today });
    const fire = plan.scenarios.find((s) => s.scenario === "fire")!;
    expect(fire).toMatchObject({ suggested: false, steps: "Ud!\nRing 112", meeting_point: "Lygtepælen ved vejen", responsible: "Mor Eksempel" });
    expect(plan.scenarios.find((s) => s.scenario === "utility")).toMatchObject({ suggested: true, steps: SCENARIO_DEFAULT_STEPS.utility });
    expect(plan.scenarios.find((s) => s.scenario === "weather")!.places.map((p) => [p.label, p.where])).toEqual([["Luk for vandet", "Hovedhane · Bryggers"]]);
    expect(plan.scenarios.find((s) => s.scenario === "fire")!.places).toEqual([]);
    expect(plan.householdContacts.map((c) => c.name).sort()).toEqual(["Far Eksempel", "Mor Eksempel"]);
    expect(plan.bags).toMatchObject([{ name: "Rød taske", items: [{ name: "Lommelygte" }] }]);
    expect(plan.policies[0]).toMatchObject({ title: "Indbo", insurer: "Eksempel Forsikring", phone: "70 11 11 11" });
    const mh = plan.health.find((h) => h.name === "Mor Eksempel")!;
    expect(mh).toMatchObject({ blood_type: "A+", medication: ["Testmedicin, 10 mg"], hidden: false });
    expect(plan.health.find((h) => h.name === "Far Eksempel")).toMatchObject({ hidden: true, blood_type: null, allergies: [] });
    // Bo sees his own private health.
    expect((await crisisPlan(archive.db, { userId: bo, today })).health.find((h) => h.name === "Far Eksempel")).toMatchObject({ hidden: false, blood_type: "0-" });

    // Empty steps go back to the suggestion.
    await saveScenario(ctx, "fire", { steps: "" });
    expect((await crisisPlan(archive.db, { userId: anna, today })).scenarios.find((s) => s.scenario === "fire")).toMatchObject({ suggested: true, meeting_point: "Lygtepælen ved vejen" });

    const text = await nodePdfText(await generateEmergencyFolder(archive.db, { userId: anna, today }));
    for (const want of ["Nødmappe", "112", "Lygtepælen ved vejen", "Testmedicin", "Blodtype: A+", "Rød taske", "Lommelygte", "Kontaktkort til børn", "Barn Eksempel", "Nabo Nielsen", "Skadetelefon: 70 11 11 11", "Helbredsoplysningerne er private"]) {
      expect(text, want).toContain(want);
    }
    expect(text).not.toContain("Hemmelig allergi");
  });
});
