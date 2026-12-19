/**
 * Lagerstatus on the phone (ønske 14.12.2026): consumables (or all items) with count and place, filter by
 * room and storage, − / + / ✓ on each row, and a sheet with note, amount, "Brugt på" and counted amount.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Minus, Plus, ShoppingCart } from "lucide-react";
import { api } from "./api";
import { useOptions } from "./forms";
import { Field, Header } from "./ui";

export interface StockRow {
  id: string;
  name: string;
  parent: string | null;
  quantity: number;
  unit: string | null;
  stock_status: "in_stock" | "used" | "to_buy" | null;
  stock_checked_date: string | null;
  expiry_date?: string | null;
  room: string | null;
  storage: string | null;
  place: string | null;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** "2,5 kg", "12 stk." */
export const qty = (n: number, unit: string | null) => `${Number.isInteger(n) ? n : String(n).replace(".", ",")} ${unit?.trim() || "stk."}`;
const amountOf = (text: string) => {
  const n = Number(text.trim().replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
};

export function StockList({ today, onOpen }: { today: string; onOpen(row: StockRow): void }) {
  const qc = useQueryClient();
  const [show, setShow] = useState<"consumables" | "preparedness" | "all">("consumables");
  const all = show === "all";
  const [room, setRoom] = useState("");
  const [q, setQ] = useState("");
  const list = useQuery({ queryKey: ["stock", show], queryFn: () => api<StockRow[]>(`/api/stock${all ? "?all=1" : show === "preparedness" ? "?preparedness=1" : ""}`) });
  const act = useMutation({
    mutationFn: ({ id, path, body }: { id: string; path: string; body: unknown }) => api(`/api/stock/${id}${path}`, { body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["stock"] }),
  });
  const rooms = [...new Set((list.data ?? []).map((r) => r.room).filter((r): r is string => !!r))].sort((a, b) => a.localeCompare(b, "da"));
  const shown = (list.data ?? []).filter(
    (r) => (!room || r.room === room) && (!q || [r.name, r.parent, r.place].some((v) => v?.toLowerCase().includes(q.toLowerCase()))),
  );
  return (
    <>
      <div className="segmented" role="group" aria-label="Hvad vises">
        <button type="button" aria-pressed={show === "consumables"} onClick={() => setShow("consumables")}>
          Forbrugsvarer
        </button>
        <button type="button" aria-pressed={show === "preparedness"} onClick={() => setShow("preparedness")}>
          Beredskab
        </button>
        <button type="button" aria-pressed={all} onClick={() => setShow("all")}>
          Alle ting
        </button>
      </div>
      <div className="stock-filters">
        <input className="search" type="search" placeholder="Søg i lageret" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Rum" value={room} onChange={(e) => setRoom(e.target.value)}>
          <option value="">Alle rum</option>
          {rooms.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </div>
      <ul className="card rows">
        {shown.map((r) => {
          const checked = r.stock_checked_date === today;
          return (
            <li key={r.id} className="stock-line">
              <button type="button" className="grow stock-name" onClick={() => onOpen(r)}>
                <div>
                  {r.name}
                  {r.stock_status === "to_buy" && <span className="tag warn"> skal købes</span>}
                </div>
                <div className="small muted">
                  {[r.storage ?? r.room, r.parent ? `del af ${r.parent}` : null, r.expiry_date ? `holdbar til ${r.expiry_date.split("-").reverse().join(".")}` : null].filter(Boolean).join(" · ")}
                </div>
              </button>
              <button type="button" className="round" aria-label={`Træk 1 fra ${r.name}`} disabled={act.isPending || r.quantity < 1} onClick={() => act.mutate({ id: r.id, path: "", body: { delta: -1 } })}>
                <Minus size={18} aria-hidden="true" />
              </button>
              <span className="stock-qty">{qty(r.quantity, r.unit)}</span>
              <button type="button" className="round" aria-label={`Læg 1 til ${r.name}`} disabled={act.isPending} onClick={() => act.mutate({ id: r.id, path: "", body: { delta: 1 } })}>
                <Plus size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`round${checked ? " on" : ""}`}
                aria-pressed={checked}
                aria-label={`Tjek ${r.name} af`}
                disabled={act.isPending}
                onClick={() => act.mutate({ id: r.id, path: "/check", body: { checked: !checked } })}
              >
                <Check size={18} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      {act.error && <p className="banner error">{errorText(act.error)}</p>}
      {list.error && <p className="banner error">{errorText(list.error)}</p>}
      {list.data && shown.length === 0 && (
        <p className="empty">{all || room || q ? "Intet passer til filtret." : "Ingen forbrugsvarer endnu. Sæt flueben ved Forbrugsvare på en ting."}</p>
      )}
    </>
  );
}

/** One stock item: adjust with a note and "Brugt på", set the counted amount, mark "skal købes". */
export function StockSheet({ row, onBack }: { row: StockRow; onBack(): void }) {
  const qc = useQueryClient();
  const opts = useOptions();
  const [amount, setAmount] = useState("1");
  const [note, setNote] = useState("");
  const [usedOn, setUsedOn] = useState("");
  const [count, setCount] = useState("");
  const [current, setCurrent] = useState(row);
  const send = useMutation({
    mutationFn: async ({ path, body }: { path: string; body: unknown }) => api<StockRow>(`/api/stock/${row.id}${path}`, { body }),
    onSuccess: async (r) => {
      if (r) setCurrent(r);
      setNote("");
      setCount("");
      setUsedOn("");
      await qc.invalidateQueries({ queryKey: ["stock"] });
    },
  });
  const adjust = (sign: 1 | -1) => {
    const n = amountOf(amount);
    if (n === null) return;
    send.mutate({ path: "", body: { delta: sign * n, note, used_on_item_id: sign < 0 ? usedOn || null : null } });
  };
  return (
    <>
      <Header title={row.name} onBack={onBack} />
      <div className="card form">
        {current.place && <p className="small muted">{current.place}</p>}
        <p className="stock-big">{qty(current.quantity, current.unit)}</p>
        <div className="stock-adjust">
          <button type="button" className="round big" aria-label="Træk fra" disabled={send.isPending} onClick={() => adjust(-1)}>
            <Minus size={22} aria-hidden="true" />
          </button>
          <input aria-label="Antal" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <button type="button" className="round big" aria-label="Læg til" disabled={send.isPending} onClick={() => adjust(1)}>
            <Plus size={22} aria-hidden="true" />
          </button>
        </div>
        <Field label="Note til rettelsen">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Fx brugt til hylden i garagen" />
        </Field>
        <Field label="Brugt på (valgfri)" hint="Kommer også i historikken på den ting, den blev brugt på.">
          <select value={usedOn} onChange={(e) => setUsedOn(e.target.value)}>
            <option value="">– ingen –</option>
            {(opts.data?.items ?? [])
              .filter((i) => i.id !== row.id)
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
          </select>
        </Field>
        <Field label="Optalt antal">
          <div className="row stock-sheet-count">
            <input inputMode="decimal" value={count} onChange={(e) => setCount(e.target.value)} placeholder="Fx 12" />
            <button type="button" className="pill" disabled={send.isPending || !count.trim()} onClick={() => send.mutate({ path: "/count", body: { count: Number(count.replace(",", ".")), note: note || "Optalt" } })}>
              Ret til
            </button>
          </div>
        </Field>
        <button
          type="button"
          className={`pill big-pill${current.stock_status === "to_buy" ? " on" : ""}`}
          aria-pressed={current.stock_status === "to_buy"}
          onClick={() => send.mutate({ path: "/status", body: { stock_status: current.stock_status === "to_buy" ? "in_stock" : "to_buy" } })}
        >
          <ShoppingCart size={18} aria-hidden="true" /> {current.stock_status === "to_buy" ? "Skal købes (tryk når købt)" : "Skal købes"}
        </button>
        {send.error && <p className="banner error">{errorText(send.error)}</p>}
      </div>
    </>
  );
}
