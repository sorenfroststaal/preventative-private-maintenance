import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Minus, Plus } from "lucide-react";
import { adjustStock, formatQuantity, setStockCount, stockMovementsFor, type Row } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { RefSelect } from "./EntityForm";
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
