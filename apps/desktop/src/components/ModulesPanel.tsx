import { useQueryClient } from "@tanstack/react-query";
import { MODULE_DESCRIPTIONS, setModuleEnabled, TOGGLEABLE_MODULES, type ToggleableModule } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { moduleDef } from "../lib/modules";
import { enabledModulesKey, useEnabledModules } from "../lib/moduleSwitches";
import { ModuleIcon } from "./visual";

/** Indstillinger › Moduler: switch off the modules the household does not use (wish 05.12.2026). */
export function ModulesPanel() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const enabled = useEnabledModules();
  const canEdit = session.user.is_admin === 1 && !session.archive.readOnly;

  const toggle = async (m: ToggleableModule, on: boolean) => {
    qc.setQueryData(enabledModulesKey, { ...enabled, [m]: on });
    try {
      qc.setQueryData(enabledModulesKey, await setModuleEnabled(session.ctx(), m, on));
      // Overblik, kalender, søgning and the task list follow the switches.
      for (const key of ["dashboard", "calendar", "timeline", "search"]) await qc.invalidateQueries({ queryKey: [key] });
    } catch (e) {
      toast(errorText(e), "error");
      await qc.invalidateQueries({ queryKey: enabledModulesKey });
    }
  };

  return (
    <div className="panel" id="moduler">
      <h2>Moduler</h2>
      <p className="small muted">
        Slå de moduler fra, som husstanden ikke bruger. De forsvinder fra menuen, overblikket, kalenderen og søgningen. Data bliver liggende og
        kommer frem igen, når modulet slås til. Overblik, Lister og Indstillinger er altid slået til.
      </p>
      {!canEdit && <p className="small muted">Kun en administrator kan ændre modulerne.</p>}
      <ul className="plain module-switches">
        {TOGGLEABLE_MODULES.map((m) => {
          const id = `module-switch-${m}`;
          return (
            <li key={m}>
              <input id={id} type="checkbox" role="switch" checked={enabled[m]} disabled={!canEdit} onChange={(e) => void toggle(m, e.target.checked)} />
              <label htmlFor={id} className="with-icon">
                <ModuleIcon id={m} /> {moduleDef(m).label}
              </label>
              <span className="small muted">{MODULE_DESCRIPTIONS[m]}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
