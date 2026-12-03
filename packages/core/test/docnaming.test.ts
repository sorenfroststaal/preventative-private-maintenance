import { describe, expect, it } from "vitest";
import { promises as fsp, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  containsPersonalNumber,
  createEntity,
  documentName,
  documentNameOf,
  documentNames,
  exportDocuments,
  formatDocNo,
  importDocument,
  linkDocument,
  migrate,
  parseDocumentName,
  reindexAll,
  search,
  shortDescription,
  stripLongNumbers,
  toAscii,
  updateEntity,
  type NameableDocument,
} from "../src";
import { migrations } from "../src/db/migrations.generated";
import { ctxFor, newArchive, tempDir, testEnv, writeTempFile } from "./helpers";

// All data below is synthetic.
const doc = (over: Partial<NameableDocument> = {}): NameableDocument => ({
  doc_no: 42,
  doc_date: "2026-11-14",
  created_at: "2026-12-03T10:00:00.000Z",
  ext: "pdf",
  title: "Scan 0012",
  filename: "Scan_0012.pdf",
  source: "drop",
  gdpr: "none",
  extracted_text: null,
  ...over,
});

describe("document naming – pure rules", () => {
  it("builds YYYYMMDD_D00042_Area-Type_Description.ext from the first link", () => {
    expect(documentName(doc(), [{ target_type: "item", role: "receipt", name: "Opvaskemaskine Bosch" }]).name).toBe(
      "20261114_D00042_Inventar-Kvittering_Opvaskemaskine-Bosch.pdf",
    );
    expect(documentName(doc({ doc_no: 7, doc_date: "2024-03-05" }), [{ target_type: "property", role: "report", name: "BBR-meddelelse Egevej 12" }]).name).toBe(
      "20240305_D00007_Bolig-Rapport_BBR-meddelelse-Egevej-12.pdf",
    );
    // Four-digit years keep old papers in date order.
    expect(documentName(doc({ doc_no: 3, doc_date: "1987-03-12" }), [{ target_type: "property", role: "contract", name: "Skøde Egevej 12" }]).name).toBe(
      "19870312_D00003_Bolig-Kontrakt_Skoede-Egevej-12.pdf",
    );
    expect(documentName(doc({ doc_no: 51, doc_date: "2026-10-20", ext: "JPEG" }), [{ target_type: "defect", role: "photo_before", name: "Revne i sokkel" }]).name).toBe(
      "20261020_D00051_Mangel-Foer_Revne-sokkel.jpg",
    );
    // Role 'other' adds no type word.
    expect(documentName(doc(), [{ target_type: "vehicle", role: "other", name: "Skoda Octavia" }]).name).toBe("20261114_D00042_Bil_Skoda-Octavia.pdf");
  });

  it("uses the import date when the document has no date, and Ukategoriseret when it is not linked", () => {
    expect(documentName(doc({ doc_no: 56, doc_date: null, title: "Dokument1" }), []).name).toBe("20261203_D00056_Ukategoriseret_Dokument1.pdf");
  });

  it("names a raw bank file Bankimport and marks it -P", () => {
    expect(documentName(doc({ doc_no: 55, doc_date: "2026-12-01", source: "bank_import", ext: "csv", title: "Lønkonto" }), []).name).toBe(
      "20261201_D00055-P_Bankimport_Loenkonto.csv",
    );
  });

  it("writes æ, ø and å as ae, oe and aa and keeps only a-z, 0-9 and dashes", () => {
    expect(toAscii("Skøde Ærø Åen")).toBe("Skoede Aeroe Aaen");
    expect(toAscii("Müller Straße café")).toBe("Mueller Strasse cafe");
    expect(shortDescription('Vand: "skade" * i bad? <ny> 🚿')).toBe("Vand-skade-bad");
    expect(shortDescription("under_streg og  mellemrum")).toBe("under-streg-mellemrum");
  });

  it("shortens the description: filler words, then abbreviations, at most 4 words and 30 characters", () => {
    expect(shortDescription("Kvittering for køb af ny cykel til Emma fra Fri Bike Shop")).toBe("Kvit-koeb-cykel-Emma");
    // Short enough: no abbreviations.
    expect(shortDescription("Kvittering cykel")).toBe("Kvittering-cykel");
    expect(shortDescription("Vandskade badeværelse")).toBe("Vandskade-badevaerelse");
    // 30 characters, cut at a word boundary.
    const long = shortDescription("Elektroinstallationsgennemgang Kælderrum Nordfløj");
    expect(long.length).toBeLessThanOrEqual(30);
    expect(long).toBe("Elektroinstallationsgennemgang");
    expect(shortDescription("Abcdefghijklmnopqrstuvwxyzabcdefghij").length).toBe(30);
    // Only filler words: they are kept rather than leaving nothing.
    expect(shortDescription("i og til")).toBe("i-og-til");
  });

  it("removes CPR and account numbers from the description", () => {
    expect(stripLongNumbers("Lønseddel 010190-1234 nov")).not.toMatch(/\d{4}/);
    // Reg. no. and account number together are removed as one run.
    expect(shortDescription("Kontoudtog 1234 0012345678")).toBe("Kontoudtog");
    expect(shortDescription("Faktura 88213")).toBe("Faktura-88213");
  });

  it("keeps the whole name at most 100 characters", () => {
    const n = documentName(doc({ doc_no: 123456 }), [{ target_type: "work_order", role: "certificate", name: "Abcdefghijklmnopqrstuvwxyz Abcdefghijklmnopqrstuvwxyz" }]).name;
    expect(n.length).toBeLessThanOrEqual(100);
    expect(n.startsWith("20261114_D123456_Arbejdsordre-Attest")).toBe(true);
  });

  it("parses an archive name back into its parts", () => {
    expect(parseDocumentName("20261002_D00044-F_Helbred-Brev.pdf")).toEqual({
      date: "20261002",
      docNo: 44,
      gdpr: "sensitive",
      category: "Helbred-Brev",
      description: "",
      ext: "pdf",
    });
    expect(parseDocumentName("20261114_D00042_Inventar-Kvittering_Opvaskemaskine-Bosch.pdf")?.description).toBe("Opvaskemaskine-Bosch");
    expect(parseDocumentName("Scan_0012.pdf")).toBeNull();
    expect(formatDocNo(42)).toBe("D00042");
    expect(formatDocNo(100000)).toBe("D100000");
  });
});

