/** Export: CSV/JSON per table, full JSON, and ICS (spec 05). */
import type { DbAdapter } from "../db/adapter";
import { getSchemaVersion } from "../db/migrate";
import { addDays } from "../recurrence/dates";
import type { Env } from "../env";
import type { Archive } from "../archive/archive";
import { documentRelPath } from "./documents";
import { DRAFT_TYPE_LABELS } from "../ai/approve";
import { buildXlsx, danishNumber, sheetName, type XlsxCell, type XlsxInput, type XlsxSheet } from "../report/xlsx";

/** Tables that hold user data (FTS shadow tables and the index itself are left out). */
export async function exportableTables(db: DbAdapter): Promise<string[]> {
  const rows = await db.select<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table'
       AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'search_index%' ORDER BY name`,
  );
  return rows.map((r) => r.name);
}

async function assertTable(db: DbAdapter, table: string) {
  if (!(await exportableTables(db)).includes(table)) throw new Error(`Ukendt tabel: ${table}`);
}

const csvCell = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV with header, `;` as delimiter (opens directly in Danish Excel), UTF-8 with BOM. */
export async function exportTableCsv(db: DbAdapter, table: string): Promise<string> {
  await assertTable(db, table);
  const cols = (await db.select<{ name: string }>(`PRAGMA table_info(${table})`)).map((c) => c.name);
  const rows = await db.select<Record<string, unknown>>(`SELECT * FROM ${table} ORDER BY rowid`);
  const lines = [cols.join(";"), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(";"))];
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

export async function exportTableJson(db: DbAdapter, table: string): Promise<string> {
  await assertTable(db, table);
  return JSON.stringify(await db.select(`SELECT * FROM ${table} ORDER BY rowid`), null, 2);
}

/** ppm-export.json: all tables plus schemaVersion (spec 05). */
export async function exportAllJson(db: DbAdapter, exportedAt: string): Promise<string> {
  const tables: Record<string, unknown[]> = {};
  for (const t of await exportableTables(db)) tables[t] = await db.select(`SELECT * FROM ${t} ORDER BY rowid`);
  return JSON.stringify({ format: "ppm-export", schemaVersion: await getSchemaVersion(db), exportedAt, tables }, null, 2);
}

// ---------- ICS ----------

const icsEscape = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Folds lines at 75 octets (RFC 5545 §3.1). */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let current = "";
  let len = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (len + n > (out.length === 0 ? 75 : 74)) {
      out.push(current);
      current = "";
      len = 0;
    }
    current += ch;
    len += n;
  }
  out.push(current);
  return out.join("\r\n ");
}

export interface IcsOptions {
  /** Only these tasks; default all active tasks with an open, dated occurrence. */
  taskIds?: string[];
  /** Use full titles for health tasks (default: neutral "Helbred: påmindelse"). */
  fullHealthTitles?: boolean;
  nowIso: string;
}

export const NEUTRAL_HEALTH_TITLE = "Helbred: påmindelse";

/**
 * All-day VEVENTs for open occurrences. Never includes notes, descriptions,
 * documents or health details (spec 05).
 */
export async function exportIcs(db: DbAdapter, opts: IcsOptions): Promise<string> {
  const rows = await db.select<{ occ_id: string; task_id: string; title: string; module: string; due_date: string }>(
    `SELECT o.id AS occ_id, t.id AS task_id, t.title, t.module, o.due_date FROM task t
       JOIN task_occurrence o ON o.task_id = t.id AND o.status = 'open' AND o.due_date IS NOT NULL
      WHERE t.status = 'active' ORDER BY o.due_date`,
  );
  const selected = opts.taskIds ? rows.filter((r) => opts.taskIds!.includes(r.task_id)) : rows;
  const stamp = opts.nowIso.replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//PPM//Preventative Private Maintenance//DA", "CALSCALE:GREGORIAN"];
  for (const r of selected) {
    const title = r.module === "health" && !opts.fullHealthTitles ? NEUTRAL_HEALTH_TITLE : r.title;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${r.occ_id}@ppm.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${r.due_date.replace(/-/g, "")}`,
      `DTEND;VALUE=DATE:${addDays(r.due_date, 1).replace(/-/g, "")}`,
      fold(`SUMMARY:${icsEscape(title)}`),
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

// ---------- Excel ----------

/** Logs and bookkeeping that are not household data; left out of the Excel workbook (they stay in the JSON export). */
const XLSX_SKIP = new Set(["audit_log", "ai_access_log", "schema_migrations", "undo_journal"]);
/** Never written to a file a person opens and passes around. */
const XLSX_HIDDEN_COLUMNS = new Set(["pin_hash"]);
/** The column that names a row, in this order; otherwise the id. */
const LABEL_COLUMNS = ["name", "title", "label", "display_name", "subject", "description", "pattern", "filename", "original_name", "text", "key"];
const OVERVIEW = "Oversigt";

/** Danish names of the tables for the overview sheet and the list picker (the rest come from DRAFT_TYPE_LABELS). */
export const EXPORT_TABLE_LABELS: Record<string, string> = {
  ...DRAFT_TYPE_LABELS,
  account: "Konti",
  ai_draft: "AI-forslag",
  app_user: "Brugere",
  bank_transaction: "Posteringer",
  budget: "Budgetter",
  budget_line: "Budgetlinjer",
  building_part: "Bygningsdele",
  category: "Økonomikategorier",
  category_rule: "Regler for kategorisering",
  claim: "Skadesager",
  comm_case: "Kommunikation (sager)",
  comm_case_contact: "Kommunikation: kontakter",
  comm_entry: "Kommunikation: log",
  contact: "Virksomheder",
  defect: "Fejl og mangler",
  document: "Dokumenter",
  document_link: "Dokumenter: koblinger",
  entity_tag: "Mærker på poster",
  event: "Events",
  event_person: "Events: personer",
  gift: "Gaver",
  gift_card: "Gavekort",
  health_allergy: "Helbred: allergier",
  health_diagnosis: "Helbred: diagnoser",
  health_measurement: "Helbred: målinger",
  health_medication: "Helbred: medicin",
  health_screening: "Helbred: screeninger",
  health_vaccination: "Helbred: vaccinationer",
  health_visit: "Helbred: besøg",
  household: "Husstande",
  import_batch: "Bankimporter",
  item: "Genstande",
  item_part: "Reservedele",
  lending: "Udlån",
  loan: "Lån",
  location: "Rum og placeringer",
  meal_plan_entry: "Madplan",
  mileage_trip: "Kørebog",
  investment_account: "Depoter og opsparing",
  investment_year: "Depoter: år",
  property_valuation: "Ejendomsvurderinger",
  rental: "Udlejning",
  rental_entry: "Udlejning: posteringer",
  tax_return: "Skatteopgørelser",
  odometer_reading: "Km-stande",
  payment_channel: "Betalingskanaler",
  pension: "Pension",
  person: "Personer",
  person_company: "Personer: virksomheder",
  person_link: "Personer: relationer",
  pet: "Husdyr",
  meter: "Målere",
  meter_reading: "Måleraflæsninger",
  policy: "Policer",
  policy_coverage: "Dækninger",
  policy_section: "Policeafsnit",
  property: "Boliger",
  property_building: "Bygninger (BBR)",
  recipe: "Opskrifter",
  recipe_ingredient: "Ingredienser",
  recurring_expense: "Faste udgifter",
  setting: "Indstillinger",
  shopping_item: "Indkøbsvarer",
  shopping_list: "Indkøbslister",
  tag: "Mærker",
  task: "Opgaver",
  task_occurrence: "Opgaver: forekomster",
  testament: "Testamenter",
  transaction_link: "Posteringer: koblinger",
  transaction_person: "Posteringer: personer",
  vehicle: "Biler",
  work_order: "Arbejdsordrer",
  work_order_event: "Arbejdsordrer: hændelser",
};

/** The tables that can be exported to Excel, with Danish names, sorted by name. */
export async function xlsxExportTables(db: DbAdapter): Promise<{ table: string; label: string }[]> {
  return (await exportableTables(db))
    .filter((t) => !XLSX_SKIP.has(t))
    .map((t) => ({ table: t, label: EXPORT_TABLE_LABELS[t] ?? t }))
    .sort((a, b) => a.label.localeCompare(b.label, "da"));
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

function rowLabel(row: Record<string, unknown>, labelCol: string | null): string {
  const v = labelCol ? row[labelCol] : null;
  const text = v === null || v === undefined || v === "" ? String(row.id ?? "") : String(v);
  return text.length > 80 ? `${text.slice(0, 79)}…` : text;
}

export interface XlsxExportOptions {
  exportedAt: string;
  /** Only these tables (one list); default every table with household data. */
  tables?: string[];
  /** Link for a document row's file (relative to the workbook, or absolute); null: no link. */
  documentHref?: (doc: Record<string, unknown>) => string | null;
}

/**
 * The archive as one Excel workbook (wish 09.12.2026): an overview sheet that links to a sheet per
 * table, and in every sheet the references to other tables (foreign keys, and type/id pairs such as a
 * document's link to an item) shown by the other row's name and linked to that row. Amounts in øre
 * (`…_minor`) are shown in kroner, dates as Excel dates. With `tables`, only those sheets are made and
 * references to other tables show the name without a link.
 */
export async function exportXlsx(db: DbAdapter, opts: XlsxExportOptions): Promise<Uint8Array> {
  const all = (await exportableTables(db)).filter((t) => !XLSX_SKIP.has(t));
  for (const t of opts.tables ?? []) if (!all.includes(t)) throw new Error(`Ukendt tabel: ${t}`);
  const tables = opts.tables ? all.filter((t) => opts.tables!.includes(t)) : all;
  const taken = new Set([OVERVIEW]);
  const sheetOf = new Map(tables.map((t) => [t, sheetName(t, taken)]));
  interface TableData {
    columns: string[];
    rows: Record<string, unknown>[];
    fks: Map<string, string>;
    /** type column → id column, for polymorphic references. */
    poly: Map<string, string>;
  }
  const data = new Map<string, TableData>();
  // Where each id lives: table → id → (sheet row, label). Every table, so a reference names its row even without a sheet.
  const index = new Map<string, Map<string, { row: number; label: string }>>();
  for (const t of all) {
    const columns = (await db.select<{ name: string }>(`PRAGMA table_info(${t})`)).map((c) => c.name).filter((c) => !XLSX_HIDDEN_COLUMNS.has(c));
    const labelCol = LABEL_COLUMNS.find((c) => columns.includes(c)) ?? null;
    const exported = sheetOf.has(t);
    if (!exported) {
      if (columns.includes("id")) {
        const rows = await db.select<Record<string, unknown>>(`SELECT id${labelCol ? `, ${labelCol}` : ""} FROM ${t}`);
        index.set(t, new Map(rows.map((r) => [String(r.id), { row: 0, label: rowLabel(r, labelCol) }])));
      }
      continue;
    }
    const rows = await db.select<Record<string, unknown>>(`SELECT * FROM ${t} ORDER BY rowid`);
    const fks = new Map<string, string>();
    for (const fk of await db.select<{ from: string; table: string; to: string | null }>(`PRAGMA foreign_key_list(${t})`)) {
      if ((fk.to === null || fk.to === "id") && all.includes(fk.table)) fks.set(fk.from, fk.table);
    }
    const poly = new Map<string, string>();
    for (const c of columns) {
      const m = /^(.*)_type$/.exec(c);
      if (m && columns.includes(`${m[1]}_id`) && !fks.has(`${m[1]}_id`)) poly.set(c, `${m[1]}_id`);
    }
    data.set(t, { columns, rows, fks, poly });
    if (columns.includes("id")) index.set(t, new Map(rows.map((r, i) => [String(r.id), { row: i + 2, label: rowLabel(r, labelCol) }])));
  }

  const sheets: XlsxSheet[] = [];
  const refersTo = new Map<string, Set<string>>();
  const referredBy = new Map<string, Set<string>>();
  const note = (from: string, to: string) => {
    if (from === to) return;
    (refersTo.get(from) ?? refersTo.set(from, new Set()).get(from)!).add(to);
    (referredBy.get(to) ?? referredBy.set(to, new Set()).get(to)!).add(from);
  };
  const linkTo = (table: string, id: unknown): XlsxCell => {
    if (id === null || id === undefined || id === "") return { value: null };
    const hit = index.get(table)?.get(String(id));
    if (!hit) return { value: String(id) };
    return sheetOf.has(table) ? { value: hit.label, link: { sheet: sheetOf.get(table)!, row: hit.row } } : { value: hit.label };
  };

  for (const t of tables) {
    const { columns, rows, fks, poly } = data.get(t)!;
    const polyIds = new Map([...poly].map(([type, id]) => [id, type]));
    for (const target of fks.values()) note(t, target);
    const fileCol = t === "document" && opts.documentHref ? "fil" : null;
    const header = columns.map((c) => (/_minor$/.test(c) ? `${c.replace(/_minor$/, "")} (kr.)` : c));
    const out = rows.map((r) => {
      const cells = columns.map((c): XlsxInput => {
        const v = r[c];
        if (fks.has(c)) return linkTo(fks.get(c)!, v);
        const typeCol = polyIds.get(c);
        if (typeCol) {
          const type = String(r[typeCol] ?? "");
          if (index.has(type)) {
            note(t, type);
            return linkTo(type, v);
          }
        }
        if (v === null || v === undefined) return null;
        if (v instanceof Uint8Array) return "[binære data]";
        if (typeof v === "number") return /_minor$/.test(c) ? v / 100 : v;
        if (typeof v === "bigint") return Number(v);
        if (typeof v === "string" && ISO_DATE.test(v)) return { value: v, date: true };
        return String(v);
      });
      if (fileCol) {
        const href = opts.documentHref!(r);
        cells.unshift(href ? { value: String(r.filename ?? "Åbn"), href } : null);
      }
      return cells;
    });
    sheets.push({ name: sheetOf.get(t)!, columns: fileCol ? [fileCol, ...header] : header, rows: out });
  }

  const names = (set: Set<string> | undefined) => [...(set ?? [])].filter((t) => sheetOf.has(t)).sort().join(", ");
  const overview: XlsxSheet = {
    name: OVERVIEW,
    columns: ["Ark", "Indhold", "Rækker", "Henviser til", "Henvises fra"],
    widths: [30, 26, 10, 60, 60],
    rows: [
      ...tables.map((t) => [{ value: sheetOf.get(t)!, link: { sheet: sheetOf.get(t)!, row: 1 } }, EXPORT_TABLE_LABELS[t] ?? "", data.get(t)!.rows.length, names(refersTo.get(t)), names(referredBy.get(t))]),
      [],
      [`Eksporteret ${exportedAtText(opts.exportedAt)}, databaseversion ${await getSchemaVersion(db)}. Klik på et blåt navn for at gå til rækken, det henviser til.`],
    ],
  };
  return buildXlsx([overview, ...sheets]);
}

const exportedAtText = (iso: string) => iso.slice(0, 16).replace("T", " ");

/** The whole archive as one Excel workbook (see `exportXlsx`). */
export async function exportAllXlsx(db: DbAdapter, exportedAt: string): Promise<Uint8Array> {
  return exportXlsx(db, { exportedAt });
}

export interface WorkbookExport {
  /** Folder the workbook is written to. */
  folder: string;
  fileName: string;
  exportedAt: string;
  tables?: string[];
  /** Copy every document file here and link to it from the document sheet; null: no copies. */
  documentsFolder?: string | null;
}

/** A file name without characters Windows refuses. */
// eslint-disable-next-line no-control-regex
const safeFileName = (name: string) => name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/, "").slice(0, 120) || "dokument";

/**
 * Eksport › Hele PPM: writes the workbook to `folder` and, if chosen, copies every document (bilag) to
 * `documentsFolder` under its original name; the document sheet links to the copies (relative when the
 * folder is beside the workbook, so the folder can be moved together).
 */
export async function exportWorkbook(env: Env, archive: Archive, opts: WorkbookExport): Promise<{ path: string; documents: number; missing: number }> {
  const fs = env.fs;
  await fs.mkdirp(opts.folder);
  const files = new Map<string, string>();
  let missing = 0;
  if (opts.documentsFolder) {
    await fs.mkdirp(opts.documentsFolder);
    const used = new Set<string>();
    const docs = await archive.db.select<{ id: string; sha256: string; ext: string; filename: string }>("SELECT id, sha256, ext, filename FROM document ORDER BY created_at, id");
    for (const d of docs) {
      const src = archive.path(...documentRelPath(d.sha256, d.ext).split("/"));
      if (!(await fs.exists(src))) {
        missing++;
        continue;
      }
      const raw = safeFileName(d.filename);
      const dot = raw.lastIndexOf(".");
      const stem = dot > 0 ? raw.slice(0, dot) : raw;
      const ext = dot > 0 ? raw.slice(dot) : d.ext ? `.${d.ext}` : "";
      let name = `${stem}${ext}`;
      for (let i = 2; used.has(name.toLowerCase()); i++) name = `${stem} (${i})${ext}`;
      used.add(name.toLowerCase());
      await fs.copyFile(src, fs.join(opts.documentsFolder, name));
      files.set(d.id, name);
    }
  }
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
  const docDir = opts.documentsFolder ? norm(opts.documentsFolder) : null;
  const base = norm(opts.folder);
  const relDir = docDir && docDir.toLowerCase().startsWith(`${base.toLowerCase()}/`) ? docDir.slice(base.length + 1) : null;
  const bytes = await exportXlsx(archive.db, {
    exportedAt: opts.exportedAt,
    tables: opts.tables,
    documentHref: docDir
      ? (doc) => {
          const name = files.get(String(doc.id));
          if (!name) return null;
          return relDir !== null ? `${relDir}/${name}` : `${docDir}/${name}`;
        }
      : undefined,
  });
  const path = fs.join(opts.folder, opts.fileName);
  await fs.writeFile(path, bytes);
  return { path, documents: files.size, missing };
}

/** One sheet from a table as shown (visible columns, sorted and filtered), for "Eksportér til Excel". */
export function tableXlsx(name: string, columns: { label: string; type?: string; num?: boolean }[], rows: string[][]): Uint8Array {
  const sheet = sheetName(name, new Set());
  return buildXlsx([
    {
      name: sheet,
      columns: columns.map((c) => c.label),
      rows: rows.map((r) =>
        r.map((text, i): XlsxInput => {
          const col = columns[i];
          if (!text) return null;
          if (col?.num) return danishNumber(text) ?? text;
          if (col?.type === "date") {
            const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text.trim());
            if (m) return { value: `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`, date: true };
            if (ISO_DATE.test(text)) return { value: text, date: true };
          }
          return text;
        }),
      ),
    },
  ]);
}
