import { CODE_LISTS_SETTING, DISPOSAL_KINDS, HOUSEHOLD_KINDS, PAYMENT_KINDS, type EntityType } from "@ppm/core";
import {
  CLAIM_STATUS,
  COMM_CATEGORY_OPTIONS,
  COMM_CHANNEL_OPTIONS,
  COMM_DIRECTION_OPTIONS,
  COMM_STATUS_OPTIONS,
  COMPONENT_ROLE_OPTIONS,
  CONDITION_OPTIONS,
  QUALITY_OPTIONS,
  DEFECT_SEVERITY,
  DEFECT_STATUS,
  DOC_ROLES,
  EVENT_KIND_OPTIONS,
  EVENT_RESPONSE_OPTIONS,
  fieldsFor,
  INVESTMENT_KIND_OPTIONS,
  MILEAGE_PURPOSES,
  METER_KIND_OPTIONS,
  PENSION_KINDS,
  RENTAL_KIND_OPTIONS,
  TAX_DEDUCTION_OPTIONS,
  TAX_RETURN_KINDS,
  VALUATION_SOURCES,
  WO_TAX_DEDUCTION,
  PERIODS,
  POLICY_KIND,
  STOCK_OPTIONS,
  TESTAMENT_FORMS,
  TESTAMENT_KINDS,
  WO_KIND,
  WO_STATUS,
} from "./entityFields";
import { registerCodeList } from "./codeListStore";
import type { ModuleId } from "./modules";

/**
 * Every dropdown with fixed values (codes the program works with, enforced by the schema), shown
 * under Lister › Faste værdier where each value can be renamed and hidden (wish 05.12.2026).
 * Dropdowns with free values use the editable value lists (core TEXT_LISTS) instead, and
 * dropdowns of records (rooms, contacts …) use the record lists. Yes/no choices and the official
 * BBR codes are not lists the user maintains and are left out.
 */
export interface CodeListDef {
  key: string;
  label: string;
  module: ModuleId;
  options: [string, string][];
}

export const CODE_LISTS_QUERY_KEY = ["setting", CODE_LISTS_SETTING] as const;

const field = (type: EntityType, key: string): [string, string][] => {
  const options = fieldsFor(type).find((f) => f.key === key)?.options;
  if (!options) throw new Error(`No options for ${type}.${key}`);
  return options;
};

