/** Wish 09.12.2026: export to Excel – the whole archive (sheets, links across tables, documents) or one list. */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { buildXlsx, columnName, createEntity, createUser, danishNumber, excelDate, exportWorkbook, exportXlsx, fileHref, importDocument, linkDocument, setPin, sheetName, tableXlsx } from "../src";
import { ctxFor, newArchive, tempDir, writeTempFile } from "./helpers";

const files = (bytes: Uint8Array) => {
  const z = unzipSync(bytes);
  return Object.fromEntries(Object.entries(z).map(([k, v]) => [k, strFromU8(v)]));
};
/** The sheet XML for a sheet name, via workbook.xml order. */
function sheet(x: Record<string, string>, name: string): string {
  const names = [...x["xl/workbook.xml"]!.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]);
  const i = names.indexOf(name);
  expect(i, `sheet ${name} in ${names.join(",")}`).toBeGreaterThanOrEqual(0);
  return x[`xl/worksheets/sheet${i + 1}.xml`]!;
}

describe("xlsx writer", () => {
  it("writes a valid package with header, numbers, dates, filters and internal and external links", () => {
    const x = files(
      buildXlsx([
        { name: "A", columns: ["Navn", "Beløb", "Dato"], rows: [[{ value: "Til B", link: { sheet: "B ark", row: 2 } }, 12.5, { value: "2026-12-09", date: true }], [{ value: "fil.pdf", href: "Dokumenter/fil 1.pdf" }, null, "x<&>"]] },
        { name: "B ark", columns: ["id"], rows: [["b1"]] },
      ]),
    );
    expect(Object.keys(x)).toEqual(expect.arrayContaining(["[Content_Types].xml", "xl/workbook.xml", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/_rels/sheet1.xml.rels"]));
    const a = x["xl/worksheets/sheet1.xml"]!;
    expect(a).toContain('state="frozen"');
    expect(a).toContain('<autoFilter ref="A1:C3"/>');
    expect(a).toContain('<c r="B2"><v>12.5</v></c>');
    expect(a).toContain(`<v>${excelDate("2026-12-09")}</v>`);
    expect(a).toContain("location=\"'B ark'!A2\"");
    expect(a).toContain("x&lt;&amp;&gt;");
    expect(x["xl/worksheets/_rels/sheet1.xml.rels"]).toContain('Target="Dokumenter/fil%201.pdf" TargetMode="External"');
    expect(excelDate("2026-12-09")).toBe(46365);
    expect(columnName(0) + columnName(25) + columnName(26)).toBe("AZAA");
    expect(sheetName("a/b:c", new Set(["a b c"]))).toBe("a b c (2)");
    expect(danishNumber("1.234,50 kr.")).toBe(1234.5);
    expect(danishNumber("-12")).toBe(-12);
    expect(danishNumber("12 stk")).toBeNull();
    expect(fileHref("D:\\PPM\\Dokumenter\\a b.pdf")).toBe("file:///D:/PPM/Dokumenter/a%20b.pdf");
  });

  it("a table as shown: Danish amounts and dates become numbers and dates", () => {
    const x = files(tableXlsx("Posteringer", [{ label: "Dato", type: "date" }, { label: "Tekst" }, { label: "Beløb", num: true }], [["09.12.2026", "Netto", "-123,45"]]));
    const s = x["xl/worksheets/sheet1.xml"]!;
    expect(x["xl/workbook.xml"]).toContain('name="Posteringer"');
    expect(s).toContain(`<v>${excelDate("2026-12-09")}</v>`);
    expect(s).toContain("<v>-123.45</v>");
    expect(s).toContain("Netto");
  });
});

describe("whole archive to Excel", () => {
  it("makes an overview and a sheet per table, links references across tables, hides PIN hashes and copies the documents", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const { user } = await createUser(ctx, { name: "Anna" });
    await setPin(ctx, String(user.id), "1234");
    const property = await createEntity(ctx, "property", { name: "Ekstrahuset", kind: "house" });
    const kitchen = await createEntity(ctx, "location", { name: "Køkken", property_id: String(property.id) });
    const item = await createEntity(ctx, "item", { name: "Opvaskemaskine", location_id: String(kitchen.id) });
    const src = await writeTempFile("Kvittering opvasker.pdf", "%PDF-1.4 syntetisk");
    const { document } = await importDocument(env, archive, ctx, src, { source: "drop" });
    await linkDocument(ctx, { document_id: String(document.id), target_type: "item", target_id: String(item.id), role: "receipt" });

    const out = tempDir();
    const r = await exportWorkbook(env, archive, { folder: out, fileName: "PPM.xlsx", exportedAt: "2026-12-09T12:00:00.000Z", documentsFolder: join(out, "Dokumenter") });
    expect(r).toMatchObject({ documents: 1, missing: 0 });
    expect(readdirSync(join(out, "Dokumenter"))).toEqual(["Kvittering opvasker.pdf"]);
    const x = files(new Uint8Array(readFileSync(r.path)));
    const names = [...x["xl/workbook.xml"]!.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]);
    expect(names[0]).toBe("Oversigt");
    expect(names).toEqual(expect.arrayContaining(["item", "property", "document", "document_link", "app_user"]));
    expect(names).not.toContain("audit_log");
    // Overview links to each sheet and says what refers to what.
    const overview = sheet(x, "Oversigt");
    expect(overview).toContain("location=\"'item'!A1\"");
    // The item's room is shown by name and linked to its row in the room sheet, and the room to its home.
    expect(sheet(x, "item")).toMatch(/location="'location'!A2" display="Køkken"/);
    expect(sheet(x, "location")).toMatch(/location="'property'!A2" display="Ekstrahuset"/);
    // document_link: the document and the polymorphic target are both linked.
    const links = sheet(x, "document_link");
    expect(links).toMatch(/location="'document'!A2"/);
    expect(links).toMatch(/location="'item'!A2" display="Opvaskemaskine"/);
    // The document sheet links to the copied file, relative to the workbook.
    expect(x[`xl/worksheets/_rels/sheet${names.indexOf("document") + 1}.xml.rels`]).toContain('Target="Dokumenter/Kvittering%20opvasker.pdf"');
    // PIN hashes are never written.
    expect(Object.values(x).join("")).not.toContain("pbkdf2");
    expect(sheet(x, "app_user")).not.toContain("pin_hash");
  });

  it("one list only: a single sheet, references named without links", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const property = await createEntity(ctx, "property", { name: "Ekstrahuset", kind: "house" });
    const kitchen = await createEntity(ctx, "location", { name: "Køkken", property_id: String(property.id) });
    await createEntity(ctx, "item", { name: "Opvaskemaskine", location_id: String(kitchen.id) });
    const x = files(await exportXlsx(archive.db, { exportedAt: "2026-12-09T12:00:00.000Z", tables: ["item"] }));
    const names = [...x["xl/workbook.xml"]!.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]);
    expect(names).toEqual(["Oversigt", "item"]);
    const items = sheet(x, "item");
    expect(items).toContain("Køkken");
    expect(items).not.toContain("'location'!");
    await expect(exportXlsx(archive.db, { exportedAt: "x", tables: ["nope"] })).rejects.toThrow("Ukendt tabel");
  });
});