describe("document naming – GDPR marking", () => {
  it("-F for health and cases, without any description", () => {
    expect(documentName(doc({ doc_no: 44, doc_date: "2026-10-02" }), [{ target_type: "health_visit", role: "letter", name: "Epikrise diabetes" }]).name).toBe(
      "20261002_D00044-F_Helbred-Brev.pdf",
    );
    expect(documentName(doc({ doc_no: 49, ext: "eml" }), [{ target_type: "comm_case", role: "letter", name: "Skoleskift Emma" }]).name).toBe(
      "20261114_D00049-F_Sag-Brev.eml",
    );
  });

  it("-P for insurance, economy, loans and persons, and when the text holds a CPR or account number", () => {
    expect(documentName(doc({ doc_no: 12 }), [{ target_type: "policy", role: "policy_terms", name: "Husforsikring" }]).name).toBe(
      "20261114_D00012-P_Forsikring-Betingelser_Husforsikring.pdf",
    );
    expect(documentName(doc({ doc_no: 19 }), [{ target_type: "loan", role: "contract", name: "Boliglån Totalkredit" }]).name).toBe(
      "20261114_D00019-P_Laan-Kontrakt_Boliglaan-Totalkredit.pdf",
    );
    expect(documentName(doc({ extracted_text: "Navn: Test Testesen, CPR 010190-1234" }), []).gdpr).toBe("personal");
    expect(documentName(doc({ extracted_text: "Reg. og konto 1234 0012345678" }), []).gdpr).toBe("personal");
    expect(documentName(doc({ extracted_text: "Ordrenummer 88213, 3 stk." }), []).gdpr).toBe("none");
    expect(containsPersonalNumber("320190-1234")).toBe(false); // day 32 is not a date
  });

  it("the strictest level wins: all links count, and the user's floor can raise but never lower it", () => {
    const links = [
      { target_type: "item", role: "receipt", name: "Briller" },
      { target_type: "health_visit", role: "invoice", name: "Optiker" },
    ];
    const n = documentName(doc(), links);
    expect(n.gdpr).toBe("sensitive");
    expect(n.name).toBe("20261114_D00042-F_Inventar-Kvittering.pdf");
    expect(documentName(doc({ gdpr: "personal" }), [{ target_type: "item", role: "receipt", name: "Sofa" }]).name).toBe(
      "20261114_D00042-P_Inventar-Kvittering_Sofa.pdf",
    );
    expect(documentName(doc({ gdpr: "none" }), [{ target_type: "policy", role: "other", name: "Bil" }]).gdpr).toBe("personal");
  });
});