export const CODE_LISTS: CodeListDef[] = [
  { key: "property.kind", label: "Boligtyper", module: "home", options: field("property", "kind") },
  { key: "item.component_role", label: "Komponentroller", module: "home", options: COMPONENT_ROLE_OPTIONS },
  { key: "item.stock_status", label: "Lagerstatus", module: "home", options: STOCK_OPTIONS },
  { key: "item.quality", label: "Kvalitet (1-5)", module: "home", options: QUALITY_OPTIONS },
  { key: "item.condition", label: "Stand (1-5)", module: "home", options: CONDITION_OPTIONS },
  { key: "item.disposal_kind", label: "Årsager i arkivet (givet væk, solgt …)", module: "home", options: DISPOSAL_KINDS as [string, string][] },
  { key: "meter.kind", label: "Målertyper", module: "home", options: METER_KIND_OPTIONS },
  { key: "pet.species", label: "Dyrearter", module: "home", options: field("pet", "species") },
  { key: "pet.sex", label: "Køn på husdyr", module: "home", options: field("pet", "sex") },
  { key: "gift.direction", label: "Gaver: givet eller fået", module: "gifts", options: field("gift", "direction") },
  { key: "gift_card.direction", label: "Gavekort: fået eller givet", module: "gifts", options: field("gift_card", "direction") },
  { key: "household.kind", label: "Husstandsarter", module: "lists", options: field("household", "kind") },
  { key: "work_order.kind", label: "Arbejdsordretyper", module: "maintenance", options: WO_KIND },
  { key: "work_order.status", label: "Status på arbejdsordrer", module: "maintenance", options: WO_STATUS },
  { key: "defect.severity", label: "Alvor af fejl og mangler", module: "maintenance", options: DEFECT_SEVERITY },
  { key: "defect.status", label: "Status på fejl og mangler", module: "maintenance", options: DEFECT_STATUS },
  { key: "vehicle.fuel", label: "Drivmidler", module: "vehicle", options: field("vehicle", "fuel") },
  { key: "event.kind", label: "Events: invitation eller billet", module: "events", options: EVENT_KIND_OPTIONS },
  { key: "event.response", label: "Svar på invitationer", module: "events", options: EVENT_RESPONSE_OPTIONS },
  { key: "period", label: "Perioder (præmie, faste udgifter og lån)", module: "finance", options: PERIODS },
  { key: "recurring_expense.priority", label: "Prioriteter på faste udgifter", module: "finance", options: field("recurring_expense", "priority") },
  { key: "payment_channel.kind", label: "Typer af betalingskanaler", module: "finance", options: field("payment_channel", "kind") },
  { key: "loan.kind", label: "Lånetyper", module: "finance", options: field("loan", "kind") },
  { key: "pension.kind", label: "Pensionstyper", module: "finance", options: PENSION_KINDS },
  { key: "testament.kind", label: "Typer af testamente og aftaler", module: "finance", options: TESTAMENT_KINDS },
  { key: "testament.form", label: "Testamenteformer", module: "finance", options: TESTAMENT_FORMS },
  { key: "category.kind", label: "Kategorityper (udgift, indtægt, overførsel)", module: "finance", options: field("category", "kind") },
  { key: "category_rule.match_type", label: "Måder at matche kategoriregler på", module: "finance", options: field("category_rule", "match_type") },
  { key: "category.tax_deduction", label: "Fradragstyper (skat)", module: "finance", options: TAX_DEDUCTION_OPTIONS },
  { key: "work_order.tax_deduction", label: "Skattefradrag på arbejdsordrer", module: "finance", options: WO_TAX_DEDUCTION },
  { key: "tax_return.kind", label: "Skatteopgørelser (forskud, årsopgørelse)", module: "finance", options: TAX_RETURN_KINDS },
  { key: "property_valuation.source", label: "Kilder til ejendomsvurderinger", module: "finance", options: VALUATION_SOURCES },
  { key: "investment_account.kind", label: "Typer af depoter og opsparing", module: "finance", options: INVESTMENT_KIND_OPTIONS },
  { key: "mileage_trip.purpose", label: "Formål med kørsel", module: "finance", options: MILEAGE_PURPOSES },
  { key: "rental.kind", label: "Typer af udlejning", module: "finance", options: RENTAL_KIND_OPTIONS },
  { key: "rental_entry.kind", label: "Udlejning: indtægt eller udgift", module: "finance", options: field("rental_entry", "kind") },
  { key: "policy.kind", label: "Policetyper", module: "insurance", options: POLICY_KIND },
  { key: "claim.status", label: "Status på skadesager", module: "insurance", options: CLAIM_STATUS },
  { key: "health_visit.kind", label: "Typer af besøg", module: "health", options: field("health_visit", "kind") },
  { key: "health_allergy.severity", label: "Sværhedsgrader for allergier", module: "health", options: field("health_allergy", "severity") },
  { key: "document_link.role", label: "Bilagsroller", module: "documents", options: DOC_ROLES },
  { key: "comm_case.category", label: "Sagskategorier", module: "communication", options: COMM_CATEGORY_OPTIONS },
  { key: "comm_case.status", label: "Status på sager", module: "communication", options: COMM_STATUS_OPTIONS },
  { key: "comm_entry.direction", label: "Retning på henvendelser", module: "communication", options: COMM_DIRECTION_OPTIONS },
  { key: "comm_entry.channel", label: "Kanaler", module: "communication", options: COMM_CHANNEL_OPTIONS },
  { key: "item.preparedness", label: "Beredskabskategorier", module: "preparedness", options: field("item", "preparedness") },
  { key: "preparedness_place.scenario", label: "Beredskabsscenarier", module: "preparedness", options: field("preparedness_place", "scenario") },
  { key: "funeral_wish.form", label: "Begravelse eller bisættelse", module: "preparedness", options: field("funeral_wish", "form") },
  { key: "funeral_wish.ceremony", label: "Ceremoni ved begravelsen", module: "preparedness", options: field("funeral_wish", "ceremony") },
];

for (const l of CODE_LISTS) registerCodeList(l.options, l.key);
// The short labels used in the record lists share the user's names with the form's labels.
registerCodeList(HOUSEHOLD_KINDS, "household.kind");
registerCodeList(PAYMENT_KINDS, "payment_channel.kind");
