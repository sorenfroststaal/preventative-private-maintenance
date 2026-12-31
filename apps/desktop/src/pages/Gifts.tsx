/**
 * Gaver og gavekort: gift cards the household has received or given (schemaVersion 42) with code, balance,
 * expiry date, photos and where the card is, and the gifts given and received (migration 0011).
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Copy, CreditCard, Paperclip } from "lucide-react";
import {
  giftCardOverview,
  giftCardStatus,
  giftCardUsable,
  hiddenFor,
  listGiftCards,
  parseDanishAmount,
  spendGiftCard,
  updateEntity,
  type GiftCardRow,
  type GiftCardStatus,
} from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { ArchiveButton } from "../components/ArchiveButton";
import { attachPending, PendingAttachments, PhotoStrip, type PendingFile } from "../components/Attachments";
import { Cells, useColumnTable, type ColumnDef } from "../components/ColumnMenu";
import { DetailPanel } from "../components/DetailPanel";
import { DocumentsTab } from "../components/DetailTabs";
import { EntityForm } from "../components/EntityForm";
import { GiftsTab } from "../components/Gifts";
import { QueryRow } from "../components/QueryState";
import { RowThumb, useThumbnails } from "../components/RowThumb";
import { NoMatchRow, TableToolbar } from "../components/TableToolbar";
import { includesText, Modal, rowProps, Tabs } from "../components/ui";
import { EmptyState, NewButton, PageHeader, StatusBadge, TextIconButton, type BadgeKind } from "../components/visual";
import { formatDate, formatMoney } from "../lib/format";

const INVALIDATE = [["gift_card"], ["gift"], ["calendar"], ["timeline"], ["documents"]];

const STATUS: Record<GiftCardStatus, { text: string; badge?: BadgeKind }> = {
  unused: { text: "Ubrugt" },
  partly: { text: "Delvist brugt" },
  expiring: { text: "Udløber snart", badge: "today" },
  expired: { text: "Udløbet", badge: "overdue" },
  used: { text: "Brugt", badge: "done" },
  given: { text: "Givet" },
};

type View = "usable" | "done" | "given" | "all";
const VIEWS: [View, string][] = [
  ["usable", "Kan bruges"],
  ["done", "Brugt og udløbet"],
  ["given", "Givet"],
  ["all", "Alle"],
];
const viewOf = (v: string | null): View => VIEWS.find(([k]) => k === v)?.[0] ?? "usable";
const cardView = (c: GiftCardRow, today: string): View => (c.direction === "given" ? "given" : giftCardUsable(c, today) ? "usable" : "done");
const money = (n: number | null) => (n === null ? "" : formatMoney(n));

export function Gifts() {
  const [params, setParams] = useSearchParams();
  return (
    <section>
      <PageHeader module="gifts" />
      <Tabs
        active={params.get("tab") ?? "cards"}
        onChange={(tab) => setParams({ tab })}
        tabs={[
          { id: "cards", label: "Gavekort", content: () => <GiftCards /> },
          { id: "gifts", label: "Gaver", content: () => <GiftsTab /> },
        ]}
      />
    </section>
  );
}

/** All gift cards the user may see, shared by the page and Overblik. */
export function useGiftCards() {
  const { archive, user, env } = useSession();
  const today = env.clock.today();
  return useQuery({ queryKey: ["gift_card", "list", user.id, today], queryFn: async () => listGiftCards(archive.db, { hidden: await hiddenFor(archive.db, user.id, today) }) });
}

