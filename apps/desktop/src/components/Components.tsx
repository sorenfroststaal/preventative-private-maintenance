import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronDown, ChevronRight, Package, Plus } from "lucide-react";
import {
  ancestorsOf,
  COMPONENT_ROLES,
  componentsInStockFor,
  componentsOf,
  componentsUsedIn,
  deadlineState,
  itemTree,
  workOrdersForItem,
  editItems,
  listEntities,
  listPersons,
  locationsWithProperty,
  moveItem,
  moveItems,
  textListValues,
  undoMoves,
  consumeComponent,
  workOrdersWithNames,
  type ComponentRow,
  type Row,
  type TreeGroupBy,
  type TreeNode,
  type MoveTarget,
  type MoveUndo,
  type ItemWorkOrderRow,
  hiddenFor,
} from "@ppm/core";
import { DisposeDialog } from "./Disposal";
import { NewWorkOrder } from "../pages/WorkOrders";
import { DefectBadge, NewDefect, useOpenDefectCounts } from "./Defects";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { EntityForm } from "./EntityForm";
import { Empty, Modal } from "./ui";
import { Cells, useColumnTable, type ColumnDef } from "./ColumnMenu";
import { StatusBadge, TextIconButton, NewButton } from "./visual";
import { useRecordIcons } from "./RecordIcon";
import { RowThumb, useThumbnails } from "./RowThumb";
import { COMPONENT_FIELDS } from "../lib/entityFields";
import { formatDate, formatMoney } from "../lib/format";
import { COMPONENT_ROLE_OPTIONS, CONDITION_OPTIONS, optionLabel, QUALITY_OPTIONS, STOCK_OPTIONS, WO_STATUS } from "../lib/entityFields";
import { codeOptions } from "../lib/codeListStore";
import { CHOOSE_LABEL, NONE_LABEL } from "../lib/choices";
import { SelectionBar } from "./Selection";
import { useHide, useHideTargets } from "../app/privacy";

// Names follow Lister › Faste værdier (Komponentroller, Lagerstatus).
const roleLabel = (r: unknown) => (r ? optionLabel(COMPONENT_ROLE_OPTIONS, r) : "");
const stockLabel = (s: unknown) => (s ? optionLabel(STOCK_OPTIONS, s) : "");
const usable = (c: Row) =>
  (c.component_role === "spare_part" || c.component_role === "consumable") &&
  (c.stock_status ?? "in_stock") === "in_stock" &&
  Number(c.quantity ?? 1) > 0;

/**
 * "Reklamationsret" while the complaint period is running (nothing once it has passed or when there is
 * none), and "Garanti udløbet" when the warranty date has passed.
 */
export function DeadlineBadges({ item }: { item: Row }) {
  const { env } = useSession();
  const s = deadlineState(item, env.clock.today());
  const complaintActive = s.complaintDaysLeft !== null && s.complaintDaysLeft >= 0;
  if (!complaintActive && !s.warrantyExpired) return null;
  return (
    <span className="small">
      {complaintActive && (
        <StatusBadge
          kind="done"
          title={`Reklamationsret til ${formatDate(String(item.complaint_until))}`}
        >
          Reklamationsret
        </StatusBadge>
      )}{" "}
      {s.warrantyExpired && (
        <StatusBadge
          kind="missing"
          title={`Garantien udløb ${formatDate(String(item.warranty_until))}`}
        >
          Garanti udløbet
        </StatusBadge>
      )}
    </span>
  );
}

const timeLeft = (n: number) =>
  n < 0
    ? "udløbet"
    : n === 0
      ? "udløber i dag"
      : n < 60
        ? `${n} dage tilbage`
        : n < 730
          ? `ca. ${Math.round(n / 30)} måneder tilbage`
          : `ca. ${Math.floor(n / 365)} år tilbage`;

/**
 * On an item: how long the complaint period and the warranty last, and "Meld fejl …" while either is
 * running, so a fault is reported (as a work order) before the deadline.
 */
export function DeadlinePanel({ item }: { item: Row }) {
  const { env } = useSession();
  const toast = useToast();
  const [reporting, setReporting] = useState(false);
  const today = env.clock.today();
  const s = deadlineState(item, today);
  // An expired complaint period is not shown: only a running one is (the user's wish, F55).
  const complaintActive = s.complaintDaysLeft !== null && s.complaintDaysLeft >= 0;
  if (!complaintActive && s.warrantyDaysLeft === null) return null;
  const active = (s.complaintDaysLeft ?? -1) >= 0 || (s.warrantyDaysLeft ?? -1) >= 0;
  const soon = (n: number | null) => n !== null && n >= 0 && n <= 60;
  const name = String(item.name);
  const vendor = String(item.vendor_name ?? "") || null;
  const description = [
    `Fejl opdaget ${formatDate(today)}.`,
    (s.complaintDaysLeft ?? -1) >= 0
      ? `Reklamationsret til ${formatDate(String(item.complaint_until))}: kontakt forhandleren${vendor ? ` (${vendor})` : ""} inden fristen.`
      : null,
    (s.warrantyDaysLeft ?? -1) >= 0
      ? `Garanti til ${formatDate(String(item.warranty_until))}.`
      : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div
      className={`deadline-panel small${soon(s.complaintDaysLeft) || soon(s.warrantyDaysLeft) ? " soon" : ""}`}
    >
      {complaintActive && (
        <span>
          Reklamationsret til <strong>{formatDate(String(item.complaint_until))}</strong> (
          {timeLeft(s.complaintDaysLeft!)})
        </span>
      )}
      {s.warrantyDaysLeft !== null && (
        <span>
          Garanti til <strong>{formatDate(String(item.warranty_until))}</strong> (
          {timeLeft(s.warrantyDaysLeft)})
        </span>
      )}
      {active && (
        <button className="link" onClick={() => setReporting(true)}>
          Meld fejl…
        </button>
      )}
      {reporting && (
        <NewWorkOrder
          title={`Meld fejl på ${name}`}
          target={{ type: "item", id: String(item.id) }}
          defaults={{ title: `Fejl på ${name}`, kind: "repair", description }}
          onClose={() => setReporting(false)}
          onCreated={() =>
            toast(
              "Fejlen er registreret som arbejdsordre. Reklamér hos forhandleren inden fristen.",
            )
          }
        />
      )}
    </div>
  );
}

