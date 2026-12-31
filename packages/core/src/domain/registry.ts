import type { DbAdapter } from "../db/adapter";
import type { EntityType } from "./schemas";
import { formatDocNo } from "../repo/docname";

export type Module =
  | "home"
  | "maintenance"
  | "vehicle"
  | "finance"
  | "insurance"
  | "health"
  | "documents"
  | "food"
  | "communication"
  | "events"
  | "gifts"
  | "core";

export type Row = Record<string, unknown>;

export interface SearchConfig {
  title(row: Row): string;
  body(row: Row, db: DbAdapter): Promise<string>;
  /** True = the row is kept out of the search index (e.g. a private case). */
  hidden?(row: Row, db: DbAdapter): Promise<boolean>;
}

export interface EntityMeta {
  module: Module;
  /** Primary key columns; ["id"] for normal entities. */
  pk: string[];
  createdAt: boolean;
  updatedAt: boolean;
  archivable: boolean;
  /** Child rows without archived_at that may be deleted physically (with audit). */
  deletable?: boolean;
  search?: SearchConfig;
}

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const jsonList = (v: unknown): string[] => {
  if (typeof v !== "string") return [];
  try {
    const a: unknown = JSON.parse(v);
    return Array.isArray(a) ? a.map(String) : [];
  } catch {
    return [];
  }
};
const join = (...parts: unknown[]) => parts.map(s).filter(Boolean).join(" ");

async function nameOf(db: DbAdapter, table: string, id: unknown, col = "name"): Promise<string> {
  if (!id) return "";
  const r = await db.select<{ v: string }>(`SELECT ${col} AS v FROM ${table} WHERE id = ?`, [String(id)]);
  return r[0]?.v ?? "";
}

async function tagsOf(db: DbAdapter, type: string, id: unknown): Promise<string> {
  const r = await db.select<{ name: string }>(
    "SELECT t.name FROM entity_tag et JOIN tag t ON t.id = et.tag_id WHERE et.target_type = ? AND et.target_id = ?",
    [type, String(id)],
  );
  return r.map((x) => x.name).join(" ");
}

const plain = (module: Module, extra: Partial<EntityMeta> = {}): EntityMeta => ({
  module,
  pk: ["id"],
  createdAt: false,
  updatedAt: false,
  archivable: false,
  ...extra,
});
const link = (module: Module, pk: string[]): EntityMeta => plain(module, { pk });

