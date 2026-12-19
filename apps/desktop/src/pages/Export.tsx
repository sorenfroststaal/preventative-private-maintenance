import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { exportAllJson, exportIcs, exportTableCsv, exportTableJson, exportWorkbook, exportXlsx, xlsxExportTables } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { openFolder, pickDirectory, revealFile } from "../platform/tauri";
import { isMac } from "../platform/os";
import { PageHeader } from "../components/visual";
import { BusyIndicator, nextPaint } from "../components/QueryState";
import { AnnualReportPanel } from "../components/AnnualReport";

const DOCS_SUBFOLDER = "Dokumenter";

/**
 * Eksport (wish 09.12.2026): the whole program as one Excel workbook (a sheet per table, links across
 * tables, optionally every document copied to a folder of the user's choice), or one list on its own.
 * Everything is written to a folder the user picks; the default is the archive's folder "eksport".
 */
export function Export() {
  const session = useSession();
  const toast = useToast();
  const fs = session.env.fs;
  const defaultFolder = session.archive.path("eksport");
  const [folder, setFolder] = useState(defaultFolder);
  const [withDocs, setWithDocs] = useState(true);
  // null: the subfolder "Dokumenter" beside the workbook.
  const [docsFolder, setDocsFolder] = useState<string | null>(null);
  const [table, setTable] = useState("bank_transaction");
  const [fullHealth, setFullHealth] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // The panel the running or last export came from, so its spinner and result show there.
  const [where, setWhere] = useState<"all" | "list" | "other">("all");
  const [result, setResult] = useState<{ text: string; path: string } | null>(null);
  const tables = useQuery({ queryKey: ["export", "xlsx-tables"], queryFn: () => xlsxExportTables(session.archive.db) });
  const stamp = session.env.clock.today().replace(/-/g, "");
  const docsTarget = docsFolder ?? fs.join(folder, DOCS_SUBFOLDER);
  const label = tables.data?.find((t) => t.table === table)?.label ?? table;

  const choose = async (title: string, set: (p: string) => void) => {
    const p = await pickDirectory(title).catch(() => null);
    if (p) set(p);
  };

  const run = async (panel: "all" | "list" | "other", what: string, f: () => Promise<{ text: string; path: string }>) => {
    if (busy) return;
    setWhere(panel);
    setBusy(what);
    setResult(null);
    try {
      await nextPaint();
      await fs.mkdirp(folder);
      const r = await f();
      setResult(r);
      toast(r.text);
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(null);
    }
  };
  /** "Åbn mappe": opens the folder in Stifinder / Finder; it is created first if it does not exist yet. */
  const openDir = async (path: string) => {
    try {
      await fs.mkdirp(path);
      await openFolder(path);
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  const saveText = async (name: string, text: string) => {
    const path = fs.join(folder, name);
    await fs.writeText(path, text);
    return { text: `Gemt: ${path}`, path };
  };
  const saveBytes = async (name: string, bytes: Uint8Array) => {
    const path = fs.join(folder, name);
    await fs.writeFile(path, bytes);
    return { text: `Gemt: ${path}`, path };
  };

  const status = (panel: typeof where) =>
    where !== panel ? null : busy ? (
      <BusyIndicator text={busy} />
    ) : result ? (
      <p className="small export-result" role="status">
        {result.text}{" "}
        <button type="button" className="link" onClick={() => void revealFile(result.path).catch(() => undefined)}>
          Vis i {isMac() ? "Finder" : "Stifinder"}
        </button>
      </p>
    ) : null;

  return (
    <section>
      <PageHeader module="export" />
      <div className="panel">
        <h2>Gem i mappe</h2>
        <div className="row export-folder">
          <input readOnly aria-label="Mappe til eksporten" value={folder} title={folder} />
          <button type="button" onClick={() => choose("Vælg hvor eksporten skal gemmes", setFolder)}>
            Vælg mappe…
          </button>
          <button type="button" aria-label="Åbn mappen til eksporten" onClick={() => void openDir(folder)}>
            Åbn mappe
          </button>
          {folder !== defaultFolder && (
            <button type="button" className="link" onClick={() => setFolder(defaultFolder)}>
              Brug arkivets eksportmappe
            </button>
          )}
        </div>
        <p className="small muted">Alt, du eksporterer her, gemmes i denne mappe. Dine data er aldrig låst til programmet.</p>
      </div>

      <div className="panel">
        <h2>Hele PPM som Excel</h2>
        <p className="small muted">
          Én Excel-fil med et oversigtsark og et ark for hver tabel. Når en række henviser til en anden tabel (fx en genstands rum, en posterings kategori eller
          et dokuments genstand), står der navnet, og du kan klikke dig videre til rækken. Beløb står i kroner og datoer som datoer.
        </p>
        <label className="inline">
          <input type="checkbox" checked={withDocs} onChange={(e) => setWithDocs(e.target.checked)} /> Kopiér alle dokumenter (bilag) med, og lav links til dem i
          Excel-filen
        </label>
        {withDocs && (
          <div className="row export-folder">
            <input readOnly aria-label="Mappe til dokumenterne" value={docsTarget} title={docsTarget} />
            <button type="button" onClick={() => choose("Vælg mappen til dokumenterne", setDocsFolder)}>
              Vælg mappe…
            </button>
            <button type="button" aria-label="Åbn mappen til dokumenterne" onClick={() => void openDir(docsTarget)}>
              Åbn mappe
            </button>
            {docsFolder && (
              <button type="button" className="link" onClick={() => setDocsFolder(null)}>
                Brug undermappen {DOCS_SUBFOLDER}
              </button>
            )}
          </div>
        )}
        {withDocs && (
          <p className="small muted">
            Ligger dokumentmappen ved siden af Excel-filen, virker linkene også, når mapperne flyttes sammen (fx til en USB-nøgle).
          </p>
        )}
        <button
          className="primary"
          disabled={!!busy}
          onClick={() =>
            run("all", withDocs ? "Eksporterer hele PPM og kopierer dokumenterne…" : "Eksporterer hele PPM…", async () => {
              const r = await exportWorkbook(session.env, session.archive, {
                folder,
                fileName: `PPM-${stamp}.xlsx`,
                exportedAt: session.env.clock.nowIso(),
                documentsFolder: withDocs ? docsTarget : null,
              });
              const docs = withDocs ? ` ${r.documents} dokumenter er kopieret${r.missing ? `, ${r.missing} manglede i arkivet` : ""}.` : "";
              return { text: `Gemt: ${r.path}.${docs}`, path: r.path };
            })
          }
        >
          Eksportér hele PPM til Excel
        </button>
        {status("all")}
      </div>

      <AnnualReportPanel folder={folder} />

      <div className="panel">
        <h2>Én liste</h2>
        <div className="row">
          <label>
            Liste
            <select value={table} onChange={(e) => setTable(e.target.value)}>
              {(tables.data ?? []).map((t) => (
                <option key={t.table} value={t.table}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={!!busy}
            onClick={() =>
              run("list", `Eksporterer ${label} til Excel…`, async () =>
                saveBytes(`${label}-${stamp}.xlsx`.replace(/[<>:"/\\|?*]/g, "_"), await exportXlsx(session.archive.db, { exportedAt: session.env.clock.nowIso(), tables: [table] })),
              )
            }
          >
            Excel
          </button>
          <button disabled={!!busy} onClick={() => run("list", `Eksporterer ${label} som CSV…`, async () => saveText(`${table}-${stamp}.csv`, await exportTableCsv(session.archive.db, table)))}>
            CSV
          </button>
          <button disabled={!!busy} onClick={() => run("list", `Eksporterer ${label} som JSON…`, async () => saveText(`${table}-${stamp}.json`, await exportTableJson(session.archive.db, table)))}>
            JSON
          </button>
        </div>
        <p className="small muted">
          Vil du have en tabel præcis, som du ser den (kun de viste kolonner, sorteret og filtreret), så vælg <em>Eksportér til Excel</em> i tabellens visningsmenu
          øverst til højre i tabellen.
        </p>
        {status("list")}
      </div>

      <div className="panel">
        <h2>Andre formater</h2>
        <div className="row">
          <button
            disabled={!!busy}
            onClick={() => run("other", "Eksporterer hele databasen som JSON…", async () => saveText(`ppm-export-${stamp}.json`, await exportAllJson(session.archive.db, session.env.clock.nowIso())))}
          >
            Alt som JSON
          </button>
          <button
            disabled={!!busy}
            onClick={() =>
              run("other", "Eksporterer kalenderen…", async () =>
                saveText(`ppm-opgaver-${stamp}.ics`, await exportIcs(session.archive.db, { nowIso: session.env.clock.nowIso(), fullHealthTitles: fullHealth })),
              )
            }
          >
            Kalender (ICS)
          </button>
          <label className="inline">
            <input type="checkbox" checked={fullHealth} onChange={(e) => setFullHealth(e.target.checked)} /> Brug fulde titler på helbredsopgaver
          </label>
        </div>
        <p className="small muted">
          Kalenderen indeholder opgaver med dato som heldagsbegivenheder uden noter og bilag. Helbredsopgaver får titlen "Helbred: påmindelse", medmindre du vælger
          andet.
        </p>
        {status("other")}
      </div>

    </section>
  );
}
