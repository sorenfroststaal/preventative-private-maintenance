import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, promises as fsp, writeFileSync, mkdirSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { request as httpRequest } from "node:http";
import { X509Certificate } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEntity, createPairingCode, createUser, importDocument, linkDocument, localDate, makeCtx, openArchiveForAi, type Archive } from "@ppm/core";
import { nodeEnv } from "@ppm/core/node";
import { createDemoArchive } from "../../core/scripts/seed";
import { startMobileServer } from "../src/mobile/server";

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const f of cleanup.splice(0)) await f();
});

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- API responses of various shapes
type AnyJson = any;
let nextPort = 47300 + Math.floor(Math.random() * 400) * 2;

async function setup() {
  const now = new Date("2026-11-24T10:00:00.000Z");
  const env = nodeEnv({ clock: { nowIso: () => now.toISOString(), today: () => localDate(now), now: () => new Date(now) } });
  const dir = mkdtempSync(join(tmpdir(), "ppm-mobile-"));
  const info = await createDemoArchive(env, join(dir, "arkiv"));
  const archive: Archive = await openArchiveForAi(env, info.root);
  const staticDir = join(dir, "static");
  mkdirSync(staticDir);
  writeFileSync(join(staticDir, "index.html"), "<!doctype html><title>PPM mobil</title>");
  const port = (nextPort += 2);
  const s = await startMobileServer({ env, archive, staticDir, tlsDir: join(dir, "tls"), port, host: "127.0.0.1" });
  cleanup.push(async () => {
    await s.close();
    await archive.close();
    await fsp.rm(dir, { recursive: true, force: true });
  });
  const call = (method: string, path: string, opts: { token?: string; body?: unknown; raw?: Buffer } = {}) =>
    new Promise<{ status: number; body: AnyJson; headers: Record<string, unknown> }>((ok, fail) => {
      const data = opts.raw ?? (opts.body === undefined ? undefined : Buffer.from(JSON.stringify(opts.body)));
      const req = httpsRequest(
        { host: "127.0.0.1", port, path, method, ca: s.caCert, headers: { ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), ...(data ? { "content-length": data.length } : {}) } },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const b = Buffer.concat(chunks);
            const type = String(res.headers["content-type"] ?? "");
            ok({ status: res.statusCode ?? 0, headers: res.headers, body: type.includes("json") ? JSON.parse(b.toString()) : b });
          });
        },
      );
      req.on("error", fail);
      if (data) req.write(data);
      req.end();
    });
  const ctx = makeCtx(env, archive.db, info.annaUserId, "ui");
  return { s, port, call, ctx, env, archive, tlsDir: join(dir, "tls") };
}

