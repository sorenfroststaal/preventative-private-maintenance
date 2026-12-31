/**
 * Events (schemaVersion 40): invitations to weddings, confirmations, funerals …, tickets, and what the
 * household has been to. Each event has its tickets and invitations attached, who is going, and for an
 * invitation an answer with a deadline.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Camera, MailOpen, Paperclip, Ticket } from "lucide-react";
import { answerInvitation, EVENT_RESPONSES, eventEnd, eventStatus, getEvent, listEvents, setEventPersons, type EventResponse, type EventRow, type EventStatus } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { ArchiveButton } from "../components/ArchiveButton";
import { attachPending, PendingAttachments, type PendingChoice, type PendingFile } from "../components/Attachments";
import { Cells, useColumnTable, type ColumnDef } from "../components/ColumnMenu";
import { DetailPanel } from "../components/DetailPanel";
import { DocumentsTab } from "../components/DetailTabs";
import { EntityForm } from "../components/EntityForm";
import { PersonPicker } from "../components/PersonPicker";
import { QueryRow } from "../components/QueryState";
import { NoMatchRow, TableToolbar } from "../components/TableToolbar";
import { includesText, Modal, rowProps, Tabs } from "../components/ui";
import { EmptyState, NewButton, PageHeader, StatusBadge, type BadgeKind } from "../components/visual";
import { EVENT_KIND_OPTIONS, EVENT_RESPONSE_OPTIONS, optionLabel } from "../lib/entityFields";
import { formatDate } from "../lib/format";

const EVENT_ROLES = ["ticket", "invitation", "photo", "receipt", "letter", "other"];
const CHOICES: PendingChoice[] = [
  { role: "invitation", button: "Tilføj invitation…", label: "Invitation", icon: MailOpen },
  { role: "ticket", button: "Tilføj billetter…", label: "Billet", icon: Ticket },
  { role: "photo", button: "Tilføj fotos…", label: "Foto", icon: Camera, images: true },
];
const INVALIDATE = [["calendar"], ["timeline"], ["documents"]];

const STATUS: Record<EventStatus, { text: string; badge?: BadgeKind }> = {
  overdue: { text: "Svarfrist overskredet", badge: "overdue" },
  pending: { text: "Mangler svar", badge: "missing" },
  maybe: { text: "Måske" },
  attending: { text: "Deltager", badge: "done" },
  upcoming: { text: "Kommende" },
  declined: { text: "Meldt afbud" },
  attended: { text: "Har været til" },
  past: { text: "Overstået" },
  cancelled: { text: "Aflyst" },
};

type View = "upcoming" | "past" | "all";
const VIEWS: [View, string][] = [
  ["upcoming", "Kommende"],
  ["past", "Har været"],
  ["all", "Alle"],
];
const viewOf = (v: string | null): View => (v === "past" || v === "all" ? v : "upcoming");

const dateText = (e: EventRow) => formatDate(e.start_date) + (e.end_date && e.end_date !== e.start_date ? ` – ${formatDate(e.end_date)}` : "");
const timeText = (e: EventRow) => (e.start_time ? `kl. ${e.start_time}${e.end_time ? `–${e.end_time}` : ""}` : "");

export function Events() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [persons, setPersons] = useState<string[]>([]);
  const today = session.env.clock.today();
  const userId = session.user.id;
  const list = useQuery({ queryKey: ["event", "list", userId], queryFn: () => listEvents(session.archive.db, { userId }) });
  const view = viewOf(params.get("vis"));
  const selectedId = params.get("id");
  const go = (id: string | null, v: View = view) => setParams({ ...(v === "upcoming" ? {} : { vis: v }), ...(id ? { id } : {}) });
  const all = list.data ?? [];
  const rows = view === "all" ? all : all.filter((e) => (eventEnd(e) < today) === (view === "past"));
  const ro = session.archive.readOnly;
  const create = () => {
    setPending([]);
    setPersons([]);
    setCreating(true);
  };

  return (
    <section>
      <PageHeader module="events">
        <NewButton onClick={create} disabled={ro}>
          Nyt event
        </NewButton>
      </PageHeader>
      {list.data?.length === 0 ? (
        <EmptyState
          module="events"
          text="Saml invitationer til bryllupper, konfirmationer og begravelser med svarfrist, og gem billetterne til det, I skal til og har været til."
          action="Opret jeres første event"
          onAction={create}
          disabled={ro}
        />
      ) : (
        <>
          <div className="segmented-control" role="group" aria-label="Kommende eller tidligere" style={{ marginBottom: "0.8rem" }}>
            {VIEWS.map(([v, label]) => (
              <button key={v} aria-pressed={view === v} onClick={() => go(null, v)}>
                {label}
              </button>
            ))}
          </div>
          <EventTable key={view} view={view} rows={rows} query={list} loaded={list.isSuccess} selectedId={selectedId} today={today} onOpen={(id) => go(id)} onClose={() => go(null)} />
        </>
      )}
      {creating && (
        <Modal title="Nyt event" onClose={() => setCreating(false)} wide>
          <EntityForm
            type="event"
            invalidate={INVALIDATE}
            submitLabel="Opret"
            renderAfter={(key) =>
              key === "notes" ? (
                <>
                  <PersonPicker value={persons} onChange={setPersons} label="Hvem er inviteret eller skal med" all />
                  <PendingAttachments value={pending} onChange={setPending} legend="Billetter og invitation" choices={CHOICES} />
                </>
              ) : null
            }
            onSaved={async (r) => {
              const id = String(r.id);
              try {
                if (persons.length) await setEventPersons(session.ctx(), id, persons);
              } catch (e) {
                toast(errorText(e), "error");
              }
              const res = await attachPending(session, "event", id, pending);
              for (const e of res.errors) toast(e, "error");
              for (const k of [["event"], ["documents"]]) await qc.invalidateQueries({ queryKey: k });
              setCreating(false);
              go(id, eventEnd(r as unknown as EventRow) < today ? "past" : "upcoming");
            }}
            onCancel={() => setCreating(false)}
          />
        </Modal>
      )}
    </section>
  );
}

function EventTable({
  view,
  rows,
  query,
  loaded,
  selectedId,
  today,
  onOpen,
  onClose,
}: {
  view: View;
  rows: EventRow[];
  query: Parameters<typeof QueryRow>[0]["query"];
  loaded: boolean;
  selectedId: string | null;
  today: string;
  onOpen(id: string): void;
  onClose(): void;
}) {
  const [q, setQ] = useState("");
  const searched = rows.filter((e) => includesText(e, ["title", "type", "venue", "address", "host", "booking_reference", "notes"], q) || e.persons.some((p) => p.name.toLowerCase().includes(q.toLowerCase())));
  const columns: ColumnDef<EventRow>[] = [
    { key: "title", label: "Event", text: (e) => e.title },
    { key: "start_date", label: "Dato", type: "date", text: (e) => formatDate(e.start_date), value: (e) => `${e.start_date} ${e.start_time ?? ""}` },
    { key: "kind", label: "Slags", text: (e) => optionLabel(EVENT_KIND_OPTIONS, e.kind) },
    { key: "type", label: "Type", text: (e) => e.type ?? "" },
    { key: "venue", label: "Sted", text: (e) => e.venue ?? "" },
    { key: "persons", label: "Personer", text: (e) => e.persons.map((p) => p.name).join(", "), group: (e) => e.persons.map((p) => p.name) },
    { key: "status", label: "Status", text: (e) => STATUS[eventStatus(e, today)].text },
    { key: "rsvp_date", label: "Svar senest", type: "date", text: (e) => (e.rsvp_date ? formatDate(e.rsvp_date) : ""), value: (e) => e.rsvp_date },
  ];
  const table = useColumnTable(searched, columns, { id: `events_${view}`, sort: { key: "start_date", dir: view === "upcoming" ? 1 : -1 } });
  return (
    <>
      <TableToolbar search={q} onSearch={setQ} placeholder="Søg i events" table={table} total={rows.length} shown={table.rows.length} noun="events" />
      <div className="split">
        <table className="list" aria-label="Events">
          <thead>
            <tr>{table.heads()}</tr>
          </thead>
          <tbody>
            <QueryRow query={query} what="Eventene" span={table.span} />
            {table.rows.map((e) => (
              <tr key={e.id} {...rowProps(e.id === selectedId, () => onOpen(e.id))}>
                <Cells table={table}>
                  <td>
                    {e.title}
                    {e.documents > 0 && (
                      <span className="small muted" title={`${e.documents} bilag`}>
                        {" "}
                        <Paperclip size={12} aria-hidden="true" /> {e.documents}
                      </span>
                    )}
                    {e.private_user_id && (
                      <>
                        {" "}
                        <StatusBadge kind="private">Privat</StatusBadge>
                      </>
                    )}
                  </td>
                  <td>
                    {dateText(e)}
                    {e.start_time && <div className="small muted">{timeText(e)}</div>}
                  </td>
                  <td>{optionLabel(EVENT_KIND_OPTIONS, e.kind)}</td>
                  <td>{e.type ?? "–"}</td>
                  <td>{e.venue ?? "–"}</td>
                  <td>{e.persons.map((p) => p.name).join(", ") || "–"}</td>
                  <td>
                    <Status e={e} today={today} />
                  </td>
                  <td>{formatDate(e.kind === "invitation" ? e.rsvp_date : null)}</td>
                </Cells>
              </tr>
            ))}
            <NoMatchRow span={table.span} noun="events" show={rows.length > 0 && table.rows.length === 0} />
            {loaded && rows.length === 0 && (
              <tr>
                <td colSpan={table.span} className="muted">
                  {view === "past" ? "I har ikke registreret noget, I har været til." : "Intet planlagt."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {selectedId && <EventDetail key={selectedId} id={selectedId} today={today} onClose={onClose} />}
      </div>
    </>
  );
}

function Status({ e, today }: { e: EventRow; today: string }) {
  const { text, badge } = STATUS[eventStatus(e, today)];
  return badge ? <StatusBadge kind={badge}>{text}</StatusBadge> : <span>{text}</span>;
}

function EventDetail({ id, today, onClose }: { id: string; today: string; onClose(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["event", "detail", id, session.user.id], queryFn: () => getEvent(session.archive.db, id, session.user.id) });
  const e = q.data;
  const refresh = async () => {
    for (const k of [["event"], ["calendar"], ["timeline"]]) await qc.invalidateQueries({ queryKey: k });
  };
  const answer = useMutation({
    mutationFn: (r: EventResponse) => answerInvitation(session.ctx(), id, r),
    onSuccess: refresh,
    onError: (err) => toast(errorText(err), "error"),
  });
  const people = useMutation({
    mutationFn: (ids: string[]) => setEventPersons(session.ctx(), id, ids),
    onSuccess: refresh,
    onError: (err) => toast(errorText(err), "error"),
  });
  if (!e)
    return (
      <DetailPanel title={q.isLoading ? "Indlæser…" : "Event"} label="Event" onClose={onClose}>
        {q.isLoading ? null : <p className="muted">Eventet findes ikke, eller det er privat for en anden bruger.</p>}
      </DetailPanel>
    );
  const ro = session.archive.readOnly;
  return (
    <DetailPanel title={e.title} label="Event" wide onClose={onClose} actions={<ArchiveButton type="event" id={id} label="Eventet" onDone={onClose} />}>
      <p>
        {[dateText(e), timeText(e), e.venue, e.address].filter(Boolean).join(" · ")} <Status e={e} today={today} />
      </p>
      {e.kind === "invitation" && (
        <div className="event-answer">
          <div className="segmented-control" role="group" aria-label="Svar på invitationen">
            {EVENT_RESPONSES.map((r) => (
              <button key={r} aria-pressed={e.response === r} disabled={ro || answer.isPending} onClick={() => answer.mutate(r)}>
                {optionLabel(EVENT_RESPONSE_OPTIONS, r)}
              </button>
            ))}
          </div>
          <p className="small muted">
            {[e.rsvp_date && `Svar senest ${formatDate(e.rsvp_date)}`, e.rsvp_to && `Svar til ${e.rsvp_to}`, e.answered_date && `Besvaret ${formatDate(String(e.answered_date))}`].filter(Boolean).join(" · ")}
          </p>
        </div>
      )}
      <PersonPicker value={e.persons.map((p) => p.id)} onChange={(ids) => people.mutate(ids)} label="Hvem er inviteret eller skal med" all />
      <Tabs
        tabs={[
          { id: "docs", label: "Billetter og bilag", content: () => <DocumentsTab targetType="event" targetId={id} roles={e.kind === "invitation" ? ["invitation", ...EVENT_ROLES.filter((r) => r !== "invitation")] : EVENT_ROLES} /> },
          { id: "info", label: "Oplysninger", content: () => <EntityForm key={`${e.updated_at}`} type="event" row={e} invalidate={INVALIDATE} /> },
        ]}
      />
    </DetailPanel>
  );
}
