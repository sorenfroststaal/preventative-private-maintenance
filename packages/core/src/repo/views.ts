/**
 * Read models for lists in the desktop app (review A1): the UI no longer writes SQL itself.
 * Each function returns rows shaped for one screen.
 */
import { contactTree } from "./communication";
import { companyPersons, personCompanies } from "./companies";
import type { DbAdapter } from "../db/adapter";
import type { Row } from "../domain/registry";
import { categoryPaths, withCategoryPaths } from "./categories";
import { treeOrder } from "./tree";

/** Open tasks on a record with their next open occurrence (detail tab "Opgaver"). */
export const tasksForTarget = (db: DbAdapter, targetType: string, targetId: string) =>
  db.select<Row>(
    `SELECT t.*, o.id AS occurrence_id, o.due_date FROM task t
       LEFT JOIN task_occurrence o ON o.task_id = t.id AND o.status = 'open'
      WHERE t.target_type = ? AND t.target_id = ? AND t.status != 'archived' ORDER BY o.due_date IS NULL, o.due_date`,
    [targetType, targetId],
  );

/** Active vehicles with the latest odometer reading. */
export const vehiclesWithKm = (db: DbAdapter) =>
  db.select<Row>(
    `SELECT v.*, (SELECT km FROM odometer_reading r WHERE r.vehicle_id = v.id ORDER BY reading_date DESC, km DESC LIMIT 1) AS km
       FROM vehicle v WHERE v.archived_at IS NULL ORDER BY v.name`,
  );

/** Active rooms with their property's name. */
export const locationsWithProperty = (db: DbAdapter) =>
  db.select<{ id: string; name: string; property_id: string; property_name: string }>(
    `SELECT l.id, l.name, l.property_id, p.name AS property_name FROM location l JOIN property p ON p.id = l.property_id
      WHERE l.archived_at IS NULL ORDER BY p.name, l.name`,
  );

/**
 * The property each placed item is in (its room's property; a component without its own placement
 * takes its parent's), keyed by item id, for the Bolig column of the item list.
 */
export async function itemPropertyNames(db: DbAdapter): Promise<Map<string, string>> {
  const rows = await db.select<{ id: string; property_name: string }>(
    `WITH RECURSIVE placed(id, property_id) AS (
        SELECT i.id, l.property_id FROM item i JOIN location l ON l.id = i.location_id
        UNION SELECT i.id, p.property_id FROM item i JOIN placed p ON i.parent_item_id = p.id WHERE i.location_id IS NULL
      )
      SELECT placed.id, pr.name AS property_name FROM placed JOIN property pr ON pr.id = placed.property_id`,
  );
  return new Map(rows.map((r) => [r.id, r.property_name]));
}

/**
 * Ids of items placed in a property: in one of its rooms or a room nested under one, and
 * components without their own placement whose parent item is in the property.
 */
export async function itemIdsInProperty(db: DbAdapter, propertyId: string): Promise<Set<string>> {
  const rows = await db.select<{ id: string }>(
    `WITH RECURSIVE rooms(id) AS (
        SELECT id FROM location WHERE property_id = ?
        UNION SELECT l.id FROM location l JOIN rooms r ON l.parent_id = r.id
      ),
      placed(id) AS (
        SELECT id FROM item WHERE location_id IN (SELECT id FROM rooms)
        UNION SELECT i.id FROM item i JOIN placed p ON i.parent_item_id = p.id WHERE i.location_id IS NULL
      )
      SELECT id FROM placed`,
    [propertyId],
  );
  return new Set(rows.map((r) => r.id));
}

/** Ids of items that have a receipt or invoice attached. */
export async function itemsWithReceipt(db: DbAdapter): Promise<Set<string>> {
  const rows = await db.select<{ target_id: string }>("SELECT DISTINCT target_id FROM document_link WHERE target_type = 'item' AND role IN ('receipt', 'invoice')");
  return new Set(rows.map((r) => r.target_id));
}

/** Active pets with the owner's and the vet's name. */
export const petsWithNames = (db: DbAdapter) =>
  db.select<Row>(
    `SELECT p.*, o.name AS owner_name, c.name AS vet_name FROM pet p LEFT JOIN person o ON o.id = p.owner_person_id
       LEFT JOIN contact c ON c.id = p.vet_contact_id WHERE p.archived_at IS NULL ORDER BY p.name`,
  );

/** Active policies covering a pet. */
export const policiesForPet = (db: DbAdapter, petId: string) =>
  db.select<Row>(
    "SELECT p.* FROM policy p JOIN policy_coverage c ON c.policy_id = p.id WHERE c.target_type = 'pet' AND c.target_id = ? AND p.archived_at IS NULL ORDER BY p.title",
    [petId],
  );

/** Work orders, newest first, with the target's and the contact's name. */
export const workOrdersWithNames = (db: DbAdapter) =>
  db.select<Row>(
    `SELECT w.*, COALESCE(p.name, b.name, CASE WHEN ip.name IS NOT NULL THEN ip.name || ' › ' || i.name ELSE i.name END, v.name) AS target_name, c.name AS contact_name,
            CASE WHEN ip.name IS NOT NULL THEN i.name END AS component_name
       FROM work_order w
       LEFT JOIN property p ON w.target_type = 'property' AND p.id = w.target_id
       LEFT JOIN building_part b ON w.target_type = 'building_part' AND b.id = w.target_id
       LEFT JOIN item i ON w.target_type = 'item' AND i.id = w.target_id
       LEFT JOIN item ip ON ip.id = i.parent_item_id
       LEFT JOIN vehicle v ON w.target_type = 'vehicle' AND v.id = w.target_id
       LEFT JOIN contact c ON c.id = w.contact_id
      WHERE w.archived_at IS NULL
      ORDER BY w.reported_date DESC`,
  );

