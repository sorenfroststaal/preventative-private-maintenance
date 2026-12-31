import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { giftSummary, listGifts } from "@ppm/core";
import { useSession } from "../app/session";
import { includesText, Modal, rowProps, Tabs } from "./ui";
import { DetailPanel } from "./DetailPanel";
import { NoMatchRow, TableToolbar } from "./TableToolbar";
import { ArchiveButton } from "./ArchiveButton";
import { attachPending, PendingAttachments, PhotoStrip, type PendingFile } from "./Attachments";
import { DocumentsTab } from "./DetailTabs";
import { useToast } from "../layout/Shell";
import { Cells, useColumnTable, type ColumnDef } from "./ColumnMenu";
import { EmptyState, NewButton, StatusBadge } from "./visual";
import { EntityForm } from "./EntityForm";
import { formatDate, formatMoney } from "../lib/format";
import type { GiftRow } from "@ppm/core";
import { QueryRow } from "./QueryState";
import { useHide } from "../app/privacy";
import { hiddenFor } from "@ppm/core";

type GiftSummaryRow = Awaited<ReturnType<typeof giftSummary>>[number];

/** Columns of the gift list and the per-person summary, with the shared sort and filter menu (Excel-style). */
const GIFT_COLUMNS: ColumnDef<GiftRow>[] = [
  { key: "date", label: "Dato", type: "date", text: (g) => formatDate(g.gift_date), value: (g) => g.gift_date },
  { key: "title", label: "Gave", text: (g) => g.title },
  { key: "direction", label: "Givet / fået", text: (g) => (g.direction === "given" ? "Givet" : "Fået") },
  { key: "person", label: "Person", text: (g) => g.person },
  { key: "occasion", label: "Anledning", text: (g) => g.occasion ?? "" },
  { key: "amount", label: "Pris", type: "number", num: true, text: (g) => (g.amount_minor != null ? formatMoney(g.amount_minor) : ""), value: (g) => g.amount_minor },
];
const SUMMARY_COLUMNS: ColumnDef<GiftSummaryRow>[] = [
  { key: "person", label: "Person", text: (s) => s.person },
  { key: "given", label: "Givet", type: "number", num: true, text: (s) => String(s.given), value: (s) => s.given },
  { key: "spent", label: "Brugt", type: "number", num: true, text: (s) => formatMoney(s.given_minor), value: (s) => s.given_minor },
  { key: "last", label: "Senest givet", type: "date", text: (s) => (s.last_given ? formatDate(s.last_given) : ""), value: (s) => s.last_given },
  { key: "received", label: "Fået", type: "number", num: true, text: (s) => String(s.received), value: (s) => s.received },
];

