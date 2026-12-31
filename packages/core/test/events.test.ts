import { describe, expect, it } from "vitest";
import { join } from "node:path";
import {
  answerInvitation,
  archiveEntity,
  createEntity,
  createUser,
  documentVisible,
  documentLinkSummaries,
  eventOverview,
  eventStatus,
  getEvent,
  getSchemaVersion,
  hiddenFor,
  importDocument,
  linkDocument,
  listDocuments,
  listEvents,
  migrate,
  neverAi,
  readAiAccess,
  search,
  setEventPersons,
  textListValues,
  timelineEvents,
  updateEntity,
  withoutHidden,
} from "../src";
import { migrations } from "../src/db/migrations.generated";
import { ctxFor, newArchive, tempDir, testEnv, writeTempFile } from "./helpers";

const TODAY = "2026-11-24";

describe("migration 0040 – events", () => {
  it("keeps the existing document links and allows tickets and invitations on an event", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v39.sqlite"));
    const now = () => env.clock.nowIso();
    await migrate(db, now, migrations.filter((m) => m.version <= 39));
    await db.execute("INSERT INTO document (id, sha256, filename, ext, mime, size_bytes, source, created_at) VALUES ('d1', 'x', 'a.pdf', 'pdf', 'application/pdf', 1, 'drop', 'x')");
    await db.execute("INSERT INTO document_link (document_id, target_type, target_id, role) VALUES ('d1', 'rental', 'r1', 'contract')");
    await expect(db.execute("INSERT INTO document_link (document_id, target_type, target_id, role) VALUES ('d1', 'event', 'e1', 'ticket')")).rejects.toThrow();
    await migrate(db, now, migrations.filter((m) => m.version <= 40));
    expect(await getSchemaVersion(db)).toBe(40);
    await db.execute("INSERT INTO document_link (document_id, target_type, target_id, role) VALUES ('d1', 'event', 'e1', 'ticket')");
    expect(await db.select("SELECT target_type, role FROM document_link ORDER BY target_type")).toEqual([
      { target_type: "event", role: "ticket" },
      { target_type: "rental", role: "contract" },
    ]);
    await expect(db.execute("INSERT INTO event (id, title, start_date, start_time, created_at, updated_at) VALUES ('e2', 'x', '2026-01-01', '9.30', 'x', 'x')")).rejects.toThrow();
  });
});

