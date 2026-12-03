/**
 * Icons chosen by the user for records in the lists (wish 01.12.2026), with an optional color.
 *
 * Stored in `setting` under `record_icon:<type>:<id>` as {"icon": "...", "color": "#rrggbb" | null}, so no
 * migration is needed (AFVIGELSER F56). One key per record keeps audit diffs small. The icon replaces the
 * module's default icon and the record's photo at the left of a list row.
 */
import type { DbAdapter } from "../db/adapter";
import { recordDeletes, recordUndo } from "../db/journal";
import { ValidationError, writeAudit, type Ctx } from "./entities";

/** Record types that can have an icon: the lists with an icon column. */
export const RECORD_ICON_TYPES = [
  "item",
  "building_part",
  "pet",
  "vehicle",
  "policy",
  "location",
  "property",
  "contact",
  "person",
  "household",
  "account",
  "payment_channel",
  "category",
] as const;
export type RecordIconType = (typeof RECORD_ICON_TYPES)[number];

/**
 * The icons to choose from (kebab-case Lucide names) with Danish labels, in the order of RECORD_ICON_GROUPS.
 * Names are stored in archives: never remove or rename one, only add.
 */
export const RECORD_ICONS = {
  // Hjem og bolig
  package: "Pakke",
  house: "Hus",
  "building-2": "Bygning",
  building: "Etageejendom",
  warehouse: "Lager",
  hotel: "Sommerhus",
  "door-open": "Dør",
  "door-closed": "Lukket dør",
  key: "Nøgle",
  "key-round": "Bilnøgle",
  lock: "Lås",
  sofa: "Sofa",
  armchair: "Lænestol",
  bed: "Seng",
  "bed-double": "Dobbeltseng",
  "bed-single": "Enkeltseng",
  lamp: "Lampe",
  "lamp-desk": "Skrivebordslampe",
  "lamp-floor": "Standerlampe",
  "lamp-ceiling": "Loftslampe",
  lightbulb: "Pære",
  fan: "Ventilator",
  "air-vent": "Ventilation",
  heater: "Radiator",
  bath: "Badekar",
  "shower-head": "Bruser",
  toilet: "Toilet",
  blinds: "Persienner",
  frame: "Billedramme",
  image: "Billede",
  clock: "Ur",
  "alarm-clock": "Vækkeur",
  fence: "Hegn",
  "brick-wall": "Mur",
  "house-plug": "Hus med strøm",
  "fire-extinguisher": "Brandslukker",
  siren: "Alarm",
  cctv: "Overvågning",
  mailbox: "Postkasse",
  archive: "Opbevaring",
  boxes: "Flyttekasser",
  "trash-2": "Skraldespand",
  recycle: "Genbrug",
  // Køkken og mad
  refrigerator: "Køleskab",
  "washing-machine": "Vaskemaskine",
  microwave: "Mikroovn",
  "cooking-pot": "Køkken",
  "chef-hat": "Kok",
  utensils: "Bestik",
  "utensils-crossed": "Restaurant",
  coffee: "Kaffe",
  "cup-soda": "Sodavand",
  "glass-water": "Vand i glas",
  wine: "Vin",
  beer: "Øl",
  milk: "Mælk",
  apple: "Æble",
  carrot: "Gulerod",
  salad: "Salat",
  croissant: "Bageri",
  wheat: "Korn",
  egg: "Æg",
  fish: "Fisk",
  beef: "Kød",
  pizza: "Pizza",
  sandwich: "Sandwich",
  soup: "Suppe",
  cake: "Kage",
  cookie: "Småkage",
  "ice-cream-cone": "Is",
  // Teknik og elektronik
  tv: "Tv",
  laptop: "Computer",
  monitor: "Skærm",
  smartphone: "Mobil",
  tablet: "Tablet",
  watch: "Armbåndsur",
  headphones: "Høretelefoner",
  speaker: "Højttaler",
  radio: "Radio",
  camera: "Kamera",
  projector: "Projektor",
  printer: "Printer",
  router: "Router",
  wifi: "Wi-fi",
  keyboard: "Tastatur",
  mouse: "Mus",
  "gamepad-2": "Spil",
  "hard-drive": "Harddisk",
  server: "Server",
  usb: "Usb",
  cable: "Kabel",
  battery: "Batteri",
  "battery-charging": "Oplader",
  "satellite-dish": "Parabol",
  mic: "Mikrofon",
  // Værktøj og vedligehold
  wrench: "Værktøj",
  hammer: "Hammer",
  drill: "Boremaskine",
  paintbrush: "Maling",
  "paint-roller": "Malerrulle",
  "paint-bucket": "Malerspand",
  brush: "Pensel",
  ruler: "Lineal",
  axe: "Økse",
  shovel: "Skovl",
  pickaxe: "Hakke",
  scissors: "Saks",
  "pocket-knife": "Lommekniv",
  "hard-hat": "Byggehjelm",
  construction: "Byggeri",
  cog: "Tandhjul",
  settings: "Indstillinger",
  "spray-can": "Spraydåse",
  pipette: "Pipette",
  bolt: "Bolt",
  nut: "Nød",
  // Energi og forsyning
  plug: "El",
  "plug-zap": "Stikkontakt",
  zap: "Strøm",
  power: "Tænd/sluk",
  droplet: "Vand",
  waves: "Bølger",
  flame: "Varme",
  fuel: "Brændstof",
  gauge: "Måler",
  thermometer: "Termometer",
  snowflake: "Kulde",
  sun: "Sol",
  "cloud-rain": "Regn",
  wind: "Vind",
  umbrella: "Paraply",
  // Have og natur
  "tree-pine": "Have",
  "tree-deciduous": "Løvtræ",
  trees: "Skov",
  "tree-palm": "Palme",
  "flower-2": "Blomst",
  flower: "Blomstereng",
  leaf: "Blad",
  sprout: "Spire",
  shrub: "Busk",
  clover: "Kløver",
  mountain: "Bjerg",
  "mountain-snow": "Sneklædt bjerg",
  // Køretøjer og transport
  car: "Bil",
  "car-front": "Bil forfra",
  "car-taxi-front": "Taxa",
  truck: "Lastbil",
  bus: "Bus",
  caravan: "Campingvogn",
  tractor: "Traktor",
  forklift: "Truck",
  bike: "Cykel",
  sailboat: "Båd",
  ship: "Skib",
  plane: "Rejse",
  "train-front": "Tog",
  "tram-front": "Letbane",
  "circle-parking": "Parkering",
  "traffic-cone": "Kegle",
  route: "Rute",
  navigation: "Navigation",
  // Rejser og fritid
  luggage: "Kuffert",
  backpack: "Rygsæk",
  tent: "Camping",
  "tent-tree": "Telt i skov",
  map: "Landkort",
  compass: "Kompas",
  globe: "Globus",
  ticket: "Billet",
  binoculars: "Kikkert",
  // Hobby og sport
  music: "Musik",
  guitar: "Guitar",
  piano: "Klaver",
  drum: "Tromme",
  book: "Bog",
  "book-open": "Åben bog",
  library: "Bibliotek",
  palette: "Kunst",
  puzzle: "Puslespil",
  dices: "Terninger",
  trophy: "Pokal",
  medal: "Medalje",
  dumbbell: "Træning",
  volleyball: "Bold",
  film: "Film",
  clapperboard: "Biograf",
  drama: "Teater",
  telescope: "Teleskop",
  sparkles: "Glimmer",
  swords: "Sværd",
  // Tøj og personligt
  shirt: "Tøj",
  gem: "Smykke",
  glasses: "Briller",
  crown: "Krone",
  footprints: "Fodspor",
  "shopping-bag": "Indkøbspose",
  ribbon: "Sløjfe",
  gift: "Gave",
  baby: "Baby",
  // Dyr
  dog: "Hund",
  cat: "Kat",
  "paw-print": "Dyr",
  bird: "Fugl",
  rabbit: "Kanin",
  rat: "Rotte",
  squirrel: "Egern",
  turtle: "Skildpadde",
  snail: "Snegl",
  bug: "Insekt",
  bone: "Knogle",
  feather: "Fjer",
  // Personer og kontakter
  user: "Person",
  users: "Familie",
  "user-round": "Profil",
  smile: "Smil",
  contact: "Virksomhed",
  phone: "Telefon",
  mail: "Post",
  "map-pin": "Sted",
  briefcase: "Arbejde",
  school: "Skole",
  "graduation-cap": "Uddannelse",
  handshake: "Aftale",
  church: "Kirke",
  heart: "Hjerte",
  // Økonomi
  landmark: "Bank",
  wallet: "Pung",
  "credit-card": "Kort",
  "piggy-bank": "Opsparing",
  banknote: "Pengeseddel",
  coins: "Mønter",
  euro: "Euro",
  "hand-coins": "Betaling",
  calculator: "Lommeregner",
  percent: "Procent",
  "chart-line": "Graf",
  "chart-pie": "Lagkagediagram",
  "trending-up": "Stigning",
  "shopping-cart": "Indkøb",
  store: "Butik",
  receipt: "Kvittering",
  scale: "Jura",
  vault: "Pengeskab",
  // Sundhed og forsikring
  shield: "Forsikring",
  "shield-check": "Sikret",
  stethoscope: "Læge",
  pill: "Medicin",
  syringe: "Sprøjte",
  "heart-pulse": "Puls",
  activity: "Aktivitet",
  hospital: "Hospital",
  ambulance: "Ambulance",
  bandage: "Plaster",
  "briefcase-medical": "Førstehjælp",
  eye: "Øje",
  brain: "Hjerne",
  accessibility: "Tilgængelighed",
  "life-buoy": "Redningskrans",
  // Dokumenter og andet
  star: "Stjerne",
  tag: "Mærke",
  "file-text": "Dokument",
  folder: "Mappe",
  "clipboard-list": "Tjekliste",
  calendar: "Kalender",
  bell: "Klokke",
  bookmark: "Bogmærke",
  flag: "Flag",
  paperclip: "Clips",
  pen: "Pen",
  notebook: "Notesbog",
  "sticky-note": "Note",
  inbox: "Indbakke",
  "triangle-alert": "Advarsel",
  info: "Information",
  "circle-help": "Spørgsmål",
} as const;
export type RecordIconName = keyof typeof RECORD_ICONS;
export const RECORD_ICON_NAMES = Object.keys(RECORD_ICONS) as RecordIconName[];