describe("mobile web app server (iPhone, local network)", () => {
  it("serves HTTPS with a certificate from the local CA that iOS accepts (SAN, serverAuth, ≤ 825 days)", async () => {
    const { s, call, tlsDir } = await setup();
    const res = await call("GET", "/");
    expect(res.status).toBe(200);
    expect(String(res.body)).toContain("PPM mobil");
    const ca = new X509Certificate(s.caCert);
    expect(ca.ca).toBe(true);
    expect(s.caFingerprint).toBe(ca.fingerprint256);
    const server = new X509Certificate(await fsp.readFile(join(tlsDir, "server.crt")));
    expect(server.checkIssued(ca)).toBe(true);
    expect(server.verify(ca.publicKey)).toBe(true);
    expect(server.subjectAltName).toContain("IP Address:127.0.0.1");
    expect(server.keyUsage).toContain("1.3.6.1.5.5.7.3.1"); // serverAuth
    expect((Date.parse(server.validTo) - Date.parse(server.validFrom)) / 86_400_000).toBeLessThanOrEqual(825);
    expect(server.publicKey.asymmetricKeyDetails?.modulusLength).toBeGreaterThanOrEqual(2048);
    expect(server.ca).toBe(false);
  });

  it("requires pairing; a code gives a token; the token reads the overview and writes through core", async () => {
    const { call, ctx, archive, env } = await setup();
    expect((await call("GET", "/api/overview")).status).toBe(401);
    expect((await call("POST", "/api/pair", { body: { code: "AAAAAA", name: "x" } })).status).toBe(400);
    const { code } = await createPairingCode(ctx);
    const paired = await call("POST", "/api/pair", { body: { code, name: "Annas iPhone" } });
    expect(paired.status).toBe(200);
    const token = paired.body.token as string;
    const me = await call("GET", "/api/me", { token });
    expect(me.body).toMatchObject({ device: { name: "Annas iPhone" }, user: "Anna Eksempel" });

    const ov = await call("GET", "/api/overview", { token });
    expect(ov.status).toBe(200);
    expect(ov.body.overdue.length + ov.body.upcoming.length).toBeGreaterThan(0);
    expect([...ov.body.overdue, ...ov.body.upcoming].every((t: { module: string }) => t.module !== "health")).toBe(true);
    const task = (ov.body.overdue[0] ?? ov.body.upcoming[0]) as { occurrence: string };
    const done = await call("POST", `/api/occurrences/${task.occurrence}/complete`, { token });
    expect(done.status).toBe(200);
    expect((await archive.db.select<{ status: string }>("SELECT status FROM task_occurrence WHERE id = ?", [task.occurrence]))[0]!.status).toBe("done");

    const cal = await call("GET", "/api/calendar?from=2026-11-01&to=2026-12-31", { token });
    expect(cal.body.length).toBeGreaterThan(0);
    expect(cal.body.every((e: { kind: string }) => e.kind !== "health")).toBe(true);

    const shop = await call("GET", "/api/shopping?date=2026-11-24", { token });
    const first = shop.body.sections[0]?.items[0] as { id: string; checked: boolean } | undefined;
    if (first) {
      await call("POST", `/api/shopping/${first.id}`, { token, body: { checked: !first.checked } });
      expect((await archive.db.select<{ checked: number }>("SELECT checked FROM shopping_item WHERE id = ?", [first.id]))[0]!.checked).toBe(first.checked ? 0 : 1);
    }
    expect((await call("GET", "/api/meals?date=2026-11-24", { token })).body.entries.length).toBeGreaterThan(0);
    expect((await call("GET", "/api/search?q=opvask", { token })).body.length).toBeGreaterThan(0);

    // Upload a photo from the phone and link it to an item.
    const items = (await call("GET", "/api/items?q=sofa", { token })).body as { id: string }[];
    const up = await call("POST", `/api/upload?name=foto.png&item=${items[0]!.id}&role=photo`, { token, raw: PNG });
    expect(up.status).toBe(200);
    expect(up.body.linked).toBe(true);
    const detail = await call("GET", `/api/items/${items[0]!.id}`, { token });
    expect(detail.body.documents.some((d: { role: string }) => d.role === "photo")).toBe(true);
    const file = await call("GET", `/api/documents/${up.body.id}/file`, { token });
    expect(file.headers["content-type"]).toBe("image/png");

    // Documents linked to health records stay on the computer.
    const person = await createEntity(ctx, "person", { name: "Privat" });
    const visit = await createEntity(ctx, "health_visit", { person_id: String(person.id), visit_date: "2026-11-01", kind: "gp" });
    const tmp = join(mkdtempSync(join(tmpdir(), "ppm-mob-doc-")), "brev.pdf");
    writeFileSync(tmp, "%PDF-1.4 helbred");
    const { document } = await importDocument(env, archive, ctx, tmp, { source: "drop" });
    await linkDocument(ctx, { document_id: String(document.id), target_type: "health_visit", target_id: String(visit.id), role: "letter" });
    expect((await call("GET", `/api/documents/${document.id}/file`, { token })).status).toBe(403);
    expect((await call("GET", "/api/overview", { token: token.slice(0, -2) + "xx" })).status).toBe(401);
  });

  it("the phone creates and edits items, people outside the household, gifts and lendings through core", async () => {
    const { call, ctx, archive } = await setup();
    const { code } = await createPairingCode(ctx);
    const token = (await call("POST", "/api/pair", { body: { code, name: "Annas iPhone" } })).body.token as string;
    const opts = (await call("GET", "/api/options", { token })).body;
    expect(opts.locations.length).toBeGreaterThan(0);
    expect(opts.categories).toContain("Værktøj");
    expect(opts.occasions).toContain("Fødselsdag");

    // New item, then edit it; only allowed columns are written.
    const created = await call("POST", "/api/items", { token, body: { name: "Mobil-stige", category: "Værktøj", location_id: opts.locations[0].id, purchase_price_minor: 49900, archived_at: "2026-01-01" } });
    expect(created.status).toBe(200);
    const id = created.body.id as string;
    expect((await call("PATCH", `/api/items/${id}`, { token, body: { serial_number: "ST-77", brand: "" } })).status).toBe(200);
    expect(await archive.db.select("SELECT name, serial_number, brand, purchase_price_minor, archived_at FROM item WHERE id = ?", [id])).toEqual([
      { name: "Mobil-stige", serial_number: "ST-77", brand: null, purchase_price_minor: 49900, archived_at: null },
    ]);
    expect((await call("PATCH", `/api/items/${id}`, { token, body: { name: "" } })).status).toBe(400);
    expect((await call("PATCH", "/api/items/00000000-0000-4000-8000-000000000999", { token, body: { name: "x" } })).status).toBe(404);

    // A spare part as a component of the item, shown with the path.
    const part = await call("POST", "/api/items", { token, body: { name: "Mobil-trin", parent_item_id: id, component_role: "spare_part", quantity: 2, stock_status: "in_stock", part_number: "TR-1" } });
    expect(part.status).toBe(200);
    const withParts = (await call("GET", `/api/items/${id}`, { token })).body;
    expect(withParts.components).toEqual([{ id: part.body.id, name: "Mobil-trin", role: "spare_part", quantity: 2, stock: "in_stock", part_number: "TR-1", children: 0 }]);
    expect((await call("GET", `/api/items/${part.body.id}`, { token })).body.path).toEqual([{ id, name: "Mobil-stige" }]);
    expect((await call("PATCH", `/api/items/${id}`, { token, body: { parent_item_id: part.body.id } })).status).toBe(400);
    expect(((await call("GET", "/api/items?q=mobil-trin", { token })).body as { parent: string }[])[0]!.parent).toBe("Mobil-stige");

    // A friend outside the household borrows the item and gets a gift.
    expect((await call("POST", "/api/people", { token, body: { name: " " } })).status).toBe(400);
    const friend = (await call("POST", "/api/people", { token, body: { name: "Karl Ven", relation: "ven" } })).body as { id: string };
    expect(await archive.db.select("SELECT household FROM person WHERE id = ?", [friend.id])).toEqual([{ household: 0 }]);
    expect((await call("POST", "/api/lending", { token, body: { item_id: id, borrower_person_id: friend.id, due_date: "2026-12-01" } })).status).toBe(200);
    expect((await call("POST", "/api/lending", { token, body: { item_id: id, borrower_name: "Nabo" } })).status).toBe(400);
    const gift = await call("POST", "/api/gifts", { token, body: { person_id: friend.id, title: "Brætspil", occasion: "Fødselsdag", gift_date: "2026-11-20", amount_minor: 29900 } });
    expect(gift.status).toBe(200);
    expect((await call("PATCH", `/api/gifts/${gift.body.id}`, { token, body: { title: "Brætspillet Eksempel" } })).status).toBe(200);
    expect((await call("POST", "/api/gifts", { token, body: { person_id: friend.id, gift_date: "2026-11-20" } })).status).toBe(400);

    const people = (await call("GET", "/api/people", { token })).body as { id: string; household: number; gifts: number; lent: number }[];
    expect(people.find((p) => p.id === friend.id)).toMatchObject({ household: 0, gifts: 1, lent: 1 });
    const detail = (await call("GET", `/api/people/${friend.id}`, { token })).body;
    expect(detail.gifts.map((g: { title: string }) => g.title)).toEqual(["Brætspillet Eksempel"]);
    expect(detail.lendings.map((l: { thing: string; due: string }) => [l.thing, l.due])).toEqual([["Mobil-stige", "2026-12-01"]]);

    // The phone edits a person outside the household (name, relation, notes only), not the household.
    expect((await call("PATCH", `/api/people/${friend.id}`, { token, body: { name: " Karl Eksempel ", relation: "nabo", notes: "Str. L", household: 1 } })).status).toBe(200);
    expect(await archive.db.select("SELECT name, relation, notes, household FROM person WHERE id = ?", [friend.id])).toEqual([{ name: "Karl Eksempel", relation: "nabo", notes: "Str. L", household: 0 }]);
    expect((await call("GET", `/api/people/${friend.id}`, { token })).body.person).toMatchObject({ name: "Karl Eksempel", notes: "Str. L" });
    expect((await call("PATCH", `/api/people/${friend.id}`, { token, body: { name: "" } })).status).toBe(400);
    const own = await createEntity(ctx, "person", { name: "Husstand Eksempel", household: 1 });
    const refused = await call("PATCH", `/api/people/${own.id}`, { token, body: { name: "Andet navn" } });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/husstanden/);
    expect((await call("PATCH", "/api/people/00000000-0000-4000-8000-000000000999", { token, body: { name: "x" } })).status).toBe(404);
  });

  it("private items and gifts (schemaVersion 29) are only shown on the owner's phone, and the phone can mark its own", async () => {
    const { call, ctx, env, archive } = await setup();
    const bo = (await createUser(ctx, { name: "Testbruger Bo", createPerson: false })).user;
    const boCtx = makeCtx(env, archive.db, String(bo.id), "ui");
    const annaToken = (await call("POST", "/api/pair", { body: { code: (await createPairingCode(ctx)).code, name: "Annas iPhone" } })).body.token as string;
    const boToken = (await call("POST", "/api/pair", { body: { code: (await createPairingCode(boCtx)).code, name: "Bos iPhone" } })).body.token as string;

    // Anna buys a present on the go and marks it private until Christmas Eve.
    const made = await call("POST", "/api/items", { token: annaToken, body: { name: "Hemmeligt ur", private: true, private_until: "2026-12-24" } });
    expect(made.status).toBe(200);
    const id = made.body.id as string;
    expect(await archive.db.select("SELECT private_user_id, private_until FROM item WHERE id = ?", [id])).toEqual([{ private_user_id: ctx.userId, private_until: "2026-12-24" }]);
    expect((await call("GET", `/api/items/${id}`, { token: annaToken })).body.item.private).toBe(true);
    const names = async (token: string) => ((await call("GET", "/api/items", { token })).body as { name: string }[]).map((i) => i.name);
    expect(await names(annaToken)).toContain("Hemmeligt ur");
    expect(await names(boToken)).not.toContain("Hemmeligt ur");
    expect((await call("GET", `/api/items/${id}`, { token: boToken })).status).toBe(404);
    expect((await call("PATCH", `/api/items/${id}`, { token: boToken, body: { name: "Afsløret" } })).status).toBe(404);
    expect(((await call("GET", "/api/search?q=Hemmeligt", { token: boToken })).body as { id: string }[]).map((h) => h.id)).not.toContain(id);
    expect(((await call("GET", "/api/options", { token: boToken })).body.items as { id: string }[]).map((i) => i.id)).not.toContain(id);

    // A private gift: hidden on Bo's phone, the end date can be removed again from Anna's.
    const person = (await call("POST", "/api/people", { token: annaToken, body: { name: "Bo Eksempel" } })).body.id as string;
    const gift = await call("POST", "/api/gifts", { token: annaToken, body: { person_id: person, title: "Ur", gift_date: "2026-12-24", private: true } });
    expect(gift.status).toBe(200);
    expect((await call("GET", `/api/people/${person}`, { token: annaToken })).body.gifts.map((g: { private: boolean }) => g.private)).toEqual([true]);
    expect((await call("GET", `/api/people/${person}`, { token: boToken })).body.gifts).toEqual([]);
    expect((await call("PATCH", `/api/gifts/${gift.body.id}`, { token: annaToken, body: { private: false } })).status).toBe(200);
    expect((await call("GET", `/api/people/${person}`, { token: boToken })).body.gifts.map((g: { title: string }) => g.title)).toEqual(["Ur"]);
  });

  it("Lagerstatus on the phone: lists consumables, adjusts with a note, counts, checks off and marks to buy", async () => {
    const { call, ctx, archive } = await setup();
    const token = (await call("POST", "/api/pair", { body: { code: (await createPairingCode(ctx)).code, name: "Annas iPhone" } })).body.token as string;
    const list = (await call("GET", "/api/stock", { token })).body as { id: string; name: string; quantity: number }[];
    const filter = list.find((r) => r.name === "Kulfilter")!;
    expect(filter.quantity).toBe(2);
    const shelf = (await createEntity(ctx, "item", { name: "Emhætte i sommerhuset" })) as { id: string };
    const used = await call("POST", `/api/stock/${filter.id}`, { token, body: { delta: -1, note: "Skiftet", used_on_item_id: shelf.id } });
    expect(used.body).toMatchObject({ quantity: 1 });
    // Beredskab filter (schemaVersion 35).
    await createEntity(ctx, "item", { name: "Nødvand", preparedness: "water", quantity: 9, unit: "l", expiry_date: "2027-05-01" });
    const prep = (await call("GET", "/api/stock?preparedness=1", { token })).body as { name: string; expiry_date: string }[];
    expect(prep.map((r) => [r.name, r.expiry_date])).toEqual([["Nødvand", "2027-05-01"], ["Nødvand i dunke", "2027-09-30"]]);
    // Kriseplan (schemaVersion 36) for the phone's offline copy, and the emergency folder as PDF.
    const plan = (await call("GET", "/api/preparedness", { token })).body as { scenarios: unknown[]; official: { phone: string }[]; saved_at: string };
    expect(plan.scenarios).toHaveLength(4);
    expect(plan.official[0]!.phone).toBe("112");
    const pdf = await call("GET", "/api/preparedness/pdf", { token });
    expect(pdf.status).toBe(200);
    expect((await call("POST", `/api/stock/${filter.id}`, { token, body: { delta: -5 } })).status).toBe(400);
    expect((await call("POST", `/api/stock/${filter.id}/count`, { token, body: { count: 4 } })).body).toMatchObject({ quantity: 4 });
    expect((await call("POST", `/api/stock/${filter.id}/check`, { token, body: { checked: true } })).body.stock_checked_date).toBe("2026-11-24");
    expect((await call("POST", `/api/stock/${filter.id}/status`, { token, body: { stock_status: "to_buy" } })).body.stock_status).toBe("to_buy");
    expect(await archive.db.select("SELECT delta, note, used_on_item_id FROM stock_movement ORDER BY rowid")).toEqual([
      { delta: -1, note: "Skiftet", used_on_item_id: shelf.id },
      { delta: 3, note: "Optalt", used_on_item_id: null },
    ]);
    const all = (await call("GET", "/api/stock?all=1", { token })).body as unknown[];
    expect(all.length).toBeGreaterThan(list.length);
  });

  it("Dagbog on the phone: writes shared and private entries with links and a picture (schemaVersion 34)", async () => {
    const { call, ctx, env, archive } = await setup();
    const bo = (await createUser(ctx, { name: "Dagbogsbruger Bo", createPerson: false })).user;
    const annaToken = (await call("POST", "/api/pair", { body: { code: (await createPairingCode(ctx)).code, name: "Annas iPhone" } })).body.token as string;
    const boToken = (await call("POST", "/api/pair", { body: { code: (await createPairingCode(makeCtx(env, archive.db, String(bo.id), "ui"))).code, name: "Bos iPhone" } })).body.token as string;
    const person = ((await call("GET", "/api/options", { token: annaToken })).body.persons as { id: string }[])[0]!.id;
    const shared = await call("POST", "/api/diary", { token: annaToken, body: { title: "Juletræet er hentet", body: "Nordmannsgran", targets: [{ type: "person", id: person }] } });
    expect(shared.status).toBe(200);
    const priv = await call("POST", "/api/diary", { token: annaToken, body: { title: "Gaveidéer", private: true } });
    expect((await call("POST", `/api/upload?name=dagbog.png&diary=${shared.body.id}`, { token: annaToken, raw: PNG })).body.linked).toBe(true);
    const titles = async (token: string, q = "") => ((await call("GET", `/api/diary${q}`, { token })).body as { title: string }[]).map((e) => e.title);
    expect((await titles(annaToken)).sort()).toEqual(["Gaveidéer", "Juletræet er hentet"]);
    expect(await titles(boToken)).toEqual(["Juletræet er hentet"]);
    expect(await titles(boToken, `?person=${person}`)).toEqual(["Juletræet er hentet"]);
    expect((await call("PATCH", `/api/diary/${priv.body.id}`, { token: boToken, body: { title: "x" } })).status).toBe(400);
    expect((await call("POST", `/api/upload?name=x.png&diary=${priv.body.id}`, { token: boToken, raw: PNG })).status).toBe(404);
    expect((await call("GET", "/api/diary", { token: annaToken })).body.find((e: { title: string }) => e.title === "Juletræet er hentet").documents).toBe(1);
  });

  it("a busy database answers 503 and constraint errors answer 400 in Danish", async () => {
    const { call, ctx, archive } = await setup();
    const { code } = await createPairingCode(ctx);
    const token = (await call("POST", "/api/pair", { body: { code, name: "x" } })).body.token as string;
    const orig = archive.db.select.bind(archive.db);
    let fail: string | null = "database is locked";
    archive.db.select = (async (sql: string, params?: unknown[]) => {
      if (fail && sql.includes("FROM item")) {
        const m = fail;
        fail = null;
        throw new Error(m);
      }
      return orig(sql, params as never);
    }) as typeof archive.db.select;
    const busy = await call("GET", "/api/items", { token });
    expect(busy.status).toBe(503);
    expect(busy.body.error).toMatch(/optaget/);
    fail = "FOREIGN KEY constraint failed";
    const fk = await call("GET", "/api/items", { token });
    expect(fk.status).toBe(400);
    expect(fk.body.error).toMatch(/hænger sammen/);
    archive.db.select = orig;
  });

  it("the plain HTTP port only hands out the CA and a guide", async () => {
    const { port, s } = await setup();
    const get = (path: string) =>
      new Promise<{ status: number; type: string; body: Buffer }>((ok, fail) => {
        httpRequest({ host: "127.0.0.1", port: port + 1, path }, (res) => {
          const c: Buffer[] = [];
          res.on("data", (d) => c.push(d));
          res.on("end", () => ok({ status: res.statusCode ?? 0, type: String(res.headers["content-type"]), body: Buffer.concat(c) }));
        })
          .on("error", fail)
          .end();
      });
    const ca = await get("/ppm-ca.cer");
    expect(ca.type).toBe("application/x-x509-ca-cert");
    expect(new X509Certificate(ca.body).fingerprint256).toBe(s.caFingerprint);
    const guide = await get("/api/overview");
    expect(guide.body.toString()).toContain("Hent certifikatet");
    expect(guide.body.toString()).toContain("Indst. til certifikatgodkendelse");
    expect(guide.body.toString()).toContain("parr telefonen dér");
  });
});
