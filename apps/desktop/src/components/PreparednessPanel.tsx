import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { preparednessStatus } from "@ppm/core";
import { useSession } from "../app/session";
import { useHiddenSet } from "../app/privacy";
import { formatDate } from "../lib/format";
import { ModuleIcon, moduleStyle, StatusBadge } from "./visual";

/** Overblik → Beredskab: what is missing for the chosen number of days, and items that expire (schemaVersion 35). */
export function PreparednessPanel() {
  const session = useSession();
  const hidden = useHiddenSet();
  const today = session.env.clock.today();
  const q = useQuery({
    queryKey: ["preparedness", "status", today, [...hidden.items].join(",")],
    queryFn: () => preparednessStatus(session.archive.db, today, { hiddenItems: hidden.items }),
  });
  const s = q.data;
  if (!s) return null;
  const empty = s.lines.every((l) => l.items.length === 0);
  const count = s.missing.length + s.expired.length + s.expiring.length;
  return (
    <div className="panel module" id="beredskab" style={moduleStyle("preparedness")}>
      <h2>
        <ModuleIcon id="preparedness" /> Beredskab <span className="count">{count}</span>
      </h2>
      {empty ? (
        <p className="muted">
          Intet beredskab registreret. <Link to="/beredskab">Se hvad husstanden skal have til {s.days} døgn</Link>
        </p>
      ) : count === 0 ? (
        <p className="muted">Beredskabet dækker {s.days} døgn.</p>
      ) : null}
      <ul className="plain">
        {!empty && s.missing.length > 0 && (
          <li className="line">
            <span>
              <StatusBadge kind="missing">Mangler til {s.days} døgn</StatusBadge> {s.missing.map((k) => s.lines.find((l) => l.key === k)!.label.toLowerCase()).join(", ")}
            </span>
            <Link to="/beredskab">Åbn</Link>
          </li>
        )}
        {[...s.expired, ...s.expiring].map((i) => (
          <li key={i.id} className="line">
            <span>{i.name}</span>
            <span>{i.expired ? <StatusBadge kind="overdue">Udløbet {formatDate(i.expiry_date!)}</StatusBadge> : `Udløber ${formatDate(i.expiry_date!)}`}</span>
            <Link to={`/bolig?id=${i.id}`}>Åbn</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
