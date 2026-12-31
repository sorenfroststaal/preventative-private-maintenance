/**
 * Økonomi › Abonnementer (schemaVersion 41): the household's digital subscriptions (streaming, audiobooks,
 * cloud, backup …) with cost per type, the transactions that pay them and the budget of their categories.
 * A subscription is a fixed expense with a type, so it also stands under Faste udgifter.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import {
  budgetForSubscriptions,
  createRecurringFromCandidate,
  detectRecurringCandidates,
  guessSubscriptionType,
  markAsSubscription,
  RECURRING_PRIORITY,
  subscriptionOverview,
  subscriptionSuggestions,
  textListValues,
  type SubscriptionBudgetRow,
  type SubscriptionRow,
} from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { optionLabel, PERIODS } from "../lib/entityFields";
import { formatDate, formatMoney } from "../lib/format";
import { Cells, useColumnTable, type ColumnDef } from "./ColumnMenu";
import { QueryRow } from "./QueryState";
import { PriceChanges } from "./RecurringFinds";
import { RecurringDialog, RecurringPanel } from "./RecurringPanel";
import { NoMatchRow, TableToolbar } from "./TableToolbar";
import { includesText, rowProps } from "./ui";
import { EmptyState, moduleStyle, NewButton, PriorityDots, StatusBadge } from "./visual";

const priority = (p: unknown) => RECURRING_PRIORITY.find(([n]) => n === Number(p))?.[1] ?? "";

/** The next date to act on: the trial's end, the end of the subscription or the binding. */
function deadline(r: SubscriptionRow, today: string): { date: string; label: string } | null {
  if (r.trial_until && String(r.trial_until) >= today) return { date: String(r.trial_until), label: "Prøveperiode til" };
  if (r.end_date) return { date: String(r.end_date), label: r.ended ? "Sluttede" : "Slutter" };
  if (r.binding_until && String(r.binding_until) >= today) return { date: String(r.binding_until), label: "Binding til" };
  return null;
}

