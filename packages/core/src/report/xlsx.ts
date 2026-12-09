/**
 * A small Excel (.xlsx, Office Open XML) writer: sheets with a bold, frozen header row, filters,
 * column widths, numbers, dates and links between sheets. No dependencies beyond fflate (zip).
 */
import { strToU8, zipSync } from "fflate";

/** A cell: text, number, true/false, a date ("YYYY-MM-DD"), empty, or any of those with a link to a cell in another sheet. */
export type XlsxValue = string | number | boolean | null | undefined;
export interface XlsxCell {
  value: XlsxValue;
  /** Show as a date (value "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM…"). */
  date?: boolean;
  /** Internal link: sheet name and 1-based row (column A of that row). */
  link?: { sheet: string; row: number };
  /** External link: a file path relative to the workbook ("Dokumenter/kvittering.pdf"), an absolute path or a URL. */
  href?: string;
}
export type XlsxInput = XlsxValue | XlsxCell;

export interface XlsxSheet {
  name: string;
  columns: string[];
  rows: XlsxInput[][];
  /** Column widths in characters; default from the content. */
  widths?: number[];
}

/** Excel caps a cell at 32,767 characters. */
const MAX_CELL = 32_767;
const STYLE = { normal: 0, header: 1, date: 2, link: 3, dateTime: 4 } as const;

const escapeXml = (s: string) =>
  s
    // Characters XML 1.0 does not allow.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Column letters: 0 → A, 25 → Z, 26 → AA. */
export function columnName(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** A valid, unique sheet name: max 31 characters, without : \ / ? * [ ]. */
export function sheetName(wanted: string, taken: Set<string>): string {
  const base = (wanted.replace(/[:\\/?*[\]]/g, " ").replace(/^'+|'+$/g, "").trim() || "Ark").slice(0, 31);
  let name = base;
  for (let i = 2; [...taken].some((t) => t.toLowerCase() === name.toLowerCase()); i++) {
    const suffix = ` (${i})`;
    name = base.slice(0, 31 - suffix.length) + suffix;
  }
  taken.add(name);
  return name;
}

/** Excel's serial day number (1900 date system) for an ISO date or date-time; null if it is not one. */
export function excelDate(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(iso);
  if (!m) return null;
  const day = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(day)) return null;
  const serial = day / 86_400_000 + 25_569;
  const time = m[4] ? (Number(m[4]) * 3600 + Number(m[5]) * 60 + Number(m[6] ?? 0)) / 86_400 : 0;
  return serial + time;
}

const quoteSheet = (name: string) => `'${name.replace(/'/g, "''")}'`;

function cellXml(ref: string, input: XlsxInput, header: boolean): string {
  const cell: XlsxCell = input !== null && typeof input === "object" ? input : { value: input };
  const v = cell.value;
  if (v === null || v === undefined || v === "") return "";
  let style: number = header ? STYLE.header : cell.link || cell.href ? STYLE.link : STYLE.normal;
  if (cell.date && typeof v === "string") {
    const serial = excelDate(v);
    if (serial !== null) {
      style = /T|\s\d/.test(v) ? STYLE.dateTime : STYLE.date;
      return `<c r="${ref}" s="${style}"><v>${serial}</v></c>`;
    }
  }
  if (typeof v === "number") return Number.isFinite(v) ? `<c r="${ref}"${style ? ` s="${style}"` : ""}><v>${v}</v></c>` : "";
  if (typeof v === "boolean") return `<c r="${ref}" t="b"${style ? ` s="${style}"` : ""}><v>${v ? 1 : 0}</v></c>`;
  const text = escapeXml(String(v).slice(0, MAX_CELL));
  return `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ""}><is><t xml:space="preserve">${text}</t></is></c>`;
}

const displayLength = (input: XlsxInput): number => {
  const v = input !== null && typeof input === "object" ? input.value : input;
  if (v === null || v === undefined) return 0;
  return Math.max(...String(v).split("\n").map((l) => l.length));
};

/** A link target for Excel: relative paths keep "/" and are URI-encoded; Windows and POSIX absolute paths become file:/// URLs. */
export function fileHref(path: string): string {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) return path;
  const p = path.replace(/\\/g, "/");
  const enc = p.split("/").map((seg, i) => (i === 0 && /^[a-z]:$/i.test(seg) ? seg : encodeURIComponent(seg))).join("/");
  if (/^[a-z]:\//i.test(p)) return `file:///${enc}`;
  if (p.startsWith("/")) return `file://${enc}`;
  return enc;
}

