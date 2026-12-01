import { describe, expect, it } from "vitest";
import { join } from "node:path";
import {
  addCaseContact,
  archiveEntity,
  caseContacts,
  commOverview,
  contactOptions,
  contactTree,
  createCase,
  createEntity,
  createEntry,
  createUser,
  deleteEntry,
  documentsFor,
  getCase,
  getSchemaVersion,
  importDocument,
  linkDocument,
  listCases,
  listDocuments,
  listEntries,
  markWaiting,
  masterListRows,
  migrate,
  removeCaseContact,
  runTool,
  search,
  timelineEvents,
  updateEntity,
} from "../src";
import { migrations } from "../src/db/migrations.generated";
import { ctxFor, newArchive, tempDir, testEnv, writeTempFile } from "./helpers";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("migration 0020 – communication", () => {
  it("keeps contacts and document links, adds nesting and lets documents point at cases and entries", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v14.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 14));
    await db.execute(`INSERT INTO contact (id, name, kind, created_at) VALUES ('${ID(1)}', 'Eksempel Kommune', 'other', 'x')`);
    await db.execute(`INSERT INTO document (id, sha256, filename, ext, mime, size_bytes, source, created_at) VALUES ('${ID(2)}', '${"a".repeat(64)}', 'brev.pdf', 'pdf', 'application/pdf', 1, 'drop', 'x')`);
    await db.execute(`INSERT INTO document_link VALUES ('${ID(2)}', 'contact', '${ID(1)}', 'letter')`);
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 20));
    expect(await getSchemaVersion(db)).toBe(20);
    expect(await db.select("SELECT name, parent_id, role FROM contact")).toEqual([{ name: "Eksempel Kommune", parent_id: null, role: null }]);
    expect(await db.select("SELECT target_type, role FROM document_link")).toEqual([{ target_type: "contact", role: "letter" }]);
    await db.execute(`INSERT INTO comm_case (id, title, opened_date, created_at, updated_at) VALUES ('${ID(3)}', 'Sag', '2026-11-01', 'x', 'x')`);
    await db.execute(`INSERT INTO document_link VALUES ('${ID(2)}', 'comm_case', '${ID(3)}', 'letter')`);
    await expect(db.execute(`INSERT INTO comm_case (id, title, category, opened_date, created_at, updated_at) VALUES ('${ID(4)}', 'Sag', 'gossip', '2026-11-01', 'x', 'x')`)).rejects.toThrow();
    await expect(db.execute(`INSERT INTO comm_entry (id, case_id, entry_date, direction, subject, created_at) VALUES ('${ID(5)}', '${ID(3)}', '2026-11-01', 'sideways', 'x', 'x')`)).rejects.toThrow();
    await expect(db.execute(`INSERT INTO comm_entry (id, case_id, entry_date, subject, created_at) VALUES ('${ID(6)}', '${ID(3)}', '1. november', 'x', 'x')`)).rejects.toThrow();
  });
});

describe("nested contacts", () => {
  it("lists a caseworker under the municipality, with the path in dropdowns, and rejects cycles", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const kommune = await createEntity(ctx, "contact", { name: "Eksempel Kommune", kind: "other" });
    const jobcenter = await createEntity(ctx, "contact", { name: "Jobcenter", kind: "other", parent_id: String(kommune.id) });
    const mette = await createEntity(ctx, "contact", { name: "Mette Eksempel", kind: "other", parent_id: String(jobcenter.id), role: "Sagsbehandler" });
    await createEntity(ctx, "contact", { name: "Andelsbanken", kind: "bank" });
    const tree = await contactTree(archive.db);
    expect(tree.map((c) => [c.path, c.depth])).toEqual([
      ["Andelsbanken", 0],
      ["Eksempel Kommune", 0],
      ["Eksempel Kommune › Jobcenter", 1],
      ["Eksempel Kommune › Jobcenter › Mette Eksempel", 2],
    ]);
    expect((await contactOptions(archive.db)).map((c) => c.name)).toContain("Eksempel Kommune › Jobcenter › Mette Eksempel");
    expect((await masterListRows(archive.db, "contact")).map((r) => [r.name, r.parent_name ?? null, r.depth])).toEqual([
      ["Andelsbanken", null, 0],
      ["Eksempel Kommune", null, 0],
      ["Jobcenter", "Eksempel Kommune", 1],
      ["Mette Eksempel", "Jobcenter", 2],
    ]);
    // Under itself, directly or through a child: refused, nothing saved.
    await expect(updateEntity(ctx, "contact", String(kommune.id), { parent_id: String(mette.id) })).rejects.toThrow("under sig selv");
    await expect(updateEntity(ctx, "contact", String(kommune.id), { parent_id: String(kommune.id) })).rejects.toThrow("under sig selv");
    expect((await archive.db.select<{ parent_id: string | null }>("SELECT parent_id FROM contact WHERE id = ?", [String(kommune.id)]))[0]!.parent_id).toBeNull();
    // A contact whose parent is archived stays in the list at the top level.
    await archiveEntity(ctx, "contact", String(jobcenter.id));
    expect((await contactTree(archive.db)).find((c) => c.id === mette.id)).toMatchObject({ path: "Mette Eksempel", depth: 0 });
    // The caseworker is found by searching for the municipality's child unit.
    expect((await search(archive.db, "Sagsbehandler")).map((h) => h.title)).toEqual(["Mette Eksempel"]);
  });
});