export function Subscriptions() {
  const session = useSession();
  const db = session.archive.db;
  const ro = session.archive.readOnly;
  const today = session.env.clock.today();
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState("");
  const [creating, setCreating] = useState(false);
  const q = useQuery({ queryKey: ["recurring_expense", "subscriptions", today], queryFn: () => subscriptionOverview(db, { today }) });
  const d = q.data;
  const all = d?.items ?? [];
  const selectedId = params.get("id");
  const selected = all.find((r) => r.id === selectedId) ?? null;
  const open = (id: string | null) => setParams({ tab: "subscriptions", ...(id ? { id } : {}) });
  const filtered = all.filter((r) => includesText(r, ["name", "subscription_type", "subscription_plan", "category_name", "person_name", "payment_channel_name", "notes"], text));
  const columns: ColumnDef<SubscriptionRow>[] = [
    { key: "name", label: "Abonnement", text: (r) => r.name },
    { key: "type", label: "Type", text: (r) => r.subscription_type },
    { key: "persons", label: "Personer", text: (r) => String(r.person_name ?? ""), group: (r) => (r.person_name ? String(r.person_name).split(", ") : []) },
    { key: "category", label: "Kategori", text: (r) => String(r.category_name ?? "") },
    { key: "amount", label: "Beløb", type: "number", num: true, text: (r) => formatMoney(Number(r.amount_minor)), value: (r) => Number(r.amount_minor) },
    { key: "period", label: "Pr.", text: (r) => optionLabel(PERIODS, r.period), value: (r) => PERIODS.findIndex(([k]) => k === r.period) },
    { key: "monthly", label: "Pr. måned", type: "number", num: true, descFirst: true, text: (r) => (r.ended ? "Ophørt" : formatMoney(r.monthly_minor)), value: (r) => (r.ended ? -1 : r.monthly_minor) },
    { key: "next", label: "Næste betaling", type: "date", text: (r) => formatDate(r.next_date as string), value: (r) => (r.next_date as string) ?? null },
    { key: "last", label: "Seneste postering", type: "date", text: (r) => formatDate(r.last_date), value: (r) => r.last_date },
    { key: "deadline", label: "Binding / slut", type: "date", text: (r) => formatDate(deadline(r, today)?.date), value: (r) => deadline(r, today)?.date ?? null },
    { key: "priority", label: "Prioritet", text: (r) => (r.priority == null ? "" : `${Number(r.priority)} – ${priority(r.priority)}`), value: (r) => (r.priority == null ? null : Number(r.priority)) },
  ];
  const table = useColumnTable(filtered, columns, { id: "subscriptions", sort: { key: "name", dir: 1 } });
  const rows = table.rows;
  const typeFilter = table.state.filters.type?.values;
  const shownTotal = rows.filter((r) => !r.ended).reduce((a, r) => a + r.monthly_minor, 0);
  const kpi = (value: string, label: string) => (
    <div className="kpi kpi-static" style={moduleStyle("finance")}>
      <span>
        <span className="kpi-n">{value}</span>
        <br />
        <span className="kpi-label">{label}</span>
      </span>
    </div>
  );

  return (
    <div>
      {d && all.length > 0 && (
        <>
          <div className="kpis" role="group" aria-label="Abonnementer i alt">
            {kpi(formatMoney(d.monthly_minor), `pr. måned for ${d.active === 1 ? "1 abonnement" : `${d.active} abonnementer`}`)}
            {kpi(formatMoney(d.monthly_minor * 12), "pr. år")}
            {d.optional_minor > 0 && kpi(formatMoney(d.optional_minor), "pr. måned kan undværes (prioritet 1-2)")}
          </div>
          <div className="row subscription-types" role="group" aria-label="Abonnementer pr. type">
            {d.by_type.map((t) => {
              const on = typeFilter?.length === 1 && typeFilter[0] === t.type;
              return (
                <button key={t.type} aria-pressed={on} onClick={() => table.setFilter("type", on ? null : { values: [t.type] })}>
                  {t.type} ({t.count}) <strong>{formatMoney(t.monthly_minor)}</strong>/md.
                </button>
              );
            })}
          </div>
          <PriceChanges only={new Set(all.map((r) => r.id))} />
        </>
      )}
      <Suggestions />
      {d && all.length === 0 ? (
        <EmptyState
          module="finance"
          text="Få overblik over streaming, musik, lydbøger, cloud, backup og andre digitale abonnementer, og hvad de koster om måneden og om året."
          action="Opret dit første abonnement"
          onAction={() => setCreating(true)}
          disabled={ro}
        />
      ) : (
        <>
          <TableToolbar
            search={text}
            onSearch={setText}
            placeholder="Søg i abonnementer"
            table={table}
            total={all.length}
            shown={rows.length}
            noun="abonnementer"
            actions={
              <NewButton onClick={() => setCreating(true)} disabled={ro}>
                Nyt abonnement
              </NewButton>
            }
          />
          <div className="split">
            <table className="list subscriptions-table" aria-label="Abonnementer">
              <thead>
                <tr>{table.heads()}</tr>
              </thead>
              <tbody>
                <QueryRow query={q} what="Abonnementerne" span={table.span} />
                {rows.map((r) => {
                  const end = deadline(r, today);
                  return (
                    <tr key={r.id} {...rowProps(r.id === selectedId, () => open(r.id))}>
                      <Cells table={table}>
                        <td>
                          {r.name}
                          {r.subscription_plan ? <div className="small muted">{String(r.subscription_plan)}</div> : null}
                        </td>
                        <td>{r.subscription_type}</td>
                        <td>{String(r.person_name ?? "")}</td>
                        <td>{String(r.category_name ?? "")}</td>
                        <td className="num">
                          {r.amount_variable ? "ca. " : ""}
                          {formatMoney(Number(r.amount_minor))}
                        </td>
                        <td>{optionLabel(PERIODS, r.period)}</td>
                        <td className="num">{r.ended ? <StatusBadge kind="missing">Ophørt</StatusBadge> : formatMoney(r.monthly_minor)}</td>
                        <td>{formatDate(r.next_date as string)}</td>
                        <td>
                          {r.last_date && (
                            <>
                              {formatDate(r.last_date)}
                              <div className="small muted">
                                {formatMoney(r.last_minor)} · {formatMoney(r.paid_12m_minor)} på 12 mdr.
                              </div>
                            </>
                          )}
                        </td>
                        <td>
                          {end && (
                            <>
                              {formatDate(end.date)}
                              <div className="small muted">{end.label}</div>
                            </>
                          )}
                        </td>
                        <td>{r.priority != null && <PriorityDots value={Number(r.priority)} label={priority(r.priority)} />}</td>
                      </Cells>
                    </tr>
                  );
                })}
                <NoMatchRow span={table.span} noun="abonnementer" show={all.length > 0 && rows.length === 0} />
              </tbody>
              <tfoot>
                <tr>
                  {table.foot(table.filtering || text ? `I alt pr. måned for de viste (${rows.length})` : "I alt pr. måned", { monthly: <strong>{formatMoney(shownTotal)}</strong> })}
                </tr>
              </tfoot>
            </table>
            {selected && <RecurringPanel key={selected.id} row={selected} subscription onClose={() => open(null)} />}
          </div>
          {d && <BudgetPanel rows={d.budget} noCategory={d.no_category} year={today.slice(0, 4)} />}
        </>
      )}
      {creating && (
        <RecurringDialog
          subscription
          onClose={() => setCreating(false)}
          onSaved={(r) => {
            setCreating(false);
            open(String(r.id));
          }}
        />
      )}
    </div>
  );
}

