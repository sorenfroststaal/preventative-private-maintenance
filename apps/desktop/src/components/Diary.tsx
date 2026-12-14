/**
 * Dagbog (schemaVersion 34): entries with date, title and text, private or for all local users, linked to
 * persons, things and cases, with pictures and attachments. Shown under Kommunikation › Dagbog and on the
 * things they are linked to.
 */
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Paperclip, X } from "lucide-react";
import {
  archiveDiaryEntry,
  createDiaryEntry,
  DIARY_TARGET_LABELS,
  DIARY_TARGET_TYPES,
  diaryTargetLabel,
  listDiary,
  updateDiaryEntry,
  type DiaryEntryRow,
  type DiaryTarget,
  type DiaryTargetType,
} from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { routeFor } from "../lib/routes";
import { formatDate } from "../lib/format";
import { Empty, Modal, SearchBox } from "./ui";
import { RefSelect } from "./EntityForm";
import { DocumentsTab } from "./DetailTabs";

const LABEL_COL: Record<DiaryTargetType, string> = {
  person: "name",
  item: "name",
  building_part: "name",
  vehicle: "name",
  property: "name",
  pet: "name",
  comm_case: "title",
  policy: "title",
  work_order: "title",
};

const linkRoute = (t: DiaryTarget) => (t.type === "person" ? "/lister?tab=person" : routeFor(t.type, t.id));

