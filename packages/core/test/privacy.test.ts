import { describe, expect, it } from "vitest";
import { join } from "node:path";
import {
  canSee,
  createEntity,
  createGift,
  createManualTransaction,
  createOutsidePerson,
  createUser,
  dashboard,
  generateInsuranceReport,
  getSchemaVersion,
  hiddenFor,
  importDocument,
  linkDocument,
  migrate,
  readAiAccess,
  reportItems,
  search,
  timelineEvents,
  updateEntity,
  withoutHidden,
  listEntities,
} from "../src";
import { ctxFor, fixedClock, newArchive, tempDir, testEnv, writeTempFile } from "./helpers";
import { migrations } from "../src/db/migrations.generated";

describe("migration 0029 – private with an end date", () => {
  it("adds the mark to items and gifts and checks the date", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v28.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 28));
    await db.execute("INSERT INTO item (id, name, created_at, updated_at) VALUES ('00000000-0000-4000-8000-000000000001', 'Kaffemaskine', 'x', 'x')");
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 29));
    expect(await getSchemaVersion(db)).toBe(29);
    expect(await db.select("SELECT name, private_user_id, private_until FROM item")).toEqual([{ name: "Kaffemaskine", private_user_id: null, private_until: null }]);
    await expect(db.execute("UPDATE item SET private_until = '24-12-2026'")).rejects.toThrow();
    await expect(db.execute("UPDATE gift SET private_until = 'jul'")).resolves.toBeDefined(); // no rows
  });
});

async function setup() {
  const clock = fixedClock("2026-12-14T10:00:00.000Z");
  const { env, archive } = await newArchive(testEnv({ clock }));
  const admin = ctxFor(env, archive);
  const anna = (await createUser(admin, { name: "Anna", createPerson: false })).user;
  const bo = (await createUser(admin, { name: "Bo", createPerson: false })).user;
  const asAnna = ctxFor(env, archive, String(anna.id));
  const asBo = ctxFor(env, archive, String(bo.id));
  return { env, archive, clock, anna: String(anna.id), bo: String(bo.id), asAnna, asBo };
}

