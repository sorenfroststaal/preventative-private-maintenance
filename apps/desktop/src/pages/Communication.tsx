import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { ArrowDownLeft, ArrowUpRight, MessageSquarePlus, NotebookPen, Paperclip, Pencil, Trash2, UserPlus, X } from "lucide-react";
import {
  addCaseContact,
  caseContacts,
  deleteEntry,
  getEntity,
  listCases,
  listEntries,
  markWaiting,
  removeCaseContact,
  updateEntity,
  type CaseRow,
  type EntryRow,
} from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { Modal, rowProps, Tabs, includesText } from "../components/ui";
import { Cells, useColumnTable, type ColumnDef } from "../components/ColumnMenu";
import { EmptyState, IconButton, PageHeader, StatusBadge, TextIconButton, NewButton } from "../components/visual";
import { EntityForm, RefSelect } from "../components/EntityForm";
import { ArchiveButton } from "../components/ArchiveButton";
import { DetailPanel } from "../components/DetailPanel";
import { DocumentsTab } from "../components/DetailTabs";
import { COMM_CATEGORY_OPTIONS, COMM_CHANNEL_OPTIONS, optionLabel } from "../lib/entityFields";
import { formatDate } from "../lib/format";
import { askConfirm } from "../components/Confirm";
import { QueryRow } from "../components/QueryState";
import { NoMatchRow, TableToolbar } from "../components/TableToolbar";
import { CHOOSE_LABEL } from "../lib/choices";
import { CaseLinksPanel } from "../components/Cases";
import { DiaryList } from "../components/Diary";

const COMM_ROLES = ["letter", "report", "contract", "certificate", "invoice", "receipt", "photo", "other"];
const INVALIDATE = [["comm"], ["calendar"], ["dashboard"]];

/** The Status column's entries of the standard view: everything but Afsluttet. */
const OPEN_STATUSES = ["Åben", "Afventer svar", "Frist overskredet"];

/** The case's contacts other than its body (the body has its own column). */
const otherContacts = (c: Pick<CaseRow, "organization" | "contact_paths">) => c.contact_paths.filter((p) => p !== c.organization);

/** The status as text, the same words as the badge (what the Status column sorts and filters on). */
function caseStatusText(c: Pick<CaseRow, "status" | "next_date">, today: string): string {
  if (c.status === "closed") return "Afsluttet";
  if (c.next_date && c.next_date < today) return "Frist overskredet";
  if (c.status === "waiting") return "Afventer svar";
  return "Åben";
}

function CaseStatus({ c, today }: { c: Pick<CaseRow, "status" | "next_date">; today: string }) {
  if (c.status === "closed") return <StatusBadge kind="done">Afsluttet</StatusBadge>;
  if (c.next_date && c.next_date < today) return <StatusBadge kind="overdue">Frist overskredet</StatusBadge>;
  if (c.status === "waiting") return <StatusBadge kind="today">Afventer svar</StatusBadge>;
  return <span>Åben</span>;
}

/**
 * Kommunikation (migration 0020): cases with public and private bodies – assessment, the municipality, job
 * search, workplaces, school, PPR, the bank, complaints – each with several contacts and a log of every
 * letter, mail, call and meeting. Entries and deadlines are shown in the calendar, the timeline and Overblik.
 */
