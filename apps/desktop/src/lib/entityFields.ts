import { BBR_LISTS, DEFECT_SEVERITIES, FUNERAL_CEREMONIES, FUNERAL_FORMS, DEFECT_STATUSES, PREPAREDNESS_CATEGORIES, PREPAREDNESS_LABELS, SCENARIO_LABELS, SCENARIOS, type EntityType } from "@ppm/core";
import { customLabel } from "./codeListStore";

export type FieldType = "text" | "textarea" | "date" | "money" | "number" | "select" | "ref" | "datetime" | "time" | "list" | "private" | "flag";

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: [string, string][];
  /** For type "ref": which entity and which column is shown. */
  ref?: {
    type: EntityType;
    label: string;
    where?: Record<string, string>;
    /** Filter by the value of another field in the same form, e.g. { property_id: "property_id" }. */
    whereFrom?: Record<string, string>;
    createDefaults?: Record<string, unknown>;
  };
  help?: string;
  /** For type "list": key of the editable value list (core TEXT_LISTS). */
  list?: string;
  /** Hidden in forms (set by context, e.g. person_id). */
  hidden?: boolean;
  /** Value in a new record's form when nothing else sets it. */
  defaultValue?: string;
  /** Shown only when this other field in the form has a value that is not "0" (e.g. the end date of "Privat"). */
  showIf?: string;
  /** With showIf: shown only when the other field has exactly this value. */
  showIfValue?: string;
  /** Saved as empty while hidden by showIf (otherwise a hidden field is left unchanged). */
  clearWhenHidden?: boolean;
}

/**
 * "Privat – kun synlig for mig" and the last day it is private (schemaVersion 29). The checkbox makes the
 * date visible. The help says it is not a security boundary, like private health data (spec 03).
 */
const PRIVATE_FIELDS = (what: string): FieldDef[] => [
  {
    key: "private_user_id",
    label: "Privat",
    type: "private",
    help: `Kun du kan se ${what}. Det er ikke en sikkerhedsgrænse: arkivet er ikke krypteret.`,
  },
  { key: "private_until", label: "Privat til og med", type: "date", showIf: "private_user_id", clearWhenHidden: true, help: "Fx 24.12 for en julegave. Fra dagen efter kan alle se den. Tom = indtil du fjerner fluebenet." },
];

export const SCENARIO_OPTIONS: [string, string][] = SCENARIOS.map((k) => [k, SCENARIO_LABELS[k]]);

/** Forbrugsvare and its unit (schemaVersion 31). The unit and the count show when the box is checked. */
const CONSUMABLE_FIELD: FieldDef = {
  key: "consumable",
  label: "Forbrugsvare",
  type: "flag",
  help: "Tælles på lager, fx skruer, filtre og filament. Sættes af sig selv for reservedele og forbrugsstoffer.",
};
const UNIT_FIELD: FieldDef = { key: "unit", label: "Enhed", type: "list", list: "unit", showIf: "consumable", help: "Rettes og udvides under Lister › Enheder" };

const t = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, type: "text", ...extra });
const ta = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, type: "textarea", ...extra });
const d = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, type: "date", ...extra });
const m = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, type: "money", ...extra });
const n = (key: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, type: "number", ...extra });
const s = (key: string, label: string, options: [string, string][], extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: "select",
  options,
  ...extra,
});
const r = (key: string, label: string, type: EntityType, labelCol = "name", extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: "ref",
  ref: { type, label: labelCol },
  ...extra,
});

// Skat (schemaVersion 38)
export const TAX_DEDUCTION_OPTIONS: [string, string][] = [
  ["commuting", "Befordring (kørsel til arbejde)"],
  ["service", "Servicefradrag"],
  ["green", "Grøn istandsættelse"],
  ["interest", "Renteudgifter"],
  ["union", "Fagforening"],
  ["unemployment_fund", "A-kasse"],
  ["charity", "Gaver til foreninger"],
  ["private_pension", "Private pensionsindbetalinger"],
  ["other", "Andet fradrag"],
];
export const WO_TAX_DEDUCTION: [string, string][] = [
  ["service", "Servicefradrag"],
  ["green", "Grøn istandsættelse"],
];
export const TAX_RETURN_KINDS: [string, string][] = [
  ["preliminary", "Forskudsopgørelse"],
  ["final", "Årsopgørelse"],
];
export const VALUATION_SOURCES: [string, string][] = [
  ["assessment", "Ejendomsvurdering"],
  ["preliminary", "Foreløbig vurdering"],
  ["own", "Eget skøn"],
];
export const INVESTMENT_KIND_OPTIONS: [string, string][] = [
  ["share_savings", "Aktiesparekonto"],
  ["free_funds", "Frie midler (depot)"],
  ["pension", "Pension"],
  ["child_savings", "Børneopsparing"],
  ["savings", "Opsparing"],
  ["other", "Andet"],
];
export const MILEAGE_PURPOSES: [string, string][] = [
  ["commute", "Til og fra arbejde"],
  ["business", "Erhvervsmæssig"],
  ["private", "Privat"],
];
export const RENTAL_KIND_OPTIONS: [string, string][] = [
  ["room", "Værelse"],
  ["summerhouse", "Sommerhus"],
  ["property", "Bolig"],
  ["parking", "Parkering/garage"],
  ["item", "Ting"],
  ["other", "Andet"],
];

export const CONTACT_KINDS: [string, string][] = [
  ["craftsman", "Håndværker"],
  ["shop", "Butik"],
  ["insurer", "Forsikringsselskab"],
  ["doctor", "Læge"],
  ["dentist", "Tandlæge"],
  ["workshop", "Værksted"],
  ["bank", "Bank"],
  ["other", "Andet"],
];
/** Meter kinds (schemaVersion 39); renamed and hidden under Lister › Faste værdier. */
export const METER_KIND_OPTIONS: [string, string][] = [
  ["electricity", "El"],
  ["water", "Vand"],
  ["heat", "Varme"],
  ["gas", "Gas"],
  ["other", "Andet"],
];

