import { useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { archiveEntities, type EntityType } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { askConfirm } from "./Confirm";

/** The modifier keys of a click that chooses rows. */
export type ChooseKeys = { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean };

/**
 * The chosen rows after a click on `id`, like a file manager:
 * - Shift-click chooses the range from the anchor to `id` (in the order shown) and nothing else, so a
 *   row chosen earlier on its own does not stay chosen; a second Shift-click moves the end of the range.
 * - Ctrl/Cmd+Shift-click adds the range to what is already chosen.
 * - A click without Shift (on a checkbox, or Ctrl/Cmd-click on a row) toggles `id` alone.
 */
export function nextChosen(cur: ReadonlySet<string>, order: readonly string[], anchor: string | null, id: string, keys: ChooseKeys): Set<string> {
  if (keys.shiftKey && anchor && order.includes(anchor) && order.includes(id)) {
    const [a, b] = [order.indexOf(anchor), order.indexOf(id)].sort((x, y) => x - y);
    const next = keys.ctrlKey || keys.metaKey ? new Set(cur) : new Set<string>();
    for (const r of order.slice(a!, b! + 1)) next.add(r);
    return next;
  }
  const next = new Set(cur);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

const INTERACTIVE = "input, select, textarea, button, a, label, [role='button']";

/**
 * Choosing several rows in a table, the same way in every table (review 16): a checkbox in front of
 * each row and one in the header for all shown rows, Shift-click on a checkbox (or on the row) chooses
 * a range, Ctrl/Cmd-click on the row toggles it. Only rows still shown count as chosen, so a filter
 * never acts on rows the user cannot see.
 */
export function useRowSelection(shown: { id: string; name: string }[]) {
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const order = shown.map((r) => r.id);
  const ids = order.filter((id) => chosen.has(id));
  const allChosen = order.length > 0 && ids.length === order.length;

  const toggle = (id: string, keys: ChooseKeys) => {
    setChosen((cur) => nextChosen(cur, order, anchor, id, keys));
    if (!keys.shiftKey || !anchor || !order.includes(anchor)) setAnchor(id);
  };
  const clear = () => {
    setChosen(new Set());
    setAnchor(null);
  };

  return {
    /** The chosen ids among the rows shown, in the order shown. */
    ids,
    clear,
    toggle,
    isChosen: (id: string) => chosen.has(id),
    /** The header cell with "Vælg alle viste". */
    head: () => (
      <th className="check-col" key="__check">
        <input
          type="checkbox"
          aria-label="Vælg alle viste"
          checked={allChosen}
          onChange={(e) => {
            setChosen(e.target.checked ? new Set(order) : new Set());
            setAnchor(null);
          }}
        />
      </th>
    ),
    /** A row's first cell; a click on it does not open the row. */
    cell: (id: string, name: string) => (
      <td className="check-col" key="__check" onClick={(e) => e.stopPropagation()}>
        <input
          type="checkbox"
          aria-label={`Vælg ${name}`}
          checked={chosen.has(id)}
          onChange={() => undefined}
          onClick={(e) => toggle(id, e)}
          onKeyDown={(e) => e.stopPropagation()}
        />
      </td>
    ),
    /**
     * Props for a row whose plain click does something else (or nothing): Shift-click and
     * Ctrl/Cmd-click on the row, outside its own fields and buttons, choose rows as on the checkbox.
     */
    rowChoose: (id: string) => ({
      onMouseDown: (e: ReactMouseEvent) => {
        if (e.shiftKey && !(e.target as HTMLElement).closest?.(INTERACTIVE)) e.preventDefault();
      },
      onClickCapture: (e: ReactMouseEvent) => {
        if (!(e.shiftKey || e.ctrlKey || e.metaKey) || (e.target as HTMLElement).closest?.(INTERACTIVE)) return;
        e.preventDefault();
        e.stopPropagation();
        toggle(id, e);
      },
    }),
    /** The row class: "chosen" when its checkbox is ticked. */
    rowClass: (id: string, selected: boolean) => [selected ? "selected" : "", chosen.has(id) ? "chosen" : ""].filter(Boolean).join(" "),
  };
}

/** The bar shown while rows are chosen: "<n> valgt", the table's actions and "Ryd valg". */
export function SelectionBar({ count, noun, onClear, children }: { count: number; noun: string; onClear(): void; children?: ReactNode }) {
  if (count === 0) return null;
  return (
    <div className="bulk-bar" role="toolbar" aria-label={`Handlinger for valgte ${noun}`}>
      <strong>{count} valgt</strong>
      {children}
      <button type="button" className="link" onClick={onClear}>
        Ryd valg
      </button>
    </div>
  );
}

/** "Arkivér…" for the chosen rows, after the shared confirmation; Ctrl+Z brings them back. */
export function ArchiveChosen({ type, ids, one, many, onDone }: { type: EntityType; ids: string[]; one: string; many: string; onDone(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const what = ids.length === 1 ? `1 ${one}` : `${ids.length} ${many}`;
  const m = useMutation({
    mutationFn: () => archiveEntities(session.ctx(), type, ids),
    onSuccess: async () => {
      await qc.invalidateQueries();
      toast(`${what} er arkiveret`);
      onDone();
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  return (
    <button
      type="button"
      disabled={session.archive.readOnly || m.isPending || ids.length === 0}
      onClick={async () => {
        const ok = await askConfirm({ title: `Arkivér ${what}?`, message: "De forsvinder fra listen, men data bevares og kan findes i eksporten.", confirmLabel: "Arkivér" });
        if (ok) m.mutate();
      }}
    >
      Arkivér…
    </button>
  );
}
