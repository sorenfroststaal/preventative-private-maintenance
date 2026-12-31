/**
 * Beredskab del 2 (schemaVersion 36): the household's crisis plan for four scenarios, where important
 * things are (main water valve, fuses …), crisis contacts, the grab-and-go bag and the health details
 * for the emergency folder. Health details follow person.health_private_user_id: another user's private
 * health is left out.
 */
import type { DbAdapter } from "../db/adapter";
import type { Row } from "../domain/registry";
import { createEntity, updateEntity, type Ctx } from "./entities";
import { locationPaths } from "./locations";

export const SCENARIOS = ["utility", "fire", "communication", "weather"] as const;
export type Scenario = (typeof SCENARIOS)[number];

export const SCENARIO_LABELS: Record<Scenario, string> = {
  utility: "Strøm-, vand- og varmesvigt",
  fire: "Brand og evakuering",
  communication: "Net-, mobil- og betalingssvigt",
  weather: "Storm, oversvømmelse og skybrud",
};

/** Suggested steps until the household writes its own (one per line). */
export const SCENARIO_DEFAULT_STEPS: Record<Scenario, string> = {
  utility: [
    "Se, om naboerne også er ramt, og lyt efter nyheder på DR P4 (FM-radio).",
    "Sluk apparater, der kan starte af sig selv, når strømmen kommer igen.",
    "Hold køleskab og fryser lukket.",
    "Brug nødvandet: 3 liter pr. person pr. døgn.",
    "Hold varmen: samles i ét rum, luk døre og tag varmt tøj på.",
  ].join("\n"),
  fire: [
    "Råb \"Brand!\" og få alle ud – også husdyr, hvis det kan ske uden fare.",
    "Ring 112, når I er i sikkerhed.",
    "Luk døre efter jer, og gå aldrig ind igen.",
    "Mød på mødestedet, og tæl, at alle er der.",
  ].join("\n"),
  communication: [
    "Lyt efter nyheder på DR P4 (FM-radio).",
    "Brug kontanter og betalingskort med pinkode.",
    "Kan I ikke ringe til hinanden, så mød på mødestedet.",
    "Spar på strømmen i mobiler og powerbanks.",
  ].join("\n"),
  weather: [
    "Følg varsler fra DMI og myndighederne.",
    "Fastgør eller tag løse ting ind fra haven og altanen.",
    "Flyt værdier og el-apparater op fra kælderen.",
    "Bliv inde under stormen, og hold afstand til vinduer.",
    "Står der vand i kælderen, så sluk strømmen til den, før du går derned.",
  ].join("\n"),
};

/** Fixed numbers in Denmark. */
export const OFFICIAL_NUMBERS: { label: string; phone: string }[] = [
  { label: "Alarm (brand, politi, ambulance)", phone: "112" },
  { label: "Politiet (ikke akut)", phone: "114" },
  { label: "Akuttelefonen (kun Region Hovedstaden – ellers lægevagten i jeres region)", phone: "1813" },
  { label: "Giftlinjen", phone: "82 12 12 12" },
];

/** What the authorities suggest for a grab-and-go bag. */
export const GRAB_BAG_CHECKLIST = [
  "Vand og lidt mad",
  "Nødvendig medicin og recepter",
  "Førstehjælpskasse",
  "Lommelygte og batterier",
  "Opladet powerbank og ladekabler",
  "FM-radio på batterier",
  "Kontanter og betalingskort",
  "Kopi af pas, sygesikringskort og forsikringspapirer",
  "Varmt tøj, regntøj og tæppe",
  "Toiletartikler og bleer/bind",
  "Nøgler til hus og bil",
  "Nødmappen (print fra PPM)",
];

export interface ScenarioPlan {
  scenario: Scenario;
  label: string;
  id: string | null;
  steps: string;
  /** True when the steps are PPM's suggestion, not the household's own. */
  suggested: boolean;
  meeting_point: string | null;
  responsible_person_id: string | null;
  responsible: string | null;
  places: PlaceRow[];
}

export interface PlaceRow {
  id: string;
  label: string;
  scenario: Scenario | null;
  where: string | null;
  note: string | null;
  building_part_id: string | null;
  location_id: string | null;
  item_id: string | null;
}

export interface CrisisContact {
  id: string | null;
  name: string;
  role: string | null;
  phone: string | null;
  on_child_card: boolean;
  /** The contact's own number (null when `phone` comes from the person or company), and what it is linked to. */
  own_phone?: string | null;
  person_id?: string | null;
  contact_id?: string | null;
}

export interface HealthCard {
  person_id: string;
  name: string;
  birth: string | null;
  phone: string | null;
  blood_type: string | null;
  medication: string[];
  allergies: string[];
  /** Health is private to another user: only the name is shown. */
  hidden: boolean;
}

