import { z } from "zod";
import { BBR_KEYS } from "./bbr";

// ---------- Primitives ----------

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export const zDate = z.string().refine(isValidDate, { message: "Ugyldig dato (forventet ÅÅÅÅ-MM-DD)" });
export const zTimestamp = z.string().datetime({ message: "Ugyldigt tidspunkt (ISO 8601)" });
export const zTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: "Ugyldigt klokkeslæt (forventet TT:MM)" });
export const zMoney = z.number().int({ message: "Beløb skal være et helt antal øre" });
export const zId = z.string().uuid({ message: "Ugyldigt id" });
export const zText = z.string().trim().min(1, { message: "Feltet skal udfyldes" });
export const zCurrency = z.string().regex(/^[A-Z]{3}$/, { message: "Valuta skal være en ISO-kode, fx DKK" });
const opt = <T extends z.ZodTypeAny>(t: T) => t.nullish();
/** Danish CVR number (schemaVersion 26): 8 digits; spaces are removed, an empty value means none. */
export const zCvr = z.preprocess(
  (v) => (typeof v === "string" ? v.replace(/\s+/g, "") || null : v),
  z.string().regex(/^\d{8}$/, { message: "CVR-nummeret skal være 8 cifre" }).nullish(),
);
const zBool01 = z.union([z.literal(0), z.literal(1)]);
const zRating = z.number().int({ message: "Vælg et helt tal fra 1 til 5" }).min(1, { message: "Vælg et tal fra 1 til 5" }).max(5, { message: "Vælg et tal fra 1 til 5" });
const zArea = z.number().int({ message: "Arealet skal være et helt antal m²" }).min(0, { message: "Arealet kan ikke være negativt" });
const zCount = z.number().int({ message: "Skal være et helt tal" }).min(0, { message: "Kan ikke være negativt" });
const zYear = z.number().int({ message: "Årstallet skal være et helt tal" }).min(1000, { message: "Ugyldigt årstal" }).max(2200, { message: "Ugyldigt årstal" });

// ---------- Madplan primitives ----------

/** Allergen keys (spec 04 "Allergi-advarsler"). */
export const ALLERGEN_KEYS = [
  "gluten",
  "milk",
  "egg",
  "nuts",
  "peanut",
  "fish",
  "shellfish",
  "soy",
  "sesame",
  "celery",
  "mustard",
] as const;
export type AllergenKey = (typeof ALLERGEN_KEYS)[number];
export const MEALS = ["breakfast", "lunch", "dinner", "snack"] as const;
export type Meal = (typeof MEALS)[number];
const zMeal = z.enum(MEALS);

function jsonArrayOf(check: (v: unknown) => boolean, message: string) {
  return z.string().refine(
    (s) => {
      try {
        const v: unknown = JSON.parse(s);
        return Array.isArray(v) && v.every(check);
      } catch {
        return false;
      }
    },
    { message },
  );
}
const zJsonStrings = jsonArrayOf((v) => typeof v === "string", "Skal være en JSON-liste af tekster");
const zAllergenJson = jsonArrayOf(
  (v) => typeof v === "string" && (ALLERGEN_KEYS as readonly string[]).includes(v),
  "Ukendt allergen",
);

// ---------- Recurrence ----------

const zUnit = z.enum(["day", "week", "month", "year"]);
export const zRecurrence = z
  .discriminatedUnion("kind", [
    z
      .object({
        kind: z.literal("fixed"),
        unit: zUnit,
        every: z.number().int().min(1),
        month: z.number().int().min(1).max(12).optional(),
        day: z.number().int().min(1).max(31).optional(),
      })
      .strict(),
    z.object({ kind: z.literal("interval"), unit: zUnit, every: z.number().int().min(1) }).strict(),
  ])
  .superRefine((r, ctx) => {
    if (r.kind !== "fixed") return;
    if (r.unit === "year" && (r.month === undefined || r.day === undefined)) {
      ctx.addIssue({ code: "custom", message: "Årlig fast dato kræver måned og dag" });
    }
    if (r.unit === "month" && r.day === undefined) {
      ctx.addIssue({ code: "custom", message: "Månedlig fast dato kræver dag" });
    }
    if (r.unit === "month" && r.month !== undefined) {
      ctx.addIssue({ code: "custom", message: "Måned bruges kun ved årlig gentagelse" });
    }
    if ((r.unit === "day" || r.unit === "week") && (r.month !== undefined || r.day !== undefined)) {
      ctx.addIssue({ code: "custom", message: "Måned og dag bruges kun ved måned eller år" });
    }
  });
export type Recurrence = z.infer<typeof zRecurrence>;

// ---------- Skat (schemaVersion 38) ----------

export const TAX_DEDUCTION_KINDS = ["commuting", "service", "green", "interest", "union", "unemployment_fund", "charity", "private_pension", "other"] as const;
export type TaxDeductionKind = (typeof TAX_DEDUCTION_KINDS)[number];
export const INVESTMENT_KINDS = ["share_savings", "free_funds", "pension", "child_savings", "savings", "other"] as const;
export const RENTAL_KINDS = ["room", "summerhouse", "property", "parking", "item", "other"] as const;
/** An amount where empty means 0 (NOT NULL DEFAULT 0 columns filled from a form). */
const zMoneyOrZero = z.preprocess((v) => (v === null || v === undefined ? 0 : v), zMoney.min(0, { message: "Beløbet kan ikke være negativt" }));
const zTaxYear = z.number().int({ message: "Året skal være et helt tal" }).min(1900, { message: "Ugyldigt år" }).max(2200, { message: "Ugyldigt år" });

