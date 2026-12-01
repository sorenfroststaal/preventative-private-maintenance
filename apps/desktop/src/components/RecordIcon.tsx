import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Archive,
  Armchair,
  Baby,
  Bed,
  Bike,
  Book,
  Briefcase,
  Building2,
  Camera,
  Car,
  Cat,
  Coffee,
  Contact,
  CookingPot,
  CreditCard,
  Dog,
  Drill,
  Droplet,
  Dumbbell,
  Flame,
  Flower2,
  Gamepad2,
  Gem,
  Gift,
  Hammer,
  Heart,
  House,
  Key,
  Lamp,
  Landmark,
  Laptop,
  Lightbulb,
  Mail,
  MapPin,
  Music,
  Package,
  Paintbrush,
  PawPrint,
  Phone,
  PiggyBank,
  Pill,
  Plane,
  Plug,
  Receipt,
  Refrigerator,
  Sailboat,
  Shield,
  Shirt,
  ShoppingCart,
  Smartphone,
  Smile,
  Snowflake,
  Sofa,
  Star,
  Stethoscope,
  Sun,
  Tag,
  Tent,
  Thermometer,
  TreePine,
  Tv,
  User,
  Users,
  Wallet,
  WashingMachine,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { RECORD_ICON_COLORS, RECORD_ICON_NAMES, RECORD_ICONS, recordIcons, type RecordIcon, type RecordIconName } from "@ppm/core";
import { useSession } from "../app/session";

/** The Lucide component for each icon in core's list (the type makes the map complete). */
export const ICON_COMPONENTS: Record<RecordIconName, LucideIcon> = {
  package: Package,
  house: House,
  "building-2": Building2,
  sofa: Sofa,
  armchair: Armchair,
  bed: Bed,
  lamp: Lamp,
  lightbulb: Lightbulb,
  tv: Tv,
  laptop: Laptop,
  smartphone: Smartphone,
  camera: Camera,
  "gamepad-2": Gamepad2,
  music: Music,
  book: Book,
  refrigerator: Refrigerator,
  "washing-machine": WashingMachine,
  "cooking-pot": CookingPot,
  coffee: Coffee,
  wrench: Wrench,
  hammer: Hammer,
  drill: Drill,
  paintbrush: Paintbrush,
  plug: Plug,
  droplet: Droplet,
  flame: Flame,
  thermometer: Thermometer,
  snowflake: Snowflake,
  sun: Sun,
  "tree-pine": TreePine,
  "flower-2": Flower2,
  car: Car,
  bike: Bike,
  sailboat: Sailboat,
  plane: Plane,
  tent: Tent,
  shirt: Shirt,
  gem: Gem,
  gift: Gift,
  baby: Baby,
  dog: Dog,
  cat: Cat,
  "paw-print": PawPrint,
  user: User,
  users: Users,
  smile: Smile,
  contact: Contact,
  phone: Phone,
  mail: Mail,
  "map-pin": MapPin,
  key: Key,
  briefcase: Briefcase,
  landmark: Landmark,
  wallet: Wallet,
  "credit-card": CreditCard,
  "piggy-bank": PiggyBank,
  "shopping-cart": ShoppingCart,
  receipt: Receipt,
  shield: Shield,
  stethoscope: Stethoscope,
  pill: Pill,
  dumbbell: Dumbbell,
  heart: Heart,
  star: Star,
  tag: Tag,
  archive: Archive,
};

const label = (name: RecordIconName) => RECORD_ICONS[name];

/** Icons for every record of a type. The key starts with the type, so saving that type's form refreshes it. */
export function useRecordIcons(type: string | undefined) {
  const { archive } = useSession();
  return useQuery({ queryKey: [type ?? "", "record_icon"], queryFn: () => recordIcons(archive.db, type!), enabled: Boolean(type) }).data;
}

/** A chosen icon in its color (decorative: the row's text names the record). */
export function RecordIconGlyph({ value, size = 18 }: { value: RecordIcon; size?: number }) {
  const Icon = ICON_COMPONENTS[value.icon] ?? Package;
  return <Icon size={size} aria-hidden="true" style={value.color ? { color: value.color } : undefined} />;
}

/**
 * Picks an icon and its color for a record. Inline (not a dialog), so it works inside forms and dialogs.
 * "Intet ikon" goes back to the list's standard icon (or the record's photo).
 */
export function IconPicker({ id, value, onChange, disabled }: { id?: string; value: RecordIcon | null; onChange(v: RecordIcon | null): void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const color = value?.color ?? null;
  return (
    <div className="icon-picker">
      <div className="row tight">
        <button id={id} type="button" className="icon-picker-current" aria-expanded={open} onClick={() => setOpen((o) => !o)} disabled={disabled}>
          <span className="row-thumb small" aria-hidden="true">
            {value ? <RecordIconGlyph value={value} /> : null}
          </span>
          {value ? label(value.icon) : "Standard"}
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
          <div className="icon-grid" role="group" aria-label="Ikon">
            {RECORD_ICON_NAMES.map((n) => {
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