describe("document naming – in the archive", () => {
  it("numbers imports D00001, D00002 … and keeps the number when the same file is imported again", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const a = await importDocument(env, archive, ctx, await writeTempFile("a.pdf", "%PDF a"), { source: "drop" });
    const b = await importDocument(env, archive, ctx, await writeTempFile("b.pdf", "%PDF b"), { source: "drop" });
    const again = await importDocument(env, archive, ctx, await writeTempFile("kopi.pdf", "%PDF a"), { source: "drop" });
    expect([a.document.doc_no, b.document.doc_no]).toEqual([1, 2]);
    expect(again).toMatchObject({ duplicate: true, document: { doc_no: 1 } });
    await expect(archive.db.execute("UPDATE document SET doc_no = 1 WHERE id = ?", [String(b.document.id)])).rejects.toThrow(/UNIQUE/);
    // The number is searchable.
    expect((await search(archive.db, "D00002")).map((h) => h.id)).toContain(String(b.document.id));
  });

  it("the name follows the data: linking and changing the date rename it, the number stays", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const { document } = await importDocument(env, archive, ctx, await writeTempFile("Scan_0012.pdf", "%PDF x"), { source: "drop" });
    const id = String(document.id);
    expect((await documentNameOf(archive.db, id))?.name).toBe("20261124_D00001_Ukategoriseret_Scan-0012.pdf");
    const item = await createEntity(ctx, "item", { name: "Opvaskemaskine Bosch" });
    await linkDocument(ctx, { document_id: id, target_type: "item", target_id: String(item.id), role: "receipt" });
    await updateEntity(ctx, "document", id, { doc_date: "2026-11-14" });
    expect((await documentNameOf(archive.db, id))?.name).toBe("20261114_D00001_Inventar-Kvittering_Opvaskemaskine-Bosch.pdf");
    // A later link does not change area or description, but does count for GDPR.
    const person = await createEntity(ctx, "person", { name: "Test Testesen" });
    const visit = await createEntity(ctx, "health_visit", { person_id: String(person.id), visit_date: "2026-11-14", kind: "gp" });
    await linkDocument(ctx, { document_id: id, target_type: "health_visit", target_id: String(visit.id), role: "invoice" });
    expect((await documentNameOf(archive.db, id))?.name).toBe("20261114_D00001-F_Inventar-Kvittering.pdf");
    // A recipe photo is named after the recipe.
    const photo = await importDocument(env, archive, ctx, await writeTempFile("IMG_1.png", "png-bytes"), { source: "drop" });
    await createEntity(ctx, "recipe", { name: "Lasagne", photo_document_id: String(photo.document.id) } as never);
    expect((await documentNames(archive.db)).get(String(photo.document.id))?.name).toBe("20261124_D00002_Mad-Foto_Lasagne.png");
  });

  it("exports copies with archive names into eksport/dokumenter/<Area>/, asks before -F, skips identical files and adds _2 on a clash", async () => {
    const { env, archive, root } = await newArchive();
    const ctx = ctxFor(env, archive);
    const item = await createEntity(ctx, "item", { name: "Sofa" });
    const person = await createEntity(ctx, "person", { name: "Test Testesen" });
    const visit = await createEntity(ctx, "health_visit", { person_id: String(person.id), visit_date: "2026-11-14", kind: "gp" });
    const r1 = await importDocument(env, archive, ctx, await writeTempFile("k.pdf", "%PDF kvit"), { source: "drop" });
    const r2 = await importDocument(env, archive, ctx, await writeTempFile("e.pdf", "%PDF epikrise"), { source: "drop" });
    await linkDocument(ctx, { document_id: String(r1.document.id), target_type: "item", target_id: String(item.id), role: "receipt" });
    await linkDocument(ctx, { document_id: String(r2.document.id), target_type: "health_visit", target_id: String(visit.id), role: "letter" });

    let r = await exportDocuments(env, archive);
    expect(r.written).toEqual(["eksport/dokumenter/Inventar/20261124_D00001_Inventar-Kvittering_Sofa.pdf"]);
    expect(r.sensitiveLeftOut).toBe(1);

    r = await exportDocuments(env, archive, { includeSensitive: true });
    expect(r.written).toEqual(["eksport/dokumenter/Helbred/20261124_D00002-F_Helbred-Brev.pdf"]);
    expect(r.skipped).toEqual(["eksport/dokumenter/Inventar/20261124_D00001_Inventar-Kvittering_Sofa.pdf"]);

    // Another file already has the name: the copy gets _2.
    const dir = join(root, "eksport", "dokumenter", "Inventar");
    await fsp.writeFile(join(dir, "20261124_D00001_Inventar-Kvittering_Sofa.pdf"), "edited by hand");
    r = await exportDocuments(env, archive, { area: "Inventar" });
    expect(r.written).toEqual(["eksport/dokumenter/Inventar/20261124_D00001_Inventar-Kvittering_Sofa_2.pdf"]);
    expect(readdirSync(dir).sort()).toEqual(["20261124_D00001_Inventar-Kvittering_Sofa.pdf", "20261124_D00001_Inventar-Kvittering_Sofa_2.pdf"]);
    expect(await fsp.readFile(join(dir, "20261124_D00001_Inventar-Kvittering_Sofa_2.pdf"), "utf8")).toBe("%PDF kvit");
  });
});