/** Themes for the picker. Every icon is in exactly one group. */
export const RECORD_ICON_GROUPS: { label: string; icons: RecordIconName[] }[] = [
  { label: "Hjem og bolig", icons: ["package", "house", "building-2", "building", "warehouse", "hotel", "door-open", "door-closed", "key", "key-round", "lock", "sofa", "armchair", "bed", "bed-double", "bed-single", "lamp", "lamp-desk", "lamp-floor", "lamp-ceiling", "lightbulb", "fan", "air-vent", "heater", "bath", "shower-head", "toilet", "blinds", "frame", "image", "clock", "alarm-clock", "fence", "brick-wall", "house-plug", "fire-extinguisher", "siren", "cctv", "mailbox", "archive", "boxes", "trash-2", "recycle"] },
  { label: "Køkken og mad", icons: ["refrigerator", "washing-machine", "microwave", "cooking-pot", "chef-hat", "utensils", "utensils-crossed", "coffee", "cup-soda", "glass-water", "wine", "beer", "milk", "apple", "carrot", "salad", "croissant", "wheat", "egg", "fish", "beef", "pizza", "sandwich", "soup", "cake", "cookie", "ice-cream-cone"] },
  { label: "Teknik og elektronik", icons: ["tv", "laptop", "monitor", "smartphone", "tablet", "watch", "headphones", "speaker", "radio", "camera", "projector", "printer", "router", "wifi", "keyboard", "mouse", "gamepad-2", "hard-drive", "server", "usb", "cable", "battery", "battery-charging", "satellite-dish", "mic"] },
  { label: "Værktøj og vedligehold", icons: ["wrench", "hammer", "drill", "paintbrush", "paint-roller", "paint-bucket", "brush", "ruler", "axe", "shovel", "pickaxe", "scissors", "pocket-knife", "hard-hat", "construction", "cog", "settings", "spray-can", "pipette", "bolt", "nut"] },
  { label: "Energi og forsyning", icons: ["plug", "plug-zap", "zap", "power", "droplet", "waves", "flame", "fuel", "gauge", "thermometer", "snowflake", "sun", "cloud-rain", "wind", "umbrella"] },
  { label: "Have og natur", icons: ["tree-pine", "tree-deciduous", "trees", "tree-palm", "flower-2", "flower", "leaf", "sprout", "shrub", "clover", "mountain", "mountain-snow"] },
  { label: "Køretøjer og transport", icons: ["car", "car-front", "car-taxi-front", "truck", "bus", "caravan", "tractor", "forklift", "bike", "sailboat", "ship", "plane", "train-front", "tram-front", "circle-parking", "traffic-cone", "route", "navigation"] },
  { label: "Rejser og fritid", icons: ["luggage", "backpack", "tent", "tent-tree", "map", "compass", "globe", "ticket", "binoculars"] },
  { label: "Hobby og sport", icons: ["music", "guitar", "piano", "drum", "book", "book-open", "library", "palette", "puzzle", "dices", "trophy", "medal", "dumbbell", "volleyball", "film", "clapperboard", "drama", "telescope", "sparkles", "swords"] },
  { label: "Tøj og personligt", icons: ["shirt", "gem", "glasses", "crown", "footprints", "shopping-bag", "ribbon", "gift", "baby"] },
  { label: "Dyr", icons: ["dog", "cat", "paw-print", "bird", "rabbit", "rat", "squirrel", "turtle", "snail", "bug", "bone", "feather"] },
  { label: "Personer og kontakter", icons: ["user", "users", "user-round", "smile", "contact", "phone", "mail", "map-pin", "briefcase", "school", "graduation-cap", "handshake", "church", "heart"] },
  { label: "Økonomi", icons: ["landmark", "wallet", "credit-card", "piggy-bank", "banknote", "coins", "euro", "hand-coins", "calculator", "percent", "chart-line", "chart-pie", "trending-up", "shopping-cart", "store", "receipt", "scale", "vault"] },
  { label: "Sundhed og forsikring", icons: ["shield", "shield-check", "stethoscope", "pill", "syringe", "heart-pulse", "activity", "hospital", "ambulance", "bandage", "briefcase-medical", "eye", "brain", "accessibility", "life-buoy"] },
  { label: "Dokumenter og andet", icons: ["star", "tag", "file-text", "folder", "clipboard-list", "calendar", "bell", "bookmark", "flag", "paperclip", "pen", "notebook", "sticky-note", "inbox", "triangle-alert", "info", "circle-help"] },
];

