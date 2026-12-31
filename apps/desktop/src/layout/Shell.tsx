import { closeExpiredDeadlines } from "@ppm/core";
import { onReportedError } from "../app/queryClient";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useMobileAutostart } from "../components/MobilePanel";
import { mobileStatus } from "../platform/tauri";
import { Link, Navigate, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { listen } from "@tauri-apps/api/event";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getCodeListOverrides, getSetting, importDocument, isModuleEnabled, ocrPendingDocuments, pendingDraftGroupCount, scanInbox, type InboxState } from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { Overview } from "../pages/Overview";
import { Tasks } from "../pages/Tasks";
import { Calendar } from "../pages/Calendar";
import { Documents } from "../pages/Documents";
import { Settings } from "../pages/Settings";
import { Export } from "../pages/Export";
import { AiInbox } from "../pages/AiInbox";
import { Home } from "../pages/Home";
import { WorkOrders } from "../pages/WorkOrders";
import { Vehicles } from "../pages/Vehicles";
import { Finance } from "../pages/Finance";
import { FinanceDetail } from "../pages/FinanceDetail";
import { Insurance } from "../pages/Insurance";
import { Health } from "../pages/Health";
import { SearchDialog } from "../components/SearchDialog";
import { UndoToast } from "../components/UndoToast";
import { ConfirmHost } from "../components/Confirm";
import { Food } from "../pages/Food";
import { Lists } from "../pages/Lists";
import { Communication } from "../pages/Communication";
import { Events } from "../pages/Events";
import { Gifts } from "../pages/Gifts";
import { Preparedness } from "../pages/Preparedness";
import { MODULES, type ModuleId } from "../lib/modules";
import { useEnabledModules, visibleModules } from "../lib/moduleSwitches";
import { CODE_LISTS_QUERY_KEY } from "../lib/codeLists";
import { setCodeListOverrides } from "../lib/codeListStore";
import { EmptyState, ModuleIcon, PageHeader } from "../components/visual";
import { useApplyAppearance } from "../lib/theme";
import { isMac } from "../platform/os";
import { Search, Smartphone } from "lucide-react";
import { StatusBar } from "../components/StatusBar";
import { formatDate } from "../lib/format";
import { modernSearch } from "../lib/routes";

/** A page for a module that is switched off under Indstillinger › Moduler: says so instead of showing it. */
function ModuleGate({ id, children }: { id: ModuleId; children: ReactNode }) {
  const enabled = useEnabledModules();
  if (isModuleEnabled(enabled, id)) return <>{children}</>;
  return (
    <section>
      <PageHeader module={id} />
      <EmptyState module={id} text="Modulet er slået fra.">
        <Link to="/indstillinger#moduler">Slå det til under Indstillinger › Moduler</Link>
      </EmptyState>
    </section>
  );
}

interface Toast {
  id: number;
  text: string;
  kind: "info" | "error";
}

const ToastContext = createContext<(text: string, kind?: Toast["kind"]) => void>(() => undefined);
export const useToast = () => useContext(ToastContext);

const InboxContext = createContext<{ unsupported: string[] }>({ unsupported: [] });
export const useInbox = () => useContext(InboxContext);

export const INBOX_POLL_MS = 2000;
const OCR_POLL_MS = 4000;

