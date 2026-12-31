/**
 * Uniform archive names for documents:
 *
 *   YYYYMMDD_D00042[-P|-F]_Area-Type_Description.ext
 *
 * The files in bilag/ keep their SHA-256 names (spec 02). The archive name is computed from the
 * document and its links, so it follows the data when a document is linked or its date changes.
 * Only the number (doc_no) is fixed. This module is pure; docnames.ts loads the data.
 */

export type GdprLevel = "none" | "personal" | "sensitive";

const GDPR_RANK: Record<GdprLevel, number> = { none: 0, personal: 1, sensitive: 2 };

export const strictestGdpr = (...levels: (GdprLevel | null | undefined)[]): GdprLevel =>
  levels.reduce<GdprLevel>((a, b) => (b && GDPR_RANK[b] > GDPR_RANK[a] ? b : a), "none");

export const GDPR_SUFFIX: Record<GdprLevel, string> = { none: "", personal: "-P", sensitive: "-F" };

export const GDPR_LABEL: Record<GdprLevel, string> = {
  none: "Ingen kendte persondata",
  personal: "Personoplysninger (-P)",
  sensitive: "Følsomme oplysninger (-F)",
};

/** Area word in the file name (ASCII) and the GDPR level a link of that type implies. */
export const AREA_BY_TARGET: Record<string, { area: string; label: string; gdpr: GdprLevel }> = {
  property: { area: "Bolig", label: "Bolig", gdpr: "none" },
  location: { area: "Bolig", label: "Bolig", gdpr: "none" },
  building_part: { area: "Bolig", label: "Bolig", gdpr: "none" },
  item: { area: "Inventar", label: "Inventar", gdpr: "none" },
  item_part: { area: "Inventar", label: "Inventar", gdpr: "none" },
  defect: { area: "Mangel", label: "Mangel", gdpr: "none" },
  vehicle: { area: "Bil", label: "Bil", gdpr: "none" },
  pet: { area: "Husdyr", label: "Husdyr", gdpr: "none" },
  work_order: { area: "Arbejdsordre", label: "Arbejdsordre", gdpr: "none" },
  claim: { area: "Skade", label: "Skade", gdpr: "none" },
  policy: { area: "Forsikring", label: "Forsikring", gdpr: "personal" },
  bank_transaction: { area: "Oekonomi", label: "Økonomi", gdpr: "personal" },
  recurring_expense: { area: "Oekonomi", label: "Økonomi", gdpr: "personal" },
  account: { area: "Oekonomi", label: "Økonomi", gdpr: "personal" },
  loan: { area: "Laan", label: "Lån", gdpr: "personal" },
  pension: { area: "Pension", label: "Pension", gdpr: "personal" },
  testament: { area: "Testamente", label: "Testamente", gdpr: "personal" },
  comm_case: { area: "Sag", label: "Sag", gdpr: "sensitive" },
  comm_entry: { area: "Sag", label: "Sag", gdpr: "sensitive" },
  person: { area: "Person", label: "Person", gdpr: "personal" },
  contact: { area: "Kontakt", label: "Kontakt", gdpr: "personal" },
  health_visit: { area: "Helbred", label: "Helbred", gdpr: "sensitive" },
  health_screening: { area: "Helbred", label: "Helbred", gdpr: "sensitive" },
  health_vaccination: { area: "Helbred", label: "Helbred", gdpr: "sensitive" },
  health_medication: { area: "Helbred", label: "Helbred", gdpr: "sensitive" },
  task_occurrence: { area: "Opgave", label: "Opgave", gdpr: "none" },
  event: { area: "Event", label: "Event", gdpr: "personal" },
  gift: { area: "Gave", label: "Gave", gdpr: "personal" },
  gift_card: { area: "Gavekort", label: "Gavekort", gdpr: "personal" },
  recipe: { area: "Mad", label: "Mad", gdpr: "none" },
};

export const UNCATEGORIZED = "Ukategoriseret";
export const BANK_IMPORT_AREA = "Bankimport";

