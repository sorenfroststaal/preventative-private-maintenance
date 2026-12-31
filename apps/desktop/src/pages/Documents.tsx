import { useState } from "react";
import { routeFor } from "../lib/routes";
import { RowThumb } from "../components/RowThumb";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  documentLinkSummaries,
  documentNames,
  documentRoles,
  documentTaxYears,
  exportDocuments,
  exportTaxYear,
  GDPR_LABEL,
  linkDocument,
  linksOfDocument,
  listDocuments,
  MIME_BY_EXT,
  updateEntity,
  type DocumentName,
  type GdprLevel,
  type LinkSummary,
  type Row,
} from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { openFolder, pickFiles } from "../platform/tauri";
import { isMac } from "../platform/os";
import { formatBytes, formatDateTime } from "../lib/format";
import { DocumentFileActions } from "../components/DocumentFileActions";
import { DocumentPreview } from "../components/DocumentPreview";
import { RefSelect } from "../components/EntityForm";
import { includesText, Modal, rowProps } from "../components/ui";
import { DetailPanel } from "../components/DetailPanel";
import { ArchiveButton } from "../components/ArchiveButton";
import { NoMatchRow, TableToolbar } from "../components/TableToolbar";
import { TextIconButton } from "../components/visual";
import { FolderOpen } from "lucide-react";
import { Cells, useColumnTable, type ColumnDef } from "../components/ColumnMenu";
import { DOC_ROLES, optionLabel } from "../lib/entityFields";
import { codeOptions } from "../lib/codeListStore";
import { useInbox, useToast } from "../layout/Shell";
import { FileTypeIcon, PageTitle, StatusBadge } from "../components/visual";
import { askConfirm } from "../components/Confirm";
import { QueryRow } from "../components/QueryState";
import { ArchiveChosen, SelectionBar, useRowSelection } from "../components/Selection";
import { useHide } from "../app/privacy";

const SOURCE_LABEL: Record<string, string> = { drop: "Træk og slip", inbox: "Indbakke", ai: "AI", bank_import: "Bankimport" };

const LINK_TARGETS: [string, string, string][] = [
  ["item", "Genstand", "name"],
  ["event", "Event", "title"],
  ["gift_card", "Gavekort", "title"],
  ["gift", "Gave", "title"],
  ["work_order", "Arbejdsordre", "title"],
  ["vehicle", "Bil", "name"],
  ["policy", "Police", "title"],
  ["property", "Bolig", "name"],
  ["building_part", "Bygningsdel", "name"],
  ["claim", "Skadesag", "description"],
  ["person", "Person", "name"],
  ["contact", "Virksomhed", "name"],
  ["account", "Konto", "name"],
  ["pet", "Husdyr", "name"],
  ["loan", "Lån", "name"],
  ["pension", "Pension", "name"],
  ["testament", "Testamente", "title"],
  ["recurring_expense", "Fast udgift", "name"],
];

const LINK_LABEL: Record<string, string> = Object.fromEntries(LINK_TARGETS.map(([k, l]) => [k, l]));
const FILE_KINDS: [string, string][] = [
  ["pdf", "PDF"],
  ["image", "Billeder"],
  ["mail", "Mails"],
  ["sheet", "Regneark og CSV"],
  ["other", "Andre"],
];
function fileKindOf(ext: string): string {
  const e = ext.toLowerCase();
  if (e === "pdf") return "pdf";
  if (["jpg", "jpeg", "png", "heic", "gif", "webp"].includes(e)) return "image";
  if (["eml", "msg"].includes(e)) return "mail";
  if (["csv", "txt", "xlsx", "xls"].includes(e)) return "sheet";
  return "other";
}

