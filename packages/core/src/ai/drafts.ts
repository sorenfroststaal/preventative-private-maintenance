/**
 * Draft groups proposed by AI (spec 06 "propose" and "Kladdegrupper"). This module only
 * writes to ai_draft and copies files into indbakke/ai/ – nothing else.
 */
import { z } from "zod";
import type { Archive } from "../archive/archive";
import type { DbAdapter } from "../db/adapter";
import { registry, type Row } from "../domain/registry";
import { createSchema, fields, updateSchema, zRecurrence, type EntityType } from "../domain/schemas";
import type { Env } from "../env";
import { toIngredientRows } from "../food/recipes";
import { extOf, isImageExt, isReplaceableLink, MIME_BY_EXT, REPLACEMENT_EXTS, type DocumentLinkKey } from "../repo/documents";
import { rowLabel, ValidationError } from "../repo/entities";
import { getSetting } from "../repo/settings";
import { aiModuleOf, assertModule, canSee, hiddenHealthPersons, type AiAccess } from "./access";
import { expandRefs, isRef, isUuid, refOf, resolveRef } from "./compact";

/** Types that may be created/updated via propose (spec 06). */
export const PROPOSE_TYPES = [
  "person",
  "property",
  "item",
  "item_part",
  "building_part",
  "location",
  "contact",
  "vehicle",
  "pet",
  "loan",
  "pension",
  "testament",
  "lending",
  "gift",
  "odometer_reading",
  "work_order",
  "defect",
  "task",
  "policy",
  "claim",
  "bank_transaction",
  "recurring_expense",
  "budget_line",
  "health_visit",
  "health_screening",
  "health_vaccination",
  "health_medication",
  "health_allergy",
  "health_diagnosis",
  "health_measurement",
  "recipe",
  "meal_plan_entry",
  "shopping_item",
  "policy_coverage",
  "document",
  "stock_movement",
  "meter",
  "meter_reading",
  "category",
  "category_rule",
  "mileage_trip",
  "property_valuation",
] as const;

/** Operations a proposal can hold. Those the ai_draft.action CHECK does not know are stored as an update. */
export const PROPOSE_OPS = ["create", "update", "complete_task", "attach_document", "archive", "unlink", "move_link"] as const;

/** Types AI may propose to archive. Persons and testaments stay with the user. */
export const ARCHIVE_TYPES: string[] = PROPOSE_TYPES.filter((t) => registry[t].archivable && t !== "person" && t !== "testament");

/** Log entries: a wrong one is archived or corrected with a new entry, never rewritten by AI. */
const CREATE_ONLY = new Set(["stock_movement", "meter_reading"]);

/** Input of a stock movement: a change (`delta`) or a counted number (`count`); core works out the rest. */
const zStockInput = z
  .object({
    item_id: z.string().uuid(),
    delta: z.number().finite().refine((n) => n !== 0, { message: "kan ikke være 0" }).optional(),
    count: z.number().finite().min(0).optional(),
    note: z.string().nullish(),
    used_on_item_id: z.string().uuid().nullish(),
    movement_date: fields.stock_movement.movement_date.optional(),
  })
  .strict()
  .refine((d) => (d.delta === undefined) !== (d.count === undefined), { message: "Angiv enten delta (+/-) eller count (optalt antal)" })
  .refine((d) => d.count === undefined || (!d.used_on_item_id && !d.movement_date), { message: "used_on_item_id og movement_date bruges kun med delta" });

/** The schema a create/update proposal must pass, also when the user edits it in the inbox. */
export function proposalSchema(op: "create" | "update", type: string): z.ZodTypeAny {
  if (type === "stock_movement") return zStockInput;
  return op === "create" ? createSchema(type as EntityType) : updateSchema(type as EntityType);
}

/** Link tables: create only (no update), result is the composite key. */
const LINK_TYPES = new Set(["policy_coverage"]);

export const zProposeOp = z
  .object({
    op: z.enum(PROPOSE_OPS),
    type: z.string().optional(),
    ref: z.string().optional(),
    data: z.record(z.unknown()).optional(),
  })
  .strict();
export type ProposeOp = z.infer<typeof zProposeOp>;

export const zPropose = z
  .object({ ops: z.array(zProposeOp).min(1).max(100), rationale: z.string().trim().min(1), dry_run: z.boolean().optional() })
  .strict();

export class ProposeError extends Error {
  constructor(
    readonly index: number,
    message: string,
  ) {
    super(index > 0 ? `Operation ${index}: ${message}` : message);
    this.name = "ProposeError";
  }
}

/** Payload stored in ai_draft.payload_json. */
export interface DraftPayload {
  group: string;
  /** Id of an existing record with the same name (warning shown in the inbox). */
  duplicate_of?: string;
  index: number;
  op: ProposeOp["op"];
  type: string;
  /** Full id of the target (update, complete_task, attach target). */
  target_id?: string;
  data: Record<string, unknown>;
  /** recipe: structured ingredient rows. */
  ingredients?: unknown[];
  /** Links set together with the record (persons, companies, component); ids or "$n". */
  links?: DraftLinks;
  /** attach_document: archive-relative path of the copied file, or the document id. */
  file?: string;
  document_id?: string;
  /** attach_document with `replaces`: the image that is replaced, and the links the new one takes over. */
  replaces?: { document_id: string; links: DocumentLinkKey[] };
  /** unlink and move_link: the link row, and the record it is moved to (id or "$n"). */
  link?: { table: LinkTable; key: Record<string, string>; to?: { type: string; id: string } };
  /** Title of the existing record the operation is about, for the inbox. */
  old_title?: string;
  /** unlink and move_link: titles of the records the link goes from and to. */
  link_titles?: { from: string; to?: string };
}

type LinkTable = "document_link" | "transaction_link" | "policy_coverage";

/** Links AI may remove or move, by the type of the record that `ref` points at. */
const LINK_TABLES: Record<string, { table: LinkTable; column: string; targets: string[] }> = {
  document: { table: "document_link", column: "document_id", targets: [...(fields.document_link.target_type as unknown as { options: string[] }).options] },
  bank_transaction: { table: "transaction_link", column: "transaction_id", targets: [...fields.transaction_link.target_type.options] },
  policy: { table: "policy_coverage", column: "policy_id", targets: [...fields.policy_coverage.target_type.options] },
};