function sheetXml(sheet: XlsxSheet): { xml: string; rels: string[] } {
  const rels: string[] = [];
  const cols = sheet.columns.length;
  const lastCol = columnName(Math.max(cols - 1, 0));
  const lastRow = sheet.rows.length + 1;
  const links: string[] = [];
  const rowXml = (cells: XlsxInput[], r: number, header: boolean) => {
    const out: string[] = [];
    cells.slice(0, Math.max(cols, 1)).forEach((c, i) => {
      const ref = `${columnName(i)}${r}`;
      out.push(cellXml(ref, c, header));
      const shown = c !== null && typeof c === "object" && c.value !== null && c.value !== undefined && c.value !== "";
      if (!header && shown && c.link) {
        links.push(`<hyperlink ref="${ref}" location="${escapeXml(`${quoteSheet(c.link.sheet)}!A${c.link.row}`)}" display="${escapeXml(String(c.value).slice(0, 255))}"/>`);
      } else if (!header && shown && c.href) {
        rels.push(fileHref(c.href));
        links.push(`<hyperlink ref="${ref}" r:id="rIdL${rels.length}" display="${escapeXml(String(c.value).slice(0, 255))}"/>`);
      }
    });
    return `<row r="${r}">${out.join("")}</row>`;
  };
  const widths = sheet.columns.map((name, i) => {
    if (sheet.widths?.[i]) return sheet.widths[i]!;
    let w = name.length + 3;
    for (const row of sheet.rows.slice(0, 500)) w = Math.max(w, displayLength(row[i]) + 2);
    return Math.min(Math.max(w, 6), 60);
  });
  const body = [rowXml(sheet.columns, 1, true), ...sheet.rows.map((row, i) => rowXml(row, i + 2, false))].join("");
  const xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<dimension ref="A1:${lastCol}${lastRow}"/>` +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="15"/>` +
    (cols ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "") +
    `<sheetData>${body}</sheetData>` +
    (cols ? `<autoFilter ref="A1:${lastCol}${lastRow}"/>` : "") +
    (links.length ? `<hyperlinks>${links.join("")}</hyperlinks>` : "") +
    `</worksheet>`;
  return { xml, rels };
}

const STYLES_XML =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
  `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
  `<numFmts count="1"><numFmt numFmtId="164" formatCode="dd-mm-yyyy hh:mm"/></numFmts>` +
  `<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font>` +
  `<font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/></font></fonts>` +
  `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>` +
  `<fill><patternFill patternType="solid"><fgColor rgb="FFE6EFE9"/><bgColor indexed="64"/></patternFill></fill></fills>` +
  `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="5">` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
  `<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>` +
  `<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
  `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `</cellXfs>` +
  `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
  `</styleSheet>`;

/** Builds the .xlsx file. Sheet names should come from `sheetName` (valid and unique). */
export function buildXlsx(sheets: XlsxSheet[]): Uint8Array {
  const list = sheets.length ? sheets : [{ name: "Ark1", columns: [], rows: [] }];
  const files: Record<string, Uint8Array> = {};
  files["[Content_Types].xml"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      list.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") +
      `</Types>`,
  );
  files["_rels/.rels"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`,
  );
  const filters = list
    .map((s, i) => (s.columns.length ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${escapeXml(`${quoteSheet(s.name)}!$A$1:$${columnName(s.columns.length - 1)}$${s.rows.length + 1}`)}</definedName>` : ""))
    .join("");
  files["xl/workbook.xml"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<bookViews><workbookView/></bookViews>` +
      `<sheets>${list.map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>` +
      (filters ? `<definedNames>${filters}</definedNames>` : "") +
      `</workbook>`,
  );
  files["xl/_rels/workbook.xml.rels"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      list.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") +
      `<Relationship Id="rId${list.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `</Relationships>`,
  );
  files["xl/styles.xml"] = strToU8(STYLES_XML);
  list.forEach((s, i) => {
    const { xml, rels } = sheetXml(s);
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(xml);
    if (rels.length) {
      files[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`] = strToU8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          rels.map((target, j) => `<Relationship Id="rIdL${j + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escapeXml(target)}" TargetMode="External"/>`).join("") +
          `</Relationships>`,
      );
    }
  });
  return zipSync(files, { level: 6 });
}

/**
 * A number shown in Danish format ("1.234,50", "-12 kr.", "25 %") as a number for Excel; null when the
 * text is not just a number with an optional unit.
 */
export function danishNumber(text: string): number | null {
  const t = text.replace(/\u00a0/g, " ").trim();
  const m = /^([+\-−]?)\s*(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?\s*(kr\.?|%|DKK)?$/i.exec(t);
  if (!m) return null;
  const n = Number(`${m[2]!.replace(/\./g, "")}${m[3] ? `.${m[3]}` : ""}`);
  return m[1] === "-" || m[1] === "−" ? -n : n;
}
