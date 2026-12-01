export * from "./db/adapter";
export { migrate, getSchemaVersion, APP_SCHEMA_VERSION } from "./db/migrate";
export * from "./env";
export * from "./archive/archive";
export * from "./archive/lock";
export { DEFAULT_CATEGORIES } from "./archive/defaults";
export * from "./domain/schemas";
export * from "./domain/registry";
export * from "./domain/bbr";
export * from "./repo/entities";
export * from "./repo/search";
export * from "./repo/settings";
export * from "./repo/users";
export * from "./repo/tasks";
export * from "./repo/documents";
export * from "./recurrence/dates";
export * from "./recurrence/next";
export * from "./backup/backup";
export * from "./repo/modules";
export * from "./repo/finance";
export * from "./repo/financeHistory";
export * from "./repo/categorySuggest";
export * from "./repo/bankPresets";
export * from "./repo/receipt";
export * from "./repo/lending";
export * from "./repo/gifts";
export * from "./repo/views";
export * from "./repo/components";
export * from "./repo/defects";
export * from "./repo/disposal";
export * from "./repo/households";
export * from "./repo/persons";
export * from "./repo/pension";
export { danishErrorMap, friendlyDbError, safeParseDanish } from "./domain/messages";
export * from "./repo/personLinks";
export * from "./repo/recordIcons";
export * from "./repo/timeline";
export * from "./timeline";
export * from "./repo/eml";
export * from "./repo/inbox";
export * from "./repo/dashboard";
export * from "./repo/export";
export * from "./repo/lists";
export * from "./repo/communication";
export * from "./report/insurance";
export * from "./food";
export * from "./ai";
export { closeExpiredDeadlines, deadlineState, DERIVED_RULES, syncSystemTask } from "./domain/derived";

import { registerDerivedRules } from "./domain/derived";
import { registerModuleRules } from "./domain/rules";
import { registerCommunicationRules } from "./repo/communication";
registerDerivedRules();
registerModuleRules();
registerCommunicationRules();

import type { DbAdapter } from "./db/adapter";
import type { Env } from "./env";
import type { Ctx, Via } from "./repo/entities";

/** Convenience to build a write context. */
export function makeCtx(env: Env, db: DbAdapter, userId: string | null, via: Via = "ui"): Ctx {
  return { db, clock: env.clock, newId: env.newId, userId, via };
}
export * from "./onboarding";
export * from "./mobile";
export * from "./appearance";
export * from "./repo/deductibles";
export * from "./repo/bbr";
