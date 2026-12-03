import { useQuery } from "@tanstack/react-query";
import { listHouseholds } from "@ppm/core";
import { useSession } from "../app/session";

/**
 * One household as toggle buttons (none or one chosen), next to PersonPicker: a transaction or an item can
 * belong to a whole household instead of, or as well as, single persons (migrations 0025 and 0026).
 */
export function HouseholdPicker({ value, onChange, label = "Husstand", emptyText }: { value: string | null; onChange(id: string | null): void; label?: string; emptyText: string }) {
  const { archive } = useSession();
  const households = useQuery({ queryKey: ["household", "list"], queryFn: () => listHouseholds(archive.db) });
  if (!households.data) return null;
  if (households.data.length === 0) return <p className="small muted">{emptyText}</p>;
  return (
    <div className="person-picker">
      <div className="small">{label}</div>
      <div className="row" role="group" aria-label={label}>
        {households.data.map((h) => (
          <button
            key={h.id}
            type="button"
            className="person-toggle household"
            aria-pressed={value === h.id}
            disabled={archive.readOnly}
            onClick={() => onChange(value === h.id ? null : h.id)}
          >
            {h.name}
            {h.kind === "external" ? <span className="small muted"> (anden husstand)</span> : null}
          </button>
        ))}
      </div>
    </div>
  );
}
