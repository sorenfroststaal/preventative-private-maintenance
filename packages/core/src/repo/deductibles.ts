import type { DbAdapter } from "../db/adapter";
import type { Row } from "../domain/registry";
import { mustGet } from "./entities";

/**
 * Deductibles and coverage caps on a policy (schemaVersion 18, spec 03 "Selvrisiko og dækningsloft").
 *
 * Per claim, in incident order within its period:
 *   1. the per-claim deductible (the sub-item's, else the policy's) is paid by the owner,
 *   2. what remains first uses up the period deductible (unless the sub-item is outside it),
 *   3. the rest is covered, limited by the per-claim cap (sub-item's, else policy's) and what is left of the period cap.
 * A known payout (claim.payout_minor) replaces the estimate in step 3. Rejected claims and claims without an amount
 * do not use the deductible; a payout on a claim without an amount still counts towards the period cap.
 */

export interface Period {
  start: string;
  /** Last day of the period (inclusive). */
  end: string;
}

export interface ClaimShare {
  claim_id: string;
  incident_date: string;
  section_id: string | null;
  section_name: string | null;
  amount_minor: number | null;
  /** Paid by the owner because of the per-claim deductible. */
  claim_deductible_minor: number;
  /** Paid by the owner towards the period deductible. */
  period_deductible_minor: number;
  /** Covered by the insurer: the payout when it is known, otherwise the estimate. */
  covered_minor: number;
  /** True when covered_minor is an estimate (no payout registered). */
  estimated: boolean;
  /** Owner's share in total (amount minus covered); null without an amount. */
  own_minor: number | null;
  /** The cap that limited the estimate, if any. */
  capped_by: "claim" | "period" | null;
  /** Rejected claims are listed but use nothing. */
  rejected: boolean;
  period: Period;
}

export interface DeductibleStatus {
  period: Period;
  claim_deductible_minor: number | null;
  annual_deductible_minor: number | null;
  annual_deductible_used_minor: number;
  annual_deductible_left_minor: number | null;
  claim_cap_minor: number | null;
  period_cap_minor: number | null;
  covered_in_period_minor: number;
  period_cap_left_minor: number | null;
  claims_in_period: number;
  /** Every claim on the policy, newest first, each computed within its own period. */
  claims: ClaimShare[];
}

const pad = (n: number) => String(n).padStart(2, "0");
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function resetDate(year: number, md: string): string {
  const [m, d] = md.split("-").map(Number) as [number, number];
  return `${year}-${pad(m)}-${pad(Math.min(d, daysIn(year, m)))}`;
}

function dayBefore(date: string): string {
  const t = new Date(`${date}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}

/** The period containing `date` for a policy that resets every year on `resetMd` (MM-DD, null = 01-01). */
export function policyPeriod(date: string, resetMd: string | null | undefined): Period {
  const md = resetMd && /^\d{2}-\d{2}$/.test(resetMd) ? resetMd : "01-01";
  const y = Number(date.slice(0, 4));
  const thisYear = resetDate(y, md);
  const startYear = date >= thisYear ? y : y - 1;
  return { start: resetDate(startYear, md), end: dayBefore(resetDate(startYear + 1, md)) };
}

const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));

/** Deductible and cap status for the period containing `today`, plus each claim's split. */
export async function deductibleStatus(db: DbAdapter, policyId: string, today: string): Promise<DeductibleStatus> {
  const policy = await mustGet(db, "policy", policyId);
  const sections = new Map(
    (await db.select<Row>("SELECT * FROM policy_section WHERE policy_id = ?", [policyId])).map((s) => [String(s.id), s]),
  );
  const claims = await db.select<Row>(
    "SELECT * FROM claim WHERE policy_id = ? ORDER BY incident_date, created_at, id",
    [policyId],
  );
  const resetMd = (policy.period_reset_md as string | null) ?? null;
  const claimDed = num(policy.deductible_minor);
  const annualDed = num(policy.annual_deductible_minor);
  const claimCap = num(policy.claim_cap_minor);
  const periodCap = num(policy.period_cap_minor);

  const state = new Map<string, { annualLeft: number | null; covered: number }>();
  const shares: ClaimShare[] = [];
  for (const c of claims) {
    const period = policyPeriod(String(c.incident_date), resetMd);
    let st = state.get(period.start);
    if (!st) state.set(period.start, (st = { annualLeft: annualDed, covered: 0 }));
    const section = c.section_id ? sections.get(String(c.section_id)) : undefined;
    const amount = num(c.amount_minor);
    const payout = num(c.payout_minor);
    const rejected = c.status === "rejected";
    const share: ClaimShare = {
      claim_id: String(c.id),
      incident_date: String(c.incident_date),
      section_id: section ? String(section.id) : null,
      section_name: section ? String(section.name) : null,
      amount_minor: amount,
      claim_deductible_minor: 0,
      period_deductible_minor: 0,
      covered_minor: 0,
      estimated: false,
      own_minor: amount,
      capped_by: null,
      rejected,
      period,
    };
    if (!rejected) {
      if (amount !== null) {
        const ded = section && section.deductible_minor !== null ? Number(section.deductible_minor) : (claimDed ?? 0);
        share.claim_deductible_minor = Math.min(amount, ded);
        let rest = amount - share.claim_deductible_minor;
        const usesAnnual = st.annualLeft !== null && (section ? Number(section.annual_deductible) === 1 : true);
        if (usesAnnual && st.annualLeft !== null) {
          share.period_deductible_minor = Math.min(rest, st.annualLeft);
          st.annualLeft -= share.period_deductible_minor;
          rest -= share.period_deductible_minor;
        }
        const cap = section && section.claim_cap_minor !== null ? Number(section.claim_cap_minor) : claimCap;
        if (cap !== null && rest > cap) {
          rest = cap;
          share.capped_by = "claim";
        }
        if (periodCap !== null && rest > periodCap - st.covered) {
          rest = Math.max(0, periodCap - st.covered);
          share.capped_by = "period";
        }
        share.covered_minor = payout ?? rest;
        share.estimated = payout === null;
        share.own_minor = Math.max(0, amount - share.covered_minor);
      } else if (payout !== null) {
        share.covered_minor = payout;
      }
      st.covered += share.covered_minor;
    } else {
      share.own_minor = amount;
    }
    shares.push(share);
  }

  const period = policyPeriod(today, resetMd);
  const cur = state.get(period.start) ?? { annualLeft: annualDed, covered: 0 };
  return {
    period,
    claim_deductible_minor: claimDed,
    annual_deductible_minor: annualDed,
    annual_deductible_used_minor: annualDed === null ? 0 : annualDed - (cur.annualLeft ?? 0),
    annual_deductible_left_minor: cur.annualLeft,
    claim_cap_minor: claimCap,
    period_cap_minor: periodCap,
    covered_in_period_minor: cur.covered,
    period_cap_left_minor: periodCap === null ? null : Math.max(0, periodCap - cur.covered),
    claims_in_period: shares.filter((s) => s.period.start === period.start && !s.rejected).length,
    claims: shares.reverse(),
  };
}
