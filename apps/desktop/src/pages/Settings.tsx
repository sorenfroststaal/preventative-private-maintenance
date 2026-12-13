import { Link, useLocation, useSearchParams } from "react-router-dom";
import { useState, type FormEvent } from "react";
import { MobilePanel } from "../components/MobilePanel";
import { OnboardingDialog } from "../components/Onboarding";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AI_MODULE_LABELS, AI_MODULES, aiAccessLog, categoryRulesWithNames, createBackup, createUser, detectCloudFolder, foodSettings, getSetting, getTransactionLimit, setTransactionLimit, getFilterAllTransactions, setFilterAllTransactions, DEFAULT_TRANSACTION_LIMIT, isTempFolder, listEntities, listUsers, MEAL_LABELS, MEALS, personBirthText, readAiAccess, setPin, setSetting, updateEntity, type AiModule, type Meal } from "@ppm/core";
import { claudeDesktopAdd, mcpInfo, mcpSelftest, openMcpBundle } from "../platform/tauri";
import { errorText, useSession } from "../app/session";
import { pickDirectory, pickFiles } from "../platform/tauri";
import { isMac } from "../platform/os";
import { formatDateTime } from "../lib/format";
import { useToast } from "../layout/Shell";
import { PinFields, validatePin } from "../components/PinFields";
import { EntityForm } from "../components/EntityForm";
import { PageHeader } from "../components/visual";
import { AppearancePanel } from "../components/AppearancePanel";
import { Tabs } from "../components/ui";
import { Cells, useColumnTable, type ColumnDef } from "../components/ColumnMenu";
import { askConfirm } from "../components/Confirm";
import { BusyIndicator, nextPaint } from "../components/QueryState";

type AccessLogRow = Awaited<ReturnType<typeof aiAccessLog>>[number];
const refCount = (l: AccessLogRow) => (JSON.parse(l.returned_refs) as unknown[]).length;
/** The AI access log's columns, with the shared sort and filter menu (Excel-style). */
const LOG_COLUMNS: ColumnDef<AccessLogRow>[] = [
  { key: "at", label: "Tidspunkt", type: "date", text: (l) => formatDateTime(l.at), value: (l) => l.at },
  { key: "client", label: "Klient", text: (l) => l.client_name ?? "" },
  { key: "tool", label: "Værktøj", text: (l) => l.tool },
  { key: "refs", label: "Poster", type: "number", num: true, text: (l) => String(refCount(l)), value: refCount },
  { key: "denied", label: "Afvist", text: (l) => l.denied_reason ?? "" },
];

/** Old anchors (#moduler, #mobil) open the tab that now holds the panel. */
const HASH_TABS: Record<string, string> = { "#moduler": "moduler", "#mobil": "ai" };

/** Indstillinger in four tabs (wish 09.12.2026: simpler settings). */
export function Settings() {
  const [params, setParams] = useSearchParams();
  const { hash } = useLocation();
  const active = params.get("tab") ?? HASH_TABS[hash] ?? "generelt";
  return (
    <section>
      <PageHeader module="settings" />
      <Tabs
        active={active}
        onChange={(tab) => setParams((p) => ({ ...Object.fromEntries(p), tab }))}
        tabs={[
          {
            id: "generelt",
            label: "Generelt",
            content: () => (
              <>
                <ArchivePanel />
                <BackupPanel />
                <ExportLinkPanel />
                <OnboardingPanel />
              </>
            ),
          },
          {
            id: "brugere",
            label: "Brugere og login",
            content: () => (
              <>
                <UsersPanel />
                <PersonsPanel />
              </>
            ),
          },
          {
            id: "moduler",
            label: "Moduler og udseende",
            content: () => (
              <>
                <AppearancePanel />
                <FoodPanel />
                <TransactionLimitPanel />
                <CategoriesPanel />
              </>
            ),
          },
          {
            id: "ai",
            label: "AI og mobil",
            content: () => (
              <>
                <AiAccessPanel />
                <MobilePanel />
              </>
            ),
          },
        ]}
      />
    </section>
  );
}

/** Export moved to its own module (wish 09.12.2026); Settings points there. */
function ExportLinkPanel() {
  return (
    <div className="panel">
      <h2>Eksport</h2>
      <p className="small">
        Eksport til Excel, CSV, JSON og kalender ligger nu i sit eget modul: <Link to="/eksport">Eksport</Link>.
      </p>
    </div>
  );
}