export interface ProposeContext {
  env: Env;
  archive: Archive;
  access: AiAccess;
  /** Allowed import folders when ai.allowed_import_dirs is not set (defaults: indbakke, Downloads, Overførsler). */
  homeDir?: string;
  /** Resolves symlinks and `..` (node: fs.realpath). */
  realpath?(p: string): Promise<string>;
  sep?: string;
}

const PLACEHOLDER = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const DOLLAR = /^\$(\d+)$/;

/** Replaces "$n" with a syntactically valid placeholder id so the shared Zod schema can validate. */
function placeholders(data: Record<string, unknown>, index: number, creates: Set<number>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    const m = typeof v === "string" ? DOLLAR.exec(v) : null;
    if (m) {
      const n = Number(m[1]);
      if (n >= index || !creates.has(n)) throw new ProposeError(index, `"$${n}" skal pege på en tidligere create-operation.`);
      out[k] = PLACEHOLDER(n);
    } else out[k] = v;
  }
  return out;
}

const issues = (e: unknown) => (e instanceof ValidationError ? e.message : e instanceof Error ? e.message : String(e));

/**
 * Compact description of the fields of a type for error messages, so an AI client can
 * correct a proposal without guessing: `name*` (required), `kind=house|apartment`,
 * `purchase_date:date`, `price_minor:øre`, `location_id:ref`.
 */
export function describeFields(type: string): string {
  const shape = (fields as Record<string, z.ZodRawShape>)[type];
  if (!shape && type !== "attach_document") return "";
  if (type === "document") {
    return `Gyldige felter for document (update): title (navnet), doc_date:ÅÅÅÅ-MM-DD, role=${DOC_ROLES.join("|")} (kategori; angiv også target:ref, hvis dokumentet er koblet til flere poster)`;
  }
  if (type === "stock_movement") {
    return "Gyldige felter for stock_movement (* = påkrævet): item_id*:ref, delta:tal (+ ind, - brugt) ELLER count:tal (optalt antal), note, used_on_item_id:ref, movement_date:ÅÅÅÅ-MM-DD";
  }
  const parts: string[] = [];
  for (const [key, schema] of Object.entries(shape ?? {})) {
    if (AI_FORBIDDEN_FIELDS[type]?.includes(key)) continue;
    let t: z.ZodTypeAny = schema as z.ZodTypeAny;
    let required = true;
    for (;;) {
      if (t instanceof z.ZodOptional || t instanceof z.ZodNullable) {
        required = false;
        t = t.unwrap();
      } else if (t instanceof z.ZodDefault) {
        required = false;
        t = t.removeDefault();
      } else if (t instanceof z.ZodEffects) {
        t = t.innerType();
      } else break;
    }
    let hint = "";
    if (t instanceof z.ZodEnum) hint = `=${(t.options as string[]).join("|")}`;
    else if (t instanceof z.ZodUnion) hint = "=0|1";
    else if (key.endsWith("_minor")) hint = ":øre";
    else if (key.endsWith("_date") || key.endsWith("_until") || key === "plan_date") hint = ":ÅÅÅÅ-MM-DD";
    else if (key.endsWith("_id")) hint = ":ref";
    else if (key.endsWith("_json")) hint = ":JSON-tekst";
    else if (t instanceof z.ZodNumber) hint = ":tal";
    parts.push(`${key}${required ? "*" : ""}${hint}`);
  }
  if (type === "recipe") parts.push("ingredients:[tekstlinjer]");
  if (LINK_FIELDS[type]?.includes("person_ids")) parts.push("person_ids:[ref] (sætter præcis disse personer)");
  if (LINK_FIELDS[type]?.includes("company_ids")) parts.push("company_ids:[ref] (sætter præcis disse virksomheder)");
  if (LINK_FIELDS[type]?.includes("component_id")) parts.push("component_id:ref (genstand, komponent eller bil; null fjerner)");
  if (type === "task") parts.push('recurrence:{kind=fixed|interval,unit=day|week|month|year,every,month?,day?}', "first_due_date:ÅÅÅÅ-MM-DD (create)", "due_date:ÅÅÅÅ-MM-DD (update, næste forekomst)");
  if (type === "attach_document") {
    return `Gyldige felter for attach_document (* = påkrævet): document:ref ELLER file_path, target*:ref (eller ref på operationen), role*=${DOC_ROLES.join("|")}, title, doc_date:ÅÅÅÅ-MM-DD, replaces:ref (erstatter det billede; target og role udelades, eller begrænser, hvor det erstattes)`;
  }
  return `Gyldige felter for ${type} (* = påkrævet): ${parts.join(", ")}`;
}

const DOC_ROLES: string[] = [...fields.document_link.role.options];

/** Types a document can be linked to (document_link.target_type). */
export const ATTACHABLE: string[] = [...(fields.document_link.target_type as unknown as { options: string[] }).options];
const notAttachable = (type: string) => `Bilag kan ikke kobles til ${type}. Bilag kan kobles til: ${ATTACHABLE.join(", ")}.`;

/** Types created earlier in the same propose call, for checking "$n" targets. */
const createdTypeMaps = new Map<string, Map<number, string>>();
const createdTypes = (group: string) => {
  let m = createdTypeMaps.get(group);
  if (!m) {
    m = new Map();
    createdTypeMaps.set(group, m);
  }
  return m;
};

/** Columns that identify a record for the duplicate warning (spec: brugerens feedback, A10). */
const DUPLICATE_KEYS: Record<string, string[]> = {
  person: ["name"],
  property: ["name"],
  item: ["name"],
  building_part: ["name"],
  vehicle: ["registration", "name"],
  pet: ["name"],
  contact: ["name"],
  policy: ["policy_number", "title"],
  recurring_expense: ["name"],
  recipe: ["name"],
  location: ["name"],
  category: ["name"],
  meter: ["name", "meter_number"],
};

/** An active record of the same type with the same identifying value (case-insensitive). */
async function findDuplicate(db: DbAdapter, type: string, data: Record<string, unknown>): Promise<{ id: string; label: string } | null> {
  for (const col of DUPLICATE_KEYS[type] ?? []) {
    const v = data[col];
    if (typeof v !== "string" || !v.trim()) continue;
    const archived = (await db.select<{ name: string }>(`PRAGMA table_info(${type})`)).some((c) => c.name === "archived_at") ? "AND archived_at IS NULL" : "";
    const r = await db.select<{ id: string }>(`SELECT id FROM ${type} WHERE lower(trim(${col})) = lower(trim(?)) ${archived} LIMIT 1`, [v]);
    if (r[0]) return { id: r[0].id, label: v.trim() };
  }
  return null;
}

