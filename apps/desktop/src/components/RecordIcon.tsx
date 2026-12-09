import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AccessibilityIcon,
  ActivityIcon,
  AirVentIcon,
  AlarmClockIcon,
  AmbulanceIcon,
  AppleIcon,
  ArchiveIcon,
  ArmchairIcon,
  AxeIcon,
  BabyIcon,
  BackpackIcon,
  BandageIcon,
  BanknoteIcon,
  BathIcon,
  BatteryIcon,
  BatteryChargingIcon,
  BedIcon,
  BedDoubleIcon,
  BedSingleIcon,
  BeefIcon,
  BeerIcon,
  BellIcon,
  BikeIcon,
  BinocularsIcon,
  BirdIcon,
  BlindsIcon,
  BoltIcon,
  BoneIcon,
  BookIcon,
  BookOpenIcon,
  BookmarkIcon,
  BoxesIcon,
  BrainIcon,
  BrickWallIcon,
  BriefcaseIcon,
  BriefcaseMedicalIcon,
  BrushIcon,
  BugIcon,
  BuildingIcon,
  Building2Icon,
  BusIcon,
  CableIcon,
  CakeIcon,
  CalculatorIcon,
  CalendarIcon,
  CameraIcon,
  CarIcon,
  CarFrontIcon,
  CarTaxiFrontIcon,
  CaravanIcon,
  CarrotIcon,
  CatIcon,
  CctvIcon,
  ChartLineIcon,
  ChartPieIcon,
  ChefHatIcon,
  ChurchIcon,
  CircleHelpIcon,
  CircleParkingIcon,
  ClapperboardIcon,
  ClipboardListIcon,
  ClockIcon,
  CloudRainIcon,
  CloverIcon,
  CoffeeIcon,
  CogIcon,
  CoinsIcon,
  CompassIcon,
  ConstructionIcon,
  ContactIcon,
  CookieIcon,
  CookingPotIcon,
  CreditCardIcon,
  CroissantIcon,
  CrownIcon,
  CupSodaIcon,
  DicesIcon,
  DogIcon,
  DoorClosedIcon,
  DoorOpenIcon,
  DramaIcon,
  DrillIcon,
  DropletIcon,
  DrumIcon,
  DumbbellIcon,
  EggIcon,
  EuroIcon,
  EyeIcon,
  FanIcon,
  FeatherIcon,
  FenceIcon,
  FileTextIcon,
  FilmIcon,
  FireExtinguisherIcon,
  FishIcon,
  FlagIcon,
  FlameIcon,
  FlowerIcon,
  Flower2Icon,
  FolderIcon,
  FootprintsIcon,
  ForkliftIcon,
  FrameIcon,
  FuelIcon,
  Gamepad2Icon,
  GaugeIcon,
  GemIcon,
  GiftIcon,
  GlassWaterIcon,
  GlassesIcon,
  GlobeIcon,
  GraduationCapIcon,
  GuitarIcon,
  HammerIcon,
  HandCoinsIcon,
  HandshakeIcon,
  HardDriveIcon,
  HardHatIcon,
  HeadphonesIcon,
  HeartIcon,
  HeartPulseIcon,
  HeaterIcon,
  HospitalIcon,
  HotelIcon,
  HouseIcon,
  HousePlugIcon,
  IceCreamConeIcon,
  ImageIcon,
  InboxIcon,
  InfoIcon,
  KeyIcon,
  KeyRoundIcon,
  KeyboardIcon,
  LampIcon,
  LampCeilingIcon,
  LampDeskIcon,
  LampFloorIcon,
  LandmarkIcon,
  LaptopIcon,
  LeafIcon,
  LibraryIcon,
  LifeBuoyIcon,
  LightbulbIcon,
  LockIcon,
  LuggageIcon,
  MailIcon,
  MailboxIcon,
  MapIcon,
  MapPinIcon,
  MedalIcon,
  MicIcon,
  MicrowaveIcon,
  MilkIcon,
  MonitorIcon,
  MountainIcon,
  MountainSnowIcon,
  MouseIcon,
  MusicIcon,
  NavigationIcon,
  NotebookIcon,
  NutIcon,
  PackageIcon,
  PaintBucketIcon,
  PaintRollerIcon,
  PaintbrushIcon,
  PaletteIcon,
  PaperclipIcon,
  PawPrintIcon,
  PenIcon,
  PercentIcon,
  PhoneIcon,
  PianoIcon,
  PickaxeIcon,
  PiggyBankIcon,
  PillIcon,
  PipetteIcon,
  PizzaIcon,
  PlaneIcon,
  PlugIcon,
  PlugZapIcon,
  PocketKnifeIcon,
  PowerIcon,
  PrinterIcon,
  ProjectorIcon,
  PuzzleIcon,
  RabbitIcon,
  RadioIcon,
  RatIcon,
  ReceiptIcon,
  RecycleIcon,
  RefrigeratorIcon,
  RibbonIcon,
  RouteIcon,
  RouterIcon,
  RulerIcon,
  SailboatIcon,
  SaladIcon,
  SandwichIcon,
  SatelliteDishIcon,
  ScaleIcon,
  SchoolIcon,
  ScissorsIcon,
  ServerIcon,
  SettingsIcon,
  ShieldIcon,
  ShieldCheckIcon,
  ShipIcon,
  ShirtIcon,
  ShoppingBagIcon,
  ShoppingCartIcon,
  ShovelIcon,
  ShowerHeadIcon,
  ShrubIcon,
  SirenIcon,
  SmartphoneIcon,
  SmileIcon,
  SnailIcon,
  SnowflakeIcon,
  SofaIcon,
  SoupIcon,
  SparklesIcon,
  SpeakerIcon,
  SprayCanIcon,
  SproutIcon,
  SquirrelIcon,
  StarIcon,
  StethoscopeIcon,
  StickyNoteIcon,
  StoreIcon,
  SunIcon,
  SwordsIcon,
  SyringeIcon,
  TabletIcon,
  TagIcon,
  TelescopeIcon,
  TentIcon,
  TentTreeIcon,
  ThermometerIcon,
  TicketIcon,
  ToiletIcon,
  TractorIcon,
  TrafficConeIcon,
  TrainFrontIcon,
  TramFrontIcon,
  Trash2Icon,
  TreeDeciduousIcon,
  TreePalmIcon,
  TreePineIcon,
  TreesIcon,
  TrendingUpIcon,
  TriangleAlertIcon,
  TrophyIcon,
  TruckIcon,
  TurtleIcon,
  TvIcon,
  UmbrellaIcon,
  UsbIcon,
  UserIcon,
  UserRoundIcon,
  UsersIcon,
  UtensilsIcon,
  UtensilsCrossedIcon,
  VaultIcon,
  VolleyballIcon,
  WalletIcon,
  WarehouseIcon,
  WashingMachineIcon,
  WatchIcon,
  WavesIcon,
  WheatIcon,
  WifiIcon,
  WindIcon,
  WineIcon,
  WrenchIcon,
  ZapIcon,
  type LucideIcon,
} from "lucide-react";
import {
  addCustomIcon,
  CUSTOM_ICON_MAX_BYTES,
  customIconId,
  customIcons,
  RECORD_ICON_COLORS,
  RECORD_ICON_GROUPS,
  RECORD_ICONS,
  recordIcons,
  removeCustomIcon,
  searchRecordIcons,
  type CustomIcon,
  type RecordIcon,
  type RecordIconName,
} from "@ppm/core";
import { errorText, useSession } from "../app/session";