/** Type word from the link role. 'other' adds nothing, so only the area is shown. */
export const TYPE_BY_ROLE: Record<string, string | null> = {
  receipt: "Kvittering",
  invoice: "Faktura",
  quote: "Tilbud",
  photo: "Foto",
  photo_before: "Foer",
  photo_after: "Efter",
  manual: "Manual",
  policy_terms: "Betingelser",
  warranty: "Garanti",
  contract: "Kontrakt",
  certificate: "Attest",
  report: "Rapport",
  letter: "Brev",
  ticket: "Billet",
  invitation: "Invitation",
  other: null,
};

/** Filler words removed from the description (already in ASCII form). */
export const STOP_WORDS = new Set(["og", "i", "til", "af", "for", "fra", "med", "paa", "om", "den", "det", "de", "en", "et", "ny", "nye"]);

/** Fixed abbreviations, used only when the description is too long. Keys in ASCII lower case. */
export const ABBREVIATIONS: Record<string, string> = {
  kvittering: "Kvit",
  faktura: "Fakt",
  forsikring: "Fors",
  lejlighed: "Lejl",
  nummer: "Nr",
  badevaerelse: "Bad",
  kommune: "Kom",
};

export const MAX_DESCRIPTION_WORDS = 4;
export const MAX_DESCRIPTION_CHARS = 30;
export const MAX_NAME_CHARS = 100;

export const formatDocNo = (n: number | null | undefined): string => `D${String(n ?? 0).padStart(5, "0")}`;

const TRANSLIT: Record<string, string> = {
  æ: "ae",
  Æ: "Ae",
  ø: "oe",
  Ø: "Oe",
  å: "aa",
  Å: "Aa",
  ä: "ae",
  Ä: "Ae",
  ö: "oe",
  Ö: "Oe",
  ü: "ue",
  Ü: "Ue",
  ß: "ss",
};

/** æ→ae, ø→oe, å→aa (and German umlauts); other accents are dropped; anything else non-ASCII is removed. */
export function toAscii(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[æÆøØåÅäÄöÖüÜß]/g, (c) => TRANSLIT[c] ?? c)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7e]/g, "");
}

/** Removes runs of 10 or more digits (CPR and account numbers), also when written with spaces or dashes. */
export function stripLongNumbers(text: string): string {
  return text.replace(/\d[\d \-.]{8,}\d/g, (m) => (m.replace(/\D/g, "").length >= 10 ? " " : m));
}

const CPR_RE = /\b(0[1-9]|[12]\d|3[01])(0[1-9]|1[0-2])(\d{2})[- ]?(\d{4})\b/;
// Danish account number: 4-digit reg. no. followed by 6-10 digits, separated by space or dash.
const ACCOUNT_RE = /\b\d{4}[ -]\d{6,10}\b/;

/** True if the text appears to contain a Danish CPR number or bank account number. */
export function containsPersonalNumber(text: string | null | undefined): boolean {
  if (!text) return false;
  return CPR_RE.test(text) || ACCOUNT_RE.test(text);
}

