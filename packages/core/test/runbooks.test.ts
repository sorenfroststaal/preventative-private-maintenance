import { describe, expect, it } from "vitest";
import { join } from "node:path";
import {
  addRunbookStep,
  closeRunbookEvent,
  createEntity,
  deathNotifyList,
  DEFAULT_STEPS,
  estateOverview,
  funeralWish,
  generateRunbookPdf,
  getSchemaVersion,
  migrate,
  resetRunbookStep,
  runbookEvents,
  runbookSteps,
  saveFuneralWish,
  saveRunbookStep,
  setRunbookStepDone,
  startRunbook,
} from "../src";
import { nodePdfText } from "../src/node/pdftext";
import { migrations } from "../src/db/migrations.generated";
import { ctxFor, newArchive, tempDir, testEnv } from "./helpers";

describe("migration 0037 – runbooks", () => {
  it("adds the runbook, event, funeral wish and notify tables with their checks", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v37.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 37));
    expect(await getSchemaVersion(db)).toBe(37);
    await db.execute("INSERT INTO runbook_step (id, runbook, step_key, phase, title, created_at, updated_at) VALUES ('a', 'death', 'bank', 'week', 'Bank', 'x', 'x')");
    await expect(db.execute("INSERT INTO runbook_step (id, runbook, step_key, phase, title, created_at, updated_at) VALUES ('b', 'death', 'bank', 'week', 'Bank', 'x', 'x')")).rejects.toThrow();
    await expect(db.execute("INSERT INTO runbook_step (id, runbook, phase, title, created_at, updated_at) VALUES ('c', 'zombies', 'week', 'X', 'x', 'x')")).rejects.toThrow();
    await expect(db.execute("INSERT INTO runbook_event (id, runbook, event_date, created_at, updated_at) VALUES ('e', 'death', '19.12.2026', 'x', 'x')")).rejects.toThrow();
    await db.execute("INSERT INTO person (id, name, created_at) VALUES ('p', 'X', 'x')");
    await db.execute("INSERT INTO funeral_wish (id, person_id, created_at, updated_at) VALUES ('f1', 'p', 'x', 'x')");
    await expect(db.execute("INSERT INTO funeral_wish (id, person_id, created_at, updated_at) VALUES ('f2', 'p', 'x', 'x')")).rejects.toThrow();
  });
});