async function setup() {
  const { env, archive } = await newArchive();
  const ctx = ctxFor(env, archive);
  const kommune = await createEntity(ctx, "contact", { name: "Eksempel Kommune", kind: "other" });
  const mette = await createEntity(ctx, "contact", { name: "Mette Eksempel", kind: "other", parent_id: String(kommune.id), role: "Sagsbehandler" });
  const psykolog = await createEntity(ctx, "contact", { name: "Peter Psykolog", kind: "doctor" });
  const child = await createEntity(ctx, "person", { name: "Emil Eksempel" });
  return { env, archive, ctx, kommune, mette, psykolog, child };
}

describe("cases, contacts and the log", () => {
  it("holds several contacts per case and finds cases by a body or anyone under it", async () => {
    const { archive, ctx, kommune, mette, psykolog, child } = await setup();
    const c = await createCase(ctx, { title: " Udredning af Emil ", category: "assessment", contact_id: String(kommune.id), person_id: String(child.id), reference: "S-123", opened_date: "2026-10-01" });
    expect(c.title).toBe("Udredning af Emil");
    await addCaseContact(ctx, String(c.id), String(mette.id));
    await addCaseContact(ctx, String(c.id), String(psykolog.id), "Psykolog i PPR");
    await addCaseContact(ctx, String(c.id), String(psykolog.id), "Psykolog");
    const contacts = await caseContacts(archive.db, String(c.id));
    expect(contacts.map((k) => [k.path, k.role])).toEqual([
      ["Eksempel Kommune › Mette Eksempel", "Sagsbehandler"],
      ["Peter Psykolog", "Psykolog"],
    ]);
    const other = await createCase(ctx, { title: "Reklamation over vaskemaskine", category: "complaint", opened_date: "2026-11-01" });
    expect((await listCases(archive.db, { userId: null, contactId: String(kommune.id) })).map((x) => x.title)).toEqual(["Udredning af Emil"]);
    expect((await listCases(archive.db, { userId: null, contactId: String(psykolog.id) })).map((x) => x.title)).toEqual(["Udredning af Emil"]);
    expect((await listCases(archive.db, { userId: null, category: "complaint" })).map((x) => x.id)).toEqual([other.id]);
    const row = await getCase(archive.db, String(c.id), null);
    expect(row).toMatchObject({ organization: "Eksempel Kommune", person: "Emil Eksempel", contacts: 2, entries: 0 });
    // The case is found by the name of one of its contacts.
    expect((await search(archive.db, "Psykolog")).map((h) => h.type)).toContain("comm_case");
    await removeCaseContact(ctx, String(c.id), String(psykolog.id));
    expect(await caseContacts(archive.db, String(c.id))).toHaveLength(1);
    expect((await search(archive.db, "Peter")).map((h) => h.type)).not.toContain("comm_case");
  });

  it("logs entries, moves a case between open and waiting and dates the closing", async () => {
    const { env, archive, ctx, kommune, mette } = await setup();
    const c = await createCase(ctx, { title: "Kontanthjælp", category: "municipality", contact_id: String(kommune.id), opened_date: "2026-10-01" });
    const id = String(c.id);
    await createEntry(ctx, { case_id: id, entry_date: "2026-10-02", direction: "out", channel: "digital_post", contact_id: String(mette.id), subject: "Ansøgning sendt" }, { waitForReply: true });
    expect((await getCase(archive.db, id, null))!.status).toBe("waiting");
    await createEntity(ctx, "comm_entry", { case_id: id, entry_date: "2026-10-20", direction: "in", channel: "letter", contact_id: String(mette.id), subject: "Partshøring", summary: "Svar senest 1.11." });
    expect((await getCase(archive.db, id, null))!.status).toBe("open");
    await markWaiting(ctx, id);
    expect((await getCase(archive.db, id, null))!.status).toBe("waiting");
    const entries = await listEntries(archive.db, id);
    expect(entries.map((e) => [e.entry_date, e.subject, e.contact])).toEqual([
      ["2026-10-20", "Partshøring", "Eksempel Kommune › Mette Eksempel"],
      ["2026-10-02", "Ansøgning sendt", "Eksempel Kommune › Mette Eksempel"],
    ]);
    expect((await search(archive.db, "partshøring")).map((h) => h.type)).toEqual(["comm_entry"]);
    await expect(createEntry(ctx, { case_id: id, entry_date: "2026-10-21", subject: "  " })).rejects.toThrow("Skriv et emne");
    await updateEntity(ctx, "comm_case", id, { status: "closed" });
    expect((await getCase(archive.db, id, null))!.closed_date).toBe(env.clock.today());
    expect(await listCases(archive.db, { userId: null, status: "active" })).toEqual([]);
  });

  it("attaches documents to an entry and keeps them when the entry is deleted", async () => {
    const { env, archive, ctx } = await setup();
    const c = await createCase(ctx, { title: "Skole", category: "school", opened_date: "2026-10-01" });
    const e = await createEntry(ctx, { case_id: String(c.id), entry_date: "2026-10-05", direction: "in", channel: "email", subject: "Referat fra møde" });
    const src = await writeTempFile("referat.eml", "From: skole@example.invalid\r\nSubject: Referat\r\n\r\nReferat fra mødet.\r\n");
    const { document } = await importDocument(env, archive, ctx, src, { source: "drop" });
    await linkDocument(ctx, { document_id: String(document.id), target_type: "comm_entry", target_id: String(e.id), role: "report" });
    expect((await listEntries(archive.db, String(c.id)))[0]!.documents).toBe(1);
    expect(await documentsFor(archive.db, "comm_entry", String(e.id))).toHaveLength(1);
    expect(await deleteEntry(ctx, String(e.id))).toBe(true);
    expect(await listEntries(archive.db, String(c.id))).toEqual([]);
    expect(await documentsFor(archive.db, "comm_entry", String(e.id))).toEqual([]);
    expect((await listDocuments(archive.db, {})).map((d) => d.id)).toContain(document.id);
    expect(await archive.db.select("SELECT action FROM audit_log WHERE entity_type = 'comm_entry' ORDER BY at")).toEqual([{ action: "create" }, { action: "delete" }]);
  });
});