/** Links a proposal may set on a record, outside the table columns (same rules as the app's pickers). */
export interface DraftLinks {
  /** bank_transaction: persons on the transaction; item, recurring_expense: household members it belongs to. */
  person_ids?: string[];
  /** person: the companies the person is linked to. */
  company_ids?: string[];
  /** bank_transaction: the item, component or car in the Komponent column (null = none). */
  component?: { type: "item" | "vehicle"; id: string } | null;
  /** document: new category on one of its links. */
  document_role?: { link: DocumentLinkKey; role: DocumentLinkKey["role"] };
}

/** Which link fields each type accepts in `data`. */
const LINK_FIELDS: Record<string, string[]> = {
  bank_transaction: ["person_ids", "component_id"],
  item: ["person_ids"],
  recurring_expense: ["person_ids"],
  person: ["company_ids"],
};

/** Resolves one ref (or "$n" to an earlier create of one of `tables`) to a full, active id. */
async function linkTarget(db: DbAdapter, group: string, index: number, key: string, v: unknown, tables: string[]): Promise<{ type: string; id: string }> {
  if (typeof v !== "string") throw new ProposeError(index, `${key}: skal være en ref.`);
  const m = DOLLAR.exec(v);
  if (m) {
    const t = createdTypes(group).get(Number(m[1]));
    if (!t || !tables.includes(t)) throw new ProposeError(index, `${key}: "$${m[1]}" skal pege på en ${tables.join(" eller ")}, der oprettes tidligere i samme forslag.`);
    return { type: t, id: v };
  }
  let r: { type: string; id: string };
  try {
    r = await resolveRef(db, v, tables);
  } catch (e) {
    throw new ProposeError(index, `${key}: ${issues(e)}`);
  }
  const [row] = await db.select<{ archived_at: string | null }>(`SELECT archived_at FROM ${r.type} WHERE id = ?`, [r.id]);
  if (row?.archived_at) throw new ProposeError(index, `${key}: ${r.type} ${refOf(r.id)} er arkiveret.`);
  return r;
}

/** Takes the link fields out of `data` (mutates it) and checks them. */
async function takeLinks(db: DbAdapter, access: AiAccess, group: string, index: number, type: string, data: Record<string, unknown>): Promise<DraftLinks | undefined> {
  const allowed = LINK_FIELDS[type] ?? [];
  const links: DraftLinks = {};
  let any = false;
  for (const key of ["person_ids", "company_ids", "component_id"]) {
    if (!(key in data)) continue;
    if (!allowed.includes(key)) throw new ProposeError(index, `${key} bruges ikke ved ${type}.`);
    const v = data[key];
    delete data[key];
    any = true;
    if (key === "component_id") {
      if (v === null) links.component = null;
      else {
        const t = await linkTarget(db, group, index, key, v, ["item", "vehicle"]);
        if (t.type === "vehicle") assertModule(access, "vehicle");
        links.component = { type: t.type as "item" | "vehicle", id: t.id };
      }
      continue;
    }
    if (!Array.isArray(v)) throw new ProposeError(index, `${key}: skal være en liste af refs (tom liste fjerner alle).`);
    const table = key === "person_ids" ? "person" : "contact";
    const ids: string[] = [];
    for (const x of v) ids.push((await linkTarget(db, group, index, key, x, [table])).id);
    if (key === "person_ids" && type !== "bank_transaction") {
      const real = ids.filter((id) => !DOLLAR.test(id));
      if (real.length) {
        const outside = await db.select<{ name: string }>(`SELECT name FROM person WHERE household = 0 AND id IN (${real.map(() => "?").join(",")})`, real);
        if (outside.length) throw new ProposeError(index, `person_ids: ${outside.map((p) => p.name).join(", ")} er ikke med i husstanden.`);
      }
    }
    links[key as "person_ids" | "company_ids"] = [...new Set(ids)];
  }
  return any ? links : undefined;
}

/** Fields AI may change on an imported bank transaction (it never creates one). */
const TRANSACTION_AI_FIELDS = ["category_id", "note", "household_id", "debtor_contact_id", "debtor_person_id", "creditor_contact_id", "creditor_person_id"];
const TRANSACTION_AI_ALL = [...TRANSACTION_AI_FIELDS, "person_ids", "component_id"];
const COUNTERPARTY_TABLE: Record<string, "contact" | "person"> = {
  debtor_contact_id: "contact",
  debtor_person_id: "person",
  creditor_contact_id: "contact",
  creditor_person_id: "person",
};

/**
 * Checks debtor/creditor/household on a transaction update: a company or a person per role (never both),
 * pointing at an active record or at a contact/person created earlier in the same group ("$n").
 */
async function checkTransactionParties(db: DbAdapter, group: string, index: number, raw: Record<string, unknown>, expanded: Record<string, unknown>) {
  for (const role of ["debtor", "creditor"]) {
    if (expanded[`${role}_contact_id`] && expanded[`${role}_person_id`]) {
      throw new ProposeError(index, `bank_transaction: ${role} er enten en virksomhed (${role}_contact_id) eller en person (${role}_person_id), ikke begge.`);
    }
  }
  for (const [key, table] of Object.entries({ ...COUNTERPARTY_TABLE, household_id: "household" })) {
    const v = expanded[key];
    if (v === undefined || v === null) continue;
    const m = typeof raw[key] === "string" ? DOLLAR.exec(raw[key] as string) : null;
    if (m) {
      const t = createdTypes(group).get(Number(m[1]));
      if (t !== table) throw new ProposeError(index, `${key}: "$${m[1]}" skal pege på en ${table}, der oprettes tidligere i samme forslag.`);
      continue;
    }
    const cols = await db.select<{ name: string }>(`PRAGMA table_info(${table})`);
    const archived = cols.some((c) => c.name === "archived_at") ? " AND archived_at IS NULL" : "";
    const r = await db.select(`SELECT 1 FROM ${table} WHERE id = ?${archived}`, [String(v)]);
    if (!r.length) throw new ProposeError(index, `${key}: ingen aktiv ${table} med det id.`);
  }
}

