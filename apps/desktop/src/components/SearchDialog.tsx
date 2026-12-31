import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { hiddenFor, search, type SearchHit } from "@ppm/core";
import { useSession } from "../app/session";
import { Modal } from "./ui";
import { ModuleIcon } from "./visual";
import { uiModuleOf } from "../lib/modules";
import { useModuleOn } from "../lib/moduleSwitches";
import { routeFor } from "../lib/routes";
import { MODULE_LABELS } from "../lib/format";

/** The module names of the menu (Arbejdsordrer, not "Vedligehold"), plus the search-only groups. */
const MODULE_LABEL: Record<string, string> = {
  ...MODULE_LABELS,
  documents: "Dokumenter",
  food: "Madplan",
  events: "Events",
  gifts: "Gaver og gavekort",
  core: "Personer og virksomheder",
};

function route(hit: SearchHit): string {
  if (hit.type === "person") return "/lister?tab=person";
  const r = routeFor(hit.type, hit.id);
  if (r !== "/") return r;
  return hit.module === "health" ? "/helbred" : "/indstillinger";
}

/** Global search (Ctrl+K) over search_index, grouped by module (spec 04). */
export function SearchDialog({ onClose }: { onClose(): void }) {
  const { archive, user, env } = useSession();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 150);
    return () => clearTimeout(t);
  }, [q]);
  const hits = useQuery({ queryKey: ["search", debounced], queryFn: async () => search(archive.db, debounced, { limit: 50, hidden: await hiddenFor(archive.db, user.id, env.clock.today()) }), enabled: debounced.trim().length > 0 });
  // Hits in modules that are switched off (Indstillinger › Moduler) are left out.
  const on = useModuleOn();
  // Gifts are the core module "home" (shared with AI as before), but stand under Gaver og gavekort in the menu.
  const shown = (hits.data ?? []).map((h) => (h.type === "gift" ? { ...h, module: "gifts" as const } : h)).filter((h) => on(h.module));
  const groups = new Map<string, SearchHit[]>();
  for (const h of shown) groups.set(h.module, [...(groups.get(h.module) ?? []), h]);
  const go = (h: SearchHit) => {
    navigate(route(h));
    onClose();
  };
  return (
    <Modal title="Søg" onClose={onClose} wide>
      <input
        type="search"
        aria-label="Søg i hele arkivet"
        placeholder="Søg i genstande, opgaver, dokumenter, opskrifter…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && shown[0]) go(shown[0]);
        }}
      />
      {debounced && hits.data && shown.length === 0 && <p className="muted">Ingen resultater.</p>}
      {[...groups.entries()].map(([module, list]) => (
        <div key={module}>
          <h3 className="with-icon">
            <ModuleIcon id={uiModuleOf(module)} /> {MODULE_LABEL[module] ?? module}
          </h3>
          <ul className="plain">
            {list.map((h) => (
              <li key={`${h.type}:${h.id}`}>
                <button className="search-hit" onClick={() => go(h)}>
                  <strong>{h.title || "(uden titel)"}</strong>
                  {h.snippet && <span className="small muted"> {h.snippet}</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </Modal>
  );
}
