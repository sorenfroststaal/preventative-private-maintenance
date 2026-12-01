import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { commOverview } from "@ppm/core";
import { useSession } from "../app/session";
import { formatDate } from "../lib/format";
import { ModuleIcon, moduleStyle, StatusBadge } from "./visual";

/** Overblik → Kommunikation: case deadlines in the next 14 days and cases waiting for a reply (migration 0020). */
export function CommunicationPanel() {
  const session = useSession();
  const today = session.env.clock.today();
  const q = useQuery({ queryKey: ["comm", "overview", today, session.user.id], queryFn: () => commOverview(session.archive.db, { today, userId: session.user.id }) });
  const d = q.data;
  // Nothing to show until the household has a case.
  if (!d || d.active === 0) return null;
  return (
    <div className="panel module" style={moduleStyle("communication")}>
      <h2>
        <ModuleIcon id="communication" /> Kommunikation <span className="count">{d.due.length + d.waiting.length}</span>
      </h2>
      {d.due.length + d.waiting.length === 0 && <p className="muted">Ingen frister de næste 14 dage, og ingen sager afventer svar.</p>}
      <ul className="plain">
        {d.due.map((c) => (
          <li key={c.id} className="line">
            <span>
              {c.title}
              {c.next_action && <span className="muted small"> · {c.next_action}</span>}
            </span>
            <span>{c.next_date! < today ? <StatusBadge kind="overdue">Frist {formatDate(c.next_date)}</StatusBadge> : c.next_date === today ? <StatusBadge kind="today">Frist i dag</StatusBadge> : `Frist ${formatDate(c.next_date)}`}</span>
            <Link to={`/kommunikation?sag=${c.id}`}>Åbn</Link>
          </li>
        ))}
        {d.waiting.map((c) => (
          <li key={c.id} className="line">
            <span>
              {c.title}
              {c.organization && <span className="muted small"> · {c.organization}</span>}
            </span>
            <span className="muted">Afventer svar{c.last_entry_date ? ` siden ${formatDate(c.last_entry_date)}` : ""}</span>
            <Link to={`/kommunikation?sag=${c.id}`}>Åbn</Link>
          </li>
        ))}
      </ul>
      <Link to="/kommunikation">{d.active === 1 ? "Se den aktive sag" : `Se alle ${d.active} aktive sager`}</Link>
    </div>
  );
}