export function Documents({ onImport }: { onImport(paths: string[]): Promise<void> }) {
  const { archive } = useSession();
  const inbox = useInbox();
  const [params, setParams] = useSearchParams();
  const toast = useToast();
  const [unlinkedOnly, setUnlinkedOnly] = useState(params.get("queue") === "1");
  const [q, setQ] = useState("");
  const hide = useHide();
  const docs = useQuery({ queryKey: ["documents", "list", unlinkedOnly], queryFn: async () => hide("document", await listDocuments(archive.db, { unlinkedOnly })) });
  const links = useQuery({ queryKey: ["documents", "link-summaries"], queryFn: () => documentLinkSummaries(archive.db) });
  // Archive names (YYYYMMDD_D00042_Area-Type_Description.ext) are computed from the data, see docname.ts.
  const names = useQuery({ queryKey: ["documents", "names"], queryFn: () => documentNames(archive.db) });
  const nameOf = (d: Row): DocumentName | undefined => names.data?.get(String(d.id));
  const navigate = useNavigate();
  // Tax year: the document's date, else its transaction's, else the import (ønske 19.12.2026).
  const taxYears = useQuery({ queryKey: ["documents", "tax-years"], queryFn: () => documentTaxYears(archive.db) });
  const taxYearOf = (d: Row) => taxYears.data?.get(String(d.id)) ?? null;
  const roles = useQuery({
    queryKey: ["documents", "roles"],
    queryFn: () => documentRoles(archive.db),
  });
  const rolesByDoc = new Map<string, Set<string>>();
  for (const r of roles.data ?? []) rolesByDoc.set(r.document_id, new Set([...(rolesByDoc.get(r.document_id) ?? []), r.role]));
  const linksOf = (d: Row) => links.data?.get(String(d.id)) ?? [];
  const all = docs.data ?? [];
  const filtered = all.filter((d) => includesText(d, ["title", "filename", "extracted_text"], q) || includesText({ name: nameOf(d)?.name ?? "" }, ["name"], q));
  // Sort and filter in each column header (Excel-style), as in every other table; links are filtered by kind (Genstand, Police …).
  const linkKind = (l: LinkSummary) => (l.type.startsWith("health_") ? "Helbred" : l.type === "recipe" ? "Opskrift" : (LINK_LABEL[l.type] ?? l.type));
  const rolesOf = (d: Row) => [...(rolesByDoc.get(String(d.id)) ?? [])].map((r) => optionLabel(DOC_ROLES, r));
  const componentsOf = (d: Row) => [...new Set(linksOf(d).filter((l) => l.parent).map((l) => l.name))];
  const gdprOf = (d: Row) => {
    const g = nameOf(d)?.gdpr;
    return g ? GDPR_LABEL[g] : "";
  };
  const columns: ColumnDef<Row>[] = [
    { key: "title", label: "Titel", text: (d) => String(d.title ?? d.filename) },
    { key: "category", label: "Kategori", text: (d) => rolesOf(d).join(", "), group: (d) => rolesOf(d) },
    { key: "filetype", label: "Filtype", text: (d) => optionLabel(FILE_KINDS, fileKindOf(String(d.ext))) },
    { key: "size", label: "Størrelse", type: "number", num: true, text: (d) => formatBytes(Number(d.size_bytes)), value: (d) => Number(d.size_bytes) },
    { key: "source", label: "Kilde", text: (d) => SOURCE_LABEL[String(d.source)] ?? String(d.source) },
    { key: "created", label: "Importeret", type: "date", text: (d) => formatDateTime(String(d.created_at)), value: (d) => String(d.created_at) },
    { key: "taxyear", label: "Skatteår", type: "number", text: (d) => String(taxYearOf(d) ?? ""), value: (d) => taxYearOf(d), descFirst: true },
    { key: "gdpr", label: "GDPR", text: gdprOf },
    { key: "component", label: "Komponent", text: (d) => componentsOf(d).join(", "), group: (d) => componentsOf(d) },
    {
      key: "links",
      label: "Koblinger",
      text: (d) => linksOf(d).map((l) => `${linkKind(l)} ${l.name}`).join(", "),
      value: (d) => {
        const ls = linksOf(d);
        return ls.length === 0 ? null : `${LINK_LABEL[ls[0]!.type] ?? ls[0]!.type} ${ls[0]!.name}`;
      },
      group: (d) => [...new Set(linksOf(d).map(linkKind))],
    },
  ];
  const table = useColumnTable(filtered, columns, { id: "documents", sort: { key: "created", dir: -1 } });
  const rows = table.rows;
  const filtering = Boolean(q || unlinkedOnly || table.filtering);
  const selectedId = params.get("id");
  const selected = docs.data?.find((d) => d.id === selectedId);
  const chosen = useRowSelection(rows.map((d) => ({ id: String(d.id), name: String(d.title ?? d.filename) })));

  const openInbox = () => {
    const dir = archive.path("indbakke");
    openFolder(dir).catch((e: unknown) => toast(errorText(e), "error"));
  };

  async function choose() {
    const files = await pickFiles("Vælg filer der skal importeres", { filterName: "Bilag", extensions: Object.keys(MIME_BY_EXT), multiple: true });
    if (files.length) await onImport(files);
  }

  return (
    <section>
      <div className="page-header">
        <PageTitle module="documents" />
        <div className="row">
          <ExportTaxYearButton years={taxYears.data} names={names.data} />
          <ExportDocumentsButton names={names.data} />
          <button className="primary" onClick={choose} disabled={archive.readOnly}>
            Importér filer…
          </button>
        </div>
      </div>
      <div className="dropzone">
        <span aria-hidden="true">
          Træk PDF-filer, billeder eller mails ind hvor som helst i vinduet – eller læg dem i arkivets mappe <code>indbakke</code>. Alt, der lægges i indbakken, kommer i importkøen.
        </span>
        <TextIconButton icon={FolderOpen} onClick={openInbox}>
          Åbn indbakken i {isMac() ? "Finder" : "Stifinder"}
        </TextIconButton>
      </div>
      {inbox.unsupported.length > 0 && (
        <div className="warning" role="alert">
          Filer i indbakken, der ikke understøttes og bliver liggende: {inbox.unsupported.join(", ")}
        </div>
      )}
      <TableToolbar
        search={q}
        onSearch={setQ}
        table={table}
        total={all.length}
        shown={rows.length}
        noun="dokumenter"
        placeholder="Søg i titel og tekst"
        onReset={() => setUnlinkedOnly(false)}
      >
        <label className="inline">
          <input type="checkbox" checked={unlinkedOnly} onChange={(e) => setUnlinkedOnly(e.target.checked)} /> Importkø (uden kobling)
        </label>
      </TableToolbar>
      <SelectionBar count={chosen.ids.length} noun="dokumenter" onClear={chosen.clear}>
        <ArchiveChosen type="document" ids={chosen.ids} one="dokument" many="dokumenter" onDone={chosen.clear} />
      </SelectionBar>
      <div className="split">
        <table className="list" aria-label="Dokumenter">
          <thead>
            <tr>
              {chosen.head()}
              {table.heads()}
            </tr>
          </thead>
          <tbody>
            <QueryRow query={docs} what="Dokumenterne" span={table.span + 1} />
            {rows.map((d) => (
              <tr
                key={String(d.id)}
                {...rowProps(d.id === selectedId, () => setParams({ id: String(d.id), ...(unlinkedOnly ? { queue: "1" } : {}) }))}
                className={chosen.rowClass(String(d.id), d.id === selectedId)}
              >
                {chosen.cell(String(d.id), String(d.title ?? d.filename))}
                <Cells table={table}>
                  <td>
                    <span className="with-thumb">
                      {["jpg", "jpeg", "png"].includes(String(d.ext)) ? (
                        <RowThumb doc={{ id: String(d.id), sha256: String(d.sha256), ext: String(d.ext), mime: String(d.mime) }} />
                      ) : (
                        <span className="row-thumb" aria-hidden="true">
                          <FileTypeIcon ext={String(d.ext)} size={20} />
                        </span>
                      )}
                      <span className="text">
                        {String(d.title ?? d.filename)} <GdprBadge level={nameOf(d)?.gdpr} />
                        <div className="small muted archive-name" title={`Oprindeligt filnavn: ${String(d.filename)}`}>
                          {nameOf(d)?.name ?? String(d.filename)}
                        </div>
                      </span>
                    </span>
                  </td>
                  <td>{rolesOf(d).join(", ") || "–"}</td>
                  <td>{optionLabel(FILE_KINDS, fileKindOf(String(d.ext)))}</td>
                  <td className="num">{formatBytes(Number(d.size_bytes))}</td>
                  <td>{SOURCE_LABEL[String(d.source)] ?? String(d.source)}</td>
                  <td>{formatDateTime(String(d.created_at))}</td>
                  <td>{taxYearOf(d) ?? "–"}</td>
                  <td>{gdprOf(d) || "–"}</td>
                  <td>{componentsOf(d).join(", ") || "–"}</td>
                  <td>
                    <LinkChips links={links.data?.get(String(d.id)) ?? []} onOpen={(l) => navigate(routeFor(l.type, l.id))} />
                  </td>
                </Cells>
              </tr>
            ))}
            <NoMatchRow span={table.span + 1} noun="dokumenter" show={filtering && rows.length === 0} />
            {!filtering && rows.length === 0 && docs.data && (
              <tr className="no-match">
                <td colSpan={table.span + 1} className="muted">
                  Ingen dokumenter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {selected && (
          <DetailPanel key={String(selected.id)} title={String(selected.title ?? selected.filename)} label="Dokument"
            wide
            onClose={() => setParams(unlinkedOnly ? { queue: "1" } : {})}
            actions={<ArchiveButton type="document" id={String(selected.id)} label="Dokumentet" onDone={() => setParams(unlinkedOnly ? { queue: "1" } : {})} />}
          >
            <DocumentFileActions doc={selected} />
            <NamePanel doc={selected} name={nameOf(selected)} />
            <LinkPanel doc={selected} roles={[...(rolesByDoc.get(String(selected.id)) ?? [])]} />
            <DocumentPreview doc={selected} />
          </DetailPanel>
        )}
      </div>
    </section>
  );
}

function LinkPanel({ doc, roles }: { doc: Row; roles: string[] }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [type, setType] = useState("item");
  const [target, setTarget] = useState("");
  const [role, setRole] = useState("receipt");
  const labelCol = LINK_TARGETS.find(([k]) => k === type)![2];
  const links = useQuery({
    queryKey: ["documents", "links", doc.id],
    queryFn: () => linksOfDocument(session.archive.db, String(doc.id)),
  });
  return (
    <fieldset disabled={session.archive.readOnly}>
      <legend>Kobling {roles.length ? `(${roles.map((r) => optionLabel(DOC_ROLES, r)).join(", ")})` : ""}</legend>
      <p className="small muted">{links.data?.length ? `Koblet til ${links.data.length} post(er).` : "Ikke koblet til noget endnu."}</p>
      <div className="row">
        <label>
          Type
          <select value={type} onChange={(e) => (setType(e.target.value), setTarget(""))}>
            {LINK_TARGETS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          Post
          <RefSelect type={type as never} labelCol={labelCol} value={target} onChange={setTarget} />
        </label>
        <label>
          Kategori
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            {codeOptions(DOC_ROLES, role).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={!target}
          onClick={async () => {
            try {
              await linkDocument(session.ctx(), { document_id: String(doc.id), target_type: type as never, target_id: target, role: role as never });
              await qc.invalidateQueries({ queryKey: ["documents"] });
              await qc.invalidateQueries({ queryKey: ["dashboard"] });
              toast("Dokumentet er koblet");
            } catch (e) {
              toast(errorText(e), "error");
            }
          }}
        >
          Kobl
        </button>
      </div>
    </fieldset>
  );
}

const TYPE_LABEL: Record<string, string> = {
  ...Object.fromEntries(LINK_TARGETS.map(([k, l]) => [k, l])),
  location: "Rum",
  item_part: "Reservedel",
  bank_transaction: "Postering",
  task_occurrence: "Opgave",
  recipe: "Opskrift",
};

/** What a document is linked to: up to two chips that open the record, then "+n". */
function LinkChips({ links, onOpen }: { links: LinkSummary[]; onOpen(l: LinkSummary): void }) {
  if (links.length === 0) return <StatusBadge kind="missing">Ingen</StatusBadge>;
  const shown = links.slice(0, 2);
  return (
    <span className="link-chips">
      {shown.map((l) => (
        <button
          key={`${l.type}:${l.id}:${l.role}`}
          type="button"
          className="link-chip"
          title={`${TYPE_LABEL[l.type] ?? l.type}: ${l.name} (${optionLabel(DOC_ROLES, l.role)})`}
          onClick={(e) => {
            e.stopPropagation();
            if (!l.type.startsWith("health_")) onOpen(l);
          }}
        >
          <span className="muted">{TYPE_LABEL[l.type] ?? (l.type.startsWith("health_") ? "Helbred" : l.type)}:</span> {l.name}
        </button>
      ))}
      {links.length > 2 && (
        <span className="small muted" title={links.slice(2).map((l) => `${TYPE_LABEL[l.type] ?? l.type}: ${l.name}`).join("\n")}>
          +{links.length - 2}
        </span>
      )}
    </span>
  );
}

function GdprBadge({ level }: { level: GdprLevel | undefined }) {
  if (!level || level === "none") return null;
  return (
    <StatusBadge kind="private" title={GDPR_LABEL[level]}>
      {level === "sensitive" ? "GDPR -F" : "GDPR -P"}
    </StatusBadge>
  );
}

/** Archive name, original file name and the GDPR level, which the user can raise but not lower. */
function NamePanel({ doc, name }: { doc: Row; name: DocumentName | undefined }) {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const floor = (doc.gdpr as GdprLevel | null) ?? "none";
  const levels = Object.keys(GDPR_LABEL) as GdprLevel[];
  const computed = name?.gdpr ?? floor;
  return (
    <fieldset disabled={session.archive.readOnly}>
      <legend>Arkivnavn</legend>
      <p>
        <code className="archive-name">{name?.name ?? String(doc.filename)}</code>
      </p>
      <p className="small muted">Oprindeligt filnavn: {String(doc.filename)}. Navnet følger dokumentets dato og første kobling; nummeret {name?.docNo} ændrer sig aldrig.</p>
      <label>
        Mindste GDPR-markering
        <select
          value={floor}
          onChange={async (e) => {
            try {
              await updateEntity(session.ctx(), "document", String(doc.id), { gdpr: e.target.value as GdprLevel });
              await qc.invalidateQueries({ queryKey: ["documents"] });
            } catch (err) {
              toast(errorText(err), "error");
            }
          }}
        >
          {levels.map((k) => (
            <option key={k} value={k}>
              {GDPR_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      {/* The level found from links and text is a minimum: choosing a lower one changes nothing. */}
      <p className="small muted">Gældende markering: {GDPR_LABEL[computed]}. Appen hæver den selv ud fra koblinger og CPR- eller kontonumre i teksten.</p>
    </fieldset>
  );
}

/** Copies all documents with their archive names to eksport/dokumenter/<Område>/. -F documents need a confirmation. */
function ExportDocumentsButton({ names }: { names: Map<string, DocumentName> | undefined }) {
  const session = useSession();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const sensitive = [...(names?.values() ?? [])].filter((n) => n.gdpr === "sensitive").length;
  return (
    <button
      disabled={busy || !names?.size}
      onClick={async () => {
        const includeSensitive =
          sensitive > 0 &&
          (await askConfirm({
            title: "Kopiér også følsomme dokumenter?",
            message: `${sensitive} dokument(er) er markeret -F (følsomme oplysninger, fx helbred). Skal de også kopieres til eksport-mappen?`,
            confirmLabel: "Kopiér også dem",
            cancelLabel: "Udelad dem",
          }));
        setBusy(true);
        try {
          const r = await exportDocuments(session.env, session.archive, { includeSensitive });
          const parts = [`${r.written.length} dokument(er) er gemt i eksport/dokumenter/`];
          if (r.skipped.length) parts.push(`${r.skipped.length} fandtes allerede`);
          if (r.sensitiveLeftOut) parts.push(`${r.sensitiveLeftOut} følsomme blev udeladt`);
          toast(parts.join(", ") + ".");
        } catch (e) {
          toast(errorText(e), "error");
        } finally {
          setBusy(false);
        }
      }}
    >
      Eksportér dokumenter
    </button>
  );
}

/** Dokumenter › Eksportér skatteår (ønske 19.12.2026): one tax year's documents to eksport/skatteaar/<år>/. */
function ExportTaxYearButton({ years, names }: { years: Map<string, number> | undefined; names: Map<string, DocumentName> | undefined }) {
  const session = useSession();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const counts = new Map<number, number>();
  for (const y of years?.values() ?? []) counts.set(y, (counts.get(y) ?? 0) + 1);
  const list = [...counts.entries()].sort((a, b) => b[0] - a[0]);
  const [year, setYear] = useState<number | null>(null);
  const chosen = year ?? list[0]?.[0] ?? null;
  const sensitive = chosen == null ? 0 : [...(years?.entries() ?? [])].filter(([id, y]) => y === chosen && names?.get(id)?.gdpr === "sensitive").length;
  return (
    <>
      <button disabled={!list.length} onClick={() => setOpen(true)}>
        Eksportér skatteår…
      </button>
      {open && chosen != null && (
        <Modal title="Eksportér bilag for et skatteår" onClose={() => setOpen(false)}>
          <label>
            Skatteår
            <select value={chosen} onChange={(e) => setYear(Number(e.target.value))}>
              {list.map(([y, n]) => (
                <option key={y} value={y}>
                  {y} ({n} {n === 1 ? "dokument" : "dokumenter"})
                </option>
              ))}
            </select>
          </label>
          <p className="small muted">
            Året er dokumentets dato, ellers datoen på den postering, det hører til, ellers importdatoen. Ret datoen på dokumentet, hvis det hører til et andet år. Filerne
            kopieres med arkivnavne til <code>eksport/skatteaar/{chosen}/</code>, sorteret efter område, fx til revisoren eller selvangivelsen.
          </p>
          <button
            className="primary"
            disabled={busy}
            onClick={async () => {
              const includeSensitive =
                sensitive > 0 &&
                (await askConfirm({
                  title: "Kopiér også følsomme dokumenter?",
                  message: `${sensitive} dokument(er) fra ${chosen} er markeret -F (følsomme oplysninger, fx helbred). Skal de også kopieres?`,
                  confirmLabel: "Kopiér også dem",
                  cancelLabel: "Udelad dem",
                }));
              setBusy(true);
              try {
                const r = await exportTaxYear(session.env, session.archive, chosen, { includeSensitive });
                const parts = [`${r.written.length} dokument(er) fra ${chosen} er gemt i eksport/skatteaar/${chosen}/`];
                if (r.skipped.length) parts.push(`${r.skipped.length} fandtes allerede`);
                if (r.sensitiveLeftOut) parts.push(`${r.sensitiveLeftOut} følsomme blev udeladt`);
                toast(parts.join(", ") + ".");
                setOpen(false);
              } catch (e) {
                toast(errorText(e), "error");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Kopierer…" : "Eksportér"}
          </button>
        </Modal>
      )}
    </>
  );
}
