import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { eventOverview, type EventRow } from "@ppm/core";
import { useSession } from "../app/session";
import { formatDate } from "../lib/format";
import { ModuleIcon, moduleStyle, StatusBadge } from "./visual";

/** Overblik → Events: invitations that need an answer, and what the household is going to in the next 30 days (schemaVersion 40). */
export function EventsPanel() {
  const session = useSession();
  const today = session.env.clock.today();
  const q = useQuery({ queryKey: ["event", "overview", today, session.user.id], queryFn: () => eventOverview(session.archive.db, { today, userId: session.user.id }) });
  const d = q.data;
  // Nothing to show until the household has an event.
  if (!d || d.total === 0) return null;
  const deadline = (e: EventRow) => {
    if (!e.rsvp_date) return <span className="muted">Mangler svar</span>;
    if (e.rsvp_date < today) return <StatusBadge kind="overdue">Svar skulle gives {formatDate(e.rsvp_date)}</StatusBadge>;
    if (e.rsvp_date === today) return <StatusBadge kind="today">Svar senest i dag</StatusBadge>;
    return <span>Svar senest {formatDate(e.rsvp_date)}</span>;
  };
  return (
    <div className="panel module" id="events" style={moduleStyle("events")}>
      <h2>
        <ModuleIcon id="events" /> Events <span className="count">{d.unanswered.length + d.upcoming.length}</span>
      </h2>
      {d.unanswered.length + d.upcoming.length === 0 && <p className="muted">Ingen invitationer mangler svar, og intet er planlagt de næste 30 dage.</p>}
      <ul className="plain">
        {d.unanswered.map((e) => (
          <li key={e.id} className="line">
            <span>
              {e.title} <span className="muted small">· {formatDate(e.start_date)}</span>
            </span>
            {deadline(e)}
            <Link to={`/events?id=${e.id}`}>Åbn</Link>
          </li>
        ))}
        {d.upcoming.map((e) => (
          <li key={e.id} className="line">
            <span>
              {e.title}
              {e.venue && <span className="muted small"> · {e.venue}</span>}
            </span>
            <span>
              {e.start_date === today ? <StatusBadge kind="today">I dag</StatusBadge> : formatDate(e.start_date)}
              {e.start_time && ` kl. ${e.start_time}`}
            </span>
            <Link to={`/events?id=${e.id}`}>Åbn</Link>
          </li>
        ))}
      </ul>
      <Link to="/events">Se alle events</Link>
    </div>
  );
}
