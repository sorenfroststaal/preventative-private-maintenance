/** Finance: bank CSV import (spec 05), categorisation, budget and recurring expenses (spec 04). */
import type { Archive } from "../archive/archive";
import type { DbAdapter, SqlValue } from "../db/adapter";
import type { Row } from "../domain/registry";
import { isValidDate } from "../domain/schemas";
import type { Env } from "../env";
import { importDocument } from "./documents";
import { withCategoryPaths } from "./categories";
import { createEntity, mustGet, updateEntity, ValidationError, type Ctx } from "./entities";
import { monthlyAverage } from "./modules";
import { getSetting, setSetting } from "./settings";
import { partySql } from "./transactionParties";
import { transactionItems } from "./transactionItems";

// ---------- Parsing primitives ----------

/** "-1.234,56" → -123456 (øre). Returns null if the text is not a Danish amount. */
export function parseDanishAmount(input: string): number | null {
  const s = input.trim().replace(/\s/g, "").replace(/kr\.?$/i, "");
  if (!/^[-+]?(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?$/.test(s)) return null;
  const neg = s.startsWith("-");
  const [int, frac = ""] = s.replace(/^[-+]/, "").replace(/\./g, "").split(",");
  const minor = Number(int) * 100 + Number(frac.padEnd(2, "0"));
  return neg ? -minor : minor;
}

export type DateFormat = "DD-MM-YYYY" | "DD.MM.YYYY" | "YYYY-MM-DD" | "DD/MM/YYYY" | "YYYY/MM/DD";

/** DD-MM-YYYY / DD.MM.YYYY (and ISO for the generic profile) → YYYY-MM-DD, or null. */
export function parseBankDate(input: string, format?: DateFormat): string | null {
  const s = input.trim();
  let m: RegExpMatchArray | null = null;
  if ((!format || format === "DD-MM-YYYY") && (m = s.match(/^(\d{2})-(\d{2})-(\d{4})$/))) {
    const iso = `${m[3]}-${m[2]}-${m[1]}`;
    return isValidDate(iso) ? iso : null;
  }
  if ((!format || format === "DD.MM.YYYY") && (m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/))) {
    const iso = `${m[3]}-${m[2]}-${m[1]}`;
    return isValidDate(iso) ? iso : null;
  }
  if (format === "YYYY-MM-DD" && isValidDate(s)) return s;
  if (format === "DD/MM/YYYY" && (m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/))) {
    const iso = `${m[3]}-${m[2]}-${m[1]}`;
    return isValidDate(iso) ? iso : null;
  }
  if (format === "YYYY/MM/DD" && (m = s.match(/^(\d{4})\/(\d{2})\/(\d{2})$/))) {
    const iso = `${m[1]}-${m[2]}-${m[3]}`;
    return isValidDate(iso) ? iso : null;
  }
  return null;
}

/** UTF-8 (with or without BOM); falls back to Windows-1252 if not valid UTF-8 (spec 05). */
export function decodeBankFile(bytes: Uint8Array): string {
  let b = bytes;
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) b = b.subarray(3);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return new TextDecoder("windows-1252").decode(b);
  }
}

/** RFC 4180 CSV parser (quoted fields, escaped quotes, CRLF/LF). */
export function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const norm = (s: string) => s.trim().toLowerCase();

// ---------- Profiles ----------

export interface GenericProfile {
  name: string;
  delimiter: string;
  hasHeader: boolean;
  dateFormat: DateFormat;
  /** Decimal separator of amounts: "," (Danish, default, "." as thousands) or "." (e.g. 1234.50, "," as thousands). */
  decimal?: "," | ".";
  /**
   * One amount column (`amount`, negative = expense), or separate columns for money out (`debit`)
   * and money in (`credit`). In the separate case the sign in the file is ignored.
   */
  columns: { date: number; text: number; amount?: number | null; debit?: number | null; credit?: number | null; balance?: number | null };
}

/** Amount with the given decimal separator; also accepts the Unicode minus sign. */
export function parseAmount(input: string, decimal: "," | "." = ","): number | null {
  let s = input.trim().replace(/\u2212/g, "-");
  if (decimal === ".") s = s.replace(/[\s,]/g, "").replace(".", ",");
  return parseDanishAmount(s);
}

export interface ParsedRow {
  line: number;
  booking_date: string;
  text: string;
  amount_minor: number;
  balance_minor: number | null;
}

export interface ParseResult {
  profile: string;
  rows: ParsedRow[];
  errors: { line: number; message: string }[];
}

export const SPARKRON_HEADER = ["dato", "posteringstekst", "beløb"];

/** True if the text looks like a Sparekassen Kronjylland export (spec 05). */
export function detectSparkron(text: string): string | null {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  for (const d of [";", ","]) {
    const header = parseCsv(firstLine, d)[0] ?? [];
    if (header.length === 3 && header.map(norm).every((h, i) => h === SPARKRON_HEADER[i])) return d;
  }
  return null;
}

/** Parses with the sparkron profile. Any invalid row rejects the whole import (spec 05). */
export function parseSparkron(text: string): ParseResult {
  const d = detectSparkron(text);
  if (!d) {
    return { profile: "sparkron", rows: [], errors: [{ line: 1, message: "Overskriften skal være Dato;Posteringstekst;Beløb" }] };
  }
  const rows: ParsedRow[] = [];
  const errors: ParseResult["errors"] = [];
  parseCsv(text, d).forEach((cols, i) => {
    const line = i + 1;
    if (i === 0) return;
    if (cols.every((c) => c.trim() === "")) return; // blank line
    if (cols.length !== 3) return void errors.push({ line, message: `Forventede 3 kolonner, fandt ${cols.length}` });
    const date = parseBankDate(cols[0]!);
    const amount = parseDanishAmount(cols[2]!);
    if (!date) errors.push({ line, message: `Ugyldig dato: "${cols[0]}"` });
    if (amount === null) errors.push({ line, message: `Ugyldigt beløb: "${cols[2]}"` });
    if (date && amount !== null) rows.push({ line, booking_date: date, text: cols[1]!.trim(), amount_minor: amount, balance_minor: null });
  });
  return { profile: "sparkron", rows, errors };
}

