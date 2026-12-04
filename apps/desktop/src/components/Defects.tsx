import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { createWorkOrderForDefect, defectsForItem, getEntity, isDefectOpen, openDefectCounts, type DefectRow, type Row } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { EntityForm } from "./EntityForm";
import { DocumentsTab } from "./DetailTabs";
import { includesText, Modal } from "./ui";
import { NoMatchRow, TableToolbar } from "./TableToolbar";
import { Cells, useColumnTable, type ColumnDef } from "./ColumnMenu";
import { StatusBadge, TextIconButton } from "./visual";
import { DEFECT_SEVERITY, DEFECT_STATUS, optionLabel, WO_STATUS } from "../lib/entityFields";
import { formatDate } from "../lib/format";

const INVALIDATE = [["defect"], ["work_order"], ["item"]];

/** Open defects per item, for the badges on component rows. */
export function useOpenDefectCounts() {
  const session = useSession();
  return useQuery({ queryKey: ["defect", "open-counts"], queryFn: () => openDefectCounts(session.archive.db) }).data;
}

/** "2 åbne fejl" next to an item or component with open defects. */
export function DefectBadge({ count }: { count: number | undefined }) {
  if (!count) return null;
  return (
    <StatusBadge kind="missing" title="Åbne fejl og mangler">
      {count === 1 ? "1 åben fejl" : `${count} åbne fejl`}
    </StatusBadge>
  );
}

/** Dialog for registering a defect on an item or component. */
export function NewDefect({ item, onClose, onCreated }: { item: { id: string; name: string }; onClose(): void; onCreated?(row: Row): void }) {
  const session = useSession();
  const toast = useToast();
  return (
    <Modal title={`Ny fejl eller mangel på ${item.name}`} onClose={onClose} wide>
      <EntityForm
        type="defect"
        defaults={{ item_id: item.id, found_date: session.env.clock.today(), severity: "minor", status: "open" }}
        submitLabel="Opret"
        invalidate={INVALIDATE}
        onCancel={onClose}
        onSaved={(row) => {
          toast(`Fejlen på ${item.name} er registreret.`);
          onCreated?.(row);
          onClose();
        }}
      />
    </Modal>
  );
}

/** One defect: its fields, photos and documents. */
function DefectDialog({ id, onClose }: { id: string; onClose(): void }) {
  const session = useSession();
  const q = useQuery({ queryKey: ["defect", "one", id], queryFn: () => getEntity(session.archive.db, "defect", id) });
  return (
    <Modal title="Fejl eller mangel" onClose={onClose} wide>
      {q.data && (
        <>
          <EntityForm key={String(q.data.updated_at ?? "")} type="defect" row={q.data} invalidate={INVALIDATE} onSaved={onClose} onCancel={onClose} />
          <h3>Fotos og bilag</h3>
          <DocumentsTab targetType="defect" targetId={id} roles={["photo", "photo_before", "photo_after", "report", "letter", "quote", "invoice", "other"]} />
        </>
      )}
      {q.isError && <p className="error">Fejlen kunne ikke hentes: {errorText(q.error)}</p>}
    </Modal>
  );
}

/** The item's defects and those on its components (fanen Fejl og mangler). */
/** Columns of the defect list, with the shared sort and filter menu (Excel-style). */
const DEFECT_COLUMNS: ColumnDef<DefectRow>[] = [
  { key: "found", label: "Fundet", type: "date", text: (d) => formatDate(d.found_date), value: (d) => d.found_date },
  { key: "title", label: "Fejl eller mangel", text: (d) => d.title },
  { key: "severity", label: "Alvor", text: (d) => optionLabel(DEFECT_SEVERITY, d.severity), value: (d) => DEFECT_SEVERITY.findIndex(([k]) => k === d.severity) },
  { key: "status", label: "Status", text: (d) => optionLabel(DEFECT_STATUS, d.status), value: (d) => DEFECT_STATUS.findIndex(([k]) => k === d.status) },
  { key: "wo", label: "Arbejdsordre", text: (d) => d.work_order_title ?? "" },
  {
    key: "complaint",
    label: "Reklamation",
    text: (d) => (d.complaint_date ? `Reklameret ${formatDate(d.complaint_date)}` : d.within_complaint ? "Inden for reklamationsretten" : ""),
  },
];