/** Fields AI may not set (access control and privacy stay with the user). */
const AI_FORBIDDEN_FIELDS: Record<string, string[]> = {
  person: ["app_user_id", "health_private_user_id"],
  category_rule: ["created_from"],
};

function validate(schema: z.ZodTypeAny, data: unknown, index: number, type?: string) {
  const r = schema.safeParse(data);
  if (!r.success) {
    const msg = r.error.issues.map((i) => (i.code === "unrecognized_keys" ? `ukendte felter: ${i.keys.join(", ")}` : `${i.path.join(".")}: ${i.message}`)).join("; ");
    throw new ProposeError(index, type ? `${msg}. ${describeFields(type)}` : msg);
  }
}

async function allowedDirs(ctx: ProposeContext): Promise<string[]> {
  const stored = await getSetting<string[]>(ctx.archive.db, "ai.allowed_import_dirs");
  if (Array.isArray(stored) && stored.length) return stored;
  const dirs = [ctx.archive.path("indbakke")];
  if (ctx.homeDir) dirs.push(ctx.env.fs.join(ctx.homeDir, "Downloads"), ctx.env.fs.join(ctx.homeDir, "Overførsler"));
  return dirs;
}

/** True if `path` (after resolving symlinks and `..`) lies inside one of the allowed folders. */
export async function isAllowedImportPath(ctx: ProposeContext, path: string): Promise<boolean> {
  if (path.split(/[\\/]/).includes("..")) return false;
  const real = ctx.realpath ?? (async (p: string) => p);
  const sep = ctx.sep ?? "/";
  let target: string;
  try {
    target = await real(path);
  } catch {
    return false;
  }
  for (const d of await allowedDirs(ctx)) {
    let dir: string;
    try {
      dir = await real(d);
    } catch {
      continue;
    }
    const prefix = dir.endsWith(sep) ? dir : dir + sep;
    if (target.startsWith(prefix)) return true;
  }
  return false;
}

interface Prepared {
  /** Shown to the AI client and in the inbox, e.g. a record with the same name exists. */
  warning?: string;
  payload: DraftPayload;
  action: "create" | "update" | "complete_task" | "attach_document";
  entity_type: string;
  entity_id: string | null;
  copy?: { from: string; rel: string };
}

/** A document the AI may see, by ref. */
async function visibleDocument(db: DbAdapter, access: AiAccess, index: number, ref: string, hidden: Set<string>): Promise<Row> {
  const { id } = await resolveRef(db, ref, ["document"]);
  const row = (await db.select<Row>("SELECT * FROM document WHERE id = ?", [id]))[0]!;
  if (!(await canSee(db, access, "document", row, hidden))) throw new ProposeError(index, "Dokumentet er ikke tilgængeligt for AI.");
  return row;
}

/** The document's links to records the AI may see, optionally only those to `target`. */
async function visibleLinks(db: DbAdapter, access: AiAccess, documentId: string, hidden: Set<string>, target?: string): Promise<DocumentLinkKey[]> {
  const only = target === undefined ? null : (await resolveRef(db, target)).id;
  const rows = await db.select<DocumentLinkKey>("SELECT target_type, target_id, role FROM document_link WHERE document_id = ? ORDER BY rowid", [documentId]);
  const out: DocumentLinkKey[] = [];
  for (const l of rows) {
    if (only && l.target_id !== only) continue;
    const row = (await db.select<Row>(`SELECT * FROM ${l.target_type} WHERE id = ?`, [l.target_id]))[0];
    if (row && (await canSee(db, access, l.target_type, row, hidden))) out.push({ target_type: l.target_type, target_id: l.target_id, role: l.role });
  }
  return out;
}

const documentTitle = (d: Row) => String(d.title ?? d.filename);

/** Takes `role` and `target` out of a document update (mutates `data`): the category belongs to the link. */
async function takeDocumentRole(db: DbAdapter, access: AiAccess, index: number, doc: Row, data: Record<string, unknown>, hidden: Set<string>): Promise<DraftLinks | undefined> {
  const { role, target } = data;
  delete data.role;
  delete data.target;
  if (role === undefined && target === undefined) return undefined;
  if (typeof role !== "string" || !DOC_ROLES.includes(role)) throw new ProposeError(index, `role skal være en af: ${DOC_ROLES.join(", ")}.`);
  if (target !== undefined && typeof target !== "string") throw new ProposeError(index, "target skal være en ref.");
  const links = await visibleLinks(db, access, String(doc.id), hidden, target);
  if (!links.length) throw new ProposeError(index, target ? "Dokumentet er ikke koblet til target." : "Dokumentet er ikke koblet til noget. Brug attach_document med document, target og role.");
  if (links.length > 1) {
    throw new ProposeError(index, `Dokumentet har flere koblinger: ${links.map((l) => `${l.target_type} ${refOf(l.target_id)} (${l.role})`).join(", ")}. ${target ? "Kategorien kan kun rettes i appen." : "Angiv target."}`);
  }
  return { document_role: { link: links[0]!, role: role as DocumentLinkKey["role"] } };
}

/** Checks a file to import (type, allowed folder, exists) and says where its copy goes. */
async function prepareFile(ctx: ProposeContext, path: string, index: number, group: string): Promise<{ from: string; rel: string }> {
  const ext = extOf(path);
  if (!(ext in MIME_BY_EXT)) throw new ProposeError(index, `Filtypen .${ext || "?"} understøttes ikke.`);
  if (!(await isAllowedImportPath(ctx, path))) {
    throw new ProposeError(index, "file_path ligger uden for de tilladte mapper (indbakke og Overførsler/Downloads). Se Indstillinger → AI-adgang.");
  }
  if (!(await ctx.env.fs.exists(path))) throw new ProposeError(index, "Filen findes ikke.");
  return { from: path, rel: `indbakke/ai/${group}-${index}.${ext}` };
}

interface ReplaceData {
  document?: string;
  file_path?: string;
  replaces: string;
  target?: string;
  role?: string;
}

/**
 * attach_document with `replaces`: the new image takes over the old one's photo links. Without target/role
 * that is every link the AI may see. Links the AI may not see are left alone.
 */