describe("communication on the timeline and Overblik", () => {
  it("shows entries and deadlines as events, and deadlines and waiting cases on Overblik", async () => {
    const { archive, ctx, kommune } = await setup();
    const c = await createCase(ctx, { title: "Jobsøgning", category: "job_search", contact_id: String(kommune.id), opened_date: "2026-11-01", next_date: "2026-11-20", next_action: "Ring og hør" });
    await createEntry(ctx, { case_id: String(c.id), entry_date: "2026-11-10", direction: "out", channel: "email", subject: "Ansøgning", contact_id: String(kommune.id) });
    const waiting = await createCase(ctx, { title: "Bank", category: "bank", status: "waiting", opened_date: "2026-11-01" });
    await createCase(ctx, { title: "Lukket", category: "other", status: "closed", opened_date: "2026-11-01", next_date: "2026-11-21" });
    const events = await timelineEvents(archive.db, { from: "2026-11-01", to: "2026-11-30", today: "2026-11-24", userId: null, kinds: ["communication"] });
    expect(events.map((e) => [e.start, e.title, e.detail, e.status, e.ref.type])).toEqual([
      ["2026-11-10", "Ansøgning", "Jobsøgning · Til Eksempel Kommune", null, "comm_case"],
      ["2026-11-20", "Frist: Jobsøgning", "Ring og hør", "overdue", "comm_case"],
    ]);
    // On by default in the calendar and the timeline.
    expect((await timelineEvents(archive.db, { from: "2026-11-01", to: "2026-11-30", today: "2026-11-24", userId: null })).some((e) => e.kind === "communication")).toBe(true);
    const o = await commOverview(archive.db, { today: "2026-11-24", userId: null });
    expect(o.due.map((x) => x.id)).toEqual([c.id]);
    expect(o.waiting.map((x) => x.id)).toEqual([waiting.id]);
    expect(o.active).toBe(2);
  });
});