describe("Køreplaner (schemaVersion 37)", () => {
  it("adjusts PPM's steps, adds own steps, runs a death with deadlines and prints wishes, contacts and what PPM knows", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const today = env.clock.today();
    const mor = await createEntity(ctx, "person", { name: "Mor Eksempel", birth_year: 1960 });
    const søn = await createEntity(ctx, "person", { name: "Søn Eksempel", birth_year: 1990, phone: "12 34 56 78" });

    // PPM's suggestion until the household changes it.
    const plain = await runbookSteps(archive.db, "death");
    expect(plain.map((s) => s.ref)).toEqual(expect.arrayContaining(DEFAULT_STEPS.death.map((d) => d.key)));
    expect(plain[0]!.phase).toBe("hours");

    await saveRunbookStep(ctx, "death", "bank", { responsible_person_id: String(søn.id), title: "Ring til Eksempelbanken" });
    await saveRunbookStep(ctx, "death", "vehicle", { hidden: true });
    await addRunbookStep(ctx, "death", { title: "Giv foreningen besked", phase: "week", due_days: 10 });
    let steps = await runbookSteps(archive.db, "death");
    expect(steps.find((s) => s.ref === "bank")).toMatchObject({ title: "Ring til Eksempelbanken", responsible: "Søn Eksempel", due_days: 7, link: "account" });
    expect(steps.find((s) => s.ref === "vehicle")).toBeUndefined();
    expect((await runbookSteps(archive.db, "death", { includeHidden: true })).find((s) => s.ref === "vehicle")).toMatchObject({ hidden: true });
    expect(steps.find((s) => s.own)).toMatchObject({ title: "Giv foreningen besked", phase: "week" });
    // Sorted by phase, then deadline.
    const order = steps.map((s) => ["hours", "week", "month", "later"].indexOf(s.phase));
    expect(order).toEqual([...order].sort((a, b) => a - b));

    // Back to the suggestion.
    await resetRunbookStep(ctx, "death", "vehicle");
    expect((await runbookSteps(archive.db, "death")).find((s) => s.ref === "vehicle")).toMatchObject({ hidden: false, title: DEFAULT_STEPS.death.find((d) => d.key === "vehicle")!.title });

    // Funeral wishes and who to tell.
    const undertaker = await createEntity(ctx, "contact", { name: "Eksempel Bedemand", kind: "other", phone: "70 70 70 70" });
    await saveFuneralWish(ctx, String(mor.id), { form: "cremation", ceremony: "church", resting_place: "Askespredning over havet", music: "Eksempelsalme", undertaker_contact_id: String(undertaker.id) });
    await saveFuneralWish(ctx, String(mor.id), { wishes: "Ingen blomster", music: "" });
    expect(await funeralWish(archive.db, String(mor.id))).toMatchObject({ form: "cremation", wishes: "Ingen blomster", music: null, undertaker: "Eksempel Bedemand" });
    await createEntity(ctx, "death_notify", { person_id: String(mor.id), name: "Moster Eksempel", relation: "søster", phone: "11 11 11 11" });
    await createEntity(ctx, "death_notify", { name: "Søn Eksempel", notify_person_id: String(søn.id) });
    const other = await createEntity(ctx, "person", { name: "Far Eksempel" });
    await createEntity(ctx, "death_notify", { person_id: String(other.id), name: "Kun for far" });
    const notify = await deathNotifyList(archive.db, String(mor.id));
    expect(notify.map((n) => [n.name, n.phone])).toEqual([
      ["Moster Eksempel", "11 11 11 11"],
      ["Søn Eksempel", "12 34 56 78"],
    ]);

    // What PPM knows, filtered on the person where the owner is known.
    await createEntity(ctx, "testament", { title: "Testamente for mor", kind: "will", person_id: String(mor.id), storage_location: "Bankboks" });
    await createEntity(ctx, "testament", { title: "Fars testamente", kind: "will", person_id: String(other.id) });
    await createEntity(ctx, "pension", { name: "Mors pension", person_id: String(mor.id), death_cover_minor: 50000000, beneficiaries: "Søn Eksempel" });
    const mobil = await createEntity(ctx, "recurring_expense", { name: "Mors mobil", amount_minor: 9900, period: "month" });
    await createEntity(ctx, "person_link", { person_id: String(mor.id), target_type: "recurring_expense", target_id: String(mobil.id) });
    const avis = await createEntity(ctx, "recurring_expense", { name: "Fars avis", amount_minor: 19900, period: "month" });
    await createEntity(ctx, "person_link", { person_id: String(other.id), target_type: "recurring_expense", target_id: String(avis.id) });
    await createEntity(ctx, "account", { name: "Budgetkonto", bank: "Eksempelbanken", last4: "1234" });
    const estate = await estateOverview(archive.db, String(mor.id));
    expect(estate.testaments.map((t) => t.title)).toEqual(["Testamente for mor"]);
    expect(estate.testaments[0]!.detail).toContain("Originalen: Bankboks");
    expect(estate.pensions[0]!.detail).toContain("Begunstigede: Søn Eksempel");
    expect(estate.recurring.map((r) => r.title)).toEqual(["Mors mobil"]);
    expect(estate.accounts[0]!.detail).toBe("Eksempelbanken · …1234");

    // Start the runbook: steps are copied with dates; later changes don't touch it.
    const ev = await startRunbook(ctx, { runbook: "death", person_id: String(mor.id), event_date: "2026-03-02" });
    await saveRunbookStep(ctx, "death", "bank", { title: "Ændret bagefter" });
    let [running] = await runbookEvents(archive.db, { today: "2026-03-05" });
    expect(running).toMatchObject({ id: String(ev.id), person: "Mor Eksempel", label: "Dødsfald", done: 0 });
    const report = running!.steps.find((s) => s.title.startsWith("Anmeld dødsfaldet"))!;
    expect(report).toMatchObject({ due_date: "2026-03-04", overdue: true });
    const bank = running!.steps.find((s) => s.title === "Ring til Eksempelbanken")!;
    expect(bank).toMatchObject({ due_date: "2026-03-09", responsible: "Søn Eksempel", overdue: false });
    expect(running!.next!.due_date).toBe("2026-03-02");

    await setRunbookStepDone(ctx, report.id, true);
    [running] = await runbookEvents(archive.db, { today: "2026-03-05" });
    expect(running!.done).toBe(1);
    expect(running!.steps.find((s) => s.id === report.id)).toMatchObject({ overdue: false, done_date: today });

    const pdf = await nodePdfText(await generateRunbookPdf(archive.db, { today, runbook: "death", eventId: String(ev.id) }));
    for (const want of ["Køreplan: Dødsfald", "Mor Eksempel", "Ring til Eksempelbanken", "Ansvarlig: Søn Eksempel", "Askespredning over havet", "Eksempel Bedemand", "Moster Eksempel", "Testamente for mor", "Mors pension", "Mors mobil"]) {
      expect(pdf, want).toContain(want);
    }
    expect(pdf).not.toContain("Fars avis");
    expect(pdf).not.toContain("Kun for far");

    // The plan itself (no event) prints too, for illness and fire as well.
    for (const rb of ["illness", "fire"] as const) {
      const text = await nodePdfText(await generateRunbookPdf(archive.db, { today, runbook: rb }));
      expect(text).toContain(DEFAULT_STEPS[rb][0]!.title);
    }

    await closeRunbookEvent(ctx, String(ev.id));
    expect(await runbookEvents(archive.db, { today })).toEqual([]);
    expect(await runbookEvents(archive.db, { today, includeClosed: true })).toHaveLength(1);
    steps = await runbookSteps(archive.db, "death");
    expect(steps.find((s) => s.ref === "bank")!.title).toBe("Ændret bagefter");
  });
});
