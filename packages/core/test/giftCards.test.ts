import { describe, expect, it } from "vitest";
import { join } from "node:path";
import {
  archiveEntity,
  createEntity,
  createGift,
  createOutsidePerson,
  createUser,
  documentLinkSummaries,
  documentVisible,
  getSchemaVersion,
  giftCardOverview,
  giftCardStatus,
  giftSummary,
  hiddenFor,
  importDocument,
  linkDocument,
  listDocuments,
  listGiftCards,
  migrate,
  neverAi,
  readAiAccess,
  renameTextListValue,
  search,
  spendGiftCard,
  textListValues,
  timelineEvents,
  updateEntity,
  withoutHidden,
} from "../src";
import { migrations } from "../src/db/migrations.generated";
import { ctxFor, newArchive, tempDir, testEnv, writeTempFile } from "./helpers";

const TODAY = "2026-11-24";

describe("migration 0042 – gift cards", () => {
  it("keeps the existing document links and allows photos on gifts and gift cards", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v41.sqlite"));
    const now = () => env.clock.nowIso();
    await migrate(db, now, migrations.filter((m) => m.version <= 41));
    await db.execute("INSERT INTO document (id, sha256, filename, ext, mime, size_bytes, source, created_at) VALUES ('d1', 'x', 'a.pdf', 'pdf', 'application/pdf', 1, 'drop', 'x')");
    await db.execute("INSERT INTO document_link (document_id, target_type, target_id, role) VALUES ('d1', 'event', 'e1', 'ticket')");
    const link = (type: string) => db.execute(`INSERT INTO document_link (document_id, target_type, target_id, role) VALUES ('d1', '${type}', 'g1', 'photo')`);
    await expect(link("gift_card")).rejects.toThrow();
    await migrate(db, now, migrations.filter((m) => m.version <= 42));
    expect(await getSchemaVersion(db)).toBe(42);
    await link("gift_card");
    await link("gift");
    expect((await db.select<{ t: string }>("SELECT target_type AS t FROM document_link ORDER BY target_type")).map((r) => r.t)).toEqual(["event", "gift", "gift_card"]);
  });
});

