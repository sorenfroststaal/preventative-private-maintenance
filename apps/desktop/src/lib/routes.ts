/** Where a record is shown in the app (search, calendar and timeline). */
export function routeFor(type: string, id: string, date?: string): string {
  switch (type) {
    case "item":
      return `/bolig?id=${id}`;
    case "event":
      return `/events?id=${id}`;
    case "gift":
      return `/gaver?tab=gifts&id=${id}`;
    case "gift_card":
      return `/gaver?id=${id}`;
    case "lending":
      return `/bolig?tab=lending&id=${id}`;
    case "pet":
      return `/bolig?tab=pets&id=${id}`;
    case "work_order":
      return `/arbejdsordrer?id=${id}`;
    case "task":
      return `/opgaver?id=${id}`;
    case "vehicle":
      return `/bil?id=${id}`;
    case "policy":
      return `/forsikring?id=${id}`;
    case "document":
      return `/dokumenter?id=${id}`;
    case "recurring_expense":
      return "/okonomi?tab=recurring";
    case "loan":
      return `/okonomi?tab=loans&id=${id}`;
    case "pension":
      return `/okonomi?tab=pension&id=${id}`;
    case "testament":
      return `/okonomi?tab=testament&id=${id}`;
    case "bank_transaction":
      return "/okonomi?tab=tx";
    case "tax_return":
      return `/okonomi?tab=tax&sub=returns&id=${id}`;
    case "investment_account":
      return "/okonomi?tab=tax&sub=investments";
    case "rental":
      return "/okonomi?tab=tax&sub=rental";
    case "recipe":
      return `/madplan?tab=recipes&id=${id}`;
    case "meal_plan_entry":
      return date ? `/madplan?uge=${date}` : "/madplan";
    case "comm_case":
      return `/kommunikation?id=${id}`;
    case "comm_entry":
      return `/kommunikation?post=${id}`;
    case "person":
      return `/helbred?person=${id}`;
    default:
      return "/";
  }
}

/**
 * Old link parameters (before v0.5.0) and what they are called now: every page names its tab `tab`
 * and the chosen row `id` (review 14). A record parameter also implies the tab it belongs to.
 */
const LEGACY_ID: Record<string, string | null> = {
  sag: null,
  task: null,
  gave: "gifts",
  udlaan: "lending",
  part: "parts",
  pet: "pets",
  loan: "loans",
  pension: "pension",
  testamente: "testament",
  opskrift: "recipes",
};
const LEGACY_TAB = ["visning", "liste", "fane"];

/** The search string with the old parameter names renamed, or null when it has none. */
export function modernSearch(search: string): string | null {
  const p = new URLSearchParams(search);
  let changed = false;
  for (const key of LEGACY_TAB) {
    const v = p.get(key);
    if (v === null) continue;
    p.delete(key);
    if (!p.has("tab")) p.set("tab", v);
    changed = true;
  }
  for (const [key, tab] of Object.entries(LEGACY_ID)) {
    const v = p.get(key);
    if (v === null) continue;
    p.delete(key);
    if (!p.has("id")) p.set("id", v);
    if (tab && !p.has("tab")) p.set("tab", tab);
    changed = true;
  }
  return changed ? `?${p.toString()}` : null;
}