export function parseGeneric(text: string, p: GenericProfile): ParseResult {
  const rows: ParsedRow[] = [];
  const errors: ParseResult["errors"] = [];
  const split = p.columns.amount === null || p.columns.amount === undefined;
  const dec = p.decimal ?? ",";
  parseCsv(text, p.delimiter).forEach((cols, i) => {
    const line = i + 1;
    if (p.hasHeader && i === 0) return;
    if (cols.every((c) => c.trim() === "")) return;
    const get = (idx: number | null | undefined) => (idx === null || idx === undefined ? undefined : cols[idx]);
    const rawDate = get(p.columns.date);
    const rawText = get(p.columns.text);
    let amount: number | null = null;
    let rawAmount: string | undefined;
    if (!split) {
      rawAmount = get(p.columns.amount);
      amount = rawAmount === undefined ? null : parseAmount(rawAmount, dec);
    } else {
      const out = get(p.columns.debit)?.trim() ?? "";
      const inn = get(p.columns.credit)?.trim() ?? "";
      rawAmount = `${out}|${inn}`;
      if (get(p.columns.debit) === undefined && get(p.columns.credit) === undefined) rawAmount = undefined;
      const o = out ? parseAmount(out, dec) : 0;
      const n = inn ? parseAmount(inn, dec) : 0;
      amount = o === null || n === null || (!out && !inn) ? null : Math.abs(n) - Math.abs(o);
    }
    if (rawDate === undefined || rawText === undefined || rawAmount === undefined) {
      return void errors.push({ line, message: "Rækken har for få kolonner" });
    }
    const date = parseBankDate(rawDate, p.dateFormat);
    const rawBalance = get(p.columns.balance);
    const balance = rawBalance !== undefined && rawBalance.trim() !== "" ? parseAmount(rawBalance, dec) : null;
    if (!date) errors.push({ line, message: `Ugyldig dato: "${rawDate}"` });
    if (amount === null) errors.push({ line, message: split ? `Ugyldigt beløb i ud/ind: "${rawAmount.replace("|", '" / "')}"` : `Ugyldigt beløb: "${rawAmount}"` });
    if (rawBalance && rawBalance.trim() !== "" && balance === null) errors.push({ line, message: `Ugyldig saldo: "${rawBalance}"` });
    if (date && amount !== null) rows.push({ line, booking_date: date, text: rawText.trim(), amount_minor: amount, balance_minor: balance });
  });
  return { profile: `generic:${p.name}`, rows, errors };
}

