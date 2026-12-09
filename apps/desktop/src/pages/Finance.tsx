import { useEffect, useState } from "react";
import { PersonPicker } from "../components/PersonPicker";
import { HouseholdPicker } from "../components/HouseholdPicker";
import { PartyFilter } from "../components/PartyFilter";
import { Link, useSearchParams } from "react-router-dom";
import { DocumentsTab } from "../components/DetailTabs";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  acceptCategorySuggestions,
  partiesLabel,
  counterpartyOf,
  counterpartyOptions,
  setTransactionCounterparty,
  type CounterpartyRole,
  setTransactionItem,
  setTransactionParties,
  transactionItemOptions,
  transactionItems,
  type TransactionItemType,
  transactionParties,
  type TransactionParties,
  personLinks,
  setPersonLinks,
  BANK_PRESETS,
  detectBankPreset,
  resolvePreset,
  type BankPreset,
  archiveEntity,
  suggestCategories,
  type CategorySuggestion,
  LOAN_KINDS,
  loanSummary,
  budgetFromRecurring,
  afterDeduction,
  interestOverview,
  INTEREST_DEDUCTION_KEY,
  listPaymentChannels,
  PAYMENT_KINDS,
  type PaymentChannelRow,
  datePeriods,
  fixedCostsWithLoans,
  setBudgetMonthly,
  budgetVsActual,
  categoryTrends,
  categoryPathMap,
  foodHistory,
  monthlyFlow,
  RECURRING_PRIORITY,
  setFoodBudget,
  transactionYearStats,
  parseDanishAmount,
  commitBankImport,
  createEntity,
  decodeBankFile,
  detectSparkron,
  getSetting,
  listEntities,
  listTransactions,
  parseCsv,
  parseGeneric,
  parseSparkron,
  previewBankImport,
  PROFILES_KEY,
  recurringLoanOverlaps,
  setSetting,
  setTransactionCategory,
  setTransactionsCategory,
  setTransactionNote,
  getTransactionLimit,
  reconcilePeriod,
  reconciledMonths,
  unreconcilePeriod,
  type ReconciledMonthStatus,
  suggestPattern,
  ValidationError,
  type GenericProfile,
  type ImportPreview,
  type ParseResult,
  type Row,
} from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { pickFiles } from "../platform/tauri";
import { EntityForm, RefSelect } from "../components/EntityForm";
import { Empty, includesText, Modal, rowProps, SearchBox, Tabs } from "../components/ui";
import { SelectionBar, useRowSelection } from "../components/Selection";
import { Cells, useColumnTable, type ColumnDef } from "../components/ColumnMenu";
import { formatDate, formatMoney, MONTH_NAMES } from "../lib/format";
import { optionLabel, PERIODS } from "../lib/entityFields";
import { useToast } from "../layout/Shell";
import { IconButton, PageHeader, PriorityDots, StatusBadge, NewButton } from "../components/visual";
import { HBar, MultiLineChart, Sparkline, monthShort } from "../components/charts";
import { ArchiveButton } from "../components/ArchiveButton";
import { DetailPanel } from "../components/DetailPanel";
import { TableToolbar } from "../components/TableToolbar";
import { Archive } from "lucide-react";
import { Pensions, Testaments } from "./FinancePension";
import { askConfirm } from "../components/Confirm";
import { BusyIndicator, nextPaint, QueryRow } from "../components/QueryState";
import { useModuleOn } from "../lib/moduleSwitches";
import { ALL_LABEL, CHOOSE_LABEL, NONE_LABEL } from "../lib/choices";

export function Finance() {
  const [params, setParams] = useSearchParams();
  return (
    <section>
      <PageHeader module="finance" />
      <Tabs
        active={params.get("tab") ?? "overview"}
        onChange={(id) => setParams({ tab: id })}
        tabs={[
          { id: "overview", label: "Overblik", content: () => <FinanceOverview /> },
          { id: "tx", label: "Posteringer", content: () => <Transactions /> },
          { id: "import", label: "Importér kontoudtog", content: () => <ImportWizard /> },
          { id: "budget", label: "Budget", content: () => <Budget /> },
          { id: "recurring", label: "Faste udgifter", content: () => <Recurring /> },
          { id: "loans", label: "Lån", content: () => <Loans /> },
          { id: "pension", label: "Pension", content: () => <Pensions /> },
          { id: "testament", label: "Testamente", content: () => <Testaments /> },
          { id: "accounts", label: "Konti", content: () => <Accounts /> },
        ]}
      />
    </section>
  );
}

function useCategories() {
  const { archive } = useSession();
  return useQuery({ queryKey: ["category", "all"], queryFn: () => listEntities(archive.db, "category", { orderBy: "name" }) });
}

const TX_TYPE_LABEL = { expense: "Udgift", income: "Indtægt", transfer: "Overførsel" } as const;

/**
 * Category choices for a transaction: expense categories first for money out, income categories first
 * for money in, then transfers, then the rest (a refund can belong to an expense category).
 */
/** The "– ingen –" choice in the bulk category picker (the empty value means nothing picked yet). */
const NO_CATEGORY = "__none";

function CategoryOptions({ options, negative }: { options: { id: string; kind: string; label: string }[]; negative: boolean }) {
  const main = negative ? "expense" : "income";
  const group = (kinds: string[]) => options.filter((o) => kinds.includes(o.kind));
  const opts = (list: typeof options) =>
    list.map((o) => (
      <option key={o.id} value={o.id}>
        {o.label}
      </option>
    ));
  return (
    <>
      <optgroup label={negative ? "Udgifter" : "Indtægter"}>{opts(group([main]))}</optgroup>
      {group(["transfer"]).length > 0 && <optgroup label="Overførsler">{opts(group(["transfer"]))}</optgroup>}
      <optgroup label={negative ? "Andre (indtægter)" : "Andre (udgifter, fx refusion)"}>{opts(group([negative ? "income" : "expense"]))}</optgroup>
    </>
  );
}

