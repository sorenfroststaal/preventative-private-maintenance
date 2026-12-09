import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { BookUser, CreditCard, House, Landmark, MapPin, Minus, Pencil, Plus, Tag, Trash2, User, Users, UserRound, type LucideIcon } from "lucide-react";
import { addTextListValue, companyIdsOfPerson, setPersonCompanies, fields, hideFolded, treeOrder, HOUSEHOLD_KINDS, masterListRows, PAYMENT_KINDS, personBirthText, personContactText, removeTextListValue, renameTextListValue, TEXT_LISTS, textListValues, type EntityType, type Row } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { EntityForm, newLabel, TYPE_SINGULAR } from "../components/EntityForm";
import { ArchiveButton } from "../components/ArchiveButton";
import { DocumentsTab } from "../components/DetailTabs";
import { PersonPhoto } from "../components/PersonPhoto";
import { CompanyPicker } from "../components/CompanyPicker";
import { RowThumb, useThumbnails } from "../components/RowThumb";
import { useRecordIcons } from "../components/RecordIcon";

/** Types that can have documents (spec 03, migration 0006): contacts, persons, accounts, properties, rooms. */
const ATTACHABLE = new Set<string>(fields.document_link.target_type.options);
import { Modal, rowProps, Tabs, includesText } from "../components/ui";
import { DetailPanel } from "../components/DetailPanel";
import { NoMatchRow, TableToolbar } from "../components/TableToolbar";
import { Cells, useColumnTable, type ColumnDef } from "../components/ColumnMenu";
import { comparator } from "../lib/columnFilter";
import { IconButton, PageHeader, StatusBadge, TextIconButton } from "../components/visual";
import { CONTACT_KINDS, fieldsFor, optionLabel } from "../lib/entityFields";
import { CodeListsTab } from "../components/CodeListsTab";
import { QueryRow } from "../components/QueryState";

interface Column {
  key: string;
  label: string;
  render?(r: Row, today: string): string;
  /** Cells with several values (persons on a company): each one can be picked in the column filter. */
  group?(r: Row): string[];
}

const namesOf = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const names = (v: unknown): string => namesOf(v).join(", ");

interface EntityList {
  id: string;
  label: string;
  type: EntityType;
  columns: Column[];
  search: string[];
  /** Show the record's photo (first image document) at the left of each row, with this icon as fallback. */
  thumb?: LucideIcon;
  /** Rows have parent_id: shown as a tree (children indented under their parent, folded with + and −). */
  tree?: boolean;
}

/** Standard icon in front of each record's name; the user can choose another one in the form. */
const LIST_ICONS: Partial<Record<EntityType, LucideIcon>> = {
  location: MapPin,
  property: House,
  contact: BookUser,
  person: User,
  household: Users,
  account: Landmark,
  payment_channel: CreditCard,
  category: Tag,
};