export function Communication() {
  const session = useSession();
  const today = session.env.clock.today();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [q, setQ] = useState("");
  const db = session.archive.db;
  const userId = session.user.id;
  const cases = useQuery({
    queryKey: ["comm", "cases", userId],
    queryFn: () => listCases(db, { userId }),
  });
  const any = useQuery({ queryKey: ["comm", "any", userId], queryFn: async () => (await listCases(db, { userId })).length > 0 });

  // A search result for an entry opens its case.
  const entryParam = params.get("post");
  useEffect(() => {
    if (!entryParam) return;
    void getEntity(db, "comm_entry", entryParam).then((e) => e && setParams({ id: String(e.case_id) }, { replace: true }));
  }, [db, entryParam, setParams]);

  // Kommunikation › Dagbog (schemaVersion 34).
  const view = params.get("vis") === "dagbog" ? "diary" : "cases";
  const selectedId = params.get("id");
  const searched = useMemo(() => (cases.data ?? []).filter((c) => includesText(c, ["title", "organization", "reference", "person", "notes"], q)), [cases.data, q]);
  // Sort and filter in every column header, as in all tables (Excel-style).
  const columns: ColumnDef<CaseRow>[] = [
    { key: "title", label: "Sag", text: (c) => c.title },
    { key: "category", label: "Kategori", text: (c) => optionLabel(COMM_CATEGORY_OPTIONS, c.category) },
    { key: "organization", label: "Instans", text: (c) => c.organization ?? "" },
    // The body and every contact on the case: ticking "Aarhus Kommune › Jobcenter" finds the cases it is on.
    { key: "contacts", label: "Kontakter", text: (c) => otherContacts(c).join(", "), group: (c) => c.contact_paths },
    { key: "status", label: "Status", text: (c) => caseStatusText(c, today) },
    { key: "next_date", label: "Næste frist", type: "date", text: (c) => (c.next_date ? formatDate(c.next_date) : ""), value: (c) => c.next_date },
    { key: "last", label: "Seneste", type: "date", text: (c) => formatDate(c.last_entry_date ?? c.opened_date), value: (c) => c.last_entry_date ?? c.opened_date },
  ];
  // The standard view shows open and waiting cases, as the status dropdown did before (review 3).
  const table = useColumnTable(searched, columns, { id: "communication_cases", sort: { key: "next_date", dir: 1 }, filters: { status: { values: OPEN_STATUSES } } });
  const shown = table.rows;
  const ro = session.archive.readOnly;
  const open = (id: string) => setParams({ id });

  return (
    <section>
      <PageHeader module="communication">
        {view === "cases" && (
          <NewButton onClick={() => setCreating(true)} disabled={ro}>
            Ny sag
          </NewButton>
        )}
      </PageHeader>
      <div className="segmented-control" role="group" aria-label="Sager eller dagbog" style={{ marginBottom: "0.8rem" }}>
        <button aria-pressed={view === "cases"} onClick={() => setParams({})}>
          Sager
        </button>
        <button aria-pressed={view === "diary"} onClick={() => setParams({ vis: "dagbog" })}>
          Dagbog
        </button>
      </div>
      {view === "diary" ? (
        <DiaryList />
      ) : any.data === false ? (
        <EmptyState
          module="communication"
          text="Saml kommunikationen med kommune, skole, PPR, bank, arbejdsplads og virksomheder i sager med kontakter, frister og en log over hver henvendelse."
          action="Opret din første sag"
          onAction={() => setCreating(true)}
          disabled={ro}
        />
      ) : (
        <>
          <TableToolbar search={q} onSearch={setQ} placeholder="Søg i sager" table={table} total={cases.data?.length ?? 0} shown={shown.length} noun="sager" />
          <div className="split">
            <table className="list">
              <thead>
                <tr>
                  {table.heads()}
                </tr>
              </thead>
              <tbody>
                <QueryRow query={cases} what="Sagerne" span={table.span} />
                {shown.map((c) => (
                  <tr key={c.id} {...rowProps(c.id === selectedId, () => open(c.id))}>
                    <Cells table={table}>
                      <td>
                        {c.title}
                        {c.private_user_id && (
                          <>
                            {" "}
                            <StatusBadge kind="private">Privat</StatusBadge>
                          </>
                        )}
                        {c.person && <div className="small muted">{c.person}</div>}
                      </td>
                      <td>{optionLabel(COMM_CATEGORY_OPTIONS, c.category)}</td>
                      <td>{c.organization ?? "–"}</td>
                      <td>{otherContacts(c).join(", ") || "–"}</td>
                      <td>
                        <CaseStatus c={c} today={today} />
                      </td>
                      <td>
                        {c.next_date ? formatDate(c.next_date) : "–"}
                        {c.next_action && <div className="small muted">{c.next_action}</div>}
                      </td>
                      <td>
                        {formatDate(c.last_entry_date ?? c.opened_date)}
                        <div className="small muted">{c.entries === 1 ? "1 henvendelse" : `${c.entries} henvendelser`}</div>
                      </td>
                    </Cells>
                  </tr>
                ))}
                <NoMatchRow span={table.span} noun="sager" show={(cases.data?.length ?? 0) > 0 && shown.length === 0} />
              </tbody>
            </table>
            {selectedId && <CaseDetail key={selectedId} id={selectedId} onClosed={() => setParams({})} />}
          </div>
        </>
      )}
      {creating && (
        <Modal title="Ny sag" onClose={() => setCreating(false)} wide>
          <EntityForm
            type="comm_case"
            defaults={{ opened_date: today, status: "open", category: "other" }}
            invalidate={INVALIDATE}
            submitLabel="Opret sag"
            onSaved={(r) => {
              setCreating(false);
              open(String(r.id));
            }}
            onCancel={() => setCreating(false)}
          />
          <p className="small muted">Instansen er en kontakt, fx kommunen. Sagsbehandlere og andre personer lægges under den i Lister → Virksomheder eller på sagens fane Kontakter.</p>
        </Modal>
      )}
    </section>
  );
}

