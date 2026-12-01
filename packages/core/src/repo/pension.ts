/** Pension schemes and testaments (schemaVersion 21): overview figures for the Økonomi tabs and MCP. */
import type { DbAdapter } from "../db/adapter";
import type { Row } from "../domain/registry";

export interface PensionTotals {
  value_minor: number;
  contribution_monthly_minor: number;
  payout_monthly_minor: number;
  death_cover_minor: number;
  disability_monthly_minor: number;
  critical_illness_minor: number;
}

export type PensionItem = Row & {
  provider_name: string | null;
  person_name: string | null;
  /** Calendar year the payout is expected to start, from the start date or the owner's birth year + age. */
  payout_start_year: number | null;
  /** The value is more than a year old (or has no date) – time to fetch a new statement from PensionsInfo. */
  value_stale: boolean;
};

export interface PensionPersonGroup extends PensionTotals {
  person_id: string | null;
  person_name: string | null;
  count: number;
}

export interface PensionSummary {
  items: PensionItem[];
  totals: PensionTotals;
  /** Totals per owner; schemes without an owner are grouped under person_id null (last). */
  persons: PensionPersonGroup[];
}

const zero = (): PensionTotals => ({
  value_minor: 0,
  contribution_monthly_minor: 0,
  payout_monthly_minor: 0,
  death_cover_minor: 0,
  disability_monthly_minor: 0,
  critical_illness_minor: 0,
});
const TOTAL_KEYS = Object.keys(zero()) as (keyof PensionTotals)[];

function addTo(t: PensionTotals, r: Row) {
  for (const k of TOTAL_KEYS) t[k] += Number(r[k] ?? 0);
}

/** The date one year before `today` (YYYY-MM-DD); 29 February becomes 28 February. */
function yearBefore(today: string): string {
  const y = Number(today.slice(0, 4)) - 1;
  const md = today.slice(5) === "02-29" ? "02-28" : today.slice(5);
  return `${y}-${md}`;
}

/** Active (not archived) pension schemes with totals overall and per owner. */
export async function pensionSummary(
  db: DbAdapter,
  opts: { today?: string; personId?: string } = {},
): Promise<PensionSummary> {
  const where = ["p.archived_at IS NULL"];
  const params: string[] = [];
  if (opts.personId) {
    where.push("p.person_id = ?");
    params.push(opts.personId);
  }
  const rows = await db.select<Row>(
    `SELECT p.*, c.name AS provider_name, ps.name AS person_name, ps.birth_year AS person_birth_year
       FROM pension p
       LEFT JOIN contact c ON c.id = p.provider_contact_id
       LEFT JOIN person ps ON ps.id = p.person_id
      WHERE ${where.join(" AND ")}
      ORDER BY ps.name IS NULL, ps.name, p.value_minor IS NULL, p.value_minor DESC, p.name`,
    params,
  );
  const staleBefore = opts.today ? yearBefore(opts.today) : null;
  const items: PensionItem[] = rows.map(({ person_birth_year, ...r }) => {
    let startYear: number | null = null;
    if (r.payout_start_date) startYear = Number(String(r.payout_start_date).slice(0, 4));
    else if (r.payout_start_age != null && person_birth_year != null)
      startYear = Number(person_birth_year) + Number(r.payout_start_age);
    return {
      ...r,
      provider_name: (r.provider_name as string | null) ?? null,
      person_name: (r.person_name as string | null) ?? null,
      payout_start_year: startYear,
      value_stale:
        staleBefore != null &&
        r.value_minor != null &&
        (!r.value_date || String(r.value_date) < staleBefore),
    };
  });
  const totals = zero();
  const groups = new Map<string, PensionPersonGroup>();
  for (const i of items) {
    addTo(totals, i);
    const key = (i.person_id as string | null) ?? "";
    let g = groups.get(key);
    if (!g) {
      g = {
        person_id: (i.person_id as string | null) ?? null,
        person_name: i.person_name,
        count: 0,
        ...zero(),
      };
      groups.set(key, g);
    }
    g.count += 1;
    addTo(g, i);
  }
  return { items, totals, persons: [...groups.values()] };
}

export type TestamentStatus = "active" | "review_due" | "revoked";

export type TestamentItem = Row & {
  person_name: string | null;
  co_person_name: string | null;
  lawyer_name: string | null;
  executor_name: string | null;
  status: TestamentStatus;
};

/** Testaments and related arrangements; valid ones first (newest signed first), revoked ones last. */
export async function testamentList(
  db: DbAdapter,
  opts: { today?: string; personId?: string } = {},
): Promise<TestamentItem[]> {
  const where = ["t.archived_at IS NULL"];
  const params: string[] = [];
  if (opts.personId) {
    where.push("(t.person_id = ? OR t.co_person_id = ?)");
    params.push(opts.personId, opts.personId);
  }
  const rows = await db.select<Row>(
    `SELECT t.*, p1.name AS person_name, p2.name AS co_person_name, l.name AS lawyer_name, e.name AS executor_name
       FROM testament t
       LEFT JOIN person p1 ON p1.id = t.person_id
       LEFT JOIN person p2 ON p2.id = t.co_person_id
       LEFT JOIN contact l ON l.id = t.lawyer_contact_id
       LEFT JOIN contact e ON e.id = t.executor_contact_id
      WHERE ${where.join(" AND ")}
      ORDER BY t.revoked_date IS NOT NULL, t.signed_date IS NULL, t.signed_date DESC, t.title`,
    params,
  );
  return rows.map((r) => ({
    ...r,
    person_name: (r.person_name as string | null) ?? null,
    co_person_name: (r.co_person_name as string | null) ?? null,
    lawyer_name: (r.lawyer_name as string | null) ?? null,
    executor_name: (r.executor_name as string | null) ?? null,
    status: r.revoked_date
      ? "revoked"
      : opts.today && r.review_date && String(r.review_date) <= opts.today
        ? "review_due"
        : "active",
  }));
}
