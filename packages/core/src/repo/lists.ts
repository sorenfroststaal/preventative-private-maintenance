/**
 * Editable value lists behind dropdowns for free-text columns (item.category,
 * building_part.kind). The list is stored in `setting` (`lists.<key>`) and always also
 * contains the values already in use, so nothing disappears from a dropdown.
 */
import type { DbAdapter } from "../db/adapter";
import type { EntityType } from "../domain/schemas";
import { updateEntity, ValidationError, withDb, type Ctx } from "./entities";
import { getSetting, setSetting } from "./settings";

export interface TextListDef {
  key: string;
  label: string;
  entity: EntityType;
  column: string;
  /** Other columns that use the same list. */
  also?: { entity: EntityType; column: string }[];
  defaults: string[];
}

export const TEXT_LISTS: TextListDef[] = [
  {
    key: "item_category",
    label: "Genstandskategorier",
    entity: "item",
    column: "category",
    defaults: ["Hvidevarer", "Elektronik", "Møbler", "Køkken", "Værktøj", "Have", "Belysning", "Sport og fritid", "Andet"],
  },
  {
    key: "building_part_kind",
    label: "Bygningsdelstyper",
    entity: "building_part",
    column: "kind",
    defaults: ["Tag", "Facade", "Vinduer og døre", "Varme", "Ventilation", "VVS", "El", "Kloak og afløb", "Have og udearealer", "Andet"],
  },
  {
    // The user's own company types (Virksomheder › Type, migration 0028).
    key: "company_type",
    label: "Virksomhedstyper",
    entity: "contact",
    column: "company_type",
    defaults: ["Butik", "Håndværker", "Forsikringsselskab", "Læge", "Tandlæge", "Værksted", "Bank", "Andet"],
  },
  {
    // Storage in rooms: Skab, Hylde, Flyttekasse … (location.kind, migration 0030).
    key: "storage_kind",
    label: "Opbevaringstyper",
    entity: "location",
    column: "kind",
    defaults: ["Skab", "Reol", "Hylde", "Skuffe", "Kasse", "Flyttekasse", "Bøtte", "Pose", "Andet"],
  },
  {
    // Units of consumables: stk., m, kg … (item.unit, migration 0031).
    key: "unit",
    label: "Enheder",
    entity: "item",
    column: "unit",
    defaults: ["stk.", "m", "cm", "mm", "g", "kg", "l", "ml", "pakke", "rulle", "sæt", "par", "døgnration"],
  },
  {
    key: "gift_occasion",
    label: "Anledninger til gaver",
    entity: "gift",
    column: "occasion",
    also: [{ entity: "gift_card", column: "occasion" }],
    defaults: ["Fødselsdag", "Jul", "Bryllup", "Konfirmation", "Barnedåb", "Jubilæum", "Værtindegave", "Andet"],
  },
  {
    // Digital subscriptions (recurring_expense.subscription_type, migration 0041).
    key: "subscription_type",
    label: "Abonnementstyper",
    entity: "recurring_expense",
    column: "subscription_type",
    defaults: ["Streaming", "Musik", "Lydbøger og e-bøger", "Cloud-lager", "Backup", "Software og apps", "Spil", "Aviser og nyheder", "Sikkerhed og VPN", "Andet"],
  },
  {
    key: "event_type",
    label: "Eventtyper",
    entity: "event",
    column: "type",
    defaults: ["Bryllup", "Konfirmation", "Barnedåb", "Begravelse", "Fødselsdag", "Jubilæum", "Reception", "Koncert", "Teater", "Biograf", "Sport", "Festival", "Foredrag", "Andet"],
  },
  {
    // Shopping list sections (spec 04 "Indkøbsliste"); the guess from the item name uses the built-in ones.
    key: "shop_category",
    label: "Butiksafdelinger",
    entity: "shopping_item",
    column: "category",
    defaults: ["Frugt og grønt", "Kød og fisk", "Mejeri", "Brød", "Kolonial", "Frost", "Andet"],
  },
];

