import { WorkOrderParts } from "../components/Components";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { addWorkOrderNote, changeWorkOrderStatus, createEntity, itemOptions, listEntities, updateEntity, workOrderEvents, workOrdersWithNames, type Row, type WorkOrderStatus } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { EntityForm, RefSelect } from "../components/EntityForm";
import { DocumentsTab } from "../components/DetailTabs";
import { Empty, includesText, Modal, rowProps, Tabs } from "../components/ui";
import { DetailPanel } from "../components/DetailPanel";
import { ArchiveButton } from "../components/ArchiveButton";
import { NoMatchRow, TableToolbar } from "../components/TableToolbar";
import { useColumnTable, type ColumnDef } from "../components/ColumnMenu";
import { CLAIM_STATUS, fieldsFor, optionLabel, WO_KIND, WO_STATUS } from "../lib/entityFields";
import { formatDate, formatDateTime, formatMoney } from "../lib/format";
import { useToast } from "../layout/Shell";
import { EmptyState, PageTitle, NewButton } from "../components/visual";
import { QueryRow } from "../components/QueryState";
import { CHOOSE_LABEL, NONE_LABEL } from "../lib/choices";
import { ArchiveChosen, SelectionBar, useRowSelection } from "../components/Selection";
import { useHide, useHideTargets } from "../app/privacy";

const TARGET_LABEL: Record<string, string> = { property: "Bolig", building_part: "Bygningsdel", item: "Genstand", vehicle: "Bil" };
const TARGET_LABEL_COL: Record<string, string> = { property: "name", building_part: "name", item: "name", vehicle: "name" };

const targetText = (w: Row) => (w.target_name ? `${TARGET_LABEL[String(w.target_type)]}: ${String(w.target_name)}` : null);
const statusOrder = (s: unknown) => WO_STATUS.findIndex(([k]) => k === s);

/** The work order list's columns, each with the shared sort and filter menu (Excel-style). */
const WO_COLUMNS: ColumnDef<Row>[] = [
  { key: "title", label: "Titel", text: (w) => String(w.title ?? "") },
  { key: "kind", label: "Type", text: (w) => (w.kind ? optionLabel(WO_KIND, w.kind) : "") },
  { key: "target", label: "Mål", text: (w) => targetText(w) ?? "" },
  { key: "component", label: "Komponent", text: (w) => String(w.component_name ?? "") },
  { key: "status", label: "Status", text: (w) => optionLabel(WO_STATUS, w.status), value: (w) => statusOrder(w.status) },
  { key: "reported", label: "Registreret", type: "date", text: (w) => formatDate(w.reported_date as string), value: (w) => String(w.reported_date ?? "") },
  { key: "cost", label: "Pris", type: "number", num: true, text: (w) => (w.cost_minor == null ? "" : formatMoney(w.cost_minor as number)), value: (w) => (w.cost_minor == null ? null : Number(w.cost_minor)) },
];

