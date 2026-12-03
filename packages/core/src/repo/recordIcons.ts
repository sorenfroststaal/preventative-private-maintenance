/**
 * Icons chosen by the user for records in the lists (wish 01.12.2026), with an optional color.
 *
 * Stored in `setting` under `record_icon:<type>:<id>` as {"icon": "...", "color": "#rrggbb" | null}, so no
 * migration is needed (AFVIGELSER F56). One key per record keeps audit diffs small. The icon replaces the
 * module's default icon and the record's photo at the left of a list row.
 */
import type { DbAdapter } from "../db/adapter";
import { recordDeletes, recordUndo } from "../db/journal";
import { ValidationError, writeAudit, type Ctx } from "./entities";

/** Record types that can have an icon: the lists with an icon column. */
export const RECORD_ICON_TYPES = [
  "item",
  "building_part",
  "pet",
  "vehicle",
  "policy",
  "location",
  "property",
  "contact",
  "person",
  "household",
  "account",
  "payment_channel",
  "category",
] as const;
export type RecordIconType = (typeof RECORD_ICON_TYPES)[number];

/** The icons to choose from (kebab-case Lucide names) with Danish labels, grouped loosely by theme. */
export const RECORD_ICONS = {
  package: "Pakke",
  house: "Hus",
  "building-2": "Bygning",
  sofa: "Sofa",
  armchair: "Lænestol",
  bed: "Seng",
  lamp: "Lampe",
  lightbulb: "Pære",
  tv: "Tv",
  laptop: "Computer",
  smartphone: "Mobil",
  camera: "Kamera",
  "gamepad-2": "Spil",
  music: "Musik",
  book: "Bog",
  refrigerator: "Køleskab",
  "washing-machine": "Vaskemaskine",
  "cooking-pot": "Køkken",
  coffee: "Kaffe",
  wrench: "Værktøj",
  hammer: "Hammer",
  drill: "Boremaskine",
  paintbrush: "Maling",
  plug: "El",
  droplet: "Vand",
  flame: "Varme",
  thermometer: "Termometer",
  snowflake: "Kulde",
  sun: "Sol",
  "tree-pine": "Have",
  "flower-2": "Blomst",
  car: "Bil",
  bike: "Cykel",
  sailboat: "Båd",
  plane: "Rejse",
  tent: "Camping",
  shirt: "Tøj",
  gem: "Smykke",
  gift: "Gave",
  baby: "Baby",
  dog: "Hund",
  cat: "Kat",
  "paw-print": "Dyr",
  user: "Person",
  users: "Familie",
  smile: "Smil",
  contact: "Virksomhed",
  phone: "Telefon",
  mail: "Post",
  "map-pin": "Sted",
  key: "Nøgle",
  briefcase: "Arbejde",
  landmark: "Bank",
  wallet: "Pung",
  "credit-card": "Kort",
  "piggy-bank": "Opsparing",
  "shopping-cart": "Indkøb",
  receipt: "Kvittering",
  shield: "Forsikring",
  stethoscope: "Læge",
  pill: "Medicin",
  dumbbell: "Træning",
  heart: "Hjerte",
  star: "Stjerne",
  tag: "Mærke",
  archive: "Opbevaring",
} as const;
export type RecordIconName = keyof typeof RECORD_ICONS;
export const RECORD_ICON_NAMES = Object.keys(RECORD_ICONS) as RecordIconName[];

/** Ready-made colors (readable on the light and the dark theme). Any #rrggbb can be chosen too. */
export const RECORD_ICON_COLORS: { color: string; label: string }[] = [
  { color: "#dc2626", label: "Rød" },
  { color: "#ea580c", label: "Orange" },
  { color: "#ca8a04", label: "Gul" },
  { color: "#16a34a", label: "Grøn" },
  { color: "#0d9488", label: "Blågrøn" },
  { color: "#2563eb", label: "Blå" },
  { color: "#7c3aed", label: "Lilla" },
  { color: "#db2777", label: "Pink" },
  { color: "#78716c", label: "Grå" },
];

