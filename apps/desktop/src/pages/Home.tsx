import { useMemo, useState } from "react";
import { useRecordIcons } from "../components/RecordIcon";
import { RowThumb, useThumbnails } from "../components/RowThumb";
import { Car, Hammer, Lock, Package, PawPrint } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { addMonths, itemValue, localDate, parseDanishAmount, itemHouseholds, itemTransactions, itemPropertyNames, itemsWithReceipt, listEntities, personLinks, petsWithNames, policiesForItem, policiesForPet, privateActive, locationTree, locationPaths, itemCountsPerLocation, getEntity, formatQuantity, setItemHousehold, setPersonLinks, type Row } from "@ppm/core";
import { PersonPicker } from "../components/PersonPicker";
import { HouseholdPicker } from "../components/HouseholdPicker";
import { errorText, useSession } from "../app/session";
import { EntityForm } from "../components/EntityForm";
import { DocumentsTab, HistoryTab, TasksTab } from "../components/DetailTabs";
import { Empty, includesText, Modal, rowProps, SearchBox, Tabs } from "../components/ui";
import { Cells, useColumnTable, type ColumnDef } from "../components/ColumnMenu";
import { formatDate, formatMoney } from "../lib/format";
import { COMPONENT_FIELDS, CONDITION_OPTIONS, fieldsFor, optionLabel, QUALITY_OPTIONS } from "../lib/entityFields";
import { annualAmount } from "@ppm/core";
import { useToast } from "../layout/Shell";
import { ArchiveButton } from "../components/ArchiveButton";
import { DetailPanel } from "../components/DetailPanel";
import { Avatar, EmptyState, PageHeader, NewButton } from "../components/visual";
import { attachPending, PendingAttachments, PhotoStrip, type PendingFile } from "../components/Attachments";
import { ReceiptSuggestionBanner } from "../components/ReceiptSuggest";
import { ItemLending, LendingTab } from "../components/Lending";
import { PropertyBbr } from "../components/Bbr";
import { ArchiveTab, DisposeButton } from "../components/Disposal";
import { BulkBar, ComponentPath, ComponentsTab, DeadlineBadges, DeadlinePanel, ItemTree, ItemWorkOrders } from "../components/Components";
import { ItemDefects } from "../components/Defects";
import { moduleDef } from "../lib/modules";
import { useModuleOn } from "../lib/moduleSwitches";
import { QueryRow } from "../components/QueryState";
import { NoMatchRow, TableToolbar } from "../components/TableToolbar";
import { nextChosen, type ChooseKeys } from "../components/Selection";
import { useHide } from "../app/privacy";
import { StockStatus, StockTab } from "../components/Stock";
import { CasesTab } from "../components/Cases";
import { DiaryList } from "../components/Diary";
import { ValuationTab } from "../components/Valuation";
import { MetersTab } from "../components/Meters";

export function Home() {
  const [params, setParams] = useSearchParams();
  const active = params.get("tab") ?? "items";
  // Gaver moved to its own menu item (schemaVersion 42); old links still work.
  if (active === "gifts") return <Navigate to={`/gaver?${params.toString()}`} replace />;
  return (
    <section>
      <PageHeader module="home" />
      <Tabs
        active={active}
        onChange={(tab) => setParams({ tab })}
        tabs={[
          { id: "items", label: "Genstande", content: () => <Items /> },
          { id: "stock", label: "Lagerstatus", content: () => <StockStatus /> },
          { id: "property", label: "Boliger og rum", content: () => <Properties /> },
          { id: "parts", label: "Bygningsdele", content: () => <BuildingParts /> },
          { id: "pets", label: "Husdyr", content: () => <Pets /> },
          { id: "value", label: "Værdi og garantier", content: () => <ValuationTab /> },
          { id: "meters", label: "Målere", content: () => <MetersTab /> },
          { id: "lending", label: "Udlån", content: () => <LendingTab /> },
          { id: "archive", label: "Arkiv", content: () => <ArchiveTab /> },
        ]}
      />
    </section>
  );
}

/** Marks a car shown among the items (Bolig og inventar › Genstande). */
const VEHICLE_ROW = "__vehicle";