describe("private items and gifts (schemaVersion 29)", () => {
  it("hides a private item, its components, documents, transactions and gifts from other users until the end date", async () => {
    const { env, archive, clock, anna, bo, asAnna } = await setup();
    const db = archive.db;
    const watch = await createEntity(asAnna, "item", { name: "Ur til Bo", private_user_id: anna, private_until: "2026-12-24" });
    const strap = await createEntity(asAnna, "item", { name: "Ekstra rem", parent_item_id: String(watch.id) });
    const kettle = await createEntity(asAnna, "item", { name: "Elkedel" });
    const doc = await importDocument(env, archive, asAnna, await writeTempFile("kvittering-ur.pdf", "%PDF kvittering ur"), { source: "drop" });
    await linkDocument(asAnna, { document_id: String(doc.document.id), target_type: "item", target_id: String(watch.id), role: "receipt" });
    const accountId = String((await createEntity(asAnna, "account", { name: "Budget" })).id);
    const tx = await createManualTransaction(asAnna, { accountId, bookingDate: "2026-12-10", text: "Urmager", amountMinor: -199900 });
    await createEntity(asAnna, "transaction_link", { transaction_id: String(tx.id), target_type: "item", target_id: String(watch.id) } as never);
    const person = await createOutsidePerson(asAnna, "Bo Eksempel");
    const gift = await createGift(asAnna, { person_id: String(person.id), title: "Ur", gift_date: "2026-12-24", item_id: String(watch.id) });

    const forBo = await hiddenFor(db, bo, "2026-12-14");
    expect([...forBo.items].sort()).toEqual([String(watch.id), String(strap.id)].sort());
    expect([...forBo.documents]).toEqual([String(doc.document.id)]);
    expect([...forBo.transactions]).toEqual([String(tx.id)]);
    expect([...forBo.gifts]).toEqual([String(gift.id)]);
    expect((await hiddenFor(db, anna, "2026-12-14")).empty).toBe(true);
    expect(withoutHidden(forBo, "item", await listEntities(db, "item")).map((i) => i.name)).toEqual(["Elkedel"]);

    // Search, Overblik, the calendar and the insurance report leave it out for Bo, not for Anna.
    expect((await search(db, "Ur", { hidden: forBo })).map((h) => h.id)).not.toContain(String(watch.id));
    expect((await search(db, "Ur", {})).map((h) => h.id)).toContain(String(watch.id));
    // A task about the item (e.g. its complaint deadline) is hidden in the search too.
    const task = await createEntity(asAnna, "task", { title: "Ur til Bo: pak ind", module: "home", target_type: "item", target_id: String(watch.id) } as never);
    expect((await search(db, "pak", { hidden: forBo })).map((h) => h.id)).not.toContain(String(task.id));
    expect((await search(db, "pak", {})).map((h) => h.id)).toContain(String(task.id));
    const events = (u: string, today = "2026-12-14") => timelineEvents(db, { from: "2026-12-01", to: "2026-12-31", kinds: ["gift"], today, userId: u });
    expect(await events(bo)).toEqual([]);
    expect((await events(anna)).map((e) => e.ref.id)).toEqual([String(gift.id)]);
    expect((await reportItems(db, { hidden: forBo })).map((i) => i.name)).toEqual(["Elkedel"]);
    expect((await reportItems(db, {})).map((i) => i.name).sort()).toEqual(["Ekstra rem", "Elkedel", "Ur til Bo"]);
    await updateEntity(asAnna, "item", String(kettle.id), { purchase_price_minor: 29900 });
    await updateEntity(asAnna, "item", String(watch.id), { purchase_price_minor: 199900 });
    const missing = (u: string) => dashboard(db, { today: "2026-12-14", userId: u }).then((d) => d.missing.itemsWithoutReceipt.map((i) => i.name));
    expect(await missing(bo)).toEqual(["Elkedel"]);
    expect(await missing(anna)).toEqual(["Elkedel"]); // the watch has a receipt

    // The day after the end date everyone sees it again; the mark itself stays.
    expect((await hiddenFor(db, bo, "2026-12-24")).items.has(String(watch.id))).toBe(true);
    expect((await hiddenFor(db, bo, "2026-12-25")).empty).toBe(true);
    expect((await events(bo, "2026-12-25")).length).toBe(1);
    // Others may change it again once it has expired.
    clock.set("2026-12-25T10:00:00.000Z");
    expect(await updateEntity(ctxFor(env, archive, bo), "item", String(watch.id), { notes: "Pakket ud" })).toMatchObject({ notes: "Pakket ud" });
    expect(await db.select("SELECT private_user_id, private_until FROM item WHERE id = ?", [String(watch.id)])).toEqual([{ private_user_id: anna, private_until: "2026-12-24" }]);
  });

  it("hides a private gift and the item it points to", async () => {
    const { archive, anna, bo, asAnna } = await setup();
    const book = await createEntity(asAnna, "item", { name: "Bog" });
    const person = await createOutsidePerson(asAnna, "Bo Eksempel");
    const gift = await createGift(asAnna, { person_id: String(person.id), title: "Bog", gift_date: "2026-12-24", item_id: String(book.id), private_user_id: anna });
    const forBo = await hiddenFor(archive.db, bo, "2026-12-14");
    expect([...forBo.gifts]).toEqual([String(gift.id)]);
    expect([...forBo.items]).toEqual([String(book.id)]);
  });

  it("only lets a user mark a post private for themselves and keeps others from changing it", async () => {
    const { anna, bo, asAnna, asBo } = await setup();
    await expect(createEntity(asAnna, "item", { name: "Gave", private_user_id: bo })).rejects.toThrow(/dig selv/);
    await expect(createEntity(asAnna, "item", { name: "Gave", private_until: "2026-12-24" })).rejects.toThrow(/Privat/);
    const gift = await createEntity(asAnna, "item", { name: "Gave", private_user_id: anna, private_until: "2026-12-24" });
    await expect(updateEntity(asBo, "item", String(gift.id), { name: "Andet" })).rejects.toThrow(/privat for en anden/);
    // Removing the mark removes the end date.
    expect(await updateEntity(asAnna, "item", String(gift.id), { private_user_id: null })).toMatchObject({ private_user_id: null, private_until: null });
    // After the end date others may change it again.
    const old = await createEntity(asAnna, "item", { name: "Gammel gave", private_user_id: anna, private_until: "2026-12-01" });
    expect(await updateEntity(asBo, "item", String(old.id), { name: "Gammel gave (pakket ud)" })).toMatchObject({ name: "Gammel gave (pakket ud)" });
  });

  it("hides private posts from the AI unless it acts as their owner", async () => {
    const { archive, anna, bo, asAnna } = await setup();
    const db = archive.db;
    const watch = await createEntity(asAnna, "item", { name: "Ur", private_user_id: anna });
    const access = await readAiAccess(db);
    access.asUserId = bo;
    access.privacy = await hiddenFor(db, bo, "2026-12-14");
    expect(await canSee(db, access, "item", watch)).toBe(false);
    expect(await canSee(db, access, "task", { id: "t", target_type: "item", target_id: watch.id })).toBe(false);
    access.asUserId = anna;
    access.privacy = await hiddenFor(db, anna, "2026-12-14");
    expect(await canSee(db, access, "item", watch)).toBe(true);
  });

  it("leaves private items out of the insurance report PDF for other users", async () => {
    const { env, archive, anna, bo, asAnna } = await setup();
    await createEntity(asAnna, "item", { name: "Ur", private_user_id: anna, purchase_price_minor: 100000 });
    await createEntity(asAnna, "item", { name: "Elkedel", purchase_price_minor: 30000 });
    const r = await generateInsuranceReport(env, archive, { hidden: await hiddenFor(archive.db, bo, "2026-12-14") }, { today: "2026-12-14" });
    expect(r.items).toBe(1);
    expect(r.totalMinor).toBe(30000);
  });
});
