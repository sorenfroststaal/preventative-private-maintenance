import { useMemo, useState } from "react";
import { loanPlan, parseDanishAmount, type Row } from "@ppm/core";
import { useSession } from "../app/session";
import { formatDate, formatMoney } from "../lib/format";
import { optionLabel, PERIODS } from "../lib/entityFields";

/** Økonomi › Lån › Afdragsplan (ønske 19.12.2026): the annuity plan from core with an optional extra payment. */
export function LoanPlanTab({ loan }: { loan: Row }) {
  const session = useSession();
  const today = session.env.clock.today();
  const [extraText, setExtraText] = useState("");
  const [all, setAll] = useState(false);
  const extra = Math.max(0, parseDanishAmount(extraText) ?? 0);
  const plan = useMemo(() => loanPlan(loan, { today }), [loan, today]);
  const faster = useMemo(() => (extra > 0 ? loanPlan(loan, { today, extraMinor: extra }) : null), [loan, today, extra]);
  if (!plan) {
    return (
      <p className="muted">
        Afdragsplanen kræver restgæld, rente og enten ydelse eller sidste ydelse. Udfyld dem under <em>Oplysninger</em>.
      </p>
    );
  }
  const per = optionLabel(PERIODS, plan.period).toLocaleLowerCase("da");
  const shown = faster ?? plan;
  return (
    <div className="loan-plan">
      <p>
        Fra en restgæld på <strong>{formatMoney(plan.start_balance_minor)}</strong> pr. {formatDate(plan.start_date)} med en ydelse på{" "}
        <strong>{formatMoney(plan.payment_minor)}</strong> pr. {per}
        {plan.computed_payment ? " (beregnet ud fra sidste ydelse)" : ""}:
      </p>
      {plan.payment_below_interest ? (
        <p className="warning">Ydelsen dækker ikke renten, så restgælden falder ikke. Tjek ydelse og rente.</p>
      ) : (
        <p>
          Lånet er betalt ud <strong>{formatDate(plan.payoff_date)}</strong>, og du betaler ca. <strong>{formatMoney(plan.total_interest_minor)}</strong> i renter
          indtil da (før rentefradrag).
        </p>
      )}
      <label className="inline-label">
        Ekstra afdrag pr. {per}
        <input className="short" inputMode="decimal" value={extraText} onChange={(e) => setExtraText(e.target.value)} placeholder="0,00" aria-label={`Ekstra afdrag pr. ${per} i kroner`} />
        kr.
      </label>
      {faster && !faster.payment_below_interest && (
        <p role="status">
          Med {formatMoney(extra)} ekstra pr. {per} er lånet betalt ud <strong>{formatDate(faster.payoff_date)}</strong>, og du sparer ca.{" "}
          <strong>{formatMoney(plan.total_interest_minor - faster.total_interest_minor)}</strong> i renter.
        </p>
      )}
      <table className="list" aria-label="Afdragsplan pr. år">
        <thead>
          <tr>
            <th>År</th>
            <th className="num">Ydelser</th>
            <th className="num">Renter</th>
            <th className="num">Afdrag</th>
            <th className="num">Restgæld ved årets udgang</th>
          </tr>
        </thead>
        <tbody>
          {shown.years.map((y) => (
            <tr key={y.year}>
              <td>{y.year}</td>
              <td className="num">{formatMoney(y.payment_minor)}</td>
              <td className="num">{formatMoney(y.interest_minor)}</td>
              <td className="num">{formatMoney(y.principal_minor)}</td>
              <td className="num">{formatMoney(y.balance_end_minor)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <label className="inline">
        <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Vis hver ydelse
      </label>
      {all && (
        <table className="list" aria-label="Alle ydelser">
          <thead>
            <tr>
              <th>Dato</th>
              <th className="num">Ydelse</th>
              <th className="num">Rente</th>
              <th className="num">Afdrag</th>
              <th className="num">Restgæld</th>
            </tr>
          </thead>
          <tbody>
            {shown.rows.map((r) => (
              <tr key={r.date}>
                <td>{formatDate(r.date)}</td>
                <td className="num">{formatMoney(r.payment_minor)}</td>
                <td className="num">{formatMoney(r.interest_minor)}</td>
                <td className="num">{formatMoney(r.principal_minor)}</td>
                <td className="num">{formatMoney(r.balance_minor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="small muted">
        Planen er et skøn som et annuitetslån med fast rente og samme ydelse hver gang. Bidrag og gebyrer er ikke med. Bankens egen plan og årsopgørelsen gælder.
      </p>
    </div>
  );
}