function Items() {
  const { archive, env } = useSession();
  const today = env.clock.today();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState<"list" | "tree">(() => {
    try {
      return localStorage.getItem("ppm.items.view") === "tree" ? "tree" : "list";
    } catch {
      return "list";
    }
  });
  const [showComponents, setShowComponents] = useState(false);
  // Multi-select: checkboxes, Ctrl/Cmd-click toggles, Shift-click selects a range (list and tree).
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const chooseView = (v: "list" | "tree") => {
    setView(v);
    try {
      localStorage.setItem("ppm.items.view", v);
    } catch {
      // Not remembered in private mode.
    }
  };
  const hide = useHide();
  const items = useQuery({ queryKey: ["item", "list"], queryFn: async () => hide("item", await listEntities(archive.db, "item", { orderBy: "name" })) });
  // Cars are part of the inventory too: shown in the list (marked "Bil") and opened on the Bil page.
  const navigate = useNavigate();
  const moduleOn = useModuleOn();
  const showVehicles = moduleOn("vehicle");
  const vehicles = useQuery({ queryKey: ["vehicle", "list", "inventory"], queryFn: () => listEntities(archive.db, "vehicle", { orderBy: "name" }), enabled: showVehicles });
  const vehicleThumbs = useThumbnails("vehicle");
  const vehicleIcons = useRecordIcons("vehicle");
  const owners = useQuery({ queryKey: ["person_link", "item"], queryFn: () => personLinks(archive.db, "item") });
  const ownerHouseholds = useQuery({ queryKey: ["item", "households"], queryFn: () => itemHouseholds(archive.db) });
  // The owners of an item as checklist entries: "Husstand: <navn>" and each person (review 3: columns, not dropdowns).
  const ownerNames = (i: Row) => {
    const h = ownerHouseholds.data?.get(String(i.id));
    return [...(h ? [`Husstand: ${h.name}`] : []), ...(owners.data?.get(String(i.id)) ?? []).map((p) => p.name)];
  };
  // Placering is the room; Opbevaring the storage inside it, e.g. "Skab › Bøtte 3" (migration 0030).
  const places = useQuery({ queryKey: ["location", "paths"], queryFn: () => locationPaths(archive.db) });
  const roomOf = (i: Row) => places.data?.get(String(i.location_id))?.room ?? "";
  const storageOf = (i: Row) => places.data?.get(String(i.location_id))?.storage ?? "";
  const propertyOf = useQuery({ queryKey: ["item", "propertyNames"], queryFn: () => itemPropertyNames(archive.db) });
  const receipts = useQuery({ queryKey: ["documents", "itemReceipts"], queryFn: () => itemsWithReceipt(archive.db) });
  const hasReceipt = receipts.data ?? new Set<string>();
  const thumbs = useThumbnails("item");
  const icons = useRecordIcons("item");
  const componentCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of items.data ?? []) if (i.parent_item_id) m.set(String(i.parent_item_id), (m.get(String(i.parent_item_id)) ?? 0) + 1);
    return m;
  }, [items.data]);
  // Sort and filter in every column header, as in all tables (Excel-style).
  const isCar = (i: Row) => i[VEHICLE_ROW] === true;
  const columns: ColumnDef<Row>[] = [
    { key: "name", label: "Navn", text: (i) => String(i.name ?? "") },
    // Brand (item.brand; a car's make), ønske 09.12.2026.
    { key: "brand", label: "Mærke", text: (i) => String((isCar(i) ? i.make : i.brand) ?? "") },
    { key: "owners", label: "Ejere", text: (i) => (isCar(i) ? "" : ownerNames(i).join(", ")), group: (i) => (isCar(i) ? [] : ownerNames(i)) },
    { key: "property", label: "Bolig", text: (i) => (isCar(i) ? "" : (propertyOf.data?.get(String(i.id)) ?? "")) },
    { key: "location", label: "Placering", text: (i) => (isCar(i) ? "" : roomOf(i)) },
    { key: "storage", label: "Opbevaring", text: (i) => (isCar(i) ? "" : storageOf(i)) },
    // Consumables and their count (schemaVersion 31): filter on Ja to see only consumables.
    { key: "consumable", label: "Forbrugsvare", text: (i) => (isCar(i) ? "" : i.consumable ? "Ja" : "Nej") },
    { key: "quantity", label: "Antal", type: "number", text: (i) => (i.consumable ? formatQuantity(i.quantity as number, i.unit as string | null) : ""), value: (i) => (i.consumable ? Number(i.quantity ?? 0) : null) },
    { key: "purchased", label: "Købt", type: "date", text: (i) => formatDate(i.purchase_date as string), value: (i) => (i.purchase_date as string) ?? null },
    { key: "price", label: "Pris", type: "number", text: (i) => formatMoney(i.purchase_price_minor as number), value: (i) => (i.purchase_price_minor as number) ?? null },
    { key: "receipt", label: "Kvittering", text: (i) => (isCar(i) ? "" : hasReceipt.has(String(i.id)) ? "Ja" : "Nej") },
    // Rating (schemaVersion 41): a cell is empty when it is not filled in.
    { key: "quality", label: "Kvalitet", type: "number", text: (i) => (i.quality ? optionLabel(QUALITY_OPTIONS, i.quality) : ""), value: (i) => (i.quality as number) ?? null },
    { key: "condition", label: "Stand", type: "number", text: (i) => (i.condition ? optionLabel(CONDITION_OPTIONS, i.condition) : ""), value: (i) => (i.condition as number) ?? null },
    { key: "rating_note", label: "Note til kvalitet og stand", text: (i) => String(i.rating_note ?? "") },
  ];
  const cars: Row[] = showVehicles
    ? (vehicles.data ?? []).filter((v) => includesText(v, ["name", "registration", "make", "model", "notes"], q)).map((v) => ({ ...v, [VEHICLE_ROW]: true }))
    : [];
  const table = useColumnTable(
    [
      ...(items.data ?? []).filter((i) => (showComponents || q || !i.parent_item_id) && includesText(i, ["name", "brand", "model", "serial_number", "category"], q)),
      ...cars,
    ],
    columns,
    { id: "items" },
  );
  const rows = table.rows;
  const selectedId = params.get("id");
  const selected = items.data?.find((i) => i.id === selectedId) ?? null;
  // Shift-click selects everything from the anchor (the last clicked or the open item) to the clicked one,
  // in the order shown (the list, or the visible rows of the tree).
  const toggle = (id: string, e: ChooseKeys, shown?: string[]) => {
    const from = anchor ?? selectedId;
    const order = shown ?? rows.map((r) => String(r.id));
    // A Shift-click chooses only the range (a row chosen earlier on its own does not stay chosen).
    setChosen((cur) => nextChosen(cur, order, from, id, e));
    if (!e.shiftKey) setAnchor(id);
    else if (!anchor && from) setAnchor(from);
  };
  const open = (id: string) => {
    setAnchor(null);
    setParams({ id });
  };
  const chosenIds = [...chosen].filter((id) => (items.data ?? []).some((i) => i.id === id));

  return (
    <>
      <div className="row filters">
        <SearchBox value={q} onChange={setQ} placeholder="Søg i genstande" />
        <div className="segmented-control" role="group" aria-label="Visning">
          <button aria-pressed={view === "list"} onClick={() => chooseView("list")}>
            Liste
          </button>
          <button aria-pressed={view === "tree"} onClick={() => chooseView("tree")}>
            Træ
          </button>
        </div>
        {view === "list" && componentCount.size > 0 && (
          <label className="inline small">
            <input type="checkbox" checked={showComponents} onChange={(e) => setShowComponents(e.target.checked)} /> Vis også komponenter
          </label>
        )}
        <span className="table-toolbar-actions">
          <NewButton onClick={() => setCreating(true)} disabled={archive.readOnly}>
            Ny genstand
          </NewButton>
        </span>
      </div>
      {chosenIds.length > 0 && <BulkBar ids={chosenIds} onClear={() => setChosen(new Set())} />}
      <div className="split">
        {view === "tree" ? (
          <ItemTree q={q} selectedId={selectedId} onSelect={open} selection={chosen} onToggle={toggle} />
        ) : (
        <table className="list">
          <thead>
            <tr>
              <th className="check-col">
                <input
                  type="checkbox"
                  aria-label="Vælg alle viste"
                  checked={rows.some((r) => !isCar(r)) && rows.every((r) => isCar(r) || chosen.has(String(r.id)))}
                  onChange={(e) => setChosen(e.target.checked ? new Set(rows.filter((r) => !isCar(r)).map((r) => String(r.id))) : new Set())}
                />
              </th>
              {table.heads()}
            </tr>
          </thead>
          <tbody>
            <QueryRow query={items} what="Genstandene" span={table.span} />
            {rows.map((i) =>
              isCar(i) ? (
                <tr key={`vehicle:${String(i.id)}`} {...rowProps(false, () => navigate(`/bil?id=${String(i.id)}`))} className="inventory-vehicle" title="Åbn bilen under Bil">
                  <td className="check-col" />
                  <Cells table={table}>
                    <td>
                      <span className="with-thumb">
                        <RowThumb doc={vehicleThumbs?.get(String(i.id))} icon={Car} custom={vehicleIcons?.get(String(i.id))} />
                        <span className="text">{String(i.name)}</span>
                        <span className="small muted">Bil{i.registration ? ` · ${String(i.registration)}` : ""}</span>
                      </span>
                    </td>
                    <td>{i.make ? String(i.make) : <span className="muted">–</span>}</td>
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td>{formatDate(i.purchase_date as string)}</td>
                    <td>{formatMoney(i.purchase_price_minor as number)}</td>
                    <td />
                    <td data-blank />
                    <td data-blank />
                    <td data-blank />
                  </Cells>
                </tr>
              ) : (
              <tr
                key={String(i.id)}
                {...rowProps(i.id === selectedId, () => open(String(i.id)))}
                className={`${i.id === selectedId ? "selected" : ""}${chosen.has(String(i.id)) ? " chosen" : ""}`}
                onMouseDown={(e) => e.shiftKey && e.preventDefault()}
                onClickCapture={(e) => {
                  if (e.ctrlKey || e.metaKey || e.shiftKey) {
                    e.preventDefault();
                    e.stopPropagation();
                    toggle(String(i.id), e);
                  }
                }}
              >
                <td className="check-col" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" aria-label={`Vælg ${String(i.name)}`} checked={chosen.has(String(i.id))} onChange={() => undefined} onClick={(e) => toggle(String(i.id), e)} />
                </td>
                <Cells table={table}>
                  <td>
                    <span className="with-thumb">
                      <RowThumb doc={thumbs?.get(String(i.id))} icon={Package} custom={icons?.get(String(i.id))} />
                      <span className="text">{String(i.name)}</span>
                      {privateActive(i, today) && <PrivateMark until={i.private_until as string | null} />}
                      {componentCount.get(String(i.id)) ? <span className="small muted">{componentCount.get(String(i.id)) === 1 ? "1 del" : `${componentCount.get(String(i.id))} dele`}</span> : null}
                      <DeadlineBadges item={i} />
                    </span>
                  </td>
                  <td>{i.brand ? String(i.brand) : <span className="muted">–</span>}</td>
                  <td>
                    {ownerHouseholds.data?.get(String(i.id)) && <span className="tx-party household">{ownerHouseholds.data.get(String(i.id))!.name}</span>}
                    {(owners.data?.get(String(i.id)) ?? []).length > 0 && (
                      <span className="avatars">
                        {(owners.data?.get(String(i.id)) ?? []).map((p) => (
                          <Avatar key={p.id} name={p.name} />
                        ))}
                      </span>
                    )}
                  </td>
                  <td>{propertyOf.data?.get(String(i.id)) ?? "–"}</td>
                  <td>{roomOf(i) || "–"}</td>
                  <td>{storageOf(i) || <span className="muted">–</span>}</td>
                  <td>{isCar(i) ? "" : i.consumable ? "Ja" : <span className="muted">Nej</span>}</td>
                  <td className="num">{i.consumable ? formatQuantity(i.quantity as number, i.unit as string | null) : <span className="muted">–</span>}</td>
                  <td>{formatDate(i.purchase_date as string)}</td>
                  <td>{formatMoney(i.purchase_price_minor as number)}</td>
                  <td>{hasReceipt.has(String(i.id)) ? "Ja" : <span className="muted">Nej</span>}</td>
                  <td data-blank>{i.quality ? optionLabel(QUALITY_OPTIONS, i.quality) : ""}</td>
                  <td data-blank>{i.condition ? optionLabel(CONDITION_OPTIONS, i.condition) : ""}</td>
                  <td data-blank>{String(i.rating_note ?? "")}</td>
                </Cells>
              </tr>
              ),
            )}
            {rows.length === 0 && table.filtering && (
              <tr>
                <td colSpan={table.span + 1} className="muted">
                  Ingen genstande passer til filtrene.
                </td>
              </tr>
            )}
            {rows.length === 0 && !table.filtering && (
              <tr>
                <td colSpan={table.span + 1}>
                  <EmptyState module="home" text="Hold styr på genstande med kvitteringer, garantier og reklamationsret." action="Opret din første genstand" onAction={() => setCreating(true)} disabled={archive.readOnly} />
                </td>
              </tr>
            )}
          </tbody>
        </table>
        )}
        {selected && <ItemDetail key={String(selected.id)} item={selected} onArchived={() => setParams({})} />}
      </div>
      {creating && <NewItem onClose={() => setCreating(false)} onCreated={(id) => setParams({ id })} />}
    </>
  );
}