function StockInfo({ c }: { c: Row }) {
  if (c.component_role !== "spare_part" && c.component_role !== "consumable") return null;
  const status = String(c.stock_status ?? "in_stock");
  return (
    <span className="small">
      {Number(c.quantity ?? 1) !== 1 && <span className="muted">{String(c.quantity)} stk. </span>}
      <StatusBadge kind={status === "used" ? "done" : status === "to_buy" ? "overdue" : "today"}>
        {stockLabel(status)}
      </StatusBadge>
      {status === "used" && c.used_date ? (
        <span className="muted"> {formatDate(String(c.used_date))}</span>
      ) : null}
    </span>
  );
}

/** Quality and condition with their note on a component's line; nothing when not filled in (schemaVersion 41). */
function Rating({ c }: { c: Row }) {
  const parts = [
    c.quality ? `Kvalitet: ${optionLabel(QUALITY_OPTIONS, c.quality)}` : null,
    c.condition ? `Stand: ${optionLabel(CONDITION_OPTIONS, c.condition)}` : null,
    c.rating_note ? String(c.rating_note) : null,
  ].filter(Boolean);
  return parts.length ? <span className="small component-rating">{parts.join(" · ")}</span> : null;
}

/** "Del af 3D-printer › Hotend" above an item's detail, with links. */
export function ComponentPath({ itemId }: { itemId: string }) {
  const { archive } = useSession();
  const [, setParams] = useSearchParams();
  const q = useQuery({
    queryKey: ["item", "ancestors", itemId],
    queryFn: () => ancestorsOf(archive.db, itemId),
  });
  if (!q.data?.length) return null;
  return (
    <p className="small component-path">
      Del af{" "}
      {q.data.map((a, i) => (
        <span key={a.id}>
          {i > 0 && " › "}
          <button className="link" onClick={() => setParams({ id: a.id, tab: "components" })}>
            {a.name}
          </button>
        </span>
      ))}
    </p>
  );
}

