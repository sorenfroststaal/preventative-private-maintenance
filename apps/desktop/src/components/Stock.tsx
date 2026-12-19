import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Minus, Plus, ShoppingCart } from "lucide-react";
import { adjustStock, checkStock, formatQuantity, setStockCount, setStockStatus, stockList, stockMovementsFor, type Row, type StockRow } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useHide } from "../app/privacy";
import { RefSelect } from "./EntityForm";
import { Cells, useColumnTable, type ColumnDef } from "./ColumnMenu";
import { DetailPanel } from "./DetailPanel";
import { QueryRow } from "./QueryState";
import { rowProps, SearchBox } from "./ui";
import { formatDate } from "../lib/format";

/** "2,5" → 2.5; null for text that is not a positive number. */
export function parseAmount(text: string): number | null {
  const n = Number(text.trim().replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Adjust a consumable's count up or down with a note, optionally "brugt på" another item or component
 * (schemaVersion 31). Each adjustment goes to Historik on the consumable and on the item it was used on.
 */
export function StockAdjuster({ item, compact, onDone }: { item: Row; compact?: boolean; onDone?(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const [amount, setAmount] = useState("1");
  const [note, setNote] = useState("");
  const [usedOn, setUsedOn] = useState("");
  const [count, setCount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = String(item.id);
  const unit = (item.unit as string | null) ?? null;

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setNote("");
      setUsedOn("");
      setCount("");
      await qc.invalidateQueries({ queryKey: ["item"] });
      await qc.invalidateQueries({ queryKey: ["history"] });
      await qc.invalidateQueries({ queryKey: ["stock"] });
      onDone?.();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const adjust = (sign: 1 | -1) => {
    const n = parseAmount(amount);
    if (n === null) return setError("Skriv et antal større end 0, fx 1 eller 2,5");
    void run(() => adjustStock(session.ctx(), id, { delta: sign * n, note, usedOnItemId: sign < 0 ? usedOn || null : null }));
  };
  const ro = session.archive.readOnly;
  return (
    <div className="stock-adjuster">
      <p className="stock-now">
        På lager: <strong>{formatQuantity(item.quantity as number, unit)}</strong>
      </p>
      <div className="row stock-row">
        <button type="button" className="icon-button" aria-label={`Træk fra ${String(item.name)}`} title="Brugt eller fjernet" disabled={busy || ro} onClick={() => adjust(-1)}>
          <Minus size={16} aria-hidden="true" />
        </button>
        <input aria-label="Antal at rette med" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ width: "6rem" }} />
        <span className="muted">{unit?.trim() || "stk."}</span>
        <button type="button" className="icon-button" aria-label={`Læg til ${String(item.name)}`} title="Købt eller fundet" disabled={busy || ro} onClick={() => adjust(1)}>
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>
      <label htmlFor={`stock-note-${id}`}>Note til rettelsen</label>
      <input id={`stock-note-${id}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Fx brugt til ophæng af hylde" />
      {!compact && (
        <>
          <label htmlFor={`stock-used-${id}`}>Brugt på (valgfri, ved træk fra)</label>
          <RefSelect id={`stock-used-${id}`} type="item" labelCol="name" value={usedOn} onChange={setUsedOn} allowCreate={false} />
          <div className="small muted">Vises også i historikken på den genstand eller komponent, varen blev brugt på.</div>
          <label htmlFor={`stock-count-${id}`}>Optalt antal</label>
          <div className="row tight">
            <input id={`stock-count-${id}`} inputMode="decimal" value={count} onChange={(e) => setCount(e.target.value)} placeholder="Fx 12" style={{ width: "6rem" }} />
            <button
              type="button"
              disabled={busy || ro || count.trim() === ""}
              onClick={() => {
                const n = Number(count.trim().replace(",", "."));
                if (!Number.isFinite(n) || n < 0) return setError("Skriv det optalte antal, fx 12");
                void run(() => setStockCount(session.ctx(), id, n, note || "Optalt"));
              }}
            >
              Ret til optalt
            </button>
          </div>
        </>
      )}
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** The Lager tab on a consumable: adjust and see the last adjustments. */
export function StockTab({ item }: { item: Row }) {
  const { archive } = useSession();
  const moves = useQuery({ queryKey: ["stock", "moves", item.id], queryFn: () => stockMovementsFor(archive.db, String(item.id)) });
  return (
    <div>
      <StockAdjuster item={item} />
      <h4>Rettelser</h4>
      {(moves.data ?? []).length === 0 && <p className="muted small">Ingen rettelser endnu.</p>}
      <ul className="plain">
        {(moves.data ?? []).map((m) => (
          <li key={m.id} className="line">
            <span>
              {formatDate(m.movement_date)} ·{" "}
              {m.item_id === item.id
                ? `${m.delta > 0 ? "+" : "−"}${formatQuantity(Math.abs(m.delta), m.unit)}${m.used_on ? ` brugt på ${m.used_on}` : ""}`
                : `Brugt ${formatQuantity(Math.abs(m.delta), m.unit)} ${m.item}`}
              {m.note ? <span className="muted"> – {m.note}</span> : null}
            </span>
            <span className="muted small">{m.user ?? ""}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const STATUS_LABEL: Record<string, string> = { in_stock: "På lager", used: "Brugt", to_buy: "Skal købes" };

/**
 * Lagerstatus under Bolig og inventar (ønske 14.12.2026): consumables (or all items) with count, room and
 * storage; filter in every column, − / + / ✓ (checked off in a count) and "Skal købes" on each row, and
 * the adjuster with note and "Brugt på" in the detail panel.
 */
export function StockStatus() {
  const session = useSession();
  const { archive } = session;
  const qc = useQueryClient();
  const hide = useHide();
  const [show, setShow] = useState<"consumables" | "preparedness" | "all">("consumables");
  const all = show === "all";
  const [q, setQ] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = useQuery({ queryKey: ["item", "stock", show], queryFn: async () => hide("item", await stockList(archive.db, { all, preparedness: show === "preparedness" })) });
  const today = session.env.clock.today();
  const columns: ColumnDef<StockRow>[] = [
    { key: "name", label: "Navn", text: (r) => r.name },
    { key: "room", label: "Placering", text: (r) => r.room ?? "" },
    { key: "storage", label: "Opbevaring", text: (r) => r.storage ?? "" },
    { key: "quantity", label: "Antal", type: "number", text: (r) => formatQuantity(r.quantity, r.unit), value: (r) => r.quantity },
    { key: "status", label: "Status", text: (r) => (r.stock_status ? (STATUS_LABEL[r.stock_status] ?? "") : "") },
    { key: "expiry", label: "Holdbar til", type: "date", text: (r) => (r.expiry_date ? formatDate(r.expiry_date) : ""), value: (r) => r.expiry_date },
    { key: "checked", label: "Tjekket", type: "date", text: (r) => (r.stock_checked_date ? formatDate(r.stock_checked_date) : ""), value: (r) => r.stock_checked_date },
  ];
  const table = useColumnTable(
    (list.data ?? []).filter((r) => !q || [r.name, r.parent, r.place].some((v) => v?.toLowerCase().includes(q.toLowerCase()))),
    columns,
    { id: "stock_status" },
  );
  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ["item"] });
      await qc.invalidateQueries({ queryKey: ["history"] });
      await qc.invalidateQueries({ queryKey: ["stock"] });
    } catch (e) {
      setError(errorText(e));
    }
  }
  const selected = (list.data ?? []).find((r) => r.id === selectedId) ?? null;
  const ro = archive.readOnly;
  return (
    <>
      <div className="row filters">
        <SearchBox value={q} onChange={setQ} placeholder="Søg i lageret" />
        <div className="segmented-control" role="group" aria-label="Hvad vises">
          <button aria-pressed={show === "consumables"} onClick={() => setShow("consumables")}>
            Kun forbrugsvarer
          </button>
          <button aria-pressed={show === "preparedness"} onClick={() => setShow("preparedness")}>
            Beredskab
          </button>
          <button aria-pressed={all} onClick={() => setShow("all")}>
            Alle genstande
          </button>
        </div>
        <span className="small muted">Filtrér på placering og opbevaring i kolonneoverskrifterne.</span>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="split">
        <table className="list">
          <thead>
            <tr>
              {table.heads()}
              <th className="stock-actions-col">Ret</th>
            </tr>
          </thead>
          <tbody>
            <QueryRow query={list} what="Lageret" span={table.span + 1} />
            {table.rows.map((r) => (
              <tr key={r.id} {...rowProps(r.id === selectedId, () => setSelectedId(r.id))} className={r.id === selectedId ? "selected" : ""}>
                <Cells table={table}>
                  <td>
                    {r.name}
                    {r.parent ? <span className="small muted"> · del af {r.parent}</span> : null}
                  </td>
                  <td>{r.room ?? <span className="muted">–</span>}</td>
                  <td>{r.storage ?? <span className="muted">–</span>}</td>
                  <td className="num">{formatQuantity(r.quantity, r.unit)}</td>
                  <td>{r.stock_status ? STATUS_LABEL[r.stock_status] : <span className="muted">–</span>}</td>
                  <td className={r.expiry_date && r.expiry_date < today ? "error" : undefined}>{r.expiry_date ? formatDate(r.expiry_date) : <span className="muted">–</span>}</td>
                  <td>{r.stock_checked_date ? formatDate(r.stock_checked_date) : <span className="muted">–</span>}</td>
                </Cells>
                <td className="stock-actions" onClick={(e) => e.stopPropagation()}>
                  <button type="button" className="icon-button" aria-label={`Træk 1 fra ${r.name}`} title="1 brugt" disabled={ro || r.quantity < 1} onClick={() => act(() => adjustStock(session.ctx(), r.id, { delta: -1 }))}>
                    <Minus size={15} aria-hidden="true" />
                  </button>
                  <button type="button" className="icon-button" aria-label={`Læg 1 til ${r.name}`} title="1 mere" disabled={ro} onClick={() => act(() => adjustStock(session.ctx(), r.id, { delta: 1 }))}>
                    <Plus size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={`icon-button${r.stock_checked_date === today ? " on" : ""}`}
                    aria-pressed={r.stock_checked_date === today}
                    aria-label={`Tjek ${r.name} af`}
                    title={r.stock_checked_date === today ? "Tjekket i dag – klik for at fjerne" : "Tjek af: antallet passer"}
                    disabled={ro}
                    onClick={() => act(() => checkStock(session.ctx(), r.id, r.stock_checked_date !== today))}
                  >
                    <Check size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={`icon-button${r.stock_status === "to_buy" ? " on" : ""}`}
                    aria-pressed={r.stock_status === "to_buy"}
                    aria-label={`${r.name} skal købes`}
                    title={r.stock_status === "to_buy" ? "Skal købes – klik når den er købt" : "Skal købes"}
                    disabled={ro}
                    onClick={() => act(() => setStockStatus(session.ctx(), r.id, r.stock_status === "to_buy" ? "in_stock" : "to_buy"))}
                  >
                    <ShoppingCart size={15} aria-hidden="true" />
                  </button>
                </td>
              </tr>
            ))}
            {list.data && table.rows.length === 0 && (
              <tr>
                <td colSpan={table.span + 1} className="muted">
                  {all ? "Ingen genstande passer." : show === "preparedness" ? "Ingen beredskabsvarer endnu. Vælg en kategori under Beredskab på en genstand." : "Ingen forbrugsvarer endnu. Sæt flueben ved Forbrugsvare på en genstand eller komponent."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {selected && (
          <DetailPanel title={selected.name} label="Lagervare" onClose={() => setSelectedId(null)}>
            {selected.place && <p className="muted small">{selected.place}</p>}
            <StockAdjuster key={selected.id} item={{ ...selected, id: selected.id }} />
          </DetailPanel>
        )}
      </div>
    </>
  );
}