/** Gaver og gavekort → Gaver: gifts given to and received from people, also outside the household (migration 0011). */
export function GiftsTab() {
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [q, setQ] = useState("");
  const qc = useQueryClient();
  const toast = useToast();
  const db = session.archive.db;
  const hide = useHide();
  const all = useQuery({ queryKey: ["gift", "list"], queryFn: async () => hide("gift", await listGifts(db)) });
  const gifts = all.data ?? [];
  const table = useColumnTable(
    gifts.filter((g) => includesText(g as unknown as Record<string, unknown>, ["title", "person", "occasion", "notes", "item"], q)),
    GIFT_COLUMNS,
    { id: "gifts" },
  );
  // The summary follows the Dato column's filter when exactly one year is ticked (the checklist groups dates by year).
  const ticked = table.state.filters.date?.values;
  const year = ticked?.length === 1 && /^\d{4}$/.test(ticked[0]!) ? ticked[0]! : "";
  // A click on a person in the summary filters the list on that person (and again clears it).
  const personTicks = table.state.filters.person?.values;
  const onlyPerson = personTicks?.length === 1 ? personTicks[0] : null;
  const summary = useQuery({
    queryKey: ["gift", "summary", year],
    queryFn: async () => giftSummary(db, { year: year ? Number(year) : undefined, hidden: await hiddenFor(db, session.user.id, session.env.clock.today()) }),
  });
  const shown = table.rows;
  const perPerson = useColumnTable(summary.data ?? [], SUMMARY_COLUMNS, { id: "gifts_per_person" });
  const selectedId = params.get("id");
  const selected = (all.data ?? []).find((g) => g.id === selectedId) ?? null;
  const ro = session.archive.readOnly;
  const create = () => {
    setPending([]);
    setCreating(true);
  };
  const open = (id: string) => setParams({ tab: "gifts", id });
  const close = () => setParams({ tab: "gifts" });
  return (
    <div>
      <TableToolbar
        search={q}
        onSearch={setQ}
        table={table}
        total={gifts.length}
        shown={shown.length}
        noun="gaver"
        actions={
          <NewButton onClick={create} disabled={ro}>
            Ny gave
          </NewButton>
        }
      />
      {all.data?.length === 0 ? (
        <EmptyState
          module="gifts"
          text="Husk hvad du har givet familie og venner, og hvad du har fået, så du ikke giver det samme to gange."
          action="Registrér din første gave"
          onAction={create}
          disabled={ro}
        />
      ) : (
        <div className="split">
          <div>
            <table className="list">
              <thead>
                <tr>
                  {table.heads()}
                </tr>
              </thead>
              <tbody>
                <QueryRow query={all} what="Gaverne" span={table.span} />
                {shown.map((g) => (
                  <tr key={g.id} {...rowProps(g.id === selectedId, () => open(g.id))}>
                    <Cells table={table}>
                      <td>{formatDate(g.gift_date)}</td>
                      <td>{g.title}</td>
                      <td>
                        <StatusBadge kind={g.direction === "given" ? "today" : "done"}>{g.direction === "given" ? "Givet" : "Fået"}</StatusBadge>
                      </td>
                      <td>{g.person}</td>
                      <td>{g.occasion ?? "–"}</td>
                      <td className="num">{g.amount_minor != null ? formatMoney(g.amount_minor) : "–"}</td>
                    </Cells>
                  </tr>
                ))}
                <NoMatchRow span={table.span} noun="gaver" show={shown.length === 0} />
              </tbody>
            </table>
            {(summary.data ?? []).length > 0 && (
              <div className="panel">
                <h3>Pr. person{year ? ` i ${year}` : ""}</h3>
                <p className="small muted">Gavekort til og fra personen tælles med.</p>
                <table className="list">
                  <thead>
                    <tr>
                      {perPerson.heads()}
                    </tr>
                  </thead>
                  <tbody>
                    {perPerson.rows.map((s) => (
                      <tr key={s.person_id} {...rowProps(onlyPerson === s.person, () => table.setFilter("person", onlyPerson === s.person ? null : { values: [s.person] }))}>
                        <Cells table={perPerson}>
                          <td>{s.person}</td>
                          <td className="num">{s.given}</td>
                          <td className="num">{formatMoney(s.given_minor)}</td>
                          <td>{s.last_given ? formatDate(s.last_given) : "–"}</td>
                          <td className="num">{s.received}</td>
                        </Cells>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {selected && (
            <DetailPanel key={selected.id} title={selected.title} label="Gave" onClose={close} actions={<ArchiveButton type="gift" id={selected.id} label="Gaven" onDone={close} />}>
              <PhotoStrip targetType="gift" targetId={selected.id} />
              <Tabs
                tabs={[
                  { id: "info", label: "Oplysninger", content: () => <EntityForm type="gift" row={selected} invalidate={[["gift"], ["calendar"]]} /> },
                  { id: "docs", label: "Bilag", content: () => <DocumentsTab targetType="gift" targetId={selected.id} roles={["photo", "receipt", "letter", "other"]} /> },
                ]}
              />
            </DetailPanel>
          )}
        </div>
      )}
      {creating && (
        <Modal title="Ny gave" onClose={() => setCreating(false)} wide>
          <EntityForm
            type="gift"
            defaults={{ direction: "given", gift_date: session.env.clock.today() }}
            invalidate={[["gift"], ["calendar"]]}
            submitLabel="Gem gave"
            renderAfter={(key) => (key === "notes" ? <PendingAttachments value={pending} onChange={setPending} legend="Billeder og kvittering" /> : null)}
            onSaved={async (r) => {
              const res = await attachPending(session, "gift", String(r.id), pending);
              for (const e of res.errors) toast(e, "error");
              await qc.invalidateQueries({ queryKey: ["documents"] });
              setCreating(false);
              open(String(r.id));
            }}
            onCancel={() => setCreating(false)}
          />
          <p className="small muted">Personen kan være én uden for husstanden. Vælg "+ Ny person…" for at oprette fx en ven eller et familiemedlem.</p>
        </Modal>
      )}
    </div>
  );
}