/** Categorisation rules in the order they are applied, with the category's name. */
export const categoryRulesWithNames = (db: DbAdapter) =>
  db.select<Row>("SELECT r.*, c.name AS category_name FROM category_rule r JOIN category c ON c.id = r.category_id ORDER BY r.priority, r.rowid").then((rows) => withCategoryPaths(db, rows));

/** The latest AI calls (Indstillinger → AI-adgang). */
export const aiAccessLog = (db: DbAdapter, limit = 30) =>
  db.select<{ id: string; at: string; client_name: string | null; tool: string; denied_reason: string | null; returned_refs: string }>(
    "SELECT id, at, client_name, tool, denied_reason, returned_refs FROM ai_access_log ORDER BY at DESC LIMIT ?",
    [limit],
  );

/** Number of active recipes. */
export async function recipeCount(db: DbAdapter): Promise<number> {
  return (await db.select<{ n: number }>("SELECT count(*) AS n FROM recipe WHERE archived_at IS NULL"))[0]?.n ?? 0;
}

/** Every document's roles (for the role filter in Dokumenter). */
export const documentRoles = (db: DbAdapter) => db.select<{ document_id: string; role: string }>("SELECT document_id, role FROM document_link");

/** What one document is linked to. */
export const linksOfDocument = (db: DbAdapter, documentId: string) =>
  db.select<Row>("SELECT target_type, target_id, role FROM document_link WHERE document_id = ?", [documentId]);

/** The master-data lists in Lister, by id. Archived records are left out. */
const MASTER_LIST_SQL: Record<string, string> = {
  location: `SELECT l.*, p.name AS property_name, pl.name AS parent_name FROM location l JOIN property p ON p.id = l.property_id
               LEFT JOIN location pl ON pl.id = l.parent_id WHERE l.archived_at IS NULL ORDER BY p.name, l.name`,
  property: "SELECT * FROM property WHERE archived_at IS NULL ORDER BY name",
  contact: `SELECT c.*, p.name AS parent_name FROM contact c LEFT JOIN contact p ON p.id = c.parent_id WHERE c.archived_at IS NULL ORDER BY c.name`,
  person: `SELECT p.*, h.name AS household_name FROM person p LEFT JOIN household h ON h.id = p.household_id
             WHERE p.archived_at IS NULL ORDER BY p.household DESC, h.name, p.name`,
  household: `SELECT h.*, (SELECT count(*) FROM person p WHERE p.household_id = h.id AND p.archived_at IS NULL) AS persons
                FROM household h WHERE h.archived_at IS NULL ORDER BY h.kind = 'external', h.name`,
  account: "SELECT * FROM account WHERE archived_at IS NULL ORDER BY name",
  payment_channel: `SELECT c.*, a.name AS account_name FROM payment_channel c LEFT JOIN account a ON a.id = c.account_id
                      WHERE c.archived_at IS NULL ORDER BY a.name IS NULL, a.name, c.name`,
  category: `SELECT c.*, p.name AS parent_name FROM category c LEFT JOIN category p ON p.id = c.parent_id WHERE c.archived_at IS NULL
               ORDER BY c.name`,
};
export const MASTER_LISTS = Object.keys(MASTER_LIST_SQL);

export function masterListRows(db: DbAdapter, listId: string): Promise<Row[]> {
  const sql = MASTER_LIST_SQL[listId];
  if (!sql) throw new Error(`Ukendt liste: ${listId}`);
  // Contacts in tree order: a caseworker right under the municipality (migration 0020).
  // Companies get their linked persons, and persons their companies (schemaVersion 26).
  if (listId === "contact") {
    return Promise.all([db.select<Row>(sql), contactTree(db), companyPersons(db)]).then(([rows, tree, persons]) => {
      const byId = new Map(rows.map((r) => [String(r.id), r]));
      return tree.map((t) => ({ ...byId.get(t.id), path: t.path, depth: t.depth, person_names: (persons.get(t.id) ?? []).map((p) => p.name) }));
    });
  }
  if (listId === "person") {
    return Promise.all([db.select<Row>(sql), personCompanies(db)]).then(([rows, companies]) =>
      rows.map((r) => ({ ...r, company_names: (companies.get(String(r.id)) ?? []).map((c) => c.name) })),
    );
  }
  if (listId !== "category") return db.select<Row>(sql);
  // Categories in tree order (each subcategory right under its parent, siblings by name), with the whole
  // chain above a subcategory ("Bolig › Ejendomsudgifter"), not just its parent.
  return Promise.all([db.select<Row>(sql), categoryPaths(db)]).then(([rows, paths]) =>
    treeOrder(rows, { compare: (a, b) => String(a.name).localeCompare(String(b.name), "da") }).map(({ match: _match, ...r }) => ({
      ...r,
      path: paths.get(String(r.id)) ?? r.name,
      parent_name: r.parent_id ? (paths.get(String(r.parent_id)) ?? r.parent_name) : r.parent_name,
    })),
  );
}