const words = (text: string) =>
  text
    .split(/[\s_\-–—/\\:;,.()[\]{}'"!?*<>|+&#%=@$^~`]+/)
    .map((w) => w.replace(/[^A-Za-z0-9]/g, ""))
    .filter(Boolean);

/**
 * The short description: ASCII, filler words removed, then (only if still too long) fixed
 * abbreviations, at most 4 words and at most 30 characters cut at a word boundary.
 */
export function shortDescription(text: string | null | undefined): string {
  if (!text) return "";
  let w = words(toAscii(stripLongNumbers(text)));
  const kept = w.filter((x) => !STOP_WORDS.has(x.toLowerCase()));
  if (kept.length) w = kept;
  const fits = (list: string[]) => list.length <= MAX_DESCRIPTION_WORDS && list.join("-").length <= MAX_DESCRIPTION_CHARS;
  if (!fits(w)) w = w.map((x) => ABBREVIATIONS[x.toLowerCase()] ?? x);
  w = w.slice(0, MAX_DESCRIPTION_WORDS);
  while (w.length > 1 && w.join("-").length > MAX_DESCRIPTION_CHARS) w = w.slice(0, -1);
  return w.join("-").slice(0, MAX_DESCRIPTION_CHARS).replace(/-+$/, "");
}

export interface NameableDocument {
  doc_no: number | null;
  doc_date: string | null;
  created_at: string;
  ext: string;
  title: string | null;
  filename: string;
  source: string;
  gdpr?: GdprLevel | null;
  extracted_text?: string | null;
}

export interface NameableLink {
  target_type: string;
  role: string;
  /** Display name of the linked record. */
  name: string | null;
}

export interface DocumentName {
  /** Full file name, e.g. 20261114_D00042_Inventar-Kvittering_Opvaskemaskine-Bosch.pdf */
  name: string;
  docNo: string;
  gdpr: GdprLevel;
  /** Area word as used in the file name (ASCII), e.g. 'Oekonomi'. */
  area: string;
  /** Area as shown in the app, e.g. 'Økonomi'. */
  areaLabel: string;
}

const stripExt = (f: string) => (f.lastIndexOf(".") > 0 ? f.slice(0, f.lastIndexOf(".")) : f);

export const normalizeExt = (ext: string): string => {
  const e = toAscii(ext).toLowerCase().replace(/[^a-z0-9]/g, "");
  return e === "jpeg" ? "jpg" : e;
};

/** Date part: the document's own date, else the import date. */
function datePart(doc: NameableDocument): string {
  const pick = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10).replace(/-/g, "") : null);
  return pick(doc.doc_date) ?? pick(doc.created_at) ?? "00000000";
}

/** The GDPR level of a document: the strictest of the user's floor, its links, its source and its text. */
export function documentGdpr(doc: NameableDocument, links: NameableLink[]): GdprLevel {
  return strictestGdpr(
    doc.gdpr ?? "none",
    ...links.map((l) => AREA_BY_TARGET[l.target_type]?.gdpr),
    doc.source === "bank_import" ? "personal" : "none",
    containsPersonalNumber(doc.extracted_text) || containsPersonalNumber(doc.title) || containsPersonalNumber(doc.filename) ? "personal" : "none",
  );
}

/**
 * Computes the archive name. `links` are in the order they were made; the first decides area,
 * type and description. All links count for the GDPR level.
 */
export function documentName(doc: NameableDocument, links: NameableLink[]): DocumentName {
  const gdpr = documentGdpr(doc, links);
  const primary = links[0];
  const meta = primary ? AREA_BY_TARGET[primary.target_type] : undefined;
  const area = meta?.area ?? (doc.source === "bank_import" ? BANK_IMPORT_AREA : UNCATEGORIZED);
  const areaLabel = meta?.label ?? area;
  const type = primary ? TYPE_BY_ROLE[primary.role] : null;
  const category = type ? `${area}-${type}` : area;
  // Sensitive documents never reveal anything beyond area and type.
  const description = gdpr === "sensitive" ? "" : shortDescription(primary?.name || doc.title || stripExt(doc.filename));
  const docNo = formatDocNo(doc.doc_no);
  const ext = normalizeExt(doc.ext);
  const head = `${datePart(doc)}_${docNo}${GDPR_SUFFIX[gdpr]}_${category}`;
  const tail = ext ? `.${ext}` : "";
  let desc = description;
  while (desc && head.length + 1 + desc.length + tail.length > MAX_NAME_CHARS) {
    const cut = desc.lastIndexOf("-");
    desc = cut > 0 ? desc.slice(0, cut) : "";
  }
  return { name: `${head}${desc ? `_${desc}` : ""}${tail}`, docNo, gdpr, area, areaLabel };
}

/** Parses an archive name back into its parts, or null if it is not one. */
export function parseDocumentName(name: string): { date: string; docNo: number; gdpr: GdprLevel; category: string; description: string; ext: string } | null {
  const m = /^(\d{8})_D(\d{5,})(-[PF])?_([A-Za-z0-9-]+?)(?:_([A-Za-z0-9-]+))?(?:\.([a-z0-9]+))?$/.exec(name);
  if (!m) return null;
  return {
    date: m[1]!,
    docNo: Number(m[2]),
    gdpr: m[3] === "-F" ? "sensitive" : m[3] === "-P" ? "personal" : "none",
    category: m[4]!,
    description: m[5] ?? "",
    ext: m[6] ?? "",
  };
}
