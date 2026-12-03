import { useState } from "react";
import { routeFor } from "../lib/routes";
import { RowThumb } from "../components/RowThumb";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  datePeriods,
  documentLinkSummaries,
  documentNames,
  documentRoles,
  exportDocuments,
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
import { pickFiles } from "../platform/tauri";
import { formatBytes, formatDateTime } from "../lib/format";
import { DocumentFileActions } from "../components/DocumentFileActions";
import { DocumentPreview } from "../components/DocumentPreview";
import { RefSelect } from "../components/EntityForm";
import { includesText, rowProps, SearchBox, useSort } from "../components/ui";
import { DOC_ROLES, optionLabel } from "../lib/entityFields";
import { useInbox, useToast } from "../layout/Shell";
import { FileTypeIcon, PageTitle, StatusBadge } from "../components/visual";

const SOURCE_LABEL: Record<string, string> = { drop: "Træk og slip", inbox: "Indbakke", ai: "AI", bank_import: "Bankimport" };

const LINK_TARGETS: [string, string, string][] = [
  ["item", "Genstand", "name"],
  ["work_order", "Arbejdsordre", "title"],
  ["vehicle", "Bil", "name"],
  ["policy", "Police", "title"],
  ["property", "Bolig", "name"],
  ["building_part", "Bygningsdel", "name"],
  ["claim", "Skadesag", "description"],
  ["person", "Person", "name"],
  ["contact", "Kontakt", "name"],
  ["account", "Konto", "name"],
  ["pet", "Husdyr", "name"],
  ["loan", "Lån", "name"],
  ["pension", "Pension", "name"],
  ["testament", "Testamente", "title"],
  ["recurring_expense", "Fast udgift", "name"],
];