export function ItemDefects({ item }: { item: Row }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const id = String(item.id);
  const name = String(item.name);
  const ro = session.archive.readOnly;
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [search, setSearch] = useState("");
  const q = useQuery({ queryKey: ["defect", "for-item", id], queryFn: () => defectsForItem(session.archive.db, id) });
  const all = q.data ?? [];
  const closed = all.filter((d) => !isDefectOpen(d.status)).length;
  const rows = showClosed ? all : all.filter((d) => isDefectOpen(d.status));
  const table = useColumnTable(
    rows.filter((d) => includesText(d as unknown as Record<string, unknown>, ["title", "item_path", "work_order_title", "description", "notes"], search)),
    DEFECT_COLUMNS,
    { id: "item_defects" },
  );
  const makeWo = useMutation({
    mutationFn: (d: DefectRow) => createWorkOrderForDefect(session.ctx(), d.id),
    onSuccess: async (_wo, d) => {
      for (const k of INVALIDATE) await qc.invalidateQueries({ queryKey: k });
      toast(`Arbejdsordren på ${d.item_path} er oprettet, og fejlen er sat til Under udbedring.`);
    },
    onError: (e) => toast(`Arbejdsordren kunne ikke oprettes: ${errorText(e)}`),
  });
  return (
    <div>
      <TableToolbar
        search={search}
        onSearch={setSearch}
        table={table}
        total={rows.length}
        shown={table.rows.length}
        noun="fejl og mangler"
        actions={
          <TextIconButton icon={Plus} onClick={() => setCreating(true)} disabled={ro}>
            Ny fejl eller mangel
          </TextIconButton>
        }
      >
        {closed > 0 && (
          <label className="small">
            <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Vis lukkede ({closed})
          </label>
        )}
      </TableToolbar>
      {q.isError && <p className="error">Fejl og mangler kunne ikke hentes: {errorText(q.error)}</p>}
      {q.data && rows.length === 0 ? (
        <p className="muted">
          {all.length === 0 ? `Ingen fejl eller mangler registreret på ${name} eller dens komponenter.` : "Ingen åbne fejl eller mangler."}
        </p>
      ) : (
        <table className="list" aria-label="Fejl og mangler på genstanden">
          <thead>
            <tr>
              {table.heads()}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((d) => (
              <tr key={d.id} className={isDefectOpen(d.status) ? "" : "muted"}>
                <Cells table={table}>
                  <td>{formatDate(d.found_date)}</td>
                  <td>
                    <button className="link text" onClick={() => setOpen(d.id)}>
                      {d.title}
                    </button>
                    {!d.own && <div className="small muted">på {d.item_path}</div>}
                  </td>
                  <td>{optionLabel(DEFECT_SEVERITY, d.severity)}</td>
                  <td>
                    {optionLabel(DEFECT_STATUS, d.status)}
                    {d.resolved_date && <div className="small muted">{formatDate(d.resolved_date)}</div>}
                  </td>
                  <td>
                    {d.work_order_id ? (
                      <>
                        <Link to={`/arbejdsordrer?id=${d.work_order_id}`}>{d.work_order_title}</Link>
                        <div className="small muted">{optionLabel(WO_STATUS, d.work_order_status)}</div>
                      </>
                    ) : isDefectOpen(d.status) ? (
                      <button className="link" disabled={ro || makeWo.isPending} onClick={() => makeWo.mutate(d)} aria-label={`Opret arbejdsordre for ${d.title}`}>
                        Opret arbejdsordre
                      </button>
                    ) : (
                      "–"
                    )}
                  </td>
                  <td>
                    {d.complaint_date ? (
                      `Reklameret ${formatDate(d.complaint_date)}`
                    ) : d.within_complaint ? (
                      <span className="small" title={`Reklamationsret til ${formatDate(d.complaint_until)}`}>
                        Inden for reklamationsretten
                      </span>
                    ) : (
                      "–"
                    )}
                  </td>
                </Cells>
              </tr>
            ))}
            <NoMatchRow span={table.span} noun="fejl eller mangler" show={rows.length > 0 && table.rows.length === 0} />
          </tbody>
        </table>
      )}
      {creating && <NewDefect item={{ id, name }} onClose={() => setCreating(false)} onCreated={(row) => setOpen(String(row.id))} />}
      {open && <DefectDialog id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
