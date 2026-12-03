import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Gift } from "lucide-react";
import { deleteRow, giftSummary, listGifts, type GiftRow } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { Modal, rowProps } from "./ui";
import { Cells, useColumnTable, type ColumnDef } from "./ColumnMenu";
import { EmptyState, StatusBadge, TextIconButton } from "./visual";
import { EntityForm, RefSelect } from "./EntityForm";
import { formatDate, formatMoney } from "../lib/format";

type GiftSummaryRow = Awaited<ReturnType<typeof giftSummary>>[number];

/** Columns of the gift list and the per-person summary, with the shared sort and filter menu (Excel-style). */
const GIFT_COLUMNS: ColumnDef<GiftRow>[] = [
  { key: "date", label: "Dato", type: "date", text: (g) => formatDate(g.gift_date), value: (g) => g.gift_date },
  { key: "title", label: "Gave", text: (g) => g.title },
  { key: "person", label: "Til / fra", text: (g) => `${g.direction === "given" ? "Til" : "Fra"} ${g.person}` },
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

/** Bolig og inventar → Gaver: gifts given to and received from people, also outside the household (migration 0011). */
export function GiftsTab() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [direction, setDirection] = useState<"" | "given" | "received">("");
  const [personId, setPersonId] = useState("");
  const [year, setYear] = useState("");
  const db = session.archive.db;
  const all = useQuery({ queryKey: ["gift", "list"], queryFn: () => listGifts(db) });
  const summary = useQuery({ queryKey: ["gift", "summary", year], queryFn: () => giftSummary(db, { year: year ? Number(year) : undefined }) });
  const years = [...new Set((all.data ?? []).map((g) => g.gift_date.slice(0, 4)))].sort().reverse();
  const table = useColumnTable(
    (all.data ?? []).filter((g) => (!direction || g.direction === direction) && (!personId || g.person_id === personId) && (!year || g.gift_date.startsWith(year))),
    GIFT_COLUMNS,
    { id: "gifts" },
  );
  const shown = table.rows;
  const perPerson = useColumnTable(summary.data ?? [], SUMMARY_COLUMNS, { id: "gifts_per_person" });
  const selectedId = params.get("gave");
  const selected = (all.data ?? []).find((g) => g.id === selectedId) ?? null;
  const ro = session.archive.readOnly;
  const remove = useMutation({
    mutationFn: (g: GiftRow) => deleteRow(session.ctx(), "gift", g.id),
    onSuccess: async (_, g) => {
      toast(`Gaven "${g.title}" er slettet`);
      setConfirmDelete(false);
      setParams({ tab: "gifts" });
      await qc.invalidateQueries({ queryKey: ["gift"] });
      await qc.invalidateQueries({ queryKey: ["calendar"] });
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  const open = (id: string) => {
    setConfirmDelete(false);
    setParams({ tab: "gifts", gave: id });
  };
  return (
    <div>
      <div className="row filters">
        <TextIconButton icon={Gift} className="primary" onClick={() => setCreating(true)} disabled={ro}>
          Registrér gave
        </TextIconButton>
        <select value={direction} onChange={(e) => setDirection(e.target.value as typeof direction)} aria-label="Givet eller fået">
          <option value="">Givet og fået</option>
          <option value="given">Givet</option>
          <option value="received">Fået</option>
        </select>
        <RefSelect type="person" labelCol="name" value={personId} onChange={setPersonId} emptyLabel="Alle personer" allowCreate={false} />
        <select value={year} onChange={(e) => setYear(e.target.value)} aria-label="År">
          <option value="">Alle år</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>
      {all.isError && <p className="error">Gaverne kunne ikke hentes: {errorText(all.error)}</p>}
      {all.data?.length === 0 ? (
        <EmptyState
          module="home"
          text="Husk hvad du har givet familie og venner, og hvad du har fået, så du ikke giver det samme to gange."
          action="Registrér din første gave"
          onAction={() => setCreating(true)}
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
                {shown.map((g) => (
                  <tr key={g.id} {...rowProps(g.id === selectedId, () => open(g.id))}>
                    <Cells table={table}>
                      <td>{formatDate(g.gift_date)}</td>
                      <td>{g.title}</td>
                      <td>
                        <StatusBadge kind={g.direction === "given" ? "today" : "done"}>{g.direction === "given" ? "Til" : "Fra"}</StatusBadge> {g.person}
                      </td>
                      <td>{g.occasion ?? "–"}</td>
                      <td className="num">{g.amount_minor != null ? formatMoney(g.amount_minor) : "–"}</td>
                    </Cells>
                  </tr>
                ))}
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={table.span} className="muted">
                      Ingen gaver passer til filtrene.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {(summary.data ?? []).length > 0 && (
              <div className="panel">
                <h3>Pr. person{year ? ` i ${year}` : ""}</h3>
                <table className="list">
                  <thead>
                    <tr>
                      {perPerson.heads()}
                    </tr>
                  </thead>
                  <tbody>
                    {perPerson.rows.map((s) => (
                      <tr key={s.person_id} {...rowProps(s.person_id === personId, () => setPersonId(s.person_id === personId ? "" : s.person_id))}>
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
            <aside className="detail" aria-label="Gave" key={selected.id}>
              <h2>{selected.title}</h2>
              <EntityForm type="gift" row={selected} invalidate={[["gift"], ["calendar"]]} />
              {!ro &&
                (confirmDelete ? (
                  <p className="row">
                    <span>Slet gaven for altid?</span>
                    <button className="danger" onClick={() => remove.mutate(selected)} disabled={remove.isPending}>
                      Ja, slet
                    </button>
                    <button onClick={() => setConfirmDelete(false)}>Fortryd</button>
                  </p>
                ) : (
                  <button className="link danger" onClick={() => setConfirmDelete(true)}>
                    Slet gave
                  </button>
                ))}
            </aside>
          )}
        </div>
      )}
      {creating && (
        <Modal title="Registrér gave" onClose={() => setCreating(false)} wide>
          <EntityForm
            type="gift"
            defaults={{ direction: "given", gift_date: session.env.clock.today() }}
            invalidate={[["gift"], ["calendar"]]}
            submitLabel="Gem gave"
            onSaved={(r) => {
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