/** Extra Danish search words for an icon, beyond its label and its group. */
export const RECORD_ICON_KEYWORDS: Partial<Record<RecordIconName, string>> = {
  package: "kasse æske",
  house: "hjem bolig villa",
  "building-2": "lejlighed etage",
  building: "lejlighed boligblok",
  warehouse: "garage skur depot",
  hotel: "feriebolig",
  "door-open": "indgang",
  key: "lås",
  "key-round": "nøglebrik",
  lock: "sikkerhed",
  sofa: "stue møbel",
  armchair: "stol møbel",
  bed: "soveværelse",
  "bed-double": "soveværelse",
  "bed-single": "børneværelse",
  lamp: "belysning",
  "lamp-desk": "belysning",
  "lamp-floor": "belysning",
  "lamp-ceiling": "belysning",
  lightbulb: "belysning lys",
  fan: "blæser",
  "air-vent": "emhætte",
  heater: "varme ovn",
  bath: "badeværelse",
  "shower-head": "badeværelse",
  toilet: "badeværelse wc",
  blinds: "gardiner vindue",
  frame: "kunst",
  image: "maleri foto",
  clock: "vægur",
  fence: "have grund",
  "brick-wall": "murværk facade",
  "house-plug": "installation",
  "fire-extinguisher": "sikkerhed brand",
  siren: "tyverialarm røgalarm",
  cctv: "kamera alarm",
  archive: "arkiv kasse",
  boxes: "opbevaring",
  "trash-2": "affald",
  recycle: "affald sortering",
  refrigerator: "frys",
  "washing-machine": "tørretumbler vask",
  "cooking-pot": "gryde",
  "chef-hat": "madlavning",
  utensils: "spisning",
  "utensils-crossed": "spisning",
  coffee: "kop",
  "cup-soda": "drikke",
  "glass-water": "drikke",
  wine: "drikke",
  beer: "drikke",
  milk: "mejeri",
  apple: "frugt",
  carrot: "grøntsag",
  salad: "grøntsag",
  croissant: "brød",
  wheat: "mel brød",
  fish: "lystfiskeri",
  sandwich: "madpakke",
  cake: "fødselsdag",
  tv: "fjernsyn",
  laptop: "bærbar pc",
  monitor: "pc",
  smartphone: "telefon",
  tablet: "ipad",
  watch: "smartwatch ur",
  camera: "foto",
  router: "internet netværk",
  wifi: "internet netværk",
  "gamepad-2": "konsol",
  "hard-drive": "backup",
  server: "nas",
  cable: "ledning",
  "battery-charging": "batteri",
  wrench: "skruenøgle reparation",
  paintbrush: "pensel",
  "paint-roller": "maling",
  "paint-bucket": "maling",
  ruler: "mål",
  axe: "brænde",
  shovel: "have",
  "hard-hat": "håndværker",
  construction: "renovering",
  cog: "indstilling mekanik",
  bolt: "møtrik",
  plug: "stik strøm",
  "plug-zap": "strøm",
  zap: "elektricitet lyn",
  droplet: "forsyning",
  waves: "hav sø",
  flame: "fyr",
  fuel: "benzin diesel tankstation",
  gauge: "forbrug",
  thermometer: "temperatur",
  snowflake: "frost",
  sun: "sommer",
  "cloud-rain": "vejr",
  wind: "vejr",
  umbrella: "regn",
  "tree-pine": "gran træ jul",
  "tree-deciduous": "træ",
  trees: "træer",
  "tree-palm": "ferie",
  sprout: "plante køkkenhave",
  shrub: "hæk",
  clover: "held",
  "mountain-snow": "ski",
  truck: "varevogn",
  tractor: "plæneklipper",
  forklift: "gaffeltruck",
  sailboat: "sejlbåd",
  ship: "færge",
  plane: "fly",
  "traffic-cone": "vejarbejde",
  route: "vej",
  navigation: "gps",
  luggage: "bagage rejse",
  tent: "telt",
  "tent-tree": "camping",
  globe: "verden",
  "book-open": "læsning",
  library: "bøger",
  palette: "palet farver",
  dices: "brætspil",
  dumbbell: "fitness",
  volleyball: "sport",
  footprints: "sko",
  baby: "barn",
  "paw-print": "kæledyr",
  rat: "gnaver",
  bug: "bille",
  "user-round": "person",
  mail: "e-mail brev",
  "map-pin": "adresse",
  briefcase: "job",
  "graduation-cap": "studie",
  "credit-card": "betalingskort",
  banknote: "kontanter",
  calculator: "budget",
  percent: "rente",
  "chart-line": "udvikling",
  "chart-pie": "fordeling budget",
  "trending-up": "investering",
  scale: "ret",
  vault: "boks",
  "shield-check": "garanti",
  syringe: "vaccine",
  "heart-pulse": "helbred",
  eye: "optiker",
  accessibility: "handicap",
  star: "favorit",
  "file-text": "fil",
  bell: "påmindelse",
  paperclip: "bilag",
  pen: "skrive",
  "circle-help": "hjælp",
};