export const PENSION_KINDS: [string, string][] = [
  ["labour_market", "Arbejdsmarkedspension"],
  ["private", "Privat pensionsordning"],
  ["rate", "Ratepension"],
  ["life_annuity", "Livrente"],
  ["age_savings", "Aldersopsparing"],
  ["capital", "Kapitalpension"],
  ["atp", "ATP"],
  ["public", "Folkepension"],
  ["other", "Andet"],
];
export const TESTAMENT_KINDS: [string, string][] = [
  ["will", "Testamente"],
  ["mutual_will", "Gensidigt testamente"],
  ["marital_agreement", "Ægtepagt"],
  ["power_of_attorney", "Fremtidsfuldmagt"],
  ["other", "Andet"],
];
export const TESTAMENT_FORMS: [string, string][] = [
  ["notarial", "Notartestamente"],
  ["witness", "Vidnetestamente"],
  ["emergency", "Nødtestamente"],
  ["other", "Andet"],
];
export const WO_STATUS: [string, string][] = [
  ["registered", "Registreret"],
  ["quote_requested", "Tilbud indhentet"],
  ["ordered", "Bestilt"],
  ["done", "Udført"],
  ["invoiced", "Faktureret"],
  ["closed", "Afsluttet"],
  ["cancelled", "Annulleret"],
];
export const DEFECT_SEVERITY: [string, string][] = DEFECT_SEVERITIES;
export const DEFECT_STATUS: [string, string][] = DEFECT_STATUSES;
export const WO_KIND: [string, string][] = [
  ["repair", "Reparation"],
  ["service", "Service"],
  ["damage", "Skade"],
  ["improvement", "Forbedring"],
  ["inspection", "Eftersyn"],
];
export const POLICY_KIND: [string, string][] = [
  ["home_contents", "Indbo"],
  ["building", "Hus/bygning"],
  ["car", "Bil"],
  ["accident", "Ulykke"],
  ["health", "Sundhed"],
  ["life", "Liv"],
  ["travel", "Rejse"],
  ["change_of_ownership", "Ejerskifte"],
  ["pet", "Dyr"],
  ["other", "Andet"],
];
export const PERIODS: [string, string][] = [
  ["month", "Måned"],
  ["quarter", "Kvartal"],
  ["half_year", "Halvår"],
  ["year", "År"],
];
export const CLAIM_STATUS: [string, string][] = [
  ["reported", "Anmeldt"],
  ["in_progress", "Under behandling"],
  ["approved", "Godkendt"],
  ["rejected", "Afvist"],
  ["paid", "Udbetalt"],
  ["closed", "Lukket"],
];
export const DOC_ROLES: [string, string][] = [
  ["receipt", "Kvittering"],
  ["invoice", "Faktura"],
  ["quote", "Tilbud"],
  ["photo", "Foto"],
  ["photo_before", "Foto før"],
  ["photo_after", "Foto efter"],
  ["manual", "Manual"],
  ["policy_terms", "Policevilkår"],
  ["warranty", "Garantibevis"],
  ["contract", "Kontrakt/aftale"],
  ["certificate", "Certifikat/attest"],
  ["report", "Rapport"],
  ["letter", "Brev"],
  ["ticket", "Billet"],
  ["invitation", "Invitation"],
  ["other", "Andet"],
];

// Events (schemaVersion 40)
export const EVENT_KIND_OPTIONS: [string, string][] = [
  ["invitation", "Invitation"],
  ["ticket", "Billet"],
  ["other", "Andet"],
];
export const EVENT_RESPONSE_OPTIONS: [string, string][] = [
  ["pending", "Mangler svar"],
  ["yes", "Ja, vi kommer"],
  ["maybe", "Måske"],
  ["no", "Nej tak"],
];
const INVITATION_ONLY = { showIf: "kind", showIfValue: "invitation" };
const TICKET_ONLY = { showIf: "kind", showIfValue: "ticket" };

export const COMM_CATEGORY_OPTIONS: [string, string][] = [
  ["assessment", "Udredning"],
  ["municipality", "Kommune"],
  ["job_search", "Jobsøgning"],
  ["employment", "Arbejdsplads"],
  ["school", "Skole og dagtilbud"],
  ["ppr", "PPR"],
  ["bank", "Bank"],
  ["complaint", "Reklamation"],
  ["health", "Sundhed"],
  ["housing", "Bolig og udlejer"],
  ["insurance", "Forsikring"],
  ["authority", "Anden myndighed"],
  ["other", "Andet"],
];
export const COMM_STATUS_OPTIONS: [string, string][] = [
  ["open", "Åben"],
  ["waiting", "Afventer svar"],
  ["closed", "Afsluttet"],
];
export const COMM_DIRECTION_OPTIONS: [string, string][] = [
  ["in", "Modtaget"],
  ["out", "Sendt"],
  ["note", "Note"],
];
export const COMM_CHANNEL_OPTIONS: [string, string][] = [
  ["email", "E-mail"],
  ["letter", "Brev"],
  ["digital_post", "Digital Post"],
  ["phone", "Telefon"],
  ["meeting", "Møde"],
  ["sms", "Sms"],
  ["portal", "Portal eller selvbetjening"],
  ["other", "Andet"],
];

export const COMPONENT_ROLE_OPTIONS: [string, string][] = [
  ["part", "Indbygget del"],
  ["accessory", "Tilbehør"],
  ["consumable", "Forbrugsstof"],
  ["spare_part", "Reservedel"],
];
export const STOCK_OPTIONS: [string, string][] = [
  ["in_stock", "På lager"],
  ["used", "Brugt"],
  ["to_buy", "Skal købes"],
];

/** The form for a component of an item (Komponenter → Tilføj komponent). */
/** Rating of an item or component (schemaVersion 41): 5 is best, empty = not rated. */
export const QUALITY_OPTIONS: [string, string][] = [
  ["5", "5 – Fremragende"],
  ["4", "4 – God"],
  ["3", "3 – Middel"],
  ["2", "2 – Under middel"],
  ["1", "1 – Dårlig"],
];
export const CONDITION_OPTIONS: [string, string][] = [
  ["5", "5 – Som ny"],
  ["4", "4 – God stand"],
  ["3", "3 – Brugt"],
  ["2", "2 – Slidt"],
  ["1", "1 – Meget slidt eller defekt"],
];
const RATING_FIELDS: FieldDef[] = [
  s("quality", "Kvalitet (1-5)", QUALITY_OPTIONS),
  s("condition", "Stand (1-5)", CONDITION_OPTIONS),
  t("rating_note", "Note til kvalitet og stand"),
];

export const COMPONENT_FIELDS: FieldDef[] = [
  t("name", "Navn", { required: true }),
  s("component_role", "Rolle", COMPONENT_ROLE_OPTIONS, { required: true }),
  t("part_number", "Varenummer"),
  CONSUMABLE_FIELD,
  UNIT_FIELD,
  n("quantity", "Antal"),
  s("stock_status", "Lagerstatus", STOCK_OPTIONS, { help: "For reservedele og forbrugsstoffer" }),
  r("location_id", "Placering", "location"),
  t("brand", "Mærke"),
  t("model", "Model"),
  t("serial_number", "Serienummer"),
  d("purchase_date", "Købsdato"),
  m("purchase_price_minor", "Købspris"),
  t("vendor_name", "Forhandler"),
  ...RATING_FIELDS,
  ta("notes", "Noter"),
];

