import { useQuery } from "@tanstack/react-query";
import { partyOptions } from "@ppm/core";
import { useSession } from "../app/session";

/**
 * Filter on persons and households of transactions (migration 0024): a pill with a popover of
 * checkboxes. Used on Posteringer, the timeline on Overblik and the period detail view.
 */
export function PartyFilter({ value, onChange }: { value: string[]; onChange(ids: string[]): void }) {
  const { archive } = useSession();
  const q = useQuery({ queryKey: ["party-options"], queryFn: () => partyOptions(archive.db) });
  const options = q.data ?? [];
  // Only "Ingen" means there is nothing to choose.
  if (options.length <= 1) return null;
  const chosen = options.filter((o) => value.includes(o.id));
  const summary = chosen.length === 0 ? "Alle personer" : chosen.length === 1 ? chosen[0]!.label : `Personer (${chosen.length})`;
  return (
    <details className="party-filter">
      <summary aria-label="Filtrér på personer og husstand">{summary}</summary>
      <div className="party-pop" role="group" aria-label="Personer og husstand">
        {options.map((o) => (
          <label key={o.id} className={`inline${o.kind === "none" ? " muted" : ""}`}>
            <input type="checkbox" checked={value.includes(o.id)} onChange={(e) => onChange(e.target.checked ? [...value, o.id] : value.filter((x) => x !== o.id))} />
            {o.label}
          </label>
        ))}
        {value.length > 0 && (
          <button type="button" className="link" onClick={() => onChange([])}>
            Vis alle personer
          </button>
        )}
      </div>
    </details>
  );
}