async function prepareReplace(ctx: ProposeContext, d: ReplaceData, index: number, group: string, hidden: Set<string>): Promise<Prepared> {
  const db = ctx.archive.db;
  const old = await visibleDocument(db, ctx.access, index, d.replaces, hidden);
  if (!isImageExt(old.ext)) throw new ProposeError(index, `replaces: kun billeder kan erstattes (dokumentet er .${String(old.ext)}).`);
  const links = (await visibleLinks(db, ctx.access, String(old.id), hidden, d.target)).filter((l) => isReplaceableLink(l.role) && (d.role === undefined || l.role === d.role));
  if (!links.length) {
    throw new ProposeError(index, `replaces: billedet er ikke koblet som foto${d.target ? " til target" : " til en post"}. Kvitteringer og andre bilag kan ikke erstattes.`);
  }
  const payload: DraftPayload = { group, index, op: "attach_document", type: "document_link", data: { ...d }, replaces: { document_id: String(old.id), links }, old_title: documentTitle(old) };
  const badType = (ext: string) => new ProposeError(index, `Det nye billede skal være en JPG- eller PNG-fil (ikke .${ext || "?"}).`);
  const same = new ProposeError(index, "Det nye billede er det samme som det gamle.");
  let copy: Prepared["copy"];
  if (d.document) {
    const doc = await visibleDocument(db, ctx.access, index, d.document, hidden);
    if (!REPLACEMENT_EXTS.includes(String(doc.ext))) throw badType(String(doc.ext));
    if (doc.id === old.id) throw same;
    payload.document_id = String(doc.id);
  } else {
    copy = await prepareFile(ctx, d.file_path!, index, group);
    if (!REPLACEMENT_EXTS.includes(extOf(copy.from))) throw badType(extOf(copy.from));
    if ((await ctx.env.fs.sha256File(copy.from)) === old.sha256) throw same;
    payload.file = copy.rel;
  }
  return { payload, action: "attach_document", entity_type: "document", entity_id: String(old.id), copy };
}

/** The record a new entry is about: checked (AI may see it, not archived) and named for the inbox. */
const ABOUT: Record<string, [column: string, table: string][]> = {
  stock_movement: [["item_id", "item"], ["used_on_item_id", "item"]],
  meter_reading: [["meter_id", "meter"]],
  category_rule: [["category_id", "category"]],
  property_valuation: [["property_id", "property"]],
};

async function aboutRecord(db: DbAdapter, access: AiAccess, index: number, type: string, data: Record<string, unknown>, hidden: Set<string>): Promise<string | undefined> {
  let title: string | undefined;
  for (const [i, [column, table]] of (ABOUT[type] ?? []).entries()) {
    const v = data[column];
    if (typeof v !== "string" || DOLLAR.test(v)) continue;
    const row = await visibleRecord(db, access, index, v, [table], hidden);
    if (row.row.archived_at) throw new ProposeError(index, `${column}: posten er arkiveret.`);
    if (i === 0) title = titleOf(row);
  }
  return title;
}

interface Found {
  type: string;
  id: string;
  row: Row;
}
const titleOf = (f: Found) => rowLabel(f.row) ?? f.type;

/** A record by ref that is in a shared module and that the AI may see. */
async function visibleRecord(db: DbAdapter, access: AiAccess, index: number, ref: string, types: string[] | undefined, hidden: Set<string>): Promise<Found> {
  const { type, id } = await resolveRef(db, ref, types);
  assertModule(access, aiModuleOf(type));
  const row = (await db.select<Row>(`SELECT * FROM ${type} WHERE id = ?`, [id]))[0]!;
  if (!(await canSee(db, access, type, row, hidden))) throw new ProposeError(index, "Posten er ikke tilgængelig for AI.");
  return { type, id, row };
}

/** archive: hides the record from the lists; nothing is deleted. */
async function prepareArchive(ctx: ProposeContext, op: ProposeOp, index: number, group: string, hidden: Set<string>): Promise<Prepared> {
  const db = ctx.archive.db;
  if (!op.ref) throw new ProposeError(index, "archive kræver ref.");
  if (Object.keys(op.data ?? {}).length) throw new ProposeError(index, "archive tager kun ref.");
  const f = await visibleRecord(db, ctx.access, index, op.ref, undefined, hidden);
  if (!ARCHIVE_TYPES.includes(f.type)) throw new ProposeError(index, `${f.type} kan ikke arkiveres af AI. Det kan: ${ARCHIVE_TYPES.join(", ")}.`);
  if (f.row.archived_at) throw new ProposeError(index, "Posten er allerede arkiveret.");
  let warning: string | undefined;
  if (f.type === "item") {
    const [k] = await db.select<{ n: number }>("SELECT count(*) AS n FROM item WHERE parent_item_id = ? AND archived_at IS NULL", [f.id]);
    if (k?.n) warning = `${k.n} ${k.n === 1 ? "komponent" : "komponenter"} under genstanden arkiveres også.`;
  }
  return { payload: { group, index, op: "archive", type: f.type, target_id: f.id, data: {}, old_title: titleOf(f) }, warning, action: "update", entity_type: f.type, entity_id: f.id };
}