/** Item detail → Komponenter: parts, accessories, consumables and spare parts, by role. */
export function ComponentsTab({ item }: { item: Row }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [, setParams] = useSearchParams();
  const id = String(item.id);
  const [adding, setAdding] = useState(false);
  const [using, setUsing] = useState<ComponentRow | null>(null);
  const [woFor, setWoFor] = useState<ComponentRow | null>(null);
  const [defectFor, setDefectFor] = useState<ComponentRow | null>(null);
  const defectCounts = useOpenDefectCounts();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const list = useQuery({
    queryKey: ["item", "components", id],
    queryFn: () => componentsOf(session.archive.db, id),
  });
  const thumbs = useThumbnails("item");
  const icons = useRecordIcons("item");
  const ro = session.archive.readOnly;
  const groups = COMPONENT_ROLES.map(([role, , plural]) => ({
    role,
    plural,
    rows: (list.data ?? []).filter((c) => c.component_role === role),
  })).filter((g) => g.rows.length);
  const other = (list.data ?? []).filter((c) => !c.component_role);
  return (
    <div>
      <TextIconButton icon={Plus} onClick={() => setAdding(true)} disabled={ro}>
        Tilføj komponent
      </TextIconButton>
      {list.data?.length === 0 && (
        <Empty>
          Ingen komponenter. Tilføj fx tilbehør, forbrugsstoffer eller reservedele til genstanden.
        </Empty>
      )}
      {[...groups, ...(other.length ? [{ role: "other", plural: "Andet", rows: other }] : [])].map(
        (g) => (
          <section key={g.role} className="component-group">
            <h3>
              <button
                className="group-toggle"
                aria-expanded={!collapsed.has(g.role)}
                onClick={() =>
                  setCollapsed((s) =>
                    s.has(g.role)
                      ? new Set([...s].filter((x) => x !== g.role))
                      : new Set([...s, g.role]),
                  )
                }
              >
                {collapsed.has(g.role) ? (
                  <ChevronRight size={16} aria-hidden="true" />
                ) : (
                  <ChevronDown size={16} aria-hidden="true" />
                )}{" "}
                {g.plural} <span className="small muted">{g.rows.length}</span>
              </button>
            </h3>
            {!collapsed.has(g.role) && (
              <ul className="plain">
                {g.rows.map((c) => (
                  <li key={c.id} className="line component-line">
                    <span className="with-thumb">
                      <RowThumb doc={thumbs?.get(c.id)} icon={Package} custom={icons?.get(c.id)} />
                      <button className="link text" onClick={() => setParams({ id: c.id })}>
                        {c.name}
                      </button>
                      {c.children > 0 && (
                        <span className="small muted">
                          {" "}
                          · {c.children === 1 ? "1 del" : `${c.children} dele`}
                        </span>
                      )}
                    </span>
                    <span className="small muted">{String(c.part_number ?? "")}</span>
                    <span>
                      <StockInfo c={c} /> <DeadlineBadges item={c} /> <DefectBadge count={defectCounts?.get(c.id)} />
                    </span>
                    <span>
                      {usable(c) && (
                        <button className="link" onClick={() => setUsing(c)} disabled={ro}>
                          Brug…
                        </button>
                      )}{" "}
                      <button className="link" onClick={() => setWoFor(c)} disabled={ro} aria-label={`Ny arbejdsordre på ${c.name}`}>
                        Arbejdsordre…
                      </button>{" "}
                      <button className="link" onClick={() => setDefectFor(c)} disabled={ro} aria-label={`Ny fejl eller mangel på ${c.name}`}>
                        Fejl…
                      </button>
                      {c.stock_status === "used" && c.used_work_order_title && (
                        <span className="small muted">{String(c.used_work_order_title)}</span>
                      )}
                    </span>
                    <Rating c={c} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        ),
      )}
      {defectFor && <NewDefect item={defectFor} onClose={() => setDefectFor(null)} />}
      {woFor && (
        <NewWorkOrder
          title={`Ny arbejdsordre på ${woFor.name}`}
          target={{ type: "item", id: woFor.id }}
          defaults={{ title: `${woFor.name}: `, kind: "repair" }}
          onClose={() => setWoFor(null)}
          onCreated={() => toast(`Arbejdsordren på ${woFor.name} er oprettet. Den står også under Arbejdsordrer på ${String(item.name)}.`)}
        />
      )}
      {adding && (
        <Modal
          title={`Ny komponent til ${String(item.name)}`}
          onClose={() => setAdding(false)}
          wide
        >
          <EntityForm
            type="item"
            fields={COMPONENT_FIELDS}
            fixed={{ parent_item_id: id }}
            defaults={{
              component_role: "spare_part",
              stock_status: "in_stock",
              quantity: 1,
              location_id: item.location_id ?? null,
            }}
            submitLabel="Tilføj"
            invalidate={[["item"]]}
            onSaved={() => setAdding(false)}
            onCancel={() => setAdding(false)}
          />
          <p className="small muted">
            Komponenten får samme placering som genstanden, men du kan vælge en anden, fx reolen med
            reservedele.
          </p>
        </Modal>
      )}
      {using && (
        <UseComponentDialog
          component={using}
          targetItemId={id}
          onClose={() => setUsing(null)}
          onDone={async () => {
            toast(`${using.name} er registreret som brugt`);
            setUsing(null);
            await qc.invalidateQueries({ queryKey: ["item"] });
            await qc.invalidateQueries({ queryKey: ["work_order"] });
          }}
          onError={(e) => toast(errorText(e), "error")}
        />
      )}
    </div>
  );
}

/** "Brug reservedel": quantity, the repair (work order) and the date. */
function UseComponentDialog({
  component,
  targetItemId,
  onClose,
  onDone,
  onError,
}: {
  component: Row;
  targetItemId?: string;
  onClose(): void;
  onDone(): void;
  onError(e: unknown): void;
}) {
  const session = useSession();
  const hideTargets = useHideTargets();
  const have = Number(component.quantity ?? 1);
  const [qty, setQty] = useState(String(have));
  const [wo, setWo] = useState("");
  const [date, setDate] = useState(session.env.clock.today());
  const orders = useQuery({
    queryKey: ["work_order", "list"],
    queryFn: async () => hideTargets(await workOrdersWithNames(session.archive.db), (w) => [w.target_type, w.target_id]),
  });
  const relevant = (orders.data ?? []).filter(
    (w) => !["closed", "cancelled"].includes(String(w.status)) || w.id === wo,
  );
  const run = useMutation({
    mutationFn: () =>
      consumeComponent(session.ctx(), String(component.id), {
        quantity: Number(qty),
        workOrderId: wo || null,
        date,
      }),
    onSuccess: onDone,
    onError,
  });
  return (
    <Modal title={`Brug ${String(component.name)}`} onClose={onClose}>
      <form
        className="entity-form"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          run.mutate();
        }}
      >
        <label>
          Antal (af {have})
          <input
            type="number"
            min={1}
            max={have}
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            required
          />
        </label>
        <label>
          Brugt i reparation (arbejdsordre)
          <select value={wo} onChange={(e) => setWo(e.target.value)}>
            <option value="">{NONE_LABEL}</option>
            {relevant
              .sort(
                (a, b) =>
                  Number(b.target_id === targetItemId) - Number(a.target_id === targetItemId),
              )
              .map((w) => (
                <option key={String(w.id)} value={String(w.id)}>
                  {String(w.title)}
                  {w.target_name ? ` (${String(w.target_name)})` : ""}
                </option>
              ))}
          </select>
        </label>
        <label>
          Dato
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <div className="row">
          <button type="submit" className="primary" disabled={run.isPending}>
            Registrér som brugt
          </button>
          <button type="button" onClick={onClose}>
            Annullér
          </button>
        </div>
        {have > 1 && (
          <p className="small muted">
            Bruger du kun nogle af dem, bliver resten stående som "På lager".
          </p>
        )}
      </form>
    </Modal>
  );
}

/** Work order → Reservedele: what was used, and "Brug reservedel" from the stock on the target. */
export function WorkOrderParts({ wo }: { wo: Row }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const used = useQuery({
    queryKey: ["work_order", "parts", wo.id],
    queryFn: () => componentsUsedIn(session.archive.db, String(wo.id)),
  });
  const stock = useQuery({
    queryKey: ["item", "stock", wo.target_type, wo.target_id],
    queryFn: () =>
      componentsInStockFor(
        session.archive.db,
        (wo.target_type as string) ?? null,
        (wo.target_id as string) ?? null,
      ),
  });
  const [pick, setPick] = useState("");
  const [using, setUsing] = useState<Row | null>(null);
  const ro = session.archive.readOnly;
  return (
    <div>
      {used.data?.length === 0 && (
        <Empty>Ingen reservedele eller forbrugsstoffer registreret som brugt.</Empty>
      )}
      <ul className="plain">
        {(used.data ?? []).map((c) => (
          <li key={String(c.id)} className="line">
            <span>
              {String(c.name)}
              {c.parent_name ? (
                <span className="small muted"> · {String(c.parent_name)}</span>
              ) : null}
            </span>
            <span className="small muted">{Number(c.quantity ?? 1)} stk.</span>
            <span className="small muted">{formatDate(c.used_date as string)}</span>
          </li>
        ))}
      </ul>
      {(stock.data ?? []).length > 0 && (
        <div className="row">
          <label>
            Brug fra lager
            <select value={pick} onChange={(e) => setPick(e.target.value)} disabled={ro}>
              <option value="">{CHOOSE_LABEL}</option>
              {(stock.data ?? []).map((c) => (
                <option key={String(c.id)} value={String(c.id)}>
                  {String(c.name)}
                  {c.parent_name ? ` (${String(c.parent_name)})` : ""} · {Number(c.quantity ?? 1)}{" "}
                  stk.
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={!pick || ro}
            onClick={() => setUsing((stock.data ?? []).find((c) => c.id === pick) ?? null)}
          >
            Brug…
          </button>
        </div>
      )}
      {using && (
        <UseComponentDialogFixed
          component={using}
          workOrderId={String(wo.id)}
          onClose={() => setUsing(null)}
          onDone={async () => {
            toast(`${String(using.name)} er registreret som brugt`);
            setUsing(null);
            setPick("");
            await qc.invalidateQueries({ queryKey: ["work_order"] });
            await qc.invalidateQueries({ queryKey: ["item"] });
          }}
          onError={(e) => toast(errorText(e), "error")}
        />
      )}
    </div>
  );
}

/** The same dialog with the work order already chosen. */
function UseComponentDialogFixed({
  component,
  workOrderId,
  onClose,
  onDone,
  onError,
}: {
  component: Row;
  workOrderId: string;
  onClose(): void;
  onDone(): void;
  onError(e: unknown): void;
}) {
  const session = useSession();
  const have = Number(component.quantity ?? 1);
  const [qty, setQty] = useState(String(have));
  const run = useMutation({
    mutationFn: () =>
      consumeComponent(session.ctx(), String(component.id), { quantity: Number(qty), workOrderId }),
    onSuccess: onDone,
    onError,
  });
  return (
    <Modal title={`Brug ${String(component.name)}`} onClose={onClose}>
      <form
        className="entity-form"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          run.mutate();
        }}
      >
        <label>
          Antal (af {have})
          <input
            type="number"
            min={1}
            max={have}
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            required
          />
        </label>
        <div className="row">
          <button type="submit" className="primary" disabled={run.isPending}>
            Registrér som brugt
          </button>
          <button type="button" onClick={onClose}>
            Annullér
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- tree

const GROUPS: [TreeGroupBy, string][] = [
  ["location", "Placering"],
  ["owner", "Ejer"],
  ["category", "Kategori"],
];

/** Bolig og inventar → Genstande as a tree that can be expanded with + (by location, owner or category). */
export function ItemTree({
  q,
  selectedId,
  onSelect,
  selection = new Set<string>(),
  onToggle,
}: {
  q: string;
  selectedId: string | null;
  onSelect(id: string): void;
  /** Items chosen with the checkboxes (dragging one of them moves all of them). */
  selection?: Set<string>;
  /** `shown`: the visible items in tree order, for Shift-click ranges. */
  onToggle?(id: string, e: { shiftKey: boolean; ctrlKey?: boolean; metaKey?: boolean }, shown: string[]): void;
}) {
  const session = useSession();
  const { archive } = session;
  const qc = useQueryClient();
  const toast = useToast();
  const ro = archive.readOnly;
  // Drag and drop: drop an item on a room/category/owner to move it there, on another item to make it a component.
  const [dragging, setDragging] = useState<{
    id: string;
    name: string;
    fromKey: string;
    ids: string[];
  } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [lastMove, setLastMove] = useState<{ undo: MoveUndo[]; label: string } | null>(null);
  const [groupBy, setGroupBy] = useState<TreeGroupBy>(() => {
    try {
      return (localStorage.getItem("ppm.tree.groupBy") as TreeGroupBy) || "location";
    } catch {
      return "location";
    }
  });
  const tree = useQuery({
    queryKey: ["item", "tree", groupBy, q],
    queryFn: async () => itemTree(archive.db, { groupBy, match: q, hidden: await hiddenFor(archive.db, session.user.id, session.env.clock.today()) }),
  });
  const [open, setOpen] = useState<Set<string> | "all" | null>(null);
  const thumbs = useThumbnails("item");
  const icons = useRecordIcons("item");
  // By default the groups are open and items are closed; a search opens everything.
  const isOpen = (n: TreeNode, depth: number) =>
    q ? true : open === "all" ? true : open ? open.has(n.key) : n.kind !== "item" && depth < 3;
  const toggle = (n: TreeNode, depth: number) => {
    const now = isOpen(n, depth);
    const next = new Set(open instanceof Set ? open : []);
    if (open === null || open === "all") {
      // Materialise the current state before changing one node.
      const walk = (ns: TreeNode[], d: number) =>
        ns.forEach((x) => (isOpen(x, d) && next.add(x.key), walk(x.children, d + 1)));
      walk(tree.data ?? [], 0);
    }
    if (now) next.delete(n.key);
    else next.add(n.key);
    setOpen(next);
  };
  /** Items in the order they are shown (open branches only), each once. */
  const shownItems = () => {
    const out: string[] = [];
    const walk = (ns: TreeNode[], d: number) =>
      ns.forEach((x) => {
        if (x.item && !out.includes(String(x.item.id))) out.push(String(x.item.id));
        if (isOpen(x, d)) walk(x.children, d + 1);
      });
    walk(tree.data ?? [], 0);
    return out;
  };
  /** What dropping on a node means in the current grouping (null: not a drop target). */
  const targetFor = (
    n: TreeNode | "root",
    d = dragging,
  ): { target: MoveTarget; label: string } | null => {
    const dragging = d;
    if (!dragging) return null;
    if (n === "root") return { target: { kind: "root" }, label: "hovedgenstand" };
    if (n.kind === "item") {
      if (!n.item || dragging.ids.includes(String(n.item.id))) return null;
      return { target: { kind: "item", parentId: String(n.item.id) }, label: `del af ${n.label}` };
    }
    const k = n.key;
    if (k.startsWith("l:"))
      return {
        target: { kind: "location", locationId: k === "l:none" ? null : k.slice(2) },
        label: k === "l:none" ? "uden placering" : n.label,
      };
    if (k.startsWith("c:"))
      return {
        target: { kind: "category", category: k.slice(2) || null },
        label: k === "c:" ? "uden kategori" : n.label,
      };
    if (k.startsWith("p:")) {
      const from = dragging.fromKey.split("/")[0]!;
      const fromPersonId = from.startsWith("p:") && from !== "p:none" ? from.slice(2) : null;
      if (k === from) return null;
      return {
        target: { kind: "owner", personId: k === "p:none" ? null : k.slice(2), fromPersonId },
        label: k === "p:none" ? "uden ejer" : n.label,
      };
    }
    return null;
  };
  const drop = async (n: TreeNode | "root", d = dragging) => {
    const t = targetFor(n, d);
    setDragging(null);
    setOver(null);
    if (!t || !d) return;
    try {
      if (d.ids.length > 1) {
        const undos = await moveItems(session.ctx(), d.ids, t.target);
        setLastMove({ undo: undos, label: `${d.ids.length} genstande er flyttet til ${t.label}.` });
      } else {
        const undo = await moveItem(session.ctx(), d.id, t.target);
        setLastMove({ undo: [undo], label: `${d.name} er flyttet til ${t.label}.` });
      }
      await qc.invalidateQueries({ queryKey: ["item"] });
      await qc.invalidateQueries({ queryKey: ["person_link"] });
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  // Pointer-based drag and drop. HTML5 drag events do not reach the page in the Windows app (WebView2),
  // because the window handles file drops from Explorer natively; pointer events always arrive.
  const nodesByKey = useRef(new Map<string, TreeNode | "root">());
  {
    const m = new Map<string, TreeNode | "root">([["root", "root"]]);
    const walk = (ns: TreeNode[]) => ns.forEach((x) => (m.set(x.key, x), walk(x.children)));
    walk(tree.data ?? []);
    nodesByKey.current = m;
  }
  const dragRef = useRef<{ id: string; name: string; fromKey: string; ids: string[] } | null>(null);
  const overRef = useRef<string | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
  const keyAt = (x: number, y: number) =>
    (document.elementFromPoint(x, y)?.closest("[data-drop-key]") as HTMLElement | null)?.dataset
      .dropKey ?? null;
  const endDrag = () => {
    dragRef.current = null;
    overRef.current = null;
    setDragging(null);
    setOver(null);
    setGhost(null);
    document.body.classList.remove("tree-dragging");
  };
  useEffect(() => () => document.body.classList.remove("tree-dragging"), []);
  const startPointer = (e: React.PointerEvent, n: TreeNode) => {
    if (ro || !n.item || (e.button ?? 0) > 0 || e.shiftKey || e.ctrlKey || e.metaKey) return;
    if ((e.target as HTMLElement).closest("input, .tree-toggle")) return;
    const sx = e.clientX;
    const sy = e.clientY;
    const id = String(n.item.id);
    const ids = selection.has(id) && selection.size > 1 ? [...selection] : [id];
    const info = {
      id,
      name: ids.length > 1 ? `${ids.length} genstande` : n.label,
      fromKey: n.key,
      ids,
    };
    const move = (ev: PointerEvent) => {
      if (!dragRef.current) {
        if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 6) return;
        dragRef.current = info;
        setLastMove(null);
        setDragging(info);
        document.body.classList.add("tree-dragging");
      }
      ev.preventDefault();
      setGhost({ x: ev.clientX, y: ev.clientY });
      const key = keyAt(ev.clientX, ev.clientY);
      const node = key ? nodesByKey.current.get(key) : undefined;
      const valid = node && targetFor(node, dragRef.current) ? key : null;
      if (overRef.current !== valid) {
        overRef.current = valid;
        setOver(valid);
      }
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", esc);
      const d = dragRef.current;
      if (!d) return;
      // The click that follows a drag must not open the item.
      const swallow = (c: MouseEvent) => (c.stopPropagation(), c.preventDefault());
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
      const key = overRef.current ?? keyAt(ev.clientX, ev.clientY);
      const node = key ? nodesByKey.current.get(key) : undefined;
      endDrag();
      if (node) void drop(node, d);
    };
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", esc);
      endDrag();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", esc);
  };
  const render = (nodes: TreeNode[], depth: number) => (
    <ul className={depth === 0 ? "tree" : "tree-sub"} role={depth === 0 ? "tree" : "group"}>
      {nodes.map((n) => {
        const expandable = n.children.length > 0;
        const expanded = expandable && isOpen(n, depth);
        return (
          <li
            key={n.key}
            role="treeitem"
            aria-expanded={expandable ? expanded : undefined}
            aria-selected={n.item ? n.item.id === selectedId : undefined}
          >
            <div
              className={`tree-row ${n.kind}${n.item && n.item.id === selectedId ? " selected" : ""}${over === n.key ? " drop-over" : ""}${dragging?.fromKey === n.key ? " dragging" : ""}`}
              style={{ paddingLeft: `${depth * 1.25}rem` }}
              data-drop-key={n.key}
              onPointerDown={(e) => startPointer(e, n)}
            >
              {expandable ? (
                <button
                  className="tree-toggle"
                  onClick={() => toggle(n, depth)}
                  aria-label={`${expanded ? "Fold sammen" : "Fold ud"}: ${n.label}`}
                  title={expanded ? "Fold sammen" : "Fold ud"}
                >
                  {expanded ? (
                    <ChevronDown size={16} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={16} aria-hidden="true" />
                  )}
                </button>
              ) : (
                <span className="tree-toggle" aria-hidden="true" />
              )}
              {n.item && onToggle && (
                <input
                  type="checkbox"
                  className="tree-check"
                  aria-label={`Vælg ${n.label}`}
                  checked={selection.has(String(n.item.id))}
                  onChange={() => undefined}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggle(String(n.item!.id), e, shownItems());
                  }}
                />
              )}
              {n.item ? (
                <button
                  className="tree-item"
                  onMouseDown={(e) => e.shiftKey && e.preventDefault()}
                  onClick={(e) =>
                    onToggle && (e.ctrlKey || e.metaKey || e.shiftKey)
                      ? onToggle(String(n.item!.id), e, shownItems())
                      : onSelect(String(n.item!.id))
                  }
                >
                  <RowThumb doc={thumbs?.get(String(n.item.id))} icon={Package} custom={icons?.get(String(n.item.id))} />
                  <span className="text">{n.label}</span>
                  {n.item.component_role ? (
                    <span className="chip small">{roleLabel(n.item.component_role)}</span>
                  ) : null}
                  {n.note && <span className="small muted">({n.note})</span>}
                  <StockInfo c={n.item} />
                  <DeadlineBadges item={n.item} />
                </button>
              ) : (
                <span className="tree-group">
                  {n.label} <span className="small muted">{n.count}</span>
                </span>
              )}
            </div>
            {expanded && render(n.children, depth + 1)}
          </li>
        );
      })}
    </ul>
  );
  return (
    <div className="tree-wrap">
      <div className="row tree-tools">
        <label className="inline">
          Gruppér efter{" "}
          <select
            value={groupBy}
            onChange={(e) => {
              const v = e.target.value as TreeGroupBy;
              setGroupBy(v);
              setOpen(null);
              try {
                localStorage.setItem("ppm.tree.groupBy", v);
              } catch {
                // Not remembered in private mode.
              }
            }}
          >
            {GROUPS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <button className="link" onClick={() => setOpen("all")}>
          Fold alt ud
        </button>
        <button className="link" onClick={() => setOpen(new Set())}>
          Fold alt sammen
        </button>
      </div>
      {!ro && (
        <p className="small muted tree-hint">
          Træk en linje oven på et rum, en kategori eller en ejer for at flytte den, eller oven på
          en anden genstand for at gøre den til en del af den.
        </p>
      )}
      {lastMove && (
        <p className="row tree-undo" role="status">
          <span>{lastMove.label}</span>
          <button
            className="link"
            onClick={async () => {
              await undoMoves(session.ctx(), lastMove.undo);
              setLastMove(null);
              await qc.invalidateQueries({ queryKey: ["item"] });
              await qc.invalidateQueries({ queryKey: ["person_link"] });
            }}
          >
            Fortryd
          </button>
        </p>
      )}
      {dragging && (
        <div
          className={`tree-root-drop${over === "root" ? " drop-over" : ""}`}
          data-drop-key="root"
        >
          Slip her for at gøre {dragging.name} til en hovedgenstand
        </div>
      )}
      {dragging && ghost && (
        <div
          className="tree-ghost"
          style={{ left: ghost.x + 14, top: ghost.y + 10 }}
          aria-hidden="true"
        >
          {dragging.name}
          {over && over !== dragging.fromKey
            ? ` → ${targetFor(nodesByKey.current.get(over)!)?.label ?? ""}`
            : ""}
        </div>
      )}
      {tree.data?.length === 0 && (
        <Empty>{q ? "Ingen genstande passer til søgningen." : "Ingen genstande endnu."}</Empty>
      )}
      {tree.data && render(tree.data, 0)}
    </div>
  );
}

// ---------------------------------------------------------------- several items at once

/**
 * Toolbar for a selection of items (list or tree): move them to a room, category or another item,
 * add or remove an owner, set role or stock status, or archive them. Moves can be undone.
 */
export function BulkBar({ ids, onClear }: { ids: string[]; onClear(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const db = session.archive.db;
  const [undo, setUndo] = useState<{ undos: MoveUndo[]; label: string } | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [category, setCategory] = useState("");
  const locations = useQuery({
    queryKey: ["location", "withProperty"],
    queryFn: () => locationsWithProperty(db),
  });
  const categories = useQuery({
    queryKey: ["lists", "item_category"],
    queryFn: () => textListValues(db, "item_category"),
  });
  const persons = useQuery({
    queryKey: ["person", "list", "household"],
    queryFn: () => listPersons(db, { household: true }),
  });
  const hide = useHide();
  const items = useQuery({
    queryKey: ["item", "list"],
    queryFn: async () => hide("item", await listEntities(db, "item", { orderBy: "name" })),
  });
  const n = ids.length;
  const what = n === 1 ? "1 genstand" : `${n} genstande`;
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["item"] });
    await qc.invalidateQueries({ queryKey: ["person_link"] });
  };
  const run = async (label: string, f: () => Promise<MoveUndo[] | number>) => {
    try {
      const r = await f();
      await refresh();
      if (Array.isArray(r)) setUndo({ undos: r, label });
      else toast(label);
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  const move = (target: MoveTarget, label: string) =>
    run(`${what} er flyttet til ${label}.`, () => moveItems(session.ctx(), ids, target));
  const ro = session.archive.readOnly;
  const selected = new Set(ids);
  return (
    <SelectionBar count={n} noun="genstande" onClear={onClear}>
      <select
        aria-label="Flyt til placering"
        value=""
        disabled={ro}
        onChange={(e) => {
          const v = e.target.value;
          if (!v) return;
          const l = (locations.data ?? []).find((x) => x.id === v);
          void move(
            { kind: "location", locationId: v === "__none" ? null : v },
            l ? l.name : "uden placering",
          );
        }}
      >
        <option value="">Placering…</option>
        {(locations.data ?? []).map((l) => (
          <option key={l.id} value={l.id}>
            {l.property_name} › {l.name}
          </option>
        ))}
        <option value="__none">Uden placering</option>
      </select>
      <span className="inline-field">
        <input
          aria-label="Kategori"
          list="bulk-categories"
          placeholder="Kategori…"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          disabled={ro}
        />
        <datalist id="bulk-categories">
          {(categories.data ?? []).map((c) => (
            <option key={c.value} value={c.value} />
          ))}
        </datalist>
        <button
          disabled={ro}
          onClick={() =>
            void move(
              { kind: "category", category: category || null },
              category || "uden kategori",
            ).then(() => setCategory(""))
          }
        >
          Sæt
        </button>
      </span>
      <select
        aria-label="Gør til del af"
        value=""
        disabled={ro}
        onChange={(e) => {
          const v = e.target.value;
          if (!v) return;
          if (v === "__root") void move({ kind: "root" }, "hovedgenstande");
          else
            void move(
              { kind: "item", parentId: v },
              `dele af ${(items.data ?? []).find((i) => i.id === v)?.name ?? ""}`,
            );
        }}
      >
        <option value="">Del af…</option>
        <option value="__root">Ingen (hovedgenstand)</option>
        {(items.data ?? [])
          .filter((i) => !selected.has(String(i.id)))
          .map((i) => (
            <option key={String(i.id)} value={String(i.id)}>
              {String(i.name)}
            </option>
          ))}
      </select>
      <select
        aria-label="Ejer"
        value=""
        disabled={ro}
        onChange={(e) => {
          const [op, pid] = e.target.value.split(":");
          if (!pid) return;
          const name = (persons.data ?? []).find((p) => p.id === pid)?.name ?? "";
          void run(
            op === "add"
              ? `${name} er tilføjet som ejer af ${what}.`
              : `${name} er fjernet som ejer af ${what}.`,
            () =>
              editItems(
                session.ctx(),
                ids,
                op === "add" ? { addOwner: pid } : { removeOwner: pid },
              ),
          );
        }}
      >
        <option value="">Ejer…</option>
        <optgroup label="Tilføj ejer">
          {(persons.data ?? []).map((p) => (
            <option key={`a${p.id}`} value={`add:${p.id}`}>
              + {p.name}
            </option>
          ))}
        </optgroup>
        <optgroup label="Fjern ejer">
          {(persons.data ?? []).map((p) => (
            <option key={`r${p.id}`} value={`remove:${p.id}`}>
              − {p.name}
            </option>
          ))}
        </optgroup>
      </select>
      <select
        aria-label="Rolle"
        value=""
        disabled={ro}
        onChange={(e) => {
          const v = e.target.value;
          if (!v) return;
          void run(`Rollen er sat for ${what}.`, () =>
            editItems(session.ctx(), ids, { component_role: v === "__none" ? null : (v as never) }),
          );
        }}
      >
        <option value="">Rolle…</option>
        {codeOptions(COMPONENT_ROLE_OPTIONS).map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
        <option value="__none">Ingen rolle</option>
      </select>
      <select
        aria-label="Lagerstatus"
        value=""
        disabled={ro}
        onChange={(e) => {
          const v = e.target.value;
          if (!v) return;
          void run(`Lagerstatus er sat for ${what}.`, () =>
            editItems(session.ctx(), ids, { stock_status: v === "__none" ? null : (v as never) }),
          );
        }}
      >
        <option value="">Lager…</option>
        {codeOptions(STOCK_OPTIONS).map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
        <option value="__none">Ingen</option>
      </select>
      <button onClick={() => setConfirmArchive(true)} disabled={ro}>
        Arkivér…
      </button>
      {confirmArchive && (
        <DisposeDialog
          ids={ids}
          what={what}
          onClose={() => setConfirmArchive(false)}
          onDone={onClear}
        />
      )}
      {undo && (
        <span className="inline-field" role="status">
          <span>{undo.label}</span>
          <button
            className="link"
            onClick={async () => {
              await undoMoves(session.ctx(), undo.undos);
              setUndo(null);
              await refresh();
            }}
          >
            Fortryd
          </button>
        </span>
      )}
    </SelectionBar>
  );
}

/** Columns of an item's work orders, with the shared sort and filter menu (Excel-style). */
const ITEM_WO_COLUMNS: ColumnDef<ItemWorkOrderRow>[] = [
  { key: "date", label: "Dato", type: "date", text: (w) => formatDate(w.completed_date ?? w.reported_date), value: (w) => w.completed_date ?? w.reported_date },
  { key: "title", label: "Titel", text: (w) => w.title },
  { key: "status", label: "Status", text: (w) => optionLabel(WO_STATUS, w.status), value: (w) => WO_STATUS.findIndex(([k]) => k === w.status) },
  { key: "cost", label: "Pris", type: "number", num: true, text: (w) => (w.cost_minor != null ? formatMoney(w.cost_minor) : ""), value: (w) => w.cost_minor },
];

/** The item's work orders and those on its components (fanen Arbejdsordrer). */
export function ItemWorkOrders({ item }: { item: Row }) {
  const session = useSession();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const id = String(item.id);
  const q = useQuery({ queryKey: ["work_order", "for-item", id], queryFn: () => workOrdersForItem(session.archive.db, id) });
  const rows = q.data ?? [];
  const table = useColumnTable(rows, ITEM_WO_COLUMNS, { id: "item_work_orders" });
  const onComponents = rows.filter((r) => !r.own).length;
  return (
    <div>
      <div className="row">
        <NewButton onClick={() => setCreating(true)} disabled={session.archive.readOnly}>
          Ny arbejdsordre…
        </NewButton>
        {onComponents > 0 && <span className="small muted">Inkl. {onComponents === 1 ? "1 arbejdsordre" : `${onComponents} arbejdsordrer`} på komponenter</span>}
      </div>
      {q.isError && <p className="error">Arbejdsordrerne kunne ikke hentes: {errorText(q.error)}</p>}
      {q.data && rows.length === 0 ? (
        <p className="muted">Ingen arbejdsordrer på {String(item.name)} eller dens komponenter endnu.</p>
      ) : (
        <table className="list" aria-label="Arbejdsordrer på genstanden">
          <thead>
            <tr>
              {table.heads()}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((w) => (
              <tr key={w.id}>
                <Cells table={table}>
                  <td>{formatDate(w.completed_date ?? w.reported_date)}</td>
                  <td>
                    <Link to={`/arbejdsordrer?id=${w.id}`}>{w.title}</Link>
                    {!w.own && <div className="small muted">på {w.item_name}</div>}
                  </td>
                  <td>{optionLabel(WO_STATUS, w.status)}</td>
                  <td className="num">{w.cost_minor != null ? formatMoney(w.cost_minor) : "–"}</td>
                </Cells>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {creating && (
        <NewWorkOrder
          title={`Ny arbejdsordre på ${String(item.name)}`}
          target={{ type: "item", id }}
          defaults={{ kind: "repair" }}
          onClose={() => setCreating(false)}
          onCreated={() => toast("Arbejdsordren er oprettet")}
        />
      )}
    </div>
  );
}