/** "Ny genstand" with photos and receipt chosen before saving (imported after the item exists). */
/** "Privat" next to the name of an item only the user can see (schemaVersion 29). */
function PrivateMark({ until }: { until: string | null }) {
  const text = until ? `Privat til og med ${formatDate(until)}` : "Privat – kun synlig for dig";
  return (
    <span className="small muted" title={text} aria-label={text}>
      <Lock size={12} aria-hidden="true" />
    </span>
  );
}

function NewItem({ onClose, onCreated }: { onClose(): void; onCreated(id: string): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [owners, setOwners] = useState<string[]>([]);
  const [household, setHousehold] = useState<string | null>(null);
  return (
    <Modal title="Ny genstand" onClose={onClose} wide>
      <EntityForm
        type="item"
        renderAfter={(key, values, set) =>
          key === "notes" ? (
            <>
              <div className="small">Ejere</div>
              <HouseholdPicker label="Husstand" value={household} onChange={setHousehold} emptyText={NO_HOUSEHOLDS} />
              <PersonPicker label="Personer" value={owners} onChange={setOwners} />
              <PendingAttachments value={pending} onChange={setPending} />
            </>
          ) : (
            complaintSuggestion(key, values, set)
          )
        }
        onSaved={async (r) => {
          if (owners.length) await setPersonLinks(session.ctx(), "item", String(r.id), owners);
          if (household) await setItemHousehold(session.ctx(), String(r.id), household);
          const res = await attachPending(session, "item", String(r.id), pending);
          for (const e of res.errors) toast(e, "error");
          await qc.invalidateQueries({ queryKey: ["documents"] });
          await qc.invalidateQueries({ queryKey: ["dashboard"] });
          onClose();
          onCreated(String(r.id));
        }}
        onCancel={onClose}
      />
    </Modal>
  );
}

/**
 * Spec 03: suggest purchase_date + 24 months for the complaint period, never saved without being shown.
 * For the warranty, quick choices set it a number of years from the purchase date (e.g. 5 years on an ice machine).
 */
function complaintSuggestion(key: string, values: Record<string, string>, set: (k: string, v: string) => void) {
  if (key === "warranty_until" && values.purchase_date) {
    return (
      <div className="suggestion small" role="group" aria-label="Garanti fra købsdato">
        <span className="muted">Garanti fra købsdato:</span>{" "}
        {[1, 2, 3, 5, 10].map((y) => (
          <button key={y} type="button" className="link" onClick={() => set("warranty_until", addMonths(values.purchase_date!, 12 * y))}>
            {y} år
          </button>
        ))}
      </div>
    );
  }
  if (key === "useful_life_years") {
    const price = parseDanishAmount(values.purchase_price_minor ?? "");
    if (price == null) return null;
    const life = values.useful_life_years?.trim() ? Number(values.useful_life_years) : null;
    const v = itemValue({ purchase_price_minor: price, purchase_date: values.purchase_date || null, category: values.category || null, useful_life_years: Number.isFinite(life) ? life : null }, localDate(new Date()));
    if (!v) return null;
    return (
      <div className="suggestion small muted" role="status" aria-label="Værdi nu">
        Værdi nu ca. {formatMoney(v.current_minor)} ({v.life_years === 0 ? "afskrives ikke" : `${v.life_years} års levetid${v.life_source === "item" ? "" : " som standard"}`}).
      </div>
    );
  }
  if (key !== "complaint_until" || values.complaint_until || !values.purchase_date) return null;
  const suggestion = addMonths(values.purchase_date, 24);
  return (
    <div className="suggestion small">
      <button type="button" className="link" onClick={() => set("complaint_until", suggestion)}>
        Brug forslag: {formatDate(suggestion)}
      </button>
      <div className="muted">Forslag ud fra 2 års reklamationsret ved forbrugerkøb. Kontrollér dine egne vilkår.</div>
    </div>
  );
}

function ItemDetail({ item, onArchived }: { item: Row; onArchived(): void }) {
  const [params] = useSearchParams();
  const id = String(item.id);
  return (
    <DetailPanel title={String(item.name)} label="Genstand" wide onClose={onArchived} actions={<DisposeButton id={id} onDone={onArchived} />}>
      <ComponentPath itemId={id} />
      <DeadlinePanel item={item} />
      <PhotoStrip targetType="item" targetId={id} />
      <ItemOwners itemId={id} />
      <ItemLending itemId={id} />
      <ReceiptSuggestionBanner itemId={id} />
      <Tabs
        initial={params.get("tab") === "components" ? "components" : undefined}
        tabs={[
          { id: "info", label: "Oplysninger", content: () => <EntityForm key={String(item.updated_at ?? "")} type="item" row={item} fields={item.parent_item_id ? [...fieldsFor("item").filter((f) => !["parent_item_id", "component_role", "consumable", "unit", "quantity"].includes(f.key)), ...COMPONENT_FIELDS.filter((f) => ["component_role", "part_number", "consumable", "unit", "quantity", "stock_status"].includes(f.key)), ...fieldsFor("item").filter((f) => f.key === "parent_item_id")] : undefined} renderAfter={complaintSuggestion} /> },
          ...(item.consumable ? [{ id: "stock", label: "Lager", content: () => <StockTab item={item} /> }] : []),
          { id: "components", label: "Komponenter", content: () => <ComponentsTab item={item} /> },
          { id: "wo", label: "Arbejdsordrer", content: () => <ItemWorkOrders item={item} /> },
          { id: "cases", label: "Sager", content: () => <CasesTab type="item" id={id} name={String(item.name)} /> },
          { id: "diary", label: "Dagbog", content: () => <DiaryList target={{ type: "item", id }} targetName={String(item.name)} /> },
          { id: "defects", label: "Fejl og mangler", content: () => <ItemDefects item={item} /> },
          { id: "ins", label: "Forsikring", content: () => <ItemPolicies itemId={id} /> },
          { id: "tx", label: "Posteringer", content: () => <ItemTransactions itemId={id} /> },
          { id: "hist", label: "Historik", content: () => <HistoryTab targetType="item" targetId={id} /> },
          { id: "tasks", label: "Opgaver", content: () => <TasksTab targetType="item" targetId={id} module="Bolig og inventar" /> },
          { id: "docs", label: "Bilag", content: () => <DocumentsTab targetType="item" targetId={id} /> },
        ]}
      />
    </DetailPanel>
  );
}

/**
 * The Posteringer tab of an item (ønske 09.12.2026): every transaction that has the item, or one of its
 * components, chosen in the Komponent column on Posteringer. Nothing is linked here; it follows the column.
 */
function ItemTransactions({ itemId }: { itemId: string }) {
  const { archive } = useSession();
  const hide = useHide();
  const q = useQuery({ queryKey: ["bank_transaction", "forItem", itemId], queryFn: async () => hide("bank_transaction", await itemTransactions(archive.db, itemId)) });
  if (q.data?.length === 0) return <Empty>Ingen posteringer endnu. Vælg genstanden i kolonnen Komponent under Økonomi › Posteringer, så kommer posteringen med her.</Empty>;
  const rows = q.data ?? [];
  const parts = rows.some((r) => r.component_label);
  const sum = rows.reduce((a, r) => a + r.amount_minor, 0);
  return (
    <table className="list" aria-label="Posteringer på genstanden">
      <thead>
        <tr>
          <th>Dato</th>
          <th>Tekst</th>
          {parts && <th>Komponent</th>}
          <th>Kategori</th>
          <th className="num">Beløb</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td>{formatDate(r.booking_date)}</td>
            <td>
              {r.text}
              {r.note ? <div className="small muted">{r.note}</div> : null}
            </td>
            {parts && <td className="small">{r.component_label ?? ""}</td>}
            <td className="small">{r.category_name ?? ""}</td>
            <td className={`num ${r.amount_minor < 0 ? "" : "positive"}`}>{formatMoney(r.amount_minor)}</td>
          </tr>
        ))}
      </tbody>
      {rows.length > 1 && (
        <tfoot>
          <tr>
            <td colSpan={parts ? 4 : 3}>I alt ({rows.length})</td>
            <td className="num">{formatMoney(sum)}</td>
          </tr>
        </tfoot>
      )}
    </table>
  );
}

