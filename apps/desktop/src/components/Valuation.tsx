import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { FALLBACK_LIFE_YEARS, hiddenFor, inventoryValuation, type DeadlineStatus, type ValuedItem } from "@ppm/core";
import { useSession } from "../app/session";
import { formatDate, formatMoney } from "../lib/format";
import { Cells, useColumnTable, type ColumnDef } from "./ColumnMenu";
import { TableToolbar } from "./TableToolbar";
import { QueryRow } from "./QueryState";
import { includesText, rowProps } from "./ui";
import { StatusBadge } from "./visual";
import { ReportDialog } from "../pages/Insurance";

const STATUS_TEXT: Record<DeadlineStatus, string> = { none: "", active: "Gælder", soon: "Udløber snart", expired: "Udløbet" };

function Deadline({ until, status }: { until: string | null; status: DeadlineStatus }) {
  if (!until) return <span className="muted small">–</span>;
  return (
    <>
      {formatDate(until)}
      {status === "soon" && (
        <div>
          <StatusBadge kind="today">Udløber snart</StatusBadge>
        </div>
      )}
      {status === "expired" && <div className="small muted">Udløbet</div>}
    </>
  );
}

/**
 * Bolig og inventar › Værdi og garantier (ønske 19.12.2026): every item with purchase price, value now
 * (written down over its life) and warranty and complaint period, with totals and the insurance report.
 */
export function ValuationTab() {
  const session = useSession();
  const navigate = useNavigate();
  const today = session.env.clock.today();
  const [text, setText] = useState("");
  const [report, setReport] = useState(false);
  const q = useQuery({
    queryKey: ["item", "valuation", today, session.user.id],
    queryFn: async () => inventoryValuation(session.archive.db, { today, hidden: await hiddenFor(session.archive.db, session.user.id, today) }),
  });
  const all = q.data?.items ?? [];
  const filtered = all.filter((i) => includesText(i as unknown as Record<string, unknown>, ["name", "category", "location_name", "parent_name"], text));
  const columns: ColumnDef<ValuedItem>[] = [
    { key: "name", label: "Genstand", text: (i) => i.name },
    { key: "category", label: "Kategori", text: (i) => i.category ?? "" },
    { key: "bought", label: "Købt", type: "date", text: (i) => formatDate(i.purchase_date), value: (i) => i.purchase_date },
    { key: "price", label: "Købspris", type: "number", num: true, descFirst: true, text: (i) => (i.value ? formatMoney(i.value.purchase_minor) : ""), value: (i) => i.value?.purchase_minor ?? null },
    { key: "life", label: "Levetid", type: "number", num: true, text: (i) => (i.value ? lifeText(i) : ""), value: (i) => i.value?.life_years ?? null },
    { key: "now", label: "Værdi nu (skøn)", type: "number", num: true, descFirst: true, text: (i) => (i.value ? formatMoney(i.value.current_minor) : ""), value: (i) => i.value?.current_minor ?? null },
    { key: "warranty", label: "Garanti", type: "date", text: (i) => formatDate(i.warranty_until), value: (i) => i.warranty_until, group: (i) => STATUS_TEXT[i.warranty_status] },
    { key: "complaint", label: "Reklamationsret", type: "date", text: (i) => formatDate(i.complaint_until), value: (i) => i.complaint_until, group: (i) => STATUS_TEXT[i.complaint_status] },
  ];
  const table = useColumnTable(filtered, columns, { id: "valuation", sort: { key: "name", dir: 1 } });
  const rows = table.rows;
  const shownPurchase = rows.reduce((a, i) => a + (i.value?.purchase_minor ?? 0), 0);
  const shownNow = rows.reduce((a, i) => a + (i.value?.current_minor ?? 0), 0);
  const d = q.data;
  return (
    <div>
      {d && (d.warranty_soon > 0 || d.complaint_soon > 0) && (
        <p className="warning" role="status">
          {[d.warranty_soon ? `${d.warranty_soon} garanti${d.warranty_soon === 1 ? "" : "er"}` : null, d.complaint_soon ? `${d.complaint_soon} reklamationsret${d.complaint_soon === 1 ? "" : "ter"}` : null]
            .filter(Boolean)
            .join(" og ")}{" "}
          udløber inden for 60 dage. Tjek, om der er fejl, du skal nå at melde.
        </p>
      )}
      <TableToolbar
        search={text}
        onSearch={setText}
        placeholder="Søg i genstande"
        table={table}
        total={all.length}
        shown={rows.length}
        noun="genstande"
        actions={<button onClick={() => setReport(true)}>Forsikringsrapport…</button>}
      />
      <table className="list" aria-label="Værdi og garantier">
        <thead>
          <tr>{table.heads()}</tr>
        </thead>
        <tbody>
          <QueryRow query={q} what="Genstandene" span={table.span} />
          {rows.map((i) => (
            <tr key={i.id} {...rowProps(false, () => navigate(`/bolig?tab=items&id=${i.id}`))}>
              <Cells table={table}>
                <td>
                  {i.name}
                  {i.parent_name || i.location_name ? <div className="small muted">{i.parent_name ? `Del af ${i.parent_name}` : i.location_name}</div> : null}
                </td>
                <td>{i.category ?? ""}</td>
                <td>{formatDate(i.purchase_date)}</td>
                <td className="num">{i.value ? formatMoney(i.value.purchase_minor) : <span className="muted small">–</span>}</td>
                <td className="num" title={i.value ? lifeTitle(i) : undefined}>
                  {i.value ? lifeText(i) : ""}
                </td>
                <td className="num">{i.value ? formatMoney(i.value.current_minor) : ""}</td>
                <td>
                  <Deadline until={i.warranty_until} status={i.warranty_status} />
                </td>
                <td>
                  <Deadline until={i.complaint_until} status={i.complaint_status} />
                </td>
              </Cells>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            {table.foot(table.filtering || text ? `I alt for de viste (${rows.length})` : `I alt (${d?.priced ?? 0} med købspris)`, {
              price: <strong>{formatMoney(shownPurchase)}</strong>,
              now: <strong>{formatMoney(shownNow)}</strong>,
            })}
          </tr>
        </tfoot>
      </table>
      <p className="small muted">
        <em>Værdi nu</em> er købsprisen afskrevet lige meget hvert år over genstandens levetid (standard for kategorien, ellers {FALLBACK_LIFE_YEARS} år). Ret levetiden på
        genstanden; 0 betyder, at den ikke afskrives. Det er et skøn over brugtværdien, ikke den pris, forsikringen erstatter med. Til en skadesanmeldelse giver{" "}
        <em>Forsikringsrapport…</em> en PDF med fotos, købspriser og kvitteringer.
      </p>
      {report && <ReportDialog onClose={() => setReport(false)} />}
    </div>
  );
}

const lifeText = (i: ValuedItem) => (i.value!.life_years === 0 ? "Afskrives ikke" : `${i.value!.life_years} år`);
const lifeTitle = (i: ValuedItem) =>
  i.value!.life_source === "item" ? "Sat på genstanden" : i.value!.life_source === "category" ? `Standard for ${i.category}` : "Standard for genstande uden kategori";