/** Work order list: free-text search plus sort and filters in every column header (spec 04). */
export function WorkOrders() {
  const { archive } = useSession();
  const hideTargets = useHideTargets();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const list = useQuery({
    queryKey: ["work_order", "list"],
    queryFn: async () => hideTargets(await workOrdersWithNames(archive.db), (w) => [w.target_type, w.target_id]),
  });
  const all = useMemo(() => list.data ?? [], [list.data]);
  const searched = useMemo(() => all.filter((w) => includesText(w, ["title", "description", "target_name", "contact_name"], q)), [all, q]);
  const table = useColumnTable(searched, WO_COLUMNS, { id: "work_orders", sort: { key: "reported", dir: -1 } });
  const rows = table.rows;
  const selectedId = params.get("id");
  const selected = list.data?.find((w) => w.id === selectedId);
  const choose = useRowSelection(rows.map((w) => ({ id: String(w.id), name: String(w.title) })));

  return (
    <section>
      <div className="page-header">
        <PageTitle module="maintenance" />
        <NewButton onClick={() => setCreating(true)} disabled={archive.readOnly}>
          Ny arbejdsordre
        </NewButton>
      </div>
      <TableToolbar search={q} onSearch={setQ} table={table} total={all.length} shown={rows.length} noun="arbejdsordrer" />
      <SelectionBar count={choose.ids.length} noun="arbejdsordrer" onClear={choose.clear}>
        <ArchiveChosen type="work_order" ids={choose.ids} one="arbejdsordre" many="arbejdsordrer" onDone={choose.clear} />
      </SelectionBar>
      <div className="split">
        <table className="list" aria-label="Arbejdsordrer">
          <thead>
            <tr>
              {choose.head()}
              {table.heads()}
            </tr>
          </thead>
          <tbody>
            <QueryRow query={list} what="Arbejdsordrerne" span={table.span + 1} />
            {rows.map((w) => (
              <tr key={String(w.id)} {...rowProps(w.id === selectedId, () => setParams({ id: String(w.id) }))} className={choose.rowClass(String(w.id), w.id === selectedId)}>
                {choose.cell(String(w.id), String(w.title))}
                {table.cells([
                  <td>{String(w.title)}</td>,
                  <td>{w.kind ? optionLabel(WO_KIND, w.kind) : "–"}</td>,
                  <td>{targetText(w) ?? "–"}</td>,
                  <td>{w.component_name ? String(w.component_name) : "–"}</td>,
                  <td>{optionLabel(WO_STATUS, w.status)}</td>,
                  <td>{formatDate(w.reported_date as string)}</td>,
                  <td className="num">{formatMoney(w.cost_minor as number)}</td>,
                ])}
              </tr>
            ))}
            <NoMatchRow span={table.span + 1} noun="arbejdsordrer" show={all.length > 0 && rows.length === 0} />
            {list.data && all.length === 0 && (
              <tr>
                <td colSpan={table.span + 1}>
                  <EmptyState module="maintenance" text="Registrér reparationer, service og skader med tilbud, fakturaer og fotos." action="Opret din første arbejdsordre" onAction={() => setCreating(true)} disabled={archive.readOnly} />
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {selected && <WorkOrderDetail key={String(selected.id)} wo={selected} onClose={() => setParams({})} />}
      </div>
      {creating && <NewWorkOrder onClose={() => setCreating(false)} onCreated={(id) => setParams({ id })} />}
    </section>
  );
}

export function NewWorkOrder({
  onClose,
  onCreated,
  target,
  defaults,
  title = "Ny arbejdsordre",
}: {
  onClose(): void;
  onCreated(id: string): void;
  target?: { type: string; id: string };
  defaults?: Record<string, unknown>;
  title?: string;
}) {
  const session = useSession();
  const [targetType, setTargetType] = useState(target?.type ?? "");
  const [targetId, setTargetId] = useState(target?.id ?? "");
  return (
    <Modal title={title} onClose={onClose} wide>
      {!target && (
        <div className="row">
          <TargetFields type={targetType} id={targetId} onType={setTargetType} onId={setTargetId} />
        </div>
      )}
      <EntityForm
        type="work_order"
        defaults={{ reported_date: session.env.clock.today(), status: "registered", ...defaults }}
        fields={fieldsFor("work_order")}
        fixed={{ target_type: targetType || null, target_id: targetId || null, created_by: session.user.id }}
        submitLabel="Opret"
        onSaved={(r) => {
          onClose();
          onCreated(String(r.id));
        }}
        onCancel={onClose}
        invalidate={[["history"], ["odometer_reading"]]}
      />
    </Modal>
  );
}

function WorkOrderDetail({ wo, onClose }: { wo: Row; onClose(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const id = String(wo.id);
  const [note, setNote] = useState("");
  const events = useQuery({ queryKey: ["work_order", "events", id], queryFn: () => workOrderEvents(session.archive.db, id) });
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["work_order"] });
    await qc.invalidateQueries({ queryKey: ["history"] });
  };
  const setStatus = useMutation({
    mutationFn: (s: WorkOrderStatus) => changeWorkOrderStatus(session.ctx(), id, s, note || null),
    onSuccess: async () => {
      setNote("");
      await refresh();
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  const addNote = useMutation({
    mutationFn: () => addWorkOrderNote(session.ctx(), id, note),
    onSuccess: async () => {
      setNote("");
      await refresh();
    },
  });
  const next = WO_STATUS.filter(([k]) => k !== wo.status);

  return (
    <DetailPanel title={String(wo.title)} label="Arbejdsordre" wide onClose={onClose} actions={<ArchiveButton type="work_order" id={id} label="Arbejdsordren" onDone={onClose} />}>
      <p>
        <strong>{optionLabel(WO_STATUS, wo.status)}</strong> · {optionLabel(WO_KIND, wo.kind)}
        {wo.target_name ? ` · ${TARGET_LABEL[String(wo.target_type)]}: ${wo.target_name}` : ""}
      </p>
      <Tabs
        tabs={[
          {
            id: "timeline",
            label: "Tidslinje",
            content: () => (
              <div>
                <fieldset disabled={session.archive.readOnly}>
                  <legend>Skift status eller tilføj note</legend>
                  <label>
                    Note
                    <input value={note} onChange={(e) => setNote(e.target.value)} />
                  </label>
                  <div className="row">
                    {next.map(([k, l]) => (
                      <button key={k} onClick={() => setStatus.mutate(k as WorkOrderStatus)}>
                        {l}
                      </button>
                    ))}
                    <button onClick={() => addNote.mutate()} disabled={!note.trim()}>
                      Kun note
                    </button>
                  </div>
                </fieldset>
                <ol className="timeline">
                  {(events.data ?? []).map((e) => (
                    <li key={String(e.id)}>
                      <span className="small muted">{formatDateTime(e.at as string)}</span>{" "}
                      {e.status ? <strong>{optionLabel(WO_STATUS, e.status)}</strong> : null} {e.note ? String(e.note) : ""}
                      {e.user_name ? <span className="small muted"> – {String(e.user_name)}</span> : null}
                    </li>
                  ))}
                </ol>
              </div>
            ),
          },
          {
            id: "info",
            label: "Oplysninger",
            content: () => (
              <div>
                <TargetEditor wo={wo} />
                <EntityForm type="work_order" row={wo} invalidate={[["history"], ["odometer_reading"]]} />
              </div>
            ),
          },
          { id: "parts", label: "Reservedele", content: () => <WorkOrderParts wo={wo} /> },
          {
            id: "docs",
            label: "Bilag",
            content: () => <DocumentsTab targetType="work_order" targetId={id} roles={["quote", "invoice", "photo_before", "photo_after", "receipt", "warranty", "contract", "report", "other"]} />,
          },
          ...(wo.kind === "damage" ? [{ id: "claim", label: "Skadesag", content: () => <ClaimPanel wo={wo} /> }] : []),
        ]}
      />
    </DetailPanel>
  );
}

/** The "Gælder" pair of selects: target type, then the item/component, building part, property or vehicle. */
function TargetFields({ type, id, onType, onId }: { type: string; id: string; onType(v: string): void; onId(v: string): void }) {
  return (
    <>
      <label>
        Gælder
        <select value={type} onChange={(e) => (onType(e.target.value), onId(""))}>
          <option value="">{NONE_LABEL}</option>
          {Object.entries(TARGET_LABEL).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </label>
      {type && (
        <label>
          {TARGET_LABEL[type]}
          {type === "item" ? (
            <ItemPathSelect value={id} onChange={onId} />
          ) : (
            <RefSelect type={type as never} labelCol={TARGET_LABEL_COL[type]!} value={id} onChange={onId} />
          )}
        </label>
      )}
    </>
  );
}

/** Lets an existing work order be moved to another item, component, building part, property or vehicle. */
function TargetEditor({ wo }: { wo: Row }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const initialType = String(wo.target_type ?? "");
  const initialId = String(wo.target_id ?? "");
  const [type, setType] = useState(initialType);
  const [id, setId] = useState(initialId);
  const changed = type !== initialType || id !== initialId;
  const save = useMutation({
    mutationFn: () => updateEntity(session.ctx(), "work_order", String(wo.id), { target_type: (type || null) as never, target_id: type ? id || null : null }),
    onSuccess: async () => {
      toast("Arbejdsordren er flyttet");
      await qc.invalidateQueries({ queryKey: ["work_order"] });
      await qc.invalidateQueries({ queryKey: ["history"] });
    },
    onError: (e) => toast(errorText(e), "error"),
  });
  return (
    <fieldset disabled={session.archive.readOnly} aria-label="Gælder">
      <legend>Gælder</legend>
      <div className="row">
        <TargetFields type={type} id={id} onType={setType} onId={setId} />
        <button onClick={() => save.mutate()} disabled={!changed || (Boolean(type) && !id) || save.isPending}>
          Gem
        </button>
      </div>
    </fieldset>
  );
}

/** Damage work orders can be linked to a claim on a policy (spec 04). */
function ClaimPanel({ wo }: { wo: Row }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [policyId, setPolicyId] = useState("");
  const claim = useQuery({
    queryKey: ["claim", wo.claim_id],
    queryFn: async () => (wo.claim_id ? (await listEntities(session.archive.db, "claim", { where: { id: String(wo.claim_id) } }))[0] ?? null : null),
  });
  const create = useMutation({
    mutationFn: async () => {
      const c = await createEntity(session.ctx(), "claim", {
        policy_id: policyId,
        incident_date: String(wo.reported_date),
        description: String(wo.description ?? wo.title),
      });
      await updateEntity(session.ctx(), "work_order", String(wo.id), { claim_id: String(c.id) });
    },
    onSuccess: () => qc.invalidateQueries(),
    onError: (e) => toast(errorText(e), "error"),
  });
  if (claim.data) {
    return (
      <div>
        <p>
          Skadesag {claim.data.claim_number ? `nr. ${claim.data.claim_number}` : ""} · {optionLabel(CLAIM_STATUS, claim.data.status)}
        </p>
        <EntityForm type="claim" row={claim.data} />
      </div>
    );
  }
  return (
    <div>
      <Empty>Ingen skadesag endnu.</Empty>
      <div className="row">
        <label>
          Police
          <RefSelect type="policy" labelCol="title" value={policyId} onChange={setPolicyId} />
        </label>
        <button onClick={() => create.mutate()} disabled={!policyId || session.archive.readOnly}>
          Opret skadesag
        </button>
      </div>
    </div>
  );
}

/** Items and components for a work order, shown with their path ("Printer › Hotend"). */
function ItemPathSelect({ value, onChange }: { value: string; onChange(v: string): void }) {
  const { archive } = useSession();
  const hideOpts = useHide();
  const q = useQuery({ queryKey: ["item", "options-with-path"], queryFn: async () => hideOpts("item", await itemOptions(archive.db)) });
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{CHOOSE_LABEL}</option>
      {(q.data ?? []).map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