describe("private cases", () => {
  it("are only shown to their owner: list, timeline, Overblik, search and writes", async () => {
    const { archive, ctx } = await setup();
    const anna = (await createUser(ctx, { name: "Anna", createPerson: false })).user;
    const bo = (await createUser(ctx, { name: "Bo", createPerson: false })).user;
    const annaCtx = { ...ctx, userId: String(anna.id) };
    const boCtx = { ...ctx, userId: String(bo.id) };
    const c = await createCase(annaCtx, { title: "Egen udredning", category: "assessment", opened_date: "2026-11-01", next_date: "2026-11-25", private_user_id: String(anna.id) });
    await createEntry(annaCtx, { case_id: String(c.id), entry_date: "2026-11-05", direction: "in", channel: "letter", subject: "Indkaldelse til samtale" });
    const range = { from: "2026-11-01", to: "2026-11-30", today: "2026-11-24", kinds: ["communication" as const] };
    expect((await listCases(archive.db, { userId: String(anna.id) })).map((x) => x.title)).toEqual(["Egen udredning"]);
    expect(await listCases(archive.db, { userId: String(bo.id) })).toEqual([]);
    expect(await getCase(archive.db, String(c.id), String(bo.id))).toBeNull();
    expect(await timelineEvents(archive.db, { ...range, userId: String(bo.id) })).toEqual([]);
    expect(await timelineEvents(archive.db, { ...range, userId: String(anna.id) })).toHaveLength(2);
    expect((await commOverview(archive.db, { today: "2026-11-24", userId: String(bo.id) })).active).toBe(0);
    expect(await search(archive.db, "udredning")).toEqual([]);
    expect(await search(archive.db, "indkaldelse")).toEqual([]);
    await expect(createEntry(boCtx, { case_id: String(c.id), entry_date: "2026-11-06", subject: "Kigger med" })).rejects.toThrow("privat");
    // Shared again: visible to all and searchable, with its entries.
    await updateEntity(annaCtx, "comm_case", String(c.id), { private_user_id: null });
    expect((await listCases(archive.db, { userId: String(bo.id) })).map((x) => x.title)).toEqual(["Egen udredning"]);
    expect((await search(archive.db, "indkaldelse")).map((h) => h.type)).toEqual(["comm_entry"]);
  });
});

describe("AI and MCP", () => {
  it("never see cases, entries or documents linked only to them (AFVIGELSER F60)", async () => {
    const { env, archive, ctx, kommune } = await setup();
    const c = await createCase(ctx, { title: "Hemmelig udredning", category: "assessment", contact_id: String(kommune.id), opened_date: "2026-11-01" });
    const e = await createEntry(ctx, { case_id: String(c.id), entry_date: "2026-11-02", direction: "in", channel: "letter", subject: "Hemmeligt brev" });
    const src = await writeTempFile("brev.eml", "From: kommune@example.invalid\r\nSubject: Hemmeligt brev\r\n\r\nIndhold.\r\n");
    const { document } = await importDocument(env, archive, ctx, src, { source: "drop" });
    await linkDocument(ctx, { document_id: String(document.id), target_type: "comm_entry", target_id: String(e.id), role: "letter" });
    const deps = { env, archive, clientName: "test" };
    const text = (r: { content: unknown[] }) => JSON.stringify(r.content);
    for (const id of [String(c.id), String(e.id), String(document.id)]) {
      const r = await runTool(deps, "get", { ref: id });
      expect(r.isError, id).toBe(true);
      expect(text(r)).not.toContain("Hemmelig");
    }
    expect(text(await runTool(deps, "search", { q: "Hemmelig" }))).not.toContain("Hemmelig");
    // The municipality itself is an ordinary contact.
    expect(text(await runTool(deps, "get", { ref: String(kommune.id) }))).toContain("Eksempel Kommune");
  });
});
