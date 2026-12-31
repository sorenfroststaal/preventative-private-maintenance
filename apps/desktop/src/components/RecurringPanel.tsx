import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { linkPayments, paymentCandidates, personLinks, recurringPayments, setPersonLinks, unlinkPayment, type PaymentRow, type Row } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useHide } from "../app/privacy";
import { useToast } from "../layout/Shell";
import { fieldsFor, type FieldDef } from "../lib/entityFields";
import { formatDate, formatMoney } from "../lib/format";
import { useDebounced } from "../lib/lazyRender";
import { ArchiveButton } from "./ArchiveButton";
import { DetailPanel } from "./DetailPanel";
import { DocumentsTab } from "./DetailTabs";
import { EntityForm } from "./EntityForm";
import { PersonPicker } from "./PersonPicker";
import { Empty, Modal, SearchBox, Tabs } from "./ui";

const SUBSCRIPTION_KEYS = ["subscription_type", "subscription_plan", "subscription_url", "trial_until"];

/** The same fields with the subscription's own right after the name; a new subscription must have a type. */
function subscriptionFields(isNew: boolean): FieldDef[] {
  const all = fieldsFor("recurring_expense");
  const own = all.filter((f) => SUBSCRIPTION_KEYS.includes(f.key)).map((f) => (f.key === "subscription_type" ? { ...f, required: isNew, help: isNew ? "Typerne rettes under Lister." : f.help } : f));
  const rest = all.filter((f) => !SUBSCRIPTION_KEYS.includes(f.key));
  return [...rest.slice(0, 1), ...own, ...rest.slice(1)];
}