describe("gift cards (schemaVersion 42)", () => {
  it("a received card starts with the whole amount, is spent in parts, and is used at zero", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const card = await createEntity(ctx, "gift_card", { title: "Boghandel", amount_minor: 50000 });
    const id = String(card.id);
    expect(card).toMatchObject({ direction: "received", balance_minor: 50000, used_date: null });
    // A corrected amount moves the balance while nothing is spent.
    expect(await updateEntity(ctx, "gift_card", id, { amount_minor: 40000, balance_minor: 50000 })).toMatchObject({ balance_minor: 40000 });
    expect(await spendGiftCard(ctx, id, 15000)).toMatchObject({ balance_minor: 25000, used_date: null });
    expect(await updateEntity(ctx, "gift_card", id, { notes: "x" })).toMatchObject({ balance_minor: 25000 });
    await expect(spendGiftCard(ctx, id, 25001)).rejects.toThrow(/ikke så meget/);
    await expect(spendGiftCard(ctx, id, 0)).rejects.toThrow(/over 0/);
    await expect(updateEntity(ctx, "gift_card", id, { balance_minor: 40001 })).rejects.toThrow(/Restbeløbet/);
    expect(await spendGiftCard(ctx, id, 25000)).toMatchObject({ balance_minor: 0, used_date: TODAY });
    await expect(spendGiftCard(ctx, id, null)).rejects.toThrow(/allerede brugt/);
    expect(await updateEntity(ctx, "gift_card", id, { balance_minor: 100 })).toMatchObject({ used_date: null });
    expect(await spendGiftCard(ctx, id, null)).toMatchObject({ balance_minor: 0, used_date: TODAY });
  });

  it("a card without an amount is only used or not, and a given card has no balance", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const spa = String((await createEntity(ctx, "gift_card", { title: "Spaophold" })).id);
    await expect(spendGiftCard(ctx, spa, 100)).rejects.toThrow(/beløb først/);
    expect(await spendGiftCard(ctx, spa, null)).toMatchObject({ balance_minor: null, used_date: TODAY });
    expect(await updateEntity(ctx, "gift_card", spa, { used_date: null })).toMatchObject({ used_date: null });
    const given = await createEntity(ctx, "gift_card", { title: "Biograf", direction: "given", amount_minor: 20000, balance_minor: 20000 });
    expect(given).toMatchObject({ balance_minor: null });
    await expect(spendGiftCard(ctx, String(given.id), null)).rejects.toThrow(/I har fået/);
    await expect(createEntity(ctx, "gift_card", { title: "x", card_date: "2026-02-01", expiry_date: "2026-01-01" })).rejects.toThrow(/Udløbsdatoen/);
    await expect(createEntity(ctx, "gift_card", { title: "x", amount_minor: 0 })).rejects.toThrow(/over 0/);
  });

  it("the status follows the expiry date and what is left; Overblik gets the ones that expire soon", async () => {
    const c = { direction: "received", used_date: null, expiry_date: null, amount_minor: 100, balance_minor: 100 } as const;
    expect(giftCardStatus(c, TODAY)).toBe("unused");
    expect(giftCardStatus({ ...c, balance_minor: 50 }, TODAY)).toBe("partly");
    expect(giftCardStatus({ ...c, expiry_date: TODAY }, TODAY)).toBe("expiring");
    expect(giftCardStatus({ ...c, expiry_date: "2026-11-23" }, TODAY)).toBe("expired");
    expect(giftCardStatus({ ...c, expiry_date: "2026-11-23", used_date: "2026-11-01" }, TODAY)).toBe("used");
    expect(giftCardStatus({ ...c, expiry_date: "2027-01-23" }, TODAY)).toBe("expiring");
    expect(giftCardStatus({ ...c, expiry_date: "2027-01-24" }, TODAY)).toBe("unused");
    expect(giftCardStatus({ ...c, direction: "given", expiry_date: "2026-01-01" }, TODAY)).toBe("given");

    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const house = await createEntity(ctx, "property", { name: "Hus", kind: "house" });
    const office = await createEntity(ctx, "location", { property_id: String(house.id), name: "Kontor" });
    const add = (title: string, data: object) => createEntity(ctx, "gift_card", { title, ...data } as never);
    await add("Uden dato", { amount_minor: 10000 });
    await add("Snart", { amount_minor: 20000, expiry_date: "2026-12-20", location_id: String(office.id), location_note: "øverste skuffe" });
    await add("Udløbet", { amount_minor: 30000, expiry_date: "2026-11-01" });
    await add("Givet", { amount_minor: 40000, direction: "given", expiry_date: "2026-12-01" });
    const old = await add("Arkiveret", { amount_minor: 50000, expiry_date: "2026-12-01" });
    await archiveEntity(ctx, "gift_card", String(old.id));
    const cards = await listGiftCards(archive.db);
    expect(cards.map((x) => x.title)).toEqual(["Udløbet", "Givet", "Snart", "Uden dato"]);
    expect(cards.find((x) => x.title === "Snart")!.place).toBe("Kontor · øverste skuffe");
    const o = giftCardOverview(cards, TODAY);
    expect([o.expiring.map((x) => x.title), o.usable, o.balance_minor]).toEqual([["Snart"], 2, 30000]);
    const events = await timelineEvents(archive.db, { from: "2026-10-01", to: "2026-12-31", today: TODAY, userId: null });
    expect(events.filter((e) => e.kind === "gift_card").map((e) => [e.title, e.start, e.status])).toEqual([
      ["Gavekort udløber: Udløbet", "2026-11-01", "overdue"],
      ["Gavekort udløber: Snart", "2026-12-20", "open"],
    ]);
  });

  it("the code and PIN are not in the audit log or the search index, and cards and their photos are not shared with AI", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const card = await createEntity(ctx, "gift_card", { title: "Sportsbutik", card_code: "HEMKODE123", card_pin: "9876543" });
    const id = String(card.id);
    await updateEntity(ctx, "gift_card", id, { card_code: "HEMKODE456" });
    const audit = JSON.stringify(await archive.db.select("SELECT diff_json FROM audit_log WHERE entity_type = 'gift_card'"));
    expect(audit).toContain("Sportsbutik");
    expect(audit).not.toMatch(/HEMKODE|9876543/);
    expect(await search(archive.db, "HEMKODE456")).toEqual([]);
    expect((await search(archive.db, "Sportsbutik")).map((h) => [h.type, h.module])).toEqual([["gift_card", "gifts"]]);
    const { document } = await importDocument(env, archive, ctx, await writeTempFile("kort.pdf", "%PDF-1.4 kort"), { source: "drop" });
    await linkDocument(ctx, { document_id: String(document.id), target_type: "gift_card", target_id: id, role: "photo" });
    expect((await listGiftCards(archive.db))[0]).toMatchObject({ card_code: "HEMKODE456", documents: 1 });
    expect((await documentLinkSummaries(archive.db)).get(String(document.id))).toEqual([{ type: "gift_card", id, role: "photo", name: "Sportsbutik" }]);
    expect(neverAi("gift_card")).toBe(true);
    expect(await documentVisible(archive.db, await readAiAccess(archive.db), String(document.id))).toBe(false);
  });

  it("a private card or gift hides its photos from other users until the end date", async () => {
    const { env, archive } = await newArchive();
    const admin = ctxFor(env, archive);
    const anna = String((await createUser(admin, { name: "Anna", createPerson: false })).user.id);
    const bo = String((await createUser(admin, { name: "Bo", createPerson: false })).user.id);
    const asAnna = ctxFor(env, archive, anna);
    const mark = { private_user_id: anna, private_until: "2026-12-24" };
    const card = String((await createEntity(asAnna, "gift_card", { title: "Hemmeligt kort", direction: "given", expiry_date: "2026-12-10", ...mark })).id);
    const friend = await createOutsidePerson(asAnna, "Ven");
    const gift = String((await createGift(asAnna, { person_id: String(friend.id), title: "Hemmelig gave", gift_date: "2026-12-24", ...mark })).id);
    for (const [type, id] of [["gift_card", card], ["gift", gift]] as const) {
      const { document } = await importDocument(env, archive, asAnna, await writeTempFile(`${type}.pdf`, `%PDF-1.4 ${type}`), { source: "drop" });
      await linkDocument(asAnna, { document_id: String(document.id), target_type: type, target_id: id, role: "photo" });
    }
    const seen = async (userId: string, day: string) => {
      const hidden = await hiddenFor(archive.db, userId, day);
      return [(await listGiftCards(archive.db, { hidden })).length, withoutHidden(hidden, "document", await listDocuments(archive.db)).length];
    };
    expect(await seen(anna, TODAY)).toEqual([1, 2]);
    expect(await seen(bo, TODAY)).toEqual([0, 0]);
    expect(await seen(bo, "2026-12-25")).toEqual([1, 2]);
    expect(await search(archive.db, "Hemmeligt", { hidden: await hiddenFor(archive.db, bo, TODAY) })).toEqual([]);
    await expect(spendGiftCard(ctxFor(env, archive, bo), card, null)).rejects.toThrow();
    await expect(updateEntity(ctxFor(env, archive, bo), "gift_card", card, { title: "x" })).rejects.toThrow(/privat/);
  });

  it("gift cards count in the summary per person and share the list of occasions", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const mia = String((await createOutsidePerson(ctx, "Mia")).id);
    await createGift(ctx, { person_id: mia, title: "Bog", gift_date: "2025-12-24", amount_minor: 10000, occasion: "Jul" });
    const card = await createEntity(ctx, "gift_card", { title: "Biograf", direction: "given", person_id: mia, amount_minor: 20000, card_date: "2026-05-01", occasion: "Studentergave" });
    await createEntity(ctx, "gift_card", { title: "Uden dato", person_id: mia });
    expect(await giftSummary(archive.db)).toMatchObject([{ given: 2, received: 1, given_minor: 30000, last_given: "2026-05-01" }]);
    expect(await giftSummary(archive.db, { year: 2026 })).toMatchObject([{ given: 1, received: 0, given_minor: 20000 }]);
    expect((await textListValues(archive.db, "gift_occasion")).find((v) => v.value === "Studentergave")).toMatchObject({ used: 1 });
    await renameTextListValue(ctx, "gift_occasion", "Studentergave", "Student");
    expect(await archive.db.select("SELECT occasion FROM gift_card WHERE id = ?", [String(card.id)])).toEqual([{ occasion: "Student" }]);
  });
});
