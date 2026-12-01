/**
 * Defects and deficiencies ("fejl og mangler", migration 0023) on items and components: status, severity,
 * the date found and resolved, and links to the work order that fixes it, a complaint to the seller and an
 * insurance claim.
 */
import type { DbAdapter } from "../db/adapter";
import { createEntity, mustGet, registerAfterWrite, updateEntity, ValidationError, type Ctx } from "./entities";

export type DefectSeverity = "cosmetic" | "minor" | "major" | "critical";
export type DefectStatus = "open" | "in_progress" | "resolved" | "accepted";

export const DEFECT_SEVERITIES: [DefectSeverity, string][] = [
  ["cosmetic", "Kosmetisk"],
  ["minor", "Mindre"],
  ["major", "Væsentlig"],
  ["critical", "Kritisk"],
];
export const DEFECT_STATUSES: [DefectStatus, string][] = [
  ["open", "Åben"],
  ["in_progress", "Under udbedring"],
  ["resolved", "Udbedret"],
  ["accepted", "Accepteret"],
];
/** Statuses that close a defect: it is no longer counted as open and has a resolved_date. */
export const CLOSED_DEFECT_STATUSES: DefectStatus[] = ["resolved", "accepted"];
export const isDefectOpen = (status: unknown) => !CLOSED_DEFECT_STATUSES.includes(status as DefectStatus);

// Rules on every write:
// - the resolved and complaint dates cannot be before the date found;
// - a closed defect gets today's date as resolved_date if it has none, and reopening clears it.
registerAfterWrite("defect", async (ctx, row, action) => {
  if (action !== "create" && action !== "update") return;
  if (row.resolved_date && String(row.resolved_date) < String(row.found_date)) {
    throw new ValidationError([{ path: "resolved_date", message: "Kan ikke være før datoen, fejlen blev fundet" }], "defect");
  }
  if (row.complaint_date && String(row.complaint_date) < String(row.found_date)) {
    throw new ValidationError([{ path: "complaint_date", message: "Kan ikke være før datoen, fejlen blev fundet" }], "defect");
  }
  const closed = !isDefectOpen(row.status);
  if (closed && !row.resolved_date) {
    const today = ctx.clock.today();
    await updateEntity(ctx, "defect", String(row.id), { resolved_date: today < String(row.found_date) ? String(row.found_date) : today });
  } else if (!closed && row.resolved_date) {
    await updateEntity(ctx, "defect", String(row.id), { resolved_date: null });
  }
});

export interface DefectRow {
  id: string;
  item_id: string;
  title: string;
  description: string | null;
  severity: DefectSeverity;
  status: DefectStatus;
  found_date: string;
  resolved_date: string | null;
  work_order_id: string | null;
  complaint_date: string | null;
  claim_id: string | null;
  created_at: string;
  updated_at: string;
  /** "Printer › Hotend" for a component. */
  item_path: string;
  /** false: the defect is on one of the item's components. */
  own: boolean;
  work_order_title: string | null;
  work_order_status: string | null;
  claim_number: string | null;
  /** The item's complaint deadline (item.complaint_until), if any. */
  complaint_until: string | null;
  /** True when the defect was found before the item's complaint deadline ran out. */
  within_complaint: boolean;
}

const SEVERITY_RANK = "CASE d.severity WHEN 'critical' THEN 0 WHEN 'major' THEN 1 WHEN 'minor' THEN 2 ELSE 3 END";

/**
 * Defects on an item and on all its components (at any depth): open ones first, the most severe first,
 * then newest first.
 */