const def = (key: string) => {
  const d = TEXT_LISTS.find((l) => l.key === key);
  if (!d) throw new Error(`Ukendt liste: ${key}`);
  return d;
};
const settingKey = (key: string) => `lists.${key}`;
const same = (a: string, b: string) => a.trim().toLocaleLowerCase("da") === b.trim().toLocaleLowerCase("da");

async function stored(db: DbAdapter, key: string): Promise<string[]> {
  const v = await getSetting<string[]>(db, settingKey(key));
  return Array.isArray(v) ? v : def(key).defaults;
}

export interface TextListValue {
  value: string;
  /** Number of active records using the value. */
  used: number;
  /** In the stored list (false: only found in data). */
  listed: boolean;
}

/** The list's values: stored values plus values in use, sorted Danish, case-insensitively unique. */
export async function textListValues(db: DbAdapter, key: string): Promise<TextListValue[]> {
  const d = def(key);
  const usedRows: { v: string; n: number }[] = [];
  for (const { entity, column } of [d, ...(d.also ?? [])]) {
    const archived = ["item", "building_part", "contact", "gift", "gift_card", "location", "event", "recurring_expense"].includes(entity) ? "AND archived_at IS NULL" : "";
    usedRows.push(...(await db.select<{ v: string; n: number }>(`SELECT ${column} AS v, count(*) AS n FROM ${entity} WHERE ${column} IS NOT NULL AND trim(${column}) != '' ${archived} GROUP BY ${column}`)));
  }
  const out: TextListValue[] = [];
  for (const v of await stored(db, key)) if (!out.some((o) => same(o.value, v))) out.push({ value: v, used: 0, listed: true });
  for (const u of usedRows) {
    const o = out.find((x) => same(x.value, u.v));
    if (o) o.used += u.n;
    else out.push({ value: u.v, used: u.n, listed: false });
  }
  return out.sort((a, b) => a.value.localeCompare(b.value, "da"));
}

export async function addTextListValue(ctx: Ctx, key: string, value: string): Promise<string> {
  const v = value.trim();
  if (!v) throw new ValidationError([{ path: "value", message: "Feltet skal udfyldes" }]);
  const list = await stored(ctx.db, key);
  if (!list.some((x) => same(x, v))) await setSetting(ctx, settingKey(key), [...list, v]);
  return list.find((x) => same(x, v)) ?? v;
}

/** Renames a value in the list and in every record that uses it (each change audited). */
export async function renameTextListValue(ctx: Ctx, key: string, from: string, to: string): Promise<number> {
  const d = def(key);
  const target = to.trim();
  if (!target) throw new ValidationError([{ path: "value", message: "Feltet skal udfyldes" }]);
  return ctx.db.transaction(async (tx) => {
    const c = withDb(ctx, tx);
    const list = (await stored(tx, key)).filter((x) => !same(x, from) && !same(x, target));
    await setSetting(c, settingKey(key), [...list, target]);
    let changed = 0;
    for (const { entity, column } of [d, ...(d.also ?? [])]) {
      const rows = await tx.select<{ id: string }>(`SELECT id FROM ${entity} WHERE ${column} = ?`, [from]);
      for (const r of rows) await updateEntity(c, entity, r.id, { [column]: target } as never);
      changed += rows.length;
    }
    return changed;
  });
}

/** Removes an unused value from the list. A value in use must be renamed (merged) instead. */
export async function removeTextListValue(ctx: Ctx, key: string, value: string): Promise<void> {
  const v = (await textListValues(ctx.db, key)).find((x) => same(x.value, value));
  if (v && v.used > 0) {
    throw new ValidationError([{ path: "value", message: `"${v.value}" bruges af ${v.used} poster. Omdøb den i stedet for at slette den.` }]);
  }
  await setSetting(ctx, settingKey(key), (await stored(ctx.db, key)).filter((x) => !same(x, value)));
}
