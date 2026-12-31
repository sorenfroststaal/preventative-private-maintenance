import { Link } from "react-router-dom";
import { giftCardOverview } from "@ppm/core";
import { useSession } from "../app/session";
import { useGiftCards } from "../pages/Gifts";
import { formatDate, formatMoney } from "../lib/format";
import { ModuleIcon, moduleStyle } from "./visual";

/** Overblik → Gavekort: cards that expire within 60 days (schemaVersion 42). Nothing is shown until one does. */
export function GiftCardsPanel() {
  const { env } = useSession();
  const { expiring } = giftCardOverview(useGiftCards().data ?? [], env.clock.today());
  if (expiring.length === 0) return null;
  return (
    <div className="panel module" id="gift-cards" style={moduleStyle("gifts")}>
      <h2>
        <ModuleIcon id="gifts" /> Gavekort, der snart udløber <span className="count">{expiring.length}</span>
      </h2>
      <ul className="plain">
        {expiring.map((c) => (
          <li key={c.id} className="line">
            <span>
              {c.title}
              {c.place && <span className="muted small"> · {c.place}</span>}
            </span>
            <span>
              {c.balance_minor !== null && `${formatMoney(c.balance_minor)} · `}udløber {formatDate(c.expiry_date)}
            </span>
            <Link to={`/gaver?id=${c.id}`}>Åbn</Link>
          </li>
        ))}
      </ul>
      <Link to="/gaver">Se alle gavekort</Link>
    </div>
  );
}