/** unlink {target, role?} removes one link of a document, transaction or policy; move_link also takes `to`. */
async function prepareLinkChange(ctx: ProposeContext, op: ProposeOp, kind: "unlink" | "move_link", index: number, group: string, hidden: Set<string>): Promise<Prepared> {
  const db = ctx.archive.db;
  if (!op.ref) throw new ProposeError(index, `${kind} kræver ref på dokumentet, posteringen eller policen.`);
  const shape = z.object({ target: z.string(), role: z.string().optional(), ...(kind === "move_link" ? { to: z.string() } : {}) }).strict();
  const parsed = shape.safeParse(op.data ?? {});
  if (!parsed.success) {
    throw new ProposeError(index, `${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}. Gyldige felter for ${kind}: target*:ref (posten, der er koblet til), role (kun dokumenter)${kind === "move_link" ? ", to*:ref (den nye post)" : ""}`);
  }
  const d = parsed.data as { target: string; role?: string; to?: string };
  const from = await visibleRecord(db, ctx.access, index, op.ref, Object.keys(LINK_TABLES), hidden);
  const { table, column, targets } = LINK_TABLES[from.type]!;
  if (d.role !== undefined && table !== "document_link") throw new ProposeError(index, "role bruges kun ved dokumenter.");
  const target = await visibleRecord(db, ctx.access, index, d.target, targets, hidden);
  const rows = (await db.select<Record<string, string>>(`SELECT * FROM ${table} WHERE ${column} = ? AND target_type = ? AND target_id = ?`, [from.id, target.type, target.id])).filter(
    (r) => d.role === undefined || r.role === d.role,
  );
  if (!rows.length) throw new ProposeError(index, "Der er ingen kobling mellem ref og target.");
  if (rows.length > 1) throw new ProposeError(index, `Der er flere koblinger til target. Angiv role: ${rows.map((r) => r.role).join(", ")}.`);
  const link: DraftPayload["link"] = { table, key: { ...rows[0]! } };
  const link_titles: DraftPayload["link_titles"] = { from: titleOf(target) };
  if (d.to !== undefined) {
    const m = DOLLAR.exec(d.to);
    if (m) {
      const t = createdTypes(group).get(Number(m[1]));
      if (!t || !targets.includes(t)) throw new ProposeError(index, `to: "${d.to}" skal pege på en ${targets.join(", ")}, der oprettes tidligere i samme forslag.`);
      link.to = { type: t, id: d.to };
      link_titles.to = `den nye post i operation ${m[1]}`;
    } else {
      const to = await visibleRecord(db, ctx.access, index, d.to, targets, hidden);
      if (to.row.archived_at) throw new ProposeError(index, "to: posten er arkiveret.");
      if (to.id === target.id) throw new ProposeError(index, "to og target er den samme post.");
      link.to = { type: to.type, id: to.id };
      link_titles.to = titleOf(to);
    }
  }
  return {
    payload: { group, index, op: kind, type: from.type, target_id: from.id, data: { ...d }, link, link_titles, old_title: titleOf(from) },
    action: "update",
    entity_type: from.type,
    entity_id: from.id,
  };
}