export interface GrabBag {
  id: string;
  name: string;
  where: string | null;
  items: { id: string; name: string; quantity: number | null; unit: string | null; expiry_date: string | null }[];
}

export interface CrisisPlan {
  scenarios: ScenarioPlan[];
  places: PlaceRow[];
  contacts: CrisisContact[];
  householdContacts: CrisisContact[];
  official: typeof OFFICIAL_NUMBERS;
  health: HealthCard[];
  policies: { id: string; title: string; insurer: string | null; policy_number: string | null; phone: string | null }[];
  bags: GrabBag[];
  address: string | null;
}

async function placeRows(db: DbAdapter): Promise<PlaceRow[]> {
  const rows = await db.select<Row>(
    `SELECT p.*, b.name AS bp_name, i.name AS item_name, i.location_id AS item_location
       FROM preparedness_place p
       LEFT JOIN building_part b ON b.id = p.building_part_id
       LEFT JOIN item i ON i.id = p.item_id
      WHERE p.archived_at IS NULL ORDER BY p.label`,
  );
  const paths = await locationPaths(db);
  return rows.map((r) => {
    const loc = (r.location_id ?? r.item_location) as string | null;
    const where = [r.bp_name, r.item_name, loc ? paths.get(loc)?.path : null].filter(Boolean).join(" · ") || null;
    return {
      id: String(r.id),
      label: String(r.label),
      scenario: (r.scenario as Scenario | null) ?? null,
      where,
      note: (r.note as string | null) ?? null,
      building_part_id: (r.building_part_id as string | null) ?? null,
      location_id: (r.location_id as string | null) ?? null,
      item_id: (r.item_id as string | null) ?? null,
    };
  });
}

function yearsOld(birthDate: unknown, birthYear: unknown, today: string): number | null {
  if (birthDate) {
    const b = String(birthDate);
    let age = Number(today.slice(0, 4)) - Number(b.slice(0, 4));
    if (today.slice(5) < b.slice(5)) age--;
    return age;
  }
  if (birthYear) return Number(today.slice(0, 4)) - Number(birthYear);
  return null;
}