/** Entries, newest first; with `target`, only those linked to it, and new ones are linked to it. */
export function DiaryList({ target, targetName }: { target?: DiaryTarget; targetName?: string }) {
  const session = useSession();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<DiaryEntryRow | "new" | null>(null);
  const list = useQuery({
    queryKey: ["diary", session.user.id, target?.type ?? "", target?.id ?? "", q],
    queryFn: () => listDiary(session.archive.db, { userId: session.user.id, target, q }),
  });
  return (
    <div className="diary">
      <div className="row filters">
        {!target && <SearchBox value={q} onChange={setQ} placeholder="Søg i dagbogen" />}
        <button type="button" className="primary" onClick={() => setEditing("new")} disabled={session.archive.readOnly}>
          Nyt indlæg
        </button>
      </div>
      {list.data?.length === 0 && <Empty>{target ? `Ingen dagbogsindlæg om ${targetName ?? "denne post"} endnu.` : q ? "Intet passer til søgningen." : "Dagbogen er tom. Skriv det første indlæg."}</Empty>}
      <ul className="plain diary-entries">
        {(list.data ?? []).map((e) => (
          <li key={e.id} className="diary-entry">
            <button type="button" className="diary-head link" onClick={() => setEditing(e)}>
              <span className="diary-date">{formatDate(e.entry_date)}</span>
              <strong>{e.title}</strong>
              {e.private_user_id && (
                <span className="small muted" title="Privat – kun synlig for dig">
                  <Lock size={12} aria-label="Privat" />
                </span>
              )}
              {e.documents > 0 && (
                <span className="small muted" title={`${e.documents} bilag`}>
                  <Paperclip size={12} aria-hidden="true" /> {e.documents}
                </span>
              )}
            </button>
            {e.body && <p className="diary-body">{e.body}</p>}
            <div className="small muted">
              {e.author ? `Skrevet af ${e.author}` : null}
              {e.links.map((l) => (
                <span key={`${l.type}:${l.id}`}>
                  {" · "}
                  <Link to={linkRoute(l)}>
                    {l.type_label}: {l.label}
                  </Link>
                </span>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {editing && <DiaryDialog entry={editing === "new" ? null : editing} target={target} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** Write or edit an entry: date, title, text, private, links; pictures and attachments once it exists. */
function DiaryDialog({ entry, target, onClose }: { entry: DiaryEntryRow | null; target?: DiaryTarget; onClose(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const [date, setDate] = useState(entry?.entry_date ?? session.env.clock.today());
  const [title, setTitle] = useState(entry?.title ?? "");
  const [body, setBody] = useState(entry?.body ?? "");
  const [priv, setPriv] = useState(!!entry?.private_user_id);
  const [links, setLinks] = useState<(DiaryTarget & { label?: string })[]>(entry?.links ?? (target ? [target] : []));
  const [addType, setAddType] = useState<DiaryTargetType>("person");
  const [saved, setSaved] = useState<string | null>(entry?.id ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mine = !entry || !entry.author_user_id || entry.author_user_id === session.user.id;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const targets = links.map(({ type, id }) => ({ type, id }));
      if (saved) await updateDiaryEntry(session.ctx(), saved, { entry_date: date, title, body, targets, ...(mine ? { private: priv } : {}) });
      else setSaved(String((await createDiaryEntry(session.ctx(), { entry_date: date, title, body, private: priv, targets })).id));
      await qc.invalidateQueries({ queryKey: ["diary"] });
      if (saved) onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={entry ? "Dagbogsindlæg" : "Nyt dagbogsindlæg"} onClose={onClose} wide>
      <form className="entity-form" onSubmit={submit} aria-label="Dagbogsindlæg">
        <div className="grid2">
          <div>
            <label htmlFor="dg-date">Dato</label>
            <input id="dg-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label htmlFor="dg-title">Titel *</label>
            <input id="dg-title" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Fx Noah lærte at cykle" />
          </div>
          <div className="span2">
            <label htmlFor="dg-body">Tekst</label>
            <textarea id="dg-body" rows={8} value={body} onChange={(e) => setBody(e.target.value)} />
          </div>
          <label className="span2 row" style={{ gap: 6, fontWeight: "normal" }}>
            <input type="checkbox" checked={priv} disabled={!mine} onChange={(e) => setPriv(e.target.checked)} />
            Privat – kun synlig for mig {mine ? <span className="small muted">(ellers kan alle lokale brugere læse det)</span> : <span className="small muted">(kun den, der skrev det, kan ændre det)</span>}
          </label>
          <div className="span2">
            <div className="small muted">Handler om (personer, ting, sager …)</div>
            <div className="diary-links">
              {links.map((l) => (
                <span key={`${l.type}:${l.id}`} className="chip">
                  {DIARY_TARGET_LABELS[l.type]}: <TargetLabel target={l} known={l.label} />
                  <button type="button" className="link" aria-label="Fjern" onClick={() => setLinks((x) => x.filter((y) => !(y.type === l.type && y.id === l.id)))}>
                    <X size={12} aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
            <div className="row tight">
              <select aria-label="Slags" value={addType} onChange={(e) => setAddType(e.target.value as DiaryTargetType)}>
                {DIARY_TARGET_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {DIARY_TARGET_LABELS[t]}
                  </option>
                ))}
              </select>
              <AddLink
                key={addType}
                type={addType}
                onAdd={(id) => setLinks((x) => (x.some((y) => y.type === addType && y.id === id) ? x : [...x, { type: addType, id }]))}
              />
            </div>
          </div>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="row">
          <button className="primary" type="submit" disabled={busy || session.archive.readOnly}>
            {saved ? "Gem" : "Gem indlæg"}
          </button>
          <button type="button" onClick={onClose}>
            {saved && !entry ? "Luk" : "Annullér"}
          </button>
          {entry && (
            <button
              type="button"
              className="link"
              onClick={async () => {
                await archiveDiaryEntry(session.ctx(), entry.id);
                await qc.invalidateQueries({ queryKey: ["diary"] });
                onClose();
              }}
            >
              Arkivér indlægget
            </button>
          )}
        </div>
      </form>
      {saved ? (
        <>
          <h4>Billeder og bilag</h4>
          <DocumentsTab targetType="diary_entry" targetId={saved} />
        </>
      ) : (
        <p className="small muted">Gem indlægget for at tilføje billeder og bilag.</p>
      )}
    </Modal>
  );
}

function TargetLabel({ target, known }: { target: DiaryTarget; known?: string }) {
  const { archive } = useSession();
  const q = useQuery({ queryKey: ["diary", "label", target.type, target.id], queryFn: () => diaryTargetLabel(archive.db, target.type, target.id), enabled: !known });
  return <>{known ?? q.data ?? "…"}</>;
}

function AddLink({ type, onAdd }: { type: DiaryTargetType; onAdd(id: string): void }) {
  const [value, setValue] = useState("");
  return (
    <RefSelect
      type={type}
      labelCol={LABEL_COL[type]}
      value={value}
      allowCreate={false}
      emptyLabel="Vælg for at tilføje …"
      onChange={(id) => {
        if (!id) return;
        onAdd(id);
        setValue("");
      }}
    />
  );
}