function ItemPolicies({ itemId }: { itemId: string }) {
  const { archive } = useSession();
  const q = useQuery({ queryKey: ["policy", "forItem", itemId], queryFn: () => policiesForItem(archive.db, itemId) });
  if (q.data?.length === 0) return <Empty>Ingen police dækker genstanden. Tilføj dækning under Forsikring.</Empty>;
  return (
    <ul className="plain">
      {(q.data ?? []).map((p) => (
        <li key={String(p.id)} className="line">
          <span>{String(p.title)}</span>
          <span className="muted">Selvrisiko {formatMoney(p.deductible_minor as number)}</span>
          <span className="muted">{formatMoney(annualAmount(p.premium_minor as number, p.premium_period as string))}/år</span>
        </li>
      ))}
    </ul>
  );
}

function Properties() {
  const { archive } = useSession();
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [newLoc, setNewLoc] = useState<string | null>(null);
  const props = useQuery({ queryKey: ["property", "list"], queryFn: () => listEntities(archive.db, "property", { orderBy: "name" }) });
  return (
    <div>
      <div className="row filters table-toolbar">
        <span className="table-toolbar-actions">
          <NewButton onClick={() => setEditing("new")} disabled={archive.readOnly}>
            Ny bolig
          </NewButton>
        </span>
      </div>
      {(props.data ?? []).map((p) => (
        <div key={String(p.id)} className="panel">
          <div className="header-row">
            <h3>{String(p.name)}</h3>
            <span className="row tight">
              <button className="link" onClick={() => setEditing(p)}>
                Redigér
              </button>
              <ArchiveButton type="property" id={String(p.id)} label="Boligen" />
            </span>
          </div>
          <p className="muted">{String(p.address ?? "")}</p>
          <PropertyBbr property={p} />
          <h4>Rum, områder og opbevaring</h4>
          <PlacesTree propertyId={String(p.id)} />
          <button onClick={() => setNewLoc(String(p.id))} disabled={archive.readOnly}>
            Tilføj rum/område
          </button>
          <h4>Opgaver og historik</h4>
          <TasksTab targetType="property" targetId={String(p.id)} module={moduleDef("maintenance").label} />
          <HistoryTab targetType="property" targetId={String(p.id)} />
        </div>
      ))}
      {props.data?.length === 0 && <Empty>Opret din bolig for at kunne placere genstande i rum.</Empty>}
      {editing && (
        <Modal title={editing === "new" ? "Ny bolig" : "Redigér bolig"} onClose={() => setEditing(null)}>
          <EntityForm type="property" row={editing === "new" ? null : editing} onSaved={() => setEditing(null)} onCancel={() => setEditing(null)} />
        </Modal>
      )}
      {newLoc && (
        <Modal title="Nyt rum eller område" onClose={() => setNewLoc(null)}>
          <EntityForm
            type="location"
            fields={fieldsFor("location").filter((f) => f.key !== "kind")}
            fixed={{ property_id: newLoc }}
            invalidate={[["location"]]}
            onSaved={() => setNewLoc(null)}
            onCancel={() => setNewLoc(null)}
          />
        </Modal>
      )}
    </div>
  );
}