// ---------- Dedupe, preview, import ----------

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** dedupe_hash per spec 05, with n = index among identical rows in the same file. */
export async function dedupeHashes(accountId: string, rows: ParsedRow[]): Promise<string[]> {
  const seen = new Map<string, number>();
  const out: string[] = [];
  for (const r of rows) {
    const key = `${accountId}|${r.booking_date}|${r.text}|${r.amount_minor}|${r.balance_minor ?? ""}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    out.push(await sha256Hex(`${key}|${n}`));
  }
  return out;
}

export interface ImportPreview {
  total: number;
  newRows: number;
  duplicates: number;
  sample: (ParsedRow & { duplicate: boolean })[];
}

export async function previewBankImport(db: DbAdapter, accountId: string, parsed: ParseResult): Promise<ImportPreview> {
  if (parsed.errors.length) throw new ValidationError(parsed.errors.map((e) => ({ path: `linje ${e.line}`, message: e.message })), "bank_transaction");
  const hashes = await dedupeHashes(accountId, parsed.rows);
  const existing = await existingHashes(db, accountId, hashes);
  const dup = hashes.map((h) => existing.has(h));
  return {
    total: parsed.rows.length,
    newRows: dup.filter((d) => !d).length,
    duplicates: dup.filter(Boolean).length,
    sample: parsed.rows.slice(0, 20).map((r, i) => ({ ...r, duplicate: dup[i]! })),
  };
}

async function existingHashes(db: DbAdapter, accountId: string, hashes: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (let i = 0; i < hashes.length; i += 500) {
    const chunk = hashes.slice(i, i + 500);
    const rows = await db.select<{ dedupe_hash: string }>(
      `SELECT dedupe_hash FROM bank_transaction WHERE account_id = ? AND dedupe_hash IN (${chunk.map(() => "?").join(",")})`,
      [accountId, ...chunk],
    );
    rows.forEach((r) => out.add(r.dedupe_hash));
  }
  return out;
}

export interface BankImportResult {
  batchId: string;
  total: number;
  imported: number;
  duplicates: number;
  categorized: number;
}

/**
 * Imports parsed rows (spec 05): stores the raw file as a document, writes an
 * import_batch, skips duplicates and categorises new rows with the rules.
 */
export async function commitBankImport(
  env: Env,
  archive: Archive,
  ctx: Ctx,
  input: { accountId: string; parsed: ParseResult; filePath: string },
): Promise<BankImportResult> {
  const { accountId, parsed, filePath } = input;
  if (parsed.errors.length) throw new ValidationError(parsed.errors.map((e) => ({ path: `linje ${e.line}`, message: e.message })), "bank_transaction");
  await mustGet(ctx.db, "account", accountId);
  const { document } = await importDocument(env, archive, ctx, filePath, { source: "bank_import" });
  const hashes = await dedupeHashes(accountId, parsed.rows);
  const rules = await loadRules(ctx.db);
  return ctx.db.transaction(async (tx) => {
    const c = { ...ctx, db: tx, via: "import" as const };
    const existing = await existingHashes(tx, accountId, hashes);
    const batchId = env.newId();
    const toImport = parsed.rows.map((r, i) => ({ r, h: hashes[i]! })).filter(({ h }) => !existing.has(h));
    await createEntity(
      c,
      "import_batch",
      {
        account_id: accountId,
        profile: parsed.profile,
        file_document_id: String(document.id),
        imported_at: ctx.clock.nowIso(),
        rows_total: parsed.rows.length,
        rows_imported: toImport.length,
        rows_duplicate: parsed.rows.length - toImport.length,
      },
      { id: batchId },
    );
    let categorized = 0;
    for (const { r, h } of toImport) {
      const cat = matchRule(rules, r.text);
      if (cat) categorized++;
      await createEntity(c, "bank_transaction", {
        account_id: accountId,
        booking_date: r.booking_date,
        text: r.text,
        amount_minor: r.amount_minor,
        balance_minor: r.balance_minor,
        category_id: cat,
        category_source: cat ? "rule" : null,
        import_batch_id: batchId,
        dedupe_hash: h,
      });
    }
    return { batchId, total: parsed.rows.length, imported: toImport.length, duplicates: parsed.rows.length - toImport.length, categorized };
  });
}

// ---------- Categorisation ----------

interface RuleRow {
  match_type: "contains" | "starts_with" | "regex";
  pattern: string;
  category_id: string;
}

async function loadRules(db: DbAdapter): Promise<RuleRow[]> {
  // Lowest priority wins; on ties the oldest rule (spec 05).
  return db.select<RuleRow>("SELECT match_type, pattern, category_id FROM category_rule ORDER BY priority, rowid");
}

export function matchRule(rules: RuleRow[], text: string): string | null {
  const t = text.toLowerCase();
  for (const r of rules) {
    const p = r.pattern.toLowerCase();
    if (r.match_type === "contains" && t.includes(p)) return r.category_id;
    if (r.match_type === "starts_with" && t.startsWith(p)) return r.category_id;
    if (r.match_type === "regex") {
      try {
        if (new RegExp(r.pattern, "i").test(text)) return r.category_id;
      } catch {
        // invalid user regex: ignore the rule
      }
    }
  }
  return null;
}

export async function categorize(db: DbAdapter, text: string): Promise<string | null> {
  return matchRule(await loadRules(db), text);
}

/**
 * Sets a category by hand. With `learnPattern`, a learned "contains" rule is created
 * ("Brug altid for tekster der indeholder …", spec 04).
 */
export async function setTransactionCategory(
  ctx: Ctx,
  transactionId: string,
  categoryId: string | null,
  opts: { learnPattern?: string | null } = {},
): Promise<Row> {
  return ctx.db.transaction(async (tx) => {
    const c = { ...ctx, db: tx };
    const row = await updateEntity(c, "bank_transaction", transactionId, {
      category_id: categoryId,
      category_source: categoryId ? "user" : null,
    });
    if (categoryId && opts.learnPattern?.trim()) {
      await createEntity(c, "category_rule", {
        match_type: "contains",
        pattern: opts.learnPattern.trim(),
        category_id: categoryId,
        created_from: "learned",
      });
    }
    return row;
  });
}

/**
 * Sets the same category by hand on several transactions at once (multi-select in Posteringer),
 * in one database transaction, so a single Ctrl+Z undoes all of them. With `learnPattern`, a learned
 * "contains" rule is created as well. Returns how many were changed.
 */
export async function setTransactionsCategory(
  ctx: Ctx,
  transactionIds: string[],
  categoryId: string | null,
  opts: { learnPattern?: string | null } = {},
): Promise<number> {
  const ids = [...new Set(transactionIds)];
  if (ids.length === 0) return 0;
  return ctx.db.transaction(async (tx) => {
    const c = { ...ctx, db: tx };
    for (const id of ids) {
      await updateEntity(c, "bank_transaction", id, { category_id: categoryId, category_source: categoryId ? "user" : null });
    }
    if (categoryId && opts.learnPattern?.trim()) {
      await createEntity(c, "category_rule", { match_type: "contains", pattern: opts.learnPattern.trim(), category_id: categoryId, created_from: "learned" });
    }
    return ids.length;
  });
}

/** Sets or clears the user's own note on a transaction. Blank text clears it; the note is searchable. */
export async function setTransactionNote(ctx: Ctx, transactionId: string, note: string | null): Promise<Row> {
  const text = note?.trim() ? note.trim() : null;
  return updateEntity(ctx, "bank_transaction", transactionId, { note: text });
}

/** Marks the dedupe_hash of a transaction entered by hand; a bank file never gives this value (sha256 hex). */
export const MANUAL_TX_HASH_PREFIX = "manual:";

export interface ManualTransactionInput {
  accountId: string;
  bookingDate: string;
  text: string;
  /** Øre; negative = expense. */
  amountMinor: number;
  categoryId?: string | null;
  note?: string | null;
}

/**
 * Creates a transaction by hand (ønske 09.12.2026), for a cash payment or a missing line in a bank file.
 * It belongs to no import batch and gets its own dedupe_hash, so a later import never counts it as a
 * duplicate. Without a category the learned rules are tried, the same way as on import.
 */
export async function createManualTransaction(ctx: Ctx, input: ManualTransactionInput): Promise<Row> {
  const text = input.text.trim();
  const errors: { path: string; message: string }[] = [];
  if (!text) errors.push({ path: "text", message: "Skriv en tekst" });
  if (!Number.isInteger(input.amountMinor) || input.amountMinor === 0) errors.push({ path: "amount_minor", message: "Skriv et beløb (minus for en udgift)" });
  if (errors.length) throw new ValidationError(errors, "bank_transaction");
  await mustGet(ctx.db, "account", input.accountId);
  const ruleCat = input.categoryId ? null : matchRule(await loadRules(ctx.db), text);
  const categoryId = input.categoryId || ruleCat;
  return createEntity(ctx, "bank_transaction", {
    account_id: input.accountId,
    booking_date: input.bookingDate,
    text,
    amount_minor: input.amountMinor,
    category_id: categoryId,
    category_source: input.categoryId ? "user" : ruleCat ? "rule" : null,
    dedupe_hash: `${MANUAL_TX_HASH_PREFIX}${ctx.newId()}`,
    note: input.note?.trim() ? input.note.trim() : null,
  });
}

/** True for a transaction entered by hand with `createManualTransaction`. */
export const isManualTransaction = (row: Record<string, unknown>) => String(row.dedupe_hash ?? "").startsWith(MANUAL_TX_HASH_PREFIX);

/** Suggested pattern for a learned rule: the text without trailing numbers/dates. */
export function suggestPattern(text: string): string {
  return text
    .replace(/\d[\d\s./-]*$/g, "")
    .replace(/\s+\d+\s*$/g, "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .join(" ");
}

/**
 * Column filters of Økonomi › Posteringer that are applied in the query, before the list limit (wish
 * 13.12.2026), so a filter finds every transaction in the period and not only the rows fetched. Each list
 * holds the ticked checklist entries as the column shows them; "" is a blank cell, and an empty list
 * keeps nothing. A missing list does not filter.
 */
export interface TransactionColumnFilter {
  /** Years of the booking date ("2026"). */
  years?: string[];
  /** Account names. */
  accounts?: string[];
  /** Category ids; null is a transaction without category. */
  categoryIds?: (string | null)[];
  /** Names in the Debitor/Kreditor column (`shownCounterpartyName`). */
  counterparties?: string[];
  /** Person or household names in the Personer column. */
  persons?: string[];
}

/** The name `shownCounterpartyName` gives: the creditor, or the debtor when no creditor is set ("" = none). */
const SHOWN_COUNTERPARTY_SQL = `COALESCE(trim(CASE WHEN t.creditor_contact_id IS NOT NULL OR t.creditor_person_id IS NOT NULL
  THEN COALESCE(cc.name, cp.name) ELSE COALESCE(dc.name, dp.name) END), '')`;

function columnFilterSql(f: TransactionColumnFilter): { conds: string[]; params: SqlValue[] } {
  const conds: string[] = [];
  const params: SqlValue[] = [];
  const marks = (n: number) => Array(n).fill("?").join(", ");
  const inList = (expr: string, values: readonly string[]) => {
    if (!values.length) return conds.push("0");
    conds.push(`${expr} IN (${marks(values.length)})`);
    params.push(...values);
  };
  if (f.years) inList("substr(t.booking_date, 1, 4)", f.years);
  if (f.accounts) inList("trim(a.name)", f.accounts);
  if (f.counterparties) inList(SHOWN_COUNTERPARTY_SQL, f.counterparties);
  if (f.categoryIds) {
    const ids = f.categoryIds.filter((x): x is string => x !== null);
    const parts: string[] = [];
    if (ids.length) {
      parts.push(`t.category_id IN (${marks(ids.length)})`);
      params.push(...ids);
    }
    if (ids.length !== f.categoryIds.length) parts.push("t.category_id IS NULL");
    conds.push(parts.length ? `(${parts.join(" OR ")})` : "0");
  }
  if (f.persons) {
    const names = f.persons.filter((x) => x !== "");
    const parts: string[] = [];
    if (names.length) {
      parts.push(`EXISTS (SELECT 1 FROM household h WHERE h.id = t.household_id AND h.name IN (${marks(names.length)}))`);
      parts.push(`EXISTS (SELECT 1 FROM transaction_person tp JOIN person p ON p.id = tp.person_id WHERE tp.transaction_id = t.id AND p.name IN (${marks(names.length)}))`);
      params.push(...names, ...names);
    }
    if (names.length !== f.persons.length) {
      parts.push("(NOT EXISTS (SELECT 1 FROM household h WHERE h.id = t.household_id) AND NOT EXISTS (SELECT 1 FROM transaction_person tp WHERE tp.transaction_id = t.id))");
    }
    conds.push(parts.length ? `(${parts.join(" OR ")})` : "0");
  }
  return { conds, params };
}

/** Filters shared by `listTransactions` and `countTransactions`. */
export interface TransactionFilter {
  accountId?: string;
  from?: string;
  to?: string;
  categoryId?: string;
  text?: string;
  uncategorized?: boolean;
  parties?: string[];
  excludeMonths?: string[];
}

function transactionWhere(f: TransactionFilter): { where: string; params: SqlValue[] } {
  const conds: string[] = [];
  const params: SqlValue[] = [];
  const add = (cond: string, value?: SqlValue) => {
    conds.push(cond);
    if (value !== undefined) params.push(value);
  };
  if (f.accountId) add("t.account_id = ?", f.accountId);
  if (f.from) add("t.booking_date >= ?", f.from);
  if (f.to) add("t.booking_date <= ?", f.to);
  if (f.categoryId) add("t.category_id = ?", f.categoryId);
  if (f.uncategorized) add("t.category_id IS NULL");
  const party = partySql(f.parties);
  if (party.sql) {
    conds.push(party.sql);
    params.push(...party.params);
  }
  // Reconciled months are shown as totals instead (reconciliation.ts), so the limit only counts open months.
  if (f.excludeMonths?.length) {
    conds.push(`substr(t.booking_date, 1, 7) NOT IN (${f.excludeMonths.map(() => "?").join(", ")})`);
    params.push(...f.excludeMonths);
  }
  if (f.text) {
    conds.push("(t.text LIKE ? OR t.note LIKE ?)");
    params.push(`%${f.text}%`, `%${f.text}%`);
  }
  return { where: conds.length ? `WHERE ${conds.join(" AND ")}` : "", params };
}

/**
 * How many transactions match the filter, regardless of the list limit (wish 13.12.2026: the
 * status bar shows "Viser X af Y posteringer", so the user can judge whether to raise the limit).
 */
export async function countTransactions(db: DbAdapter, f: TransactionFilter = {}): Promise<number> {
  const { where, params } = transactionWhere(f);
  const rows = await db.select<{ n: number }>(`SELECT COUNT(*) AS n FROM bank_transaction t ${where}`, params);
  return Number(rows[0]?.n ?? 0);
}

export async function listTransactions(
  db: DbAdapter,
  f: TransactionFilter & { limit?: number | null; columns?: TransactionColumnFilter } = {},
): Promise<Row[]> {
  const base = transactionWhere(f);
  let where = base.where;
  const params = base.params;
  if (f.columns) {
    const col = columnFilterSql(f.columns);
    if (col.conds.length) where = `${where ? `${where} AND` : "WHERE"} ${col.conds.join(" AND ")}`;
    params.push(...col.params);
  }
  // `limit: null` means no limit (SQLite treats a negative LIMIT as none); the default stays 500.
  params.push(f.limit === null ? -1 : Math.max(1, Math.floor(f.limit ?? 500)));
  const rows = await db.select<Row>(
    `SELECT t.*, c.name AS category_name, a.name AS account_name,
            COALESCE(dc.name, dp.name) AS debtor_name, COALESCE(cc.name, cp.name) AS creditor_name
       FROM bank_transaction t
       LEFT JOIN category c ON c.id = t.category_id JOIN account a ON a.id = t.account_id
       LEFT JOIN contact dc ON dc.id = t.debtor_contact_id LEFT JOIN person dp ON dp.id = t.debtor_person_id
       LEFT JOIN contact cc ON cc.id = t.creditor_contact_id LEFT JOIN person cp ON cp.id = t.creditor_person_id
     ${where} ORDER BY t.booking_date DESC, t.rowid DESC LIMIT ?`,
    params,
  );
  return withCategoryPaths(db, rows);
}

/** Every value the column checklists of Økonomi › Posteringer can offer for a period ("" = a blank cell). */
export interface TransactionColumnValues {
  years: string[];
  accounts: string[];
  /** Category ids in use; null when a transaction has no category. */
  categoryIds: (string | null)[];
  counterparties: string[];
  persons: string[];
  items: string[];
}

/**
 * The distinct values of the filterable columns among all transactions in the period (wish 13.12.2026),
 * so a column's checklist lists e.g. every debtor and not only those among the rows fetched under the
 * list limit. Cheap: one grouped query per column.
 */
export async function transactionColumnValues(db: DbAdapter, f: { from?: string; to?: string } = {}): Promise<TransactionColumnValues> {
  const conds: string[] = [];
  const params: SqlValue[] = [];
  if (f.from) {
    conds.push("t.booking_date >= ?");
    params.push(f.from);
  }
  if (f.to) {
    conds.push("t.booking_date <= ?");
    params.push(f.to);
  }
  const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
  const and = conds.length ? `AND ${conds.join(" AND ")}` : "";
  const col = async (sql: string) => (await db.select<{ v: string | null }>(sql, params)).map((r) => r.v);
  const years = await col(`SELECT DISTINCT substr(t.booking_date, 1, 4) AS v FROM bank_transaction t ${where}`);
  const accounts = await col(`SELECT DISTINCT trim(a.name) AS v FROM bank_transaction t JOIN account a ON a.id = t.account_id ${where}`);
  const categoryIds = await col(`SELECT DISTINCT t.category_id AS v FROM bank_transaction t ${where}`);
  const counterparties = await col(
    `SELECT DISTINCT ${SHOWN_COUNTERPARTY_SQL} AS v FROM bank_transaction t
       LEFT JOIN contact dc ON dc.id = t.debtor_contact_id LEFT JOIN person dp ON dp.id = t.debtor_person_id
       LEFT JOIN contact cc ON cc.id = t.creditor_contact_id LEFT JOIN person cp ON cp.id = t.creditor_person_id ${where}`,
  );
  const persons = [
    ...(await col(`SELECT DISTINCT h.name AS v FROM bank_transaction t JOIN household h ON h.id = t.household_id ${where}`)),
    ...(await col(`SELECT DISTINCT p.name AS v FROM transaction_person tp JOIN bank_transaction t ON t.id = tp.transaction_id JOIN person p ON p.id = tp.person_id ${where}`)),
  ];
  const [noParty] = await db.select<{ n: number }>(
    `SELECT COUNT(*) AS n FROM bank_transaction t WHERE NOT EXISTS (SELECT 1 FROM household h WHERE h.id = t.household_id)
       AND NOT EXISTS (SELECT 1 FROM transaction_person tp WHERE tp.transaction_id = t.id) ${and} LIMIT 1`,
    params,
  );
  if (noParty && noParty.n > 0) persons.push("");
  const linked = new Set(
    await col(`SELECT DISTINCT l.transaction_id AS v FROM transaction_link l JOIN bank_transaction t ON t.id = l.transaction_id WHERE l.target_type IN ('item','vehicle') ${and}`),
  );
  const items = new Set<string>();
  for (const [id, list] of await transactionItems(db)) if (linked.has(id)) for (const i of list) items.add(i.label);
  const [all] = await db.select<{ n: number }>(`SELECT COUNT(*) AS n FROM bank_transaction t ${where}`, params);
  if ((all?.n ?? 0) > linked.size) items.add("");
  const strings = (xs: (string | null)[]) => [...new Set(xs.map((x) => x ?? ""))];
  return { years: strings(years), accounts: strings(accounts), categoryIds: [...new Set(categoryIds)], counterparties: strings(counterparties), persons: strings(persons), items: [...items] };
}

// ---------- Column filters over all transactions ----------

/**
 * Whether the column filters on Økonomi › Posteringer search every transaction in the period (true,
 * the default) or only the rows fetched under the list limit (wish 13.12.2026). Stored archive-wide.
 */
export const FILTER_ALL_TRANSACTIONS_SETTING = "finance.filter_all_transactions";

export async function getFilterAllTransactions(db: DbAdapter): Promise<boolean> {
  return (await getSetting<unknown>(db, FILTER_ALL_TRANSACTIONS_SETTING, true)) !== false;
}

export async function setFilterAllTransactions(ctx: Ctx, on: boolean): Promise<void> {
  await setSetting(ctx, FILTER_ALL_TRANSACTIONS_SETTING, on);
}

// ---------- Transaction list limit ----------

/**
 * How many transactions Økonomi › Posteringer fetches at most (wish 09.12.2026: set under
 * Indstillinger). Stored archive-wide as `finance.transaction_limit`; 0 means no limit.
 */
export const TRANSACTION_LIMIT_SETTING = "finance.transaction_limit";
export const DEFAULT_TRANSACTION_LIMIT = 5000;

/** A positive whole number, or null for no limit. Anything else falls back to the default. */
export function normalizeTransactionLimit(raw: unknown): number | null {
  if (raw === 0 || raw === null) return null;
  return typeof raw === "number" && Number.isInteger(raw) && raw > 0 ? raw : DEFAULT_TRANSACTION_LIMIT;
}

export async function getTransactionLimit(db: DbAdapter): Promise<number | null> {
  return normalizeTransactionLimit(await getSetting<unknown>(db, TRANSACTION_LIMIT_SETTING, DEFAULT_TRANSACTION_LIMIT));
}

/** null sets no limit. */
export async function setTransactionLimit(ctx: Ctx, limit: number | null): Promise<void> {
  if (limit !== null && !(Number.isInteger(limit) && limit > 0)) {
    throw new ValidationError([{ path: "limit", message: "Skriv et helt tal større end 0" }]);
  }
  await setSetting(ctx, TRANSACTION_LIMIT_SETTING, limit ?? 0);
}

// ---------- Budget ----------

export interface BudgetRow {
  category_id: string;
  name: string;
  kind: string;
  /** The parent category's name for a subcategory. */
  parent_name: string | null;
  /** The whole-year monthly amount (a line without month), null if none. */
  per_month: number | null;
  /** index 0..11 = Jan..Dec */
  budget: number[];
  actual: number[];
  budget_total: number;
  actual_total: number;
}

/**
 * Budget vs actual per category per month for a year (spec 04). Expenses are positive numbers.
 * A subcategory without its own budget counts towards its parent's budget when the parent has one.
 * `allCategories` also returns categories with neither budget nor spending (to fill in the budget).
 */
export async function budgetVsActual(db: DbAdapter, budgetId: string, opts: { allCategories?: boolean } = {}): Promise<BudgetRow[]> {
  const budget = await mustGet(db, "budget", budgetId);
  const year = String(budget.year);
  const cats = await db.select<{ id: string; name: string; kind: string; parent_id: string | null }>(
    "SELECT id, name, kind, parent_id FROM category WHERE archived_at IS NULL AND kind != 'transfer' ORDER BY kind DESC, name",
  );
  const byId = new Map(cats.map((c) => [c.id, c]));
  const lines = await db.select<{ category_id: string; month: number | null; amount_minor: number }>(
    "SELECT category_id, month, amount_minor FROM budget_line WHERE budget_id = ? ORDER BY rowid",
    [budgetId],
  );
  const actuals = await db.select<{ category_id: string; m: string; s: number }>(
    `SELECT category_id, substr(booking_date, 6, 2) AS m, SUM(amount_minor) AS s FROM bank_transaction
      WHERE substr(booking_date, 1, 4) = ? AND category_id IS NOT NULL GROUP BY category_id, m`,
    [year],
  );
  const rows = new Map<string, BudgetRow>();
  for (const c of cats) {
    const parent = c.parent_id ? byId.get(c.parent_id) : undefined;
    rows.set(c.id, { category_id: c.id, name: c.name, kind: c.kind, parent_name: parent?.name ?? null, per_month: null, budget: Array(12).fill(0), actual: Array(12).fill(0), budget_total: 0, actual_total: 0 });
  }
  const budgeted = new Set<string>();
  for (const l of lines) {
    const r = rows.get(l.category_id);
    if (!r) continue;
    budgeted.add(l.category_id);
    if (l.month === null) {
      r.budget = r.budget.map((v) => v + l.amount_minor);
      r.per_month = (r.per_month ?? 0) + l.amount_minor;
    } else r.budget[l.month - 1]! += l.amount_minor;
  }
  for (const a of actuals) {
    let id = a.category_id;
    const c = byId.get(id);
    if (c?.parent_id && !budgeted.has(id) && budgeted.has(c.parent_id)) id = c.parent_id;
    const r = rows.get(id);
    if (!r) continue;
    r.actual[Number(a.m) - 1]! += r.kind === "income" ? a.s : -a.s;
  }
  for (const r of rows.values()) {
    r.budget_total = r.budget.reduce((x, y) => x + y, 0);
    r.actual_total = r.actual.reduce((x, y) => x + y, 0);
  }
  return [...rows.values()].filter((r) => opts.allCategories || r.budget_total !== 0 || r.actual_total !== 0 || r.per_month !== null);
}

export interface MonthFinance {
  rows: { category_id: string; name: string; kind: string; budget: number; actual: number }[];
  uncategorized: number;
}

/** "Økonomi denne måned" on the dashboard: top-level categories (spec 04). */
export async function monthFinance(db: DbAdapter, yearMonth: string): Promise<MonthFinance> {
  const year = Number(yearMonth.slice(0, 4));
  const month = Number(yearMonth.slice(5, 7));
  const budgets = await db.select<{ id: string }>("SELECT id FROM budget WHERE year = ? ORDER BY rowid", [year]);
  const map = new Map<string, MonthFinance["rows"][number]>();
  const top = await db.select<{ id: string; parent_id: string | null; name: string; kind: string }>(
    "SELECT id, parent_id, name, kind FROM category WHERE kind != 'transfer'",
  );
  const byId = new Map(top.map((c) => [c.id, c]));
  const rootOf = (id: string) => {
    let c = byId.get(id);
    // Guard against a parent cycle in stored data, which would otherwise loop forever.
    const seen = new Set<string>();
    while (c?.parent_id && byId.get(c.parent_id) && !seen.has(c.id)) {
      seen.add(c.id);
      c = byId.get(c.parent_id);
    }
    return c;
  };
  const add = (catId: string, field: "budget" | "actual", v: number) => {
    const root = rootOf(catId);
    if (!root) return;
    const row = map.get(root.id) ?? { category_id: root.id, name: root.name, kind: root.kind, budget: 0, actual: 0 };
    row[field] += v;
    map.set(root.id, row);
  };
  for (const b of budgets) {
    const lines = await db.select<{ category_id: string; amount_minor: number }>(
      "SELECT category_id, amount_minor FROM budget_line WHERE budget_id = ? AND (month IS NULL OR month = ?)",
      [b.id, month],
    );
    for (const l of lines) add(l.category_id, "budget", l.amount_minor);
  }
  const tx = await db.select<{ category_id: string; s: number; kind: string }>(
    `SELECT t.category_id, SUM(t.amount_minor) AS s, c.kind FROM bank_transaction t JOIN category c ON c.id = t.category_id
      WHERE substr(t.booking_date, 1, 7) = ? GROUP BY t.category_id`,
    [yearMonth],
  );
  for (const t of tx) add(t.category_id, "actual", t.kind === "income" ? t.s : -t.s);
  const unc = await db.select<{ n: number }>(
    "SELECT count(*) AS n FROM bank_transaction WHERE category_id IS NULL AND substr(booking_date, 1, 7) = ?",
    [yearMonth],
  );
  return { rows: [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "da")), uncategorized: unc[0]?.n ?? 0 };
}

export interface RecurringSummary {
  /** `ended`: the end date has passed; listed, but not counted in the totals. */
  items: (Row & { monthly_minor: number; ended: boolean })[];
  monthly_total_minor: number;
  /** Monthly total per priority (migration 0005): keys "1".."5" and "none" (not rated). */
  monthly_by_priority: Record<string, number>;
}

/** Labels for recurring_expense.priority: 5 = obligatorisk … 1 = kan undværes. */
export const RECURRING_PRIORITY: [number, string][] = [
  [5, "Obligatorisk"],
  [4, "Vigtig"],
  [3, "Nyttig"],
  [2, "Rart at have"],
  [1, "Kan undværes"],
];

export async function recurringSummary(
  db: DbAdapter,
  opts: { today?: string; propertyId?: string; vehicleId?: string; personId?: string } = {},
): Promise<RecurringSummary> {
  const where = ["r.archived_at IS NULL"];
  const params: string[] = [];
  if (opts.propertyId) {
    where.push("r.property_id = ?");
    params.push(opts.propertyId);
  }
  if (opts.vehicleId) {
    where.push("r.vehicle_id = ?");
    params.push(opts.vehicleId);
  }
  if (opts.personId) {
    where.push("EXISTS (SELECT 1 FROM person_link pl WHERE pl.target_type = 'recurring_expense' AND pl.target_id = r.id AND pl.person_id = ?)");
    params.push(opts.personId);
  }
  const rows = await db.select<Row>(
    `SELECT r.*, c.name AS category_name, p.name AS property_name, v.name AS vehicle_name,
       pc.name AS payment_channel_name, pc.kind AS payment_channel_kind, pa.name AS payment_account_name,
       (SELECT group_concat(name, ', ') FROM (SELECT pe.name FROM person_link pl JOIN person pe ON pe.id = pl.person_id
          WHERE pl.target_type = 'recurring_expense' AND pl.target_id = r.id ORDER BY pe.name)) AS person_name
       FROM recurring_expense r
       LEFT JOIN category c ON c.id = r.category_id LEFT JOIN property p ON p.id = r.property_id LEFT JOIN vehicle v ON v.id = r.vehicle_id
       LEFT JOIN payment_channel pc ON pc.id = r.payment_channel_id LEFT JOIN account pa ON pa.id = pc.account_id
      WHERE ${where.join(" AND ")} ORDER BY r.name`,
    params,
  );
  const items = (await withCategoryPaths(db, rows)).map((r) => ({
    ...r,
    monthly_minor: monthlyAverage(Number(r.amount_minor), String(r.period)),
    ended: Boolean(opts.today && r.end_date && String(r.end_date) < opts.today),
  }));
  const active = items.filter((i) => !i.ended);
  const byPriority: Record<string, number> = {};
  for (const i of active) {
    const p = (i as Row).priority;
    const k = p == null ? "none" : String(p);
    byPriority[k] = (byPriority[k] ?? 0) + i.monthly_minor;
  }
  return { items, monthly_total_minor: active.reduce((a, i) => a + i.monthly_minor, 0), monthly_by_priority: byPriority };
}

// ---------- Loans (migration 0006) ----------

export const LOAN_KINDS: [string, string][] = [
  ["mortgage", "Realkreditlån"],
  ["bank", "Banklån"],
  ["car", "Billån"],
  ["student", "SU-lån"],
  ["consumer", "Forbrugslån"],
  ["private", "Privat lån"],
  ["other", "Andet"],
];

export interface LoanSummary {
  items: (Row & { monthly_payment_minor: number; lender_name: string | null })[];
  balance_total_minor: number;
  monthly_payment_total_minor: number;
}

/** Active loans with the payment as a monthly average, and totals. Optionally only one property's or vehicle's. */
export async function loanSummary(db: DbAdapter, opts: { propertyId?: string; vehicleId?: string } = {}): Promise<LoanSummary> {
  const where = ["l.archived_at IS NULL"];
  const params: string[] = [];
  if (opts.propertyId) {
    where.push("l.property_id = ?");
    params.push(opts.propertyId);
  }
  if (opts.vehicleId) {
    where.push("l.vehicle_id = ?");
    params.push(opts.vehicleId);
  }
  const rows = await db.select<Row>(
    `SELECT l.*, c.name AS lender_name FROM loan l LEFT JOIN contact c ON c.id = l.lender_contact_id WHERE ${where.join(" AND ")} ORDER BY l.name`,
    params,
  );
  const items = rows.map((r) => ({
    ...r,
    lender_name: (r.lender_name as string | null) ?? null,
    monthly_payment_minor: r.payment_minor == null ? 0 : monthlyAverage(Number(r.payment_minor), String(r.payment_period)),
  }));
  return {
    items,
    balance_total_minor: items.reduce((a, i) => a + Number((i as Row).balance_minor ?? 0), 0),
    monthly_payment_total_minor: items.reduce((a, i) => a + i.monthly_payment_minor, 0),
  };
}

export interface LoanOverlap {
  recurring_id: string;
  recurring_name: string;
  loan_id: string;
  loan_name: string;
  /** "amount": the same monthly amount (counted once in totals); "name": only the names match (a warning). */
  match: "amount" | "name";
}

/**
 * Recurring expenses that look like a loan's payment (review B2). They must not point at different
 * vehicles or properties (a recurring expense without one may match a loan with one). A match on the
 * monthly amount (within 1 kr) means the same payment and is counted once in totals; a match on the
 * name alone (one contains the other) is only shown as a warning.
 */
export async function recurringLoanOverlaps(db: DbAdapter, opts: { today?: string; vehicleId?: string; propertyId?: string } = {}): Promise<LoanOverlap[]> {
  const rec = (await recurringSummary(db, { today: opts.today, vehicleId: opts.vehicleId, propertyId: opts.propertyId })).items.filter((r) => !r.ended);
  const loans = (await loanSummary(db, { vehicleId: opts.vehicleId, propertyId: opts.propertyId })).items;
  const norm = (v: unknown) => String(v ?? "").trim().toLocaleLowerCase("da");
  const out: LoanOverlap[] = [];
  for (const r of rec) {
    for (const l of loans) {
      const conflict = (a: unknown, b: unknown) => a != null && b != null && a !== b;
      if (conflict(r.vehicle_id, l.vehicle_id) || conflict(r.property_id, l.property_id)) continue;
      // A loan on another vehicle/property than the recurring expense's is not the same payment.
      if ((r.vehicle_id && !l.vehicle_id && l.property_id) || (r.property_id && !l.property_id && l.vehicle_id)) continue;
      const amount = l.monthly_payment_minor > 0 && Math.abs(r.monthly_minor - l.monthly_payment_minor) <= 100;
      const rn = norm(r.name);
      const ln = norm(l.name);
      const named = rn.length > 2 && ln.length > 2 && (rn.includes(ln) || ln.includes(rn));
      if (amount || named) out.push({ recurring_id: String(r.id), recurring_name: String(r.name), loan_id: String(l.id), loan_name: String(l.name), match: amount ? "amount" : "name" });
    }
  }
  return out;
}

export interface FixedCostsWithLoans {
  recurring: RecurringSummary;
  /** Active loans (not ended) with a payment. */
  loans: LoanSummary["items"];
  loans_monthly_minor: number;
  /** Recurring expenses whose amount matches a loan's payment: counted once (as the loan). */
  overlap_monthly_minor: number;
  /** Recurring expenses + loan payments per month, overlaps counted once. */
  total_monthly_minor: number;
}

/** Faste udgifter including loan payments, so loans are visible as fixed costs (ønske 30.11.2026). */
export async function fixedCostsWithLoans(db: DbAdapter, opts: { today?: string } = {}): Promise<FixedCostsWithLoans> {
  const recurring = await recurringSummary(db, { today: opts.today });
  const loans = (await loanSummary(db)).items.filter((l) => l.monthly_payment_minor > 0 && !(opts.today && l.end_date && String(l.end_date) < opts.today));
  const loanIds = new Set(loans.map((l) => String(l.id)));
  const overlaps = (await recurringLoanOverlaps(db, { today: opts.today })).filter((o) => o.match === "amount" && loanIds.has(o.loan_id));
  const overlapIds = new Set(overlaps.map((o) => o.recurring_id));
  const overlap = recurring.items.filter((r) => !r.ended && overlapIds.has(String(r.id))).reduce((a, r) => a + r.monthly_minor, 0);
  const loansMonthly = loans.reduce((a, l) => a + l.monthly_payment_minor, 0);
  return { recurring, loans, loans_monthly_minor: loansMonthly, overlap_monthly_minor: overlap, total_monthly_minor: recurring.monthly_total_minor + loansMonthly - overlap };
}

export const INTEREST_DEDUCTION_KEY = "finance.interest_deduction_pct";
/** Default value of the Danish rentefradrag as a percentage of the interest (roughly a third for most). */
export const DEFAULT_INTEREST_DEDUCTION_PCT = 33;

export interface LoanInterest {
  loan_id: string;
  name: string;
  /** Interest per month with today's balance and rate. */
  monthly_now_minor: number | null;
  yearly_now_minor: number | null;
  /** Paid in interest since the start (estimate: payments made minus principal repaid), null if unknown. */
  paid_minor: number | null;
  /** Interest left until the loan is paid off with the current payment (simulation), null if unknown. */
  remaining_minor: number | null;
  /** The payment does not cover the interest: the loan is never paid off at this rate. */
  payment_below_interest: boolean;
}

export interface InterestOverview {
  deduction_pct: number;
  loans: LoanInterest[];
  totals: { monthly_now_minor: number; yearly_now_minor: number; paid_minor: number; remaining_minor: number };
}

const PERIOD_MONTHS: Record<string, number> = { month: 1, quarter: 3, half_year: 6, year: 12 };
const monthsFrom = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7)) - (Number(b.slice(8, 10)) < Number(a.slice(8, 10)) ? 1 : 0);

/** Interest a loan costs now, has cost and will cost (ønske 30.11.2026). Amounts before the deduction. */
export function loanInterest(l: Row, today: string): LoanInterest {
  const rate = l.interest_rate == null ? null : Number(l.interest_rate) / 100;
  const balance = l.balance_minor == null ? null : Number(l.balance_minor);
  const monthly = rate != null && balance != null ? Math.round((balance * rate) / 12) : null;
  let paid: number | null = null;
  const principal = l.principal_minor == null ? null : Number(l.principal_minor);
  const payment = l.payment_minor == null ? null : Number(l.payment_minor);
  if (principal != null && balance != null && payment != null && l.start_date) {
    const until = String(l.balance_date ?? today);
    const periods = Math.max(0, Math.floor(monthsFrom(String(l.start_date), until) / (PERIOD_MONTHS[String(l.payment_period)] ?? 1)));
    const p = periods * payment - (principal - balance);
    paid = periods > 0 && p >= 0 ? p : null;
  }
  let remaining: number | null = null;
  let below = false;
  if (rate != null && balance != null && payment != null && balance > 0) {
    const perMonth = monthlyAverage(payment, String(l.payment_period));
    let bal = balance;
    let sum = 0;
    for (let i = 0; i < 1200 && bal > 0; i++) {
      const interest = (bal * rate) / 12;
      if (perMonth <= interest) {
        below = true;
        break;
      }
      sum += interest;
      bal -= perMonth - interest;
    }
    remaining = below ? null : Math.round(sum);
  }
  return { loan_id: String(l.id), name: String(l.name), monthly_now_minor: monthly, yearly_now_minor: monthly == null ? null : monthly * 12, paid_minor: paid, remaining_minor: remaining, payment_below_interest: below };
}

/** Interest for all active loans with totals, and the deduction percentage from the settings. */
export async function interestOverview(db: DbAdapter, opts: { today: string }): Promise<InterestOverview> {
  const loans = (await loanSummary(db)).items.map((l) => loanInterest(l, opts.today));
  const sum = (k: "monthly_now_minor" | "yearly_now_minor" | "paid_minor" | "remaining_minor") => loans.reduce((a, l) => a + (l[k] ?? 0), 0);
  return {
    deduction_pct: await getInterestDeductionPct(db),
    loans,
    totals: { monthly_now_minor: sum("monthly_now_minor"), yearly_now_minor: sum("yearly_now_minor"), paid_minor: sum("paid_minor"), remaining_minor: sum("remaining_minor") },
  };
}

/** The value of the interest deduction in percent from the settings (default a third). */
export async function getInterestDeductionPct(db: DbAdapter): Promise<number> {
  const pct = await getSetting<number>(db, INTEREST_DEDUCTION_KEY);
  return typeof pct === "number" && pct >= 0 && pct <= 100 ? pct : DEFAULT_INTEREST_DEDUCTION_PCT;
}

/** An amount after the interest deduction (the deduction is worth `pct` % of the interest). */
export const afterDeduction = (minor: number, pct: number) => Math.round(minor * (1 - pct / 100));

// ---------- Generic profiles stored in settings ----------

export const PROFILES_KEY = "import.profiles";