/** The whole plan for one user (another user's private health is hidden). */
export async function crisisPlan(db: DbAdapter, opts: { userId: string; today: string; hiddenItems?: Set<string> }): Promise<CrisisPlan> {
  const places = await placeRows(db);
  const saved = await db.select<Row>("SELECT s.*, p.name AS responsible FROM preparedness_scenario s LEFT JOIN person p ON p.id = s.responsible_person_id");
  const scenarios: ScenarioPlan[] = SCENARIOS.map((sc) => {
    const r = saved.find((x) => x.scenario === sc);
    const own = typeof r?.steps === "string" && r.steps.trim() !== "";
    return {
      scenario: sc,
      label: SCENARIO_LABELS[sc],
      id: r ? String(r.id) : null,
      steps: own ? String(r!.steps) : SCENARIO_DEFAULT_STEPS[sc],
      suggested: !own,
      meeting_point: (r?.meeting_point as string | null) ?? null,
      responsible_person_id: (r?.responsible_person_id as string | null) ?? null,
      responsible: (r?.responsible as string | null) ?? null,
      places: places.filter((p) => p.scenario === sc || p.scenario === null),
    };
  });
  const contacts = (
    await db.select<Row>(
      `SELECT c.id, c.name, c.role, COALESCE(c.phone, p.phone, k.phone) AS phone, c.phone AS own_phone, c.person_id, c.contact_id, c.on_child_card
         FROM preparedness_contact c LEFT JOIN person p ON p.id = c.person_id LEFT JOIN contact k ON k.id = c.contact_id
        WHERE c.archived_at IS NULL ORDER BY c.name`,
    )
  ).map((r) => ({ id: String(r.id), name: String(r.name), role: (r.role as string | null) ?? null, phone: (r.phone as string | null) ?? null, on_child_card: r.on_child_card === 1,
    own_phone: (r.own_phone as string | null) ?? null,
    person_id: (r.person_id as string | null) ?? null,
    contact_id: (r.contact_id as string | null) ?? null,
  }));
  const persons = await db.select<Row>("SELECT * FROM person WHERE household = 1 AND archived_at IS NULL ORDER BY birth_date IS NULL, birth_date, birth_year, name");
  const householdContacts: CrisisContact[] = persons
    .filter((p) => p.phone && (yearsOld(p.birth_date, p.birth_year, opts.today) ?? 99) >= 18)
    .map((p) => ({ id: null, name: String(p.name), role: (p.relation as string | null) ?? "Husstanden", phone: String(p.phone), on_child_card: true }));
  const health: HealthCard[] = [];
  for (const p of persons) {
    const hidden = !!p.health_private_user_id && p.health_private_user_id !== opts.userId;
    const meds = hidden
      ? []
      : await db.select<Row>("SELECT name, strength, dosage FROM health_medication WHERE person_id = ? AND (end_date IS NULL OR end_date >= ?) ORDER BY name", [String(p.id), opts.today]);
    const allergies = hidden ? [] : await db.select<Row>("SELECT substance, reaction, severity FROM health_allergy WHERE person_id = ? ORDER BY substance", [String(p.id)]);
    health.push({
      person_id: String(p.id),
      name: String(p.name),
      birth: p.birth_date ? String(p.birth_date) : p.birth_year ? String(p.birth_year) : null,
      phone: (p.phone as string | null) ?? null,
      blood_type: hidden ? null : ((p.blood_type as string | null) ?? null),
      medication: meds.map((m) => [m.name, m.strength, m.dosage].filter(Boolean).join(", ")),
      allergies: allergies.map((a) => [a.substance, a.reaction, a.severity === "severe" ? "alvorlig" : null].filter(Boolean).join(", ")),
      hidden,
    });
  }
  const policies = (
    await db.select<Row>(
      `SELECT p.id, p.title, COALESCE(k.name, p.insurer_name) AS insurer, p.policy_number, COALESCE(p.claims_phone, k.phone) AS phone
         FROM policy p LEFT JOIN contact k ON k.id = p.insurer_contact_id WHERE p.archived_at IS NULL ORDER BY p.title`,
    )
  ).map((r) => ({ id: String(r.id), title: String(r.title), insurer: (r.insurer as string | null) ?? null, policy_number: (r.policy_number as string | null) ?? null, phone: (r.phone as string | null) ?? null }));
  const paths = await locationPaths(db);
  const bagRows = await db.select<Row>("SELECT id, name FROM location WHERE grab_bag = 1 AND archived_at IS NULL ORDER BY name");
  const parents = await db.select<{ id: string; parent_id: string | null }>("SELECT id, parent_id FROM location WHERE archived_at IS NULL");
  const bags: GrabBag[] = [];
  for (const b of bagRows) {
    // The bag and every storage inside it.
    const ids = [String(b.id)];
    for (let added = true; added; ) {
      added = false;
      for (const l of parents) {
        if (l.parent_id && ids.includes(l.parent_id) && !ids.includes(l.id)) {
          ids.push(l.id);
          added = true;
        }
      }
    }
    const items = (
      await db.select<Row>(`SELECT id, name, quantity, unit, expiry_date FROM item WHERE archived_at IS NULL AND location_id IN (${ids.map(() => "?").join(",")}) ORDER BY name`, ids)
    ).filter((i) => !opts.hiddenItems?.has(String(i.id)));
    bags.push({
      id: String(b.id),
      name: String(b.name),
      where: paths.get(String(b.id))?.path ?? null,
      items: items.map((i) => ({ id: String(i.id), name: String(i.name), quantity: (i.quantity as number | null) ?? null, unit: (i.unit as string | null) ?? null, expiry_date: (i.expiry_date as string | null) ?? null })),
    });
  }
  const property = (await db.select<Row>("SELECT address FROM property WHERE archived_at IS NULL ORDER BY rowid LIMIT 1"))[0];
  return { scenarios, places, contacts, householdContacts, official: OFFICIAL_NUMBERS, health, policies, bags, address: (property?.address as string | null) ?? null };
}

/** Saves the household's own plan for a scenario (empty steps = PPM's suggestion again). */
export async function saveScenario(
  ctx: Ctx,
  scenario: Scenario,
  input: { steps?: string | null; meeting_point?: string | null; responsible_person_id?: string | null },
): Promise<Row> {
  if (!SCENARIOS.includes(scenario)) throw new Error("Ukendt scenarie");
  const clean = (v: string | null | undefined) => (v === undefined ? undefined : v && v.trim() ? v.trim() : null);
  const patch: Record<string, unknown> = {};
  for (const k of ["steps", "meeting_point", "responsible_person_id"] as const) {
    const v = clean(input[k]);
    if (v !== undefined) patch[k] = v;
  }
  const [existing] = await ctx.db.select<Row>("SELECT id FROM preparedness_scenario WHERE scenario = ?", [scenario]);
  if (existing) return updateEntity(ctx, "preparedness_scenario", String(existing.id), patch);
  return createEntity(ctx, "preparedness_scenario", { scenario, ...patch });
}

/** Children in the household (under 18) for the contact cards. */
export async function householdChildren(db: DbAdapter, today: string): Promise<{ id: string; name: string }[]> {
  const rows = await db.select<Row>("SELECT id, name, birth_date, birth_year FROM person WHERE household = 1 AND archived_at IS NULL ORDER BY name");
  return rows.filter((p) => {
    const a = yearsOld(p.birth_date, p.birth_year, today);
    return a !== null && a < 18;
  }).map((p) => ({ id: String(p.id), name: String(p.name) }));
}