/**
 * The rooms of a property as a tree with their storage (migration 0030): each place has
 * "+ Opbevaring" (a cupboard, shelf, box … inside it) and "Redigér".
 */
function PlacesTree({ propertyId }: { propertyId: string }) {
  const { archive } = useSession();
  const tree = useQuery({ queryKey: ["location", "tree", propertyId], queryFn: () => locationTree(archive.db, propertyId) });
  const [adding, setAdding] = useState<{ id: string; path: string } | null>(null);
  const [editing, setEditing] = useState<Row | null>(null);
  const counts = useQuery({
    queryKey: ["item", "per-location"],
    queryFn: () => itemCountsPerLocation(archive.db),
  });
  return (
    <>
      <ul className="plain places-tree" aria-label="Rum og opbevaring">
        {(tree.data ?? []).map((l) => (
          <li key={l.id} className="line" style={{ paddingLeft: `${l.depth * 1.4}rem` }}>
            <span>
              {l.kind ? <span className="chip small">{l.kind}</span> : null} {l.name}
              {counts.data?.get(l.id) ? <span className="small muted"> · {counts.data.get(l.id)} genstande</span> : null}
            </span>
            <span className="row tight">
              <button
                type="button"
                className="link"
                onClick={() => setAdding({ id: l.id, path: l.path })}
                disabled={archive.readOnly}
                aria-label={`Tilføj opbevaring i ${l.path}`}
              >
                + Opbevaring
              </button>
              <button
                type="button"
                className="link"
                onClick={async () => setEditing(await getEntity(archive.db, "location", l.id))}
                disabled={archive.readOnly}
                aria-label={`Redigér ${l.path}`}
              >
                Redigér
              </button>
            </span>
          </li>
        ))}
      </ul>
      {adding && (
        <Modal title={`Ny opbevaring i ${adding.path}`} onClose={() => setAdding(null)}>
          <EntityForm
            type="location"
            fields={fieldsFor("location").filter((f) => f.key === "kind" || f.key === "name").map((f) => (f.key === "kind" ? { ...f, required: true } : f))}
            fixed={{ property_id: propertyId, parent_id: adding.id }}
            defaults={{ kind: "Skab" }}
            invalidate={[["location"], ["item"]]}
            submitLabel="Opret opbevaring"
            onSaved={() => setAdding(null)}
            onCancel={() => setAdding(null)}
          />
        </Modal>
      )}
      {editing && (
        <Modal title={`Redigér ${String(editing.name)}`} onClose={() => setEditing(null)}>
          <EntityForm type="location" row={editing} invalidate={[["location"], ["item"]]} onSaved={() => setEditing(null)} onCancel={() => setEditing(null)} />
          <ArchiveButton type="location" id={String(editing.id)} label="Stedet" onDone={() => setEditing(null)} />
        </Modal>
      )}
    </>
  );
}