export const COMM_CATEGORIES = ["assessment", "municipality", "job_search", "employment", "school", "ppr", "bank", "complaint", "health", "housing", "insurance", "authority", "other"] as const;
export const COMM_STATUSES = ["open", "waiting", "closed"] as const;
export const COMM_DIRECTIONS = ["in", "out", "note"] as const;
export const COMM_CHANNELS = ["email", "letter", "digital_post", "phone", "meeting", "sms", "portal", "other"] as const;
export type CommCategory = (typeof COMM_CATEGORIES)[number];
export type CommStatus = (typeof COMM_STATUSES)[number];

// ---------- Entity field schemas (columns except id/created_at/updated_at/archived_at) ----------

export const fields = {
  app_user: {
    name: zText,
    pin_hash: opt(z.string()),
    is_admin: zBool01.default(0),
  },
  person: {
    name: zText,
    relation: opt(z.string()),
    birth_year: opt(z.number().int().min(1900).max(2200)),
    app_user_id: opt(zId),
    health_private_user_id: opt(zId),
    notes: opt(z.string()),
    household: zBool01.default(1),
    // Households (schemaVersion 14)
    household_id: opt(zId),
    // Birth date (schemaVersion 15)
    birth_date: opt(zDate),
    // Contact information (schemaVersion 16)
    phone: opt(z.string()),
    email: opt(z.string()),
    address: opt(z.string()),
    // Beredskab (schemaVersion 36): part of health, follows health_private_user_id.
    blood_type: opt(z.enum(["0-", "0+", "A-", "A+", "B-", "B+", "AB-", "AB+"])),
  },
  household: {
    name: zText,
    kind: z.enum(["internal", "external"]).default("internal"),
    notes: opt(z.string()),
    // Address (schemaVersion 27)
    address: opt(z.string()),
  },
  payment_channel: {
    name: zText,
    kind: z.enum(["betalingsservice", "mobilepay", "paypal", "card", "bank_transfer", "invoice", "cash", "other"]).default("other"),
    account_id: opt(zId),
    notes: opt(z.string()),
  },
  contact: {
    name: zText,
    kind: z.enum(["craftsman", "shop", "insurer", "doctor", "dentist", "workshop", "bank", "other"]).default("other"),
    phone: opt(z.string()),
    email: opt(z.string()),
    website: opt(z.string()),
    notes: opt(z.string()),
    // Nested contacts (schemaVersion 20): a caseworker under a municipality.
    parent_id: opt(zId),
    role: opt(z.string()),
    // Shown as "Virksomheder" (schemaVersion 26): address and CVR number
    address: opt(z.string()),
    cvr: zCvr,
    // The user's own company types (schemaVersion 28); kind follows from it in core (companyKindOf).
    company_type: opt(z.string()),
  },
  // A person can belong to one or more companies (schemaVersion 26)
  person_company: {
    person_id: zId,
    contact_id: zId,
  },
  property: {
    name: zText,
    address: opt(z.string()),
    kind: z.enum(["house", "apartment", "summerhouse", "other"]),
    owned: zBool01.default(1),
    notes: opt(z.string()),
    // BBR (schemaVersion 22)
    bfe_number: opt(z.string()),
    cadastral_number: opt(z.string()),
    municipality: opt(z.string()),
    plot_area_m2: opt(zArea),
    bbr_date: opt(zDate),
    // Purchase (schemaVersion 38, Skat › Bolig)
    purchase_date: opt(zDate),
    purchase_price_minor: opt(zMoney.min(0)),
  },
  property_building: {
    property_id: zId,
    name: zText,
    bbr_building_number: opt(z.number().int().min(1)),
    use_code: opt(z.enum(BBR_KEYS.use_code)),
    construction_year: opt(zYear),
    rebuild_year: opt(zYear),
    built_area_m2: opt(zArea),
    total_floor_area_m2: opt(zArea),
    residential_area_m2: opt(zArea),
    commercial_area_m2: opt(zArea),
    basement_area_m2: opt(zArea),
    attic_area_m2: opt(zArea),
    floors: opt(zCount),
    wall_material: opt(z.enum(BBR_KEYS.wall_material)),
    roof_material: opt(z.enum(BBR_KEYS.roof_material)),
    heating_installation: opt(z.enum(BBR_KEYS.heating_installation)),
    heating_medium: opt(z.enum(BBR_KEYS.heating_medium)),
    supplementary_heating: opt(z.enum(BBR_KEYS.supplementary_heating)),
    water_supply: opt(z.enum(BBR_KEYS.water_supply)),
    drainage: opt(z.enum(BBR_KEYS.drainage)),
    units: opt(zCount),
    rooms: opt(zCount),
    toilets: opt(zCount),
    bathrooms: opt(zCount),
    notes: opt(z.string()),
  },
  location: {
    property_id: zId,
    parent_id: opt(zId),
    name: zText,
    // Storage type (schemaVersion 30); NULL = a room or area.
    kind: opt(z.string()),
    // The household's grab-and-go bag (schemaVersion 36).
    grab_bag: zBool01.default(0),
  },
  item: {
    name: zText,
    category: opt(z.string()),
    location_id: opt(zId),
    brand: opt(z.string()),
    model: opt(z.string()),
    serial_number: opt(z.string()),
    purchase_date: opt(zDate),
    purchase_price_minor: opt(zMoney),
    currency: zCurrency.default("DKK"),
    vendor_contact_id: opt(zId),
    vendor_name: opt(z.string()),
    warranty_until: opt(zDate),
    complaint_until: opt(zDate),
    notes: opt(z.string()),
    // Components (schemaVersion 12)
    parent_item_id: opt(zId),
    component_role: opt(z.enum(["part", "accessory", "consumable", "spare_part"])),
    part_number: opt(z.string()),
    // Decimals allowed for e.g. 2,5 m (schemaVersion 31).
    quantity: z.number().min(0, { message: "Antallet kan ikke være negativt" }).default(1),
    stock_status: opt(z.enum(["in_stock", "used", "to_buy"])),
    used_work_order_id: opt(zId),
    used_date: opt(zDate),
    // Disposal when archived (schemaVersion 13)
    disposal_kind: opt(z.enum(["given_away", "given_to", "sold", "discarded", "other"])),
    disposal_date: opt(zDate),
    disposal_price_minor: opt(zMoney.nonnegative()),
    disposal_person_id: opt(zId),
    disposal_note: opt(z.string()),
    // Owned by a whole household (schemaVersion 27)
    household_id: opt(zId),
    // Private with an end date (schemaVersion 29)
    private_user_id: opt(zId),
    private_until: opt(zDate),
    // Consumables and their unit (schemaVersion 31); consumable is set by core from the role when not given.
    consumable: opt(zBool01),
    unit: opt(z.string()),
    // Checked off in Lagerstatus (schemaVersion 32).
    stock_checked_date: opt(zDate),
    // Expected life for depreciation (schemaVersion 39): NULL = the category's default, 0 = not depreciated.
    useful_life_years: opt(z.number().int({ message: "Levetiden skal være et helt antal år" }).min(0, { message: "Levetiden kan ikke være negativ" }).max(100, { message: "Levetiden kan højst være 100 år" })),
    // Beredskab (schemaVersion 35).
    preparedness: opt(z.enum(["water", "food", "medicine", "first_aid", "hygiene", "heat", "light", "power", "cash", "radio", "iodine", "pet", "other"])),
    expiry_date: opt(zDate),
    // Rating 1–5 (5 is best) of quality and condition, with one note for both (schemaVersion 41).
    quality: opt(zRating),
    condition: opt(zRating),
    rating_note: opt(z.string()),
  },
  item_part: {
    item_id: zId,
    name: zText,
    part_number: opt(z.string()),
    serial_number: opt(z.string()),
    vendor: opt(z.string()),
    notes: opt(z.string()),
  },
  building_part: {
    property_id: zId,
    name: zText,
    kind: opt(z.string()),
    installed_date: opt(zDate),
    brand: opt(z.string()),
    model: opt(z.string()),
    serial_number: opt(z.string()),
    notes: opt(z.string()),
  },
  lending: {
    item_id: opt(zId),
    title: opt(z.string()),
    borrower_person_id: opt(zId),
    borrower_contact_id: opt(zId),
    borrower_name: opt(z.string()),
    lent_date: zDate,
    due_date: opt(zDate),
    returned_date: opt(zDate),
    notes: opt(z.string()),
  },
  gift: {
    direction: z.enum(["given", "received"]).default("given"),
    person_id: zId,
    title: zText,
    occasion: opt(z.string()),
    gift_date: zDate,
    amount_minor: opt(zMoney.nonnegative()),
    item_id: opt(zId),
    notes: opt(z.string()),
    // Private with an end date (schemaVersion 29)
    private_user_id: opt(zId),
    private_until: opt(zDate),
  },
  vehicle: {
    name: zText,
    registration: opt(z.string()),
    vin: opt(z.string()),
    make: opt(z.string()),
    model: opt(z.string()),
    model_year: opt(z.number().int().min(1886).max(2200)),
    first_registration_date: opt(zDate),
    fuel: opt(z.enum(["petrol", "diesel", "electric", "hybrid", "plugin_hybrid", "other"])),
    purchase_date: opt(zDate),
    purchase_price_minor: opt(zMoney),
    notes: opt(z.string()),
  },
  pet: {
    name: zText,
    species: z.enum(["dog", "cat", "horse", "rabbit", "bird", "other"]).default("dog"),
    breed: opt(z.string()),
    sex: opt(z.enum(["female", "male"])),
    birth_date: opt(zDate),
    chip_number: opt(z.string()),
    owner_person_id: opt(zId),
    vet_contact_id: opt(zId),
    notes: opt(z.string()),
  },
  odometer_reading: {
    vehicle_id: zId,
    reading_date: zDate,
    km: z.number().int().min(0),
    source: z.enum(["manual", "work_order", "ai"]).default("manual"),
  },
  policy: {
    // Skadetelefon (schemaVersion 36).
    claims_phone: opt(z.string()),
    insurer_contact_id: opt(zId),
    insurer_name: opt(z.string()),
    policy_number: opt(z.string()),
    kind: z.enum([
      "home_contents",
      "building",
      "car",
      "accident",
      "health",
      "life",
      "travel",
      "change_of_ownership",
      "pet",
      "other",
    ]),
    title: zText,
    premium_minor: opt(zMoney),
    premium_period: opt(z.enum(["month", "quarter", "half_year", "year"])),
    currency: zCurrency.default("DKK"),
    start_date: opt(zDate),
    renewal_date: opt(zDate),
    deductible_minor: opt(zMoney),
    coverage_sum_minor: opt(zMoney),
    notes: opt(z.string()),
    // Deductibles and caps (schemaVersion 18)
    annual_deductible_minor: opt(zMoney.nonnegative()),
    claim_cap_minor: opt(zMoney.nonnegative()),
    period_cap_minor: opt(zMoney.nonnegative()),
    period_reset_md: opt(z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/, "Skriv dagen som MM-DD, fx 01-01")),
  },
  policy_section: {
    policy_id: zId,
    name: zText,
    deductible_minor: opt(zMoney.nonnegative()),
    annual_deductible: zBool01.default(1),
    claim_cap_minor: opt(zMoney.nonnegative()),
    notes: opt(z.string()),
  },
  person_link: {
    person_id: zId,
    target_type: z.enum(["recurring_expense", "item"]),
    target_id: zId,
  },
  policy_coverage: {
    policy_id: zId,
    target_type: z.enum(["property", "item", "vehicle", "person", "pet"]),
    target_id: zId,
  },
  claim: {
    policy_id: zId,
    claim_number: opt(z.string()),
    incident_date: zDate,
    description: zText,
    status: z.enum(["reported", "in_progress", "approved", "rejected", "paid", "closed"]).default("reported"),
    payout_minor: opt(zMoney),
    currency: zCurrency.default("DKK"),
    // Amount and sub-item (schemaVersion 18)
    amount_minor: opt(zMoney.nonnegative()),
    section_id: opt(zId),
  },
  work_order: {
    title: zText,
    description: opt(z.string()),
    kind: z.enum(["repair", "service", "damage", "improvement", "inspection"]),
    status: z
      .enum(["registered", "quote_requested", "ordered", "done", "invoiced", "closed", "cancelled"])
      .default("registered"),
    target_type: opt(z.enum(["property", "building_part", "item", "vehicle"])),
    target_id: opt(zId),
    contact_id: opt(zId),
    reported_date: zDate,
    completed_date: opt(zDate),
    cost_minor: opt(zMoney),
    currency: zCurrency.default("DKK"),
    odometer_km: opt(z.number().int().min(0)),
    claim_id: opt(zId),
    created_by: opt(zId),
    // Servicefradrag / grøn istandsættelse (schemaVersion 38)
    tax_deduction: opt(z.enum(["service", "green"])),
    labour_minor: opt(zMoney.min(0, { message: "Arbejdslønnen kan ikke være negativ" })),
    tax_person_id: opt(zId),
  },
  work_order_event: {
    work_order_id: zId,
    at: zTimestamp,
    status: opt(z.string()),
    note: opt(z.string()),
    user_id: opt(zId),
  },
  task: {
    title: zText,
    description: opt(z.string()),
    module: z.enum(["home", "maintenance", "vehicle", "finance", "insurance", "health", "custom"]),
    target_type: opt(z.enum(["property", "building_part", "item", "vehicle", "person", "policy"])),
    target_id: opt(zId),
    assignee_person_id: opt(zId),
    recurrence_json: opt(z.string()),
    reminder_days: z.number().int().min(0).default(14),
    status: z.enum(["active", "paused", "archived"]).default("active"),
    template_id: opt(z.string()),
    template_version: opt(z.number().int()),
    source: z.enum(["user", "template", "ai", "system"]).default("user"),
    system_ref: opt(z.string()),
  },
  task_occurrence: {
    task_id: zId,
    due_date: opt(zDate),
    status: z.enum(["open", "done", "skipped"]).default("open"),
    completed_date: opt(zDate),
    completed_by: opt(zId),
    note: opt(z.string()),
    work_order_id: opt(zId),
  },
  account: {
    name: zText,
    bank: opt(z.string()),
    last4: opt(z.string().regex(/^\d{4}$/, { message: "Kun de sidste fire cifre" })),
    currency: zCurrency.default("DKK"),
  },
  category: {
    name: zText,
    parent_id: opt(zId),
    kind: z.enum(["expense", "income", "transfer"]),
    // Fradragstype (schemaVersion 38)
    tax_deduction: opt(z.enum(TAX_DEDUCTION_KINDS)),
  },
  import_batch: {
    account_id: zId,
    profile: zText,
    file_document_id: opt(zId),
    imported_at: zTimestamp,
    rows_total: z.number().int().min(0),
    rows_imported: z.number().int().min(0),
    rows_duplicate: z.number().int().min(0),
  },
  bank_transaction: {
    account_id: zId,
    booking_date: zDate,
    text: z.string(),
    amount_minor: zMoney,
    balance_minor: opt(zMoney),
    currency: zCurrency.default("DKK"),
    category_id: opt(zId),
    category_source: opt(z.enum(["rule", "user", "ai"])),
    import_batch_id: opt(zId),
    dedupe_hash: zText,
    note: opt(z.string()),
    // Household the transaction belongs to (schemaVersion 25)
    household_id: opt(zId),
    // Debtor (payer) and creditor (payee): a company or a person, never both (schemaVersion 26)
    debtor_contact_id: opt(zId),
    debtor_person_id: opt(zId),
    creditor_contact_id: opt(zId),
    creditor_person_id: opt(zId),
    // Own deduction type, wins over the category's; "none" = not a deduction (schemaVersion 38)
    tax_deduction: opt(z.enum([...TAX_DEDUCTION_KINDS, "none"])),
  },
  // Persons on a transaction (schemaVersion 25)
  transaction_person: {
    transaction_id: zId,
    person_id: zId,
  },
  transaction_link: {
    transaction_id: zId,
    target_type: z.enum(["item", "work_order", "policy", "vehicle", "recurring_expense", "loan"]),
    target_id: zId,
  },
  category_rule: {
    match_type: z.enum(["contains", "starts_with", "regex"]),
    pattern: zText,
    category_id: zId,
    priority: z.number().int().default(100),
    created_from: z.enum(["user", "learned"]).default("user"),
  },
  budget: {
    year: z.number().int().min(1900).max(2200),
    name: zText,
  },
  budget_line: {
    budget_id: zId,
    category_id: zId,
    month: opt(z.number().int().min(1).max(12)),
    amount_minor: zMoney.nonnegative(),
  },
  recurring_expense: {
    name: zText,
    category_id: opt(zId),
    amount_minor: zMoney,
    currency: zCurrency.default("DKK"),
    period: z.enum(["month", "quarter", "half_year", "year"]),
    next_date: opt(zDate),
    binding_until: opt(zDate),
    contact_id: opt(zId),
    policy_id: opt(zId),
    priority: opt(z.number().int().min(1).max(5)),
    property_id: opt(zId),
    vehicle_id: opt(zId),
    end_date: opt(zDate),
    amount_variable: z.union([z.literal(0), z.literal(1)]).default(0),
    notes: opt(z.string()),
    // Payment channel (schemaVersion 14)
    payment_channel_id: opt(zId),
    // Digital subscription (schemaVersion 41): subscription_type NULL = an ordinary fixed expense.
    subscription_type: opt(z.string()),
    subscription_plan: opt(z.string()),
    subscription_url: opt(z.string()),
    trial_until: opt(zDate),
  },
  loan: {
    name: zText,
    kind: z.enum(["mortgage", "bank", "car", "student", "consumer", "private", "other"]).default("other"),
    lender_contact_id: opt(zId),
    loan_number: opt(z.string()),
    principal_minor: opt(zMoney.nonnegative()),
    balance_minor: opt(zMoney.nonnegative()),
    balance_date: opt(zDate),
    interest_rate: opt(z.number().min(-10).max(100)),
    payment_minor: opt(zMoney.nonnegative()),
    payment_period: z.enum(["month", "quarter", "half_year", "year"]).default("month"),
    start_date: opt(zDate),
    end_date: opt(zDate),
    property_id: opt(zId),
    vehicle_id: opt(zId),
    account_id: opt(zId),
    notes: opt(z.string()),
  },
  // Pension and testament (schemaVersion 21)
  pension: {
    name: zText,
    person_id: opt(zId),
    kind: z.enum(["labour_market", "private", "rate", "life_annuity", "age_savings", "capital", "atp", "public", "other"]).default("other"),
    provider_contact_id: opt(zId),
    policy_number: opt(z.string()),
    value_minor: opt(zMoney.nonnegative()),
    value_date: opt(zDate),
    contribution_monthly_minor: opt(zMoney.nonnegative()),
    payout_monthly_minor: opt(zMoney.nonnegative()),
    payout_start_age: opt(z.number().int().min(40).max(100)),
    payout_start_date: opt(zDate),
    payout_years: opt(z.number().int().positive()),
    death_cover_minor: opt(zMoney.nonnegative()),
    disability_monthly_minor: opt(zMoney.nonnegative()),
    critical_illness_minor: opt(zMoney.nonnegative()),
    beneficiaries: opt(z.string()),
    notes: opt(z.string()),
  },
  testament: {
    title: zText,
    kind: z.enum(["will", "mutual_will", "marital_agreement", "power_of_attorney", "other"]).default("will"),
    person_id: opt(zId),
    co_person_id: opt(zId),
    form: opt(z.enum(["notarial", "witness", "emergency", "other"])),
    signed_date: opt(zDate),
    registered: zBool01.default(0),
    storage_location: opt(z.string()),
    lawyer_contact_id: opt(zId),
    executor_contact_id: opt(zId),
    heirs: opt(z.string()),
    review_date: opt(zDate),
    revoked_date: opt(zDate),
    notes: opt(z.string()),
  },
  health_visit: {
    person_id: zId,
    visit_date: zDate,
    kind: z.enum(["gp", "dentist", "specialist", "hospital", "physio", "other"]),
    contact_id: opt(zId),
    reason: opt(z.string()),
    notes: opt(z.string()),
    referral: opt(z.string()),
  },
  health_screening: {
    person_id: zId,
    name: zText,
    screening_date: opt(zDate),
    result: opt(z.string()),
    next_due_date: opt(zDate),
    notes: opt(z.string()),
  },
  health_vaccination: {
    person_id: zId,
    vaccine: zText,
    dose: opt(z.string()),
    given_date: zDate,
    next_due_date: opt(zDate),
    notes: opt(z.string()),
  },
  health_medication: {
    person_id: zId,
    name: zText,
    strength: opt(z.string()),
    dosage: opt(z.string()),
    start_date: opt(zDate),
    end_date: opt(zDate),
    prescription_renewal_date: opt(zDate),
    notes: opt(z.string()),
  },
  health_allergy: {
    person_id: zId,
    substance: zText,
    reaction: opt(z.string()),
    severity: opt(z.enum(["mild", "moderate", "severe"])),
  },
  // Diagnoses (schemaVersion 19)
  health_diagnosis: {
    person_id: zId,
    name: zText,
    code: opt(z.string()),
    diagnosed_date: opt(zDate),
    end_date: opt(zDate),
    contact_id: opt(zId),
    notes: opt(z.string()),
  },
  health_measurement: {
    person_id: zId,
    type: zText,
    value: z.number().finite(),
    unit: zText,
    measured_at: zTimestamp,
    note: opt(z.string()),
  },
  document: {
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    filename: zText,
    ext: zText,
    mime: zText,
    size_bytes: z.number().int().min(0),
    title: opt(z.string()),
    doc_date: opt(zDate),
    source: z.enum(["drop", "inbox", "ai", "bank_import"]),
    extracted_text: opt(z.string()),
    created_by: opt(zId),
    // schemaVersion 24: archive-wide number (D00042) and the GDPR level chosen by the user (a floor).
    doc_no: opt(z.number().int().min(1)),
    gdpr: z.enum(["none", "personal", "sensitive"]).default("none"),
  },
  document_link: {
    document_id: zId,
    target_type: z.enum([
      "property",
      "location",
      "item",
      "item_part",
      "building_part",
      "vehicle",
      "pet",
      "work_order",
      "claim",
      "policy",
      "person",
      "contact",
      "account",
      "loan",
      "pension",
      "testament",
      "health_visit",
      "health_screening",
      "health_vaccination",
      "health_medication",
      "bank_transaction",
      "task_occurrence",
      "recurring_expense",
      "comm_case",
      "comm_entry",
      "defect",
      "diary_entry",
      "tax_return",
      "property_valuation",
      "investment_account",
      "rental",
      "event",
      "gift",
      "gift_card",
    ]),
    target_id: zId,
    role: z.enum([
      "receipt",
      "invoice",
      "quote",
      "photo",
      "photo_before",
      "photo_after",
      "manual",
      "policy_terms",
      "warranty",
      "contract",
      "certificate",
      "report",
      "letter",
      "ticket",
      "invitation",
      "other",
    ]),
  },
  // ---------- Fejl og mangler (schemaVersion 23) ----------
  defect: {
    item_id: zId,
    title: zText,
    description: opt(z.string()),
    severity: z.enum(["cosmetic", "minor", "major", "critical"]).default("minor"),
    status: z.enum(["open", "in_progress", "resolved", "accepted"]).default("open"),
    found_date: zDate,
    resolved_date: opt(zDate),
    work_order_id: opt(zId),
    complaint_date: opt(zDate),
    claim_id: opt(zId),
  },
  // ---------- Madplan (schemaVersion 2) ----------
  recipe: {
    name: zText,
    description: opt(z.string()),
    servings: z.number().int().min(1, { message: "Mindst 1 portion" }).default(4),
    prep_minutes: opt(z.number().int().min(0)),
    instructions: opt(z.string()),
    tags_json: opt(zJsonStrings),
    allergens_json: opt(zAllergenJson),
    estimated_cost_minor: opt(zMoney.nonnegative()),
    currency: zCurrency.default("DKK"),
    source: z.enum(["user", "import", "ai", "template"]).default("user"),
    source_ref: opt(z.string()),
    photo_document_id: opt(zId),
  },
  recipe_ingredient: {
    recipe_id: zId,
    position: z.number().int().min(0),
    amount: opt(z.number().finite().positive({ message: "Mængden skal være større end 0" })),
    unit: opt(z.string()),
    name: zText,
    note: opt(z.string()),
    raw_text: opt(z.string()),
  },
  meal_plan_entry: {
    plan_date: zDate,
    meal: zMeal.default("dinner"),
    recipe_id: opt(zId),
    title: opt(z.string()),
    servings: opt(z.number().int().min(1, { message: "Mindst 1 portion" })),
    note: opt(z.string()),
  },
  shopping_list: {
    name: zText,
    week_start: opt(zDate),
  },
  shopping_item: {
    list_id: zId,
    position: z.number().int().min(0),
    name: zText,
    amount: opt(z.number().finite().positive({ message: "Mængden skal være større end 0" })),
    unit: opt(z.string()),
    category: opt(z.string()),
    checked: zBool01.default(0),
    source: z.enum(["plan", "manual", "ai"]).default("manual"),
  },
  // ---------- Kommunikation (schemaVersion 20) ----------
  comm_case: {
    title: zText,
    category: z.enum(COMM_CATEGORIES).default("other"),
    status: z.enum(COMM_STATUSES).default("open"),
    contact_id: opt(zId),
    person_id: opt(zId),
    reference: opt(z.string()),
    opened_date: zDate,
    closed_date: opt(zDate),
    next_date: opt(zDate),
    next_action: opt(z.string()),
    private_user_id: opt(zId),
    notes: opt(z.string()),
  },
  comm_case_contact: {
    case_id: zId,
    contact_id: zId,
    role: opt(z.string()),
  },
  comm_entry: {
    case_id: zId,
    entry_date: zDate,
    direction: z.enum(COMM_DIRECTIONS).default("in"),
    channel: z.enum(COMM_CHANNELS).default("email"),
    contact_id: opt(zId),
    subject: zText,
    summary: opt(z.string()),
  },
  // A stock adjustment of a consumable (schemaVersion 31); written by core's adjustStock.
  stock_movement: {
    item_id: zId,
    movement_date: zDate,
    delta: z.number().refine((n) => n !== 0, { message: "Ændringen kan ikke være 0" }),
    quantity_after: z.number().min(0, { message: "Antallet kan ikke blive negativt" }),
    note: opt(z.string()),
    used_on_item_id: opt(zId),
    user_id: opt(zId),
  },
  // What a case is about (schemaVersion 33).
  comm_case_link: {
    case_id: zId,
    target_type: z.enum(["item", "building_part", "vehicle", "property", "pet", "person", "policy", "claim", "defect", "health_visit", "work_order"]),
    target_id: zId,
  },
  // Dagbog (schemaVersion 34).
  diary_entry: {
    entry_date: zDate,
    title: zText,
    body: opt(z.string()),
    private_user_id: opt(zId),
    author_user_id: opt(zId),
  },
  preparedness_scenario: {
    scenario: z.enum(["utility", "fire", "communication", "weather"]),
    steps: opt(z.string()),
    meeting_point: opt(z.string()),
    responsible_person_id: opt(zId),
  },
  preparedness_place: {
    label: zText,
    scenario: opt(z.enum(["utility", "fire", "communication", "weather"])),
    building_part_id: opt(zId),
    location_id: opt(zId),
    item_id: opt(zId),
    note: opt(z.string()),
  },
  preparedness_contact: {
    name: zText,
    role: opt(z.string()),
    phone: opt(z.string()),
    person_id: opt(zId),
    contact_id: opt(zId),
    on_child_card: zBool01.default(0),
  },
  runbook_step: {
    runbook: z.enum(["death", "illness", "fire"]),
    step_key: opt(z.string()),
    phase: z.enum(["hours", "week", "month", "later"]),
    title: zText,
    note: opt(z.string()),
    due_days: opt(zCount),
    responsible_person_id: opt(zId),
    hidden: zBool01.default(0),
    sort_order: zCount.default(0),
  },
  runbook_event: {
    runbook: z.enum(["death", "illness", "fire"]),
    person_id: opt(zId),
    event_date: zDate,
    note: opt(z.string()),
    closed_date: opt(zDate),
  },
  runbook_event_step: {
    event_id: zId,
    phase: z.enum(["hours", "week", "month", "later"]),
    title: zText,
    note: opt(z.string()),
    link: opt(z.string()),
    due_date: opt(zDate),
    responsible_person_id: opt(zId),
    done_date: opt(zDate),
    sort_order: zCount.default(0),
  },
  funeral_wish: {
    person_id: zId,
    form: opt(z.enum(["burial", "cremation", "undecided"])),
    ceremony: opt(z.enum(["church", "civil", "none"])),
    place: opt(z.string()),
    resting_place: opt(z.string()),
    music: opt(z.string()),
    wishes: opt(z.string()),
    undertaker_contact_id: opt(zId),
    registered: zBool01.default(0),
  },
  death_notify: {
    person_id: opt(zId),
    name: zText,
    relation: opt(z.string()),
    phone: opt(z.string()),
    email: opt(z.string()),
    contact_id: opt(zId),
    notify_person_id: opt(zId),
    note: opt(z.string()),
  },
  // Events (schemaVersion 40).
  event: {
    title: zText,
    kind: z.enum(["invitation", "ticket", "other"]).default("invitation"),
    type: opt(z.string()),
    start_date: zDate,
    start_time: opt(zTime),
    end_date: opt(zDate),
    end_time: opt(zTime),
    venue: opt(z.string()),
    address: opt(z.string()),
    host: opt(z.string()),
    response: opt(z.enum(["pending", "yes", "maybe", "no"])),
    rsvp_date: opt(zDate),
    rsvp_to: opt(z.string()),
    answered_date: opt(zDate),
    dress_code: opt(z.string()),
    gift_note: opt(z.string()),
    ticket_count: opt(zCount),
    ticket_price_minor: opt(zMoney.min(0, { message: "Skriv beløbet uden minus" })),
    booking_reference: opt(z.string()),
    seats: opt(z.string()),
    cancelled: zBool01.default(0),
    notes: opt(z.string()),
    private_user_id: opt(zId),
  },
  event_person: { event_id: zId, person_id: zId },
  // Gift cards (schemaVersion 42).
  gift_card: {
    direction: z.enum(["received", "given"]).default("received"),
    title: zText,
    person_id: opt(zId),
    occasion: opt(z.string()),
    amount_minor: opt(zMoney.positive({ message: "Skriv et beløb over 0" })),
    balance_minor: opt(zMoney.nonnegative({ message: "Skriv beløbet uden minus" })),
    card_code: opt(z.string()),
    card_pin: opt(z.string()),
    card_date: opt(zDate),
    expiry_date: opt(zDate),
    used_date: opt(zDate),
    location_id: opt(zId),
    location_note: opt(z.string()),
    notes: opt(z.string()),
    private_user_id: opt(zId),
    private_until: opt(zDate),
  },
  diary_link: {
    entry_id: zId,
    target_type: z.enum(["person", "item", "building_part", "vehicle", "property", "pet", "comm_case", "policy", "work_order"]),
    target_id: zId,
  },
  // Meters and readings (schemaVersion 39).
  meter: {
    name: zText,
    kind: z.enum(["electricity", "water", "heat", "gas", "other"]).default("electricity"),
    unit: zText.default("kWh"),
    property_id: opt(zId),
    meter_number: opt(z.string()),
    notes: opt(z.string()),
  },
  meter_reading: {
    meter_id: zId,
    reading_date: zDate,
    value: z.number({ message: "Tællerstanden skal være et tal" }).min(0, { message: "Tællerstanden kan ikke være negativ" }),
    reset: zBool01.default(0),
    note: opt(z.string()),
  },
  // Skat (schemaVersion 38)
  property_valuation: {
    property_id: zId,
    valuation_year: zTaxYear,
    property_value_minor: opt(zMoney.min(0)),
    land_value_minor: opt(zMoney.min(0)),
    property_tax_minor: opt(zMoney.min(0)),
    land_tax_minor: opt(zMoney.min(0)),
    source: z.enum(["assessment", "preliminary", "own"]).default("assessment"),
    notes: opt(z.string()),
  },
  tax_return: {
    person_id: zId,
    tax_year: zTaxYear,
    kind: z.enum(["preliminary", "final"]),
    statement_date: opt(zDate),
    salary_minor: opt(zMoney),
    other_income_minor: opt(zMoney),
    interest_income_minor: opt(zMoney),
    interest_expense_minor: opt(zMoney),
    deductions_minor: opt(zMoney),
    share_income_minor: opt(zMoney),
    taxable_income_minor: opt(zMoney),
    total_tax_minor: opt(zMoney),
    paid_tax_minor: opt(zMoney),
    result_minor: opt(zMoney),
    notes: opt(z.string()),
  },
  investment_account: {
    name: zText,
    kind: z.enum(INVESTMENT_KINDS),
    person_id: opt(zId),
    provider_contact_id: opt(zId),
    notes: opt(z.string()),
  },
  investment_year: {
    account_id: zId,
    tax_year: zTaxYear,
    value_start_minor: opt(zMoney),
    value_end_minor: opt(zMoney),
    deposits_minor: zMoneyOrZero,
    withdrawals_minor: zMoneyOrZero,
    dividends_minor: opt(zMoney),
    realized_gain_minor: opt(zMoney),
    tax_minor: opt(zMoney),
    notes: opt(z.string()),
  },
  mileage_trip: {
    trip_date: zDate,
    vehicle_id: opt(zId),
    person_id: opt(zId),
    purpose: z.enum(["commute", "business", "private"]).default("commute"),
    from_place: opt(z.string()),
    to_place: opt(z.string()),
    km: z.number().positive({ message: "Km skal være større end 0" }),
    days: z.number().int().min(1, { message: "Mindst 1 dag" }).default(1),
    allowance_minor: opt(zMoney.min(0)),
    notes: opt(z.string()),
  },
  rental: {
    name: zText,
    kind: z.enum(RENTAL_KINDS),
    property_id: opt(zId),
    item_id: opt(zId),
    person_id: opt(zId),
    notes: opt(z.string()),
  },
  rental_entry: {
    rental_id: zId,
    entry_date: zDate,
    kind: z.enum(["income", "expense"]),
    amount_minor: zMoney.min(0, { message: "Skriv beløbet uden minus" }),
    text: zText,
    bank_transaction_id: opt(zId),
  },
  tag: { name: zText },
  entity_tag: { tag_id: zId, target_type: zText, target_id: zId },
} satisfies Record<string, z.ZodRawShape>;

export type EntityType = keyof typeof fields;
export const ENTITY_TYPES = Object.keys(fields) as EntityType[];

export const createSchema = <T extends EntityType>(t: T) => z.object(fields[t]).strict();
export const updateSchema = <T extends EntityType>(t: T) => {
  // In updates, defaults must not silently overwrite existing values.
  const shape = Object.fromEntries(
    Object.entries(fields[t]).map(([k, v]) => [
      k,
      (v instanceof z.ZodDefault ? v.removeDefault() : v).optional(),
    ]),
  );
  return z.object(shape).strict();
};

export type EntityInput<T extends EntityType> = z.input<ReturnType<typeof createSchema<T>>>;