/** The Lucide component for each icon in core's list (the type makes the map complete). */
export const ICON_COMPONENTS: Record<RecordIconName, LucideIcon> = {
  package: PackageIcon,
  house: HouseIcon,
  "building-2": Building2Icon,
  building: BuildingIcon,
  warehouse: WarehouseIcon,
  hotel: HotelIcon,
  "door-open": DoorOpenIcon,
  "door-closed": DoorClosedIcon,
  key: KeyIcon,
  "key-round": KeyRoundIcon,
  lock: LockIcon,
  sofa: SofaIcon,
  armchair: ArmchairIcon,
  bed: BedIcon,
  "bed-double": BedDoubleIcon,
  "bed-single": BedSingleIcon,
  lamp: LampIcon,
  "lamp-desk": LampDeskIcon,
  "lamp-floor": LampFloorIcon,
  "lamp-ceiling": LampCeilingIcon,
  lightbulb: LightbulbIcon,
  fan: FanIcon,
  "air-vent": AirVentIcon,
  heater: HeaterIcon,
  bath: BathIcon,
  "shower-head": ShowerHeadIcon,
  toilet: ToiletIcon,
  blinds: BlindsIcon,
  frame: FrameIcon,
  image: ImageIcon,
  clock: ClockIcon,
  "alarm-clock": AlarmClockIcon,
  fence: FenceIcon,
  "brick-wall": BrickWallIcon,
  "house-plug": HousePlugIcon,
  "fire-extinguisher": FireExtinguisherIcon,
  siren: SirenIcon,
  cctv: CctvIcon,
  mailbox: MailboxIcon,
  archive: ArchiveIcon,
  boxes: BoxesIcon,
  "trash-2": Trash2Icon,
  recycle: RecycleIcon,
  refrigerator: RefrigeratorIcon,
  "washing-machine": WashingMachineIcon,
  microwave: MicrowaveIcon,
  "cooking-pot": CookingPotIcon,
  "chef-hat": ChefHatIcon,
  utensils: UtensilsIcon,
  "utensils-crossed": UtensilsCrossedIcon,
  coffee: CoffeeIcon,
  "cup-soda": CupSodaIcon,
  "glass-water": GlassWaterIcon,
  wine: WineIcon,
  beer: BeerIcon,
  milk: MilkIcon,
  apple: AppleIcon,
  carrot: CarrotIcon,
  salad: SaladIcon,
  croissant: CroissantIcon,
  wheat: WheatIcon,
  egg: EggIcon,
  fish: FishIcon,
  beef: BeefIcon,
  pizza: PizzaIcon,
  sandwich: SandwichIcon,
  soup: SoupIcon,
  cake: CakeIcon,
  cookie: CookieIcon,
  "ice-cream-cone": IceCreamConeIcon,
  tv: TvIcon,
  laptop: LaptopIcon,
  monitor: MonitorIcon,
  smartphone: SmartphoneIcon,
  tablet: TabletIcon,
  watch: WatchIcon,
  headphones: HeadphonesIcon,
  speaker: SpeakerIcon,
  radio: RadioIcon,
  camera: CameraIcon,
  projector: ProjectorIcon,
  printer: PrinterIcon,
  router: RouterIcon,
  wifi: WifiIcon,
  keyboard: KeyboardIcon,
  mouse: MouseIcon,
  "gamepad-2": Gamepad2Icon,
  "hard-drive": HardDriveIcon,
  server: ServerIcon,
  usb: UsbIcon,
  cable: CableIcon,
  battery: BatteryIcon,
  "battery-charging": BatteryChargingIcon,
  "satellite-dish": SatelliteDishIcon,
  mic: MicIcon,
  wrench: WrenchIcon,
  hammer: HammerIcon,
  drill: DrillIcon,
  paintbrush: PaintbrushIcon,
  "paint-roller": PaintRollerIcon,
  "paint-bucket": PaintBucketIcon,
  brush: BrushIcon,
  ruler: RulerIcon,
  axe: AxeIcon,
  shovel: ShovelIcon,
  pickaxe: PickaxeIcon,
  scissors: ScissorsIcon,
  "pocket-knife": PocketKnifeIcon,
  "hard-hat": HardHatIcon,
  construction: ConstructionIcon,
  cog: CogIcon,
  settings: SettingsIcon,
  "spray-can": SprayCanIcon,
  pipette: PipetteIcon,
  bolt: BoltIcon,
  nut: NutIcon,
  plug: PlugIcon,
  "plug-zap": PlugZapIcon,
  zap: ZapIcon,
  power: PowerIcon,
  droplet: DropletIcon,
  waves: WavesIcon,
  flame: FlameIcon,
  fuel: FuelIcon,
  gauge: GaugeIcon,
  thermometer: ThermometerIcon,
  snowflake: SnowflakeIcon,
  sun: SunIcon,
  "cloud-rain": CloudRainIcon,
  wind: WindIcon,
  umbrella: UmbrellaIcon,
  "tree-pine": TreePineIcon,
  "tree-deciduous": TreeDeciduousIcon,
  trees: TreesIcon,
  "tree-palm": TreePalmIcon,
  "flower-2": Flower2Icon,
  flower: FlowerIcon,
  leaf: LeafIcon,
  sprout: SproutIcon,
  shrub: ShrubIcon,
  clover: CloverIcon,
  mountain: MountainIcon,
  "mountain-snow": MountainSnowIcon,
  car: CarIcon,
  "car-front": CarFrontIcon,
  "car-taxi-front": CarTaxiFrontIcon,
  truck: TruckIcon,
  bus: BusIcon,
  caravan: CaravanIcon,
  tractor: TractorIcon,
  forklift: ForkliftIcon,
  bike: BikeIcon,
  sailboat: SailboatIcon,
  ship: ShipIcon,
  plane: PlaneIcon,
  "train-front": TrainFrontIcon,
  "tram-front": TramFrontIcon,
  "circle-parking": CircleParkingIcon,
  "traffic-cone": TrafficConeIcon,
  route: RouteIcon,
  navigation: NavigationIcon,
  luggage: LuggageIcon,
  backpack: BackpackIcon,
  tent: TentIcon,
  "tent-tree": TentTreeIcon,
  map: MapIcon,
  compass: CompassIcon,
  globe: GlobeIcon,
  ticket: TicketIcon,
  binoculars: BinocularsIcon,
  music: MusicIcon,
  guitar: GuitarIcon,
  piano: PianoIcon,
  drum: DrumIcon,
  book: BookIcon,
  "book-open": BookOpenIcon,
  library: LibraryIcon,
  palette: PaletteIcon,
  puzzle: PuzzleIcon,
  dices: DicesIcon,
  trophy: TrophyIcon,
  medal: MedalIcon,
  dumbbell: DumbbellIcon,
  volleyball: VolleyballIcon,
  film: FilmIcon,
  clapperboard: ClapperboardIcon,
  drama: DramaIcon,
  telescope: TelescopeIcon,
  sparkles: SparklesIcon,
  swords: SwordsIcon,
  shirt: ShirtIcon,
  gem: GemIcon,
  glasses: GlassesIcon,
  crown: CrownIcon,
  footprints: FootprintsIcon,
  "shopping-bag": ShoppingBagIcon,
  ribbon: RibbonIcon,
  gift: GiftIcon,
  baby: BabyIcon,
  dog: DogIcon,
  cat: CatIcon,
  "paw-print": PawPrintIcon,
  bird: BirdIcon,
  rabbit: RabbitIcon,
  rat: RatIcon,
  squirrel: SquirrelIcon,
  turtle: TurtleIcon,
  snail: SnailIcon,
  bug: BugIcon,
  bone: BoneIcon,
  feather: FeatherIcon,
  user: UserIcon,
  users: UsersIcon,
  "user-round": UserRoundIcon,
  smile: SmileIcon,
  contact: ContactIcon,
  phone: PhoneIcon,
  mail: MailIcon,
  "map-pin": MapPinIcon,
  briefcase: BriefcaseIcon,
  school: SchoolIcon,
  "graduation-cap": GraduationCapIcon,
  handshake: HandshakeIcon,
  church: ChurchIcon,
  heart: HeartIcon,
  landmark: LandmarkIcon,
  wallet: WalletIcon,
  "credit-card": CreditCardIcon,
  "piggy-bank": PiggyBankIcon,
  banknote: BanknoteIcon,
  coins: CoinsIcon,
  euro: EuroIcon,
  "hand-coins": HandCoinsIcon,
  calculator: CalculatorIcon,
  percent: PercentIcon,
  "chart-line": ChartLineIcon,
  "chart-pie": ChartPieIcon,
  "trending-up": TrendingUpIcon,
  "shopping-cart": ShoppingCartIcon,
  store: StoreIcon,
  receipt: ReceiptIcon,
  scale: ScaleIcon,
  vault: VaultIcon,
  shield: ShieldIcon,
  "shield-check": ShieldCheckIcon,
  stethoscope: StethoscopeIcon,
  pill: PillIcon,
  syringe: SyringeIcon,
  "heart-pulse": HeartPulseIcon,
  activity: ActivityIcon,
  hospital: HospitalIcon,
  ambulance: AmbulanceIcon,
  bandage: BandageIcon,
  "briefcase-medical": BriefcaseMedicalIcon,
  eye: EyeIcon,
  brain: BrainIcon,
  accessibility: AccessibilityIcon,
  "life-buoy": LifeBuoyIcon,
  star: StarIcon,
  tag: TagIcon,
  "file-text": FileTextIcon,
  folder: FolderIcon,
  "clipboard-list": ClipboardListIcon,
  calendar: CalendarIcon,
  bell: BellIcon,
  bookmark: BookmarkIcon,
  flag: FlagIcon,
  paperclip: PaperclipIcon,
  pen: PenIcon,
  notebook: NotebookIcon,
  "sticky-note": StickyNoteIcon,
  inbox: InboxIcon,
  "triangle-alert": TriangleAlertIcon,
  info: InfoIcon,
  "circle-help": CircleHelpIcon,
};