function OnboardingPanel() {
  const { archive } = useSession();
  const [open, setOpen] = useState(false);
  return (
    <div className="panel">
      <h2>Opstartsguide</h2>
      <p className="small muted">Spørgsmål om bolig, bil og børn, der giver forslag til opgaver. Opgaver, der allerede findes, oprettes ikke igen.</p>
      <button onClick={() => setOpen(true)} disabled={archive.readOnly}>
        Åbn opstartsguiden
      </button>
      {open && <OnboardingDialog onClose={() => setOpen(false)} />}
    </div>
  );
}

function ArchivePanel() {
  const { archive, info, closeArchive } = useSession();
  const cloud = detectCloudFolder(archive.root, info.oneDriveEnv);
  const temp = isTempFolder(archive.root);
  const nested = /[\\/]PPM-arkiv[\\/]?$/i.test(archive.root);
  return (
    <div className="panel">
      <h2>Arkiv</h2>
      {temp && (
        <p className="warning" role="alert">
          Arkivet ligger i en midlertidig mappe ({archive.root}). Den kan blive tømt og kommer sjældent med i backup. Flyt arkivet: tag en backup, og gendan den i en fast mappe, fx under Dokumenter.
        </p>
      )}
      {nested && (
        <p className="small muted">Arkivet ligger i undermappen PPM-arkiv, fordi den valgte mappe ikke var tom, da arkivet blev oprettet.</p>
      )}
      <dl className="kv">
        <dt>Placering</dt>
        <dd>{archive.root}</dd>
        <dt>Databaseversion</dt>
        <dd>{archive.manifest.schemaVersion}</dd>
        <dt>Programversion</dt>
        <dd>{info.appVersion}</dd>
      </dl>
      {cloud && (
        <p className="warning">
          Arkivet ligger i en {cloud}-mappe og synkroniseres derfor til skyen. Flyt det til en lokal mappe, hvis data
          ikke må forlade computeren.
        </p>
      )}
      <p className="small muted">
        {isMac()
          ? "Arkivet er ikke krypteret. Alle med adgang til din Mac-bruger kan læse det. Brug FileVault."
          : "Arkivet er ikke krypteret. Alle med adgang til din Windows-bruger kan læse det. Brug BitLocker."}
      </p>
      <button onClick={() => void closeArchive()}>Skift arkiv…</button>
    </div>
  );
}

function BackupPanel() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const last = useQuery({
    queryKey: ["setting", "backup.last_at"],
    queryFn: async () => (await getSetting<string>(session.archive.db, "backup.last_at")) ?? null,
  });

  async function backup() {
    const dir = await pickDirectory("Vælg hvor backuppen skal gemmes");
    if (!dir) return;
    setBusy("Tager backup af database og bilag…");
    try {
      await nextPaint();
      const r = await createBackup(session.env, session.archive, session.ctx(), dir);
      toast(`Backup gemt: ${r.path}`);
      await qc.invalidateQueries({ queryKey: ["setting"] });
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(null);
    }
  }

  async function restore() {
    const [zip] = await pickFiles("Vælg backupfil", { filterName: "PPM-backup", extensions: ["zip"] });
    if (!zip) return;
    const ok = await askConfirm({
      title: "Gendan fra backup?",
      message: "Arkivet erstattes af indholdet i backuppen. Det nuværende arkiv flyttes til en mappe ved siden af (…old-…).",
      confirmLabel: "Gendan",
    });
    if (!ok) return;
    setBusy("Gendanner fra backup…");
    await nextPaint();
    await session.restoreFrom(zip);
  }

  return (
    <div className="panel">
      <h2>Backup og gendannelse</h2>
      <p>
        Sidste backup: <strong>{last.data ? formatDateTime(last.data) : "aldrig"}</strong>
      </p>
      <div className="row">
        <button className="primary" onClick={backup} disabled={!!busy}>
          Tag backup…
        </button>
        <button onClick={restore} disabled={!!busy || session.archive.readOnly}>
          Gendan fra backup…
        </button>
      </div>
      {busy && <BusyIndicator text={busy} />}
      <p className="small muted">
        Backuppen er én zip-fil med database, bilag og kontrolsummer. Gem den gerne på en ekstern disk.
      </p>
    </div>
  );
}