/** The form of a fixed expense with the persons it belongs to (migration 0010): in a dialog when new, in the detail panel when it exists. */
function RecurringForm({ row, subscription, onClose, onSaved }: { row: Row | null; subscription?: boolean; onClose(): void; onSaved?(row: Row): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const links = useQuery({
    queryKey: ["person_link", "recurring_expense"],
    queryFn: () => personLinks(session.archive.db, "recurring_expense"),
  });
  const [people, setPeople] = useState<string[] | null>(null);
  const current = people ?? (row ? (links.data?.get(String(row.id)) ?? []).map((p) => p.id) : []);
  return (
    <EntityForm
      type="recurring_expense"
      row={row}
      fields={subscription ? subscriptionFields(!row) : undefined}
      defaults={{ amount_variable: 0, period: "month" }}
      renderAfter={(key) => (key === "end_date" ? <PersonPicker label="Personer, udgiften hører til" value={current} onChange={setPeople} /> : null)}
      onSaved={async (saved) => {
        if (people !== null) await setPersonLinks(session.ctx(), "recurring_expense", String(saved.id), people);
        await qc.invalidateQueries({ queryKey: ["person_link"] });
        await qc.invalidateQueries({ queryKey: ["recurring_expense"] });
        if (onSaved) onSaved(saved);
        else onClose();
      }}
      onCancel={onClose}
    />
  );
}

export function RecurringDialog({ onClose, subscription, onSaved }: { onClose(): void; subscription?: boolean; onSaved?(row: Row): void }) {
  return (
    <Modal title={subscription ? "Nyt abonnement" : "Ny fast udgift"} onClose={onClose} wide>
      <RecurringForm row={null} subscription={subscription} onClose={onClose} onSaved={onSaved} />
    </Modal>
  );
}

/** A fixed expense or subscription: its details, the transactions that pay it, and its documents. */
export function RecurringPanel({ row, onClose, subscription }: { row: Row; onClose(): void; subscription?: boolean }) {
  const id = String(row.id);
  return (
    <DetailPanel
      title={String(row.name)}
      label={subscription ? "Abonnement" : "Fast udgift"}
      onClose={onClose}
      wide
      actions={<ArchiveButton type="recurring_expense" id={id} label={subscription ? "Abonnementet" : "Den faste udgift"} onDone={onClose} />}
    >
      <Tabs
        tabs={[
          { id: "info", label: "Oplysninger", content: () => <RecurringForm row={row} subscription={subscription} onClose={onClose} /> },
          { id: "tx", label: "Posteringer", content: () => <PaymentsTab recurringId={id} name={String(row.name)} /> },
          { id: "docs", label: "Bilag", content: () => <DocumentsTab targetType="recurring_expense" targetId={id} /> },
        ]}
      />
    </DetailPanel>
  );
}

/** The transactions linked to the expense, those that look like it, and a search among all other expenses. */
function PaymentsTab({ recurringId, name }: { recurringId: string; name: string }) {
  const session = useSession();
  const db = session.archive.db;
  const ro = session.archive.readOnly;
  const qc = useQueryClient();
  const toast = useToast();
  const hide = useHide();
  const [text, setText] = useState("");
  const search = useDebounced(text, 250);
  const linked = useQuery({ queryKey: ["recurring_expense", "payments", recurringId], queryFn: async () => hide("bank_transaction", await recurringPayments(db, recurringId)) });
  const found = useQuery({
    queryKey: ["recurring_expense", "payment-candidates", recurringId, search],
    queryFn: async () => hide("bank_transaction", await paymentCandidates(db, recurringId, { text: search })),
  });
  const run = useMutation({
    mutationFn: (f: () => Promise<unknown>) => f(),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["recurring_expense"] });
      await qc.invalidateQueries({ queryKey: ["bank_transaction"] });
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  const rows = linked.data ?? [];
  const cands = found.data ?? [];
  const total = rows.reduce((a, r) => a - r.amount_minor, 0);
  const line = (r: PaymentRow, action: { label: string; aria: string; run(): Promise<unknown> }) => (
    <tr key={r.id}>
      <td>{formatDate(r.booking_date)}</td>
      <td>
        {r.text}
        {r.category_name && <div className="small muted">{r.category_name}</div>}
      </td>
      <td className="num">{formatMoney(r.amount_minor)}</td>
      <td>
        <button className="link" disabled={ro || run.isPending} aria-label={action.aria} onClick={() => run.mutate(action.run)}>
          {action.label}
        </button>
      </td>
    </tr>
  );
  const head = (
    <thead>
      <tr>
        <th>Dato</th>
        <th>Tekst</th>
        <th className="num">Beløb</th>
        <th>
          <span className="sr-only">Handlinger</span>
        </th>
      </tr>
    </thead>
  );
  return (
    <div>
      <h3>Koblede posteringer</h3>
      {linked.data && rows.length === 0 && <Empty>Ingen posteringer er koblet til {name} endnu.</Empty>}
      {rows.length > 0 && (
        <table className="list" aria-label="Koblede posteringer">
          {head}
          <tbody>
            {rows.map((r) => line(r, { label: "Fjern", aria: `Fjern koblingen til ${r.text} ${formatDate(r.booking_date)}`, run: () => unlinkPayment(session.ctx(), recurringId, r.id) }))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={2}>Betalt i alt ({rows.length})</td>
              <td className="num">
                <strong>{formatMoney(total)}</strong>
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      )}
      <h3>Kobl flere</h3>
      <div className="row">
        <SearchBox value={text} onChange={setText} placeholder="Søg i alle udgifter" />
        {cands.length > 1 && !search && !text && (
          <button disabled={ro || run.isPending} onClick={() => run.mutate(() => linkPayments(session.ctx(), recurringId, cands.map((c) => c.id)))}>
            Kobl alle {cands.length}
          </button>
        )}
      </div>
      {found.data && cands.length === 0 && (
        <Empty>{search ? "Ingen udgifter passer til søgningen." : "Ingen andre posteringer ligner den her. Søg efter teksten på kontoudtoget for at finde dem."}</Empty>
      )}
      {cands.length > 0 && (
        <table className="list" aria-label="Posteringer, der kan kobles">
          {head}
          <tbody>
            {cands.map((r) => line(r, { label: "Kobl", aria: `Kobl ${r.text} ${formatDate(r.booking_date)}`, run: () => linkPayments(session.ctx(), recurringId, [r.id]) }))}
          </tbody>
        </table>
      )}
    </div>
  );
}
