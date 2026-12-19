/**
 * Repayment plan for a loan (ønske 19.12.2026): an annuity plan from the balance on the balance date with
 * the loan's rate and payment. The plan is an estimate: the bank's own plan wins, and the user corrects the
 * balance from the annual statement as before.
 */
import type { Row } from "../domain/registry";
import { addMonths } from "../recurrence/dates";

const PERIOD_MONTHS: Record<string, number> = { month: 1, quarter: 3, half_year: 6, year: 12 };
/** At most 100 years of payments are simulated. */
const MAX_MONTHS = 1200;

export interface LoanPlanRow {
  date: string;
  payment_minor: number;
  interest_minor: number;
  principal_minor: number;
  /** Balance after this payment. */
  balance_minor: number;
}

export interface LoanPlanYear {
  year: number;
  payment_minor: number;
  interest_minor: number;
  principal_minor: number;
  balance_end_minor: number;
}

export interface LoanPlan {
  start_date: string;
  start_balance_minor: number;
  /** Payment per period used in the plan (without the extra payment). */
  payment_minor: number;
  /** True when the loan has no payment and it was computed from the last payment date. */
  computed_payment: boolean;
  extra_minor: number;
  period: string;
  rows: LoanPlanRow[];
  years: LoanPlanYear[];
  /** Date of the last payment, null if the loan is never paid off with this payment. */
  payoff_date: string | null;
  total_interest_minor: number;
  /** The payment does not cover the interest: the balance never falls. */
  payment_below_interest: boolean;
}

export interface LoanPlanOptions {
  today: string;
  /** Extra repayment per period on top of the payment (to see what it saves). */
  extraMinor?: number;
}

/** Number of whole periods from `from` to `to` (at least 1). */
function periodsBetween(from: string, to: string, months: number): number {
  const m = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
  return Math.max(1, Math.round(m / months));
}

/** Annuity payment that pays `balance` off in `n` periods at rate `r` per period. */
export function annuityPayment(balance: number, r: number, n: number): number {
  if (n <= 0) return balance;
  if (r === 0) return Math.ceil(balance / n);
  return Math.ceil((balance * r) / (1 - Math.pow(1 + r, -n)));
}

/**
 * The plan from the balance date (or today) until the loan is paid off. Null when the balance or the rate
 * is missing, or when there is neither a payment nor a last payment date to compute one from.
 */
export function loanPlan(loan: Row, opts: LoanPlanOptions): LoanPlan | null {
  if (loan.balance_minor == null || loan.interest_rate == null) return null;
  const balance = Number(loan.balance_minor);
  const period = String(loan.payment_period ?? "month");
  const months = PERIOD_MONTHS[period] ?? 1;
  const r = Number(loan.interest_rate) / 100 / (12 / months);
  const start = String(loan.balance_date ?? opts.today);
  let payment = loan.payment_minor == null ? null : Number(loan.payment_minor);
  let computed = false;
  if ((payment == null || payment <= 0) && loan.end_date && String(loan.end_date) > start) {
    payment = annuityPayment(balance, r, periodsBetween(start, String(loan.end_date), months));
    computed = true;
  }
  if (payment == null || payment <= 0) return null;
  const extra = Math.max(0, Math.round(opts.extraMinor ?? 0));
  const rows: LoanPlanRow[] = [];
  let bal = balance;
  let below = false;
  for (let i = 1; bal > 0 && i * months <= MAX_MONTHS; i++) {
    const interest = Math.round(bal * r);
    const pay = payment + extra;
    if (pay <= interest) {
      below = true;
      break;
    }
    // The last payment takes the rest, also a few kroner of rounding left after the annuity.
    const last = pay >= bal + interest - 100;
    const paid = last ? bal + interest : pay;
    const principal = paid - interest;
    bal -= principal;
    rows.push({ date: addMonths(start, i * months), payment_minor: paid, interest_minor: interest, principal_minor: principal, balance_minor: bal });
  }
  const years = new Map<number, LoanPlanYear>();
  for (const row of rows) {
    const y = Number(row.date.slice(0, 4));
    const e = years.get(y) ?? { year: y, payment_minor: 0, interest_minor: 0, principal_minor: 0, balance_end_minor: 0 };
    e.payment_minor += row.payment_minor;
    e.interest_minor += row.interest_minor;
    e.principal_minor += row.principal_minor;
    e.balance_end_minor = row.balance_minor;
    years.set(y, e);
  }
  const paidOff = !below && bal <= 0;
  return {
    start_date: start,
    start_balance_minor: balance,
    payment_minor: payment,
    computed_payment: computed,
    extra_minor: extra,
    period,
    rows,
    years: [...years.values()],
    payoff_date: paidOff ? (rows.at(-1)?.date ?? start) : null,
    total_interest_minor: rows.reduce((a, x) => a + x.interest_minor, 0),
    payment_below_interest: below,
  };
}

/** Estimated balance on a date from the plan (the balance after the last payment on or before the date). */
export function planBalanceOn(plan: LoanPlan, date: string): number {
  if (date < plan.start_date) return plan.start_balance_minor;
  let bal = plan.start_balance_minor;
  for (const row of plan.rows) {
    if (row.date > date) break;
    bal = row.balance_minor;
  }
  return bal;
}