const PART_COLUMNS: ColumnDef<Row>[] = [
  { key: "name", label: "Navn", text: (p) => String(p.name ?? "") },
  { key: "kind", label: "Type", text: (p) => String(p.kind ?? "") },
  { key: "installed", label: "Installeret", type: "date", text: (p) => formatDate(p.installed_date as string), value: (p) => (p.installed_date as string) ?? null },
];

function BuildingParts() {
  const session = useSession();
  const { archive } = session;
  const qc = useQueryClient();
  const toast = useToast();
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const parts = useQuery({ queryKey: ["building_part", "list"], queryFn: () => listEntities(archive.db, "building_part", { orderBy: "name" }) });
  const [q, setQ] = useState("");
  const table = useColumnTable(
    useMemo(() => (parts.data ?? []).filter((p) => includesText(p, ["name", "kind", "notes"], q)), [parts.data, q]),
    PART_COLUMNS,
    { id: "building_parts" },
  );
  const selectedId = params.get("id");
  const selected = parts.data?.find((p) => p.id === selectedId);
  const thumbs = useThumbnails("building_part");
  const icons = useRecordIcons("building_part");
  return (
    <div>
      <TableToolbar
        search={q}
        onSearch={setQ}
        placeholder="Søg i bygningsdele"
        table={table}
        total={parts.data?.length ?? 0}
        shown={table.rows.length}
        noun="bygningsdele"
        actions={
          <NewButton onClick={() => setCreating(true)} disabled={archive.readOnly}>
            Ny bygningsdel
          </NewButton>
        }
      />
      <div className="split">
        <table className="list">
          <thead>
            <tr>
              {table.heads()}
            </tr>
          </thead>
          <tbody>
            <QueryRow query={parts} what="Bygningsdelene" span={table.span} />
            {table.rows.map((p) => (
              <tr key={String(p.id)} {...rowProps(p.id === selectedId, () => setParams({ tab: "parts", id: String(p.id) }))}>
                <Cells table={table}>
                  <td>
                    <span className="with-thumb">
                      <RowThumb doc={thumbs?.get(String(p.id))} icon={Hammer} custom={icons?.get(String(p.id))} />
                      <span className="text">{String(p.name)}</span>
                    </span>
                  </td>
                  <td>{String(p.kind ?? "–")}</td>
                  <td>{formatDate(p.installed_date as string)}</td>
                </Cells>
              </tr>
            ))}
            <NoMatchRow span={table.span} noun="bygningsdele" show={(parts.data?.length ?? 0) > 0 && table.rows.length === 0} />
          </tbody>
        </table>
        {selected && (
          <DetailPanel
            key={String(selected.id)}
            title={String(selected.name)}
            label="Bygningsdel"
            onClose={() => setParams({ tab: "parts" })}
            actions={<ArchiveButton type="building_part" id={String(selected.id)} label="Bygningsdelen" onDone={() => setParams({ tab: "parts" })} />}
          >
            <PhotoStrip targetType="building_part" targetId={String(selected.id)} />
            <Tabs
              tabs={[
                { id: "info", label: "Oplysninger", content: () => <EntityForm type="building_part" row={selected} /> },
                { id: "tasks", label: "Opgaver", content: () => <TasksTab targetType="building_part" targetId={String(selected.id)} module={moduleDef("maintenance").label} /> },
                { id: "hist", label: "Historik", content: () => <HistoryTab targetType="building_part" targetId={String(selected.id)} /> },
                { id: "docs", label: "Bilag", content: () => <DocumentsTab targetType="building_part" targetId={String(selected.id)} /> },
              ]}
            />
          </DetailPanel>
        )}
      </div>
      {creating && (
        <Modal title="Ny bygningsdel" onClose={() => setCreating(false)}>
          <EntityForm
            type="building_part"
            renderAfter={(key) => (key === "notes" ? <PendingAttachments value={pending} onChange={setPending} receipt={false} /> : null)}
            onSaved={async (r) => {
              const res = await attachPending(session, "building_part", String(r.id), pending);
              for (const e of res.errors) toast(e, "error");
              await qc.invalidateQueries({ queryKey: ["documents"] });
              setPending([]);
              setCreating(false);
              setParams({ tab: "parts", id: String(r.id) });
            }}
            onCancel={() => setCreating(false)}
          />
        </Modal>
      )}
    </div>
  );
}