const label = (name: RecordIconName) => RECORD_ICONS[name];

/** Icons for every record of a type. The key starts with the type, so saving that type's form refreshes it. */
export function useRecordIcons(type: string | undefined) {
  const { archive } = useSession();
  return useQuery({ queryKey: [type ?? "", "record_icon"], queryFn: () => recordIcons(archive.db, type!), enabled: Boolean(type) }).data;
}

/** The user's uploaded SVG icons (shared by every list). */
export function useCustomIcons() {
  const { archive } = useSession();
  return useQuery({ queryKey: ["custom_icon"], queryFn: () => customIcons(archive.db) }).data;
}

/** A picked file as text (FileReader works in every webview, also where File.text() is missing). */
const readText = (f: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result ?? ""));
    r.onerror = () => reject(new Error("Filen kunne ikke læses"));
    r.readAsText(f);
  });

const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** The name of an icon value: the Danish label, or the uploaded icon's name. */
function iconLabel(value: RecordIcon, custom: CustomIcon[] | undefined): string {
  const cid = customIconId(value.icon);
  if (!cid) return label(value.icon as RecordIconName);
  return custom?.find((c) => c.id === cid)?.name ?? "Eget ikon";
}

/**
 * An uploaded SVG icon. Always shown as an image (never put into the page as markup), so nothing in the
 * file can run. With a color chosen, the icon's shape is filled with that color (a CSS mask), like the
 * built-in icons; without one the file's own colors are kept.
 */