export const registry: Record<EntityType, EntityMeta> = {
  app_user: plain("core", { createdAt: true, archivable: true }),
  person: plain("core", { createdAt: true, archivable: true }),
  household: plain("core", { createdAt: true, archivable: true }),
  contact: plain("core", {
    createdAt: true,
    archivable: true,
    search: {
      title: (r) => s(r.name),
      body: async (r, db) => join(r.role, await nameOf(db, "contact", r.parent_id), r.notes, r.email, r.phone, r.address, r.cvr),
    },
  }),
  property: plain("home", { createdAt: true, archivable: true }),
  property_building: plain("home", {
    createdAt: true,
    updatedAt: true,
    archivable: true,
    search: {
      title: (r) => s(r.name),
      body: async (r, db) => join(await nameOf(db, "property", r.property_id), r.construction_year, r.notes),
    },
  }),
  location: plain("home", { archivable: true }),
  item: plain("home", {
    createdAt: true,
    updatedAt: true,
    archivable: true,
    search: {
      title: (r) => s(r.name),
      body: async (r, db) =>
        join(
          r.brand,
          r.model,
          r.serial_number,
          r.part_number,
          await nameOf(db, "item", r.parent_item_id),
          r.category,
          await nameOf(db, "location", r.location_id),
          r.notes,
          await tagsOf(db, "item", r.id),
        ),
    },
  }),
  item_part: plain("home"),
  building_part: plain("home", {
    createdAt: true,
    archivable: true,
    search: { title: (r) => s(r.name), body: async (r) => join(r.kind, r.brand, r.model, r.serial_number, r.notes) },
  }),
  lending: plain("home", {
    createdAt: true,
    deletable: true,
    archivable: true,
    search: {
      title: (r) => s(r.title) || "Udlån",
      body: async (r, db) => join(await nameOf(db, "item", r.item_id), r.borrower_name, await nameOf(db, "person", r.borrower_person_id), await nameOf(db, "contact", r.borrower_contact_id), r.notes),
    },
  }),
  gift: plain("home", {
    createdAt: true,
    deletable: true,
    archivable: true,
    search: {
      title: (r) => s(r.title),
      body: async (r, db) => join(await nameOf(db, "person", r.person_id), r.occasion, r.notes),
    },
  }),
  vehicle: plain("vehicle", {
    createdAt: true,
    archivable: true,
    search: {
      title: (r) => s(r.name),
      body: async (r) => join(r.registration, r.make, r.model, r.notes),
    },
  }),
  odometer_reading: plain("vehicle"),
  pet: plain("home", {
    createdAt: true,
    archivable: true,
    search: {
      title: (r) => s(r.name),
      body: async (r, db) => join(r.breed, r.chip_number, await nameOf(db, "contact", r.vet_contact_id), r.notes),
    },
  }),
  policy: plain("insurance", {
    createdAt: true,
    archivable: true,
    search: {
      title: (r) => s(r.title),
      body: async (r) => join(r.insurer_name, r.policy_number, r.notes),
    },
  }),
  policy_coverage: link("insurance", ["policy_id", "target_type", "target_id"]),
  person_link: link("core", ["person_id", "target_type", "target_id"]),
  claim: plain("insurance", { createdAt: true }),
  policy_section: plain("insurance", { createdAt: true, archivable: true }),
  work_order: plain("maintenance", {
    createdAt: true,
    updatedAt: true,
    archivable: true,
    search: {
      title: (r) => s(r.title),
      body: async (r, db) => {
        const notes = await db.select<{ note: string | null }>(
          "SELECT note FROM work_order_event WHERE work_order_id = ? ORDER BY at",
          [String(r.id)],
        );
        return join(r.description, await nameOf(db, "contact", r.contact_id), ...notes.map((n) => n.note));
      },
    },
  }),
  work_order_event: plain("maintenance"),
  defect: plain("home", {
    createdAt: true,
    updatedAt: true,
    search: { title: (r) => s(r.title), body: async (r, db) => join(r.description, await nameOf(db, "item", r.item_id)) },
  }),
  task: plain("maintenance", {
    createdAt: true,
    updatedAt: true,
    search: { title: (r) => s(r.title), body: async (r) => join(r.description) },
  }),
  task_occurrence: plain("maintenance"),
  account: plain("finance", { archivable: true }),
  payment_channel: plain("finance", { createdAt: true, archivable: true }),
  category: plain("finance", { archivable: true }),
  import_batch: plain("finance"),
  bank_transaction: plain("finance", {
    search: {
      title: (r) => s(r.text),
      body: async (r, db) => join(r.note, await nameOf(db, "category", r.category_id)),
    },
  }),
  transaction_link: link("finance", ["transaction_id", "target_type", "target_id"]),
  transaction_person: link("finance", ["transaction_id", "person_id"]),
  person_company: link("core", ["person_id", "contact_id"]),
  category_rule: plain("finance"),
  budget: plain("finance"),
  budget_line: plain("finance"),
  recurring_expense: plain("finance", { archivable: true }),
  loan: plain("finance", {
    createdAt: true,
    archivable: true,
    search: {
      title: (r) => s(r.name),
      body: async (r, db) => join(r.loan_number, await nameOf(db, "contact", r.lender_contact_id), r.notes),
    },
  }),
  pension: plain("finance", {
    createdAt: true,
    archivable: true,
    search: {
      title: (r) => s(r.name),
      body: async (r, db) => join(r.policy_number, await nameOf(db, "contact", r.provider_contact_id), await nameOf(db, "person", r.person_id), r.beneficiaries, r.notes),
    },
  }),
  testament: plain("finance", {
    createdAt: true,
    archivable: true,
    search: {
      title: (r) => s(r.title),
      body: async (r, db) =>
        join(await nameOf(db, "person", r.person_id), await nameOf(db, "person", r.co_person_id), r.storage_location, await nameOf(db, "contact", r.lawyer_contact_id), await nameOf(db, "contact", r.executor_contact_id), r.heirs, r.notes),
    },
  }),
  health_visit: plain("health", {
    createdAt: true,
    search: { title: (r) => s(r.reason) || "Besøg", body: async (r) => join(r.notes, r.referral) },
  }),
  health_screening: plain("health", {
    search: { title: (r) => s(r.name), body: async (r) => join(r.notes, r.result) },
  }),
  health_vaccination: plain("health", {
    search: { title: (r) => s(r.vaccine), body: async (r) => join(r.notes, r.dose) },
  }),
  health_medication: plain("health", {
    search: { title: (r) => s(r.name), body: async (r) => join(r.notes, r.strength, r.dosage) },
  }),
  health_allergy: plain("health", {
    search: { title: (r) => s(r.substance), body: async (r) => join(r.reaction) },
  }),
  health_diagnosis: plain("health", {
    createdAt: true,
    search: { title: (r) => s(r.name), body: async (r, db) => join(r.code, await nameOf(db, "contact", r.contact_id), r.notes) },
  }),
  health_measurement: plain("health"),
  document: plain("documents", {
    createdAt: true,
    archivable: true,
    search: {
      title: (r) => s(r.title) || s(r.filename),
      // The document number (D00042) is searchable everywhere (schemaVersion 24).
      body: async (r) => join(r.doc_no == null ? null : formatDocNo(Number(r.doc_no)), r.filename, r.extracted_text),
    },
  }),
  document_link: link("documents", ["document_id", "target_type", "target_id", "role"]),
  recipe: plain("food", {
    createdAt: true,
    updatedAt: true,
    archivable: true,
    search: {
      title: (r) => s(r.name),
      body: async (r, db) => {
        const ing = await db.select<{ name: string }>(
          "SELECT name FROM recipe_ingredient WHERE recipe_id = ? ORDER BY position",
          [String(r.id)],
        );
        return join(r.description, ...ing.map((i) => i.name), r.instructions, ...jsonList(r.tags_json));
      },
    },
  }),
  recipe_ingredient: plain("food", { deletable: true }),
  meal_plan_entry: plain("food", { createdAt: true, deletable: true }),
  shopping_list: plain("food", { createdAt: true, archivable: true }),
  shopping_item: plain("food", { deletable: true }),
  comm_case: plain("communication", {
    createdAt: true,
    updatedAt: true,
    archivable: true,
    search: {
      title: (r) => s(r.title),
      body: async (r, db) => {
        const contacts = await db.select<{ name: string }>(
          "SELECT c.name FROM comm_case_contact cc JOIN contact c ON c.id = cc.contact_id WHERE cc.case_id = ?",
          [String(r.id)],
        );
        return join(await nameOf(db, "contact", r.contact_id), r.reference, r.next_action, r.notes, ...contacts.map((c) => c.name));
      },
      // A private case is only for its owner and is left out of the shared search index.
      hidden: async (r) => !!r.private_user_id,
    },
  }),
  comm_case_contact: link("communication", ["case_id", "contact_id"]),
  comm_case_link: link("communication", ["case_id", "target_type", "target_id"]),
  comm_entry: plain("communication", {
    createdAt: true,
    deletable: true,
    search: {
      title: (r) => s(r.subject),
      body: async (r, db) => join(await nameOf(db, "comm_case", r.case_id, "title"), await nameOf(db, "contact", r.contact_id), r.summary),
      hidden: async (r, db) => !!(await nameOf(db, "comm_case", r.case_id, "private_user_id")),
    },
  }),
  stock_movement: plain("home", { createdAt: true }),
  // Dagbog (schemaVersion 34): never shared with AI (module communication); private entries are not indexed.
  diary_entry: plain("communication", {
    createdAt: true,
    updatedAt: true,
    archivable: true,
    search: {
      title: (r) => s(r.title),
      body: async (r) => s(r.body),
      hidden: async (r) => !!r.private_user_id,
    },
  }),
  // Events (schemaVersion 40): never shared with AI (module events); private events are not indexed.
  event: plain("events", {
    createdAt: true,
    updatedAt: true,
    archivable: true,
    search: {
      title: (r) => s(r.title),
      body: async (r) => join(r.type, r.host, r.venue, r.address, r.booking_reference, r.notes),
      hidden: async (r) => !!r.private_user_id,
    },
  }),
  event_person: link("events", ["event_id", "person_id"]),
  // Gift cards (schemaVersion 42): never shared with AI (module gifts); the code and PIN are never indexed.
  gift_card: plain("gifts", {
    createdAt: true,
    updatedAt: true,
    archivable: true,
    search: {
      title: (r) => s(r.title),
      body: async (r, db) => join("Gavekort", await nameOf(db, "person", r.person_id), r.occasion, r.location_note, r.notes),
    },
  }),
  diary_link: link("communication", ["entry_id", "target_type", "target_id"]),
  // Meters (schemaVersion 39): electricity, water, heat and gas readings belong to Bolig og inventar.
  meter: plain("home", {
    createdAt: true,
    archivable: true,
    search: {
      title: (r) => s(r.name),
      body: async (r, db) => join(r.meter_number, r.unit, await nameOf(db, "property", r.property_id), r.notes),
    },
  }),
  meter_reading: plain("home", { createdAt: true, archivable: true }),
  // Beredskab (schemaVersion 36): the crisis plan.
  preparedness_scenario: plain("home", { createdAt: true, updatedAt: true }),
  preparedness_place: plain("home", { createdAt: true, updatedAt: true, archivable: true }),
  preparedness_contact: plain("home", { createdAt: true, updatedAt: true, archivable: true }),
  // Beredskab (schemaVersion 37): runbooks for a death, serious illness and fire, funeral wishes and who to tell.
  runbook_step: plain("home", { createdAt: true, updatedAt: true, archivable: true }),
  runbook_event: plain("home", { createdAt: true, updatedAt: true, archivable: true }),
  runbook_event_step: plain("home", { createdAt: true, updatedAt: true, deletable: true }),
  funeral_wish: plain("home", { createdAt: true, updatedAt: true }),
  death_notify: plain("home", { createdAt: true, updatedAt: true, archivable: true }),
  // Skat (schemaVersion 38): Økonomi › Skat, module finance.
  property_valuation: plain("finance", { createdAt: true, updatedAt: true, archivable: true }),
  tax_return: plain("finance", {
    createdAt: true,
    updatedAt: true,
    archivable: true,
    search: {
      title: (r) => `${r.kind === "final" ? "Årsopgørelse" : "Forskudsopgørelse"} ${s(r.tax_year)}`,
      body: async (r, db) => join(await nameOf(db, "person", r.person_id), r.notes),
    },
  }),
  investment_account: plain("finance", {
    createdAt: true,
    archivable: true,
    search: { title: (r) => s(r.name), body: async (r, db) => join(await nameOf(db, "contact", r.provider_contact_id), r.notes) },
  }),
  investment_year: plain("finance", { deletable: true }),
  mileage_trip: plain("finance", { createdAt: true, archivable: true }),
  rental: plain("finance", {
    createdAt: true,
    archivable: true,
    search: { title: (r) => s(r.name), body: async (r) => s(r.notes) },
  }),
  rental_entry: plain("finance", { createdAt: true, deletable: true }),
  tag: plain("core"),
  entity_tag: link("core", ["tag_id", "target_type", "target_id"]),
};

export function moduleOf(type: EntityType): Module {
  return registry[type].module;
}