/** The records behind the dropdowns. Archived records are left out (they can be found in exports). */
const ENTITY_LISTS: EntityList[] = [
  {
    id: "location",
    label: "Rum og placeringer",
    type: "location",
    columns: [
      { key: "name", label: "Navn" },
      { key: "property_name", label: "Bolig" },
      { key: "parent_name", label: "Del af" },
    ],
    search: ["name", "property_name"],
    tree: true,
  },
  { id: "property", label: "Boliger", type: "property", columns: [{ key: "name", label: "Navn" }, { key: "address", label: "Adresse" }], search: ["name", "address"] },
  {
    id: "contact",
    label: "Virksomheder",
    type: "contact",
    // Nested (migration 0020): a department or caseworker is listed right under the company or municipality, indented.
    // Address, CVR number and linked persons: migration 0026.
    columns: [
      { key: "name", label: "Navn" },
      { key: "role", label: "Rolle" },
      { key: "company_type", label: "Type", render: (r) => String(r.company_type ?? "") || optionLabel(CONTACT_KINDS, r.kind) },
      { key: "cvr", label: "CVR" },
      { key: "address", label: "Adresse" },
      { key: "phone", label: "Telefon" },
      { key: "person_names", label: "Personer", render: (r) => names(r.person_names) || "–", group: (r) => namesOf(r.person_names) },
    ],
    search: ["path", "role", "phone", "email", "cvr", "address"],
    tree: true,
  },
  {
    id: "person",
    label: "Personer",
    type: "person",
    columns: [
      { key: "name", label: "Navn" },
      { key: "relation", label: "Relation" },
      { key: "birth_date", label: "Født", render: (r, today) => personBirthText(r, today) || "–" },
      { key: "household_name", label: "Husstand", render: (r) => String(r.household_name ?? (Number(r.household) === 1 ? "Husstanden (ingen valgt)" : "Uden for husstanden")) },
      { key: "contact", label: "Kontakt", render: (r) => personContactText(r) || "–" },
      { key: "company_names", label: "Virksomheder", render: (r) => names(r.company_names) || "–", group: (r) => namesOf(r.company_names) },
    ],
    search: ["name", "relation", "household_name", "phone", "email", "address"],
    thumb: UserRound,
  },
  {
    id: "household",
    label: "Husstande",
    type: "household",
    columns: [
      { key: "name", label: "Navn" },
      { key: "kind", label: "Art", render: (r) => optionLabel(HOUSEHOLD_KINDS, r.kind) },
      { key: "address", label: "Adresse" },
      { key: "persons", label: "Personer" },
    ],
    search: ["name", "address"],
  },
  { id: "account", label: "Konti", type: "account", columns: [{ key: "name", label: "Navn" }, { key: "bank", label: "Bank" }], search: ["name", "bank"] },
  {
    id: "payment_channel",
    label: "Betalingskanaler",
    type: "payment_channel",
    columns: [
      { key: "name", label: "Navn" },
      { key: "kind", label: "Type", render: (r) => optionLabel(PAYMENT_KINDS, r.kind) },
      { key: "account_name", label: "Konto" },
    ],
    search: ["name", "account_name"],
  },
  {
    id: "category",
    label: "Økonomikategorier",
    type: "category",
    columns: [
      { key: "name", label: "Navn" },
      { key: "parent_name", label: "Under" },
      { key: "kind", label: "Type", render: (r) => optionLabel(fieldsFor("category").find((f) => f.key === "kind")!.options!, r.kind) },
    ],
    search: ["name", "parent_name"],
    tree: true,
  },
];

const FOLD_KEY = (list: string) => `ppm.lists.folded.${list}`;
function readFolded(list: string): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(FOLD_KEY(list)) ?? "[]") as unknown;
    return new Set(Array.isArray(raw) ? raw.map(String) : []);
  } catch {
    return new Set();
  }
}
function writeFolded(list: string, ids: Set<string>) {
  try {
    localStorage.setItem(FOLD_KEY(list), JSON.stringify([...ids]));
  } catch {
    // Storage full or blocked: folding still works for this visit.
  }
}

/** The + / − in front of a row with children: folds its children out and in. */
function TreeToggle({ open, label, disabled, onToggle }: { open: boolean; label: string; disabled?: boolean; onToggle(): void }) {
  const what = open ? "Fold sammen" : "Fold ud";
  return (
    <button
      type="button"
      className="tree-toggle tree-plus"
      aria-expanded={open}
      aria-label={`${what}: ${label}`}
      title={disabled ? "Alt er foldet ud, mens du søger eller filtrerer" : what}
      disabled={disabled}
      onClick={(e) => {
        // Folding does not select the row.
        e.stopPropagation();
        onToggle();
      }}
    >
      {open ? <Minus size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
    </button>
  );
}

/** The text a cell shows (also what the column menu sorts and filters on). */
const cellText = (c: Column, r: Row, today: string) => (c.render ? c.render(r, today) : String(r[c.key] ?? "–"));

/** "Lister": see and edit the records and value lists that fill the dropdowns. */
export function Lists() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? ENTITY_LISTS[0]!.id;
  return (
    <section>
      <PageHeader module="lists" />
      <p className="small muted">Her ser og retter du de poster og værdier, som rullelisterne i formularerne henter fra. Nye kan også oprettes direkte i en rulleliste med "+ Ny …".</p>
      <Tabs
        active={tab}
        onChange={(id) => setParams({ tab: id })}
        tabs={[
          ...ENTITY_LISTS.map((l) => ({ id: l.id, label: l.label, content: () => <EntityListTab key={l.id} list={l} /> })),
          ...TEXT_LISTS.map((l) => ({ id: l.key, label: l.label, content: () => <TextListTab key={l.key} listKey={l.key} /> })),
          { id: "codes", label: "Faste værdier", content: () => <CodeListsTab /> },
        ]}
      />
    </section>
  );
}

