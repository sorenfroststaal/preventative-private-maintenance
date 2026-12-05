/**
 * Økonomi › Detaljer: opens when a period (a month) is clicked in the timeline on Overblik. Shows the
 * period's expenses and income, which can be switched on and off, grouped by main category and
 * subcategory and as a list. Ticking categories (separately for expenses and income) limits the
 * totals and the list to them. A person filter (also passed from the timeline) limits everything to
 * transactions of the chosen persons or households. All numbers come from
 * `flowBreakdown` in @ppm/core.
 */
import { Fragment, useState, type CSSProperties, type ReactElement } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { addDays, addMonths, flowBreakdown, flowCategoryIds, partiesLabel, timelineAccounts, transactionParties, type FlowCategoryNode, type FlowKind } from "@ppm/core";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { useSession } from "../app/session";
import { Empty, includesText, SearchBox } from "../components/ui";
import { Cells, useColumnTable, type ColumnDef } from "../components/ColumnMenu";
import { PageHeader } from "../components/visual";
import { PartyFilter } from "../components/PartyFilter";
import { formatDate, formatMoney, MONTH_NAMES } from "../lib/format";
import { Loading } from "../components/QueryState";

const KIND_LABEL: Record<FlowKind, string> = { expense: "Udgifter", income: "Indtægter" };
const KIND_ONE: Record<FlowKind, string> = { expense: "Udgift", income: "Indtægt" };
const KIND_COLOR: Record<FlowKind, string> = { expense: "var(--c-food)", income: "var(--c-finance)" };
const KINDS: FlowKind[] = ["expense", "income"];
/** URL parameter with the chosen categories per side ("none" = Uden kategori). */
const CAT_PARAM: Record<FlowKind, string> = { expense: "udgifter", income: "indtaegter" };
const NONE = "none";

function findNode(nodes: FlowCategoryNode[], id: string): FlowCategoryNode | null {
  for (const n of nodes) {
    if ((n.id ?? NONE) === id) return n;
    const hit = findNode(n.children, id);
    if (hit) return hit;
  }
  return null;
}

const monthEnd = (first: string) => addDays(addMonths(first, 1), -1);
const isWholeMonth = (from: string, to: string) => from.endsWith("-01") && to === monthEnd(from);

/** "juni 2026", "2026", "01.06.2026–15.06.2026" or "Alle perioder". */
export function periodLabel(from: string | null, to: string | null): string {
  if (!from && !to) return "Alle perioder";
  if (from && to && isWholeMonth(from, to)) return `${MONTH_NAMES[Number(from.slice(5, 7)) - 1]} ${from.slice(0, 4)}`;
  if (from && to && from.endsWith("-01-01") && to === `${from.slice(0, 4)}-12-31`) return from.slice(0, 4);
  return `${from ? formatDate(from) : "…"}–${to ? formatDate(to) : "…"}`;
}

/** The period before or after: the month next to a whole month, else a period of the same length. */
function shiftPeriod(from: string, to: string, dir: 1 | -1): { from: string; to: string } {
  if (isWholeMonth(from, to)) {
    const f = addMonths(from, dir);
    return { from: f, to: monthEnd(f) };
  }
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
  return { from: addDays(from, dir * days), to: addDays(to, dir * days) };
}


