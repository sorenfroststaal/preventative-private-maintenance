/** Forms on the phone: items, gifts, lending and persons outside the household. Saved on the computer through core. */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Camera, X } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { uploadToItem } from "./upload";
import { errorText, Field, formatKr, Header, parseKr } from "./ui";

export interface Options {
  locations: { id: string; label: string }[];
  categories: string[];
  occasions: string[];
  persons: { id: string; name: string; relation: string | null; household: 0 | 1 }[];
  items: { id: string; name: string }[];
}
export const useOptions = () => useQuery({ queryKey: ["options"], queryFn: () => api<Options>("/api/options") });

type Values = Record<string, string>;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

function useForm(initial: Values) {
  const [v, setV] = useState<Values>(initial);
  const bind = (k: string) => ({ value: v[k] ?? "", onChange: (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value })) });
  return { v, setV, bind };
}

/**
 * "Privat – kun synlig for mig" with the last day it is private (schemaVersion 29). The checkbox shows the
 * date. The values are "private" ("1" or "") and "private_until".
 */
function PrivateField({ f, what }: { f: ReturnType<typeof useForm>; what: string }) {
  const on = f.v.private === "1";
  return (
    <>
      <label className="check-row">
        <input type="checkbox" checked={on} onChange={(e) => f.setV((x) => ({ ...x, private: e.target.checked ? "1" : "" }))} />
        <span>
          Privat – kun synlig for mig
          <small className="muted"> {what}</small>
        </span>
      </label>
      {on && (
        <Field label="Privat til og med" hint="Fx 24.12 for en julegave. Tom = indtil du fjerner fluebenet.">
          <input type="date" {...f.bind("private_until")} />
        </Field>
      )}
    </>
  );
}

/** The private mark as the phone sends it: `private` and the end date only while it is on. */
const privateBody = (v: Values) => ({ private: v.private === "1", private_until: v.private === "1" ? v.private_until || null : null });

function Actions({ busy, label, error, onCancel }: { busy: boolean; label: string; error: unknown; onCancel(): void }) {
  return (
    <>
      {error ? (
        <p className="banner error" role="alert">
          {errorText(error)}
        </p>
      ) : null}
      <button type="submit" className="primary big" disabled={busy}>
        {busy ? "Gemmer …" : label}
      </button>
      <button type="button" className="plain-btn" onClick={onCancel}>
        Annullér
      </button>
    </>
  );
}

// ---------------------------------------------------------------- item