const bbr = (key: keyof typeof BBR_LISTS, label: string): FieldDef => s(key, label, BBR_LISTS[key].map(([k, v]) => [k, v] as [string, string]));

/** The property's own BBR data, edited from Boliger og rum › BBR (migration 0022). */
export const PROPERTY_BBR_FIELDS: FieldDef[] = [
  t("bfe_number", "BFE-nummer", { help: "Står øverst på BBR-meddelelsen og i tingbogen" }),
  t("cadastral_number", "Matrikelnummer og ejerlav", { help: "Fx 12a Eksempelby By, Eksempel" }),
  t("municipality", "Kommune"),
  n("plot_area_m2", "Grundareal (m²)"),
  d("bbr_date", "BBR-meddelelsens dato", { help: "Datoen på den BBR-meddelelse, du har tastet efter" }),
];

export const FIELDS: Partial<Record<EntityType, FieldDef[]>> = {
  property: [
    t("name", "Navn", { required: true }),
    t("address", "Adresse"),
    s("kind", "Type", [["house", "Hus"], ["apartment", "Lejlighed"], ["summerhouse", "Sommerhus"], ["other", "Andet"]], { required: true }),
    s("owned", "Ejerforhold", [["1", "Ejer"], ["0", "Lejer"]]),
    d("purchase_date", "Købt"),
    m("purchase_price_minor", "Købspris", { help: "Bruges under Økonomi › Skat › Bolig sammen med forbedringerne, fx hvis du sælger." }),
    ta("notes", "Noter"),
  ],
  location: [
    r("property_id", "Bolig", "property", "name", { required: true }),
    t("name", "Navn", { required: true, help: "Fx Køkken, Kælder, Have, Skab A eller Julepynt-kasse" }),
    {
      key: "kind",
      label: "Opbevaringstype",
      type: "list",
      list: "storage_kind",
      help: "Tom for et rum eller område. Vælg en type for fx et skab, en hylde, en flyttekasse eller en bøtte. Typerne rettes under Lister.",
    },
    r("parent_id", "Ligger i", "location", "name", {
      ref: { type: "location", label: "name", whereFrom: { property_id: "property_id" } },
      help: "Det rum eller den opbevaring, stedet ligger i. Skal udfyldes for en opbevaring. Tom for et almindeligt rum.",
    }),
    { key: "grab_bag", label: "Beredskabstaske", type: "flag", showIf: "kind", help: "Husstandens taske, der skal med, hvis I skal forlade hjemmet. Vises under Beredskab." },
  ],
  item: [
    t("name", "Navn", { required: true }),
    { key: "category", label: "Kategori", type: "list", list: "item_category" },
    r("location_id", "Placering", "location"),
    t("brand", "Mærke"),
    t("model", "Model"),
    t("serial_number", "Serienummer"),
    d("purchase_date", "Købsdato"),
    m("purchase_price_minor", "Købspris"),
    r("vendor_contact_id", "Forhandler (virksomhed)", "contact", "name", { ref: { type: "contact", label: "name", createDefaults: { kind: "shop" } } }),
    t("vendor_name", "Forhandler (tekst)"),
    d("warranty_until", "Garanti til"),
    d("complaint_until", "Reklamationsret til"),
    n("useful_life_years", "Levetid (år)", { help: "Bruges til at anslå, hvad genstanden er værd nu (afskrivning). Tom = standard for kategorien, fx 10 år for hvidevarer og 5 for elektronik. 0 = afskrives ikke, fx smykker og kunst." }),
    ...RATING_FIELDS,
    ta("notes", "Noter"),
    r("parent_item_id", "Del af (anden genstand)", "item", "name", { help: "Fx at en hotend hører til 3D-printeren" }),
    s("component_role", "Rolle i den anden genstand", COMPONENT_ROLE_OPTIONS),
    CONSUMABLE_FIELD,
    UNIT_FIELD,
    n("quantity", "Antal på lager", { showIf: "consumable", help: "Ret op og ned med note under fanen Lager." }),
    s("preparedness", "Beredskab", PREPAREDNESS_CATEGORIES.map((c) => [c, PREPAREDNESS_LABELS[c]]), {
      help: "Del af husstandens 3-døgns beredskab. Vand angives i liter, mad i døgnrationer. Bliver automatisk en forbrugsvare.",
    }),
    d("expiry_date", "Holdbar til", { help: "Sidste holdbarhedsdag. For beredskabsvarer kommer en påmindelse 30 dage før." }),
    ...PRIVATE_FIELDS("genstanden, dens komponenter, bilag og posteringer"),
  ],
  person: [
    t("name", "Navn", { required: true }),
    r("household_id", "Husstand", "household", "name", { help: "Fx jeres eget hjem eller bedsteforældrenes. En ekstern husstand regnes som uden for husstanden." }),
    s("household", "Hører til", [["1", "Husstanden"], ["0", "Uden for husstanden (familie, venner, naboer)"]], { required: true, defaultValue: "1", help: "Bruges, når der ikke er valgt en husstand." }),
    t("relation", "Relation", { help: "Fx mig, partner, barn, mor, ven, nabo" }),
    d("birth_date", "Fødselsdato"),
    n("birth_year", "Fødselsår", { help: "Hvis kun året kendes. Udfyldes automatisk ud fra fødselsdatoen." }),
    t("phone", "Telefon"),
    t("email", "E-mail"),
    ta("address", "Adresse"),
    ta("notes", "Noter"),
  ],
  preparedness_contact: [
    t("name", "Navn", { required: true }),
    t("role", "Rolle", { help: "Fx nabo, bedsteforældre, elselskab eller vandværk" }),
    t("phone", "Telefon", { help: "Tom = telefonnummeret fra personen eller virksomheden" }),
    r("person_id", "Person", "person"),
    r("contact_id", "Virksomhed", "contact"),
    { key: "on_child_card", label: "På kontaktkortet til børn", type: "flag" },
  ],
  preparedness_place: [
    t("label", "Hvad", { required: true, help: "Fx Hovedhane, Sikringer, Stopventil, Gashane, Brandslukker" }),
    s("scenario", "Scenarie", SCENARIO_OPTIONS, { help: "Tom = gælder alle scenarier" }),
    r("building_part_id", "Bygningsdel", "building_part"),
    r("location_id", "Rum eller opbevaring", "location"),
    r("item_id", "Genstand", "item"),
    ta("note", "Note"),
  ],
  // Beredskab: køreplaner (schemaVersion 37).
  funeral_wish: [
    { key: "person_id", label: "Person", type: "ref", ref: { type: "person", label: "name" }, hidden: true },
    s("form", "Begravelse eller bisættelse", Object.entries(FUNERAL_FORMS)),
    s("ceremony", "Ceremoni", Object.entries(FUNERAL_CEREMONIES)),
    t("place", "Sted for ceremonien", { help: "Fx sognekirken, et kapel eller hjemme" }),
    t("resting_place", "Gravsted", { help: "Fx familiegravstedet, urnehave, skovbegravelse eller askespredning over havet" }),
    ta("music", "Musik og salmer"),
    r("undertaker_contact_id", "Bedemand", "contact", "name", { ref: { type: "contact", label: "name", createDefaults: { kind: "other" } } }),
    ta("wishes", "Øvrige ønsker"),
    { key: "registered", label: "Ønskerne er også registreret hos myndighederne (borger.dk)", type: "flag" },
  ],
  death_notify: [
    t("name", "Navn", { required: true }),
    t("relation", "Relation", { help: "Fx søster, ven, arbejdsgiver, foreningen" }),
    t("phone", "Telefon", { help: "Tom = telefonnummeret fra personen eller virksomheden" }),
    t("email", "E-mail"),
    r("notify_person_id", "Person", "person"),
    r("contact_id", "Virksomhed eller kontakt", "contact"),
    r("person_id", "Ved dødsfald for", "person", "name", { ref: { type: "person", label: "name", where: { household: "1" } }, help: "Tom = ved dødsfald i husstanden" }),
    ta("note", "Note"),
  ],
  household: [
    t("name", "Navn", { required: true }),
    s("kind", "Art", [["internal", "Intern – vores egen husstand"], ["external", "Ekstern – andres husstand (familie, venner, naboer)"]], { required: true, defaultValue: "internal" }),
    ta("address", "Adresse"),
    ta("notes", "Noter"),
  ],
  payment_channel: [
    t("name", "Navn", { required: true, help: "Fx \"Betalingsservice\", \"MobilePay – Annas telefon\" eller \"Visa-kort\"" }),
    s("kind", "Type", [["betalingsservice", "Betalingsservice (PBS)"], ["mobilepay", "MobilePay"], ["paypal", "PayPal"], ["card", "Betalingskort"], ["bank_transfer", "Bankoverførsel"], ["invoice", "Faktura"], ["cash", "Kontant"], ["other", "Andet"]], { required: true, defaultValue: "betalingsservice" }),
    r("account_id", "Trækkes fra konto", "account"),
    ta("notes", "Noter"),
  ],
  pet: [
    t("name", "Navn", { required: true }),
    s("species", "Art", [["dog", "Hund"], ["cat", "Kat"], ["horse", "Hest"], ["rabbit", "Kanin"], ["bird", "Fugl"], ["other", "Andet"]], { required: true }),
    t("breed", "Race"),
    s("sex", "Køn", [["female", "Hun"], ["male", "Han"]]),
    d("birth_date", "Født"),
    t("chip_number", "Chipnummer"),
    r("owner_person_id", "Ejer", "person", "name", { ref: { type: "person", label: "name", where: { household: "1" } } }),
    r("vet_contact_id", "Dyrlæge", "contact", "name", { ref: { type: "contact", label: "name", createDefaults: { kind: "other" } } }),
    ta("notes", "Noter"),
  ],
  item_part: [t("name", "Navn", { required: true }), t("part_number", "Varenummer"), t("serial_number", "Serienummer"), t("vendor", "Leverandør"), ta("notes", "Noter")],
  lending: [
    r("item_id", "Genstand", "item"),
    t("title", "Eller beskriv tingen", { help: "Hvis tingen ikke er registreret som genstand, fx \"Brætspil\"" }),
    r("borrower_person_id", "Låner (person)", "person", "name", { ref: { type: "person", label: "name", createDefaults: { household: 0 } } }),
    r("borrower_contact_id", "Låner (virksomhed)", "contact", "name", { ref: { type: "contact", label: "name", createDefaults: { kind: "other" } } }),
    t("borrower_name", "Eller lånerens navn"),
    d("lent_date", "Udlånt", { required: true }),
    d("due_date", "Afleveres senest"),
    d("returned_date", "Afleveret"),
    ta("notes", "Noter"),
  ],
  property_building: [
    r("property_id", "Bolig", "property", "name", { required: true }),
    t("name", "Navn", { required: true, help: "Fx Stuehus, Garage, Carport eller Udhus" }),
    n("bbr_building_number", "Bygningsnummer i BBR"),
    bbr("use_code", "Anvendelse"),
    n("construction_year", "Opførelsesår"),
    n("rebuild_year", "Om- eller tilbygningsår"),
    n("built_area_m2", "Bebygget areal (m²)"),
    n("total_floor_area_m2", "Samlet bygningsareal (m²)"),
    n("residential_area_m2", "Boligareal (m²)"),
    n("commercial_area_m2", "Erhvervsareal (m²)"),
    n("basement_area_m2", "Kælder (m²)"),
    n("attic_area_m2", "Udnyttet tagetage (m²)"),
    n("floors", "Antal etager"),
    bbr("wall_material", "Ydervæggens materiale"),
    bbr("roof_material", "Tagdækning"),
    bbr("heating_installation", "Varmeinstallation"),
    bbr("heating_medium", "Opvarmningsmiddel"),
    bbr("supplementary_heating", "Supplerende varme"),
    bbr("water_supply", "Vandforsyning"),
    bbr("drainage", "Afløbsforhold"),
    n("units", "Antal boligenheder"),
    n("rooms", "Antal værelser"),
    n("toilets", "Antal toiletter"),
    n("bathrooms", "Antal badeværelser"),
    ta("notes", "Noter"),
  ],
  building_part: [
    r("property_id", "Bolig", "property", "name", { required: true }),
    t("name", "Navn", { required: true, help: "Fx Regnvandsbrønd, Tag, Varmepumpe" }),
    { key: "kind", label: "Type", type: "list", list: "building_part_kind" },
    d("installed_date", "Installeret"),
    t("brand", "Mærke"),
    t("model", "Model"),
    t("serial_number", "Serienummer"),
    ta("notes", "Noter"),
  ],
  contact: [
    t("name", "Navn", { required: true }),
    // The user's own types from Lister › Virksomhedstyper (migration 0028); core sets kind from it.
    { key: "company_type", label: "Type", type: "list", list: "company_type" },
    r("parent_id", "Under (valgfrit)", "contact", "name", {
      help: "Fx en afdeling under en virksomhed eller en sagsbehandler under kommunen. Lad stå tom for en virksomhed, myndighed eller institution.",
    }),
    t("role", "Rolle eller stilling", { help: "Fx Sagsbehandler, Klasselærer eller Kundeservice" }),
    t("cvr", "CVR-nummer", { help: "8 cifre" }),
    ta("address", "Adresse"),
    t("phone", "Telefon"),
    t("email", "E-mail"),
    t("website", "Hjemmeside"),
    ta("notes", "Noter"),
  ],
  work_order: [
    t("title", "Titel", { required: true }),
    s("kind", "Type", WO_KIND, { required: true }),
    s("status", "Status", WO_STATUS),
    ta("description", "Beskrivelse"),
    r("contact_id", "Håndværker/værksted", "contact", "name", { ref: { type: "contact", label: "name", createDefaults: { kind: "craftsman" } } }),
    d("reported_date", "Registreret", { required: true }),
    d("completed_date", "Udført"),
    m("cost_minor", "Omkostning"),
    n("odometer_km", "Km-stand", { help: "Kun for biler" }),
    s("tax_deduction", "Skattefradrag", WO_TAX_DEDUCTION, { help: "Servicefradrag (fx rengøring, havearbejde, vinduespudsning) eller grøn istandsættelse (fx varmepumpe, efterisolering). Fakturaen skal være betalt elektronisk." }),
    m("labour_minor", "Arbejdsløn uden moms", { showIf: "tax_deduction", help: "Kun arbejdslønnen giver fradrag – ikke materialer og kørsel. Står på fakturaen." }),
    r("tax_person_id", "Trækkes fra af", "person", "name", { showIf: "tax_deduction", help: "Den person, der indberetter fradraget på skat.dk." }),
  ],
  defect: [
    r("item_id", "Genstand eller komponent", "item", "name", { required: true }),
    t("title", "Fejl eller mangel", { required: true }),
    s("severity", "Alvor", DEFECT_SEVERITY, { required: true, defaultValue: "minor" }),
    s("status", "Status", DEFECT_STATUS, { required: true, defaultValue: "open" }),
    d("found_date", "Fundet", { required: true }),
    d("resolved_date", "Udbedret/lukket", { help: "Sættes til i dag, når status bliver Udbedret eller Accepteret, hvis feltet er tomt." }),
    ta("description", "Beskrivelse"),
    r("work_order_id", "Arbejdsordre", "work_order", "title", { help: "Arbejdsordren, der udbedrer fejlen." }),
    d("complaint_date", "Reklameret", { help: "Datoen, du reklamerede over fejlen til sælgeren." }),
    r("claim_id", "Forsikringsskade", "claim", "description"),
  ],
  gift: [
    s("direction", "Retning", [["given", "Givet"], ["received", "Fået"]], { required: true, defaultValue: "given" }),
    r("person_id", "Person", "person", "name", { required: true, ref: { type: "person", label: "name", createDefaults: { household: 0 } } }),
    t("title", "Gave", { required: true }),
    { key: "occasion", label: "Anledning", type: "list", list: "gift_occasion" },
    d("gift_date", "Dato", { required: true }),
    m("amount_minor", "Pris"),
    r("item_id", "Genstand (modtaget gave)", "item"),
    ta("notes", "Noter"),
    ...PRIVATE_FIELDS("gaven og den genstand, den peger på"),
  ],
  gift_card: [
    s("direction", "Retning", [["received", "Fået"], ["given", "Givet"]], { required: true, defaultValue: "received" }),
    t("title", "Gavekort til", { required: true, help: "Butikken, kæden eller oplevelsen" }),
    m("amount_minor", "Beløb"),
    m("balance_minor", "Restbeløb", { showIf: "direction", showIfValue: "received", help: "Tomt = hele beløbet" }),
    t("card_code", "Kode eller kortnummer"),
    t("card_pin", "Pinkode", { help: "Koderne deles aldrig med AI og kan ikke søges frem. Arkivet er ikke krypteret." }),
    d("card_date", "Fået eller givet den"),
    d("expiry_date", "Udløber"),
    r("person_id", "Fra eller til", "person", "name", { ref: { type: "person", label: "name", createDefaults: { household: 0 } } }),
    { key: "occasion", label: "Anledning", type: "list", list: "gift_occasion" },
    r("location_id", "Placering", "location", "name", { help: "Rummet eller skuffen, hvor kortet ligger" }),
    t("location_note", "Hvor ligger det helt præcist", { help: "Fx i pungen, i mailen eller i en app" }),
    ta("notes", "Noter"),
    ...PRIVATE_FIELDS("gavekortet og dets billeder"),
  ],
  vehicle: [
    t("name", "Navn", { required: true }),
    t("registration", "Nummerplade"),
    t("vin", "Stelnummer"),
    t("make", "Mærke"),
    t("model", "Model"),
    n("model_year", "Årgang"),
    d("first_registration_date", "Første registrering"),
    s("fuel", "Drivmiddel", [["petrol", "Benzin"], ["diesel", "Diesel"], ["electric", "El"], ["hybrid", "Hybrid"], ["plugin_hybrid", "Plugin-hybrid"], ["other", "Andet"]]),
    d("purchase_date", "Købsdato"),
    m("purchase_price_minor", "Købspris"),
    ta("notes", "Noter"),
  ],
  meter: [
    t("name", "Navn", { required: true, help: "Fx \"Elmåler\" eller \"Vandmåler i bryggerset\"" }),
    s("kind", "Måler for", METER_KIND_OPTIONS, { required: true, defaultValue: "electricity" }),
    t("unit", "Enhed", { required: true, defaultValue: "kWh", help: "Fx kWh for el, m³ for vand og gas, MWh eller kWh for fjernvarme" }),
    r("property_id", "Bolig", "property"),
    t("meter_number", "Målernummer"),
    ta("notes", "Noter"),
  ],
  odometer_reading: [d("reading_date", "Dato", { required: true }), n("km", "Km", { required: true })],
  policy: [
    t("title", "Titel", { required: true }),
    s("kind", "Type", POLICY_KIND, { required: true }),
    r("insurer_contact_id", "Selskab (virksomhed)", "contact", "name", { ref: { type: "contact", label: "name", createDefaults: { kind: "insurer" } } }),
    t("insurer_name", "Selskab (tekst)"),
    t("policy_number", "Policenummer"),
    t("claims_phone", "Skadetelefon", { help: "Kommer med i nødmappen under Beredskab. Tom = selskabets telefonnummer." }),
    m("premium_minor", "Præmie"),
    s("premium_period", "Betales pr.", PERIODS),
    d("start_date", "Start"),
    d("renewal_date", "Fornyelse", { help: "Valgfri. Udfyldes den, minder PPM dig om fornyelsen." }),
    m("deductible_minor", "Selvrisiko pr. skade", { help: "Betales ved hver skade eller behandling." }),
    m("annual_deductible_minor", "Samlet selvrisiko pr. periode", { help: "Fx 1.000 kr. på en tandforsikring: opbruges af flere behandlinger, derefter dækker policen resten af perioden." }),
    m("coverage_sum_minor", "Dækningssum", { help: "Bruges til advarslen om underforsikring." }),
    m("claim_cap_minor", "Maks. dækning pr. skade"),
    m("period_cap_minor", "Maks. dækning pr. periode"),
    t("period_reset_md", "Perioden starter", { help: "Dag og måned som MM-DD, fx 01-01 (standard) eller policens fornyelsesdag." }),
    ta("notes", "Noter"),
  ],
  policy_section: [
    t("name", "Underpunkt", { required: true, help: "Fx \"Tandrensning\", \"Krone\" eller \"Cykeltyveri\"" }),
    m("deductible_minor", "Selvrisiko pr. skade", { help: "Tom = policens selvrisiko. 0 = gratis." }),
    s("annual_deductible", "Tæller med i den samlede selvrisiko", [["1", "Ja"], ["0", "Nej – uden om den samlede selvrisiko"]], { required: true, defaultValue: "1" }),
    m("claim_cap_minor", "Maks. dækning pr. skade", { help: "Tom = policens loft." }),
    ta("notes", "Noter"),
  ],
  claim: [
    d("incident_date", "Skadesdato", { required: true }),
    ta("description", "Beskrivelse"),
    t("claim_number", "Skadenummer"),
    m("amount_minor", "Beløb", { help: "Skadens eller behandlingens pris før selvrisiko." }),
    r("section_id", "Underpunkt", "policy_section", "name", { ref: { type: "policy_section", label: "name", whereFrom: { policy_id: "policy_id" } } }),
    s("status", "Status", CLAIM_STATUS, { required: true, defaultValue: "reported" }),
    m("payout_minor", "Udbetaling", { help: "Det, selskabet faktisk udbetaler. Tom = beregnes ud fra selvrisiko og loft." }),
  ],
  account: [t("name", "Navn", { required: true }), t("bank", "Bank"), t("last4", "Sidste 4 cifre", { help: "Kun de sidste fire cifre" })],
  recurring_expense: [
    t("name", "Navn", { required: true }),
    r("category_id", "Kategori", "category"),
    m("amount_minor", "Beløb", { required: true }),
    s("amount_variable", "Beløbet er", [["0", "Fast"], ["1", "Variabelt (skøn, fx el og varme)"]], { required: true }),
    s("period", "Pr.", PERIODS, { required: true }),
    d("next_date", "Næste betaling"),
    d("binding_until", "Binding til"),
    d("end_date", "Slutter", { help: "Sidste betaling, fx når en aftale udløber. Derefter tælles udgiften ikke med." }),
    r("property_id", "Bolig", "property"),
    r("vehicle_id", "Bil", "vehicle"),
    r("contact_id", "Leverandør", "contact", "name", { ref: { type: "contact", label: "name", createDefaults: { kind: "other" } } }),
    r("policy_id", "Police", "policy", "title"),
    r("payment_channel_id", "Betales med", "payment_channel", "name", { help: "Fx Betalingsservice, MobilePay eller kort. Kanalen kan pege på kontoen, der trækkes fra." }),
    s("priority", "Prioritet", [["5", "5 – Obligatorisk"], ["4", "4 – Vigtig"], ["3", "3 – Nyttig"], ["2", "2 – Rart at have"], ["1", "1 – Kan undværes"]], {
      help: "Hvor nødvendig er udgiften? 5 = obligatorisk (fx husleje), 1 = kan undværes (fx en ekstra streamingtjeneste).",
    }),
    { key: "subscription_type", label: "Abonnementstype", type: "list", list: "subscription_type", help: "Vælg en type for et digitalt abonnement, så står det også under Abonnementer. Tom = almindelig fast udgift. Typerne rettes under Lister." },
    t("subscription_plan", "Pakke", { showIf: "subscription_type", help: "Fx Familie, Premium eller 200 GB" }),
    t("subscription_url", "Administreres på", { showIf: "subscription_type", help: "Siden, hvor abonnementet ændres eller opsiges, fx https://…" }),
    d("trial_until", "Gratis prøveperiode til", { showIf: "subscription_type", help: "Du får en opgave en uge før, så du kan nå at opsige." }),
    ta("notes", "Noter"),
  ],
  loan: [
    t("name", "Navn", { required: true }),
    s("kind", "Type", [["mortgage", "Realkreditlån"], ["bank", "Banklån"], ["car", "Billån"], ["student", "SU-lån"], ["consumer", "Forbrugslån"], ["private", "Privat lån"], ["other", "Andet"]], { required: true }),
    r("lender_contact_id", "Långiver", "contact", "name", { ref: { type: "contact", label: "name", createDefaults: { kind: "bank" } } }),
    t("loan_number", "Lånenummer"),
    m("principal_minor", "Hovedstol (oprindeligt lånt)"),
    m("balance_minor", "Restgæld"),
    d("balance_date", "Restgæld pr."),
    n("interest_rate", "Rente (% pr. år)"),
    m("payment_minor", "Ydelse"),
    s("payment_period", "Ydelse pr.", PERIODS, { required: true }),
    d("start_date", "Startdato"),
    d("end_date", "Sidste ydelse"),
    r("property_id", "Bolig", "property"),
    r("vehicle_id", "Bil", "vehicle"),
    r("account_id", "Betales fra konto", "account"),
    ta("notes", "Noter"),
  ],
  pension: [
    t("name", "Navn", { required: true, help: "Fx \"Arbejdsmarkedspension\" eller \"Ratepension i banken\". Tallene står på PensionsInfo.dk." }),
    r("person_id", "Ejer", "person"),
    s("kind", "Type", PENSION_KINDS, { required: true }),
    r("provider_contact_id", "Pensionsselskab", "contact", "name", { ref: { type: "contact", label: "name", createDefaults: { kind: "other" } } }),
    t("policy_number", "Police-/aftalenummer"),
    m("value_minor", "Depotværdi"),
    d("value_date", "Værdi pr.", { help: "Datoen på oversigten fra PensionsInfo eller selskabet." }),
    m("contribution_monthly_minor", "Indbetaling pr. måned"),
    m("payout_monthly_minor", "Forventet udbetaling pr. måned", { help: "Før skat, som PensionsInfo viser den." }),
    n("payout_start_age", "Udbetaling fra alder"),
    d("payout_start_date", "Udbetaling fra dato", { help: "Brug enten alder eller dato." }),
    n("payout_years", "Udbetales i antal år", { help: "Tom = livsvarig eller ukendt." }),
    m("death_cover_minor", "Dækning ved død"),
    m("disability_monthly_minor", "Tab af erhvervsevne pr. måned"),
    m("critical_illness_minor", "Kritisk sygdom"),
    ta("beneficiaries", "Begunstigede"),
    ta("notes", "Noter"),
  ],
  testament: [
    t("title", "Titel", { required: true, help: "Fx \"Gensidigt testamente 2024\"." }),
    s("kind", "Type", TESTAMENT_KINDS, { required: true }),
    r("person_id", "Person", "person"),
    r("co_person_id", "Medtestator", "person", "name", { help: "Den anden part ved gensidigt testamente eller ægtepagt." }),
    s("form", "Form", TESTAMENT_FORMS),
    d("signed_date", "Underskrevet"),
    s("registered", "Registreret", [["0", "Nej"], ["1", "Ja, i Centralregistret for Testamenter"]], { required: true, defaultValue: "0" }),
    t("storage_location", "Originalen opbevares", { help: "Fx \"Notaren i Aarhus\", \"Bankboks\" eller \"Advokaten\"." }),
    r("lawyer_contact_id", "Advokat", "contact", "name", { ref: { type: "contact", label: "name", createDefaults: { kind: "other" } } }),
    r("executor_contact_id", "Ønsket bobestyrer", "contact", "name", { ref: { type: "contact", label: "name", createDefaults: { kind: "other" } } }),
    ta("heirs", "Arvinger og fordeling"),
    d("review_date", "Gennemgå igen", { help: "Fx efter flytning, skilsmisse, nyt barn eller hvert femte år." }),
    d("revoked_date", "Tilbagekaldt", { help: "Tom = gældende." }),
    ta("notes", "Noter"),
  ],
  health_visit: [
    d("visit_date", "Dato", { required: true }),
    s("kind", "Type", [["gp", "Egen læge"], ["dentist", "Tandlæge"], ["specialist", "Speciallæge"], ["hospital", "Hospital"], ["physio", "Fysioterapeut"], ["other", "Andet"]], { required: true }),
    r("contact_id", "Behandler", "contact", "name", { ref: { type: "contact", label: "name", createDefaults: { kind: "doctor" } } }),
    t("reason", "Årsag"),
    ta("notes", "Noter"),
    t("referral", "Henvisning"),
  ],
  health_screening: [t("name", "Screening", { required: true }), d("screening_date", "Dato"), t("result", "Resultat"), d("next_due_date", "Næste gang"), ta("notes", "Noter")],
  health_vaccination: [t("vaccine", "Vaccine", { required: true }), t("dose", "Dosis"), d("given_date", "Givet", { required: true }), d("next_due_date", "Næste gang"), ta("notes", "Noter")],
  health_medication: [
    t("name", "Medicin", { required: true }),
    t("strength", "Styrke"),
    t("dosage", "Dosering"),
    d("start_date", "Start"),
    d("end_date", "Slut"),
    d("prescription_renewal_date", "Forny recept"),
    ta("notes", "Noter"),
  ],
  health_allergy: [t("substance", "Stof", { required: true }), t("reaction", "Reaktion"), s("severity", "Sværhedsgrad", [["mild", "Mild"], ["moderate", "Moderat"], ["severe", "Svær"]])],
  health_diagnosis: [
    t("name", "Diagnose", { required: true }),
    t("code", "Kode", { help: "Fx ICD-10-koden fra journalen (J45). Valgfri." }),
    d("diagnosed_date", "Stillet"),
    r("contact_id", "Stillet af", "contact", "name", { ref: { type: "contact", label: "name", createDefaults: { kind: "doctor" } } }),
    d("end_date", "Ophørt", { help: "Tom = aktiv diagnose." }),
    ta("notes", "Noter"),
  ],
  health_measurement: [t("type", "Type", { required: true, help: "Fx Blodtryk (systolisk), Vægt" }), n("value", "Værdi", { required: true }), t("unit", "Enhed", { required: true }), { key: "measured_at", label: "Tidspunkt", type: "datetime", required: true }, t("note", "Note")],
  budget: [n("year", "År", { required: true }), t("name", "Navn", { required: true })],
  budget_line: [r("category_id", "Kategori", "category", "name", { required: true }), n("month", "Måned (tom = hver måned)"), m("amount_minor", "Beløb", { required: true })],
  category_rule: [
    s("match_type", "Match", [["contains", "Indeholder"], ["starts_with", "Starter med"], ["regex", "Regulært udtryk"]], { required: true }),
    t("pattern", "Mønster", { required: true }),
    r("category_id", "Kategori", "category", "name", { required: true }),
    n("priority", "Prioritet (lavest vinder)"),
  ],
  recipe: [
    t("name", "Navn", { required: true }),
    n("servings", "Portioner", { required: true }),
    n("prep_minutes", "Tid (minutter)"),
    m("estimated_cost_minor", "Anslået pris (hele opskriften)"),
    ta("description", "Beskrivelse"),
    ta("instructions", "Fremgangsmåde"),
  ],
  comm_case: [
    t("title", "Titel", { required: true, help: "Fx Udredning af Emil, Kontanthjælp eller Reklamation over vaskemaskine" }),
    s("category", "Kategori", COMM_CATEGORY_OPTIONS, { required: true, defaultValue: "other" }),
    s("status", "Status", COMM_STATUS_OPTIONS, { defaultValue: "open" }),
    r("contact_id", "Instans", "contact", "name", { ref: { type: "contact", label: "name", createDefaults: { kind: "other" } }, help: "Kommunen, skolen, banken eller virksomheden" }),
    r("person_id", "Vedrører", "person", "name", { ref: { type: "person", label: "name", where: { household: "1" } } }),
    t("reference", "Sagsnummer"),
    d("opened_date", "Oprettet", { required: true }),
    d("next_date", "Næste frist eller opfølgning"),
    t("next_action", "Hvad skal ske", { help: "Fx Svar på partshøring eller Ring hvis intet svar" }),
    d("closed_date", "Afsluttet"),
    ta("notes", "Noter"),
  ],
  event: [
    t("title", "Titel", { required: true, help: "Fx Emmas konfirmation eller Koncert i Royal Arena" }),
    s("kind", "Slags", EVENT_KIND_OPTIONS, { required: true, defaultValue: "invitation" }),
    { key: "type", label: "Type", type: "list", list: "event_type" },
    t("host", "Indbyder eller arrangør"),
    d("start_date", "Dato", { required: true }),
    { key: "start_time", label: "Klokken", type: "time" },
    d("end_date", "Slutdato", { help: "Kun hvis det varer flere dage" }),
    { key: "end_time", label: "Slutter klokken", type: "time" },
    t("venue", "Sted", { help: "Fx kirken, festlokalet eller spillestedet" }),
    t("address", "Adresse"),
    s("response", "Svar", EVENT_RESPONSE_OPTIONS, { ...INVITATION_ONLY, defaultValue: "pending" }),
    d("rsvp_date", "Svar senest", INVITATION_ONLY),
    t("rsvp_to", "Svar til", { ...INVITATION_ONLY, help: "Telefon, e-mail eller hjemmeside" }),
    t("dress_code", "Påklædning", INVITATION_ONLY),
    ta("gift_note", "Gave og ønsker", INVITATION_ONLY),
    n("ticket_count", "Antal billetter", TICKET_ONLY),
    m("ticket_price_minor", "Pris i alt", TICKET_ONLY),
    t("booking_reference", "Bookingnummer", TICKET_ONLY),
    t("seats", "Pladser", { ...TICKET_ONLY, help: "Fx række 12, plads 4-5" }),
    { key: "cancelled", label: "Aflyst", type: "flag", defaultValue: "0" },
    ta("notes", "Noter"),
    { key: "private_user_id", label: "Privat", type: "private", help: "Kun du kan se eventet og dets bilag. Det er ikke en sikkerhedsgrænse: arkivet er ikke krypteret." },
  ],
  comm_entry: [
    d("entry_date", "Dato", { required: true }),
    s("direction", "Retning", COMM_DIRECTION_OPTIONS, { required: true, defaultValue: "in" }),
    s("channel", "Kanal", COMM_CHANNEL_OPTIONS, { required: true, defaultValue: "email" }),
    r("contact_id", "Kontakt", "contact", "name", { ref: { type: "contact", label: "name", createDefaults: { kind: "other" } } }),
    t("subject", "Emne", { required: true }),
    ta("summary", "Referat"),
  ],
  category: [
    t("name", "Navn", { required: true }),
    s("kind", "Type", [["expense", "Udgift"], ["income", "Indtægt"], ["transfer", "Overførsel"]], { required: true }),
    r("parent_id", "Underkategori af", "category"),
    s("tax_deduction", "Fradrag", TAX_DEDUCTION_OPTIONS, { help: "Posteringer i kategorien (og dens underkategorier) tælles med under Økonomi › Skat › Fradrag." }),
  ],
  // Skat (schemaVersion 38)
  tax_return: [
    r("person_id", "Person", "person", "name", { required: true }),
    n("tax_year", "Indkomstår", { required: true }),
    s("kind", "Slags", TAX_RETURN_KINDS, { required: true }),
    d("statement_date", "Dato på opgørelsen", { help: "Har du rettet forskudsopgørelsen, så opret en ny med den nye dato. Den nyeste gælder." }),
    m("salary_minor", "Lønindkomst før AM-bidrag"),
    m("other_income_minor", "Anden personlig indkomst", { help: "Fx pension, dagpenge, SU" }),
    m("interest_income_minor", "Renteindtægter"),
    m("interest_expense_minor", "Renteudgifter"),
    m("deductions_minor", "Ligningsmæssige fradrag i alt", { help: "Befordring, fagforening, A-kasse, servicefradrag, gaver …" }),
    m("share_income_minor", "Aktieindkomst"),
    m("taxable_income_minor", "Skattepligtig indkomst"),
    m("total_tax_minor", "Skat i alt"),
    m("paid_tax_minor", "Betalt foreløbig skat", { help: "A-skat og eventuel B-skat" }),
    m("result_minor", "Restskat (+) / overskydende skat (−)", { help: "Tom = skat i alt minus betalt skat" }),
    ta("notes", "Noter"),
  ],
  property_valuation: [
    r("property_id", "Bolig", "property", "name", { required: true }),
    n("valuation_year", "År", { required: true }),
    s("source", "Kilde", VALUATION_SOURCES, { defaultValue: "assessment" }),
    m("property_value_minor", "Ejendomsværdi"),
    m("land_value_minor", "Grundværdi"),
    m("property_tax_minor", "Ejendomsværdiskat for året"),
    m("land_tax_minor", "Grundskyld for året"),
    ta("notes", "Noter"),
  ],
  investment_account: [
    t("name", "Navn", { required: true, help: "Fx \"Aktiesparekonto i Eksempelbanken\"" }),
    s("kind", "Type", INVESTMENT_KIND_OPTIONS, { required: true, defaultValue: "share_savings" }),
    r("person_id", "Ejer", "person"),
    r("provider_contact_id", "Bank eller pensionsselskab", "contact", "name", { ref: { type: "contact", label: "name", createDefaults: { kind: "bank" } } }),
    ta("notes", "Noter"),
  ],
  investment_year: [
    n("tax_year", "År", { required: true }),
    m("value_start_minor", "Værdi 1. januar"),
    m("value_end_minor", "Værdi 31. december"),
    m("deposits_minor", "Indskud i året"),
    m("withdrawals_minor", "Hævet i året"),
    m("dividends_minor", "Udbytte"),
    m("realized_gain_minor", "Realiseret gevinst/tab", { help: "Ved salg af aktier i frie midler. Tab skrives med minus." }),
    m("tax_minor", "Skat for året", { help: "Fx den skat, banken har trukket på aktiesparekontoen." }),
    ta("notes", "Noter"),
  ],
  mileage_trip: [
    d("trip_date", "Dato", { required: true, help: "Ved en fast tur over flere dage: den første dag." }),
    s("purpose", "Formål", MILEAGE_PURPOSES, { required: true, defaultValue: "commute" }),
    r("vehicle_id", "Bil", "vehicle"),
    r("person_id", "Person", "person"),
    t("from_place", "Fra"),
    t("to_place", "Til"),
    n("km", "Km pr. dag (tur og retur)", { required: true }),
    n("days", "Antal dage", { defaultValue: "1", help: "Fx 210 arbejdsdage med samme tur til arbejde." }),
    m("allowance_minor", "Modtaget kørselsgodtgørelse", { help: "Kun ved erhvervsmæssig kørsel" }),
    ta("notes", "Noter"),
  ],
  rental: [
    t("name", "Navn", { required: true, help: "Fx \"Værelse på 1. sal\" eller \"Sommerhuset\"" }),
    s("kind", "Type", RENTAL_KIND_OPTIONS, { required: true, defaultValue: "room" }),
    r("property_id", "Bolig", "property"),
    r("item_id", "Genstand", "item"),
    r("person_id", "Udlejer", "person"),
    ta("notes", "Noter"),
  ],
  rental_entry: [
    d("entry_date", "Dato", { required: true }),
    s("kind", "Slags", [["income", "Indtægt"], ["expense", "Udgift"]], { required: true, defaultValue: "income" }),
    t("text", "Tekst", { required: true }),
    m("amount_minor", "Beløb", { required: true }),
  ],
};

export const BLOOD_TYPE_OPTIONS: [string, string][] = ["0-", "0+", "A-", "A+", "B-", "B+", "AB-", "AB+"].map((b) => [b, b]);

export function fieldsFor(type: EntityType): FieldDef[] {
  return FIELDS[type] ?? [];
}

export function optionLabel(options: [string, string][], value: unknown): string {
  const own = value === null || value === undefined ? undefined : customLabel(options, String(value));
  return own ?? options.find(([k]) => k === String(value))?.[1] ?? (value === null || value === undefined ? "–" : String(value));
}