export function FinanceDetail() {
  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const today = session.env.clock.today();
  const all = params.get("alle") === "1";
  const from = params.get("fra") ?? `${today.slice(0, 7)}-01`;
  const to = params.get("til") ?? monthEnd(`${today.slice(0, 7)}-01`);
  const accountIds = (params.get("konti") ?? "").split(",").filter(Boolean);
  const partyIds = (params.get("personer") ?? "").split(",").filter(Boolean);
  const shown = KINDS.filter((k) => (params.get("vis") ?? "expense,income").split(",").includes(k));
  const chosen: Record<FlowKind, string[]> = {
    expense: (params.get(CAT_PARAM.expense) ?? "").split(",").filter(Boolean),
    income: (params.get(CAT_PARAM.income) ?? "").split(",").filter(Boolean),
  };
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [text, setText] = useState("");

  const data = useQuery({
    queryKey: ["bank_transaction", "breakdown", all ? null : from, all ? null : to, accountIds, partyIds],
    queryFn: () => flowBreakdown(session.archive.db, all ? { accountIds, partyIds } : { from, to, accountIds, partyIds }),
  });
  const parties = useQuery({ queryKey: ["bank_transaction", "parties"], queryFn: () => transactionParties(session.archive.db) });
  const personsOf = (id: string) => partiesLabel(parties.data?.get(id));
  const accounts = useQuery({ queryKey: ["account", "timeline"], queryFn: () => timelineAccounts(session.archive.db), enabled: accountIds.length > 0 });

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };
  const toggleCategory = (kind: FlowKind, id: string) => {
    const list = chosen[kind].includes(id) ? chosen[kind].filter((x) => x !== id) : [...chosen[kind], id];
    set({ [CAT_PARAM[kind]]: list.length ? list.join(",") : null });
  };
  const toggleKind = (k: FlowKind) => {
    const next = shown.includes(k) ? shown.filter((x) => x !== k) : KINDS.filter((x) => x === k || shown.includes(x));
    set({ vis: next.join(",") });
  };
  const goBack = () => {
    // The first location of the app has the key "default": without a page before this one, go to Overblik.
    if (location.key !== "default") navigate(-1);
    else navigate("/");
  };

  const b = data.data;
  // Chosen categories per side, each with its subcategories; an empty choice means every category.
  const allowed = Object.fromEntries(
    KINDS.map((k) => {
      if (!b || !chosen[k].length) return [k, null];
      const ids = new Set<string>();
      for (const id of chosen[k]) {
        const n = findNode(b[k].categories, id);
        if (n) for (const x of flowCategoryIds(n)) ids.add(x ?? NONE);
        else ids.add(id);
      }
      return [k, ids];
    }),
  ) as Record<FlowKind, Set<string> | null>;
  const inChoice = (t: { kind: FlowKind; category_id: string | null }) => shown.includes(t.kind) && (!allowed[t.kind] || allowed[t.kind]!.has(t.category_id ?? NONE));
  const counted = (b?.transactions ?? []).filter(inChoice);
  const side = (k: FlowKind) => {
    const list = counted.filter((t) => t.kind === k);
    return { total: list.reduce((a, t) => a + t.value_minor, 0), count: list.length };
  };
  const exp = side("expense");
  const inc = side("income");
  type Tx = (typeof counted)[number];
  // Sort and filter in every column header, as in all tables (Excel-style).
  const txColumns: ColumnDef<Tx>[] = [
    { key: "date", label: "Dato", type: "date", text: (t) => formatDate(t.booking_date), value: (t) => t.booking_date },
    { key: "text", label: "Tekst", text: (t) => t.text },
    { key: "account", label: "Konto", text: (t) => t.account_name ?? "" },
    { key: "category", label: "Kategori", text: (t) => t.category_path ?? "" },
    { key: "persons", label: "Personer", text: (t) => personsOf(t.id) },
    { key: "kind", label: "Type", text: (t) => KIND_ONE[t.kind] },
    { key: "amount", label: "Beløb", type: "number", num: true, text: (t) => formatMoney(t.amount_minor), value: (t) => t.amount_minor },
  ];
  const table = useColumnTable(
    counted.filter((t) => !text || includesText(t as unknown as Record<string, unknown>, ["text", "note", "category_path", "account_name"], text)),
    txColumns,
    { id: "finance_detail_transactions", sort: { key: "date", dir: -1 } },
  );
  const rows = table.rows;
  const listSum = rows.reduce((a, t) => a + t.amount_minor, 0);
  const net = inc.total - exp.total;
  const anyChosen = chosen.expense.length > 0 || chosen.income.length > 0;
  const label = all ? "Alle perioder" : periodLabel(from, to);

  const toggleOpen = (key: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  const categoryRows = (kind: FlowKind, nodes: FlowCategoryNode[], total: number, depth: number, parentKey: string): ReactElement[] =>
    nodes.map((n) => {
      const key = `${parentKey}/${n.id ?? "none"}`;
      const expanded = open.has(key);
      const id = n.id ?? NONE;
      const picked = chosen[kind].includes(id);
      // A subcategory of a chosen category is included too.
      const viaParent = !picked && !!allowed[kind]?.has(id);
      const share = total > 0 ? Math.max(0, Math.min(100, (n.total_minor / total) * 100)) : 0;
      return (
        <Fragment key={key}>
          <tr className={`fd-cat depth-${Math.min(depth, 3)}${picked || viaParent ? " selected" : ""}`}>
            <td>
              <span className="fd-cat-cell">
              <span className="fd-indent" style={{ width: `${depth * 1.2}rem` }} />
              <input type="checkbox" className="fd-check" checked={picked || viaParent} disabled={viaParent} onChange={() => toggleCategory(kind, id)} aria-label={`Vis kun ${n.name}`} title={viaParent ? "Med, fordi overkategorien er valgt" : "Vælg kategorien"} />
              {n.children.length > 0 ? (
                <button type="button" className="fd-expand" aria-expanded={expanded} aria-label={`${expanded ? "Skjul" : "Vis"} underkategorier til ${n.name}`} title={expanded ? "Skjul underkategorier" : "Vis underkategorier"} onClick={() => toggleOpen(key)}>
                  {expanded ? "−" : "+"}
                </button>
              ) : (
                <span className="fd-expand-space" />
              )}
              <span className="fd-cat-name">{n.name}</span>
              </span>
            </td>
            <td className="fd-share" aria-label={`${share.toFixed(0)} %`}>
              <span className="fd-bar" style={{ width: `${(share * 0.045).toFixed(2)}rem`, background: KIND_COLOR[kind] }} />
              <span className="small muted">{share.toFixed(0)} %</span>
            </td>
            <td className="num">{n.count}</td>
            <td className="num">{formatMoney(n.total_minor)}</td>
          </tr>
          {expanded && categoryRows(kind, n.children, total, depth + 1, key)}
        </Fragment>
      );
    });

  return (
    <section className="finance-detail">
      <PageHeader module="finance" title={`Udgifter og indtægter · ${label}`}>
        <button type="button" onClick={goBack}>
          <ArrowLeft size={16} aria-hidden="true" /> Tilbage
        </button>
      </PageHeader>

      <div className="row filters">
        <div className="kind-chips" role="group" aria-label="Vis">
          {KINDS.map((k) => (
            <button key={k} type="button" className="kind-chip" aria-pressed={shown.includes(k)} onClick={() => toggleKind(k)} style={{ ["--kc" as string]: KIND_COLOR[k] } as CSSProperties}>
              <span className="dot" aria-hidden="true" />
              {KIND_LABEL[k]}
            </button>
          ))}
        </div>
        {!all && (
          <>
            <button type="button" className="icon-button" aria-label="Forrige periode" title="Forrige periode" onClick={() => set({ fra: shiftPeriod(from, to, -1).from, til: shiftPeriod(from, to, -1).to })}>
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <label className="inline-label">
              Fra
              <input type="date" value={from} max={to} onChange={(e) => e.target.value && set({ fra: e.target.value })} />
            </label>
            <label className="inline-label">
              Til
              <input type="date" value={to} min={from} onChange={(e) => e.target.value && set({ til: e.target.value })} />
            </label>
            <button type="button" className="icon-button" aria-label="Næste periode" title="Næste periode" onClick={() => set({ fra: shiftPeriod(from, to, 1).from, til: shiftPeriod(from, to, 1).to })}>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </>
        )}
        <label className="inline">
          <input type="checkbox" checked={all} onChange={(e) => set({ alle: e.target.checked ? "1" : null })} /> Alle perioder
        </label>
        <PartyFilter value={partyIds} onChange={(ids) => set({ personer: ids.length ? ids.join(",") : null })} />
        {accountIds.length > 0 && (
          <span className="small">
            Kun {(accounts.data ?? []).filter((a) => accountIds.includes(a.id)).map((a) => a.name).join(", ") || "valgte konti"}{" "}
            <button type="button" className="link" onClick={() => set({ konti: null })}>
              Alle konti
            </button>
          </span>
        )}
      </div>

      {b && (
        <div className="kpis">
          {shown.includes("expense") && (
            <div className="kpi kpi-static" style={{ ["--mc" as string]: KIND_COLOR.expense } as CSSProperties}>
              <div>
                <div className="kpi-n">{formatMoney(exp.total)}</div>
                <div className="kpi-label">
                  Udgifter{chosen.expense.length ? " (valgte kategorier)" : ""} · {exp.count} posteringer
                </div>
              </div>
            </div>
          )}
          {shown.includes("income") && (
            <div className="kpi kpi-static" style={{ ["--mc" as string]: KIND_COLOR.income } as CSSProperties}>
              <div>
                <div className="kpi-n">{formatMoney(inc.total)}</div>
                <div className="kpi-label">
                  Indtægter{chosen.income.length ? " (valgte kategorier)" : ""} · {inc.count} posteringer
                </div>
              </div>
            </div>
          )}
          {shown.length === 2 && (
            <div className="kpi kpi-static" style={{ ["--mc" as string]: "var(--c-overview)" } as CSSProperties}>
              <div>
                <div className={`kpi-n${net < 0 ? " danger" : ""}`}>{formatMoney(net)}</div>
                <div className="kpi-label">Netto ({net >= 0 ? "overskud" : "underskud"})</div>
              </div>
            </div>
          )}
        </div>
      )}

      {shown.length === 0 && <Empty>Vælg Udgifter eller Indtægter for at se posteringerne.</Empty>}

      {b && shown.length > 0 && (
        <>
          <div className="fd-cats">
            {shown.map((k) => (
              <div className="panel" key={k}>
                <h2>{KIND_LABEL[k]} pr. kategori</h2>
                <p className="small muted">
                  {chosen[k].length ? (
                    <>
                      Viser kun de valgte kategorier.{" "}
                      <button type="button" className="link" onClick={() => set({ [CAT_PARAM[k]]: null })}>
                        Vis alle {KIND_LABEL[k].toLowerCase()}
                      </button>
                    </>
                  ) : (
                    "Sæt flueben ved en eller flere kategorier for kun at se dem."
                  )}
                </p>
                {b[k].categories.length === 0 ? (
                  <p className="small muted">Ingen {KIND_LABEL[k].toLowerCase()} i perioden.</p>
                ) : (
                  <table className="list fd-cat-table" aria-label={`${KIND_LABEL[k]} pr. kategori`}>
                    <thead>
                      <tr>
                        <th>Kategori</th>
                        <th>Andel</th>
                        <th className="num">Antal</th>
                        <th className="num">Beløb</th>
                      </tr>
                    </thead>
                    <tbody>{categoryRows(k, b[k].categories, b[k].total_minor, 0, k)}</tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={2}>I alt</td>
                        <td className="num">{b[k].count}</td>
                        <td className="num">{formatMoney(b[k].total_minor)}</td>
                      </tr>
                    </tfoot>
                  </table>
                )}
              </div>
            ))}
          </div>

          <div className="panel">
            <h2>Posteringer</h2>
            <div className="row filters">
              <SearchBox value={text} onChange={setText} placeholder="Søg i tekst, note, kategori og konto" />
              {anyChosen && (
                <span className="small">
                  Kun valgte kategorier{" "}
                  <button type="button" className="link" onClick={() => set({ [CAT_PARAM.expense]: null, [CAT_PARAM.income]: null })}>
                    Nulstil kategorier
                  </button>
                </span>
              )}
            </div>
            <table className="list" aria-label="Posteringer i perioden">
              <thead>
                <tr>
                  {table.heads()}
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => (
                  <tr key={t.id}>
                    <Cells table={table}>
                      <td>{formatDate(t.booking_date)}</td>
                      <td>
                        {t.text}
                        {t.note ? <div className="small muted tx-note">{t.note}</div> : null}
                      </td>
                      <td>{t.account_name}</td>
                      <td>{t.category_path ?? <span className="muted">Uden kategori</span>}</td>
                      <td className="small">{personsOf(t.id)}</td>
                      <td>
                        <span className={`tx-type ${t.kind}`}>{KIND_ONE[t.kind]}</span>
                      </td>
                      <td className={`num ${t.amount_minor < 0 ? "" : "positive"}`}>{formatMoney(t.amount_minor)}</td>
                    </Cells>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={table.span} className="muted">
                      Ingen posteringer passer til valget.
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr>
                  {table.foot(`I alt (${rows.length})`, { amount: formatMoney(listSum) })}
                </tr>
              </tfoot>
            </table>
            {b.transfers > 0 && <p className="small muted">{b.transfers} overførsler mellem egne konti er ikke talt med. Se dem under Økonomi › Posteringer.</p>}
          </div>
        </>
      )}
      {!b && <Loading />}
    </section>
  );
}