function EntityListTab({ list }: { list: EntityList }) {
  const { archive, env } = useSession();
  const today = env.clock.today();
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // A company can get a record under it (a department, or a caseworker under the municipality, migration 0020).
  const [under, setUnder] = useState<Row | null>(null);
  // Tree lists keep the hierarchy by default: sorting orders siblings, filtering keeps the parents of a match.
  const [asTree, setAsTree] = useState(true);
  const tree = !!list.tree && asTree;
  // Folded rows (their children are hidden). Remembered per list on this computer, like the column layout.
  const [folded, setFolded] = useState<Set<string>>(() => readFolded(list.id));
  const fold = (ids: Set<string>) => {
    setFolded(ids);
    writeFolded(list.id, ids);
  };
  const rows = useQuery({ queryKey: [list.type, "lists", list.id], queryFn: () => masterListRows(archive.db, list.id) });
  const data = useMemo(() => rows.data ?? [], [rows.data]);
  // The shared Excel-style menu in each column header (sort, text filter, checklist, clear filter).
  const columns = useMemo(
    (): ColumnDef<Row>[] => list.columns.map((c) => ({ key: c.key, label: c.label, text: (r: Row) => cellText(c, r, today), ...(c.group ? { group: c.group } : {}) })),
    [list, today],
  );
  const table = useColumnTable(data, columns, { id: `list_${list.id}` });
  // Rows with children get a + / − button in front of the name.
  const parents = useMemo(() => new Set(data.filter((r) => r.parent_id != null && r.parent_id !== "").map((r) => String(r.parent_id))), [data]);
  const filtering = !!q || table.filtering;
  const ordered = ((): (Row & { depth: number; match: boolean })[] => {
    const keep = (r: Row) => includesText(r, list.search, q) && table.keep(r);
    if (tree) return treeOrder(data, { compare: table.compare, keep });
    const flat = data.filter(keep).map((r): Row & { depth: number; match: boolean } => ({ ...r, depth: 0, match: true }));
    // A tree list shown flat is sorted by name until another column is chosen; other lists keep their order.
    const flatCompare = table.compare ?? (list.tree ? comparator(columns[0]!, 1) : undefined);
    return flatCompare ? flat.sort(flatCompare) : flat;
  })();
  // While searching or filtering every match is shown, so a folded parent never hides a hit.
  const shown = tree && !filtering ? hideFolded(ordered, folded) : ordered;
  const canFold = tree && parents.size > 0;
  const toggle = (id: string) => {
    const next = new Set(folded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    fold(next);
  };
  const sel = shown.find((r) => r.id === selected) ?? null;
  const singular = TYPE_SINGULAR[list.type] ?? list.type;
  const thumbs = useThumbnails(list.thumb ? list.type : "");
  const icons = useRecordIcons(list.type);
  return (
    <div>
      <TableToolbar
        search={q}
        onSearch={setQ}
        table={table}
        total={data.length}
        shown={ordered.filter((r) => r.match).length}
        noun={list.label.toLowerCase()}
        placeholder={`Søg i ${list.label.toLowerCase()}`}
        actions={
          <TextIconButton icon={Plus} className="primary" onClick={() => setCreating(true)} disabled={archive.readOnly}>
            {newLabel(list.type)}
          </TextIconButton>
        }
      >
        {list.tree && (
          <label className="row tight" style={{ marginBottom: 0 }}>
            <input type="checkbox" checked={asTree} onChange={(e) => setAsTree(e.target.checked)} />
            Vis som træ
          </label>
        )}
        {canFold && (
          <>
            <button type="button" className="link" onClick={() => fold(new Set())} disabled={filtering}>
              Fold alle ud
            </button>
            <button type="button" className="link" onClick={() => fold(new Set(parents))} disabled={filtering}>
              Fold alle sammen
            </button>
          </>
        )}
      </TableToolbar>
      <div className="split">
        <table className="list">
          <thead>
            <tr>
              {list.thumb && <th aria-label="Billede" />}
              {table.heads()}
            </tr>
          </thead>
          <tbody>
            <QueryRow query={rows} what="Listen" span={table.span} />
            {shown.map((r) => {
              const id = String(r.id);
              const hasChildren = tree && parents.has(id);
              const open = filtering || !folded.has(id);
              const row = rowProps(r.id === selected, () => setSelected(id));
              return (
              <tr
                key={id}
                {...row}
                onKeyDown={(e) => {
                  // Arrow right / left fold out and in, as in a file tree.
                  if (hasChildren && !filtering && e.target === e.currentTarget && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
                    e.preventDefault();
                    if ((e.key === "ArrowRight") !== open) toggle(id);
                    return;
                  }
                  row.onKeyDown(e);
                }}
                className={[r.id === selected ? "selected" : "", r.match ? "" : "tree-context"].filter(Boolean).join(" ")}
              >
                {list.thumb && (
                  <td>
                    <RowThumb doc={thumbs?.get(String(r.id))} icon={list.thumb} custom={icons?.get(String(r.id))} />
                  </td>
                )}
                <Cells table={table}>
                  {list.columns.map((c, i) => {
                    const text = cellText(c, r, today);
                    // In tree view the name is indented one step per level, after a + / − button (or an
                    // empty space of the same width), so names on the same level line up in every list.
                    const treeCell = tree && i === 0;
                    const name = !list.thumb && i === 0 ? (
                      <span className="with-thumb">
                        <RowThumb icon={LIST_ICONS[list.type]} custom={icons?.get(id)} small />
                        <span className="text">{text}</span>
                      </span>
                    ) : (
                      text
                    );
                    if (!treeCell) return <td key={c.key}>{name}</td>;
                    return (
                      <td key={c.key}>
                        <span className="tree-cell" style={{ paddingLeft: `${r.depth * 1.25}rem` }}>
                          {hasChildren ? (
                            <TreeToggle open={open} label={text} disabled={filtering} onToggle={() => toggle(id)} />
                          ) : (
                            <span className="tree-toggle" aria-hidden="true" />
                          )}
                          {name}
                        </span>
                      </td>
                    );
                  })}
                </Cells>
              </tr>
              );
            })}
            <NoMatchRow span={table.span + (list.thumb ? 1 : 0)} noun={list.label.toLowerCase()} show={filtering && shown.length === 0} />
            {!filtering && shown.length === 0 && (
              <tr className="no-match">
                <td colSpan={table.span + (list.thumb ? 1 : 0)} className="muted">
                  Ingen {list.label.toLowerCase()}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {sel && (
          <DetailPanel
            key={String(sel.id)}
            title={String(sel.name)}
            onClose={() => setSelected(null)}
            actions={<ArchiveButton type={list.type} id={String(sel.id)} label={singular.charAt(0).toUpperCase() + singular.slice(1)} onDone={() => setSelected(null)} />}
          >
            {list.type === "person" && <PersonPhoto personId={String(sel.id)} name={String(sel.name)} />}
            {list.type === "contact" && (
              <p className="small">
                <button type="button" className="link" onClick={() => setUnder(sel)} disabled={archive.readOnly}>
                  + Ny under {String(sel.name)}
                </button>
              </p>
            )}
            {ATTACHABLE.has(list.type) ? (
              <Tabs
                tabs={[
                  { id: "info", label: "Oplysninger", content: () => <RecordForm type={list.type} row={sel} /> },
                  { id: "docs", label: "Bilag", content: () => <DocumentsTab targetType={list.type as never} targetId={String(sel.id)} roles={["contract", "letter", "certificate", "warranty", "invoice", "receipt", "photo", "other"]} /> },
                ]}
              />
            ) : (
              <RecordForm type={list.type} row={sel} />
            )}
          </DetailPanel>
        )}
      </div>
      {under && (
        <Modal title={`Ny under ${String(under.name)}`} onClose={() => setUnder(null)}>
          <EntityForm
            type="contact"
            defaults={{ kind: under.kind, parent_id: under.id }}
            onSaved={(r) => {
              setUnder(null);
              setSelected(String(r.id));
            }}
            onCancel={() => setUnder(null)}
          />
        </Modal>
      )}
      {creating && (
        <Modal title={newLabel(list.type)} onClose={() => setCreating(false)}>
          <RecordForm
            type={list.type}
            onSaved={(r) => {
              setCreating(false);
              setSelected(String(r.id));
            }}
            onCancel={() => setCreating(false)}
          />
        </Modal>
      )}
    </div>
  );
}

/**
 * The form of a record in a list. A person also gets the companies they belong to (migration 0026),
 * saved together with the form.
 */
function RecordForm({ type, row, onSaved, onCancel }: { type: EntityType; row?: Row; onSaved?(r: Row): void; onCancel?(): void }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const isPerson = type === "person";
  const linked = useQuery({
    queryKey: ["person_company", row?.id ?? ""],
    queryFn: () => companyIdsOfPerson(session.archive.db, String(row!.id)),
    enabled: isPerson && !!row,
  });
  const [companies, setCompanies] = useState<string[] | null>(null);
  const current = companies ?? linked.data ?? [];
  if (!isPerson) return <EntityForm type={type} row={row} invalidate={[[type]]} onSaved={onSaved} onCancel={onCancel} />;
  if (row && !linked.data) return null;
  return (
    <EntityForm
      type={type}
      row={row}
      invalidate={[[type]]}
      renderAfter={(key) => (key === "address" ? <CompanyPicker value={current} onChange={setCompanies} /> : null)}
      onSaved={async (saved) => {
        if (companies !== null) {
          try {
            await setPersonCompanies(session.ctx(), String(saved.id), companies);
            setCompanies(null);
          } catch (e) {
            toast(errorText(e), "error");
          }
          await qc.invalidateQueries({ queryKey: ["person_company"] });
          await qc.invalidateQueries({ queryKey: ["person"] });
          await qc.invalidateQueries({ queryKey: ["contact"] });
        }
        onSaved?.(saved);
      }}
      onCancel={onCancel}
    />
  );
}

type TextListValue = Awaited<ReturnType<typeof textListValues>>[number];
const TEXT_LIST_COLUMNS: ColumnDef<TextListValue>[] = [
  { key: "value", label: "Værdi", text: (v) => v.value },
  { key: "used", label: "Bruges af", type: "number", num: true, text: (v) => String(v.used), value: (v) => v.used },
];

function TextListTab({ listKey }: { listKey: string }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState("");
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null);
  const values = useQuery({ queryKey: ["lists", listKey], queryFn: () => textListValues(session.archive.db, listKey) });
  const refresh = () => qc.invalidateQueries();
  const run = useMutation({
    mutationFn: (f: () => Promise<unknown>) => f(),
    onSuccess: refresh,
    onError: (e) => toast(errorText(e), "error"),
  });
  const ro = session.archive.readOnly;
  const table = useColumnTable(values.data ?? [], TEXT_LIST_COLUMNS, { id: `text_list_${listKey}` });
  return (
    <div>
      <form
        className="row filters"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          run.mutate(() => addTextListValue(session.ctx(), listKey, text).then(() => setText("")));
        }}
      >
        <label style={{ marginBottom: 0 }}>
          Ny værdi
          <input value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <TextIconButton icon={Plus} type="submit" className="primary" disabled={ro || !text.trim()}>
          Tilføj
        </TextIconButton>
      </form>
      <table className="list compact">
        <thead>
          <tr>
            {table.heads()}
            <th aria-label="Handlinger" />
          </tr>
        </thead>
        <tbody>
          <QueryRow query={values} what="Værdierne" span={table.span} />
          {table.rows.map((v) => (
            <tr key={v.value}>
              <Cells table={table}>
                <td>
                  {renaming?.from === v.value ? (
                    <form
                      className="row tight"
                      onSubmit={(e) => {
                        e.preventDefault();
                        run.mutate(() => renameTextListValue(session.ctx(), listKey, v.value, renaming.to).then((n) => {
                          setRenaming(null);
                          if (n) toast(`${n} ${n === 1 ? "post er" : "poster er"} opdateret`);
                        }));
                      }}
                    >
                      <input aria-label={`Nyt navn for ${v.value}`} autoFocus value={renaming.to} onChange={(e) => setRenaming({ ...renaming, to: e.target.value })} />
                      <button type="submit" disabled={!renaming.to.trim()}>
                        Gem
                      </button>
                      <button type="button" onClick={() => setRenaming(null)}>
                        Annullér
                      </button>
                    </form>
                  ) : (
                    <>
                      {v.value} {!v.listed && <StatusBadge kind="missing">Kun i data</StatusBadge>}
                    </>
                  )}
                </td>
                <td className="num">{v.used}</td>
              </Cells>
              <td>
                <span className="row tight">
                  <IconButton icon={Pencil} label={`Omdøb ${v.value}`} onClick={() => setRenaming({ from: v.value, to: v.value })} disabled={ro} />
                  <IconButton
                    icon={Trash2}
                    label={v.used ? `${v.value} er i brug og kan ikke slettes` : `Slet ${v.value}`}
                    onClick={() => run.mutate(() => removeTextListValue(session.ctx(), listKey, v.value))}
                    disabled={ro || v.used > 0}
                  />
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted">Omdøbes en værdi, opdateres alle poster, der bruger den. Vælg et eksisterende navn for at lægge to værdier sammen.</p>
    </div>
  );
}
