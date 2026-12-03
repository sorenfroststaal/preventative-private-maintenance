import { useQuery } from "@tanstack/react-query";
import { contactOptions } from "@ppm/core";
import { useSession } from "../app/session";

/**
 * The companies a person is linked to (migration 0026): the chosen ones as chips that can be removed,
 * and a dropdown to add another. Companies are shown with their path ("Kommune › Jobcenter").
 */
export function CompanyPicker({ value, onChange, label = "Virksomheder" }: { value: string[]; onChange(ids: string[]): void; label?: string }) {
  const { archive } = useSession();
  const companies = useQuery({ queryKey: ["contact", "options", "picker"], queryFn: () => contactOptions(archive.db) });
  if (!companies.data) return null;
  const byId = new Map(companies.data.map((c) => [String(c.id), String(c.name)]));
  const rest = companies.data.filter((c) => !value.includes(String(c.id)));
  return (
    <div className="person-picker company-picker">
      <div className="small">{label}</div>
      <div className="row" role="group" aria-label={label}>
        {value.length === 0 && <span className="small muted">Ingen</span>}
        {value.map((id) => (
          <span key={id} className="tx-party">
            {byId.get(id) ?? "(arkiveret)"}
            <button type="button" className="link" aria-label={`Fjern ${byId.get(id) ?? "virksomheden"}`} disabled={archive.readOnly} onClick={() => onChange(value.filter((x) => x !== id))}>
              ×
            </button>
          </span>
        ))}
      </div>
      {companies.data.length === 0 ? (
        <p className="small muted">Opret virksomheder under Lister → Virksomheder for at knytte personen til dem.</p>
      ) : (
        rest.length > 0 && (
          <select
            aria-label={`Tilføj ${label.toLowerCase()}`}
            value=""
            disabled={archive.readOnly}
            onChange={(e) => {
              if (e.target.value) onChange([...value, e.target.value]);
            }}
          >
            <option value="">+ Tilføj virksomhed…</option>
            {rest.map((c) => (
              <option key={String(c.id)} value={String(c.id)}>
                {String(c.name)}
              </option>
            ))}
          </select>
        )
      )}
    </div>
  );
}
