import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getCodeListOverrides, setCodeListHidden, setCodeListLabel, CODE_LABEL_MAX, type CodeListOverrides } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { CODE_LISTS, CODE_LISTS_QUERY_KEY, type CodeListDef } from "../lib/codeLists";
import { setCodeListOverrides } from "../lib/codeListStore";
import { moduleDef } from "../lib/modules";
import { useModuleOn } from "../lib/moduleSwitches";
import { ModuleIcon } from "./visual";

/**
 * Lister › Faste værdier: the dropdowns whose values the program works with (status, type …).
 * Each value can get its own name and be hidden from new choices (wish 05.12.2026).
 */
export function CodeListsTab() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const on = useModuleOn();
  const lists = CODE_LISTS.filter((l) => on(l.module));
  const [picked, setPicked] = useState(lists[0]?.key ?? "");
  const list = lists.find((l) => l.key === picked) ?? lists[0];
  const q = useQuery({ queryKey: CODE_LISTS_QUERY_KEY, queryFn: () => getCodeListOverrides(session.archive.db) });
  const ro = session.archive.readOnly;

  const save = async (f: () => Promise<CodeListOverrides>) => {
    try {
      const next = await f();
      setCodeListOverrides(next);
      qc.setQueryData(CODE_LISTS_QUERY_KEY, next);
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  const groups = new Map<string, CodeListDef[]>();
  for (const l of lists) groups.set(l.module, [...(groups.get(l.module) ?? []), l]);

  return (
    <div className="code-lists">
      <p className="small muted">
        Værdierne i disse rullelister bruger programmet selv (fx status på en arbejdsordre), så der kan ikke tilføjes nye. Du kan give hver værdi dit
        eget navn og skjule dem, du ikke bruger. En post, der allerede har en skjult værdi, viser den stadig.
      </p>
      <div className="code-lists-body">
        <nav aria-label="Faste værdilister">
          {[...groups.entries()].map(([module, ls]) => (
            <div key={module}>
              <h3 className="with-icon small">
                <ModuleIcon id={module as CodeListDef["module"]} /> {moduleDef(module as CodeListDef["module"]).label}
              </h3>
              <ul className="plain">
                {ls.map((l) => (
                  <li key={l.key}>
                    <button className={`link${l.key === list?.key ? " active" : ""}`} aria-current={l.key === list?.key ? "true" : undefined} onClick={() => setPicked(l.key)}>
                      {l.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        {list && (
          <div>
            <h2>{list.label}</h2>
            <table className="list compact">
              <thead>
                <tr>
                  <th>Standardnavn</th>
                  <th>Vist som</th>
                  <th>Vis i rullelister</th>
                </tr>
              </thead>
              <tbody>
                {list.options.map(([code, label]) => {
                  const o = q.data?.[list.key];
                  const own = o?.labels[code] ?? "";
                  const hidden = o?.hidden.includes(code) ?? false;
                  const visibleCount = list.options.filter(([c]) => !o?.hidden.includes(c)).length;
                  return (
                    <tr key={`${list.key}:${code}:${own}`}>
                      <td>{label}</td>
                      <td>
                        <input
                          aria-label={`Eget navn for ${label}`}
                          defaultValue={own}
                          placeholder={label}
                          maxLength={CODE_LABEL_MAX}
                          disabled={ro}
                          onBlur={(e) => {
                            if (e.target.value.trim() !== own) void save(() => setCodeListLabel(session.ctx(), list.key, code, e.target.value));
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                          }}
                        />
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Vis ${own || label} i rullelister`}
                          checked={!hidden}
                          // The last shown value cannot be hidden, so a required dropdown always has a choice.
                          disabled={ro || (!hidden && visibleCount <= 1)}
                          onChange={(e) => void save(() => setCodeListHidden(session.ctx(), list.key, code, !e.target.checked))}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="small muted">Lad feltet stå tomt for at bruge standardnavnet.</p>
          </div>
        )}
      </div>
    </div>
  );
}