const groupOf = new Map<RecordIconName, string>(RECORD_ICON_GROUPS.flatMap((g) => g.icons.map((n) => [n, g.label] as const)));
const haystack = (n: RecordIconName) =>
  [RECORD_ICONS[n], RECORD_ICON_KEYWORDS[n] ?? "", groupOf.get(n) ?? "", n.replace(/-/g, " ")].join(" ").toLowerCase();

/**
 * The icons that match a search, in picker order. Every word of the query must occur in the icon's
 * label, search words, group or Lucide name. An empty query matches all icons.
 */
export function searchRecordIcons(query: string): RecordIconName[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return RECORD_ICON_NAMES;
  return RECORD_ICON_NAMES.filter((n) => {
    const h = haystack(n);
    return words.every((w) => h.includes(w));
  });
}

/** Ready-made colors (readable on the light and the dark theme). Any #rrggbb can be chosen too. */
export const RECORD_ICON_COLORS: { color: string; label: string }[] = [
  { color: "#dc2626", label: "Rød" },
  { color: "#ea580c", label: "Orange" },
  { color: "#ca8a04", label: "Gul" },
  { color: "#16a34a", label: "Grøn" },
  { color: "#0d9488", label: "Blågrøn" },
  { color: "#2563eb", label: "Blå" },
  { color: "#7c3aed", label: "Lilla" },
  { color: "#db2777", label: "Pink" },
  { color: "#78716c", label: "Grå" },
];