export function ItemForm({
  item,
  parent,
  onDone,
  onCancel,
}: {
  item: Record<string, unknown> | null;
  /** A new component of this item. */
  parent?: { id: string; name: string; location_id: string | null };
  onDone(id: string): void;
  onCancel(): void;
}) {
  const qc = useQueryClient();
  const opts = useOptions();
  const f = useForm({
    name: str(item?.name),
    category: str(item?.category),
    location_id: str(item?.location_id ?? parent?.location_id),
    component_role: str(item?.component_role ?? (parent ? "spare_part" : "")),
    part_number: str(item?.part_number),
    quantity: str(item?.quantity ?? 1),
    stock_status: str(item?.stock_status ?? (parent ? "in_stock" : "")),
    brand: str(item?.brand),
    model: str(item?.model),
    serial_number: str(item?.serial_number),
    purchase_date: str(item?.purchase_date),
    price: formatKr(item?.purchase_price_minor as number | null | undefined),
    vendor_name: str(item?.vendor_name),
    warranty_until: str(item?.warranty_until),
    complaint_until: str(item?.complaint_until),
    notes: str(item?.notes),
    private: item?.private ? "1" : "",
    private_until: str(item?.private_until),
  });
  // Pictures taken while creating the item; they are sent once the item exists.
  const [photos, setPhotos] = useState<File[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  /** Set when the item was saved but its pictures were not; the form then only offers to open the item. */
  const [savedId, setSavedId] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async () => {
      const price = parseKr(f.v.price!);
      if (price === undefined) throw new Error("Skriv prisen som fx 1.299,95");
      const { price: _p, quantity, component_role, part_number, stock_status, private: _priv, private_until: _until, ...rest } = f.v;
      const qty = Number(quantity || "1");
      if (!Number.isInteger(qty) || qty < 0) throw new Error("Antal skal være et helt tal");
      const isComponent = Boolean(parent || item?.parent_item_id);
      const body = {
        ...rest,
        purchase_price_minor: price,
        ...privateBody(f.v),
        ...(isComponent ? { component_role: component_role || null, part_number, quantity: qty, stock_status: stock_status || null } : {}),
        ...(parent ? { parent_item_id: parent.id } : {}),
      };
      const r = item ? await api<{ id: string }>(`/api/items/${String(item.id)}`, { method: "PATCH", body }) : await api<{ id: string }>("/api/items", { body });
      let photoFailed: string | null = null;
      if (photos.length) {
        try {
          await uploadToItem(String(r.id), photos, "photo");
        } catch (e) {
          photoFailed = errorText(e);
        }
      }
      return { id: String(r.id), photoFailed };
    },
    onSuccess: async (r) => {
      await qc.invalidateQueries();
      if (r.photoFailed) {
        // The item exists; saving again would make a second one. The pictures can be added on the item.
        setSavedId(r.id);
        setPhotoError(`Genstanden er oprettet, men billederne kom ikke med (${r.photoFailed}). Åbn genstanden, og tilføj dem med Tilføj billede.`);
      } else onDone(r.id);
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <>
      <Header title={item ? "Ret genstand" : parent ? `Ny komponent` : "Ny genstand"} onBack={onCancel} backLabel="Annullér" />
      <form className="card form" onSubmit={submit}>
        {parent && <p className="small muted">Til {parent.name}</p>}
        <Field label="Navn">
          <input {...f.bind("name")} required autoFocus={!item} placeholder={parent ? "Fx Termistor" : "Fx Opvaskemaskine"} />
        </Field>
        {!item && !savedId && <PhotoPicker files={photos} onChange={setPhotos} />}
        {(parent || Boolean(item?.parent_item_id)) && (
          <>
            <Field label="Rolle">
              <select {...f.bind("component_role")}>
                <option value="part">Indbygget del</option>
                <option value="accessory">Tilbehør</option>
                <option value="consumable">Forbrugsstof</option>
                <option value="spare_part">Reservedel</option>
              </select>
            </Field>
            <div className="two">
              <Field label="Antal">
                <input {...f.bind("quantity")} inputMode="numeric" />
              </Field>
              <Field label="Lager">
                <select {...f.bind("stock_status")}>
                  <option value="">–</option>
                  <option value="in_stock">På lager</option>
                  <option value="used">Brugt</option>
                  <option value="to_buy">Skal købes</option>
                </select>
              </Field>
            </div>
            <Field label="Varenummer">
              <input {...f.bind("part_number")} autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
            </Field>
          </>
        )}
        <Field label="Kategori">
          <input {...f.bind("category")} list="item-categories" placeholder="Vælg eller skriv" />
          <datalist id="item-categories">
            {(opts.data?.categories ?? []).map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label="Placering">
          <select {...f.bind("location_id")}>
            <option value="">– ingen –</option>
            {(opts.data?.locations ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </Field>
        <div className="two">
          <Field label="Mærke">
            <input {...f.bind("brand")} />
          </Field>
          <Field label="Model">
            <input {...f.bind("model")} />
          </Field>
        </div>
        <Field label="Serienummer">
          <input {...f.bind("serial_number")} autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
        </Field>
        <div className="two">
          <Field label="Købsdato">
            <input type="date" {...f.bind("purchase_date")} />
          </Field>
          <Field label="Pris (kr.)">
            <input {...f.bind("price")} inputMode="decimal" placeholder="0,00" />
          </Field>
        </div>
        <Field label="Forhandler">
          <input {...f.bind("vendor_name")} />
        </Field>
        <div className="two">
          <Field label="Garanti til">
            <input type="date" {...f.bind("warranty_until")} />
          </Field>
          <Field label="Reklamationsret til">
            <input type="date" {...f.bind("complaint_until")} />
          </Field>
        </div>
        <Field label="Noter">
          <textarea rows={3} {...f.bind("notes")} />
        </Field>
        <PrivateField f={f} what="Gælder også komponenter, bilag og posteringer." />
        {photoError && (
          <p className="banner error" role="alert">
            {photoError}
          </p>
        )}
        {savedId ? (
          <button type="button" className="primary big" onClick={() => onDone(savedId)}>
            Åbn genstanden
          </button>
        ) : (
        <Actions busy={save.isPending} label={item ? "Gem ændringer" : photos.length ? `Opret genstand med ${photos.length === 1 ? "1 billede" : `${photos.length} billeder`}` : "Opret genstand"} error={save.error} onCancel={onCancel} />
        )}
      </form>
    </>
  );
}

/** A thumbnail of a picture that is not sent yet. */
function Preview({ file, onRemove }: { file: File; onRemove(): void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return (
    <span className="pending-photo">
      {url && file.type.startsWith("image/") ? <img src={url} alt="" /> : <span className="small muted">{file.name}</span>}
      <button type="button" className="remove" onClick={onRemove} aria-label="Fjern billedet">
        <X size={16} aria-hidden="true" />
      </button>
    </span>
  );
}

/**
 * Pictures for a new item. iOS offers "Tag billede" and "Fotobibliotek", because the input has no
 * `capture` attribute; several can be added, one after the other.
 */
export function PhotoPicker({ files, onChange }: { files: File[]; onChange(files: File[]): void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="field">
      <span>Billeder</span>
      {files.length > 0 && (
        <div className="pending-photos">
          {files.map((f, n) => (
            <Preview key={`${f.name}-${f.lastModified}-${n}`} file={f} onRemove={() => onChange(files.filter((_, i) => i !== n))} />
          ))}
        </div>
      )}
      <button type="button" className="pill big-pill" onClick={() => input.current?.click()}>
        <Camera size={18} aria-hidden="true" /> {files.length ? "Tag et billede mere" : "Tag billede"}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const picked = [...(e.target.files ?? [])];
          e.target.value = "";
          if (picked.length) onChange([...files, ...picked]);
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------- persons

/** Picks a person; "+ Ny person" creates one outside the household right here. */
function PersonSelect({ value, onChange, label }: { value: string; onChange(id: string): void; label: string }) {
  const qc = useQueryClient();
  const opts = useOptions();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const add = useMutation({
    mutationFn: () => api<{ id: string }>("/api/people", { body: { name } }),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: ["options"] });
      await qc.invalidateQueries({ queryKey: ["people"] });
      onChange(r.id);
      setAdding(false);
      setName("");
    },
  });
  const persons = opts.data?.persons ?? [];
  return (
    <Field label={label}>
      {adding ? (
        <span className="inline-add">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Navn, fx Karl (ven)" autoFocus />
          <button type="button" className="pill" disabled={!name.trim() || add.isPending} onClick={() => add.mutate()}>
            Tilføj
          </button>
          <button type="button" className="plain-btn small" onClick={() => setAdding(false)}>
            Fortryd
          </button>
          {add.error ? <small className="error">{errorText(add.error)}</small> : null}
        </span>
      ) : (
        <select value={value} onChange={(e) => (e.target.value === "__new" ? setAdding(true) : onChange(e.target.value))}>
          <option value="">– vælg –</option>
          <optgroup label="Husstanden">
            {persons.filter((p) => p.household === 1).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="Familie, venner og andre">
            {persons.filter((p) => p.household === 0).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.relation ? ` (${p.relation})` : ""}
              </option>
            ))}
          </optgroup>
          <option value="__new">+ Ny person …</option>
        </select>
      )}
    </Field>
  );
}

export interface PersonValue {
  id: string;
  name: string;
  relation: string | null;
  notes: string | null;
}

/** Creates a person outside the household, or edits one (`person`). */
export function PersonForm({ person, onDone, onCancel }: { person?: PersonValue; onDone(id: string): void; onCancel(): void }) {
  const qc = useQueryClient();
  const f = useForm({ name: person?.name ?? "", relation: person?.relation ?? "", notes: person?.notes ?? "" });
  const save = useMutation({
    mutationFn: () => (person ? api<{ id: string }>(`/api/people/${person.id}`, { method: "PATCH", body: f.v }) : api<{ id: string }>("/api/people", { body: f.v })),
    onSuccess: async (r) => {
      await qc.invalidateQueries();
      onDone(r.id);
    },
  });
  return (
    <>
      <Header title={person ? "Ret person" : "Ny person"} onBack={onCancel} backLabel="Annullér" />
      <form
        className="card form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {!person && <p className="small muted">Fx familie, venner eller naboer, som du låner ting ud til eller giver gaver. Personer i husstanden oprettes på computeren.</p>}
        <Field label="Navn">
          <input {...f.bind("name")} required autoFocus={!person} />
        </Field>
        <Field label="Relation" hint="Fx mor, ven, nabo, kollega">
          <input {...f.bind("relation")} />
        </Field>
        <Field label="Noter" hint="Fx tøjstørrelse, ønsker eller allergier">
          <textarea rows={3} {...f.bind("notes")} />
        </Field>
        <Actions busy={save.isPending} label={person ? "Gem ændringer" : "Opret person"} error={save.error} onCancel={onCancel} />
      </form>
    </>
  );
}

// ---------------------------------------------------------------- gift

export interface GiftValue {
  id: string;
  direction: "given" | "received";
  title: string;
  occasion: string | null;
  date: string;
  amount_minor: number | null;
  notes: string | null;
  private?: boolean;
  private_until?: string | null;
}

export function GiftForm({ personId, gift, today, onDone, onCancel }: { personId?: string; gift?: GiftValue; today: string; onDone(): void; onCancel(): void }) {
  const qc = useQueryClient();
  const opts = useOptions();
  const f = useForm({
    direction: gift?.direction ?? "given",
    person_id: personId ?? "",
    title: gift?.title ?? "",
    occasion: gift?.occasion ?? "",
    gift_date: gift?.date ?? today,
    price: formatKr(gift?.amount_minor),
    notes: gift?.notes ?? "",
    private: gift?.private ? "1" : "",
    private_until: gift?.private_until ?? "",
  });
  const save = useMutation({
    mutationFn: async () => {
      const amount = parseKr(f.v.price!);
      if (amount === undefined) throw new Error("Skriv prisen som fx 299,95");
      const { price: _p, private: _priv, private_until: _until, ...rest } = f.v;
      const body = { ...rest, amount_minor: amount, ...privateBody(f.v) };
      return gift ? api(`/api/gifts/${gift.id}`, { method: "PATCH", body }) : api("/api/gifts", { body });
    },
    onSuccess: async () => {
      await qc.invalidateQueries();
      onDone();
    },
  });
  const given = f.v.direction === "given";
  return (
    <>
      <Header title={gift ? "Ret gave" : "Ny gave"} onBack={onCancel} backLabel="Annullér" />
      <form
        className="card form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="segmented" role="group" aria-label="Givet eller fået">
          <button type="button" aria-pressed={given} onClick={() => f.setV((x) => ({ ...x, direction: "given" }))}>
            Jeg giver
          </button>
          <button type="button" aria-pressed={!given} onClick={() => f.setV((x) => ({ ...x, direction: "received" }))}>
            Jeg har fået
          </button>
        </div>
        <PersonSelect label={given ? "Til" : "Fra"} value={f.v.person_id!} onChange={(id) => f.setV((x) => ({ ...x, person_id: id }))} />
        <Field label="Gave">
          <input {...f.bind("title")} required placeholder="Fx Brætspil" />
        </Field>
        <Field label="Anledning">
          <input {...f.bind("occasion")} list="gift-occasions" placeholder="Vælg eller skriv" />
          <datalist id="gift-occasions">
            {(opts.data?.occasions ?? []).map((o) => (
              <option key={o} value={o} />
            ))}
          </datalist>
        </Field>
        <div className="two">
          <Field label="Dato">
            <input type="date" {...f.bind("gift_date")} required />
          </Field>
          <Field label="Pris (kr.)">
            <input {...f.bind("price")} inputMode="decimal" placeholder="0,00" />
          </Field>
        </div>
        <Field label="Noter">
          <textarea rows={2} {...f.bind("notes")} />
        </Field>
        <PrivateField f={f} what="Fx en overraskelse. Ikke en sikkerhedsgrænse." />
        <Actions busy={save.isPending} label={gift ? "Gem ændringer" : "Gem gave"} error={save.error} onCancel={onCancel} />
      </form>
    </>
  );
}

// ---------------------------------------------------------------- lending

export function LendForm({ itemId, personId, today, onDone, onCancel }: { itemId?: string; personId?: string; today: string; onDone(): void; onCancel(): void }) {
  const qc = useQueryClient();
  const opts = useOptions();
  const f = useForm({ item_id: itemId ?? "", title: "", borrower_person_id: personId ?? "", lent_date: today, due_date: "", notes: "" });
  const save = useMutation({
    mutationFn: () => api("/api/lending", { body: f.v }),
    onSuccess: async () => {
      await qc.invalidateQueries();
      onDone();
    },
  });
  return (
    <>
      <Header title="Lån noget ud" onBack={onCancel} backLabel="Annullér" />
      <form
        className="card form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Genstand">
          <select {...f.bind("item_id")}>
            <option value="">– ikke registreret –</option>
            {(opts.data?.items ?? []).map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </Field>
        {!f.v.item_id && (
          <Field label="Hvad lånes ud">
            <input {...f.bind("title")} placeholder="Fx Brætspil, stige, bog" />
          </Field>
        )}
        <PersonSelect label="Låner" value={f.v.borrower_person_id!} onChange={(id) => f.setV((x) => ({ ...x, borrower_person_id: id }))} />
        <div className="two">
          <Field label="Udlånt">
            <input type="date" {...f.bind("lent_date")} required />
          </Field>
          <Field label="Afleveres senest">
            <input type="date" {...f.bind("due_date")} />
          </Field>
        </div>
        <Field label="Noter">
          <textarea rows={2} {...f.bind("notes")} />
        </Field>
        <Actions busy={save.isPending} label="Registrér udlån" error={save.error} onCancel={onCancel} />
      </form>
    </>
  );
}
