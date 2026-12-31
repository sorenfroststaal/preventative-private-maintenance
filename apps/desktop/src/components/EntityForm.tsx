import { codeOptions } from "../lib/codeListStore";
import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addTextListValue,
  categoryPaths,
  locationPaths,
  contactOptions,
  createEntity,
  getRecordIcon,
  isRecordIconType,
  listEntities,
  setRecordIcon,
  textListValues,
  parseDanishAmount,
  updateEntity,
  ValidationError,
  type EntityType,
  type RecordIcon,
  type Row,
} from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { fieldsFor, type FieldDef } from "../lib/entityFields";
import { Modal } from "./ui";
import { IconPicker } from "./RecordIcon";
import { emptyChoice, newOptionLabel } from "../lib/choices";
import { useHide } from "../app/privacy";

type Values = Record<string, string>;

const pad = (n: number) => String(n).padStart(2, "0");

export function toFormValue(f: FieldDef, v: unknown): string {
  if (v === null || v === undefined) return "";
  if (f.type === "money") {
    const n = Number(v);
    const abs = Math.abs(n);
    return `${n < 0 ? "-" : ""}${Math.floor(abs / 100)},${pad(abs % 100)}`;
  }
  if (f.type === "datetime") {
    const d = new Date(String(v));
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  return String(v);
}

/** Whether a field that depends on another (showIf) is shown: the other has a value that is not "0". */
const shown = (v: string | undefined) => !!v && v.trim() !== "" && v !== "0";

/** Whether a field is shown with these values (showIf, and showIfValue for one exact value). */
const fieldShown = (f: FieldDef, values: Values) => !f.showIf || (f.showIfValue !== undefined ? values[f.showIf] === f.showIfValue : shown(values[f.showIf]));

/** Converts form strings to typed values. Returns field errors for unparsable input. */
export function fromFormValues(fields: FieldDef[], values: Values): { data: Record<string, unknown>; errors: Record<string, string> } {
  const data: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const f of fields) {
    if (!(f.key in values)) continue;
    // A field shown only with another field is left alone without it, or cleared (the end date of "Privat").
    if (!fieldShown(f, values)) {
      if (f.clearWhenHidden) data[f.key] = null;
      continue;
    }
    const raw = values[f.key]!.trim();
    if (raw === "") {
      // An untouched checkbox is left to core's default: most flags are NOT NULL, and null was refused.
      if (f.type === "flag") continue;
      data[f.key] = null;
      continue;
    }
    switch (f.type) {
      case "money": {
        const v = parseDanishAmount(raw);
        if (v === null) errors[f.key] = "Skriv beløbet som fx 1.234,50";
        else data[f.key] = v;
        break;
      }
      case "number": {
        const v = Number(raw.replace(",", "."));
        if (!Number.isFinite(v)) errors[f.key] = "Skal være et tal";
        else data[f.key] = v;
        break;
      }
      case "datetime":
        data[f.key] = new Date(raw).toISOString();
        break;
      case "select":
        data[f.key] = f.options?.every(([k]) => /^\d+$/.test(k)) ? Number(raw) : raw;
        break;
      case "flag":
        data[f.key] = raw === "1" ? 1 : 0;
        break;
      default:
        data[f.key] = raw;
    }
  }
  return { data, errors };
}

/** Danish neuter nouns take "Nyt" ("Nyt rum", "Nyt husdyr"). */
const NEUTER = new Set(["rum", "husdyr", "lån", "udlån", "budget", "testamente", "event", "gavekort"]);
/** "Ny virksomhed", "Nyt rum". */
export const newLabel = (type: EntityType): string => {
  const w = TYPE_SINGULAR[type] ?? type;
  return `${NEUTER.has(w) ? "Nyt" : "Ny"} ${w}`;
};

/** Danish singular names used in "+ Ny …" options. */
export const TYPE_SINGULAR: Partial<Record<EntityType, string>> = {
  location: "rum",
  property: "bolig",
  contact: "virksomhed",
  person: "person",
  account: "konto",
  household: "husstand",
  payment_channel: "betalingskanal",
  category: "kategori",
  vehicle: "bil",
  pet: "husdyr",
  loan: "lån",
  pension: "pensionsordning",
  testament: "testamente",
  policy: "police",
  item: "genstand",
  building_part: "bygningsdel",
  property_building: "bygning",
  budget: "budget",
  claim: "skadesag",
  policy_section: "underpunkt",
  work_order: "arbejdsordre",
  gift: "gave",
  event: "event",
  gift_card: "gavekort",
  comm_case: "sag",
  comm_entry: "henvendelse",
  meter: "måler",
  tax_return: "opgørelse",
  property_valuation: "vurdering",
  investment_account: "depot",
  investment_year: "årstal",
  mileage_trip: "tur",
  rental: "udlejning",
  rental_entry: "postering",
};

