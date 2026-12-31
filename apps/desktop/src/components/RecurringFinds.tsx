import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  acceptPriceChange,
  createRecurringFromCandidate,
  detectRecurringCandidates,
  dismissPriceChange,
  dismissRecurringCandidate,
  recurringPriceChanges,
  type PriceChange,
  type RecurringCandidate,
} from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { formatDate, formatMoney } from "../lib/format";
import { optionLabel, PERIODS } from "../lib/entityFields";
import { StatusBadge } from "./visual";

/** Price increases on registered fixed expenses; `only` limits them to these (e.g. the subscriptions). */
export function PriceChanges({ only }: { only?: Set<string> }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const today = session.env.clock.today();
  const db = session.archive.db;
  const readOnly = session.archive.readOnly;
  const changes = useQuery({ queryKey: ["recurring_expense", "price-changes", today], queryFn: () => recurringPriceChanges(db, { today }) });
  const run = useMutation({
    mutationFn: (f: () => Promise<unknown>) => f(),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["recurring_expense"] });
      void qc.invalidateQueries({ queryKey: ["setting"] });
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  const accept = (c: PriceChange) =>
    run.mutate(async () => {
      await acceptPriceChange(session.ctx(), c);
      toast(`${c.name} er rettet til ${formatMoney(c.latest_minor)}.`);
    });
  const list = (changes.data ?? []).filter((c) => !only || only.has(c.recurring_id));
  if (!list.length) return null;
  return (
    <div className="warning" role="status" aria-label="Prisstigninger">
      <strong>
        {list.length === 1 ? "Én fast udgift er steget i pris" : `${list.length} faste udgifter er steget i pris`}
      </strong>
      <ul className="plain">
        {list.map((c) => (
          <li key={c.recurring_id} className="line">
            <span>
              <strong>{c.name}</strong>: {formatMoney(c.registered_minor)} → {formatMoney(c.latest_minor)} (+{c.increase_pct.toLocaleString("da-DK")} %, ca.{" "}
              {formatMoney(c.yearly_increase_minor)} mere om året). Seneste betaling {formatDate(c.latest_date)}.
            </span>
            <span className="row">
              <button disabled={readOnly || run.isPending} onClick={() => accept(c)}>
                Ret beløbet
              </button>
              <button className="link" disabled={readOnly || run.isPending} onClick={() => run.mutate(() => dismissPriceChange(session.ctx(), c))}>
                Ignorér
              </button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Økonomi › Faste udgifter (ønske 19.12.2026): price increases on registered fixed expenses, and fixed
 * expenses found in the transactions that are not registered yet. Both come from core (recurringDetect).
 */
export function RecurringFinds() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const today = session.env.clock.today();
  const db = session.archive.db;
  const readOnly = session.archive.readOnly;
  const found = useQuery({ queryKey: ["recurring_expense", "candidates", today], queryFn: () => detectRecurringCandidates(db, { today }) });
  const [open, setOpen] = useState(false);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["recurring_expense"] });
    void qc.invalidateQueries({ queryKey: ["setting"] });
  };
  const run = useMutation({
    mutationFn: (f: () => Promise<unknown>) => f(),
    onSuccess: refresh,
    onError: (e) => toast(errorText(e), "error"),
  });
  const create = (c: RecurringCandidate) =>
    run.mutate(async () => {
      await createRecurringFromCandidate(session.ctx(), c);
      toast(`${c.name} er oprettet som fast udgift.`);
    });
  const cands = found.data ?? [];
  return (
    <div className="recurring-finds">
      <PriceChanges />
      {cands.length > 0 && (
        <details className="panel" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
          <summary>
            <StatusBadge kind="missing">Fundet i posteringerne</StatusBadge> {cands.length === 1 ? "1 mulig fast udgift" : `${cands.length} mulige faste udgifter`}, som
            ikke er registreret
          </summary>
          <table className="list" aria-label="Mulige faste udgifter">
            <thead>
              <tr>
                <th>Tekst i posteringerne</th>
                <th>Pr.</th>
                <th className="num">Seneste beløb</th>
                <th>Betalinger</th>
                <th>Næste</th>
                <th>
                  <span className="sr-only">Handlinger</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {cands.map((c) => (
                <tr key={`${c.account_id}-${c.key}`}>
                  <td>{c.name}</td>
                  <td>{optionLabel(PERIODS, c.period)}</td>
                  <td className="num">
                    {c.amount_variable ? "ca. " : ""}
                    {formatMoney(c.amount_minor)}
                  </td>
                  <td className="small">
                    {c.count} fra {formatDate(c.first_date)} til {formatDate(c.last_date)}
                  </td>
                  <td>{formatDate(c.next_date)}</td>
                  <td className="row">
                    <button className="primary" disabled={readOnly || run.isPending} onClick={() => create(c)}>
                      Opret
                    </button>
                    <button className="link" disabled={readOnly || run.isPending} onClick={() => run.mutate(() => dismissRecurringCandidate(session.ctx(), c.key))}>
                      Ikke en fast udgift
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small muted">
            Udgifter med samme tekst, der kommer igen hver måned, kvartal, halve år eller år i de seneste 15 måneder. <em>Opret</em> laver den faste udgift og kobler
            posteringerne til den, så prisstigninger kan findes senere.
          </p>
        </details>
      )}
    </div>
  );
}