describe("migration 0024 – document numbers", () => {
  it("numbers existing documents in import order, adds the GDPR field and makes the number unique", async () => {
    const env = testEnv();
    const db = await env.openDb(join(tempDir(), "v23.sqlite"));
    await migrate(db, () => env.clock.nowIso(), migrations.filter((m) => m.version <= 23));
    const ins = (id: string, sha: string, created: string) =>
      db.execute(
        "INSERT INTO document (id, sha256, filename, ext, mime, size_bytes, source, created_at) VALUES (?, ?, 'x.pdf', 'pdf', 'application/pdf', 1, 'drop', ?)",
        [id, sha.repeat(64), created],
      );
    await ins("00000000-0000-4000-8000-00000000000b", "b", "2026-02-01T00:00:00.000Z");
    await ins("00000000-0000-4000-8000-00000000000a", "a", "2026-01-01T00:00:00.000Z");
    await ins("00000000-0000-4000-8000-00000000000c", "c", "2026-03-01T00:00:00.000Z");
    await migrate(db, () => env.clock.nowIso());
    expect(await db.select("SELECT id, doc_no, gdpr FROM document ORDER BY doc_no")).toEqual([
      { id: "00000000-0000-4000-8000-00000000000a", doc_no: 1, gdpr: "none" },
      { id: "00000000-0000-4000-8000-00000000000b", doc_no: 2, gdpr: "none" },
      { id: "00000000-0000-4000-8000-00000000000c", doc_no: 3, gdpr: "none" },
    ]);
    await expect(db.execute("UPDATE document SET gdpr = 'secret'")).rejects.toThrow();
    await expect(db.execute("UPDATE document SET doc_no = 1")).rejects.toThrow(/UNIQUE/);
    // After the migration the archive reindexes documents so the numbers can be searched.
    await reindexAll(db, "document");
    expect((await search(db, "D00003")).map((h) => h.id)).toEqual(["00000000-0000-4000-8000-00000000000c"]);
    await db.close();
  });
});