/** Brugere og login: automatic sign-in on this computer, my PIN on/off, the users and a new user. */
function UsersPanel() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const users = useQuery({ queryKey: ["users"], queryFn: () => listUsers(session.archive.db) });
  const [name, setName] = useState("");
  const [pin, setPinValue] = useState("");
  const [pin2, setPin2] = useState("");
  const [myPin, setMyPin] = useState("");
  const [myPin2, setMyPin2] = useState("");
  const [editPin, setEditPin] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoUser, setAutoUser] = useState(session.autoLogin?.userId ?? null);
  const isAdmin = session.user.is_admin === 1;
  const ro = session.archive.readOnly;
  const me = users.data?.find((u) => u.id === session.user.id);
  const hasPin = me?.has_pin ?? session.user.has_pin;

  const add = useMutation({
    mutationFn: async () => {
      const pe = validatePin(pin, pin2);
      if (pe) throw new Error(pe);
      await createUser(session.ctx(), { name: name.trim(), pin: pin || null });
    },
    onSuccess: async () => {
      setName("");
      setPinValue("");
      setPin2("");
      setError(null);
      setAdding(false);
      toast("Brugeren er oprettet");
      await qc.invalidateQueries({ queryKey: ["users"] });
      await qc.invalidateQueries({ queryKey: ["persons"] });
    },
    onError: (e) => setError(errorText(e)),
  });

  const changePin = useMutation({
    mutationFn: async (value: string | null) => {
      if (value !== null) {
        const pe = validatePin(myPin, myPin2);
        if (pe) throw new Error(pe);
        if (!value) throw new Error("Skriv en PIN-kode på 4-8 cifre");
      }
      await setPin(session.ctx(), session.user.id, value);
      return value;
    },
    onSuccess: (value) => {
      setMyPin("");
      setMyPin2("");
      setEditPin(false);
      toast(value ? "PIN-koden er gemt" : "PIN-koden er fjernet. Du logger på uden kode.");
      void qc.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (e) => toast(errorText(e), "error"),
  });

  const chooseAuto = async (id: string | null) => {
    setAutoUser(id);
    try {
      await session.autoLogin?.set(id);
      toast(id ? "Gemt. Kontoen logges på, når appen starter på denne computer." : "Gemt. Appen viser login-skærmen, når den starter.");
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  const autoTarget = users.data?.find((u) => u.id === autoUser);

  return (
    <div className="panel" id="login">
      <h2>Brugere og login</h2>
      {session.autoLogin && (
        <label>
          Log automatisk på som
          <select value={autoUser ?? ""} onChange={(e) => void chooseAuto(e.target.value || null)}>
            <option value="">Ingen – vis login-skærmen</option>
            {(users.data ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          <span className="small muted">
            Gælder denne computer.{" "}
            {autoTarget?.has_pin ? `${autoTarget.name} har en PIN-kode, så appen starter med at spørge efter den.` : "Kontoen logges på uden at spørge, når appen starter."} Du kan altid skifte
            bruger nederst i menuen.
          </span>
        </label>
      )}

      <h3>Min PIN-kode</h3>
      <label className="inline">
        <input
          type="checkbox"
          role="switch"
          checked={hasPin || editPin}
          disabled={ro || changePin.isPending}
          onChange={(e) => {
            if (e.target.checked) setEditPin(true);
            else if (hasPin) changePin.mutate(null);
            else setEditPin(false);
          }}
        />{" "}
        Brug PIN-kode, når jeg logger på
      </label>
      <p className="small muted">
        Når det sidste ciffer er tastet, logger appen på med det samme. En PIN forhindrer, at andre i husstanden kommer til at bruge din profil. Den er ikke en
        sikkerhedsgrænse, fordi arkivet ikke er krypteret.
      </p>
      {hasPin && !editPin && (
        <button type="button" onClick={() => setEditPin(true)} disabled={ro}>
          Skift PIN-kode…
        </button>
      )}
      {editPin && (
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            changePin.mutate(myPin);
          }}
        >
          <PinFields pin={myPin} pin2={myPin2} onPin={setMyPin} onPin2={setMyPin2} />
          <div className="row">
            <button className="primary" type="submit" disabled={ro || changePin.isPending}>
              Gem PIN-kode
            </button>
            <button type="button" onClick={() => setEditPin(false)}>
              Annullér
            </button>
          </div>
        </form>
      )}

      <h3>Brugere</h3>
      <ul className="plain">
        {(users.data ?? []).map((u) => (
          <li key={u.id} className="line">
            <span>{u.name}</span>
            <span className="muted">{u.is_admin ? "Administrator" : "Bruger"}</span>
            <span className="muted">{u.has_pin ? "Med PIN" : "Uden PIN"}</span>
          </li>
        ))}
      </ul>
      {isAdmin && !adding && (
        <button type="button" onClick={() => setAdding(true)} disabled={ro}>
          + Ny bruger
        </button>
      )}
      {isAdmin && adding && (
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <h3>Ny bruger</h3>
          <label>
            Navn
            <input required autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <PinFields pin={pin} pin2={pin2} onPin={setPinValue} onPin2={setPin2} />
          {error && <p className="error" role="alert">{error}</p>}
          <div className="row">
            <button className="primary" type="submit" disabled={!name.trim() || ro}>
              Opret bruger
            </button>
            <button type="button" onClick={() => setAdding(false)}>
              Annullér
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function PersonsPanel() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const persons = useQuery({ queryKey: ["persons"], queryFn: () => listEntities(session.archive.db, "person", { where: { household: 1 }, orderBy: "name" }) });
  return (
    <div className="panel">
      <h2>Personer i husstanden</h2>
      <p className="small muted">
        Personer kan fx være børn. De har ikke eget login, men helbred og opgaver kan knyttes til dem.
      </p>
      <ul className="plain">
        {(persons.data ?? []).map((p) => (
          <li key={String(p.id)} className="line">
            <span>{String(p.name)}</span>
            <span className="muted">{String(p.relation ?? "")}</span>
            <span className="row tight">
              <span className="muted">{personBirthText(p, session.env.clock.today())}</span>
              <label className="inline small">
                <input
                  type="checkbox"
                  checked={p.health_private_user_id === session.user.id}
                  disabled={session.archive.readOnly || Boolean(p.health_private_user_id && p.health_private_user_id !== session.user.id)}
                  onChange={async (e) => {
                    try {
                      await updateEntity(session.ctx(), "person", String(p.id), { health_private_user_id: e.target.checked ? session.user.id : null });
                      await qc.invalidateQueries({ queryKey: ["person"] });
                      await qc.invalidateQueries({ queryKey: ["persons"] });
                    } catch (err) {
                      toast(errorText(err), "error");
                    }
                  }}
                />
                Helbred kun synligt for mig
              </label>
            </span>
          </li>
        ))}
      </ul>
      <p className="small">
        Personer oprettes og rettes ét sted: <Link to="/lister?tab=person">Lister → Personer</Link>. Her vælger du kun, om en persons helbredsdata er private.
      </p>
    </div>
  );
}

function CategoriesPanel() {
  const session = useSession();
  const [ruleKey, setRuleKey] = useState(0);
  const rules = useQuery({
    queryKey: ["category_rule", "list"],
    queryFn: () => categoryRulesWithNames(session.archive.db),
  });
  const cats = useQuery({ queryKey: ["category", "list"], queryFn: () => listEntities(session.archive.db, "category", { orderBy: "name" }) });
  const MATCH: Record<string, string> = { contains: "indeholder", starts_with: "starter med", regex: "regex" };
  return (
    <div className="panel">
      <h2>Regler for automatisk kategorisering</h2>
      <p className="small">
        Kategorierne selv ({(cats.data ?? []).length}) oprettes og rettes under <Link to="/lister?tab=category">Lister → Økonomikategorier</Link>.
      </p>
      <ul className="plain">
        {(rules.data ?? []).map((r) => (
          <li key={String(r.id)} className="line">
            <span>
              Tekst {MATCH[String(r.match_type)]} "{String(r.pattern)}"
            </span>
            <span>→ {String(r.category_name)}</span>
            <span className="muted small">
              {r.created_from === "learned" ? "lært" : "manuel"} · prioritet {String(r.priority)}
            </span>
          </li>
        ))}
      </ul>
      <EntityForm key={ruleKey} type="category_rule" title="Ny regel" submitLabel="Tilføj" defaults={{ priority: 100 }} invalidate={[["category_rule"]]} onSaved={() => setRuleKey((k) => k + 1)} />
    </div>
  );
}

/** How many transactions Økonomi › Posteringer fetches at most (wish 09.12.2026). */
function TransactionLimitPanel() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["setting", "finance.transaction_limit"], queryFn: () => getTransactionLimit(session.archive.db) });
  const allQ = useQuery({ queryKey: ["setting", "finance.filter_all_transactions"], queryFn: () => getFilterAllTransactions(session.archive.db) });
  const [draft, setDraft] = useState<string | null>(null);
  const saveFilterAll = async (on: boolean) => {
    try {
      await setFilterAllTransactions(session.ctx(), on);
      await qc.invalidateQueries({ queryKey: ["setting"] });
      toast("Gemt");
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  const save = async (limit: number | null) => {
    try {
      await setTransactionLimit(session.ctx(), limit);
      await qc.invalidateQueries({ queryKey: ["setting"] });
      setDraft(null);
      toast("Gemt");
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  if (q.data === undefined) return null;
  const unlimited = q.data === null;
  const ro = session.archive.readOnly;
  const value = draft ?? String(q.data ?? DEFAULT_TRANSACTION_LIMIT);
  const n = Number(value);
  const valid = Number.isInteger(n) && n > 0;
  return (
    <div className="panel">
      <h2>Posteringer</h2>
      <p className="small muted">
        Hvor mange posteringer listen under <Link to="/okonomi">Økonomi › Posteringer</Link> højst henter. Standard er {DEFAULT_TRANSACTION_LIMIT.toLocaleString("da-DK")}. Uden grænse kan listen blive langsom med mange posteringer.
      </p>
      <label className="inline">
        <input type="checkbox" checked={unlimited} disabled={ro} onChange={(e) => void save(e.target.checked ? null : DEFAULT_TRANSACTION_LIMIT)} /> Ingen grænse
      </label>
      {!unlimited && (
        <div className="row">
          <label>
            Højst antal posteringer
            <input className="short" inputMode="numeric" value={value} disabled={ro} onChange={(e) => setDraft(e.target.value.replace(/[.\s]/g, ""))} />
          </label>
          <button disabled={ro || draft === null || !valid} onClick={() => void save(n)}>
            Gem
          </button>
        </div>
      )}
      <label className="inline">
        <input type="checkbox" checked={allQ.data ?? true} disabled={ro || allQ.data === undefined} onChange={(e) => void saveFilterAll(e.target.checked)} /> Kolonnefiltre søger i alle posteringer
      </label>
      <p className="small muted">
        Et filter i en kolonne (fx én debitor) finder alle posteringer i perioden, ikke kun dem under loftet, og listerne i filtrene viser alle værdier. Med mange posteringer kan et filter tage lidt længere tid. Slå det fra, hvis filtrene kun skal virke på de hentede posteringer.
      </p>
    </div>
  );
}

/** Meal plan settings (spec 04 "Uge"): which meals have slots and the default number of servings. */
function FoodPanel() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["setting", "food"], queryFn: () => foodSettings(session.archive.db) });
  const [servings, setServings] = useState<string | null>(null);
  const save = async (key: string, value: unknown) => {
    try {
      await setSetting(session.ctx(), key, value);
      await qc.invalidateQueries({ queryKey: ["setting"] });
      await qc.invalidateQueries({ queryKey: ["meal_plan_entry"] });
      toast("Gemt");
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  if (!q.data) return null;
  const meals = q.data.meals;
  const toggle = (m: Meal, on: boolean) => {
    const next = MEALS.filter((x) => (x === m ? on : meals.includes(x)));
    void save("food.meals", next.length ? next : ["dinner"]);
  };
  return (
    <div className="panel">
      <h2>Madplan</h2>
      <fieldset>
        <legend>Måltider i ugeplanen</legend>
        {MEALS.map((m) => (
          <label key={m} className="inline">
            <input type="checkbox" checked={meals.includes(m)} disabled={session.archive.readOnly} onChange={(e) => toggle(m, e.target.checked)} /> {MEAL_LABELS[m]}
          </label>
        ))}
      </fieldset>
      <div className="row">
        <label>
          Husstandens størrelse (standard antal portioner)
          <input
            className="short"
            inputMode="numeric"
            value={servings ?? String(q.data.defaultServings)}
            onChange={(e) => setServings(e.target.value)}
          />
        </label>
        <button
          disabled={session.archive.readOnly || servings === null || !(Number(servings) >= 1)}
          onClick={() => void save("food.default_servings", Math.round(Number(servings))).then(() => setServings(null))}
        >
          Gem
        </button>
      </div>
    </div>
  );
}

/** Date the packaged channels were last checked against the providers' documentation (spec 06). */
const CHANNELS_VERIFIED = "25.11.2026";
const MARKETPLACE_REPO = "sorenfroststaal/preventative-private-maintenance";

function CopyBlock({ label, text }: { label: string; text: string }) {
  const toast = useToast();
  return (
    <div className="copy-block">
      <div className="row" style={{ alignItems: "center", justifyContent: "space-between" }}>
        <span className="small">{label}</span>
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              toast("Kopieret");
            } catch {
              window.prompt("Kopiér teksten:", text);
            }
          }}
        >
          Kopiér
        </button>
      </div>
      <pre className="mailtext">{text}</pre>
    </div>
  );
}

/** AI-adgang (spec 04 Indstillinger, 06): modules shared with AI, the user AI acts as, channels and the access log. */
function AiAccessPanel() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const access = useQuery({ queryKey: ["setting", "ai"], queryFn: () => readAiAccess(session.archive.db) });
  const users = useQuery({ queryKey: ["app_user", "public"], queryFn: () => listUsers(session.archive.db) });
  const info = useQuery({ queryKey: ["mcp-info"], queryFn: () => mcpInfo().catch(() => ({ binaryPath: null, bundlePath: null })) });
  const log = useQuery({
    queryKey: ["ai_access_log"],
    queryFn: () => aiAccessLog(session.archive.db),
  });
  const logTable = useColumnTable(log.data ?? [], LOG_COLUMNS, { id: "ai_log" });
  const save = async (key: string, value: unknown) => {
    try {
      await setSetting(session.ctx(), key, value);
      await qc.invalidateQueries({ queryKey: ["setting"] });
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  const ro = session.archive.readOnly;
  const a = access.data;
  const [mcpbPath, setMcpbPath] = useState<string | null>(null);
  const [claudeResult, setClaudeResult] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const desktopConfig = JSON.stringify({ mcpServers: { ppm: { command: info.data?.binaryPath ?? "ppm-mcp" } } }, null, 2);
  return (
    <div className="panel">
      <h2>AI-adgang</h2>
      <p className="small muted">
        AI-klienter forbinder sig til arkivet lokalt med <code>ppm-mcp</code>. Der sendes intet over nettet af programmet selv. AI kan kun læse de moduler, du deler, og kan kun foreslå ændringer, som du godkender i AI-indbakken. Alle kald logges.
      </p>
      {a && (
        <>
          <fieldset>
            <legend>Moduler, AI må læse</legend>
            {AI_MODULES.map((m) => (
              <label key={m} className="inline">
                <input type="checkbox" checked={a.modules[m]} disabled={ro} onChange={(e) => void save("ai.modules", { ...a.modules, [m]: e.target.checked } as Record<AiModule, boolean>)} />{" "}
                {AI_MODULE_LABELS[m]}
                {m === "health" && <span className="small muted"> – følsomme oplysninger, slået fra som standard</span>}
              </label>
            ))}
          </fieldset>
          <label>
            AI agerer som
            <select value={a.asUserId ?? ""} disabled={ro} onChange={(e) => void save("ai.as_user_id", e.target.value || null)}>
              <option value="">Ingen bestemt bruger (private helbredsdata skjules)</option>
              {(users.data ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}

      <h3>Forbind en AI-klient</h3>
      <p className="small muted">
        Formaterne er senest kontrolleret mod udbydernes dokumentation {CHANNELS_VERIFIED}. {info.data?.binaryPath ? <>Binæren ligger i <code>{info.data.binaryPath}</code> og er lagt i din PATH ved installationen.</> : "Binæren følger med installationen af appen."}
      </p>
      <h4>Claude Desktop</h4>
      <div className="row">
        <button
          className="primary"
          disabled={!info.data?.binaryPath || busy}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await claudeDesktopAdd();
              setClaudeResult(
                `PPM er tilføjet i ${r.written.join(" og ")}.${r.backups.length ? " Den tidligere fil er gemt som claude_desktop_config.json.ppm-backup." : ""}${r.claudeNotFound ? " Claude Desktop ser ikke ud til at være installeret endnu – filen er lavet, så PPM er klar, når det bliver det." : ""} Luk Claude Desktop helt (også ikonet ved uret), og start det igen.`,
              );
            } catch (e) {
              setClaudeResult(null);
              toast(errorText(e), "error");
            } finally {
              setBusy(false);
            }
          }}
        >
          Tilføj PPM til Claude Desktop
        </button>
        <button
          disabled={!info.data?.binaryPath || busy}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await mcpSelftest();
              setTestResult({ ok: true, text: `Forbindelsen virker: serveren "${r.server}" svarer med ${r.tools} værktøjer.` });
            } catch (e) {
              setTestResult({ ok: false, text: `Forbindelsen virker ikke: ${errorText(e)}` });
            } finally {
              setBusy(false);
            }
          }}
        >
          Test forbindelsen
        </button>
        {!info.data?.binaryPath && <span className="small muted">Kun i den installerede app.</span>}
      </div>
      {claudeResult && (
        <p className="small" role="status">
          {claudeResult}
        </p>
      )}
      {testResult && (
        <p className={`small ${testResult.ok ? "" : "error"}`} role="status">
          {testResult.text}
        </p>
      )}
      <p className="small muted">
        Spørg derefter Claude fx: "Hvad står der på mit overblik i PPM?" Claude beder om lov første gang, et værktøj bruges.
      </p>
      <details className="small">
        <summary>Andre måder: udvidelse (.mcpb) eller manuel konfiguration</summary>
        <div className="row" style={{ margin: "0.5rem 0" }}>
          <button
            disabled={!info.data?.bundlePath}
            onClick={async () => {
              try {
                setMcpbPath(await openMcpBundle());
              } catch (e) {
                toast(errorText(e), "error");
              }
            }}
          >
            Lav ppm.mcpb til Claude Desktop
          </button>
        </div>
        {mcpbPath && (
          <p role="status">
            Filen ligger i <code>{mcpbPath}</code> og er vist i {isMac() ? "Finder" : "Stifinder"}. Træk den ind i Claude Desktop under indstillingerne for udvidelser.
          </p>
        )}
        <CopyBlock label="Konfiguration til claude_desktop_config.json (Claude Desktop → Indstillinger → Developer → Edit Config):" text={desktopConfig} />
      </details>
      <h4>Claude Code</h4>
      <CopyBlock label="Kør i Claude Code:" text={`/plugin marketplace add ${MARKETPLACE_REPO}\n/plugin install ppm@ppm`} />
      <h4>Codex og ChatGPT desktop</h4>
      <CopyBlock label="Kør i en terminal:" text="codex mcp add ppm -- ppm-mcp" />
      <p className="small muted">Kommandoen kunne ikke kontrolleres mod OpenAIs dokumentation {CHANNELS_VERIFIED} og er ikke afprøvet.</p>
      <h4>Lokal AI</h4>
      <p className="small muted">
        En MCP-kompatibel klient med en lokal model (fx via Ollama) kan starte <code>ppm-mcp</code> over stdio. Projektet garanterer ikke en bestemt klient.
      </p>

      <h3>Log over AI-adgang</h3>
      {log.data?.length === 0 ? (
        <p className="muted small">Ingen kald endnu.</p>
      ) : (
        <table className="list compact">
          <thead>
            <tr>
              {logTable.heads()}
            </tr>
          </thead>
          <tbody>
            {logTable.rows.map((l) => (
              <tr key={l.id}>
                <Cells table={logTable}>
                  <td>{formatDateTime(l.at)}</td>
                  <td>{l.client_name ?? "–"}</td>
                  <td>
                    <code>{l.tool}</code>
                  </td>
                  <td className="num">{refCount(l)}</td>
                  <td className="small">{l.denied_reason ?? ""}</td>
                </Cells>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