export interface RecordIcon {
  icon: RecordIconName;
  /** #rrggbb, or null for the theme's color. */
  color: string | null;
}

const PREFIX = "record_icon:";
const keyOf = (type: string, id: string) => `${PREFIX}${type}:${id}`;
const COLOR_RE = /^#[0-9a-f]{6}$/;

export const isRecordIconType = (t: string): t is RecordIconType => (RECORD_ICON_TYPES as readonly string[]).includes(t);

function parseStored(json: string): RecordIcon | null {
  try {
    const v = JSON.parse(json) as { icon?: unknown; color?: unknown };
    if (typeof v.icon !== "string" || !(v.icon in RECORD_ICONS)) return null;
    const color = typeof v.color === "string" && COLOR_RE.test(v.color) ? v.color : null;
    return { icon: v.icon as RecordIconName, color };
  } catch {
    return null;
  }
}

/** The icons of every record of a type, by record id. Unknown or broken values are left out. */
export async function recordIcons(db: DbAdapter, type: string): Promise<Map<string, RecordIcon>> {
  const prefix = keyOf(type, "");
  // Bound by substr instead of LIKE so "_" in type names is not a wildcard.
  const rows = await db.select<{ key: string; value_json: string }>("SELECT key, value_json FROM setting WHERE substr(key, 1, ?) = ?", [prefix.length, prefix]);
  const out = new Map<string, RecordIcon>();
  for (const r of rows) {
    const v = parseStored(r.value_json);
    if (v) out.set(r.key.slice(prefix.length), v);
  }
  return out;
}

export async function getRecordIcon(db: DbAdapter, type: string, id: string): Promise<RecordIcon | null> {
  const r = await db.select<{ value_json: string }>("SELECT value_json FROM setting WHERE key = ?", [keyOf(type, id)]);
  return r[0] ? parseStored(r[0].value_json) : null;
}

/** Sets a record's icon and color, or removes it with null. Validated and audited like other settings. */
export async function setRecordIcon(ctx: Ctx, type: string, id: string, value: { icon: string; color?: string | null } | null): Promise<void> {
  if (!isRecordIconType(type)) throw new ValidationError([{ path: "target_type", message: "Denne type kan ikke have et ikon" }], "record_icon");
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ValidationError([{ path: "target_id", message: "Ugyldigt id" }], "record_icon");
  let next: RecordIcon | null = null;
  if (value) {
    if (!(value.icon in RECORD_ICONS)) throw new ValidationError([{ path: "icon", message: "Ukendt ikon" }], "record_icon");
    const color = value.color ? value.color.toLowerCase() : null;
    if (color !== null && !COLOR_RE.test(color)) throw new ValidationError([{ path: "color", message: "Farven skal skrives som #rrggbb" }], "record_icon");
    next = { icon: value.icon as RecordIconName, color };
  }
  const key = keyOf(type, id);
  await ctx.db.transaction(async (tx) => {
    const before = await tx.select<{ value_json: string }>("SELECT value_json FROM setting WHERE key = ?", [key]);
    const prev = before[0] ? (JSON.parse(before[0].value_json) as unknown) : null;
    if (!next) {
      if (!before[0]) return;
      await recordDeletes(tx, "setting", "key = ?", [key]);
      await tx.execute("DELETE FROM setting WHERE key = ?", [key]);
      await writeAudit({ ...ctx, db: tx }, "setting", key, "delete", { value: [prev, null] });
      return;
    }
    const json = JSON.stringify(next);
    if (before[0]?.value_json === json) return;
    await tx.execute("INSERT INTO setting (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json", [key, json]);
    recordUndo(tx, before[0]
      ? { kind: "update", table: "setting", key: { key }, before: { value_json: before[0].value_json }, after: { value_json: json } }
      : { kind: "insert", table: "setting", key: { key } });
    await writeAudit({ ...ctx, db: tx }, "setting", key, before[0] ? "update" : "create", { value: [prev, next] });
  });
}
