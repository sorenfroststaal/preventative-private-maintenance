/**
 * Dagbog on the phone (schemaVersion 34): read the entries the user may see, write a new one with
 * pictures, mark it private, and link it to persons and things.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Plus } from "lucide-react";
import { api } from "./api";
import { PhotoPicker, useOptions } from "./forms";
import { Field, Header } from "./ui";

export interface DiaryEntry {
  id: string;
  entry_date: string;
  title: string;
  body: string | null;
  private_user_id: string | null;
  author: string | null;
  documents: number;
  links: { type: string; id: string; label: string; type_label: string }[];
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const fmt = (iso: string) => `${+iso.slice(8, 10)}.${+iso.slice(5, 7)}.${iso.slice(0, 4)}`;

export function DiaryScreen({ onBack, onNew }: { onBack(): void; onNew(): void }) {
  const list = useQuery({ queryKey: ["diary"], queryFn: () => api<DiaryEntry[]>("/api/diary") });
  return (
    <>
      <Header title="Dagbog" onBack={onBack}>
        <button className="icon-btn" onClick={onNew} aria-label="Nyt indlæg">
          <Plus size={24} aria-hidden="true" />
        </button>
      </Header>
      {list.error && <p className="banner error">{errorText(list.error)}</p>}
      {list.data?.length === 0 && (
        <p className="empty">
          Dagbogen er tom.
          <br />
          <button className="pill" onClick={onNew}>
            Skriv det første indlæg
          </button>
        </p>
      )}
      {(list.data ?? []).map((e) => (
        <article key={e.id} className="card diary-card">
          <div className="small muted">
            {fmt(e.entry_date)}
            {e.author ? ` · ${e.author}` : ""}
            {e.private_user_id && (
              <>
                {" · "}
                <Lock size={12} aria-label="Privat" /> privat
              </>
            )}
            {e.documents > 0 ? ` · ${e.documents === 1 ? "1 billede/bilag" : `${e.documents} billeder/bilag`}` : ""}
          </div>
          <h3>{e.title}</h3>
          {e.body && <p className="diary-text">{e.body}</p>}
          {e.links.length > 0 && <div className="small muted">{e.links.map((l) => l.label).join(" · ")}</div>}
        </article>
      ))}
    </>
  );
}

export function DiaryForm({ today, onDone, onCancel }: { today: string; onDone(): void; onCancel(): void }) {
  const qc = useQueryClient();
  const opts = useOptions();
  const [date, setDate] = useState(today);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [priv, setPriv] = useState(false);
  const [persons, setPersons] = useState<string[]>([]);
  const [item, setItem] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const save = useMutation({
    mutationFn: async () => {
      const targets = [...persons.map((id) => ({ type: "person", id })), ...(item ? [{ type: "item", id: item }] : [])];
      const r = await api<{ id: string }>("/api/diary", { body: { entry_date: date, title, body, private: priv, targets } });
      for (const [n, f] of photos.entries()) {
        const ext = (f.name.match(/\.\w+$/)?.[0] ?? ".jpg").toLowerCase();
        await api(`/api/upload?name=${encodeURIComponent(`dagbog-${date.replace(/-/g, "")}-${n + 1}${ext}`)}&diary=${r.id}`, { raw: f });
      }
      return r;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["diary"] });
      onDone();
    },
  });
  return (
    <>
      <Header title="Nyt indlæg" onBack={onCancel} backLabel="Annullér" />
      <form
        className="card form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Dato">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field label="Titel">
          <input value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus placeholder="Fx Noah lærte at cykle" />
        </Field>
        <Field label="Tekst">
          <textarea rows={6} value={body} onChange={(e) => setBody(e.target.value)} />
        </Field>
        <PhotoPicker files={photos} onChange={setPhotos} />
        <div className="field">
          <span>Handler om</span>
          <div className="chips">
            {(opts.data?.persons ?? []).map((p) => (
              <button
                type="button"
                key={p.id}
                className={`pill${persons.includes(p.id) ? " on" : ""}`}
                aria-pressed={persons.includes(p.id)}
                onClick={() => setPersons((x) => (x.includes(p.id) ? x.filter((y) => y !== p.id) : [...x, p.id]))}
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>
        <Field label="Ting (valgfri)">
          <select value={item} onChange={(e) => setItem(e.target.value)}>
            <option value="">– ingen –</option>
            {(opts.data?.items ?? []).map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </Field>
        <label className="check-row">
          <input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} />
          <span>
            Privat – kun synlig for mig
            <small className="muted"> Ellers kan alle lokale brugere læse det.</small>
          </span>
        </label>
        {save.error ? <p className="banner error">{errorText(save.error)}</p> : null}
        <button type="submit" className="primary big" disabled={save.isPending}>
          {save.isPending ? "Gemmer …" : photos.length ? `Gem indlæg med ${photos.length === 1 ? "1 billede" : `${photos.length} billeder`}` : "Gem indlæg"}
        </button>
      </form>
    </>
  );
}
