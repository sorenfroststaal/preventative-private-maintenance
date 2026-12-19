/**
 * Loads documents and their links and computes archive names (docname.ts), and uses them where
 * files leave the archive: export of documents with archive names.
 */
import type { Archive } from "../archive/archive";
import type { DbAdapter } from "../db/adapter";
import type { Row } from "../domain/registry";
import type { Env } from "../env";
import { documentName, type DocumentName, type GdprLevel, type NameableDocument, type NameableLink } from "./docname";
import { documentRelPath, LINK_NAME_SQL } from "./documents";

const NAME_COLUMNS = "id, doc_no, doc_date, created_at, ext, title, filename, source, gdpr, extracted_text, sha256";

async function linksByDocument(db: DbAdapter, docIds: string[] | null): Promise<Map<string, NameableLink[]>> {
  const rows = await db.select<{ document_id: string; type: string; role: string; name: string | null }>(LINK_NAME_SQL);
  const recipes = await db.select<{ document_id: string; name: string }>(
    "SELECT photo_document_id AS document_id, name FROM recipe WHERE photo_document_id IS NOT NULL ORDER BY created_at",
  );
  const wanted = docIds ? new Set(docIds) : null;
  const out = new Map<string, NameableLink[]>();
  const add = (id: string, l: NameableLink) => {
    if (wanted && !wanted.has(id)) return;
    out.set(id, [...(out.get(id) ?? []), l]);
  };
  for (const r of rows) add(r.document_id, { target_type: r.type, role: r.role, name: r.name });
  for (const r of recipes) add(r.document_id, { target_type: "recipe", role: "photo", name: r.name });
  return out;
}

const toNameable = (r: Row): NameableDocument => ({
  doc_no: r.doc_no == null ? null : Number(r.doc_no),
  doc_date: (r.doc_date as string | null) ?? null,
  created_at: String(r.created_at),
  ext: String(r.ext),
  title: (r.title as string | null) ?? null,
  filename: String(r.filename),
  source: String(r.source),
  gdpr: ((r.gdpr as GdprLevel | null) ?? "none") as GdprLevel,
  extracted_text: (r.extracted_text as string | null) ?? null,
});

/** Archive names for all documents (or the given ones), keyed by document id. */
export async function documentNames(db: DbAdapter, docIds?: string[]): Promise<Map<string, DocumentName>> {
  const ids = docIds ?? null;
  if (ids && !ids.length) return new Map();
  const docs = ids
    ? await db.select<Row>(`SELECT ${NAME_COLUMNS} FROM document WHERE id IN (${ids.map(() => "?").join(",")})`, ids)
    : await db.select<Row>(`SELECT ${NAME_COLUMNS} FROM document`);
  const links = await linksByDocument(db, ids);
  const out = new Map<string, DocumentName>();
  for (const d of docs) out.set(String(d.id), documentName(toNameable(d), links.get(String(d.id)) ?? []));
  return out;
}

/** Archive name of one document, or null if it does not exist. */
export async function documentNameOf(db: DbAdapter, docId: string): Promise<DocumentName | null> {
  return (await documentNames(db, [docId])).get(docId) ?? null;
}

export interface ExportDocumentsResult {
  /** Paths relative to the archive, e.g. eksport/dokumenter/Inventar/20261114_D00042_….pdf */
  written: string[];
  /** Files that already existed with the same content. */
  skipped: string[];
  /** Sensitive (-F) documents left out because includeSensitive was not set. */
  sensitiveLeftOut: number;
}

/**
 * Copies documents to `eksport/dokumenter/<Area>/<archive name>`. A file that already exists with the
 * same content is skipped; one with other content gets _2, _3 … before the extension. Sensitive (-F)
 * documents are only exported when the user has confirmed it (includeSensitive).
 */
export async function exportDocuments(
  env: Env,
  archive: Archive,
  opts: { ids?: string[]; area?: string; includeSensitive?: boolean; folder?: string } = {},
): Promise<ExportDocumentsResult> {
  const names = await documentNames(archive.db, opts.ids);
  const shas = new Map(
    (await archive.db.select<{ id: string; sha256: string; ext: string }>("SELECT id, sha256, ext FROM document")).map((r) => [r.id, r]),
  );
  const result: ExportDocumentsResult = { written: [], skipped: [], sensitiveLeftOut: 0 };
  const base = opts.folder ?? "dokumenter";
  const sorted = [...names.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name));
  for (const [id, n] of sorted) {
    if (opts.area && n.area !== opts.area) continue;
    if (n.gdpr === "sensitive" && !opts.includeSensitive) {
      result.sensitiveLeftOut++;
      continue;
    }
    const doc = shas.get(id);
    if (!doc) continue;
    const src = archive.path(documentRelPath(doc.sha256, doc.ext));
    if (!(await env.fs.exists(src))) continue;
    const dirRel = ["eksport", base, n.area];
    await env.fs.mkdirp(archive.path(...dirRel));
    const dot = n.name.lastIndexOf(".");
    const stem = dot > 0 ? n.name.slice(0, dot) : n.name;
    const ext = dot > 0 ? n.name.slice(dot) : "";
    let fileName = n.name;
    let done = false;
    for (let i = 2; ; i++) {
      const target = archive.path(...dirRel, fileName);
      if (!(await env.fs.exists(target))) break;
      if ((await env.fs.sha256File(target)) === doc.sha256) {
        result.skipped.push([...dirRel, fileName].join("/"));
        done = true;
        break;
      }
      fileName = `${stem}_${i}${ext}`;
    }
    if (done) continue;
    await env.fs.copyFile(src, archive.path(...dirRel, fileName));
    result.written.push([...dirRel, fileName].join("/"));
  }
  return result;
}

/**
 * Tax year of each document (ønske 19.12.2026): the year of its date (`doc_date`), else of the earliest
 * transaction it is attached to, else of the import. Used for Dokumenter › Skatteår and the export of a year.
 */
export async function documentTaxYears(db: DbAdapter): Promise<Map<string, number>> {
  const rows = await db.select<{ id: string; y: string | null }>(
    `SELECT d.id, substr(COALESCE(d.doc_date,
        (SELECT min(t.booking_date) FROM document_link l JOIN bank_transaction t ON t.id = l.target_id
          WHERE l.document_id = d.id AND l.target_type = 'bank_transaction'),
        d.created_at), 1, 4) AS y
       FROM document d WHERE d.archived_at IS NULL`,
  );
  const out = new Map<string, number>();
  for (const r of rows) if (r.y && /^\d{4}$/.test(r.y)) out.set(r.id, Number(r.y));
  return out;
}

/** Copies one tax year's documents to eksport/skatteaar/<år>/<område>/ with their archive names. */
export async function exportTaxYear(env: Env, archive: Archive, year: number, opts: { includeSensitive?: boolean } = {}): Promise<ExportDocumentsResult> {
  const ids = [...(await documentTaxYears(archive.db)).entries()].filter(([, y]) => y === year).map(([id]) => id);
  if (!ids.length) return { written: [], skipped: [], sensitiveLeftOut: 0 };
  return exportDocuments(env, archive, { ids, includeSensitive: opts.includeSensitive, folder: `skatteaar/${year}` });
}