function Transactions() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState("");
  const [onlyUncat, setOnlyUncat] = useState(false);
  const periods = datePeriods(session.env.clock.today());
  const [period, setPeriod] = useState<{ from: string; to: string }>({ from: periods[0]!.from!, to: periods[0]!.to! });
  const presetId = periods.find((p) => (p.from ?? "") === period.from && (p.to ?? "") === period.to)?.id ?? "custom";
  const [learn, setLearn] = useState<{ tx: Row; categoryId: string; pattern: string } | null>(null);
  /** A category picked on one row while several rows are chosen: change only that row, or all chosen? */
  const [askMany, setAskMany] = useState<{ tx: Row; categoryId: string | null; ids: string[]; pattern: string; rule: boolean } | null>(null);
  const [linkTx, setLinkTx] = useState<Row | null>(null);
  const [noteTx, setNoteTx] = useState<Row | null>(null);
  const [partyTx, setPartyTx] = useState<Row | null>(null);
  const [itemTx, setItemTx] = useState<Row | null>(null);
  const [counterTx, setCounterTx] = useState<{ tx: Row; role: CounterpartyRole } | null>(null);
  const [parties, setParties] = useState<string[]>([]);
  const cats = useCategories();
  const from = period.from || undefined;
  const to = period.to || undefined;
  /** The most transactions the list fetches, set under Indstillinger (null = no limit). */
  const limitQ = useQuery({ queryKey: ["setting", "finance.transaction_limit"], queryFn: () => getTransactionLimit(session.archive.db) });
  const limit = limitQ.data;
  /** Reconciled months in the period (wish 09.12.2026): shown as frozen totals instead of every transaction. */
  const reconQ = useQuery({ queryKey: ["bank_transaction", "reconciled", from ?? "", to ?? ""], queryFn: () => reconciledMonths(session.archive.db, { from, to }) });
  const [showReconciledRows, setShowReconciledRows] = useState<boolean | null>(null);
  // With no limit the real transactions are cheap enough, so they replace the totals by default.
  const expandReconciled = showReconciledRows ?? limit === null;
  const useTotals = !expandReconciled && !text && !onlyUncat && parties.length === 0;
  const totalsMonths = useTotals ? (reconQ.data ?? []) : [];
  const excludeMonths = totalsMonths.map((m) => m.month);
  const list = useQuery({
    queryKey: ["bank_transaction", text, onlyUncat, from ?? "", to ?? "", parties, limit ?? "all", excludeMonths],
    queryFn: () => listTransactions(session.archive.db, { text: text || undefined, uncategorized: onlyUncat, from, to, parties, limit: limit ?? null, excludeMonths }),
    enabled: limitQ.isSuccess && reconQ.isSuccess,
  });
  const capped = limit != null && (list.data?.length ?? 0) >= limit;
  const partiesQ = useQuery({ queryKey: ["bank_transaction", "parties"], queryFn: () => transactionParties(session.archive.db) });
  const itemsQ = useQuery({ queryKey: ["bank_transaction", "items"], queryFn: () => transactionItems(session.archive.db) });
  const partiesOf = (t: Row) => partiesQ.data?.get(String(t.id));
  const itemLabel = (t: Row) => (itemsQ.data?.get(String(t.id)) ?? []).map((i) => i.label).join(", ");
  const setCat = useMutation({
    mutationFn: (v: { id: string; categoryId: string | null; learnPattern?: string }) =>
      setTransactionCategory(session.ctx(), v.id, v.categoryId, { learnPattern: v.learnPattern }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["bank_transaction"] });
      await qc.invalidateQueries({ queryKey: ["dashboard"] });
      await qc.invalidateQueries({ queryKey: ["budget"] });
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  const setCats = useMutation({
    mutationFn: (v: { ids: string[]; categoryId: string | null; learnPattern?: string }) =>
      setTransactionsCategory(session.ctx(), v.ids, v.categoryId, { learnPattern: v.learnPattern }),
    onSuccess: async (n, v) => {
      await qc.invalidateQueries({ queryKey: ["bank_transaction"] });
      await qc.invalidateQueries({ queryKey: ["dashboard"] });
      await qc.invalidateQueries({ queryKey: ["budget"] });
      toast(v.categoryId ? `Kategorien er sat på ${n} posteringer` : `Kategorien er fjernet fra ${n} posteringer`);
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  const catById = new Map((cats.data ?? []).map((c) => [String(c.id), c]));
  const catPaths = categoryPathMap((cats.data ?? []).map((c) => ({ id: String(c.id), name: String(c.name), parent_id: c.parent_id ? String(c.parent_id) : null })));
  const catLabel = (id: unknown) => (id ? (catPaths.get(String(id)) ?? null) : null);
  /** Udgift/Indtægt/Overførsel: the category's kind, or the sign when there is no category. */
  const typeOf = (t: Row): "expense" | "income" | "transfer" => {
    const c = t.category_id ? catById.get(String(t.category_id)) : undefined;
    if (c) return String(c.kind) as "expense" | "income" | "transfer";
    return Number(t.amount_minor) < 0 ? "expense" : "income";
  };
  const catOptions = [...(cats.data ?? [])].map((c) => ({ id: String(c.id), kind: String(c.kind), label: catLabel(c.id)! })).sort((x, y) => x.label.localeCompare(y.label, "da"));
  // Sort and filter in every column header, the same way as in all other tables (Excel-style).
  const txColumns: ColumnDef<Row>[] = [
    { key: "date", label: "Dato", type: "date", text: (t) => formatDate(t.booking_date as string), value: (t) => String(t.booking_date) },
    { key: "text", label: "Tekst", text: (t) => String(t.text ?? "") },
    { key: "account", label: "Konto", text: (t) => String(t.account_name ?? "") },
    { key: "type", label: "Type", text: (t) => TX_TYPE_LABEL[typeOf(t)] },
    { key: "amount", label: "Beløb", type: "number", num: true, text: (t) => formatMoney(t.amount_minor as number), value: (t) => Number(t.amount_minor) },
    { key: "category", label: "Kategori", text: (t) => catLabel(t.category_id) ?? "" },
    // Debtor (payer) and creditor (payee): a company or a person (migration 0026).
    { key: "debtor", label: "Debitor", text: (t) => String(t.debtor_name ?? "") },
    { key: "creditor", label: "Kreditor", text: (t) => String(t.creditor_name ?? "") },
    {
      key: "persons",
      label: "Personer",
      text: (t) => partiesLabel(partiesOf(t)),
      group: (t) => {
        const p = partiesOf(t);
        return p ? [...(p.household ? [p.household.name] : []), ...p.persons.map((x) => x.name)] : [];
      },
    },
    { key: "item", label: "Komponent", text: (t) => itemLabel(t), group: (t) => (itemsQ.data?.get(String(t.id)) ?? []).map((i) => i.label) },
  ];
  const table = useColumnTable(list.data ?? [], txColumns, { id: "transactions", sort: { key: "date", dir: -1 } });
  const rows = table.rows;
  const sum = rows.reduce((a, t) => a + Number(t.amount_minor), 0);
  const income = rows.filter((t) => typeOf(t) === "income").reduce((a, t) => a + Number(t.amount_minor), 0);
  const expense = rows.filter((t) => typeOf(t) === "expense").reduce((a, t) => a + Number(t.amount_minor), 0);
  const filtering = Boolean(table.filtering || parties.length);
  const choose = useRowSelection(rows.map((t) => ({ id: String(t.id), name: String(t.text ?? "") })));
  /** A category picked in a row's dropdown: with other rows chosen, ask whether to change only this one. */
  const pickCategory = (t: Row, categoryId: string | null) => {
    const ids = [...new Set([...choose.ids, String(t.id)])];
    if (ids.length > 1) setAskMany({ tx: t, categoryId, ids, pattern: suggestPattern(String(t.text)), rule: false });
    else if (categoryId) setLearn({ tx: t, categoryId, pattern: suggestPattern(String(t.text)) });
    else setCat.mutate({ id: String(t.id), categoryId: null });
  };

  return (
    <div>
      <CategorySuggestions />
      <div className="row filters">
        <SearchBox value={text} onChange={setText} placeholder="Søg i posteringstekst og noter" />
        <label className="inline-label">
          Periode
          <select
            value={presetId}
            onChange={(e) => {
              const p = periods.find((x) => x.id === e.target.value);
              if (p) setPeriod({ from: p.from ?? "", to: p.to ?? "" });
            }}
          >
            {periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
            {presetId === "custom" && <option value="custom">Valgfri periode</option>}
          </select>
        </label>
        <label className="inline-label">
          Fra
          <input type="date" value={period.from} max={period.to || undefined} onChange={(e) => setPeriod((p) => ({ ...p, from: e.target.value }))} />
        </label>
        <label className="inline-label">
          Til
          <input type="date" value={period.to} min={period.from || undefined} onChange={(e) => setPeriod((p) => ({ ...p, to: e.target.value }))} />
        </label>
        <PartyFilter value={parties} onChange={setParties} />
        <label className="inline">
          <input type="checkbox" checked={onlyUncat} onChange={(e) => setOnlyUncat(e.target.checked)} /> Kun uden kategori
        </label>
        {filtering && (
          <button
            className="link"
            onClick={() => {
              table.clearFilters();
              setParties([]);
            }}
          >
            Nulstil filtre
          </button>
        )}
      </div>
      <Reconciliation
        months={totalsMonths}
        anyReconciled={(reconQ.data ?? []).length > 0}
        showRows={expandReconciled}
        onShowRows={setShowReconciledRows}
        filtered={Boolean(text || onlyUncat || parties.length)}
      />
      <SelectionBar count={choose.ids.length} noun="posteringer" onClear={choose.clear}>
        <label className="inline-label">
          Sæt kategori
          <select
            aria-label="Sæt kategori på valgte"
            value=""
            disabled={session.archive.readOnly || setCats.isPending}
            onChange={(e) => {
              if (e.target.value) setCats.mutate({ ids: choose.ids, categoryId: e.target.value === NO_CATEGORY ? null : e.target.value });
            }}
          >
            <option value="">Vælg…</option>
            <option value={NO_CATEGORY}>{NONE_LABEL}</option>
            <CategoryOptions options={catOptions} negative={rows.filter((t) => choose.isChosen(String(t.id))).every((t) => Number(t.amount_minor) < 0)} />
          </select>
        </label>
      </SelectionBar>
      <table className="list" aria-label="Posteringer">
        <thead>
          <tr>
            {choose.head()}
            {table.heads()}
            <th />
          </tr>
        </thead>
        <tbody>
          <QueryRow query={list} what="Posteringerne" span={table.span + 1} />
          {rows.map((t) => (
            <tr key={String(t.id)} className={choose.rowClass(String(t.id), false) || undefined} {...choose.rowChoose(String(t.id))}>
              {choose.cell(String(t.id), String(t.text ?? ""))}
              <Cells table={table}>
                <td>{formatDate(t.booking_date as string)}</td>
                <td>
                  {String(t.text)}
                  {t.note ? <div className="small muted tx-note">{String(t.note)}</div> : null}
                </td>
                <td className="small">{String(t.account_name ?? "")}</td>
                <td>
                  <span className={`tx-type ${typeOf(t)}`}>{TX_TYPE_LABEL[typeOf(t)]}</span>
                </td>
                <td className={`num ${Number(t.amount_minor) < 0 ? "" : "positive"}`}>{formatMoney(t.amount_minor as number)}</td>
                <td>
                  <select
                    aria-label={`Kategori for ${t.text}`}
                    value={String(t.category_id ?? "")}
                    disabled={session.archive.readOnly}
                    onChange={(e) => pickCategory(t, e.target.value || null)}
                  >
                    <option value="">{NONE_LABEL}</option>
                    <CategoryOptions options={catOptions} negative={Number(t.amount_minor) < 0} />
                  </select>
                  {t.category_source === "rule" && <span className="small muted"> (regel)</span>}
                </td>
                {(["debtor", "creditor"] as const).map((role) => (
                  <td key={role}>
                    <button
                      className={`link tx-cell${t[`${role}_name`] ? "" : " muted"}`}
                      aria-label={`${COUNTERPARTY_LABEL[role]} for ${t.text}`}
                      disabled={session.archive.readOnly}
                      onClick={() => setCounterTx({ tx: t, role })}
                    >
                      {t[`${role}_name`] ? String(t[`${role}_name`]) : "– ingen –"}
                    </button>
                  </td>
                ))}
                <td>
                  <PartiesCell parties={partiesOf(t)} text={String(t.text)} readOnly={session.archive.readOnly} onEdit={() => setPartyTx(t)} />
                </td>
                <td>
                  <button
                    className={`link tx-cell${itemLabel(t) ? "" : " muted"}`}
                    aria-label={`Komponent for ${t.text}`}
                    disabled={session.archive.readOnly}
                    onClick={() => setItemTx(t)}
                  >
                    {itemLabel(t) || "– ingen –"}
                  </button>
                </td>
              </Cells>
              <td>
                <button className="link" onClick={() => setLinkTx(t)}>
                  Kobl
                </button>{" "}
                <button
                  className="link"
                  aria-label={`${t.note ? "Rediger note" : "Tilføj note"} for ${t.text}`}
                  onClick={() => setNoteTx(t)}
                  disabled={session.archive.readOnly}
                  title={session.archive.readOnly ? "Arkivet er skrivebeskyttet" : undefined}
                >
                  Note
                </button>
              </td>
            </tr>
          ))}
          {list.data && rows.length === 0 && (
            <tr>
              <td colSpan={table.span + 2} className="muted">
                {list.data.length === 0 ? "Ingen posteringer i perioden. Importér et kontoudtog, eller vælg en anden periode." : "Ingen posteringer passer til filtrene."}
              </td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr>
            <td />
            {table.foot(
              <>
                I alt ({rows.length})
                {(income !== 0 || expense !== 0) && (
                  <span className="small muted">
                    {" "}
                    · indtægter {formatMoney(income)} · udgifter {formatMoney(expense)}
                  </span>
                )}
              </>,
              { amount: formatMoney(sum) },
            )}
            <td />
          </tr>
        </tfoot>
      </table>
      {capped && (
        <p className="small muted">
          Viser kun de seneste {limit.toLocaleString("da-DK")} posteringer. Vælg en kortere periode, eller hæv loftet under{" "}
          <Link to="/indstillinger?tab=moduler">Indstillinger › Moduler og udseende</Link>.
        </p>
      )}
      {learn && (
        <Modal title="Kategori" onClose={() => setLearn(null)}>
          <p>
            Sæt kategori for <strong>{String(learn.tx.text)}</strong>.
          </p>
          <label>
            Brug altid for tekster der indeholder…
            <input value={learn.pattern} onChange={(e) => setLearn({ ...learn, pattern: e.target.value })} />
          </label>
          <div className="row">
            <button
              className="primary"
              onClick={() => {
                setCat.mutate({ id: String(learn.tx.id), categoryId: learn.categoryId, learnPattern: learn.pattern });
                setLearn(null);
              }}
              disabled={!learn.pattern.trim()}
            >
              Gem og lav regel
            </button>
            <button
              onClick={() => {
                setCat.mutate({ id: String(learn.tx.id), categoryId: learn.categoryId });
                setLearn(null);
              }}
            >
              Kun denne postering
            </button>
          </div>
        </Modal>
      )}
      {askMany && (
        <Modal title="Skift kategori" onClose={() => setAskMany(null)}>
          <p>
            Du har {askMany.ids.length} posteringer valgt.{" "}
            {askMany.categoryId ? (
              <>
                Skal <strong>{catLabel(askMany.categoryId)}</strong> sættes på kun <strong>{String(askMany.tx.text)}</strong> eller på alle {askMany.ids.length} valgte posteringer?
              </>
            ) : (
              <>
                Skal kategorien fjernes fra kun <strong>{String(askMany.tx.text)}</strong> eller fra alle {askMany.ids.length} valgte posteringer?
              </>
            )}
          </p>
          {askMany.categoryId && (
            <>
              <label className="inline">
                <input type="checkbox" checked={askMany.rule} onChange={(e) => setAskMany({ ...askMany, rule: e.target.checked })} /> Lav også en regel
              </label>
              {askMany.rule && (
                <label>
                  Brug altid for tekster der indeholder…
                  <input value={askMany.pattern} onChange={(e) => setAskMany({ ...askMany, pattern: e.target.value })} />
                </label>
              )}
            </>
          )}
          <div className="row">
            <button
              className="primary"
              disabled={askMany.rule && !askMany.pattern.trim()}
              onClick={() => {
                setCats.mutate({ ids: askMany.ids, categoryId: askMany.categoryId, learnPattern: askMany.rule ? askMany.pattern : undefined });
                setAskMany(null);
              }}
            >
              Alle {askMany.ids.length} valgte
            </button>
            <button
              disabled={askMany.rule && !askMany.pattern.trim()}
              onClick={() => {
                setCat.mutate({ id: String(askMany.tx.id), categoryId: askMany.categoryId, learnPattern: askMany.rule ? askMany.pattern : undefined });
                setAskMany(null);
              }}
            >
              Kun denne postering
            </button>
            <button className="link" onClick={() => setAskMany(null)}>
              Annuller
            </button>
          </div>
        </Modal>
      )}
      {linkTx && <LinkTransaction tx={linkTx} onClose={() => setLinkTx(null)} />}
      {noteTx && <TransactionNote tx={noteTx} onClose={() => setNoteTx(null)} />}
      {partyTx && <TransactionPartiesDialog tx={partyTx} current={partiesOf(partyTx)} onClose={() => setPartyTx(null)} />}
      {counterTx && <CounterpartyDialog tx={counterTx.tx} role={counterTx.role} onClose={() => setCounterTx(null)} />}
      {itemTx && <TransactionItemDialog tx={itemTx} current={itemKey(itemsQ.data?.get(String(itemTx.id))?.[0])} onClose={() => setItemTx(null)} />}
    </div>
  );
}

/** Persons and household of a transaction as small chips, or "– ingen –"; a click opens the dialog. */
const monthName = (m: string) => {
  const [y, mm] = m.split("-");
  return `${MONTH_NAMES[Number(mm) - 1]} ${y}`;
};

/**
 * Afstemning (wish 09.12.2026): reconcile a month or a year, and show reconciled months as totals
 * per category and per debtor/creditor. Their transactions are left out of the list, so the list
 * limit only counts open months.
 */
function Reconciliation({ months, anyReconciled, showRows, onShowRows, filtered }: { months: ReconciledMonthStatus[]; anyReconciled: boolean; showRows: boolean; onShowRows(v: boolean): void; filtered: boolean }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const ro = session.archive.readOnly;
  const lastMonth = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1);
  const [month, setMonth] = useState(`${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, "0")}`);
  const [year, setYear] = useState(String(new Date().getFullYear() - 1));
  const [open, setOpen] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: async (v: { period: string; undo?: boolean }) => (v.undo ? unreconcilePeriod(session.ctx(), v.period) : reconcilePeriod(session.ctx(), v.period)),
    onSuccess: async (done, v) => {
      await qc.invalidateQueries({ queryKey: ["bank_transaction"] });
      await qc.invalidateQueries({ queryKey: ["setting"] });
      if (!done.length) toast(v.undo ? "Perioden var ikke afstemt" : "Ingen posteringer i perioden");
      else toast(`${v.undo ? "Afstemning fjernet for" : "Afstemt:"} ${done.length === 1 ? monthName(done[0]!) : `${done.length} måneder`}`);
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  return (
    <div className="reconciliation">
      <details>
        <summary>Afstemning</summary>
        <p className="small muted">
          Afstem en måned eller et helt år, når posteringerne passer med kontoudtoget. Afstemte måneder vises som totaler pr. kategori og pr. kreditor/debitor i stedet for hver postering, så listen henter færre posteringer. Loftet tæller kun de åbne måneder.
        </p>
        <div className="row">
          <label className="inline-label">
            Måned
            <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          </label>
          <button disabled={ro || run.isPending || !month} onClick={() => run.mutate({ period: month })}>
            Afstem måned
          </button>
          <label className="inline-label">
            År
            <input className="short" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value.trim())} />
          </label>
          <button disabled={ro || run.isPending || !/^\d{4}$/.test(year)} onClick={() => run.mutate({ period: year })}>
            Afstem år
          </button>
          <button className="link" disabled={ro || run.isPending || !/^\d{4}$/.test(year)} onClick={() => run.mutate({ period: year, undo: true })}>
            Fjern afstemning for året
          </button>
        </div>
      </details>
      {anyReconciled && (
        <label className="inline">
          <input type="checkbox" checked={showRows} onChange={(e) => onShowRows(e.target.checked)} /> Vis afstemte måneder som enkeltposteringer
        </label>
      )}
      {anyReconciled && !showRows && filtered && <p className="small muted">Med søgning eller filtre vises afstemte måneder som enkeltposteringer.</p>}
      {months.length > 0 && (
        <table className="list" aria-label="Afstemte måneder">
          <thead>
            <tr>
              <th>Afstemt måned</th>
              <th className="num">Posteringer</th>
              <th className="num">Indtægter</th>
              <th className="num">Udgifter</th>
              <th className="num">I alt</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <ReconciledRow key={m.month} m={m} open={open === m.month} onToggle={() => setOpen(open === m.month ? null : m.month)} busy={ro || run.isPending} onRun={(undo) => run.mutate({ period: m.month, undo })} />
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function ReconciledRow({ m, open, onToggle, busy, onRun }: { m: ReconciledMonthStatus; open: boolean; onToggle(): void; busy: boolean; onRun(undo: boolean): void }) {
  return (
    <>
      <tr>
        <td>
          <button className="link" aria-expanded={open} onClick={onToggle}>
            {open ? "▾" : "▸"} {monthName(m.month)}
          </button>
          {m.changed && (
            <span className="small danger-text">
              {" "}
              · ændret efter afstemning
            </span>
          )}
        </td>
        <td className="num">{m.count}</td>
        <td className="num">{formatMoney(m.income_minor)}</td>
        <td className="num">{formatMoney(m.expense_minor)}</td>
        <td className="num">{formatMoney(m.total_minor)}</td>
        <td>
          {m.changed && (
            <button className="link" disabled={busy} onClick={() => onRun(false)}>
              Afstem igen
            </button>
          )}{" "}
          <button className="link" disabled={busy} onClick={() => onRun(true)}>
            Fjern afstemning
          </button>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={6}>
            <div className="row" style={{ alignItems: "flex-start", gap: "2rem" }}>
              <table className="list" aria-label={`Pr. kategori ${monthName(m.month)}`}>
                <thead>
                  <tr>
                    <th>Kategori</th>
                    <th className="num">Antal</th>
                    <th className="num">Beløb</th>
                  </tr>
                </thead>
                <tbody>
                  {m.categories.map((c) => (
                    <tr key={c.category_id ?? "none"}>
                      <td>{c.name}</td>
                      <td className="num">{c.count}</td>
                      <td className="num">{formatMoney(c.amount_minor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <table className="list" aria-label={`Pr. kreditor og debitor ${monthName(m.month)}`}>
                <thead>
                  <tr>
                    <th>Kreditor / debitor</th>
                    <th className="num">Antal</th>
                    <th className="num">Beløb</th>
                  </tr>
                </thead>
                <tbody>
                  {m.parties.map((p) => (
                    <tr key={`${p.role}${p.name}`}>
                      <td>
                        {p.name} <span className="small muted">({p.role === "creditor" ? "kreditor" : "debitor"})</span>
                      </td>
                      <td className="num">{p.count}</td>
                      <td className="num">{formatMoney(p.amount_minor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function PartiesCell({ parties, text, readOnly, onEdit }: { parties: TransactionParties | undefined; text: string; readOnly: boolean; onEdit(): void }) {
  const names = [...(parties?.household ? [{ id: parties.household.id, name: parties.household.name, household: true }] : []), ...(parties?.persons ?? []).map((p) => ({ ...p, household: false }))];
  return (
    <button className="link tx-cell tx-parties" aria-label={`Personer for ${text}`} disabled={readOnly} onClick={onEdit}>
      {names.length === 0 ? (
        <span className="muted">– ingen –</span>
      ) : (
        names.map((n) => (
          <span key={n.id} className={`tx-party${n.household ? " household" : ""}`} title={n.household ? `Husstand: ${n.name}` : n.name}>
            {n.name}
          </span>
        ))
      )}
    </button>
  );
}

function TransactionPartiesDialog({ tx, current, onClose }: { tx: Row; current: TransactionParties | undefined; onClose(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [personIds, setPersonIds] = useState<string[]>((current?.persons ?? []).map((p) => p.id));
  const [householdId, setHouseholdId] = useState<string | null>(current?.household?.id ?? null);
  const save = useMutation({
    mutationFn: () => setTransactionParties(session.ctx(), String(tx.id), { personIds, householdId }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["bank_transaction"] });
      await qc.invalidateQueries({ queryKey: ["timeline-data"] });
      toast("Personerne er gemt");
      onClose();
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  return (
    <Modal title="Personer på postering" onClose={onClose}>
      <p>
        {formatDate(tx.booking_date as string)} · {String(tx.text)} · {formatMoney(tx.amount_minor as number)}
      </p>
      <HouseholdPicker value={householdId} onChange={setHouseholdId} emptyText="Opret en husstand under Lister → Husstande for at markere en postering som fælles for husstanden." />
      <PersonPicker label="Personer" value={personIds} onChange={setPersonIds} all />
      <div className="row">
        <button className="primary" disabled={save.isPending} onClick={() => save.mutate()}>
          Gem
        </button>
        {(personIds.length > 0 || householdId) && (
          <button
            onClick={() => {
              setPersonIds([]);
              setHouseholdId(null);
            }}
          >
            Fjern alle
          </button>
        )}
        <button onClick={onClose}>Annullér</button>
      </div>
    </Modal>
  );
}

const COUNTERPARTY_LABEL: Record<CounterpartyRole, string> = { debtor: "Debitor", creditor: "Kreditor" };
const COUNTERPARTY_HELP: Record<CounterpartyRole, string> = {
  debtor: "Den, der betaler (fx dig selv ved en udgift eller arbejdsgiveren ved en løn).",
  creditor: "Den, der modtager pengene (fx butikken, håndværkeren eller dig selv ved en indtægt).",
};

/** Debtor or creditor of a transaction: one company or one person, chosen from a searchable list (migration 0026). */
function CounterpartyDialog({ tx, role, onClose }: { tx: Row; role: CounterpartyRole; onClose(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const options = useQuery({ queryKey: ["bank_transaction", "counterparty-options"], queryFn: () => counterpartyOptions(session.archive.db) });
  const cur = counterpartyOf(tx, role);
  const currentKey = cur ? `${cur.kind}:${cur.id}` : "";
  const [choice, setChoice] = useState(currentKey);
  const [match, setMatch] = useState("");
  const needle = match.trim().toLocaleLowerCase("da");
  const shown = (options.data ?? []).filter((o) => `${o.kind}:${o.id}` === choice || o.label.toLocaleLowerCase("da").includes(needle));
  const companies = shown.filter((o) => o.kind === "contact");
  const persons = shown.filter((o) => o.kind === "person");
  const label = COUNTERPARTY_LABEL[role];
  const save = useMutation({
    mutationFn: (key: string) => {
      const [kind, id] = key.split(":") as ["contact" | "person", string];
      return setTransactionCounterparty(session.ctx(), String(tx.id), role, key ? { kind, id } : null);
    },
    onSuccess: async (_r, key) => {
      await qc.invalidateQueries({ queryKey: ["bank_transaction"] });
      toast(key ? `${label} er gemt` : `${label} er fjernet`);
      onClose();
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  return (
    <Modal title={`${label} på postering`} onClose={onClose}>
      <p>
        {formatDate(tx.booking_date as string)} · {String(tx.text)} · {formatMoney(tx.amount_minor as number)}
      </p>
      <p className="small muted">{COUNTERPARTY_HELP[role]}</p>
      {options.data && options.data.length === 0 ? (
        <p className="small muted">Der er ingen virksomheder eller personer endnu. Opret dem under Lister → Virksomheder eller Lister → Personer.</p>
      ) : (
        <>
          <label>
            Søg
            <input value={match} autoFocus onChange={(e) => setMatch(e.target.value)} placeholder="Navn på virksomhed eller person" />
          </label>
          <label>
            {label}
            <select value={choice} onChange={(e) => setChoice(e.target.value)} size={Math.min(12, Math.max(5, shown.length + 3))}>
              <option value="">{NONE_LABEL}</option>
              {companies.length > 0 && (
                <optgroup label="Virksomheder">
                  {companies.map((o) => (
                    <option key={o.id} value={`contact:${o.id}`}>
                      {o.label}
                    </option>
                  ))}
                </optgroup>
              )}
              {persons.length > 0 && (
                <optgroup label="Personer">
                  {persons.map((o) => (
                    <option key={o.id} value={`person:${o.id}`}>
                      {o.label}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
        </>
      )}
      <div className="row">
        <button className="primary" disabled={save.isPending || choice === currentKey} onClick={() => save.mutate(choice)}>
          Gem
        </button>
        <button onClick={onClose}>Annullér</button>
      </div>
    </Modal>
  );
}

/** "item:<id>" or "vehicle:<id>": one value for the picker, which offers items, components and cars. */
const itemKey = (t: { type: TransactionItemType; id: string } | undefined): string | null => (t ? `${t.type}:${t.id}` : null);

function TransactionItemDialog({ tx, current, onClose }: { tx: Row; current: string | null; onClose(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const moduleOn = useModuleOn();
  const vehicles = moduleOn("vehicle");
  const items = useQuery({ queryKey: ["item", "options", "transaction", vehicles], queryFn: () => transactionItemOptions(session.archive.db, { vehicles }) });
  const [itemId, setItemId] = useState(current ?? "");
  const [match, setMatch] = useState("");
  const options = (items.data ?? []).filter((o) => itemKey(o) === itemId || o.label.toLocaleLowerCase("da").includes(match.trim().toLocaleLowerCase("da")));
  const save = useMutation({
    mutationFn: (key: string | null) => {
      const [type, id] = key ? (key.split(":") as [TransactionItemType, string]) : ["item" as const, null];
      return setTransactionItem(session.ctx(), String(tx.id), id, type);
    },
    onSuccess: async (_r, id) => {
      await qc.invalidateQueries({ queryKey: ["bank_transaction"] });
      await qc.invalidateQueries({ queryKey: ["item"] });
      await qc.invalidateQueries({ queryKey: ["vehicle"] });
      toast(id ? "Posteringen er knyttet til komponenten" : "Komponenten er fjernet fra posteringen");
      onClose();
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  return (
    <Modal title="Komponent på postering" onClose={onClose}>
      <p>
        {formatDate(tx.booking_date as string)} · {String(tx.text)} · {formatMoney(tx.amount_minor as number)}
      </p>
      {items.data && items.data.length === 0 ? (
        <p className="small muted">Der er ingen genstande, komponenter eller biler endnu. Opret dem under Bolig og inventar eller Bil.</p>
      ) : (
        <>
          <label>
            Søg
            <input value={match} autoFocus onChange={(e) => setMatch(e.target.value)} placeholder={vehicles ? "Navn på genstand, komponent eller bil" : "Navn på genstand eller komponent"} />
          </label>
          <label>
            {vehicles ? "Genstand, komponent eller bil" : "Genstand eller komponent"}
            <select value={itemId} onChange={(e) => setItemId(e.target.value)} size={Math.min(10, Math.max(4, options.length + 1))}>
              <option value="">{NONE_LABEL}</option>
              {options.map((o) => (
                <option key={itemKey(o)} value={itemKey(o)!}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <div className="row">
        <button className="primary" disabled={save.isPending || (itemId || null) === current} onClick={() => save.mutate(itemId || null)}>
          Gem
        </button>
        <button onClick={onClose}>Annullér</button>
      </div>
    </Modal>
  );
}

function TransactionNote({ tx, onClose }: { tx: Row; onClose(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [note, setNote] = useState(String(tx.note ?? ""));
  const save = useMutation({
    mutationFn: (value: string | null) => setTransactionNote(session.ctx(), String(tx.id), value),
    onSuccess: async (_r, value) => {
      await qc.invalidateQueries({ queryKey: ["bank_transaction"] });
      toast(value ? "Noten er gemt" : "Noten er fjernet");
      onClose();
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  return (
    <Modal title="Note på postering" onClose={onClose}>
      <p>
        {formatDate(tx.booking_date as string)} · {String(tx.text)} · {formatMoney(tx.amount_minor as number)}
      </p>
      <label>
        Note
        <textarea rows={4} value={note} autoFocus onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="row">
        <button className="primary" disabled={save.isPending} onClick={() => save.mutate(note.trim() || null)}>
          Gem
        </button>
        {tx.note ? (
          <button disabled={save.isPending} onClick={() => save.mutate(null)}>
            Fjern note
          </button>
        ) : null}
        <button onClick={onClose}>Annullér</button>
      </div>
    </Modal>
  );
}

const LINK_TARGETS: [string, string, string][] = [
  ["vehicle", "Bil", "name"],
  ["item", "Genstand", "name"],
  ["work_order", "Arbejdsordre", "title"],
  ["policy", "Police", "title"],
  ["recurring_expense", "Fast udgift", "name"],
];

function LinkTransaction({ tx, onClose }: { tx: Row; onClose(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [type, setType] = useState("vehicle");
  const [id, setId] = useState("");
  const labelCol = LINK_TARGETS.find(([k]) => k === type)![2];
  return (
    <Modal title="Kobl postering" onClose={onClose}>
      <p>
        {formatDate(tx.booking_date as string)} · {String(tx.text)} · {formatMoney(tx.amount_minor as number)}
      </p>
      <div className="row">
        <label>
          Type
          <select value={type} onChange={(e) => (setType(e.target.value), setId(""))}>
            {LINK_TARGETS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          Post
          <RefSelect type={type as never} labelCol={labelCol} value={id} onChange={setId} />
        </label>
      </div>
      <button
        className="primary"
        disabled={!id}
        onClick={async () => {
          try {
            await createEntity(session.ctx(), "transaction_link", { transaction_id: String(tx.id), target_type: type as never, target_id: id });
            await qc.invalidateQueries();
            toast("Posteringen er koblet");
            onClose();
          } catch (e) {
            toast(errorText(e), "error");
          }
        }}
      >
        Kobl
      </button>
    </Modal>
  );
}

type SampleRow = ImportPreview["sample"][number];
const SAMPLE_COLUMNS: ColumnDef<SampleRow>[] = [
  { key: "date", label: "Dato", type: "date", text: (r) => formatDate(r.booking_date), value: (r) => r.booking_date },
  { key: "text", label: "Tekst", text: (r) => r.text },
  { key: "amount", label: "Beløb", type: "number", num: true, text: (r) => formatMoney(r.amount_minor), value: (r) => r.amount_minor },
  { key: "status", label: "Status", text: (r) => (r.duplicate ? "Dublet" : "Ny") },
];

function ImportWizard() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const accounts = useQuery({ queryKey: ["account", "list"], queryFn: () => listEntities(session.archive.db, "account", { orderBy: "name" }) });
  const profiles = useQuery({
    queryKey: ["setting", PROFILES_KEY],
    queryFn: async () => (await getSetting<GenericProfile[]>(session.archive.db, PROFILES_KEY)) ?? [],
  });
  const [accountId, setAccountId] = useState("");
  const [file, setFile] = useState<{ path: string; text: string } | null>(null);
  const [mode, setMode] = useState<"sparkron" | "preset" | "generic">("sparkron");
  const [detected, setDetected] = useState<{ preset: BankPreset; profile: GenericProfile } | null>(null);
  const [generic, setGeneric] = useState<GenericProfile>({ name: "", delimiter: ";", hasHeader: true, dateFormat: "DD-MM-YYYY", columns: { date: 0, text: 1, amount: 2, balance: null } });
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  // The running step ("Læser kontoudtog…", "Importerer …"), shown with a spinner.
  const [busy, setBusy] = useState<string | null>(null);
  const sampleTable = useColumnTable(preview?.sample ?? [], SAMPLE_COLUMNS, { id: "import_preview" });

  async function choose() {
    const [p] = await pickFiles("Vælg kontoudtog (CSV)", { filterName: "CSV", extensions: ["csv", "txt"] });
    if (!p) return;
    const text = decodeBankFile(await session.env.fs.readFile(p));
    setFile({ path: p, text });
    const bank = detectSparkron(text) ? null : detectBankPreset(text);
    setDetected(bank);
    if (bank) setGeneric({ ...bank.profile, name: "" });
    setMode(detectSparkron(text) ? "sparkron" : bank ? "preset" : "generic");
    setParsed(null);
    setPreview(null);
    setErrors([]);
  }

  async function doPreview() {
    if (!file || !accountId || busy) return;
    setBusy("Læser kontoudtoget og finder dubletter…");
    setPreview(null);
    try {
      await nextPaint();
      await buildPreview(file);
    } finally {
      setBusy(null);
    }
  }

  async function buildPreview(file: { path: string; text: string }) {
    const result = mode === "sparkron" ? parseSparkron(file.text) : mode === "preset" && detected ? { ...parseGeneric(file.text, detected.profile), profile: `preset:${detected.preset.id}` } : parseGeneric(file.text, generic);
    setParsed(result);
    try {
      setPreview(await previewBankImport(session.archive.db, accountId, result));
      setErrors([]);
    } catch (e) {
      setPreview(null);
      setErrors(e instanceof ValidationError ? e.issues.map((i) => `${i.path}: ${i.message}`) : [errorText(e)]);
    }
  }

  async function commit() {
    if (!file || !parsed || !accountId || busy) return;
    setBusy(`Importerer ${preview?.newRows ?? 0} posteringer…`);
    try {
      await nextPaint();
      if (mode === "generic" && generic.name.trim()) {
        const others = (profiles.data ?? []).filter((p) => p.name !== generic.name);
        await setSetting(session.ctx(), PROFILES_KEY, [...others, generic]);
      }
      const r = await commitBankImport(session.env, session.archive, session.ctx(), { accountId, parsed, filePath: file.path });
      toast(`Importeret: ${r.imported} nye, ${r.duplicates} dubletter, ${r.categorized} kategoriseret automatisk`);
      setFile(null);
      setParsed(null);
      setPreview(null);
      await qc.invalidateQueries();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(null);
    }
  }

  const sampleRows = file ? parseCsv(file.text, generic.delimiter).slice(0, 3) : [];
  const colOptions = Array.from({ length: Math.max(0, ...sampleRows.map((r) => r.length)) }, (_, i) => i);
  const split = generic.columns.amount === null || generic.columns.amount === undefined;
  const setCol = (k: keyof GenericProfile["columns"], v: string) => setGeneric((g) => ({ ...g, columns: { ...g.columns, [k]: v === "" ? null : Number(v) } }));

  return (
    <div>
      <div className="row">
        <label>
          Konto
          <RefSelect type="account" labelCol="name" value={accountId} onChange={setAccountId} emptyLabel={CHOOSE_LABEL} />
        </label>
        <button onClick={choose} disabled={session.archive.readOnly || !!busy}>
          Vælg CSV-fil…
        </button>
      </div>
      {accounts.data?.length === 0 && <p className="small muted">Du har ingen konti endnu. Vælg "+ Ny konto…" i listen for at oprette en.</p>}
      {file && (
        <div className="panel">
          <p className="small muted">{file.path}</p>
          <div className="row">
            <label className="inline">
              <input type="radio" checked={mode === "sparkron"} onChange={() => setMode("sparkron")} /> Sparekassen Kronjylland (Dato, Posteringstekst, Beløb)
            </label>
            {detected && (
              <label className="inline">
                <input type="radio" checked={mode === "preset"} onChange={() => setMode("preset")} /> {detected.preset.label}
              </label>
            )}
            <label className="inline">
              <input type="radio" checked={mode === "generic"} onChange={() => setMode("generic")} /> Anden bank (vælg kolonner)
            </label>
          </div>
          {mode === "preset" && detected && (
            <p className="small">
              Filen ligner et kontoudtog fra <strong>{detected.preset.label}</strong>.{" "}
              {!detected.preset.verified && (
                <StatusBadge kind="missing" title="Formatet er ikke afprøvet med en rigtig fil fra banken. Kontrollér datoer, tekster og fortegn i forhåndsvisningen.">
                  Ikke verificeret
                </StatusBadge>
              )}{" "}
              Kontrollér forhåndsvisningen, eller{" "}
              <button
                className="link"
                onClick={() => {
                  setGeneric({ ...detected.profile, name: detected.preset.label });
                  setMode("generic");
                }}
              >
                ret opsætningen
              </button>
              .
            </p>
          )}
          {mode === "generic" && (
            <div className="grid2">
              <label>
                Forudindstilling for bank
                <select
                  value=""
                  onChange={(e) => {
                    const b = BANK_PRESETS.find((x) => x.id === e.target.value);
                    if (!b) return;
                    const resolved = resolvePreset(b, sampleRows[0] ?? []);
                    if (resolved) setGeneric({ ...resolved, name: b.label });
                    else toast(`Filens overskrifter passer ikke til ${b.label}. Vælg kolonnerne selv.`, "error");
                  }}
                >
                  <option value="">{CHOOSE_LABEL}</option>
                  {BANK_PRESETS.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label}
                      {b.verified ? "" : " (ikke verificeret)"}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Gemte opsætninger
                <select
                  value=""
                  onChange={(e) => {
                    const p = profiles.data?.find((x) => x.name === e.target.value);
                    if (p) setGeneric(p);
                  }}
                >
                  <option value="">{CHOOSE_LABEL}</option>
                  {(profiles.data ?? []).map((p) => (
                    <option key={p.name}>{p.name}</option>
                  ))}
                </select>
              </label>
              <label>
                Gem opsætningen som
                <input value={generic.name} onChange={(e) => setGeneric({ ...generic, name: e.target.value })} placeholder="fx Min bank" />
              </label>
              <label>
                Skilletegn
                <select value={generic.delimiter} onChange={(e) => setGeneric({ ...generic, delimiter: e.target.value })}>
                  <option value=";">Semikolon (;)</option>
                  <option value=",">Komma (,)</option>
                  <option value={"\t"}>Tabulator</option>
                </select>
              </label>
              <label>
                Datoformat
                <select value={generic.dateFormat} onChange={(e) => setGeneric({ ...generic, dateFormat: e.target.value as GenericProfile["dateFormat"] })}>
                  <option>DD-MM-YYYY</option>
                  <option>DD.MM.YYYY</option>
                  <option>DD/MM/YYYY</option>
                  <option>YYYY-MM-DD</option>
                  <option>YYYY/MM/DD</option>
                </select>
              </label>
              <label>
                Decimaltegn
                <select value={generic.decimal ?? ","} onChange={(e) => setGeneric({ ...generic, decimal: e.target.value as "," | "." })}>
                  <option value=",">Komma (1.234,50)</option>
                  <option value=".">Punktum (1,234.50)</option>
                </select>
              </label>
              <label>
                Beløb står i
                <select
                  value={split ? "split" : "one"}
                  onChange={(e) =>
                    setGeneric((g) =>
                      e.target.value === "split"
                        ? { ...g, columns: { ...g.columns, amount: null, debit: g.columns.debit ?? 0, credit: g.columns.credit ?? 0 } }
                        : { ...g, columns: { ...g.columns, amount: g.columns.amount ?? 0, debit: null, credit: null } },
                    )
                  }
                >
                  <option value="one">Én kolonne (minus = udgift)</option>
                  <option value="split">To kolonner: ud og ind</option>
                </select>
              </label>
              <label className="inline">
                <input type="checkbox" checked={generic.hasHeader} onChange={(e) => setGeneric({ ...generic, hasHeader: e.target.checked })} /> Første række er overskrifter
              </label>
              <span />
              {(["date", "text", ...(split ? (["debit", "credit"] as const) : (["amount"] as const)), "balance"] as const).map((k) => (
                <label key={k}>
                  {{ date: "Dato", text: "Tekst", amount: "Beløb", debit: "Ud (udbetaling)", credit: "Ind (indbetaling)", balance: "Saldo (valgfri)" }[k]}
                  <select value={generic.columns[k] ?? ""} onChange={(e) => setCol(k, e.target.value)}>
                    {k === "balance" && <option value="">{NONE_LABEL}</option>}
                    {colOptions.map((i) => (
                      <option key={i} value={i}>
                        Kolonne {i + 1}: {sampleRows[0]?.[i] ?? ""}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}
          <button onClick={doPreview} disabled={!accountId || !!busy}>
            Vis forhåndsvisning
          </button>
        </div>
      )}
      {busy && !preview && <BusyIndicator text={busy} />}
      {errors.length > 0 && (
        <div className="warning" role="alert">
          <p>Filen kan ikke importeres. Intet er gemt.</p>
          <ul>
            {errors.slice(0, 20).map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      {preview && (
        <div className="panel">
          <p>
            <strong>{preview.newRows}</strong> nye posteringer, <strong>{preview.duplicates}</strong> dubletter (af {preview.total}).
          </p>
          <table className="list">
            <thead>
              <tr>
                {sampleTable.heads()}
              </tr>
            </thead>
            <tbody>
              {sampleTable.rows.map((r) => (
                <tr key={r.line} className={r.duplicate ? "muted" : ""}>
                  <Cells table={sampleTable}>
                    <td>{formatDate(r.booking_date)}</td>
                    <td>{r.text}</td>
                    <td className="num">{formatMoney(r.amount_minor)}</td>
                    <td>{r.duplicate ? "Dublet" : "Ny"}</td>
                  </Cells>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="primary" onClick={commit} disabled={!!busy || preview.newRows === 0}>
            Importér {preview.newRows} posteringer
          </button>
          {busy && <BusyIndicator text={busy} />}
        </div>
      )}
    </div>
  );
}

type BudgetLine = Awaited<ReturnType<typeof budgetVsActual>>[number];
const BUDGET_COLUMNS: ColumnDef<BudgetLine>[] = [
  { key: "category", label: "Kategori", text: (r) => `${r.parent_name ? `${r.parent_name} › ` : ""}${r.name}` },
  { key: "per_month", label: "Budget pr. md.", type: "number", num: true, text: (r) => (r.per_month == null ? "" : formatMoney(r.per_month)), value: (r) => r.per_month },
  // One column per month: the actual amount (sorted and filtered on), with the budget below it.
  ...MONTH_NAMES.map(
    (m, i): ColumnDef<BudgetLine> => ({
      key: `m${i + 1}`,
      label: m.slice(0, 3),
      type: "number",
      num: true,
      text: (r) => Math.round((r.actual[i] ?? 0) / 100).toLocaleString("da-DK"),
      value: (r) => r.actual[i] ?? 0,
    }),
  ),
  { key: "year", label: "År", type: "number", num: true, text: (r) => formatMoney(r.actual_total), value: (r) => r.actual_total },
];

function Budget() {
  const session = useSession();
  const today = session.env.clock.today();
  const year = Number(today.slice(0, 4));
  const [selectedYear, setSelectedYear] = useState(year);
  const [adding, setAdding] = useState(false);
  const [showAll, setShowAll] = useState<boolean | null>(null);
  const budgets = useQuery({ queryKey: ["budget", "list"], queryFn: () => listEntities(session.archive.db, "budget", { orderBy: "year", desc: true }) });
  const budget = budgets.data?.find((b) => Number(b.year) === selectedYear) ?? null;
  const rows = useQuery({
    queryKey: ["budget", "vs", budget?.id ?? null],
    queryFn: () => (budget ? budgetVsActual(session.archive.db, String(budget.id), { allCategories: true }) : Promise.resolve([])),
  });
  const [key, setKey] = useState(0);
  const qc = useQueryClient();
  const toast = useToast();
  const ro = session.archive.readOnly;
  const txCount = useQuery({ queryKey: ["bank_transaction", "count", selectedYear], queryFn: () => transactionYearStats(session.archive.db, selectedYear) });
  const nTx = txCount.data?.count ?? 0;
  const nUnc = txCount.data?.uncategorized ?? 0;
  const suggest = useMutation({
    mutationFn: () => budgetFromRecurring(session.ctx(), String(budget!.id), today),
    onSuccess: async (r) => {
      const parts: string[] = [];
      if (r.added > 0) parts.push(`${r.added} ${r.added === 1 ? "budgetlinje er tilføjet" : "budgetlinjer er tilføjet"} fra de faste udgifter`);
      else if (r.alreadyBudgeted > 0) parts.push("Kategorierne med faste udgifter har allerede et beløb i budgettet");
      else if (r.noCategory.length === 0) parts.push("Der er ingen faste udgifter at hente fra");
      if (r.noCategory.length > 0) parts.push(`${r.noCategory.length} faste udgifter har ingen kategori og kan ikke komme med (${r.noCategory.slice(0, 3).join(", ")}${r.noCategory.length > 3 ? " …" : ""}). Giv dem en kategori under Faste udgifter`);
      toast(parts.join(". ") + ".", r.added === 0 && r.noCategory.length > 0 ? "error" : undefined);
      await qc.invalidateQueries({ queryKey: ["budget"] });
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  const setMonthly = useMutation({
    mutationFn: (v: { categoryId: string; amount: number }) => setBudgetMonthly(session.ctx(), String(budget!.id), v.categoryId, v.amount),
    onSuccess: async () => qc.invalidateQueries({ queryKey: ["budget"] }),
    onError: (e) => toast(errorText(e), "error"),
  });
  const all = rows.data ?? [];
  const hasLines = all.some((r) => r.budget_total !== 0 || r.per_month !== null);
  // Decided once per budget when it loads (all categories while it is empty), so typing the first amount does not hide the rest.
  useEffect(() => {
    if (showAll === null && rows.data && budget) setShowAll(!hasLines);
  }, [showAll, rows.data, budget, hasLines]);
  useEffect(() => setShowAll(null), [budget?.id]);
  const expanded = showAll ?? !hasLines;
  const budgetTable = useColumnTable(expanded ? all : all.filter((r) => r.budget_total !== 0 || r.actual_total !== 0 || r.per_month !== null), BUDGET_COLUMNS, { id: "budget" });
  const shown = budgetTable.rows;
  const years = [...new Set([year - 1, year, year + 1, ...(budgets.data ?? []).map((b) => Number(b.year))])].sort((x, y) => y - x);
  const totals = (kind: string) => shown.filter((r) => r.kind === kind).reduce((a, r) => ({ budget: a.budget + r.budget_total, actual: a.actual + r.actual_total }), { budget: 0, actual: 0 });
  const exp = totals("expense");
  const inc = totals("income");
  return (
    <div>
      <details className="panel" open={!budget || !hasLines}>
        <summary>Sådan virker budgettet</summary>
        <p className="small">
          Budgettet sammenligner det, du <strong>planlægger</strong> at bruge pr. kategori, med det, du <strong>faktisk</strong> har brugt ifølge posteringerne fra dine kontoudtog.
        </p>
        <ol className="small">
          <li>Opret et budget for året.</li>
          <li>Skriv et beløb pr. måned ud for hver kategori i tabellen – fx 5.000 kr. ved "Mad og dagligvarer" – eller hent beløbene fra dine faste udgifter.</li>
          <li>
            Importér kontoudtog under <em>Importér kontoudtog</em>. Posteringer med en kategori fyldes ind som "faktisk"; posteringer i en underkategori tæller med i overkategoriens budget.
          </li>
        </ol>
      </details>
      <div className="row">
        <button aria-label="Forrige år" onClick={() => setSelectedYear((y) => y - 1)}>
          ‹
        </button>
        <label className="inline-label">
          År
          <select value={selectedYear} onChange={(e) => setSelectedYear(Number(e.target.value))}>
            {(years.includes(selectedYear) ? years : [selectedYear, ...years]).map((y) => (
              <option key={y} value={y}>
                {y}
                {(budgets.data ?? []).some((b) => Number(b.year) === y) ? "" : " (intet budget)"}
              </option>
            ))}
          </select>
        </label>
        <button aria-label="Næste år" onClick={() => setSelectedYear((y) => y + 1)}>
          ›
        </button>
        {!budget && (
          <button className="primary" onClick={() => setAdding(true)} disabled={ro}>
            Opret budget for {selectedYear}
          </button>
        )}
        {budget && (
          <>
            <button onClick={() => suggest.mutate()} disabled={ro || suggest.isPending}>
              Hent beløb fra faste udgifter
            </button>
            <label className="inline">
              <input type="checkbox" checked={expanded} onChange={(e) => setShowAll(e.target.checked)} /> Vis alle kategorier
            </label>
          </>
        )}
      </div>
      {adding && (
        <Modal title="Nyt budget" onClose={() => setAdding(false)}>
          <EntityForm type="budget" defaults={{ year: selectedYear, name: "Familiebudget" }} onSaved={() => setAdding(false)} onCancel={() => setAdding(false)} />
        </Modal>
      )}
      {budget && (
        <p className="small muted">
          {nTx === 0
            ? `Der er ingen posteringer fra ${selectedYear} endnu, så "faktisk" er 0. Importér et kontoudtog for at se forbruget.`
            : `${nTx} posteringer i ${selectedYear}${nUnc > 0 ? `, heraf ${nUnc} uden kategori (de tælles ikke med her – giv dem en kategori under Posteringer)` : ""}.`}
        </p>
      )}
      {budget && all.length === 0 && <Empty>Der er ingen kategorier. Opret dem under Lister → Økonomikategorier.</Empty>}
      {budget && shown.length > 0 && (
        <>
          <div className="scroll-x">
            <table className="list budget" aria-label={`Budget ${selectedYear}`}>
              <thead>
                <tr>
                  {budgetTable.heads()}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.category_id}>
                    <Cells table={budgetTable}>
                      <td>
                        {r.parent_name ? <span className="muted small">{r.parent_name} › </span> : null}
                        {r.name}
                        {r.kind === "income" && <span className="muted small"> (indtægt)</span>}
                      </td>
                      <td className="num">
                        <MonthlyInput
                          key={`${r.category_id}:${r.per_month ?? ""}`}
                          label={`Budget pr. måned for ${r.name}`}
                          value={r.per_month}
                          disabled={ro}
                          onSave={(amount) => setMonthly.mutate({ categoryId: r.category_id, amount })}
                        />
                      </td>
                      {r.budget.map((b, i) => {
                        const a = r.actual[i]!;
                        const over = r.kind === "expense" && b > 0 && a > b;
                        return (
                          <td key={i} className={`num small ${over ? "danger" : ""}`} title={`Budget ${formatMoney(b)} · Faktisk ${formatMoney(a)}`}>
                            {Math.round(a / 100).toLocaleString("da-DK")}
                            <div className="muted">{Math.round(b / 100).toLocaleString("da-DK")}</div>
                          </td>
                        );
                      })}
                      <td className="num">
                        <strong>{formatMoney(r.actual_total)}</strong>
                        <div className="muted small">{formatMoney(r.budget_total)}</div>
                      </td>
                    </Cells>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  {budgetTable.foot("Udgifter i alt (faktisk / budget)", {
                    year: (
                      <>
                        <strong>{formatMoney(exp.actual)}</strong>
                        <div className="muted small">{formatMoney(exp.budget)}</div>
                      </>
                    ),
                  })}
                </tr>
                {(inc.actual !== 0 || inc.budget !== 0) && (
                  <tr>
                    {budgetTable.foot("Indtægter i alt (faktisk / budget)", {
                      year: (
                        <>
                          <strong>{formatMoney(inc.actual)}</strong>
                          <div className="muted small">{formatMoney(inc.budget)}</div>
                        </>
                      ),
                    })}
                  </tr>
                )}
              </tfoot>
            </table>
          </div>
          <p className="small muted">Øverst faktisk forbrug, nederst budget (hele kroner). Rød = over budget. Skriv beløbet pr. måned og tryk Enter eller gå videre til næste felt.</p>
          <details>
            <summary className="small">Beløb for en enkelt måned</summary>
            <EntityForm key={key} type="budget_line" fixed={{ budget_id: String(budget.id) }} title="Tilføj budgetlinje" submitLabel="Tilføj" invalidate={[["budget"]]} onSaved={() => setKey((k) => k + 1)} />
          </details>
        </>
      )}
    </div>
  );
}

/** An amount field that saves on Enter or when leaving it (kroner, Danish format). */
function MonthlyInput({ label, value, disabled, onSave }: { label: string; value: number | null; disabled?: boolean; onSave(amountMinor: number): void }) {
  const initial = value == null ? "" : (value / 100).toLocaleString("da-DK", { maximumFractionDigits: 2 });
  const [text, setText] = useState(initial);
  const [error, setError] = useState(false);
  const save = () => {
    if (text.trim() === initial.trim()) return;
    const v = text.trim() === "" ? 0 : parseDanishAmount(text.trim());
    if (v === null || v < 0) return setError(true);
    setError(false);
    onSave(v);
  };
  return (
    <input
      className={`amount-input${error ? " invalid" : ""}`}
      inputMode="decimal"
      aria-label={label}
      aria-invalid={error || undefined}
      placeholder="–"
      value={text}
      disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          save();
        }
        if (e.key === "Escape") setText(initial);
      }}
    />
  );
}

const priorityLabel = (p: unknown) => RECURRING_PRIORITY.find(([n]) => n === Number(p))?.[1] ?? "";

function Recurring() {
  const session = useSession();
  const { archive } = session;
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [personFilter, setPersonFilter] = useState("");
  const [text, setText] = useState("");
  const today = session.env.clock.today();
  const [, setParams] = useSearchParams();
  const fixed = useQuery({ queryKey: ["recurring_expense", "with-loans", today], queryFn: () => fixedCostsWithLoans(archive.db, { today }) });
  const q = { data: fixed.data?.recurring };
  const loans = fixed.data?.loans ?? [];
  const overlaps = useQuery({ queryKey: ["recurring_expense", "loan-overlap", today], queryFn: () => recurringLoanOverlaps(archive.db, { today }) });
  const looksLikeLoan = new Map((overlaps.data ?? []).map((o) => [o.recurring_id, o.loan_name]));
  const archiveRow = useMutation({
    mutationFn: (r: Row) => archiveEntity(session.ctx(), "recurring_expense", String(r.id)),
    onSuccess: async (_, r) => {
      toast(`${String(r.name)} er arkiveret`);
      await qc.invalidateQueries({ queryKey: ["recurring_expense"] });
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  const recLinks = useQuery({ queryKey: ["person_link", "recurring_expense"], queryFn: () => personLinks(archive.db, "recurring_expense") });
  const all = q.data?.items ?? [];
  type Rec = (typeof all)[number];
  const filtered = all
    .filter(
      (r) =>
        (!personFilter || (recLinks.data?.get(String(r.id)) ?? []).some((p) => p.id === personFilter)) &&
        (!text || includesText(r, ["name", "category_name", "payment_channel_name", "payment_account_name", "notes", "property_name", "vehicle_name", "person_name"], text)),
    )
    .sort((x, y) => String(x.name).localeCompare(String(y.name), "da"));
  // Sort and filter in every column header, as in all tables (Excel-style).
  const recColumns: ColumnDef<Rec>[] = [
    { key: "name", label: "Navn", text: (r) => String(r.name) },
    { key: "category", label: "Kategori", text: (r) => String(r.category_name ?? "") },
    { key: "priority", label: "Prioritet", text: (r) => (r.priority == null ? "Ikke vurderet" : `${Number(r.priority)} – ${priorityLabel(r.priority)}`), value: (r) => (r.priority == null ? null : Number(r.priority)) },
    { key: "amount", label: "Beløb", type: "number", num: true, text: (r) => formatMoney(r.amount_minor as number), value: (r) => Number(r.amount_minor) },
    { key: "period", label: "Pr.", text: (r) => optionLabel(PERIODS, r.period), value: (r) => ["month", "quarter", "half_year", "year"].indexOf(String(r.period)) },
    { key: "monthly", label: "Pr. måned", type: "number", num: true, text: (r) => (r.ended ? "Ophørt" : formatMoney(r.monthly_minor)), value: (r) => (r.ended ? -1 : r.monthly_minor) },
    { key: "payment", label: "Betaling", text: (r) => String(r.payment_channel_name ?? "") },
    { key: "binding", label: "Binding / slut", type: "date", text: (r) => (r.binding_until ? formatDate(r.binding_until as string) : r.end_date ? formatDate(r.end_date as string) : ""), value: (r) => (r.binding_until ?? r.end_date ?? null) as string | null },
  ];
  const table = useColumnTable(filtered, recColumns, { id: "recurring", sort: { key: "name", dir: 1 } });
  const items = table.rows;
  const filtering = Boolean(personFilter || text || table.filtering);
  const shownTotal = items.filter((r) => !r.ended).reduce((a, r) => a + r.monthly_minor, 0);
  const byP = q.data?.monthly_by_priority ?? {};
  const optional = (byP["1"] ?? 0) + (byP["2"] ?? 0);
  return (
    <div>
      <TableToolbar
        search={text}
        onSearch={setText}
        placeholder="Søg i faste udgifter"
        table={table}
        total={all.length}
        shown={items.length}
        noun="faste udgifter"
        onReset={() => setPersonFilter("")}
        actions={
          <NewButton onClick={() => setEditing("new")} disabled={archive.readOnly}>
            Ny fast udgift
          </NewButton>
        }
      >
        <label className="inline-label">
          Person
          <RefSelect type="person" labelCol="name" where={{ household: "1" }} value={personFilter === "none" ? "" : personFilter} onChange={setPersonFilter} emptyLabel={ALL_LABEL} allowCreate={false} />
        </label>
      </TableToolbar>
      <div className="split">
      <table className="list" aria-label="Faste udgifter">
        <thead>
          <tr>
            {table.heads()}
            <th>
              <span className="sr-only">Handlinger</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <QueryRow query={fixed} what="De faste udgifter" span={table.span} />
          {items.map((r) => (
            <tr key={String(r.id)} {...rowProps(editing !== "new" && editing?.id === r.id, () => setEditing(r))}>
              <Cells table={table}>
                <td>
                  {String(r.name)}
                  {r.person_name || r.property_name || r.vehicle_name ? (
                    <div className="small muted">{[r.person_name, r.property_name, r.vehicle_name].filter(Boolean).map(String).join(" · ")}</div>
                  ) : null}
                  {looksLikeLoan.has(String(r.id)) && (
                    <div className="small warning-text">Ligner ydelsen på lånet {looksLikeLoan.get(String(r.id))}. Registrér den kun ét sted, så den ikke tælles to gange.</div>
                  )}
                </td>
                <td>{String(r.category_name ?? "–")}</td>
                <td>{r.priority != null ? <PriorityDots value={Number(r.priority)} label={priorityLabel(r.priority)} /> : <span className="muted small">Ikke vurderet</span>}</td>
                <td className="num" title={r.amount_variable ? "Variabelt beløb – et skøn" : undefined}>
                  {r.amount_variable ? "ca. " : ""}
                  {formatMoney(r.amount_minor as number)}
                </td>
                <td>{optionLabel(PERIODS, r.period)}</td>
                <td className="num">{r.ended ? <StatusBadge kind="missing">Ophørt</StatusBadge> : formatMoney(r.monthly_minor)}</td>
                <td>
                  {r.payment_channel_name ? String(r.payment_channel_name) : <span className="muted small">–</span>}
                  {r.payment_account_name ? <div className="small muted">{String(r.payment_account_name)}</div> : null}
                </td>
                <td>
                  {formatDate(r.binding_until as string)}
                  {r.end_date ? <div className="small muted">Slutter {formatDate(r.end_date as string)}</div> : null}
                </td>
              </Cells>
              <td onClick={(e) => e.stopPropagation()}>
                <IconButton
                  icon={Archive}
                  label={`Arkivér ${String(r.name)}`}
                  disabled={archive.readOnly || archiveRow.isPending}
                  onClick={async () => (await askConfirm({ title: `Arkivér "${String(r.name)}"?`, message: "Den forsvinder fra listen, men data bevares og kan findes i eksporten.", confirmLabel: "Arkivér" })) && archiveRow.mutate(r)}
                />
              </td>
            </tr>
          ))}
        </tbody>
        {!filtering && loans.length > 0 && (
          <tbody aria-label="Lån">
            <tr className="section-row">
              <th colSpan={table.span + 1}>Lån (ydelser)</th>
            </tr>
            {loans.map((l) => (
              <tr key={`loan-${String(l.id)}`} {...rowProps(false, () => setParams({ tab: "loans", id: String(l.id) }))} className="loan-row">
                <Cells table={table}>
                  <td>
                    {String(l.name)} <StatusBadge kind="today">Lån</StatusBadge>
                    {l.lender_name ? <div className="small muted">{l.lender_name}</div> : null}
                  </td>
                  <td>{optionLabel(LOAN_KINDS, l.kind)}</td>
                  <td />
                  <td className="num">{formatMoney(l.payment_minor as number)}</td>
                  <td>{optionLabel(PERIODS, l.payment_period)}</td>
                  <td className="num">{formatMoney(l.monthly_payment_minor)}</td>
                  <td />
                  <td>{l.end_date ? <span className="small muted">Slutter {formatDate(l.end_date as string)}</span> : null}</td>
                </Cells>
                <td />
              </tr>
            ))}
          </tbody>
        )}
        <tfoot>
          {filtering ? (
            <tr>
              {table.foot(personFilter && !text && !table.filtering ? "I alt pr. måned for den valgte person" : `I alt pr. måned for de viste (${items.length})`, { monthly: <strong>{formatMoney(shownTotal)}</strong> })}
              <td />
            </tr>
          ) : (
            <>
              {loans.length > 0 && (
                <>
                  <tr>
                    {table.foot("Faste udgifter pr. måned", { monthly: formatMoney(fixed.data?.recurring.monthly_total_minor ?? 0) })}
                    <td />
                  </tr>
                  <tr>
                    {table.foot("Lån pr. måned", { monthly: formatMoney(fixed.data?.loans_monthly_minor ?? 0) })}
                    <td />
                  </tr>
                  {(fixed.data?.overlap_monthly_minor ?? 0) > 0 && (
                    <tr className="small muted">
                      {table.foot("Fratrukket: faste udgifter med samme beløb som en låneydelse (tælles kun én gang)", { monthly: `−${formatMoney(fixed.data!.overlap_monthly_minor)}` })}
                      <td />
                    </tr>
                  )}
                </>
              )}
              <tr>
                {table.foot(loans.length > 0 ? "I alt pr. måned inkl. lån" : "I alt pr. måned", { monthly: <strong>{formatMoney(fixed.data?.total_monthly_minor ?? 0)}</strong> })}
                <td />
              </tr>
            </>
          )}
        </tfoot>
      </table>
      {editing && editing !== "new" && <RecurringPanel key={String(editing.id)} row={editing} onClose={() => setEditing(null)} />}
      </div>
      {optional > 0 && (
        <p className="small">
          Udgifter med prioritet 1–2 (rart at have / kan undværes): <strong>{formatMoney(optional)}</strong> pr. måned, {formatMoney(optional * 12)} pr. år.
        </p>
      )}
      <p className="small muted">Arkivér en udgift, du har opsagt. Den forsvinder fra listen og summerne, men historikken bevares.</p>
      {q.data?.items.length === 0 && loans.length === 0 && <Empty>Ingen faste udgifter registreret.</Empty>}
      {filtering && loans.length > 0 && <p className="small muted">Lån vises ikke, mens der er filtreret.</p>}
      {editing === "new" && <RecurringDialog onClose={() => setEditing(null)} />}
    </div>
  );
}

function Accounts() {
  const { archive } = useSession();
  const [key, setKey] = useState(0);
  const [newChannel, setNewChannel] = useState<string | null>(null);
  const [editChannel, setEditChannel] = useState<Row | null>(null);
  const q = useQuery({ queryKey: ["account", "list"], queryFn: () => listEntities(archive.db, "account", { orderBy: "name" }) });
  const channels = useQuery({ queryKey: ["payment_channel", "list"], queryFn: () => listPaymentChannels(archive.db) });
  const byAccount = (id: string | null) => (channels.data ?? []).filter((c) => (c.account_id ?? null) === id);
  const loose = byAccount(null);
  const channelList = (list: PaymentChannelRow[]) =>
    list.length > 0 && (
      <ul className="plain channel-list" aria-label="Betalingskanaler">
        {list.map((c) => (
          <li key={c.id} className="line">
            <button className="link" onClick={() => setEditChannel(c as unknown as Row)}>
              {c.name}
            </button>
            <span className="chip small">{optionLabel(PAYMENT_KINDS, c.kind)}</span>
            <span className="muted small">{c.used > 0 ? `${c.used} faste udgifter` : "Ikke i brug"}</span>
          </li>
        ))}
      </ul>
    );
  return (
    <div>
      <p className="small muted">Betalingskanaler er måder at betale på (Betalingsservice, MobilePay, kort …). Knyt dem til den konto, der trækkes fra, og vælg dem under Faste udgifter.</p>
      <ul className="plain accounts">
        {(q.data ?? []).map((a) => (
          <li key={String(a.id)} className="panel">
            <div className="line with-file-actions">
              <strong>{String(a.name)}</strong>
              <span className="muted">{String(a.bank ?? "")}</span>
              <span className="muted">{a.last4 ? `…${a.last4}` : ""}</span>
              <button className="link" disabled={archive.readOnly} onClick={() => setNewChannel(String(a.id))}>
                + Betalingskanal
              </button>
            </div>
            {channelList(byAccount(String(a.id)))}
          </li>
        ))}
        {loose.length > 0 && (
          <li className="panel">
            <div className="line">
              <strong>Uden konto</strong>
            </div>
            {channelList(loose)}
          </li>
        )}
      </ul>
      <div className="row">
        <button disabled={archive.readOnly} onClick={() => setNewChannel("")}>
          + Betalingskanal uden konto
        </button>
      </div>
      {newChannel !== null && (
        <Modal title="Ny betalingskanal" onClose={() => setNewChannel(null)}>
          <EntityForm type="payment_channel" defaults={newChannel ? { account_id: newChannel } : undefined} invalidate={[["payment_channel"], ["recurring_expense"]]} onSaved={() => setNewChannel(null)} onCancel={() => setNewChannel(null)} />
        </Modal>
      )}
      {editChannel && (
        <Modal title={String(editChannel.name)} onClose={() => setEditChannel(null)}>
          <EntityForm type="payment_channel" row={editChannel} invalidate={[["payment_channel"], ["recurring_expense"]]} onSaved={() => setEditChannel(null)} onCancel={() => setEditChannel(null)} />
          <div className="row">
            <ArchiveButton type="payment_channel" id={String(editChannel.id)} label="Betalingskanalen" onDone={() => setEditChannel(null)} />
          </div>
        </Modal>
      )}
      <EntityForm key={key} type="account" title="Ny konto" invalidate={[["account"]]} onSaved={() => setKey((k) => k + 1)} />
    </div>
  );
}

/** Økonomi → Overblik: income/expense over time, the food budget and history per category. */
type TrendRow = Awaited<ReturnType<typeof categoryTrends>>["rows"][number];
const trendAvg = (r: TrendRow) => Math.round(r.total_minor / Math.max(1, r.values.filter((v) => v !== 0).length));
const TREND_COLUMNS: ColumnDef<TrendRow>[] = [
  { key: "name", label: "Kategori", text: (r) => r.name },
  { key: "trend", label: "Udvikling", menu: false, text: () => "" },
  { key: "avg", label: "Gns. pr. måned", type: "number", num: true, text: (r) => formatMoney(trendAvg(r)), value: trendAvg },
  { key: "total", label: "I alt", type: "number", num: true, text: (r) => formatMoney(r.total_minor), value: (r) => r.total_minor },
];

function FinanceOverview() {
  const session = useSession();
  const today = session.env.clock.today();
  const [months, setMonths] = useState(12);
  const flow = useQuery({ queryKey: ["bank_transaction", "flow", today, months], queryFn: () => monthlyFlow(session.archive.db, today, months) });
  const trends = useQuery({ queryKey: ["bank_transaction", "trends", today, months], queryFn: () => categoryTrends(session.archive.db, today, months) });
  const [picked, setPicked] = useState<string | null>(null);
  const data = flow.data ?? [];
  const ms = data.map((d) => d.month);
  const full = data.slice(0, -1).filter((d) => d.income_minor || d.expense_minor);
  const avg = (f: (d: (typeof data)[number]) => number) => (full.length ? Math.round(full.reduce((a, d) => a + f(d), 0) / full.length) : 0);
  const avgIn = avg((d) => d.income_minor);
  const avgOut = avg((d) => d.expense_minor);
  const trendTable = useColumnTable(trends.data?.rows ?? [], TREND_COLUMNS, { id: "finance_trends" });
  const rows = trendTable.rows;
  const sel = rows.find((r) => r.category_id === picked) ?? rows.find((r) => r.kind === "expense");
  const empty = data.length > 0 && data.every((d) => !d.income_minor && !d.expense_minor);
  return (
    <div>
      <div className="row">
        <label className="inline-label">
          Periode
          <select value={months} onChange={(e) => setMonths(Number(e.target.value))}>
            <option value={6}>6 måneder</option>
            <option value={12}>12 måneder</option>
            <option value={24}>24 måneder</option>
          </select>
        </label>
      </div>
      {empty && (
        <Empty>
          Der er ingen posteringer i perioden. Importér et kontoudtog under <em>Importér kontoudtog</em>, så vises indtægter, udgifter og historik her.
        </Empty>
      )}
      <div className="panel">
        <h2>Indtægter og udgifter</h2>
        <MultiLineChart
          months={ms}
          label={`Indtægter og udgifter de seneste ${months} måneder`}
          series={[
            { label: "Indtægter", kind: "s-income", values: data.map((d) => d.income_minor) },
            { label: "Udgifter", kind: "s-expense", values: data.map((d) => d.expense_minor) },
          ]}
        />
        <p className="small">
          Gennemsnit pr. hele måned: indtægter <strong>{formatMoney(avgIn)}</strong> · udgifter <strong>{formatMoney(avgOut)}</strong> ·{" "}
          {avgIn - avgOut >= 0 ? "overskud" : "underskud"} <strong className={avgIn - avgOut < 0 ? "danger" : ""}>{formatMoney(Math.abs(avgIn - avgOut))}</strong>
        </p>
        <p className="small muted">Overførsler mellem egne konti tælles ikke med. Posteringer uden kategori tælles efter fortegn. Indeværende måned er ikke slut.</p>
        <p className="small">
          <Link to="/okonomi/detaljer">Se udgifter og indtægter pr. kategori og som liste</Link>
        </p>
      </div>
      <FoodBudget months={months} />
      <div className="panel">
        <h2>Historik pr. kategori</h2>
        {rows.length === 0 ? (
          <p className="small muted">Ingen kategoriserede posteringer i perioden.</p>
        ) : (
          <>
            {sel && (
              <MultiLineChart
                months={trends.data!.months}
                label={`${sel.name} de seneste ${months} måneder`}
                series={[{ label: sel.name, kind: sel.kind === "income" ? "s-income" : "s-expense", values: sel.values }]}
              />
            )}
            <p className="small muted">Vælg en kategori for at se kurven. Lav fx underkategorier som "Streaming" og "Internet" under Lister → Kategorier for at følge dem hver for sig.</p>
            <table className="list">
              <thead>
                <tr>
                  {trendTable.heads()}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.category_id} {...rowProps(sel?.category_id === r.category_id, () => setPicked(r.category_id))}>
                    <Cells table={trendTable}>
                      <td>
                        {r.name} {r.kind === "income" && r.name !== "Indtægt" && <StatusBadge kind="done">Indtægt</StatusBadge>}
                      </td>
                      <td>
                        <Sparkline values={r.values} label={`${r.name}: ${trends.data!.months.map((m, i) => `${monthShort(m)} ${formatMoney(r.values[i]!)}`).join(", ")}`} />
                      </td>
                      <td className="num">{formatMoney(Math.round(r.total_minor / Math.max(1, r.values.filter((v) => v !== 0).length)))}</td>
                      <td className="num">{formatMoney(r.total_minor)}</td>
                    </Cells>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </div>
  );
}

function FoodBudget({ months }: { months: number }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const today = session.env.clock.today();
  const q = useQuery({ queryKey: ["budget", "food", today, months], queryFn: () => foodHistory(session.archive.db, today, months) });
  const [amount, setAmount] = useState("");
  const save = useMutation({
    mutationFn: () => {
      const v = parseDanishAmount(amount);
      if (v === null || v < 0) throw new ValidationError([{ path: "amount_minor", message: "Skriv beløbet som fx 5.000" }]);
      return setFoodBudget(session.ctx(), Number(today.slice(0, 4)), v);
    },
    onSuccess: async () => {
      setAmount("");
      toast("Madbudgettet er gemt");
      await qc.invalidateQueries({ queryKey: ["budget"] });
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  const f = q.data;
  if (!f) return null;
  const now = f.months[f.months.length - 1]!;
  const hasBudget = now.budget_minor > 0;
  return (
    <div className="panel module" style={{ ["--mc" as string]: "var(--c-food)" }}>
      <h2>Madbudget</h2>
      {!f.has_category ? (
        <p className="small">Opret kategorien "Mad og dagligvarer" under Lister → Kategorier for at følge madforbruget.</p>
      ) : (
        <>
          <HBar label={`Mad i ${monthShort(now.month)}`} value={now.amount_minor} max={Math.max(now.amount_minor, now.budget_minor)} budget={now.budget_minor} />
          <MultiLineChart
            months={f.months.map((m) => m.month)}
            label={`Mad og dagligvarer de seneste ${months} måneder`}
            series={[
              { label: "Brugt på mad", kind: "s-main", values: f.months.map((m) => m.amount_minor) },
              ...(f.months.some((m) => m.budget_minor > 0) ? [{ label: "Budget", kind: "s-budget" as const, values: f.months.map((m) => m.budget_minor) }] : []),
            ]}
          />
          <p className="small">
            Gennemsnit pr. hele måned: <strong>{formatMoney(f.average_minor)}</strong>
            {hasBudget && ` · budget ${formatMoney(now.budget_minor)} pr. måned`}
          </p>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <label className="inline-label">
              {hasBudget ? "Nyt madbudget pr. måned" : "Sæt madbudget pr. måned"}
              <input inputMode="decimal" className="short" placeholder={f.average_minor ? String(Math.round(f.average_minor / 100)) : "5000"} value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
            <button type="submit" disabled={!amount || session.archive.readOnly || save.isPending}>
              Gem
            </button>
          </form>
          <p className="small muted">Tæller posteringer i "Mad og dagligvarer" og dens underkategorier. Budgettet gemmes som en linje i årets budget og bruges også på Madplan.</p>
        </>
      )}
    </div>
  );
}

function Loans() {
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const q = useQuery({ queryKey: ["loan", "summary"], queryFn: () => loanSummary(session.archive.db) });
  const today = session.env.clock.today();
  const interest = useQuery({ queryKey: ["loan", "interest", today], queryFn: () => interestOverview(session.archive.db, { today }) });
  const [afterTax, setAfterTax] = useState(() => {
    try {
      return localStorage.getItem("ppm.loans.afterDeduction") === "1";
    } catch {
      return false;
    }
  });
  const chooseAfterTax = (v: boolean) => {
    setAfterTax(v);
    try {
      localStorage.setItem("ppm.loans.afterDeduction", v ? "1" : "0");
    } catch {
      // Not remembered in private mode.
    }
  };
  const qc = useQueryClient();
  const toast = useToast();
  const pct = interest.data?.deduction_pct ?? 33;
  const savePct = useMutation({
    mutationFn: (v: number) => setSetting(session.ctx(), INTEREST_DEDUCTION_KEY, v),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["loan", "interest"] }),
    onError: (e) => toast(errorText(e), "error"),
  });
  const byLoan = new Map((interest.data?.loans ?? []).map((l) => [l.loan_id, l]));
  const money = (v: number | null | undefined) => (v == null ? "–" : formatMoney(afterTax ? afterDeduction(v, pct) : v));
  type LoanRow = NonNullable<typeof q.data>["items"][number];
  const loanMoney = (key: string, label: string, get: (l: LoanRow) => number | null | undefined): ColumnDef<LoanRow> => ({
    key,
    label,
    type: "number",
    num: true,
    text: (l) => (get(l) == null ? "" : money(get(l))),
    value: (l) => get(l) ?? null,
  });
  // Sort and filter in every column header, as in all tables (Excel-style).
  const loanColumns: ColumnDef<LoanRow>[] = [
    { key: "name", label: "Lån", text: (l) => String(l.name ?? "") },
    { key: "kind", label: "Type", text: (l) => (l.kind ? optionLabel(LOAN_KINDS, l.kind) : "") },
    { key: "balance", label: "Restgæld", type: "number", num: true, text: (l) => formatMoney(l.balance_minor as number), value: (l) => (l.balance_minor as number) ?? null },
    {
      key: "rate",
      label: "Rente",
      type: "number",
      num: true,
      text: (l) => (l.interest_rate == null ? "" : `${Number(l.interest_rate).toLocaleString("da-DK")} %`),
      value: (l) => (l.interest_rate == null ? null : Number(l.interest_rate)),
    },
    { key: "payment", label: "Ydelse pr. måned", type: "number", num: true, text: (l) => formatMoney(l.monthly_payment_minor), value: (l) => l.monthly_payment_minor },
    loanMoney("interest_now", "Rente pr. md.", (l) => byLoan.get(String(l.id))?.monthly_now_minor),
    loanMoney("paid", "Betalt i renter", (l) => byLoan.get(String(l.id))?.paid_minor),
    loanMoney("remaining", "Tilbage i renter", (l) => byLoan.get(String(l.id))?.remaining_minor),
    { key: "end", label: "Sidste ydelse", type: "date", text: (l) => formatDate(l.end_date as string), value: (l) => (l.end_date as string) ?? null },
  ];
  const loanTable = useColumnTable(q.data?.items ?? [], loanColumns, { id: "loans" });
  const selectedId = params.get("id");
  const sel = q.data?.items.find((l) => l.id === selectedId) ?? null;
  const select = (id: string | null) => setParams(id ? { tab: "loans", id } : { tab: "loans" });
  return (
    <div>
      <div className="row filters table-toolbar">
        <div className="segmented" role="group" aria-label="Renter før eller efter rentefradrag">
          <button aria-pressed={!afterTax} onClick={() => chooseAfterTax(false)}>
            Før fradrag
          </button>
          <button aria-pressed={afterTax} onClick={() => chooseAfterTax(true)}>
            Efter fradrag
          </button>
        </div>
        {afterTax && (
          <label className="inline-label">
            Fradragets værdi
            <input
              key={pct}
              type="number"
              className="short"
              min={0}
              max={100}
              defaultValue={pct}
              aria-label="Rentefradragets værdi i procent"
              disabled={session.archive.readOnly}
              onBlur={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0 && v <= 100 && v !== pct) savePct.mutate(v);
              }}
            />
            %
          </label>
        )}
        <span className="table-toolbar-actions">
          <NewButton onClick={() => setCreating(true)} disabled={session.archive.readOnly}>
            Nyt lån
          </NewButton>
        </span>
      </div>
      {(interest.data?.totals.yearly_now_minor ?? 0) > 0 && (
        <p className="interest-summary">
          Renter lige nu: <strong>{money(interest.data!.totals.monthly_now_minor)}</strong> pr. måned, <strong>{money(interest.data!.totals.yearly_now_minor)}</strong> pr. år
          {afterTax ? ` efter rentefradrag (${pct.toLocaleString("da-DK")} %)` : " før rentefradrag"}.
          {interest.data!.totals.paid_minor > 0 && <> Betalt i renter indtil nu: ca. <strong>{money(interest.data!.totals.paid_minor)}</strong>.</>}
        </p>
      )}
      <div className="split">
        <table className="list">
          <thead>
            <tr>
              {loanTable.heads()}
            </tr>
          </thead>
          <tbody>
            <QueryRow query={q} what="Lånene" span={loanTable.span} />
            {loanTable.rows.map((l) => (
              <tr key={String(l.id)} {...rowProps(l.id === selectedId, () => select(String(l.id)))}>
                <Cells table={loanTable}>
                  <td>
                    {String(l.name)}
                    {l.lender_name && <div className="small muted">{l.lender_name}</div>}
                  </td>
                  <td>{optionLabel(LOAN_KINDS, l.kind)}</td>
                  <td className="num">
                    {formatMoney(l.balance_minor as number)}
                    {l.balance_date ? <div className="small muted">pr. {formatDate(l.balance_date as string)}</div> : null}
                  </td>
                  <td className="num">{l.interest_rate == null ? "–" : `${Number(l.interest_rate).toLocaleString("da-DK")} %`}</td>
                  <td className="num">{formatMoney(l.monthly_payment_minor)}</td>
                  <td className="num">{money(byLoan.get(String(l.id))?.monthly_now_minor)}</td>
                  <td className="num" title="Skøn: ydelser betalt siden start minus det, der er afdraget">
                    {byLoan.get(String(l.id))?.paid_minor != null ? `ca. ${money(byLoan.get(String(l.id))?.paid_minor)}` : <span className="muted small" title="Kræver hovedstol, startdato og ydelse">–</span>}
                  </td>
                  <td className="num" title="Skøn med nuværende rente og ydelse">
                    {byLoan.get(String(l.id))?.payment_below_interest ? <span className="small danger-text">Ydelsen dækker ikke renten</span> : byLoan.get(String(l.id))?.remaining_minor != null ? `ca. ${money(byLoan.get(String(l.id))?.remaining_minor)}` : "–"}
                  </td>
                  <td>{formatDate(l.end_date as string)}</td>
                </Cells>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              {loanTable.foot("I alt", {
                balance: <strong>{formatMoney(q.data?.balance_total_minor ?? 0)}</strong>,
                payment: <strong>{formatMoney(q.data?.monthly_payment_total_minor ?? 0)}</strong>,
                interest_now: <strong>{money(interest.data?.totals.monthly_now_minor ?? 0)}</strong>,
                paid: <strong>{money(interest.data?.totals.paid_minor ?? 0)}</strong>,
                remaining: <strong>{money(interest.data?.totals.remaining_minor ?? 0)}</strong>,
              })}
            </tr>
          </tfoot>
        </table>
        {sel && (
          <DetailPanel
            key={String(sel.id)}
            title={String(sel.name)}
            label="Lån"
            wide
            onClose={() => select(null)}
            actions={<ArchiveButton type="loan" id={String(sel.id)} label="Lånet" onDone={() => select(null)} />}
          >
            <Tabs
              tabs={[
                { id: "info", label: "Oplysninger", content: () => <EntityForm type="loan" row={sel} /> },
                { id: "docs", label: "Bilag", content: () => <DocumentsTab targetType="loan" targetId={String(sel.id)} roles={["contract", "letter", "invoice", "other"]} /> },
              ]}
            />
          </DetailPanel>
        )}
      </div>
      {q.data?.items.length === 0 && <Empty>Ingen lån registreret. Opret fx boliglån, billån eller SU-lån med restgæld, rente og ydelse.</Empty>}
      <p className="small muted">
        Ret restgælden, når du får en årsopgørelse. Renterne er skøn ud fra restgæld, rente og ydelse; "betalt i renter" kræver hovedstol og startdato. Rentefradraget er
        værd ca. en tredjedel af renterne for de fleste (lavere for den del, der overstiger grænsen) – ret procenten, så den passer til dig.
      </p>
      {creating && (
        <Modal title="Nyt lån" onClose={() => setCreating(false)} wide>
          <EntityForm
            type="loan"
            defaults={{ kind: "other", payment_period: "month" }}
            onSaved={(r) => {
              setCreating(false);
              select(String(r.id));
            }}
            onCancel={() => setCreating(false)}
          />
        </Modal>
      )}
    </div>
  );
}

/** Phase 4.2: suggestions for transactions without category, accepted one by one or all at once. */
const SUGGESTION_COLUMNS: ColumnDef<CategorySuggestion>[] = [
  { key: "date", label: "Dato", type: "date", text: (x) => formatDate(x.booking_date), value: (x) => x.booking_date },
  { key: "text", label: "Tekst", text: (x) => x.text },
  { key: "amount", label: "Beløb", type: "number", num: true, text: (x) => formatMoney(x.amount_minor), value: (x) => x.amount_minor },
  { key: "category", label: "Forslag", text: (x) => x.category_name },
];

function CategorySuggestions() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [makeRule, setMakeRule] = useState(true);
  const q = useQuery({ queryKey: ["bank_transaction", "suggestions"], queryFn: () => suggestCategories(session.archive.db) });
  const accept = useMutation({
    mutationFn: (items: CategorySuggestion[]) => acceptCategorySuggestions(session.ctx(), items, { makeRule }),
    onSuccess: async (n) => {
      toast(`${n} ${n === 1 ? "postering" : "posteringer"} har fået kategori${makeRule ? ", og fremtidige posteringer kategoriseres automatisk" : ""}`);
      await qc.invalidateQueries({ queryKey: ["bank_transaction"] });
      await qc.invalidateQueries({ queryKey: ["dashboard"] });
      await qc.invalidateQueries({ queryKey: ["budget"] });
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  const items = q.data ?? [];
  const suggestionTable = useColumnTable(items, SUGGESTION_COLUMNS, { id: "category_suggestions" });
  if (items.length === 0) return null;
  const ro = session.archive.readOnly;
  return (
    <div className="panel module" style={{ ["--mc" as string]: "var(--c-finance)" }} role="region" aria-label="Forslag til kategorier">
      <div className="header-row">
        <h2 style={{ margin: 0 }}>Forslag til kategorier ({items.length})</h2>
        <div className="row">
          <button className="primary" disabled={ro || accept.isPending} onClick={() => accept.mutate(items)}>
            Godkend alle
          </button>
          <button onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? "Skjul" : "Vis"} forslag
          </button>
        </div>
      </div>
      <p className="small muted">
        Posteringer uden kategori, som ligner nogle, du har kategoriseret før (samme modtager, tal og datoer fjernet), eller som en regel passer på.
      </p>
      <label className="inline small">
        <input type="checkbox" checked={makeRule} onChange={(e) => setMakeRule(e.target.checked)} /> Lav også en regel, så fremtidige posteringer fra samme modtager får kategorien automatisk
      </label>
      {open && (
        <table className="list">
          <thead>
            <tr>
              {suggestionTable.heads()}
              <th>
                <span className="sr-only">Handlinger</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {suggestionTable.rows.map((x) => (
              <tr key={x.transaction_id}>
                <Cells table={suggestionTable}>
                  <td>{formatDate(x.booking_date)}</td>
                  <td>{x.text}</td>
                  <td className="num">{formatMoney(x.amount_minor)}</td>
                  <td>
                    {x.category_name}
                    <div className="small muted">{x.source === "rule" ? "fra en regel" : `som ${x.count} tidligere ${x.count === 1 ? "postering" : "posteringer"}`}</div>
                  </td>
                </Cells>
                <td>
                  <button className="link" disabled={ro || accept.isPending} onClick={() => accept.mutate([x])} aria-label={`Godkend ${x.category_name} for ${x.text}`} title="Godkend forslaget">
                    Godkend
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** New or existing recurring expense, with several persons (migration 0010). */
/** The form of a recurring expense with the persons it belongs to: in a dialog when new, in the detail panel when it exists. */
function RecurringForm({ row, onClose }: { row: Row | null; onClose(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const links = useQuery({ queryKey: ["person_link", "recurring_expense"], queryFn: () => personLinks(session.archive.db, "recurring_expense") });
  const [people, setPeople] = useState<string[] | null>(null);
  const current = people ?? (row ? (links.data?.get(String(row.id)) ?? []).map((p) => p.id) : []);
  return (
    <EntityForm
      type="recurring_expense"
      row={row}
      defaults={{ amount_variable: 0, period: "month" }}
      renderAfter={(key) => (key === "end_date" ? <PersonPicker label="Personer, udgiften hører til" value={current} onChange={setPeople} /> : null)}
      onSaved={async (saved) => {
        if (people !== null) await setPersonLinks(session.ctx(), "recurring_expense", String(saved.id), people);
        await qc.invalidateQueries({ queryKey: ["person_link"] });
        await qc.invalidateQueries({ queryKey: ["recurring_expense"] });
        onClose();
      }}
      onCancel={onClose}
    />
  );
}

function RecurringDialog({ onClose }: { onClose(): void }) {
  return (
    <Modal title="Ny fast udgift" onClose={onClose} wide>
      <RecurringForm row={null} onClose={onClose} />
    </Modal>
  );
}

function RecurringPanel({ row, onClose }: { row: Row; onClose(): void }) {
  return (
    <DetailPanel
      title={String(row.name)}
      label="Fast udgift"
      onClose={onClose}
      wide
      actions={<ArchiveButton type="recurring_expense" id={String(row.id)} label="Den faste udgift" onDone={onClose} />}
    >
      <RecurringForm row={row} onClose={onClose} />
    </DetailPanel>
  );
}