/** The budget of the categories the subscriptions are in, against what they and the other fixed expenses cost. */
function BudgetPanel({ rows, noCategory, year }: { rows: SubscriptionBudgetRow[]; noCategory: string[]; year: string }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const set = useMutation({
    mutationFn: (r: SubscriptionBudgetRow) => budgetForSubscriptions(session.ctx(), r.category_id),
    onSuccess: async (amount, r) => {
      toast(`Budgettet for ${r.name} er sat til ${formatMoney(amount)} pr. måned.`);
      for (const k of ["budget", "recurring_expense", "dashboard"]) await qc.invalidateQueries({ queryKey: [k] });
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  if (!rows.length && !noCategory.length) return null;
  return (
    <div className="panel">
      <h2>Budget {year}</h2>
      {rows.length > 0 && (
        <table className="list" aria-label="Budget for abonnementer">
          <thead>
            <tr>
              <th>Kategori</th>
              <th className="num">Abonnementer pr. måned</th>
              <th className="num">Alle faste udgifter pr. måned</th>
              <th className="num">Budget denne måned</th>
              <th className="num">Brugt denne måned</th>
              <th>
                <span className="sr-only">Handlinger</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.category_id}>
                <td>{r.name}</td>
                <td className="num">{formatMoney(r.subscriptions_minor)}</td>
                <td className="num">{formatMoney(r.fixed_minor)}</td>
                <td className="num">
                  {r.budget_minor === null ? <span className="muted">Intet budget</span> : formatMoney(r.budget_minor)}
                  {r.budget_from && <div className="small muted">for hele {r.budget_from}</div>}
                </td>
                <td className="num">
                  {formatMoney(r.actual_minor)}
                  {r.budget_minor !== null && r.actual_minor > r.budget_minor && (
                    <div>
                      <StatusBadge kind="overdue">Over budget</StatusBadge>
                    </div>
                  )}
                </td>
                <td>
                  {r.suggested_minor !== null && (
                    <button disabled={session.archive.readOnly || set.isPending} onClick={() => set.mutate(r)}>
                      {r.budget_minor === null ? "Læg i budgettet" : "Hæv budgettet"} ({formatMoney(r.suggested_minor)}/md.)
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {noCategory.length > 0 && <p className="small">Uden kategori og derfor ikke i budgettet: {noCategory.join(", ")}. Vælg en kategori på abonnementet.</p>}
    </div>
  );
}

interface Suggestion {
  key: string;
  name: string;
  source: string;
  type: string;
  amount: string;
  known: boolean;
  add(type: string): Promise<unknown>;
}

/** Fixed expenses that look like a subscription, and repeating payments in the transactions that are not registered. */
function Suggestions() {
  const session = useSession();
  const db = session.archive.db;
  const today = session.env.clock.today();
  const qc = useQueryClient();
  const toast = useToast();
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const registered = useQuery({ queryKey: ["recurring_expense", "subscription-suggestions", today], queryFn: () => subscriptionSuggestions(db, { today }) });
  const found = useQuery({ queryKey: ["recurring_expense", "candidates", today], queryFn: () => detectRecurringCandidates(db, { today }) });
  const types = useQuery({ queryKey: ["lists", "subscription_type"], queryFn: () => textListValues(db, "subscription_type") });
  const values = (types.data ?? []).map((v) => v.value);
  const add = useMutation({
    mutationFn: (v: { s: Suggestion; type: string }) => v.s.add(v.type),
    onSuccess: async (_, { s }) => {
      toast(`${s.name} står nu under Abonnementer.`);
      await qc.invalidateQueries({ queryKey: ["recurring_expense"] });
      await qc.invalidateQueries({ queryKey: ["lists", "subscription_type"] });
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  const per = (p: string) => optionLabel(PERIODS, p).toLocaleLowerCase("da");
  const list: Suggestion[] = [
    ...(registered.data ?? []).map((r) => ({
      key: r.id,
      name: r.name,
      source: "Fast udgift",
      type: r.type,
      amount: `${formatMoney(r.amount_minor)} pr. ${per(r.period)}`,
      known: true,
      add: (type: string) => markAsSubscription(session.ctx(), r.id, type),
    })),
    ...(found.data ?? []).map((c) => {
      const guess = guessSubscriptionType(c.name);
      return {
        key: `${c.account_id}-${c.key}`,
        name: c.name,
        source: `${c.count} posteringer`,
        type: guess && values.includes(guess) ? guess : "Andet",
        amount: `${c.amount_variable ? "ca. " : ""}${formatMoney(c.amount_minor)} pr. ${per(c.period)}`,
        known: guess !== null,
        add: (type: string) => createRecurringFromCandidate(session.ctx(), c, { subscription_type: type }),
      };
    }),
  ].sort((a, b) => Number(b.known) - Number(a.known));
  if (!list.length || !types.data) return null;
  const known = list.filter((s) => s.known).length;
  return (
    <details className="panel" open={known > 0}>
      <summary>
        <StatusBadge kind="missing">Forslag</StatusBadge> {list.length === 1 ? "1 udgift" : `${list.length} udgifter`}, der kan være et abonnement
      </summary>
      <table className="list" aria-label="Forslag til abonnementer">
        <thead>
          <tr>
            <th>Navn</th>
            <th>Fundet som</th>
            <th className="num">Beløb</th>
            <th>Type</th>
            <th>
              <span className="sr-only">Handlinger</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {list.map((s) => {
            const type = chosen[s.key] ?? s.type;
            return (
              <tr key={s.key}>
                <td>{s.name}</td>
                <td className="small">{s.source}</td>
                <td className="num">{s.amount}</td>
                <td>
                  <select aria-label={`Type for ${s.name}`} value={type} onChange={(e) => setChosen((c) => ({ ...c, [s.key]: e.target.value }))}>
                    {(values.includes(type) ? values : [type, ...values]).map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <button disabled={session.archive.readOnly || add.isPending} aria-label={`Tilføj ${s.name} som abonnement`} onClick={() => add.mutate({ s, type })}>
                    Tilføj
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="small muted">Posteringer, der kommer igen med samme tekst, bliver koblet til abonnementet, når du tilføjer det.</p>
    </details>
  );
}
