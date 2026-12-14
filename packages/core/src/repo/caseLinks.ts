/**
 * Cases linked to what they are about (schemaVersion 33): an insurance case, a complaint or a doctor's
 * case is one case under Kommunikation, shown on the component, the policy and the claim as well.
 */
import type { DbAdapter } from "../db/adapter";
import type { Row } from "../domain/registry";
import type { CommCategory } from "../domain/schemas";
import { createCase, getCase, type CaseRow } from "./communication";
import { createEntity, deleteLink, mustGet, ValidationError, withDb, type Ctx } from "./entities";

export const CASE_TARGET_TYPES = ["item", "building_part", "vehicle", "property", "pet", "person", "policy", "claim", "defect", "health_visit", "work_order"] as const;
export type CaseTargetType = (typeof CASE_TARGET_TYPES)[number];

export const CASE_TARGET_LABELS: Record<CaseTargetType, string> = {
  item: "Genstand",
  building_part: "Bygningsdel",
  vehicle: "Bil",
  property: "Bolig",
  pet: "Husdyr",
  person: "Person",
  policy: "Police",
  claim: "Skadesag",
  defect: "Fejl og mangler",
  health_visit: "Lægebesøg",
  work_order: "Arbejdsordre",
};

/** The name shown for a target, per type. */
const LABEL_SQL: Record<CaseTargetType, string> = {
  item: "SELECT name AS label FROM item WHERE id = ?",
  building_part: "SELECT name AS label FROM building_part WHERE id = ?",
  vehicle: "SELECT name AS label FROM vehicle WHERE id = ?",
  property: "SELECT name AS label FROM property WHERE id = ?",
  pet: "SELECT name AS label FROM pet WHERE id = ?",
  person: "SELECT name AS label FROM person WHERE id = ?",
  policy: "SELECT title AS label FROM policy WHERE id = ?",
  claim: "SELECT COALESCE(claim_number || ' – ', '') || description AS label FROM claim WHERE id = ?",
  defect: "SELECT title AS label FROM defect WHERE id = ?",
  health_visit: "SELECT visit_date || COALESCE(' – ' || reason, '') AS label FROM health_visit WHERE id = ?",
  work_order: "SELECT title AS label FROM work_order WHERE id = ?",
};

const isTarget = (t: string): t is CaseTargetType => (CASE_TARGET_TYPES as readonly string[]).includes(t);

export interface CaseTarget {
  type: CaseTargetType;
  id: string;
}

export interface CaseLinkRow extends CaseTarget {
  label: string;
  type_label: string;
}

async function assertCaseVisible(db: DbAdapter, caseId: string, userId: string | null): Promise<void> {
  if (!(await getCase(db, caseId, userId))) throw new ValidationError([{ path: "case_id", message: "Sagen findes ikke eller er privat for en anden bruger" }], "comm_case_link");
}

/** Links a case to a target (no-op when already linked). */
export async function linkCase(ctx: Ctx, caseId: string, target: CaseTarget): Promise<void> {
  if (!isTarget(target.type)) throw new ValidationError([{ path: "target_type", message: "Sagen kan ikke kobles til den slags post" }], "comm_case_link");
  await assertCaseVisible(ctx.db, caseId, ctx.userId);
  await mustGet(ctx.db, target.type, target.id);
  const existing = await ctx.db.select("SELECT 1 FROM comm_case_link WHERE case_id = ? AND target_type = ? AND target_id = ?", [caseId, target.type, target.id]);
  if (existing.length) return;
  await createEntity(ctx, "comm_case_link", { case_id: caseId, target_type: target.type, target_id: target.id });
}

export async function unlinkCase(ctx: Ctx, caseId: string, target: CaseTarget): Promise<boolean> {
  await assertCaseVisible(ctx.db, caseId, ctx.userId);
  return deleteLink(ctx, "comm_case_link", { case_id: caseId, target_type: target.type, target_id: target.id });
}

/** What a case is linked to, with names. */
export async function caseLinks(db: DbAdapter, caseId: string): Promise<CaseLinkRow[]> {
  const rows = await db.select<{ target_type: string; target_id: string }>("SELECT target_type, target_id FROM comm_case_link WHERE case_id = ?", [caseId]);
  const out: CaseLinkRow[] = [];
  for (const r of rows) {
    if (!isTarget(r.target_type)) continue;
    const [l] = await db.select<{ label: string | null }>(LABEL_SQL[r.target_type], [r.target_id]);
    out.push({ type: r.target_type, id: r.target_id, label: l?.label ?? "(slettet)", type_label: CASE_TARGET_LABELS[r.target_type] });
  }
  const order = (t: CaseTargetType) => CASE_TARGET_TYPES.indexOf(t);
  return out.sort((a, b) => order(a.type) - order(b.type) || a.label.localeCompare(b.label, "da"));
}