function CustomGlyph({ icon, color, size }: { icon: CustomIcon; color: string | null; size: number }) {
  const url = svgUrl(icon.svg);
  if (color) {
    const mask = `url("${url}") center / contain no-repeat`;
    return <span className="custom-svg" aria-hidden="true" style={{ width: size, height: size, background: color, mask, WebkitMask: mask }} />;
  }
  return <img className="custom-svg" src={url} alt="" aria-hidden="true" width={size} height={size} draggable={false} />;
}

/** A chosen icon in its color (decorative: the row's text names the record). */
export function RecordIconGlyph({ value, size = 18 }: { value: RecordIcon; size?: number }) {
  const custom = useCustomIcons();
  const cid = customIconId(value.icon);
  if (cid) {
    const icon = custom?.find((c) => c.id === cid);
    // While loading (or if the icon was removed in another window) the standard package icon holds the place.
    return icon ? <CustomGlyph icon={icon} color={value.color} size={size} /> : <PackageIcon size={size} aria-hidden="true" />;
  }
  const Icon = ICON_COMPONENTS[value.icon as RecordIconName] ?? PackageIcon;
  return <Icon size={size} aria-hidden="true" style={value.color ? { color: value.color } : undefined} />;
}

/**
 * Picks an icon and its color for a record. Inline (not a dialog), so it works inside forms and dialogs.
 * "Intet ikon" goes back to the list's standard icon (or the record's photo).
 */