async function prepareOp(ctx: ProposeContext, op: ProposeOp, index: number, group: string, creates: Set<number>): Promise<Prepared> {
  const db = ctx.archive.db;
  const access = ctx.access;
  const hidden = await hiddenHealthPersons(db, access);
  try {
    if (op.op === "create" || op.op === "update") {
      const type = op.type;
      if (!type || !(PROPOSE_TYPES as readonly string[]).includes(type)) {
        throw new ProposeError(index, `type skal være en af: ${PROPOSE_TYPES.join(", ")}.`);
      }
      assertModule(access, aiModuleOf(type));
      const { ingredients, ...rest0 } = (op.data ?? {}) as Record<string, unknown> & { ingredients?: unknown };
      // Tasks: recurrence as an object and the first due date (createTask), outside the table schema.
      const { recurrence, first_due_date, due_date, ...rest } =
        type === "task" ? (rest0 as Record<string, unknown>) : { ...rest0, recurrence: undefined, first_due_date: undefined, due_date: undefined };
      const taskExtras: Record<string, unknown> = {};
      if (type === "task") {
        if (recurrence !== undefined) {
          const r = zRecurrence.safeParse(recurrence);
          if (!r.success) throw new ProposeError(index, `recurrence: ${r.error.issues.map((i) => i.message).join("; ")}. Fx {"kind":"fixed","unit":"year","every":1,"month":11,"day":1} eller {"kind":"interval","unit":"month","every":6}`);
          taskExtras.recurrence = r.data;
        }
        if (first_due_date !== undefined) {
          if (op.op !== "create") throw new ProposeError(index, "first_due_date bruges ved create; brug due_date ved update.");
          if (typeof first_due_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(first_due_date)) throw new ProposeError(index, "first_due_date skal være ÅÅÅÅ-MM-DD.");
          taskExtras.first_due_date = first_due_date;
        }
        if (due_date !== undefined) {
          if (op.op !== "update") throw new ProposeError(index, "due_date bruges ved update; brug first_due_date ved create.");
          if (due_date !== null && (typeof due_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(due_date))) throw new ProposeError(index, "due_date skal være ÅÅÅÅ-MM-DD.");
          taskExtras.due_date = due_date;
        }
      }
      let doc: Row | undefined;
      let docLinks: DraftLinks | undefined;
      if (type === "document") {
        if (op.op === "create") throw new ProposeError(index, "Dokumenter oprettes med attach_document (file_path eller document).");
        const extra = Object.keys(rest).filter((k) => !["title", "doc_date", "role", "target"].includes(k));
        if (extra.length) throw new ProposeError(index, `document: kun title, doc_date og role kan ændres (ikke ${extra.join(", ")}).`);
        if (!op.ref) throw new ProposeError(index, "update kræver ref.");
        doc = await visibleDocument(db, access, index, op.ref, hidden);
        docLinks = await takeDocumentRole(db, access, index, doc, rest, hidden);
      }
      if (ingredients !== undefined && type !== "recipe") throw new ProposeError(index, "ingredients bruges kun ved recipe.");
      const links = docLinks ?? (await takeLinks(db, access, group, index, type, rest));
      const expanded = await expandRefs(db, rest);
      const withPh = placeholders(expanded, index, creates);
      // Health records must belong to a person the AI user may see.
      if (type.startsWith("health_") && typeof expanded.person_id === "string" && hidden.has(expanded.person_id)) {
        throw new ProposeError(index, "Helbredsoplysningerne for personen er private.");
      }
      let rows: unknown[] | undefined;
      if (ingredients !== undefined) {
        try {
          rows = toIngredientRows(ingredients as never);
        } catch (e) {
          throw new ProposeError(index, `ingredients: ${issues(e)}`);
        }
      }
      const forbidden = Object.keys(expanded).filter((k) => AI_FORBIDDEN_FIELDS[type]?.includes(k));
      if (forbidden.length) throw new ProposeError(index, `${forbidden.join(", ")} kan kun ændres af brugeren i appen.`);
      if (op.op === "update" && CREATE_ONLY.has(type)) {
        throw new ProposeError(index, type === "stock_movement" ? "stock_movement kan kun oprettes. Ret antallet med en ny bevægelse (delta eller count)." : `${type} kan kun oprettes. Er posten forkert, så foreslå archive og opret en ny.`);
      }
      if (type === "category_rule" && expanded.match_type === "regex") {
        throw new ProposeError(index, "category_rule: AI kan kun foreslå contains og starts_with. Regex oprettes af brugeren i appen.");
      }
      if (type === "mileage_trip" && expanded.vehicle_id) assertModule(access, "vehicle");
      const about = await aboutRecord(db, access, index, type, expanded, hidden);
      if (op.op === "create") {
        validate(proposalSchema("create", type), withPh, index, type);
        if (type === "meal_plan_entry" && !expanded.recipe_id && !String(expanded.title ?? "").trim()) {
          throw new ProposeError(index, "meal_plan_entry kræver recipe_id eller title.");
        }
        if (type === "bank_transaction") throw new ProposeError(index, `bank_transaction kan kun opdateres (${TRANSACTION_AI_ALL.join(", ")}).`);
        if (type === "policy_coverage") {
          // Polymorphic target: check that it exists (unless it is created in the same group).
          const target = String(expanded.target_id ?? "");
          if (!DOLLAR.test(target)) await resolveRef(db, target, [String(expanded.target_type)]);
          if (!DOLLAR.test(String(expanded.policy_id ?? ""))) await resolveRef(db, String(expanded.policy_id), ["policy"]);
        }
        if (!LINK_TYPES.has(type)) {
          creates.add(index);
          createdTypes(group).set(index, type);
        }
        const dup = await findDuplicate(db, type, expanded);
        return {
          payload: { group, index, op: op.op, type, data: { ...expanded, ...taskExtras }, ...(rows ? { ingredients: rows } : {}), ...(links ? { links } : {}), ...(dup ? { duplicate_of: dup.id } : {}), ...(about ? { old_title: about } : {}) },
          warning: dup ? `${type} "${dup.label}" findes allerede (ref ${refOf(dup.id)}). Brug update i stedet for at oprette en dublet.` : undefined,
          action: "create",
          entity_type: type,
          entity_id: null,
        };
      }
      if (LINK_TYPES.has(type)) throw new ProposeError(index, `${type} kan kun oprettes (create).`);
      if (!op.ref) throw new ProposeError(index, "update kræver ref.");
      const target = await resolveRef(db, op.ref, [type]);
      const row = (await db.select<Row>(`SELECT * FROM ${type} WHERE id = ?`, [target.id]))[0]!;
      if (!(await canSee(db, access, type, row, hidden))) throw new ProposeError(index, "Posten er ikke tilgængelig for AI.");
      if (type === "bank_transaction") {
        const extra = Object.keys(expanded).filter((k) => !TRANSACTION_AI_FIELDS.includes(k));
        if (extra.length) throw new ProposeError(index, `bank_transaction: kun ${TRANSACTION_AI_ALL.join(", ")} kan ændres (ikke ${extra.join(", ")}).`);
        await checkTransactionParties(db, group, index, rest, expanded);
      }
      validate(proposalSchema("update", type), withPh, index, type);
      return {
        payload: { group, index, op: op.op, type, target_id: target.id, data: { ...expanded, ...taskExtras }, ...(rows ? { ingredients: rows } : {}), ...(links ? { links } : {}), ...(doc ? { old_title: documentTitle(doc) } : about ? { old_title: about } : {}) },
        action: "update",
        entity_type: type,
        entity_id: target.id,
      };
    }

    if (op.op === "complete_task") {
      assertModule(access, "maintenance");
      if (!op.ref) throw new ProposeError(index, "complete_task kræver ref på opgaven eller forekomsten.");
      const t = await resolveRef(db, op.ref, ["task_occurrence", "task"]);
      let occId = t.id;
      if (t.type === "task") {
        const o = await db.select<{ id: string }>("SELECT id FROM task_occurrence WHERE task_id = ? AND status = 'open'", [t.id]);
        if (!o[0]) throw new ProposeError(index, "Opgaven har ingen åben forekomst.");
        occId = o[0].id;
      }
      const occ = (await db.select<Row>("SELECT o.*, t.module, t.target_type, t.target_id FROM task_occurrence o JOIN task t ON t.id = o.task_id WHERE o.id = ?", [occId]))[0]!;
      if (occ.status !== "open") throw new ProposeError(index, "Forekomsten er ikke åben.");
      if (!(await canSee(db, access, "task", occ, hidden))) throw new ProposeError(index, "Opgaven er ikke tilgængelig for AI.");
      const data = op.data ?? {};
      validate(z.object({ completed_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), note: z.string().optional() }).strict(), data, index);
      return { payload: { group, index, op: op.op, type: "task_occurrence", target_id: occId, data }, action: "complete_task", entity_type: "task_occurrence", entity_id: occId };
    }

    if (op.op === "archive") return await prepareArchive(ctx, op, index, group, hidden);
    if (op.op === "unlink" || op.op === "move_link") return await prepareLinkChange(ctx, op, op.op, index, group, hidden);

    // attach_document
    assertModule(access, "documents");
    const data = { ...(op.data ?? {}) };
    // The target may also be given as ref on the operation.
    if (data.target === undefined && op.ref) data.target = op.ref;
    validate(
      z
        .object({
          document: z.string().optional(),
          file_path: z.string().optional(),
          target: z.string().optional(),
          role: fields.document_link.role.optional(),
          replaces: z.string().optional(),
          title: z.string().optional(),
          doc_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        })
        .strict()
        .refine((d) => Boolean(d.document) !== Boolean(d.file_path), { message: "Angiv enten document eller file_path" })
        .refine((d) => Boolean(d.replaces) || (d.target !== undefined && d.role !== undefined), { message: "target og role er påkrævet, når replaces ikke er angivet" }),
      data,
      index,
      "attach_document",
    );
    if (data.replaces !== undefined) return await prepareReplace(ctx, data as unknown as ReplaceData, index, group, hidden);
    const d = data as { document?: string; file_path?: string; target: string; role: string };
    let target: { type: string; id: string };
    if (DOLLAR.test(d.target)) {
      const n = Number(DOLLAR.exec(d.target)![1]);
      if (n >= index || !creates.has(n)) throw new ProposeError(index, `"$${n}" skal pege på en tidligere create-operation.`);
      const t = createdTypes(group).get(n);
      if (t && !ATTACHABLE.includes(t)) throw new ProposeError(index, notAttachable(t));
      target = { type: "$", id: d.target };
    } else {
      target = await resolveRef(db, d.target);
      // Validate the target type now, not first at approval (feedback: a whole group was rolled back).
      if (!ATTACHABLE.includes(target.type)) throw new ProposeError(index, notAttachable(target.type));
      const row = (await db.select<Row>(`SELECT * FROM ${target.type} WHERE id = ?`, [target.id]))[0]!;
      if (!(await canSee(db, access, target.type, row, hidden))) throw new ProposeError(index, "Målet er ikke tilgængeligt for AI.");
    }
    const payload: DraftPayload = { group, index, op: "attach_document", type: "document_link", data: { ...data, target: target.id } };
    if (target.type !== "$") payload.target_id = target.id;
    let copy: Prepared["copy"];
    if (d.document) {
      const doc = await resolveRef(db, d.document, ["document"]);
      payload.document_id = doc.id;
    } else {
      copy = await prepareFile(ctx, d.file_path!, index, group);
      payload.file = copy.rel;
    }
    return { payload, action: "attach_document", entity_type: target.type === "$" ? "document_link" : target.type, entity_id: target.type === "$" ? null : target.id, copy };
  } catch (e) {
    if (e instanceof ProposeError) throw e;
    throw new ProposeError(index, issues(e));
  }
}