describe("Events (schemaVersion 40)", () => {
  it("a new invitation is unanswered; the answer sets the day, and going back clears it", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const e = await createEntity(ctx, "event", { title: "Emmas konfirmation", start_date: "2027-05-02", rsvp_date: "2027-04-01" });
    const id = String(e.id);
    expect(e).toMatchObject({ kind: "invitation", response: "pending", answered_date: null });
    expect(await answerInvitation(ctx, id, "yes")).toMatchObject({ response: "yes", answered_date: TODAY });
    expect(await answerInvitation(ctx, id, "pending")).toMatchObject({ response: "pending", answered_date: null });
    // Changed to a ticket: there is nothing to answer.
    await answerInvitation(ctx, id, "maybe");
    expect(await updateEntity(ctx, "event", id, { kind: "ticket" })).toMatchObject({ response: null, answered_date: null });
    await expect(answerInvitation(ctx, id, "yes")).rejects.toThrow(/invitation/);
  });

  it("refuses dates that do not fit together and invalid times", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const base = { title: "Festival", start_date: "2027-07-01" };
    await expect(createEntity(ctx, "event", { ...base, end_date: "2027-06-30" })).rejects.toThrow(/Slutdatoen/);
    await expect(createEntity(ctx, "event", { ...base, rsvp_date: "2027-07-02" })).rejects.toThrow(/Svarfristen/);
    await expect(createEntity(ctx, "event", { ...base, start_time: "25:00" })).rejects.toThrow(/klokkeslæt/);
    const e = await createEntity(ctx, "event", { ...base, end_date: "2027-07-04" });
    await expect(updateEntity(ctx, "event", String(e.id), { start_date: "2027-07-05" })).rejects.toThrow(/Slutdatoen/);
  });

  it("the status follows the answer, the deadline and the last day", () => {
    const e = { kind: "invitation", response: "pending", rsvp_date: null, cancelled: 0, start_date: "2026-12-01", end_date: null } as const;
    expect(eventStatus(e, TODAY)).toBe("pending");
    expect(eventStatus({ ...e, rsvp_date: TODAY }, TODAY)).toBe("pending");
    expect(eventStatus({ ...e, rsvp_date: "2026-11-23" }, TODAY)).toBe("overdue");
    expect(eventStatus({ ...e, response: "yes" }, TODAY)).toBe("attending");
    expect(eventStatus({ ...e, response: "no" }, TODAY)).toBe("declined");
    expect(eventStatus({ ...e, cancelled: 1 }, TODAY)).toBe("cancelled");
    // The last day still counts as coming up.
    expect(eventStatus({ ...e, response: "yes", start_date: "2026-11-20", end_date: TODAY }, TODAY)).toBe("attending");
    expect(eventStatus({ ...e, response: "yes", start_date: "2026-11-20" }, TODAY)).toBe("attended");
    expect(eventStatus({ ...e, start_date: "2026-11-20" }, TODAY)).toBe("past");
    expect(eventStatus({ ...e, kind: "ticket", response: null, start_date: "2026-11-20" }, TODAY)).toBe("attended");
  });

  it("lists persons and attachments, and Overblik shows unanswered invitations and the next 30 days", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const ida = String((await createEntity(ctx, "person", { name: "Ida Eksempel" })).id);
    const bo = String((await createEntity(ctx, "person", { name: "Bo Eksempel", household: 0 })).id);
    const concert = String((await createEntity(ctx, "event", { title: "Koncert", kind: "ticket", start_date: "2026-12-10", start_time: "20:00" })).id);
    await createEntity(ctx, "event", { title: "Sommerfest", kind: "ticket", start_date: "2027-06-10" });
    await createEntity(ctx, "event", { title: "Bryllup", start_date: "2027-08-10", rsvp_date: "2027-05-01" });
    await createEntity(ctx, "event", { title: "Reception", start_date: "2026-12-20", rsvp_date: "2026-11-20" });
    const old = String((await createEntity(ctx, "event", { title: "Gammel fest", kind: "other", start_date: "2025-01-01" })).id);
    await setEventPersons(ctx, concert, [ida, bo]);
    await setEventPersons(ctx, concert, [bo]);
    const file = await importDocument(env, archive, ctx, await writeTempFile("billet.pdf", "%PDF-1.4 billet"), { source: "drop" });
    await linkDocument(ctx, { document_id: String(file.document.id), target_type: "event", target_id: concert, role: "ticket" });
    expect(await getEvent(archive.db, concert, null)).toMatchObject({ documents: 1, persons: [{ id: bo, name: "Bo Eksempel" }] });
    expect((await documentLinkSummaries(archive.db)).get(String(file.document.id))).toEqual([{ type: "event", id: concert, role: "ticket", name: "Koncert" }]);

    const o = await eventOverview(archive.db, { today: TODAY, userId: null });
    expect(o.unanswered.map((e) => e.title)).toEqual(["Reception", "Bryllup"]);
    expect(o.upcoming.map((e) => e.title)).toEqual(["Koncert"]);
    await archiveEntity(ctx, "event", old);
    expect((await listEvents(archive.db, { userId: null })).map((e) => e.title)).toEqual(["Koncert", "Reception", "Sommerfest", "Bryllup"]);
    expect((await textListValues(archive.db, "event_type")).map((v) => v.value)).toEqual(expect.arrayContaining(["Bryllup", "Konfirmation", "Begravelse"]));
  });

  it("the calendar shows events and reply deadlines, but not declined or cancelled ones", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    await createEntity(ctx, "event", { title: "Festival", kind: "ticket", start_date: "2026-11-28", end_date: "2026-12-02", venue: "Engen" });
    const party = String((await createEntity(ctx, "event", { title: "Fest", start_date: "2026-12-12", start_time: "18:00", rsvp_date: "2026-11-20", rsvp_to: "Bo" })).id);
    await createEntity(ctx, "event", { title: "Aflyst kamp", kind: "ticket", start_date: "2026-12-05", cancelled: 1 });
    const get = async () => (await timelineEvents(archive.db, { from: "2026-11-01", to: "2026-12-31", today: TODAY, userId: null })).filter((e) => e.kind === "event").map((e) => [e.title, e.start, e.end, e.detail, e.status]);
    expect(await get()).toEqual([
      ["Svar udbedes: Fest", "2026-11-20", null, "Bo", "overdue"],
      ["Festival", "2026-11-28", "2026-12-02", "Engen", null],
      ["Fest", "2026-12-12", null, "kl. 18:00 · Mangler svar", null],
    ]);
    await answerInvitation(ctx, party, "no");
    expect((await get()).map((e) => e[0])).toEqual(["Festival"]);
  });

  it("a private event and its invitation are hidden from other users, and no event is shared with AI", async () => {
    const { env, archive } = await newArchive();
    const admin = ctxFor(env, archive);
    const anna = String((await createUser(admin, { name: "Anna", createPerson: false })).user.id);
    const bo = String((await createUser(admin, { name: "Bo", createPerson: false })).user.id);
    const asAnna = ctxFor(env, archive, anna);
    const asBo = ctxFor(env, archive, bo);
    await expect(createEntity(asAnna, "event", { title: "x", start_date: "2026-12-01", private_user_id: bo })).rejects.toThrow(/for dig selv/);
    const secret = String((await createEntity(asAnna, "event", { title: "Overraskelsesfest", start_date: "2026-12-12", private_user_id: anna })).id);
    const shared = String((await createEntity(asAnna, "event", { title: "Julekoncert", kind: "ticket", start_date: "2026-12-13" })).id);
    const link = async (name: string, target: string) => {
      const { document } = await importDocument(env, archive, asAnna, await writeTempFile(name, `%PDF-1.4 ${name}`), { source: "drop" });
      await linkDocument(asAnna, { document_id: String(document.id), target_type: "event", target_id: target, role: "invitation" });
      return String(document.id);
    };
    const secretDoc = await link("hemmelig.pdf", secret);
    const sharedDoc = await link("julekoncert.pdf", shared);

    const docs = async (userId: string) => withoutHidden(await hiddenFor(archive.db, userId, TODAY), "document", await listDocuments(archive.db)).map((d) => String(d.id)).sort();
    expect(await docs(anna)).toEqual([secretDoc, sharedDoc].sort());
    expect(await docs(bo)).toEqual([sharedDoc]);
    expect((await listEvents(archive.db, { userId: anna })).length).toBe(2);
    expect((await listEvents(archive.db, { userId: bo })).map((e) => e.title)).toEqual(["Julekoncert"]);
    const calendar = async (userId: string) => (await timelineEvents(archive.db, { from: "2026-12-01", to: "2026-12-31", today: TODAY, userId, kinds: ["event"] })).map((e) => e.title);
    expect(await calendar(anna)).toEqual(["Overraskelsesfest", "Julekoncert"]);
    expect(await calendar(bo)).toEqual(["Julekoncert"]);
    expect((await search(archive.db, "Overraskelsesfest")).filter((h) => h.type === "event")).toEqual([]);
    expect((await search(archive.db, "Julekoncert")).map((h) => h.id)).toContain(shared);
    await expect(updateEntity(asBo, "event", secret, { title: "x" })).rejects.toThrow(/privat/);
    await expect(setEventPersons(asBo, secret, [])).rejects.toThrow(/privat/);

    expect(neverAi("event")).toBe(true);
    expect(await documentVisible(archive.db, await readAiAccess(archive.db), sharedDoc)).toBe(false);
  });
});