function CaseDetail({ id, onClosed }: { id: string; onClosed(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const userId = session.user.id;
  const c = useQuery({ queryKey: ["comm", "case", id, userId], queryFn: async () => (await listCases(session.archive.db, { userId, includeArchived: true })).find((x) => x.id === id) ?? null });
  const row = c.data;
  if (c.isLoading)
    return (
      <DetailPanel title="Indlæser…" label="Sag" onClose={onClosed}>
        {null}
      </DetailPanel>
    );
  if (!row)
    return (
      <DetailPanel title="Sag" onClose={onClosed}>
        <p className="muted">Sagen findes ikke, eller den er privat for en anden bruger.</p>
      </DetailPanel>
    );
  const ro = session.archive.readOnly;
  const togglePrivate = async () => {
    try {
      await updateEntity(session.ctx(), "comm_case", id, { private_user_id: row.private_user_id ? null : userId });
      await qc.invalidateQueries({ queryKey: ["comm"] });
      await qc.invalidateQueries({ queryKey: ["calendar"] });
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  return (
    <DetailPanel title={row.title} onClose={onClosed} actions={<ArchiveButton type="comm_case" id={id} label="Sagen" onDone={onClosed} />}>
      <p className="small muted">
        {optionLabel(COMM_CATEGORY_OPTIONS, row.category)}
        {row.organization ? ` · ${row.organization}` : ""}
        {row.reference ? ` · Sagsnr. ${row.reference}` : ""}
      </p>
      <CaseLinksPanel caseId={id} />
      <Tabs
        active={params.get("tab") ?? "log"}
        onChange={(t) => setParams({ id, tab: t })}
        tabs={[
          { id: "log", label: "Log", content: () => <CaseLog c={row} /> },
          { id: "contacts", label: "Kontakter", content: () => <CaseContacts c={row} /> },
          {
            id: "info",
            label: "Oplysninger",
            content: () => (
              <>
                <EntityForm key={`${row.id}:${row.status}:${row.closed_date ?? ""}`} type="comm_case" row={row} invalidate={INVALIDATE} />
                <label className="inline">
                  <input type="checkbox" checked={!!row.private_user_id} onChange={() => void togglePrivate()} disabled={ro} /> Privat – kun synlig for mig
                </label>
                <p className="small muted">En privat sag vises ikke for andre brugere, i søgningen eller i andre brugeres kalender og tidslinje.</p>
              </>
            ),
          },
          { id: "docs", label: "Bilag", content: () => <DocumentsTab targetType="comm_case" targetId={id} roles={COMM_ROLES} /> },
          { id: "diary", label: "Dagbog", content: () => <DiaryList target={{ type: "comm_case", id }} targetName="sagen" /> },
        ]}
      />
    </DetailPanel>
  );
}

const DIRECTION_ICON = { in: ArrowDownLeft, out: ArrowUpRight, note: NotebookPen } as const;
const DIRECTION_TEXT = { in: "Modtaget", out: "Sendt", note: "Note" } as const;

function CaseLog({ c }: { c: CaseRow }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [adding, setAdding] = useState<"in" | "out" | "note" | null>(null);
  const [wait, setWait] = useState(false);
  const [editing, setEditing] = useState<EntryRow | null>(null);
  const [docsFor, setDocsFor] = useState<EntryRow | null>(null);
  const entries = useQuery({ queryKey: ["comm", "entries", c.id], queryFn: () => listEntries(session.archive.db, c.id) });
  const ro = session.archive.readOnly;
  const refresh = async () => {
    for (const k of INVALIDATE) await qc.invalidateQueries({ queryKey: k });
  };
  const remove = useMutation({
    mutationFn: (e: EntryRow) => deleteEntry(session.ctx(), e.id),
    onSuccess: refresh,
    onError: (e) => toast(errorText(e), "error"),
  });
  return (
    <div>
      <div className="row">
        <TextIconButton icon={ArrowDownLeft} onClick={() => setAdding("in")} disabled={ro}>
          Modtaget
        </TextIconButton>
        <TextIconButton icon={ArrowUpRight} onClick={() => setAdding("out")} disabled={ro}>
          Sendt
        </TextIconButton>
        <TextIconButton icon={MessageSquarePlus} onClick={() => setAdding("note")} disabled={ro}>
          Note
        </TextIconButton>
      </div>
      {entries.data?.length === 0 && <p className="muted">Ingen henvendelser endnu. Registrér breve, mails, opkald og møder, efterhånden som de sker.</p>}
      <ol className="plain comm-log">
        {(entries.data ?? []).map((e) => {
          const Icon = DIRECTION_ICON[e.direction];
          return (
            <li key={e.id} className={`comm-entry ${e.direction}`}>
              <div className="comm-entry-head">
                <Icon size={16} aria-hidden="true" />
                <strong>{formatDate(e.entry_date)}</strong>
                <span className="muted small">
                  {DIRECTION_TEXT[e.direction]}
                  {e.direction !== "note" ? ` · ${optionLabel(COMM_CHANNEL_OPTIONS, e.channel)}` : ""}
                  {e.contact ? ` · ${e.direction === "out" ? "til" : e.direction === "in" ? "fra" : ""} ${e.contact}` : ""}
                </span>
                <span className="row tight comm-entry-actions">
                  <IconButton icon={Paperclip} label={e.documents ? `Bilag (${e.documents})` : "Bilag"} onClick={() => setDocsFor(e)} />
                  <IconButton icon={Pencil} label={`Redigér ${e.subject}`} onClick={() => setEditing(e)} disabled={ro} />
                  <IconButton icon={Trash2} label={`Slet ${e.subject}`} onClick={async () => (await askConfirm({ title: `Slet henvendelsen "${e.subject}"?`, message: "Bilagene bevares under Dokumenter.", confirmLabel: "Slet" })) && remove.mutate(e)} disabled={ro} />
                </span>
              </div>
              <div>
                {e.subject}
                {e.documents > 0 && <span className="muted small"> · {e.documents === 1 ? "1 bilag" : `${e.documents} bilag`}</span>}
              </div>
              {e.summary && <p className="comm-summary">{e.summary}</p>}
            </li>
          );
        })}
      </ol>
      {adding && (
        <Modal title={adding === "note" ? "Ny note" : adding === "in" ? "Modtaget henvendelse" : "Sendt henvendelse"} onClose={() => setAdding(null)} wide>
          <EntityForm
            type="comm_entry"
            fixed={{ case_id: c.id }}
            defaults={{ entry_date: session.env.clock.today(), direction: adding, channel: adding === "note" ? "other" : "email" }}
            invalidate={INVALIDATE}
            submitLabel="Gem"
            onSaved={async () => {
              try {
                if (wait && adding === "out") await markWaiting(session.ctx(), c.id);
              } catch (err) {
                toast(errorText(err), "error");
              }
              await refresh();
              setAdding(null);
              setWait(false);
            }}
            onCancel={() => setAdding(null)}
          />
          {adding === "out" && c.status === "open" && (
            <label className="inline">
              <input type="checkbox" checked={wait} onChange={(e) => setWait(e.target.checked)} /> Sæt sagen til "Afventer svar"
            </label>
          )}
          <p className="small muted">Bilag som breve og mails tilføjes bagefter med clipsen på henvendelsen. Et modtaget svar sætter en afventende sag tilbage til åben.</p>
        </Modal>
      )}
      {editing && (
        <Modal title="Redigér henvendelse" onClose={() => setEditing(null)} wide>
          <EntityForm type="comm_entry" row={editing} invalidate={INVALIDATE} onSaved={() => setEditing(null)} onCancel={() => setEditing(null)} />
        </Modal>
      )}
      {docsFor && (
        <Modal title={`Bilag: ${docsFor.subject}`} onClose={() => setDocsFor(null)} wide>
          <DocumentsTab targetType="comm_entry" targetId={docsFor.id} roles={COMM_ROLES} />
        </Modal>
      )}
    </div>
  );
}

function CaseContacts({ c }: { c: CaseRow }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [contactId, setContactId] = useState("");
  const [role, setRole] = useState("");
  const [creatingUnder, setCreatingUnder] = useState(false);
  const rows = useQuery({ queryKey: ["comm", "contacts", c.id], queryFn: () => caseContacts(session.archive.db, c.id) });
  const ro = session.archive.readOnly;
  const refresh = () => qc.invalidateQueries({ queryKey: ["comm"] });
  const add = useMutation({
    mutationFn: (v: { contactId: string; role: string }) => addCaseContact(session.ctx(), c.id, v.contactId, v.role),
    onSuccess: async () => {
      setContactId("");
      setRole("");
      await refresh();
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  const remove = useMutation({
    mutationFn: (cid: string) => removeCaseContact(session.ctx(), c.id, cid),
    onSuccess: refresh,
    onError: (e) => toast(errorText(e), "error"),
  });
  return (
    <div>
      {rows.data?.length === 0 && <p className="muted">Ingen kontakter på sagen endnu. Tilføj fx sagsbehandleren, lægen eller lærerne.</p>}
      <ul className="plain">
        {(rows.data ?? []).map((k) => (
          <li key={k.contact_id} className="line">
            <span>
              {k.path}
              {k.role && <div className="small muted">{k.role}</div>}
            </span>
            <span className="small">
              {k.phone && <div>{k.phone}</div>}
              {k.email && <div>{k.email}</div>}
            </span>
            <IconButton icon={X} label={`Fjern ${k.name} fra sagen`} onClick={() => remove.mutate(k.contact_id)} disabled={ro} />
          </li>
        ))}
      </ul>
      <form
        className="row filters"
        onSubmit={(e) => {
          e.preventDefault();
          if (contactId) add.mutate({ contactId, role });
        }}
      >
        <span aria-label="Kontakt">
          <RefSelect type="contact" labelCol="name" value={contactId} onChange={setContactId} emptyLabel={CHOOSE_LABEL} />
        </span>
        <input aria-label="Rolle på sagen" placeholder="Rolle på sagen (valgfri)" value={role} onChange={(e) => setRole(e.target.value)} />
        <TextIconButton icon={UserPlus} type="submit" className="primary" disabled={ro || !contactId || add.isPending}>
          Tilføj
        </TextIconButton>
      </form>
      {c.contact_id && (
        <p className="small">
          <button type="button" className="link" onClick={() => setCreatingUnder(true)} disabled={ro}>
            + Ny person under {c.organization}
          </button>
        </p>
      )}
      {creatingUnder && (
        <Modal title={`Ny kontakt under ${c.organization}`} onClose={() => setCreatingUnder(false)}>
          <EntityForm
            type="contact"
            defaults={{ kind: "other", parent_id: c.contact_id, role: "Sagsbehandler" }}
            invalidate={[["comm"]]}
            onSaved={(r) => {
              setCreatingUnder(false);
              add.mutate({ contactId: String(r.id), role: "" });
            }}
            onCancel={() => setCreatingUnder(false)}
          />
        </Modal>
      )}
    </div>
  );
}