const SPECIES: Record<string, string> = { dog: "Hund", cat: "Kat", horse: "Hest", rabbit: "Kanin", bird: "Fugl", other: "Andet" };

const PET_COLUMNS: ColumnDef<Row>[] = [
  { key: "name", label: "Navn", text: (p) => String(p.name ?? "") },
  { key: "species", label: "Art og race", text: (p) => `${SPECIES[String(p.species)] ?? String(p.species)}${p.breed ? `, ${String(p.breed)}` : ""}` },
  { key: "chip", label: "Chipnummer", text: (p) => String(p.chip_number ?? "") },
  { key: "vet", label: "Dyrlæge", text: (p) => String(p.vet_name ?? "") },
];

/** Husdyr (migration 0004): name, species, chip, owner, vet, photos, documents and insurance. */
function Pets() {
  const session = useSession();
  const { archive } = session;
  const qc = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const pets = useQuery({
    queryKey: ["pet", "list"],
    queryFn: () => petsWithNames(archive.db),
  });
  const [q, setQ] = useState("");
  const table = useColumnTable(
    useMemo(() => (pets.data ?? []).filter((p) => includesText(p, ["name", "species", "breed", "notes"], q)), [pets.data, q]),
    PET_COLUMNS,
    { id: "pets" },
  );
  const selectedId = params.get("id");
  const selected = pets.data?.find((p) => p.id === selectedId);
  const thumbs = useThumbnails("pet");
  const icons = useRecordIcons("pet");
  return (
    <div>
      <TableToolbar
        search={q}
        onSearch={setQ}
        placeholder="Søg i husdyr"
        table={table}
        total={pets.data?.length ?? 0}
        shown={table.rows.length}
        noun="husdyr"
        actions={
          <NewButton onClick={() => setCreating(true)} disabled={archive.readOnly}>
            Nyt husdyr
          </NewButton>
        }
      />
      <div className="split">
        <table className="list">
          <thead>
            <tr>
              {table.heads()}
            </tr>
          </thead>
          <tbody>
            <QueryRow query={pets} what="Husdyrene" span={table.span} />
            {table.rows.map((p) => (
              <tr key={String(p.id)} {...rowProps(p.id === selectedId, () => setParams({ tab: "pets", id: String(p.id) }))}>
                <Cells table={table}>
                  <td>
                    <span className="with-thumb">
                      <RowThumb doc={thumbs?.get(String(p.id))} icon={PawPrint} custom={icons?.get(String(p.id))} />
                      <span className="text">{String(p.name)}</span>
                    </span>
                  </td>
                  <td>
                    {SPECIES[String(p.species)] ?? String(p.species)}
                    {p.breed ? `, ${String(p.breed)}` : ""}
                  </td>
                  <td>{String(p.chip_number ?? "–")}</td>
                  <td>{String(p.vet_name ?? "–")}</td>
                </Cells>
              </tr>
            ))}
            <NoMatchRow span={table.span} noun="husdyr" show={(pets.data?.length ?? 0) > 0 && table.rows.length === 0} />
            {pets.data?.length === 0 && (
              <tr>
                <td colSpan={table.span}>
                  <EmptyState module="home" text="Saml husdyrenes chipnummer, dyrlæge, forsikring og papirer ét sted." action="Opret dit første husdyr" onAction={() => setCreating(true)} disabled={archive.readOnly} />
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {selected && (
          <DetailPanel
            key={String(selected.id)}
            title={String(selected.name)}
            label="Husdyr"
            wide
            onClose={() => setParams({ tab: "pets" })}
            actions={<ArchiveButton type="pet" id={String(selected.id)} label="Husdyret" onDone={() => setParams({ tab: "pets" })} />}
          >
            <PhotoStrip targetType="pet" targetId={String(selected.id)} />
            <Tabs
              tabs={[
                { id: "info", label: "Oplysninger", content: () => <EntityForm type="pet" row={selected} /> },
                { id: "ins", label: "Forsikring", content: () => <PetPolicies petId={String(selected.id)} /> },
                { id: "docs", label: "Bilag", content: () => <DocumentsTab targetType="pet" targetId={String(selected.id)} /> },
              ]}
            />
          </DetailPanel>
        )}
      </div>
      {creating && (
        <Modal title="Nyt husdyr" onClose={() => setCreating(false)} wide>
          <EntityForm
            type="pet"
            renderAfter={(key) => (key === "notes" ? <PendingAttachments value={pending} onChange={setPending} receipt={false} /> : null)}
            onSaved={async (r) => {
              const res = await attachPending(session, "pet", String(r.id), pending);
              for (const e of res.errors) toast(e, "error");
              await qc.invalidateQueries({ queryKey: ["documents"] });
              setPending([]);
              setCreating(false);
              setParams({ tab: "pets", id: String(r.id) });
            }}
            onCancel={() => setCreating(false)}
          />
        </Modal>
      )}
    </div>
  );
}

function PetPolicies({ petId }: { petId: string }) {
  const { archive } = useSession();
  const q = useQuery({
    queryKey: ["policy", "forPet", petId],
    queryFn: () => policiesForPet(archive.db, petId),
  });
  if (q.data?.length === 0) return <Empty>Ingen police dækker husdyret. Tilføj dækning under Forsikring.</Empty>;
  return (
    <ul className="plain">
      {(q.data ?? []).map((p) => (
        <li key={String(p.id)} className="line">
          <span>{String(p.title)}</span>
          <span className="muted">{formatMoney(p.premium_minor as number)}</span>
        </li>
      ))}
    </ul>
  );
}

const NO_HOUSEHOLDS = "Opret en husstand under Lister → Husstande for at lade hele husstanden eje genstanden.";

/**
 * Owners of an item or component: a whole household (migration 0027) and/or persons (migration 0010).
 * Toggling saves at once.
 */
function ItemOwners({ itemId }: { itemId: string }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const links = useQuery({ queryKey: ["person_link", "item"], queryFn: () => personLinks(session.archive.db, "item") });
  const households = useQuery({ queryKey: ["item", "households"], queryFn: () => itemHouseholds(session.archive.db) });
  const value = (links.data?.get(itemId) ?? []).map((p) => p.id);
  const save = useMutation({
    mutationFn: (ids: string[]) => setPersonLinks(session.ctx(), "item", itemId, ids),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["person_link"] }),
    onError: (e) => toast(errorText(e), "error"),
  });
  const saveHousehold = useMutation({
    mutationFn: (id: string | null) => setItemHousehold(session.ctx(), itemId, id),
    // Only the owner map: refetching the item itself would reset unsaved edits in the form below.
    onSuccess: () => qc.invalidateQueries({ queryKey: ["item", "households"] }),
    onError: (e) => toast(errorText(e), "error"),
  });
  return (
    <div className="item-owners">
      <div className="small">Ejere</div>
      <HouseholdPicker label="Husstand" value={households.data?.get(itemId)?.id ?? null} onChange={(id) => saveHousehold.mutate(id)} emptyText={NO_HOUSEHOLDS} />
      <PersonPicker label="Personer" value={value} onChange={(ids) => save.mutate(ids)} />
    </div>
  );
}