export interface RecordIcon {
  icon: RecordIconName;
  /** #rrggbb, or null for the theme's color. */
  color: string | null;
}

const PREFIX = "record_icon:";
const keyOf = (type: string, id: string) => `${PREFIX}${type}:${id}`;
const COLOR_RE = /^#[0-9a-f]{6}$/;

export const isRecordIconType = (t: string): t is RecordIconType => (RECORD_ICON_TYPES as readonly string[]).includes(t);

function parseStored(json: string): RecordIcon | null {
  try {
    const v = JSON.parse(json) as { icon?: unknown; color?: unknown };
    if (typeof v.icon !== "string" || !(v.icon in RECORD_ICONS)) return null;
    const color = typeof v.color === "string" && COLOR_RE.test(v.color) ? v.color : null;
    return { icon: v.icon as RecordIconName, color };
  } catch {
    return null;
  }
}

/** The icons of every record of a type, by record id. Unknown or broken values are left out. */
export async function recordIcons(db: DbAdapter, type: string): Promise<Map<string, RecordIcon>> {
  const prefix = keyOf(type, "");
  // Bound by substr instead of LIKE so "_" in type names is not a wildcard.
  const rows = await db.select<{ key: string; value_json: string }>("SELECT key, value_json FROM setting WHERE substr(key, 1, ?) = ?", [prefix.length, prefix]);
  const out = new Map<string, RecordIcon>();
  for (const r of rows) {
    const v = parseStored(r.value_json);
    if (v) out.set(r.key.slice(prefix.length), v);
  }
  return out;
}