const NEW = "__new__";

/**
 * Dropdown of records of a type, with "+ Ny …" that creates a record in a small dialog
 * and selects it (the shared EntityForm and Zod schema validate it).
 */
export function RefSelect(props: {
  id?: string;
  type: EntityType;
  labelCol: string;
  value: string;
  onChange(v: string): void;
  where?: Record<string, string>;
  required?: boolean;
  emptyLabel?: string;
  /** Default true; set false where creating here makes no sense. */
  allowCreate?: boolean;
  /** Prefilled values in the "+ Ny …" dialog, e.g. kind "shop" for a vendor. */
  createDefaults?: Record<string, unknown>;
}) {
  const { archive } = useSession();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const hide = useHide();
  const q = useQuery({
    queryKey: [props.type, "options", props.where ?? null],
    // Contacts are nested (migration 0020): shown in tree order with their path, e.g. "Aarhus Kommune › Mette Hansen".
    // Private items and gifts of another user are not offered (schemaVersion 29).
    queryFn: async () => hide(props.type, props.type === "contact" && !props.where ? await contactOptions(archive.db) : await listEntities(archive.db, props.type, { where: props.where, orderBy: props.labelCol })),
  });
  // Categories are shown with their parents ("Bil › Service"), since names like "Service" repeat.
  const paths = useQuery({
    queryKey: ["category", "paths"],
    queryFn: () => categoryPaths(archive.db),
    enabled: props.type === "category",
  });
  // Rooms and storage are shown with their path ("Garage › Skab › Bøtte 3", migration 0030).
  const places = useQuery({
    queryKey: ["location", "paths"],
    queryFn: () => locationPaths(archive.db),
    enabled: props.type === "location",
  });
  const labelOf = (r: Row) =>
    (props.type === "category" && paths.data?.get(String(r.id))) || (props.type === "location" && places.data?.get(String(r.id))?.path) || String(r[props.labelCol] ?? r.id);
  const options = (q.data ?? []).map((r) => ({ id: String(r.id), label: labelOf(r) }));
  if (props.type === "category" || props.type === "location") options.sort((a, b) => a.label.localeCompare(b.label, "da"));
  const canCreate = (props.allowCreate ?? true) && !archive.readOnly && fieldsFor(props.type).length > 0;
  // A required choice with only one option (e.g. the only property) is chosen for the user.
  const only = props.required && !props.value && q.data?.length === 1 ? String(q.data[0]!.id) : null;
  useEffect(() => {
    if (only) props.onChange(only);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [only]);
  return (
    <>
      <select
        id={props.id}
        value={props.value}
        required={props.required}
        onChange={(e) => (e.target.value === NEW ? setCreating(true) : props.onChange(e.target.value))}
      >
        <option value="">{props.emptyLabel ?? emptyChoice(props.required)}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
        {canCreate && <option value={NEW}>{newOptionLabel(newLabel(props.type))}</option>}
      </select>
      {creating && (
        <Modal title={newLabel(props.type)} onClose={() => setCreating(false)}>
          <EntityForm
            type={props.type}
            fixed={props.where}
            defaults={props.createDefaults ?? (props.type === "contact" ? { kind: "other" } : undefined)}
            onSaved={async (r) => {
              await qc.invalidateQueries({ queryKey: [props.type] });
              props.onChange(String(r.id));
              setCreating(false);
            }}
            onCancel={() => setCreating(false)}
          />
        </Modal>
      )}
    </>
  );
}

/** Dropdown for a free-text column backed by an editable value list, with "+ Ny værdi…". */
export function ListSelect({ id, list, value, onChange, required }: { id?: string; list: string; value: string; onChange(v: string): void; required?: boolean }) {
  const session = useSession();
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const q = useQuery({ queryKey: ["lists", list], queryFn: () => textListValues(session.archive.db, list) });
  const values = q.data ?? [];
  const has = values.some((v) => v.value === value);
  async function add() {
    const v = await addTextListValue(session.ctx(), list, text);
    await qc.invalidateQueries({ queryKey: ["lists", list] });
    onChange(v);
    setAdding(false);
    setText("");
  }
  if (adding) {
    return (
      <span className="row tight">
        <input
          id={id}
          autoFocus
          value={text}
          placeholder="Ny værdi"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (text.trim()) void add();
            }
            if (e.key === "Escape") setAdding(false);
          }}
        />
        <button type="button" onClick={() => void add()} disabled={!text.trim()}>
          Tilføj
        </button>
        <button type="button" onClick={() => setAdding(false)}>
          Annullér
        </button>
      </span>
    );
  }
  return (
    <select id={id} value={value} required={required} onChange={(e) => (e.target.value === NEW ? setAdding(true) : onChange(e.target.value))}>
      <option value="">{emptyChoice(required)}</option>
      {!has && value && <option value={value}>{value}</option>}
      {values.map((v) => (
        <option key={v.value} value={v.value}>
          {v.value}
        </option>
      ))}
      {!session.archive.readOnly && <option value={NEW}>{newOptionLabel("Ny værdi")}</option>}
    </select>
  );
}