export function IconPicker({ id, value, onChange, disabled }: { id?: string; value: RecordIcon | null; onChange(v: RecordIcon | null): void; disabled?: boolean }) {
  const session = useSession();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const custom = useCustomIcons();
  const color = value?.color ?? null;
  const groups = useMemo(() => {
    const hits = new Set(searchRecordIcons(query));
    return RECORD_ICON_GROUPS.map((g) => ({ label: g.label, icons: g.icons.filter((n) => hits.has(n)) })).filter((g) => g.icons.length > 0);
  }, [query]);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const own = (custom ?? []).filter((c) => words.every((w) => `${c.name} eget ikon svg`.toLowerCase().includes(w)));
  const chosenCustom = value ? customIconId(value.icon) : null;
  // Upload: the file is checked in core (no scripts, links or embedded HTML) and chosen right away.
  const upload = async (f: File) => {
    setUploadError(null);
    try {
      if (f.size > CUSTOM_ICON_MAX_BYTES) throw new Error(`Filen er for stor (højst ${CUSTOM_ICON_MAX_BYTES / 1024} kB)`);
      const icon = await addCustomIcon(session.ctx(), f.name, await readText(f));
      await qc.invalidateQueries({ queryKey: ["custom_icon"] });
      onChange({ icon: `custom:${icon.id}`, color: null });
    } catch (e) {
      setUploadError(errorText(e));
    }
  };
  const remove = async (id: string) => {
    setUploadError(null);
    try {
      await removeCustomIcon(session.ctx(), id);
      await qc.invalidateQueries({ queryKey: ["custom_icon"] });
      // Records that used it go back to their standard icon (and their lists refresh).
      await qc.invalidateQueries({ predicate: (q) => q.queryKey[1] === "record_icon" });
      if (chosenCustom === id) onChange(null);
    } catch (e) {
      setUploadError(errorText(e));
    }
  };
  return (
    <div className="icon-picker">
      <div className="row tight">
        <button id={id} type="button" className="icon-picker-current" aria-expanded={open} onClick={() => setOpen((o) => !o)} disabled={disabled}>
          <span className="row-thumb small" aria-hidden="true">
            {value ? <RecordIconGlyph value={value} /> : null}
          </span>
          {value ? iconLabel(value, custom) : "Standard"}
          <span className="muted small">{open ? "Luk" : "Vælg…"}</span>
        </button>
        {value && (
          <button type="button" className="link" onClick={() => onChange(null)} disabled={disabled}>
            Intet ikon
          </button>
        )}
      </div>
      {open && (
        <div className="icon-picker-panel">
          <input
            type="search"
            className="icon-search"
            placeholder="Søg efter ikon, fx bil, have eller penge"
            aria-label="Søg efter ikon"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            disabled={disabled}
          />
          <div className="icon-groups" role="group" aria-label="Ikon">
            <section className="icon-group" aria-label="Egne ikoner">
              <h4 className="icon-group-label small muted">Egne ikoner</h4>
              {own.length > 0 && (
                <div className="icon-grid">
                  {own.map((c) => {
                    const on = chosenCustom === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className={`icon-choice${on ? " on" : ""}`}
                        aria-label={c.name}
                        title={c.name}
                        aria-pressed={on}
                        disabled={disabled}
                        onClick={() => onChange({ icon: `custom:${c.id}`, color })}
                      >
                        <CustomGlyph icon={c} color={color} size={18} />
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="row tight icon-upload">
                <button type="button" className="link" onClick={() => file.current?.click()} disabled={disabled}>
                  + Upload SVG-ikon…
                </button>
                {chosenCustom && (
                  <button type="button" className="link danger" onClick={() => void remove(chosenCustom)} disabled={disabled} title="Fjerner ikonet fra listen; poster med ikonet får deres standardikon igen">
                    Slet det valgte egne ikon
                  </button>
                )}
                <input
                  ref={file}
                  type="file"
                  accept=".svg,image/svg+xml"
                  hidden
                  aria-label="Vælg en SVG-fil"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void upload(f);
                  }}
                />
              </div>
              {uploadError && (
                <p className="small danger" role="alert">
                  {uploadError}
                </p>
              )}
            </section>
            {groups.map((g) => (
              <section key={g.label} className="icon-group" aria-label={g.label}>
                <h4 className="icon-group-label small muted">{g.label}</h4>
                <div className="icon-grid">
                  {g.icons.map((n) => {
                    const Icon = ICON_COMPONENTS[n];
                    const on = value?.icon === n;
                    return (
                      <button
                        key={n}
                        type="button"
                        className={`icon-choice${on ? " on" : ""}`}
                        aria-label={label(n)}
                        title={label(n)}
                        aria-pressed={on}
                        disabled={disabled}
                        onClick={() => onChange({ icon: n, color })}
                      >
                        <Icon size={18} aria-hidden="true" style={color ? { color } : undefined} />
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
            {groups.length === 0 && own.length === 0 && <p className="small muted">Ingen ikoner passer til »{query.trim()}«.</p>}
          </div>
          <div className="color-row" role="group" aria-label="Farve">
            <button
              type="button"
              className={`color-choice default${color === null ? " on" : ""}`}
              aria-label="Temaets farve"
              title="Temaets farve"
              aria-pressed={color === null}
              disabled={disabled || !value}
              onClick={() => value && onChange({ ...value, color: null })}
            />
            {RECORD_ICON_COLORS.map((c) => (
              <button
                key={c.color}
                type="button"
                className={`color-choice${color === c.color ? " on" : ""}`}
                style={{ background: c.color }}
                aria-label={c.label}
                title={c.label}
                aria-pressed={color === c.color}
                disabled={disabled || !value}
                onClick={() => value && onChange({ ...value, color: c.color })}
              />
            ))}
            <label className="inline small">
              Egen farve
              <input
                type="color"
                value={color ?? "#1f5e54"}
                disabled={disabled || !value}
                onChange={(e) => value && onChange({ ...value, color: e.target.value.toLowerCase() })}
              />
            </label>
          </div>
          {!value && <p className="small muted">Vælg et ikon først, så kan du give det en farve.</p>}
        </div>
      )}
    </div>
  );
}