export interface ProposeResult {
  group: string;
  n: number;
  warnings?: string[];
  /** "valid" for dry_run: everything validated, nothing stored. */
  status: "pending" | "valid";
}

/**
 * Validates every operation first; if one fails, nothing is stored and the error names its
 * index (1-based). Then inserts one ai_draft row per operation sharing payload.group.
 */
export async function proposeGroup(ctx: ProposeContext, input: unknown): Promise<ProposeResult> {
  const parsed = zPropose.safeParse(input);
  if (!parsed.success) throw new ProposeError(0, parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const { ops, rationale, dry_run } = parsed.data;
  const group = ctx.env.newId();
  const creates = new Set<number>();
  const prepared: Prepared[] = [];
  // Validate every operation and report all failures at once; nothing is stored if one fails.
  const errors: string[] = [];
  for (const [i, op] of ops.entries()) {
    try {
      prepared.push(await prepareOp(ctx, op, i + 1, group, creates));
    } catch (e) {
      if (!(e instanceof ProposeError)) throw e;
      errors.push(e.message);
    }
  }
  createdTypeMaps.delete(group);
  // The same image in the same place can only be replaced once per proposal.
  const replaced = new Map<string, number>();
  for (const { payload: p } of prepared) {
    for (const l of p.replaces?.links ?? []) {
      const key = [p.replaces!.document_id, l.target_type, l.target_id, l.role].join(":");
      const first = replaced.get(key);
      if (first !== undefined) {
        errors.push(`Operation ${p.index}: billedet erstattes allerede i operation ${first}.`);
        break;
      }
      replaced.set(key, p.index);
    }
  }
  if (errors.length) throw new ProposeError(0, errors.join("\n"));
  const warnings = prepared.flatMap((p) => (p.warning ? [`Operation ${p.payload.index}: ${p.warning}`] : []));
  if (dry_run) return { group: "", n: prepared.length, status: "valid", ...(warnings.length ? { warnings } : {}) };

  const copied: string[] = [];
  try {
    for (const p of prepared) {
      if (!p.copy) continue;
      const dest = ctx.archive.path(p.copy.rel);
      await ctx.env.fs.mkdirp(ctx.env.fs.dirname(dest));
      await ctx.env.fs.copyFile(p.copy.from, dest);
      copied.push(dest);
    }
    const now = ctx.env.clock.nowIso();
    await ctx.archive.db.transaction(async (tx) => {
      for (const p of prepared) {
        await tx.execute(
          "INSERT INTO ai_draft (id, created_at, tool, action, entity_type, entity_id, payload_json, rationale, status) VALUES (?,?,?,?,?,?,?,?, 'pending')",
          [ctx.env.newId(), now, "propose", p.action, p.entity_type, p.entity_id, JSON.stringify(p.payload), rationale],
        );
      }
    });
  } catch (e) {
    for (const c of copied) await ctx.env.fs.remove(c).catch(() => undefined);
    throw e;
  }
  return { group, n: prepared.length, status: "pending", ...(warnings.length ? { warnings } : {}) };
}

export interface DraftRow extends Row {
  id: string;
  created_at: string;
  action: "create" | "update" | "complete_task" | "attach_document";
  entity_type: string;
  entity_id: string | null;
  status: "pending" | "approved" | "rejected" | "failed";
  rationale: string;
  payload: DraftPayload;
  result_entity_id: string | null;
  error: string | null;
}

export async function draftsOfGroup(db: DbAdapter, group: string): Promise<DraftRow[]> {
  const rows = await db.select<Row>("SELECT * FROM ai_draft WHERE json_extract(payload_json, '$.group') = ? ORDER BY json_extract(payload_json, '$.index')", [group]);
  return rows.map(toDraft);
}

export function toDraft(r: Row): DraftRow {
  const payload = JSON.parse(String(r.payload_json)) as DraftPayload;
  return { ...(r as DraftRow), payload };
}

/** draft_status: status per operation and for the group as a whole. */
export async function draftStatus(db: DbAdapter, groupRef: string): Promise<{ group: string; status: string; ops: { n: number; status: string; result?: string; error?: string }[] }> {
  let group = groupRef.trim().toLowerCase();
  if (!isUuid(group)) {
    if (!isRef(group)) throw new Error("Ugyldig gruppe.");
    const r = await db.select<{ g: string }>("SELECT DISTINCT json_extract(payload_json, '$.group') AS g FROM ai_draft WHERE json_extract(payload_json, '$.group') LIKE ?", [`${group}%`]);
    if (r.length !== 1) throw new Error(r.length ? "Gruppen er tvetydig. Brug det fulde id." : "Ingen gruppe med det id.");
    group = r[0]!.g;
  }
  const drafts = await draftsOfGroup(db, group);
  if (!drafts.length) throw new Error("Ingen gruppe med det id.");
  return { group, status: groupStatus(drafts), ops: drafts.map((d) => ({ n: d.payload.index, status: d.status, ...(d.result_entity_id ? { result: d.result_entity_id } : {}), ...(d.error ? { error: d.error } : {}) })) };
}

export function groupStatus(drafts: { status: string }[]): string {
  const s = new Set(drafts.map((d) => d.status));
  if (s.has("pending")) return "pending";
  if (s.has("failed")) return "failed";
  if (s.size === 1) return [...s][0]!;
  return "partial";
}