function Input({ id, f, value, onChange, values }: { id: string; f: FieldDef; value: string; onChange(v: string): void; values: Values }) {
  switch (f.type) {
    case "textarea":
      return <textarea id={id} rows={3} value={value} onChange={(e) => onChange(e.target.value)} />;
    case "date":
      return <input id={id} type="date" value={value} required={f.required} onChange={(e) => onChange(e.target.value)} />;
    case "time":
      return <input id={id} type="time" value={value} required={f.required} onChange={(e) => onChange(e.target.value)} />;
    case "datetime":
      return <input id={id} type="datetime-local" value={value} required={f.required} onChange={(e) => onChange(e.target.value)} />;
    case "money":
      return <input id={id} inputMode="decimal" placeholder="0,00" value={value} required={f.required} onChange={(e) => onChange(e.target.value)} />;
    case "number":
      return <input id={id} inputMode="decimal" value={value} required={f.required} onChange={(e) => onChange(e.target.value)} />;
    case "select":
      return (
        <select id={id} value={value} required={f.required} onChange={(e) => onChange(e.target.value)}>
          <option value="">{emptyChoice(f.required)}</option>
          {codeOptions(f.options!, value).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      );
    case "list":
      return <ListSelect id={id} list={f.list!} value={value} required={f.required} onChange={onChange} />;
    case "ref":
      return (
        <RefSelect
          id={id}
          type={f.ref!.type}
          labelCol={f.ref!.label}
          where={f.ref!.whereFrom ? { ...f.ref!.where, ...Object.fromEntries(Object.entries(f.ref!.whereFrom).map(([col, field]) => [col, values[field] || "__none__"])) } : f.ref!.where}
          createDefaults={f.ref!.createDefaults}
          allowCreate={f.ref!.whereFrom ? false : undefined}
          value={value}
          required={f.required}
          onChange={onChange}
        />
      );
    case "private":
      return <PrivateCheckbox id={id} value={value} onChange={onChange} />;
    case "flag":
      return (
        <label className="row" style={{ gap: 6, fontWeight: "normal" }}>
          <input id={id} type="checkbox" checked={value === "1"} onChange={(e) => onChange(e.target.checked ? "1" : "0")} />
          Ja
        </label>
      );
    default:
      return <input id={id} value={value} required={f.required} onChange={(e) => onChange(e.target.value)} />;
  }
}

/** The "Privat" checkbox: the value is the id of the user the post is private for, or "" (schemaVersion 29). */
function PrivateCheckbox({ id, value, onChange }: { id: string; value: string; onChange(v: string): void }) {
  const session = useSession();
  const other = value !== "" && value !== session.user.id;
  return (
    <label className="row" style={{ gap: 6, fontWeight: "normal" }}>
      <input id={id} type="checkbox" checked={value !== ""} disabled={other} onChange={(e) => onChange(e.target.checked ? session.user.id : "")} />
      {other ? "Privat for en anden bruger" : "Kun synlig for mig"}
    </label>
  );
}

interface Props {
  type: EntityType;
  row?: Row | null;
  /** Initial values for a new entity (ignored when row is set). */
  defaults?: Record<string, unknown>;
  /** Values set by the context (e.g. person_id) – not shown, always saved. */
  fixed?: Record<string, unknown>;
  fields?: FieldDef[];
  title?: string;
  submitLabel?: string;
  onSaved?(row: Row): void;
  onCancel?(): void;
  /** Rendered below a field: (key, values, setValue) => node */
  renderAfter?(key: string, values: Values, set: (k: string, v: string) => void): ReactNode;
  /** Invalidate these query keys after save (in addition to [type]). */
  invalidate?: unknown[][];
  /** Hide "Ikon i listen" for types that can have an icon (e.g. small inline forms). */
  noIcon?: boolean;
}

/** Generic create/update form driven by FieldDefs; validation is core's Zod schema (spec 04). */
export function EntityForm(props: Props) {
  const session = useSession();
  // Unique ids per form: a "+ Ny …" dialog can show a second form with the same fields.
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const qc = useQueryClient();
  const fields = (props.fields ?? fieldsFor(props.type)).filter((f) => !f.hidden && !(props.fixed && f.key in props.fixed));
  const [values, setValues] = useState<Values>(() =>
    Object.fromEntries(fields.map((f) => [f.key, toFormValue(f, props.row ? props.row[f.key] : (props.defaults?.[f.key] ?? f.defaultValue))])),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A component with the role consumable or spare part is a consumable (schemaVersion 31), and so is a
  // preparedness item (schemaVersion 35).
  const set = (k: string, v: string) =>
    setValues((x) => ({
      ...x,
      [k]: v,
      ...(((k === "component_role" && (v === "consumable" || v === "spare_part")) || (k === "preparedness" && v)) && "consumable" in x ? { consumable: "1" } : {}),
    }));
  // The record's icon in the lists (stored apart from the record; saved after it). undefined = unchanged.
  const withIcon = isRecordIconType(props.type) && !props.noIcon;
  const rowId = props.row ? String(props.row.id) : null;
  const storedIcon = useQuery({
    queryKey: [props.type, "record_icon", rowId],
    queryFn: () => getRecordIcon(session.archive.db, props.type, rowId!),
    enabled: withIcon && rowId !== null,
  });
  const [icon, setIcon] = useState<RecordIcon | null | undefined>(undefined);
  const shownIcon = icon === undefined ? (storedIcon.data ?? null) : icon;
  // Fields filtered by another field (whereFrom) may depend on a fixed value or a column that is not in the form.
  const str = (o: Record<string, unknown> | null | undefined) =>
    Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, String(v)]));
  const context: Values = { ...str(props.row), ...str(props.fixed), ...values };

  async function submit(e: FormEvent) {
    e.preventDefault();
    // A "+ Ny …" dialog renders its form inside this one; its submit must not also save this form.
    e.stopPropagation();
    const { data, errors: parseErrors } = fromFormValues(fields, values);
    setErrors(parseErrors);
    setGeneral(null);
    if (Object.keys(parseErrors).length) return;
    setBusy(true);
    try {
      const payload = { ...data, ...(props.fixed ?? {}) };
      const saved = props.row
        ? await updateEntity(session.ctx(), props.type, String(props.row.id), payload as never)
        : await createEntity(session.ctx(), props.type, payload as never);
      if (withIcon && icon !== undefined) await setRecordIcon(session.ctx(), props.type, String(saved.id), icon);
      await qc.invalidateQueries({ queryKey: [props.type] });
      for (const k of props.invalidate ?? []) await qc.invalidateQueries({ queryKey: k });
      await qc.invalidateQueries({ queryKey: ["dashboard"] });
      await qc.invalidateQueries({ queryKey: ["tasks"] });
      props.onSaved?.(saved);
    } catch (err) {
      if (err instanceof ValidationError) {
        const map: Record<string, string> = {};
        for (const i of err.issues) {
          if (fields.some((f) => f.key === i.path)) map[i.path] = i.message;
          else setGeneral(i.message);
        }
        setErrors(map);
      } else setGeneral(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="entity-form" onSubmit={submit} aria-label={props.title ?? "Formular"}>
      {props.title && <h3>{props.title}</h3>}
      <div className="grid2">
        {fields.filter((f) => fieldShown(f, values)).map((f) => (
          <div key={f.key} className={f.type === "textarea" ? "span2" : ""}>
            <label htmlFor={`f${uid}-${f.key}`}>
              {f.label}
              {f.required && <span aria-hidden="true"> *</span>}
            </label>
            <Input id={`f${uid}-${f.key}`} f={f} value={values[f.key] ?? ""} onChange={(v) => set(f.key, v)} values={context} />
            {f.help && <div className="small muted">{f.help}</div>}
            {errors[f.key] && (
              <div className="error small" role="alert">
                {errors[f.key]}
              </div>
            )}
            {props.renderAfter?.(f.key, values, set)}
          </div>
        ))}
        {withIcon && (
          <div className="span2">
            <label htmlFor={`f${uid}-record-icon`}>Ikon i listen</label>
            <IconPicker id={`f${uid}-record-icon`} value={shownIcon} onChange={setIcon} disabled={session.archive.readOnly} />
          </div>
        )}
      </div>
      {general && <p className="error" role="alert">{general}</p>}
      <div className="row">
        <button className="primary" type="submit" disabled={busy || session.archive.readOnly}>
          {props.submitLabel ?? (props.row ? "Gem" : "Opret")}
        </button>
        {props.onCancel && (
          <button type="button" onClick={props.onCancel}>
            Annullér
          </button>
        )}
      </div>
    </form>
  );
}