type DocSortKey = "title" | "size" | "source" | "created" | "links";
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
  const { archive, env } = useSession();
  const inbox = useInbox();
  const [params, setParams] = useSearchParams();
  const [unlinkedOnly, setUnlinkedOnly] = useState(params.get("queue") === "1");
  const [source, setSource] = useState("");
  const [role, setRole] = useState("");
  const [q, setQ] = useState("");
  const [linkType, setLinkType] = useState("");
  const [fileKind, setFileKind] = useState("");
  const periods = datePeriods(env.clock.today());
  const [period, setPeriod] = useState("all");
  const [gdpr, setGdpr] = useState("");
  const { head, sorted } = useSort<DocSortKey>({ key: "created", dir: -1 }, ["created", "size", "links"]);
  const docs = useQuery({ queryKey: ["documents", "list", unlinkedOnly], queryFn: () => listDocuments(archive.db, { unlinkedOnly }) });
  const links = useQuery({ queryKey: ["documents", "link-summaries"], queryFn: () => documentLinkSummaries(archive.db) });
  // Archive names (YYYYMMDD_D00042_Area-Type_Description.ext) are computed from the data, see docname.ts.
  const names = useQuery({ queryKey: ["documents", "names"], queryFn: () => documentNames(archive.db) });
  const nameOf = (d: Row): DocumentName | undefined => names.data?.get(String(d.id));
  const navigate = useNavigate();
  const roles = useQuery({
    queryKey: ["documents", "roles"],
    queryFn: () => documentRoles(archive.db),
  });
  const rolesByDoc = new Map<string, Set<string>>();
  for (const r of roles.data ?? []) rolesByDoc.set(r.document_id, new Set([...(rolesByDoc.get(r.document_id) ?? []), r.role]));
  const linksOf = (d: Row) => links.data?.get(String(d.id)) ?? [];
  const p = periods.find((x) => x.id === period);
  const filtered = (docs.data ?? []).filter((d) => {
    const day = String(d.created_at).slice(0, 10);
    const ls = linksOf(d);
    return (
      (!source || d.source === source) &&
      (!role || rolesByDoc.get(String(d.id))?.has(role)) &&
      (!linkType || (linkType === "none" ? ls.length === 0 : ls.some((l) => l.type === linkType || (linkType === "health" && l.type.startsWith("health_"))))) &&
      (!fileKind || fileKindOf(String(d.ext)) === fileKind) &&
      (!p?.from || day >= p.from) &&
      (!p?.to || day <= p.to) &&
      (!gdpr || nameOf(d)?.gdpr === gdpr) &&
      (includesText(d, ["title", "filename", "extracted_text"], q) || includesText({ name: nameOf(d)?.name ?? "" }, ["name"], q))
    );
  });
  const rows = sorted(filtered, (d, key) => {
    switch (key) {
      case "size":
        return Number(d.size_bytes);
      case "source":
        return SOURCE_LABEL[String(d.source)] ?? String(d.source);
      case "created":
        return String(d.created_at);
      case "links": {
        const ls = linksOf(d);
        return ls.length === 0 ? null : `${LINK_LABEL[ls[0]!.type] ?? ls[0]!.type} ${ls[0]!.name}`;
      }
      default:
        return String(d.title ?? d.filename);
    }
  });
  const filtering = Boolean(q || source || role || linkType || fileKind || gdpr || period !== "all" || unlinkedOnly);
  const selectedId = params.get("id");
  const selected = docs.data?.find((d) => d.id === selectedId);

  async function choose() {
    const files = await pickFiles("Vælg filer der skal importeres", { filterName: "Bilag", extensions: Object.keys(MIME_BY_EXT), multiple: true });
    if (files.length) await onImport(files);
  }

  return (
    <section>
      <div className="page-header">
        <PageTitle module="documents" />
        <div className="row">
          <ExportDocumentsButton names={names.data} />
          <button className="primary" onClick={choose} disabled={archive.readOnly}>
            Importér filer…
          </button>
        </div>
      </div>
      <div className="dropzone" aria-hidden="true">
        Træk PDF-filer, billeder eller mails ind hvor som helst i vinduet – eller læg dem i arkivets mappe <code>indbakke</code>.
      </div>
      {inbox.unsupported.length > 0 && (
        <div className="warning" role="alert">
          Filer i indbakken, der ikke understøttes og bliver liggende: {inbox.unsupported.join(", ")}
        </div>
      )}
      <div className="row filters">
        <SearchBox value={q} onChange={setQ} placeholder="Søg i titel og tekst" />
        <select aria-label="Kilde" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">Alle kilder</option>
          {Object.entries(SOURCE_LABEL).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <select aria-label="Kategori" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">Alle kategorier</option>
          {DOC_ROLES.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <select aria-label="Koblet til" value={linkType} onChange={(e) => setLinkType(e.target.value)}>
          <option value="">Alle koblinger</option>
          {LINK_TARGETS.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
          <option value="health">Helbred</option>
          <option value="recipe">Opskrift</option>
          <option value="none">Ingen kobling</option>
        </select>
        <select aria-label="Filtype" value={fileKind} onChange={(e) => setFileKind(e.target.value)}>
          <option value="">Alle filtyper</option>
          {FILE_KINDS.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <select aria-label="Importeret" value={period} onChange={(e) => setPeriod(e.target.value)}>
          <option value="all">Importeret når som helst</option>
          {periods
            .filter((x) => x.id !== "all")
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
        </select>
        <select aria-label="GDPR" value={gdpr} onChange={(e) => setGdpr(e.target.value)}>
          <option value="">Alle GDPR-markeringer</option>
          {(Object.keys(GDPR_LABEL) as GdprLevel[]).map((k) => (
            <option key={k} value={k}>
              {GDPR_LABEL[k]}
            </option>
          ))}
        </select>
        <label className="inline">
          <input type="checkbox" checked={unlinkedOnly} onChange={(e) => setUnlinkedOnly(e.target.checked)} /> Importkø (uden kobling)
        </label>
        {filtering && (
          <button
            className="link"
            onClick={() => {
              setQ("");
              setSource("");
              setRole("");
              setLinkType("");
              setFileKind("");
              setPeriod("all");
              setGdpr("");
              setUnlinkedOnly(false);
            }}
          >
            Nulstil filtre
          </button>
        )}
        <span className="small muted">{rows.length === (docs.data ?? []).length ? `${rows.length} dokumenter` : `${rows.length} af ${(docs.data ?? []).length} dokumenter`}</span>
      </div>
      <div className="split">
        <table className="list sortable" aria-label="Dokumenter">
          <thead>
            <tr>
              {head("title", "Titel")}
              {head("size", "Størrelse", { num: true })}
              {head("source", "Kilde")}
              {head("created", "Importeret")}
              {head("links", "Koblinger")}
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr key={String(d.id)} {...rowProps(d.id === selectedId, () => setParams({ id: String(d.id), ...(unlinkedOnly ? { queue: "1" } : {}) }))}>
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
                <td className="num">{formatBytes(Number(d.size_bytes))}</td>
                <td>{SOURCE_LABEL[String(d.source)] ?? String(d.source)}</td>
                <td>{formatDateTime(String(d.created_at))}</td>
                <td>
                  <LinkChips links={links.data?.get(String(d.id)) ?? []} onOpen={(l) => navigate(routeFor(l.type, l.id))} />
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="muted">
                  {filtering ? "Ingen dokumenter passer til filtrene." : "Ingen dokumenter."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {selected && (
          <aside className="detail wide-detail" key={String(selected.id)} aria-label="Dokument">
            <h2>{String(selected.title ?? selected.filename)}</h2>
            <DocumentFileActions doc={selected} />
            <NamePanel doc={selected} name={nameOf(selected)} />
            <LinkPanel doc={selected} roles={[...(rolesByDoc.get(String(selected.id)) ?? [])]} />
            <DocumentPreview doc={selected} />
          </aside>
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
            {DOC_ROLES.map(([k, l]) => (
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
          window.confirm(`${sensitive} dokument(er) er markeret -F (følsomme oplysninger, fx helbred). Skal de også kopieres til eksport-mappen?`);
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