export function Shell() {
  const session = useSession();
  useApplyAppearance();
  const NAV = visibleModules(useEnabledModules());
  // The user's names for the fixed values (Lister › Faste værdier), used by every dropdown and label.
  const codeLists = useQuery({ queryKey: CODE_LISTS_QUERY_KEY, queryFn: () => getCodeListOverrides(session.archive.db) });
  setCodeListOverrides(codeLists.data ?? {});
  const qc = useQueryClient();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [searching, setSearching] = useState(false);
  const [unsupported, setUnsupported] = useState<string[]>([]);
  const nextId = useRef(1);
  const inboxState = useRef<InboxState>(new Map());

  // Toast timers are cleared when the shell unmounts (closing the archive, tests), so none fires afterwards.
  const toastTimers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const timers = toastTimers.current;
    return () => {
      for (const t of timers) clearTimeout(t);
      timers.clear();
    };
  }, []);
  const toast = useCallback((text: string, kind: Toast["kind"] = "info") => {
    const id = nextId.current++;
    setToasts((t) => [...t, { id, text, kind }]);
    const timer = setTimeout(() => {
      toastTimers.current.delete(timer);
      setToasts((t) => t.filter((x) => x.id !== id));
    }, kind === "error" ? 8000 : 4500);
    toastTimers.current.add(timer);
  }, []);
  // Failed loads and unhandled failed saves from anywhere in the app (review D1).
  useEffect(() => onReportedError((text) => toast(text, "error")), [toast]);
  // While any load has failed, a banner stays on the page so an empty list is not taken for "nothing there".
  const [failedLoads, setFailedLoads] = useState(0);
  useEffect(() => {
    const cache = qc.getQueryCache();
    const count = () => setFailedLoads(cache.getAll().filter((q) => q.state.status === "error" && q.getObserversCount() > 0).length);
    count();
    return cache.subscribe(count);
  }, [qc]);

  /** Imports files dropped anywhere in the window (spec 04 "træk og slip overalt"). */
  const importFiles = useCallback(
    async (paths: string[]) => {
      if (session.archive.readOnly) return toast("Arkivet er skrivebeskyttet.", "error");
      for (const p of paths) {
        try {
          const r = await importDocument(session.env, session.archive, session.ctx(), p, { source: "drop" });
          toast(r.duplicate ? `Findes allerede: ${r.document.title ?? r.document.filename}` : `Importeret: ${r.document.filename} – find den i importkøen under Dokumenter`);
        } catch (e) {
          toast(`${session.env.fs.basename(p)}: ${errorText(e)}`, "error");
        }
      }
      await qc.invalidateQueries({ queryKey: ["documents"] });
    },
    [qc, session, toast],
  );

  useEffect(() => {
    const un = listen<string[]>("ppm://files-dropped", (e) => void importFiles(e.payload));
    return () => {
      void un.then((f) => f());
    };
  }, [importFiles]);

  // Watched inbox (spec 05): scan at start and every 2 s while the app runs.
  const inboxEnabled = useQuery({
    queryKey: ["setting", "import.inbox_enabled"],
    queryFn: async () => (await getSetting<boolean>(session.archive.db, "import.inbox_enabled")) ?? true,
  });
  useEffect(() => {
    if (!inboxEnabled.data || session.archive.readOnly) return;
    let running = false;
    let stopped = false;
    const tick = async () => {
      if (running || stopped) return;
      running = true;
      try {
        const r = await scanInbox(session.env, session.archive, session.ctx(), inboxState.current);
        setUnsupported((prev) => (prev.join("|") === r.unsupported.join("|") ? prev : r.unsupported));
        for (const i of r.imported) toast(i.duplicate ? `Indbakke: ${i.name} fandtes allerede` : `Indbakke: ${i.name} er importeret`);
        for (const f of r.failed) toast(`Indbakke: ${f.name}: ${f.error}`, "error");
        if (r.imported.length) await qc.invalidateQueries({ queryKey: ["documents"] });
      } catch {
        // The folder may be temporarily unavailable; try again next tick.
      } finally {
        running = false;
      }
    };
    void tick();
    const id = setInterval(tick, INBOX_POLL_MS);
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, [inboxEnabled.data, qc, session, toast]);

  // Local OCR (phase 4.3): images without text are read in the background, one at a time, so
  // import never waits for it.
  useEffect(() => {
    if (!session.env.ocr || session.archive.readOnly) return;
    let running = false;
    let stopped = false;
    const tick = async () => {
      if (running || stopped) return;
      running = true;
      try {
        const n = await ocrPendingDocuments(session.env, session.archive, session.ctx(), { limit: 1 });
        if (n > 0) await qc.invalidateQueries({ queryKey: ["documents"] });
      } catch {
        // Try again on the next tick.
      } finally {
        running = false;
      }
    };
    const id = setInterval(tick, OCR_POLL_MS);
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, [qc, session]);

  useMobileAutostart();
  // Expired complaint-period and warranty tasks end by themselves (on open and every hour).
  useEffect(() => {
    if (session.archive.readOnly) return;
    const run = () =>
      closeExpiredDeadlines(session.ctx())
        // Only task views are refreshed: refreshing everything would reset open forms and dialogs.
        .then(async (n) => {
          if (!n) return;
          for (const key of ["tasks", "task", "task-history", "task_occurrence", "dashboard", "calendar", "timeline"]) await qc.invalidateQueries({ queryKey: [key] });
        })
        .catch(() => undefined);
    void run();
    const t = setInterval(run, 60 * 60 * 1000);
    return () => clearInterval(t);
  }, [session, qc]);
  const mobileOn = useQuery({ queryKey: ["mobile", "status"], queryFn: mobileStatus, refetchInterval: 30_000 });

  // Ctrl+K / Cmd+K opens global search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearching(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The module name for the printed page header.
  const location = useLocation();
  // Links with the old parameter names (?sag=, ?liste= …) are rewritten to ?id= and ?tab= before a page reads them.
  const modern = modernSearch(location.search);
  const moduleLabel = [...MODULES]
    .sort((a, b) => b.to.length - a.to.length)
    .find((n) => (n.to === "/" ? location.pathname === "/" : location.pathname.startsWith(n.to)))?.label;

  const aiPending = useQuery({
    queryKey: ["ai_draft", "pending-count"],
    queryFn: () => pendingDraftGroupCount(session.archive.db),
    refetchInterval: 5000,
  });

  return (
    <ToastContext.Provider value={toast}>
      <InboxContext.Provider value={{ unsupported }}>
        <div className="shell">
          <nav className="sidebar" aria-label="Hovedmenu">
            <div className="brand">PPM</div>
            <button className="search-button" onClick={() => setSearching(true)}>
              <span className="with-icon">
                <Search size={16} aria-hidden="true" /> Søg…
              </span>
              <kbd>{isMac() ? "⌘K" : "Ctrl+K"}</kbd>
            </button>
            <ul>
              {NAV.map((n) => (
                <li key={n.to}>
                  <NavLink to={n.to} end={n.to === "/"}>
                    <ModuleIcon id={n.id} />
                    {n.label}
                    {n.id === "ai" && aiPending.data ? (
                      <span className="badge" aria-label={`${aiPending.data} forslag venter`}>
                        {aiPending.data}
                      </span>
                    ) : null}
                  </NavLink>
                </li>
              ))}
            </ul>
            <div className="sidebar-footer">
              {mobileOn.data && Array.isArray(mobileOn.data.addresses) && (
                <NavLink to="/indstillinger#mobil" className="mobile-on small" title="Mobiladgang kører: telefoner på samme netværk kan forbinde med kode eller nøgle">
                  <Smartphone size={14} aria-hidden="true" /> Mobiladgang er slået til
                </NavLink>
              )}
              <div className="small">{session.user.name}</div>
              <button className="link" onClick={session.logout}>
                Skift bruger
              </button>
            </div>
          </nav>
          <main className="content">
            <div className="sheet">
              <div className="print-header" aria-hidden="true">
                <span>PPM{moduleLabel ? ` · ${moduleLabel}` : ""}</span>
                <span>
                  Udskrevet {formatDate(session.env.clock.today())} af {session.user.name}
                </span>
              </div>
              {failedLoads > 0 && (
                <div className="warning load-error" role="alert">
                  Noget kunne ikke hentes, så det, du ser, kan være ufuldstændigt.{" "}
                  <button className="link" onClick={() => qc.refetchQueries({ predicate: (q) => q.state.status === "error" })}>
                    Prøv igen
                  </button>
                </div>
              )}
              {session.archive.readOnly && (
                <div className="warning" role="alert">
                  Arkivet er lavet med en nyere version af programmet og er åbnet skrivebeskyttet.
                </div>
              )}
              {modern !== null ? (
                <Navigate to={{ pathname: location.pathname, search: modern, hash: location.hash }} replace />
              ) : (
              <Routes>
                <Route path="/" element={<Overview />} />
                <Route path="/opgaver" element={<ModuleGate id="tasks"><Tasks /></ModuleGate>} />
                <Route path="/kalender" element={<ModuleGate id="calendar"><Calendar /></ModuleGate>} />
                <Route path="/events" element={<ModuleGate id="events"><Events /></ModuleGate>} />
                <Route path="/gaver" element={<ModuleGate id="gifts"><Gifts /></ModuleGate>} />
                <Route path="/bolig" element={<ModuleGate id="home"><Home /></ModuleGate>} />
                <Route path="/arbejdsordrer" element={<ModuleGate id="maintenance"><WorkOrders /></ModuleGate>} />
                <Route path="/bil" element={<ModuleGate id="vehicle"><Vehicles /></ModuleGate>} />
                <Route path="/okonomi" element={<ModuleGate id="finance"><Finance /></ModuleGate>} />
                <Route path="/okonomi/detaljer" element={<ModuleGate id="finance"><FinanceDetail /></ModuleGate>} />
                <Route path="/madplan" element={<ModuleGate id="food"><Food /></ModuleGate>} />
                <Route path="/forsikring" element={<ModuleGate id="insurance"><Insurance /></ModuleGate>} />
                <Route path="/helbred" element={<ModuleGate id="health"><Health /></ModuleGate>} />
                <Route path="/dokumenter" element={<ModuleGate id="documents"><Documents onImport={importFiles} /></ModuleGate>} />
                <Route path="/kommunikation" element={<ModuleGate id="communication"><Communication /></ModuleGate>} />
                <Route path="/beredskab" element={<ModuleGate id="preparedness"><Preparedness /></ModuleGate>} />
                <Route path="/lister" element={<Lists />} />
                <Route path="/eksport" element={<Export />} />
                <Route path="/indstillinger" element={<Settings />} />
                <Route path="/ai" element={<ModuleGate id="ai"><AiInbox /></ModuleGate>} />
              </Routes>
              )}
            </div>
          </main>
          <StatusBar version={session.info.appVersion} />
          <div className="toasts" aria-live="polite">
            <UndoToast />
            {toasts.map((t) => (
              <div key={t.id} className={`toast ${t.kind}`}>
                {t.text}
              </div>
            ))}
          </div>
          {searching && <SearchDialog onClose={() => setSearching(false)} />}
          <ConfirmHost />
        </div>
      </InboxContext.Provider>
    </ToastContext.Provider>
  );
}