function GiftCards() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const today = session.env.clock.today();
  const list = useGiftCards();
  const all = list.data ?? [];
  const selectedId = params.get("id");
  const selected = all.find((c) => c.id === selectedId) ?? null;
  // A link to a card (search, calendar) without a view opens the view the card is in.
  const view = params.has("vis") || !selected ? viewOf(params.get("vis")) : cardView(selected, today);
  const go = (id: string | null, v: View = view) => setParams({ tab: "cards", vis: v, ...(id ? { id } : {}) });
  const rows = view === "all" ? all : all.filter((c) => cardView(c, today) === view);
  const overview = giftCardOverview(all, today);
  const ro = session.archive.readOnly;
  const create = () => {
    setPending([]);
    setCreating(true);
  };
  return (
    <div>
      {list.data?.length === 0 ? (
        <EmptyState
          module="gifts"
          text="Saml gavekortene ét sted med kode, beløb, billede og udløbsdato, og skriv, hvor de ligger, så de bliver brugt i tide."
          action="Opret dit første gavekort"
          onAction={create}
          disabled={ro}
        />
      ) : (
        <>
          <div className="row" style={{ marginBottom: "0.8rem" }}>
            <div className="segmented-control" role="group" aria-label="Hvilke gavekort">
              {VIEWS.map(([v, label]) => (
                <button key={v} aria-pressed={view === v} onClick={() => go(null, v)}>
                  {label}
                </button>
              ))}
            </div>
            {overview.usable > 0 && (
              <span>
                {overview.usable} gavekort kan bruges · <strong>{formatMoney(overview.balance_minor)}</strong> tilbage
              </span>
            )}
          </div>
          <CardTable key={view} view={view} rows={rows} query={list} selected={selected} today={today} onOpen={(id) => go(id)} onClose={() => go(null)} onCreate={create} />
        </>
      )}
      {creating && (
        <Modal title="Nyt gavekort" onClose={() => setCreating(false)} wide>
          <EntityForm
            type="gift_card"
            defaults={{ direction: view === "given" ? "given" : "received", card_date: today }}
            invalidate={INVALIDATE}
            submitLabel="Gem gavekort"
            renderAfter={(key) => (key === "notes" ? <PendingAttachments value={pending} onChange={setPending} legend="Billeder af gavekortet og kvittering" /> : null)}
            onSaved={async (r) => {
              const id = String(r.id);
              const res = await attachPending(session, "gift_card", id, pending);
              for (const e of res.errors) toast(e, "error");
              for (const queryKey of INVALIDATE) await qc.invalidateQueries({ queryKey });
              setCreating(false);
              go(id, cardView(r as unknown as GiftCardRow, today));
            }}
            onCancel={() => setCreating(false)}
          />
        </Modal>
      )}
    </div>
  );
}

function CardTable({
  view,
  rows,
  query,
  selected,
  today,
  onOpen,
  onClose,
  onCreate,
}: {
  view: View;
  rows: GiftCardRow[];
  query: ReturnType<typeof useGiftCards>;
  selected: GiftCardRow | null;
  today: string;
  onOpen(id: string): void;
  onClose(): void;
  onCreate(): void;
}) {
  const session = useSession();
  const thumbs = useThumbnails("gift_card");
  const [q, setQ] = useState("");
  const columns: ColumnDef<GiftCardRow>[] = [
    { key: "title", label: "Gavekort til", text: (c) => c.title },
    { key: "amount", label: "Beløb", type: "number", num: true, text: (c) => money(c.amount_minor), value: (c) => c.amount_minor },
    { key: "balance", label: "Restbeløb", type: "number", num: true, text: (c) => money(c.balance_minor), value: (c) => c.balance_minor },
    { key: "expiry", label: "Udløber", type: "date", text: (c) => (c.expiry_date ? formatDate(c.expiry_date) : ""), value: (c) => c.expiry_date },
    { key: "place", label: "Hvor ligger det", text: (c) => c.place ?? "" },
    { key: "person", label: "Fra / til", text: (c) => c.person ?? "" },
    { key: "status", label: "Status", text: (c) => STATUS[giftCardStatus(c, today)].text },
  ];
  const table = useColumnTable(
    rows.filter((c) => includesText(c, ["title", "person", "occasion", "place", "notes"], q)),
    columns,
    { id: `gift_cards_${view}` },
  );
  return (
    <>
      <TableToolbar
        search={q}
        onSearch={setQ}
        placeholder="Søg i gavekort"
        table={table}
        total={rows.length}
        shown={table.rows.length}
        noun="gavekort"
        actions={
          <NewButton onClick={onCreate} disabled={session.archive.readOnly}>
            Nyt gavekort
          </NewButton>
        }
      />
      <div className="split">
        <table className="list" aria-label="Gavekort">
          <thead>
            <tr>{table.heads()}</tr>
          </thead>
          <tbody>
            <QueryRow query={query} what="Gavekortene" span={table.span} />
            {table.rows.map((c) => (
              <tr key={c.id} {...rowProps(c.id === selected?.id, () => onOpen(c.id))}>
                <Cells table={table}>
                  <td>
                    <span className="with-thumb">
                      <RowThumb doc={thumbs?.get(c.id)} icon={CreditCard} />
                      <span>
                        {c.title}
                        {c.documents > 0 && (
                          <span className="small muted" title={`${c.documents} bilag`}>
                            {" "}
                            <Paperclip size={12} aria-hidden="true" /> {c.documents}
                          </span>
                        )}
                        {c.private_user_id && (
                          <>
                            {" "}
                            <StatusBadge kind="private">Privat</StatusBadge>
                          </>
                        )}
                      </span>
                    </span>
                  </td>
                  <td className="num">{money(c.amount_minor) || "–"}</td>
                  <td className="num">{money(c.balance_minor) || "–"}</td>
                  <td>{formatDate(c.expiry_date)}</td>
                  <td>{c.place ?? "–"}</td>
                  <td>{c.person ?? "–"}</td>
                  <td>
                    <Status card={c} today={today} />
                  </td>
                </Cells>
              </tr>
            ))}
            <NoMatchRow span={table.span} noun="gavekort" show={rows.length > 0 && table.rows.length === 0} />
            {query.isSuccess && rows.length === 0 && (
              <tr>
                <td colSpan={table.span} className="muted">
                  Ingen gavekort her.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {selected && <CardDetail key={selected.id} card={selected} today={today} onClose={onClose} />}
      </div>
    </>
  );
}

function Status({ card, today }: { card: GiftCardRow; today: string }) {
  const { text, badge } = STATUS[giftCardStatus(card, today)];
  return badge ? <StatusBadge kind={badge}>{text}</StatusBadge> : <span>{text}</span>;
}

function CodeLine({ label, value }: { label: string; value: string }) {
  const toast = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast(`${label} er kopieret`);
    } catch {
      toast("Kunne ikke kopiere. Markér teksten, og tryk Ctrl+C.", "error");
    }
  };
  return (
    <p className="gift-code">
      <span className="muted">{label}</span> <code>{value}</code>
      <TextIconButton icon={Copy} onClick={() => void copy()} aria-label={`Kopiér ${label.toLowerCase()}`}>
        Kopiér
      </TextIconButton>
    </p>
  );
}

