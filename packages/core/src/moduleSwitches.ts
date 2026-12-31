import type { DbAdapter } from "./db/adapter";
import { ValidationError, type Ctx } from "./repo/entities";
import { getSetting, setSetting } from "./repo/settings";


/**
 * Modules the household can switch off under Indstillinger › Moduler (wish 05.12.2026).
 * Overblik, Lister and Indstillinger are always on. Stored archive-wide as the setting
 * `modules.enabled`, so no migration; a module that is missing from the setting is on.
 */
export const TOGGLEABLE_MODULES = [
  "tasks",
  "calendar",
  "events",
  "gifts",
  "home",
  "maintenance",
  "vehicle",
  "finance",
  "food",
  "insurance",
  "health",
  "documents",
  "communication",
  "preparedness",
  "ai",
] as const;
export type ToggleableModule = (typeof TOGGLEABLE_MODULES)[number];
export type EnabledModules = Record<ToggleableModule, boolean>;

export const MODULES_SETTING = "modules.enabled";

/** What each module covers, shown next to its switch. */
export const MODULE_DESCRIPTIONS: Record<ToggleableModule, string> = {
  tasks: "Egne opgaver og gentagne frister",
  calendar: "Månedsvisning og tidslinje",
  events: "Invitationer med svarfrist, billetter og det, I har været til",
  gifts: "Gavekort med kode, beløb og udløb, og gaver givet og fået",
  home: "Genstande, boliger og rum, bygningsdele, husdyr og udlån",
  maintenance: "Reparationer, service og skader med tilbud og fakturaer",
  vehicle: "Servicebog, km-stand, syn og dækskifte",
  finance: "Posteringer, budget, faste udgifter, lån, pension og testamente",
  food: "Ugeplan, opskrifter og indkøbsliste",
  insurance: "Policer, dækning, selvrisiko og skadesager",
  health: "Besøg, diagnoser, vaccinationer, medicin, allergier og målinger",
  documents: "Alle dokumenter og importkøen",
  communication: "Sager og korrespondance med myndigheder og virksomheder",
  preparedness: "3-døgns lager, kriseplan og køreplaner ved dødsfald, sygdom og brand",
  ai: "Forslag fra AI, der venter på godkendelse",
};

const ALL_ON = Object.fromEntries(TOGGLEABLE_MODULES.map((m) => [m, true])) as EnabledModules;

/** Unknown keys and non-boolean values are ignored, so a damaged setting never hides a module by accident. */
export function normalizeEnabledModules(raw: unknown): EnabledModules {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out = { ...ALL_ON };
  for (const m of TOGGLEABLE_MODULES) if (r[m] === false) out[m] = false;
  return out;
}

export async function getEnabledModules(db: DbAdapter): Promise<EnabledModules> {
  return normalizeEnabledModules(await getSetting<unknown>(db, MODULES_SETTING));
}

export async function setModuleEnabled(ctx: Ctx, module: string, enabled: boolean): Promise<EnabledModules> {
  if (!(TOGGLEABLE_MODULES as readonly string[]).includes(module)) {
    throw new ValidationError([{ path: "module", message: "Modulet kan ikke slås fra" }]);
  }
  const next = { ...(await getEnabledModules(ctx.db)), [module]: enabled };
  await setSetting(ctx, MODULES_SETTING, next);
  return next;
}

/**
 * Whether something from a core module (task.module, search_index.module, a timeline kind's
 * module) is shown. Core modules map to the menu's modules; `custom` tasks belong to Opgaver,
 * and anything that is not a module (people, companies) is always shown.
 */
export function isModuleEnabled(enabled: EnabledModules, module: string): boolean {
  const m = module === "custom" ? "tasks" : module;
  return (TOGGLEABLE_MODULES as readonly string[]).includes(m) ? enabled[m as ToggleableModule] : true;
}
