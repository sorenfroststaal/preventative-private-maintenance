import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DEFAULT_TRANSACTION_LIMIT, getFilterAllTransactions, getTransactionLimit, setFilterAllTransactions, setTransactionLimit } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";

/**
 * How many transactions Økonomi › Posteringer fetches at most (wish 09.12.2026). Shown under
 * Indstillinger › Moduler og udseende and in the status bar's menu when the transaction count is
 * clicked (wish 13.12.2026).
 */
export function TransactionLimitPanel() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["setting", "finance.transaction_limit"], queryFn: () => getTransactionLimit(session.archive.db) });
  const allQ = useQuery({ queryKey: ["setting", "finance.filter_all_transactions"], queryFn: () => getFilterAllTransactions(session.archive.db) });
  const [draft, setDraft] = useState<string | null>(null);
  const saveFilterAll = async (on: boolean) => {
    try {
      await setFilterAllTransactions(session.ctx(), on);
      await qc.invalidateQueries({ queryKey: ["setting"] });
      toast("Gemt");
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  const save = async (limit: number | null) => {
    try {
      await setTransactionLimit(session.ctx(), limit);
      await qc.invalidateQueries({ queryKey: ["setting"] });
      setDraft(null);
      toast("Gemt");
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  if (q.data === undefined) return null;
  const unlimited = q.data === null;
  const ro = session.archive.readOnly;
  const value = draft ?? String(q.data ?? DEFAULT_TRANSACTION_LIMIT);
  const n = Number(value);
  const valid = Number.isInteger(n) && n > 0;
  return (
    <div className="panel">
      <h2>Posteringer</h2>
      <p className="small muted">
        Hvor mange posteringer listen under <Link to="/okonomi">Økonomi › Posteringer</Link> højst henter. Standard er {DEFAULT_TRANSACTION_LIMIT.toLocaleString("da-DK")}. Uden grænse kan listen blive langsom med mange posteringer.
      </p>
      <label className="inline">
        <input type="checkbox" checked={unlimited} disabled={ro} onChange={(e) => void save(e.target.checked ? null : DEFAULT_TRANSACTION_LIMIT)} /> Ingen grænse
      </label>
      {!unlimited && (
        <div className="row">
          <label>
            Højst antal posteringer
            <input className="short" inputMode="numeric" value={value} disabled={ro} onChange={(e) => setDraft(e.target.value.replace(/[.\s]/g, ""))} />
          </label>
          <button disabled={ro || draft === null || !valid} onClick={() => void save(n)}>
            Gem
          </button>
        </div>
      )}
      <label className="inline">
        <input type="checkbox" checked={allQ.data ?? true} disabled={ro || allQ.data === undefined} onChange={(e) => void saveFilterAll(e.target.checked)} /> Kolonnefiltre søger i alle posteringer
      </label>
      <p className="small muted">
        Et filter i en kolonne (fx én debitor) finder alle posteringer i perioden, ikke kun dem under loftet, og listerne i filtrene viser alle værdier. Med mange posteringer kan et filter tage lidt længere tid. Slå det fra, hvis filtrene kun skal virke på de hentede posteringer.
      </p>
    </div>
  );
}