export async function getRecordIcon(db: DbAdapter, type: string, id: string): Promise<RecordIcon | null> {
  const r = await db.select<{ value_json: string }>("SELECT value_json FROM setting WHERE key = ?", [keyOf(type, id)]);
  return r[0] ? parseStored(r[0].value_json) : null;
}

/** Sets a record's icon and color, or removes it with null. Validated and audited like other settings. */
export async function setRecordIcon(ctx: Ctx, type: string, id: string, value: { icon: string; color?: string | null } | null): Promise<void> {
  if (!isRecordIconType(type)) throw new ValidationError([{ path: "target_type", message: "Denne type kan ikke have et ikon" }], "record_icon");
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ValidationError([{ path: "target_id", message: "Ugyldigt id" }], "record_icon");
  let next: RecordIcon | null = null;
  if (value) {
    if (!(value.icon in RECORD_ICONS)) throw new ValidationError([{ path: "icon", message: "Ukendt ikon" }], "record_icon");
    const color = value.color ? value.color.toLowerCase() : null;
    if (color !== null && !COLOR_RE.test(color)) throw new ValidationError([{ path: "color", message: "Farven skal skrives som #rrggbb" }], "record_icon");
    next = { icon: value.icon as RecordIconName, color };
  }
  const key = keyOf(type, id);
  await ctx.db.transaction(async (tx) => {
    const before = await tx.select<{ value_json: string }>("SELECT value_json FROM setting WHERE key = ?", [key]);
    const prev = before[0] ? (JSON.parse(before[0].value_json) as unknown) : null;
    if (!next) {
      if (!before[0]) return;
      await recordDeletes(tx, "setting", "key = ?", [key]);
      await tx.execute("DELETE FROM setting WHERE key = ?", [key]);
      await writeAudit({ ...ctx, db: tx }, "setting", key, "delete", { value: [prev, null] });
      return;
    }
    const json = JSON.stringify(next);
    if (before[0]?.value_json === json) return;
    await tx.execute("INSERT INTO setting (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json", [key, json]);
    recordUndo(tx, before[0]
      ? { kind: "update", table: "setting", key: { key }, before: { value_json: before[0].value_json }, after: { value_json: json } }
      : { kind: "insert", table: "setting", key: { key } });
    await writeAudit({ ...ctx, db: tx }, "setting", key, before[0] ? "update" : "create", { value: [prev, next] });
  });
}
