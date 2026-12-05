import { useQuery } from "@tanstack/react-query";
import { getEnabledModules, isModuleEnabled, MODULES_SETTING, normalizeEnabledModules, type EnabledModules } from "@ppm/core";
import { useSession } from "../app/session";
import { MODULES, type ModuleDef } from "./modules";

export const enabledModulesKey = ["setting", MODULES_SETTING] as const;

/** The household's module switches (Indstillinger › Moduler). Everything is on until loaded. */
export function useEnabledModules(): EnabledModules {
  const session = useSession();
  const q = useQuery({ queryKey: enabledModulesKey, queryFn: () => getEnabledModules(session.archive.db) });
  return q.data ?? normalizeEnabledModules(null);
}

/** Menu entries that are switched on (Overblik, Lister and Indstillinger always are). */
export function visibleModules(enabled: EnabledModules): ModuleDef[] {
  return MODULES.filter((m) => isModuleEnabled(enabled, m.id));
}

/** Whether a menu module (or a core module such as task.module) is on. */
export function useModuleOn(): (module: string) => boolean {
  const enabled = useEnabledModules();
  return (module: string) => isModuleEnabled(enabled, module);
}