/**
 * Cases linked to a target that the user may see, newest first. For a policy, cases linked to its claims
 * count too; for an item, cases on its components.
 */
export async function casesFor(db: DbAdapter, type: CaseTargetType, id: string, userId: string | null): Promise<CaseRow[]> {
  const targets: [string, string][] = [[type, id]];
  if (type === "policy") for (const c of await db.select<{ id: string }>("SELECT id FROM claim WHERE policy_id = ?", [id])) targets.push(["claim", c.id]);
  if (type === "item") {
    const kids = await db.select<{ id: string }>(
      "WITH RECURSIVE sub(id) AS (SELECT id FROM item WHERE parent_item_id = ? UNION SELECT i.id FROM item i JOIN sub s ON i.parent_item_id = s.id) SELECT id FROM sub",
      [id],
    );
    for (const k of kids) targets.push(["item", k.id]);
  }
  const where = targets.map(() => "(target_type = ? AND target_id = ?)").join(" OR ");
  const ids = await db.select<{ case_id: string }>(`SELECT DISTINCT case_id FROM comm_case_link WHERE ${where}`, targets.flat());
  const out: CaseRow[] = [];
  for (const r of ids) {
    const c = await getCase(db, r.case_id, userId);
    if (c && !c.archived_at) out.push(c);
  }
  return out.sort((a, b) => (a.opened_date < b.opened_date ? 1 : a.opened_date > b.opened_date ? -1 : 0));
}

/** The case of a claim (insurance case), if any the user may see. */
export async function caseForClaim(db: DbAdapter, claimId: string, userId: string | null): Promise<CaseRow | null> {
  return (await casesFor(db, "claim", claimId, userId))[0] ?? null;
}

export interface NewInsuranceCase {
  policyId: string;
  /** The case title; default the description. */
  title?: string | null;
  description: string;
  incidentDate: string;
  claimNumber?: string | null;
  /** What was damaged: a component, a car, the house … */
  targets?: CaseTarget[];
  privateUserId?: string | null;
}

/**
 * Start forsikringssag: a claim on the policy and a case under Kommunikation (category insurance, the
 * insurer as body), linked to the policy, the claim and what was damaged – in one transaction.
 */
export async function startInsuranceCase(ctx: Ctx, n: NewInsuranceCase): Promise<{ case: Row; claim: Row }> {
  const description = n.description?.trim();
  if (!description) throw new ValidationError([{ path: "description", message: "Beskriv skaden" }], "claim");
  return ctx.db.transaction(async (tx) => {
    const c = withDb(ctx, tx);
    const policy = await mustGet(tx, "policy", n.policyId);
    const claim = await createEntity(c, "claim", {
      policy_id: n.policyId,
      incident_date: n.incidentDate,
      description,
      claim_number: n.claimNumber?.trim() || null,
    } as never);
    const kase = await createCase(c, {
      title: n.title?.trim() || `${String(policy.title)}: ${description}`,
      category: "insurance",
      contact_id: (policy.insurer_contact_id as string | null) ?? null,
      reference: n.claimNumber?.trim() || null,
      opened_date: n.incidentDate,
      private_user_id: n.privateUserId ?? null,
    });
    const caseId = String(kase.id);
    for (const t of [{ type: "policy", id: n.policyId }, { type: "claim", id: String(claim.id) }, ...(n.targets ?? [])] as CaseTarget[]) {
      await linkCase(c, caseId, t);
    }
    return { case: kase, claim };
  });
}

export interface NewLinkedCase {
  title: string;
  category: CommCategory;
  openedDate: string;
  contactId?: string | null;
  personId?: string | null;
  reference?: string | null;
  targets: CaseTarget[];
  privateUserId?: string | null;
}

/** A case (complaint, doctor, other) created from what it is about, linked to it. */
export async function startLinkedCase(ctx: Ctx, n: NewLinkedCase): Promise<Row> {
  return ctx.db.transaction(async (tx) => {
    const c = withDb(ctx, tx);
    const kase = await createCase(c, {
      title: n.title,
      category: n.category,
      contact_id: n.contactId ?? null,
      person_id: n.personId ?? null,
      reference: n.reference ?? null,
      opened_date: n.openedDate,
      private_user_id: n.privateUserId ?? null,
    });
    for (const t of n.targets) await linkCase(c, String(kase.id), t);
    return kase;
  });
}
