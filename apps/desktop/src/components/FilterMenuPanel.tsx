import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FILTER_LIST_PAGE, getFilterShowAllValues, setFilterShowAllValues } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";

/**
 * Whether the checklist in a column's filter menu lists every value at once (wish 13.12.2026). Shown
 * under Indstillinger › Moduler og udseende; applies to every table in the app.
 */
export function FilterMenuPanel() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ["setting", "tables.filter_show_all_values"],
    queryFn: () => getFilterShowAllValues(session.archive.db),
  });
  const save = async (on: boolean) => {
    try {
      await setFilterShowAllValues(session.ctx(), on);
      await qc.invalidateQueries({ queryKey: ["setting"] });
      toast("Gemt");
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  return (
    <div className="panel">
      <h2>Filtre i tabeller</h2>
      <label className="inline">
        <input
          type="checkbox"
          checked={q.data ?? false}
          disabled={session.archive.readOnly || q.data === undefined}
          onChange={(e) => void save(e.target.checked)}
        />{" "}
        Vis altid alle værdier i filtermenuer
      </label>
      <p className="small muted">
        Listen med afkrydsningsfelter, når du filtrerer en kolonne, viser normalt de første{" "}
        {FILTER_LIST_PAGE} værdier og knappen <em>Vis alle</em>. Slå til for altid at se dem alle.
        Med mange værdier (fx alle debitorer i posteringerne) kan menuen være lidt længere om at
        åbne.
      </p>
    </div>
  );
}