export async function defectsForItem(db: DbAdapter, itemId: string, opts: { includeComponents?: boolean } = {}): Promise<DefectRow[]> {
  const includeComponents = opts.includeComponents ?? true;
  const rows = await db.select<Omit<DefectRow, "own" | "within_complaint" | "item_path"> & { own: number; item_name: string; parent_item_id: string | null }>(
    `WITH RECURSIVE tree(id) AS (SELECT ? UNION SELECT i.id FROM item i JOIN tree t ON i.parent_item_id = t.id WHERE ?)
     SELECT d.*, i.name AS item_name, i.parent_item_id, i.complaint_until, (i.id = ?) AS own,
            w.title AS work_order_title, w.status AS work_order_status, c.claim_number
       FROM defect d
       JOIN item i ON i.id = d.item_id
       LEFT JOIN work_order w ON w.id = d.work_order_id
       LEFT JOIN claim c ON c.id = d.claim_id
      WHERE d.item_id IN (SELECT id FROM tree)
      ORDER BY d.status IN ('resolved','accepted'), ${SEVERITY_RANK}, d.found_date DESC, d.created_at DESC`,
    [itemId, includeComponents ? 1 : 0, itemId],
  );
  const paths = await itemPaths(db);
  return rows.map(({ item_name, parent_item_id: _p, ...r }) => ({
    ...r,
    own: Boolean(r.own),
    item_path: paths.get(r.item_id) ?? item_name,
    within_complaint: Boolean(r.complaint_until && r.found_date <= r.complaint_until),
  }));
}

/** Every item's path from its top-level ancestor ("Printer › Hotend"). */
async function itemPaths(db: DbAdapter): Promise<Map<string, string>> {
  const rows = await db.select<{ id: string; name: string; parent_item_id: string | null }>("SELECT id, name, parent_item_id FROM item");
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = new Map<string, string>();
  for (const r of rows) {
    const parts = [r.name];
    const seen = new Set([r.id]);
    let p = r.parent_item_id ? byId.get(r.parent_item_id) : undefined;
    while (p && !seen.has(p.id)) {
      parts.unshift(p.name);
      seen.add(p.id);
      p = p.parent_item_id ? byId.get(p.parent_item_id) : undefined;
    }
    out.set(r.id, parts.join(" › "));
  }
  return out;
}

/** Number of open defects per item (only the item's own, not its components'). */
export async function openDefectCounts(db: DbAdapter): Promise<Map<string, number>> {
  const rows = await db.select<{ item_id: string; n: number }>(
    "SELECT item_id, count(*) AS n FROM defect WHERE status NOT IN ('resolved','accepted') GROUP BY item_id",
  );
  return new Map(rows.map((r) => [r.item_id, r.n]));
}

/** Defects fixed by a work order. */
export const defectsForWorkOrder = (db: DbAdapter, workOrderId: string) =>
  db.select<{ id: string; title: string; status: DefectStatus; severity: DefectSeverity; item_id: string; item_name: string }>(
    `SELECT d.id, d.title, d.status, d.severity, d.item_id, i.name AS item_name
       FROM defect d JOIN item i ON i.id = d.item_id WHERE d.work_order_id = ? ORDER BY d.found_date, d.title`,
    [workOrderId],
  );

/**
 * Creates a repair work order on the defect's item and links it to the defect. An open defect moves to
 * "Under udbedring". Fails if the defect already has a work order.
 */
export async function createWorkOrderForDefect(ctx: Ctx, defectId: string, overrides: { title?: string; reported_date?: string } = {}) {
  return ctx.db.transaction(async (tx) => {
    const c = { ...ctx, db: tx };
    const d = await mustGet<{ id: string; item_id: string; title: string; description: string | null; status: DefectStatus; work_order_id: string | null }>(tx, "defect", defectId);
    if (d.work_order_id) throw new ValidationError([{ path: "work_order_id", message: "Fejlen har allerede en arbejdsordre" }], "defect");
    const wo = await createEntity(c, "work_order", {
      title: overrides.title?.trim() || `Udbedring: ${d.title}`,
      description: d.description,
      kind: "repair",
      target_type: "item",
      target_id: d.item_id,
      reported_date: overrides.reported_date ?? ctx.clock.today(),
      created_by: ctx.userId,
    });
    await updateEntity(c, "defect", defectId, { work_order_id: String(wo.id), ...(d.status === "open" ? { status: "in_progress" as const } : {}) });
    return wo;
  });
}