function CardDetail({ card, today, onClose }: { card: GiftCardRow; today: string; onClose(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [spent, setSpent] = useState("");
  const ro = session.archive.readOnly;
  const refresh = async () => {
    setSpent("");
    for (const queryKey of INVALIDATE) await qc.invalidateQueries({ queryKey });
  };
  const onError = (e: unknown) => toast(errorText(e), "error");
  const spend = useMutation({ mutationFn: (amount: number | null) => spendGiftCard(session.ctx(), card.id, amount), onSuccess: refresh, onError });
  // The balance is unknown on a card without an amount, so only the mark is removed.
  const reopen = useMutation({ mutationFn: () => updateEntity(session.ctx(), "gift_card", card.id, { used_date: null }), onSuccess: refresh, onError });
  const usable = card.direction === "received" && !card.used_date;
  return (
    <DetailPanel title={card.title} label="Gavekort" wide onClose={onClose} actions={<ArchiveButton type="gift_card" id={card.id} label="Gavekortet" onDone={onClose} />}>
      <p>
        {[
          card.amount_minor !== null && (card.balance_minor !== null && card.balance_minor !== card.amount_minor ? `${formatMoney(card.balance_minor)} tilbage af ${formatMoney(card.amount_minor)}` : formatMoney(card.amount_minor)),
          card.expiry_date && `Udløber ${formatDate(card.expiry_date)}`,
          card.used_date && `Brugt ${formatDate(card.used_date)}`,
          card.person && `${card.direction === "given" ? "Til" : "Fra"} ${card.person}`,
        ]
          .filter(Boolean)
          .join(" · ")}{" "}
        <Status card={card} today={today} />
      </p>
      {card.card_code && <CodeLine label="Kode" value={card.card_code} />}
      {card.card_pin && <CodeLine label="Pinkode" value={card.card_pin} />}
      {card.place && (
        <p>
          <span className="muted">Ligger</span> {card.place}
        </p>
      )}
      <PhotoStrip targetType="gift_card" targetId={card.id} />
      {usable && (
        <form
          className="row"
          aria-label="Brug gavekortet"
          onSubmit={(e) => {
            e.preventDefault();
            const v = parseDanishAmount(spent);
            if (v === null) toast("Skriv beløbet som fx 1.234,50", "error");
            else spend.mutate(v);
          }}
        >
          {card.balance_minor !== null && (
            <>
              <label className="inline-label">
                Brugt beløb
                <input inputMode="decimal" placeholder="0,00" value={spent} disabled={ro} onChange={(e) => setSpent(e.target.value)} />
              </label>
              <button type="submit" disabled={ro || !spent.trim() || spend.isPending}>
                Træk fra
              </button>
            </>
          )}
          <button type="button" disabled={ro || spend.isPending} onClick={() => spend.mutate(null)}>
            Hele kortet er brugt
          </button>
        </form>
      )}
      {card.used_date && card.balance_minor === null && (
        <button disabled={ro || reopen.isPending} onClick={() => reopen.mutate()}>
          Ikke brugt alligevel
        </button>
      )}
      <Tabs
        tabs={[
          { id: "info", label: "Oplysninger", content: () => <EntityForm key={String(card.updated_at)} type="gift_card" row={card} invalidate={INVALIDATE} /> },
          { id: "docs", label: "Bilag", content: () => <DocumentsTab targetType="gift_card" targetId={card.id} roles={["photo", "receipt", "letter", "other"]} /> },
        ]}
      />
    </DetailPanel>
  );
}
