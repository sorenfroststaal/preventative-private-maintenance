/**
 * Beredskab: køreplaner (schemaVersion 37). What the household does after a death, during serious illness
 * and after a fire or water damage: steps with deadlines and who does what, PPM's suggestion until the
 * household adjusts it, a running checklist when it happens, funeral wishes, who to tell and an overview of
 * what PPM already knows (testaments, pensions, insurance, loans, recurring expenses, homes, accounts, cars).
 * Power cuts and other short crises are in the crisis plan (crisisPlan.ts).
 */
import type { DbAdapter } from "../db/adapter";
import type { Row } from "../domain/registry";
import { addDays } from "../recurrence/dates";
import { createEntity, updateEntity, withDb, type Ctx } from "./entities";

export const RUNBOOKS = ["death", "illness", "fire"] as const;
export type Runbook = (typeof RUNBOOKS)[number];

export const RUNBOOK_LABELS: Record<Runbook, string> = {
  death: "Dødsfald",
  illness: "Alvorlig sygdom",
  fire: "Efter brand eller vandskade",
};

export const RUNBOOK_INTRO: Record<Runbook, string> = {
  death:
    "Hvad skal der ske, hvis en i husstanden dør? Køreplanen samler fristerne, hvem der gør hvad, og hvor oplysningerne står i PPM, så de efterladte ikke skal lede.",
  illness: "Hvis en i husstanden bliver alvorligt syg eller indlagt længe: hvem tager over, hvad skal betales, og hvem skal vide det.",
  fire: "Når branden er slukket, eller vandet er væk: forsikring, genhusning og overblik over det, der er gået tabt.",
};

export const PHASES = ["hours", "week", "month", "later"] as const;
export type Phase = (typeof PHASES)[number];

export const PHASE_LABELS: Record<Phase, string> = {
  hours: "De første døgn",
  week: "Den første uge",
  month: "Den første måned",
  later: "Senere",
};

/** Where in PPM the information for a step is. The desktop app turns the key into a link. */
export const RUNBOOK_LINKS = ["testament", "pension", "policy", "loan", "recurring", "property", "account", "vehicle", "health", "funeral", "notify", "crisis_plan", "items"] as const;
export type RunbookLink = (typeof RUNBOOK_LINKS)[number];

export interface DefaultStep {
  key: string;
  phase: Phase;
  title: string;
  note?: string;
  due_days?: number;
  link?: RunbookLink;
}

/**
 * PPM's suggested steps. Deadlines follow the general Danish rules (borger.dk "Når livet slutter"):
 * the death is reported within 2 working days, the funeral or cremation takes place within 8 days, and
 * begravelseshjælp is applied for within 6 months. The household checks the details for its own case.
 */
export const DEFAULT_STEPS: Record<Runbook, DefaultStep[]> = {
  death: [
    { key: "doctor", phase: "hours", title: "Få en læge til at konstatere dødsfaldet", note: "Lægen udsteder dødsattesten. Sker dødsfaldet på hospitalet, sørger personalet for det.", due_days: 0 },
    { key: "family", phase: "hours", title: "Giv den nærmeste familie besked", note: "Brug listen over, hvem der skal have besked.", due_days: 0, link: "notify" },
    { key: "undertaker", phase: "hours", title: "Kontakt en bedemand, eller ordn begravelsen selv", note: "Bedemanden kan anmelde dødsfaldet og hjælpe med resten. Se ønskerne til begravelsen.", due_days: 1, link: "funeral" },
    { key: "report", phase: "hours", title: "Anmeld dødsfaldet og vælg begravelse eller bisættelse", note: "Senest 2 hverdage efter dødsfaldet, digitalt på borger.dk eller via bedemanden.", due_days: 2, link: "funeral" },
    { key: "testament", phase: "hours", title: "Find testamente, ægtepagt og fremtidsfuldmagt", note: "Hvor originalen ligger, og hvem der er advokat og ønsket bobestyrer.", due_days: 2, link: "testament" },
    { key: "pets_children", phase: "hours", title: "Sørg for børn, husdyr og hjemmet", note: "Hvem henter, passer og fodrer, og hvem kigger til boligen?", due_days: 1 },
    { key: "funeral", phase: "week", title: "Hold begravelsen eller bisættelsen", note: "Skal ske senest 8 dage efter dødsfaldet. Aftal med kirkekontor eller kapel.", due_days: 8, link: "funeral" },
    { key: "notice", phase: "week", title: "Dødsannonce og besked til omgangskreds, arbejde og skole", due_days: 5, link: "notify" },
    { key: "probate", phase: "week", title: "Svar skifteretten om boet", note: "Skifteretten skriver til de efterladte. Vælg fx uskiftet bo, ægtefælleudlæg, boudlæg eller privat skifte.", due_days: 14, link: "testament" },
    { key: "bank", phase: "week", title: "Giv banken besked", note: "Kontoerne bliver spærret. Aftal, hvordan faste regninger betales i mellemtiden.", due_days: 7, link: "account" },
    { key: "pension", phase: "month", title: "Anmeld dødsfaldet til pensionsselskaber og livsforsikringer", note: "Se begunstigede og dækning ved død. PensionsInfo viser alle ordninger.", due_days: 30, link: "pension" },
    { key: "insurance", phase: "month", title: "Ret eller opsig forsikringer", note: "Indbo, bil, ulykke og rejse. Spørg, om nogen udbetaler ved død.", due_days: 30, link: "policy" },
    { key: "loans", phase: "month", title: "Kontakt långivere om lån og gæld", due_days: 30, link: "loan" },
    { key: "subscriptions", phase: "month", title: "Opsig eller overtag abonnementer og faste udgifter", note: "Mobil, streaming, aviser, foreninger og fitness.", due_days: 30, link: "recurring" },
    { key: "digital", phase: "month", title: "Luk eller mindesæt digitale konti", note: "Mail, sociale medier, fotos i skyen og apps. PPM gemmer ikke adgangskoder.", due_days: 30 },
    { key: "vehicle", phase: "month", title: "Skift ejer på bilen", due_days: 30, link: "vehicle" },
    { key: "burial_aid", phase: "later", title: "Søg begravelseshjælp hos Udbetaling Danmark", note: "Senest 6 måneder efter dødsfaldet.", due_days: 180 },
    { key: "home", phase: "later", title: "Boligen: overtag, sælg eller opsig", note: "Ejerbolig, lejekontrakt, sommerhus og forbrugsaftaler (el, vand, varme).", due_days: 90, link: "property" },
    { key: "estate", phase: "later", title: "Gør boet op", note: "Ved privat skifte indsendes åbningsstatus og boopgørelse. Fristerne står på skifteretsattesten.", due_days: 180, link: "testament" },
    { key: "grave", phase: "later", title: "Gravsted, gravsten og vedligeholdelse", due_days: 180, link: "funeral" },
  ],
  illness: [
    { key: "contacts", phase: "hours", title: "Giv den nærmeste familie besked", due_days: 0, link: "notify" },
    { key: "medication", phase: "hours", title: "Medicinliste, allergier og blodtype til hospitalet", note: "Står under Helbred og i nødmappen.", due_days: 0, link: "health" },
    { key: "care", phase: "hours", title: "Sørg for børn, husdyr og hjemmet", due_days: 1 },
    { key: "work", phase: "week", title: "Sygemeld til arbejde eller skole", note: "Arbejdsgiveren eller kommunen hjælper med sygedagpenge.", due_days: 3 },
    { key: "power_of_attorney", phase: "week", title: "Fuldmagt: hvem kan handle på den syges vegne", note: "Digital fuldmagt på borger.dk, fremtidsfuldmagt eller fuldmagt i banken.", due_days: 7, link: "testament" },
    { key: "bills", phase: "week", title: "Hvem betaler regningerne", note: "Gå de faste udgifter og lån igennem.", due_days: 7, link: "recurring" },
    { key: "insurance", phase: "month", title: "Tjek dækning ved kritisk sygdom og tab af erhvervsevne", note: "I pensionsordninger og forsikringer.", due_days: 30, link: "pension" },
    { key: "accident", phase: "month", title: "Anmeld til ulykkes- og sundhedsforsikring", due_days: 30, link: "policy" },
    { key: "visits", phase: "month", title: "Lav en plan for besøg, kørsel og aflastning", due_days: 14 },
  ],
  fire: [
    { key: "safe", phase: "hours", title: "Få alle i sikkerhed, og tæl, at alle er der", note: "Følg kriseplanen for brand og evakuering.", due_days: 0, link: "crisis_plan" },
    { key: "claim", phase: "hours", title: "Anmeld skaden til forsikringsselskabet", note: "Ring på skadetelefonen. Selskabet kan sende skadeservice.", due_days: 0, link: "policy" },
    { key: "photos", phase: "hours", title: "Fotografér skaderne, før der ryddes op", due_days: 1 },
    { key: "secure", phase: "hours", title: "Sikr boligen: luk for vand og strøm, dæk huller", due_days: 1, link: "crisis_plan" },
    { key: "housing", phase: "hours", title: "Find et sted at bo", note: "Familie, venner eller genhusning via forsikringen.", due_days: 1 },
    { key: "inventory", phase: "week", title: "Lav en liste over ødelagte ting med købspris og kvitteringer", note: "Bolig og inventar har genstande med pris, dato og bilag.", due_days: 14, link: "items" },
    { key: "bank", phase: "week", title: "Giv bank og realkredit besked", due_days: 7, link: "loan" },
    { key: "address", phase: "week", title: "Midlertidig adresse: post, skole, arbejde og institution", due_days: 7 },
    { key: "repairs", phase: "month", title: "Aftal genopbygning og håndværkere med forsikringen", due_days: 30, link: "policy" },
    { key: "replace", phase: "later", title: "Genanskaf og registrér nye ting i PPM", due_days: 90, link: "items" },
  ],
};

export interface RunbookStep {
  /** step_key for PPM's steps, the row id for the household's own. */
  ref: string;
  key: string | null;
  id: string | null;
  own: boolean;
  phase: Phase;
  title: string;
  note: string | null;
  due_days: number | null;
  link: RunbookLink | null;
  responsible_person_id: string | null;
  responsible: string | null;
  hidden: boolean;
  sort_order: number;
}

const phaseIndex = (p: string) => PHASES.indexOf(p as Phase);

function sortSteps<T extends { phase: string; due_days?: number | null; sort_order: number }>(steps: T[]): T[] {
  return steps
    .map((s, i) => ({ s, i }))
    .sort((a, b) => phaseIndex(a.s.phase) - phaseIndex(b.s.phase) || (a.s.due_days ?? 9999) - (b.s.due_days ?? 9999) || a.s.sort_order - b.s.sort_order || a.i - b.i)
    .map((x) => x.s);
}

function assertRunbook(r: string): asserts r is Runbook {
  if (!RUNBOOKS.includes(r as Runbook)) throw new Error("Ukendt køreplan");
}

/** The runbook: PPM's steps with the household's changes, and its own steps. Hidden steps only with includeHidden. */
export async function runbookSteps(db: DbAdapter, runbook: Runbook, opts: { includeHidden?: boolean } = {}): Promise<RunbookStep[]> {
  assertRunbook(runbook);
  const rows = await db.select<Row>(
    `SELECT s.*, p.name AS responsible FROM runbook_step s LEFT JOIN person p ON p.id = s.responsible_person_id
      WHERE s.runbook = ? AND s.archived_at IS NULL`,
    [runbook],
  );
  const byKey = new Map(rows.filter((r) => r.step_key).map((r) => [String(r.step_key), r]));
  const out: RunbookStep[] = DEFAULT_STEPS[runbook].map((d, i) => {
    const r = byKey.get(d.key);
    return {
      ref: d.key,
      key: d.key,
      id: r ? String(r.id) : null,
      own: false,
      phase: (r?.phase as Phase | undefined) ?? d.phase,
      title: r ? String(r.title) : d.title,
      note: r ? ((r.note as string | null) ?? null) : (d.note ?? null),
      due_days: r ? ((r.due_days as number | null) ?? null) : (d.due_days ?? null),
      link: d.link ?? null,
      responsible_person_id: (r?.responsible_person_id as string | null) ?? null,
      responsible: (r?.responsible as string | null) ?? null,
      hidden: r?.hidden === 1,
      sort_order: r ? Number(r.sort_order) : i,
    };
  });
  for (const r of rows.filter((x) => !x.step_key)) {
    out.push({
      ref: String(r.id),
      key: null,
      id: String(r.id),
      own: true,
      phase: r.phase as Phase,
      title: String(r.title),
      note: (r.note as string | null) ?? null,
      due_days: (r.due_days as number | null) ?? null,
      link: null,
      responsible_person_id: (r.responsible_person_id as string | null) ?? null,
      responsible: (r.responsible as string | null) ?? null,
      hidden: r.hidden === 1,
      sort_order: Number(r.sort_order),
    });
  }
  return sortSteps(out.filter((s) => opts.includeHidden || !s.hidden));
}

export interface StepPatch {
  phase?: Phase;
  title?: string;
  note?: string | null;
  due_days?: number | null;
  responsible_person_id?: string | null;
  hidden?: boolean;
}

function cleanPatch(p: StepPatch): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (p.phase !== undefined) out.phase = p.phase;
  if (p.title !== undefined) out.title = p.title.trim();
  if (p.note !== undefined) out.note = p.note && p.note.trim() ? p.note.trim() : null;
  if (p.due_days !== undefined) out.due_days = p.due_days;
  if (p.responsible_person_id !== undefined) out.responsible_person_id = p.responsible_person_id || null;
  if (p.hidden !== undefined) out.hidden = p.hidden ? 1 : 0;
  return out;
}

/** Changes a step: one of PPM's (by its key; the first change stores a copy) or the household's own (by id). */
export async function saveRunbookStep(ctx: Ctx, runbook: Runbook, ref: string, patch: StepPatch): Promise<Row> {
  assertRunbook(runbook);
  const def = DEFAULT_STEPS[runbook].find((d) => d.key === ref);
  const data = cleanPatch(patch);
  if (!def) return updateEntity(ctx, "runbook_step", ref, data);
  const [existing] = await ctx.db.select<Row>("SELECT id FROM runbook_step WHERE runbook = ? AND step_key = ?", [runbook, ref]);
  if (existing) return updateEntity(ctx, "runbook_step", String(existing.id), data);
  return createEntity(ctx, "runbook_step", {
    runbook,
    step_key: ref,
    phase: def.phase,
    title: def.title,
    note: def.note ?? null,
    due_days: def.due_days ?? null,
    sort_order: DEFAULT_STEPS[runbook].indexOf(def),
    ...data,
  } as never);
}

/** PPM's step as suggested again (the household's changes and responsible person are dropped). */
export async function resetRunbookStep(ctx: Ctx, runbook: Runbook, key: string): Promise<void> {
  const def = DEFAULT_STEPS[runbook].find((d) => d.key === key);
  if (!def) throw new Error("Ukendt trin");
  const [existing] = await ctx.db.select<Row>("SELECT id FROM runbook_step WHERE runbook = ? AND step_key = ?", [runbook, key]);
  if (!existing) return;
  await updateEntity(ctx, "runbook_step", String(existing.id), {
    phase: def.phase,
    title: def.title,
    note: def.note ?? null,
    due_days: def.due_days ?? null,
    responsible_person_id: null,
    hidden: 0,
    sort_order: DEFAULT_STEPS[runbook].indexOf(def),
  });
}

/** The household's own step. */
export async function addRunbookStep(ctx: Ctx, runbook: Runbook, input: StepPatch & { title: string; phase: Phase }): Promise<Row> {
  assertRunbook(runbook);
  return createEntity(ctx, "runbook_step", { runbook, sort_order: 1000, ...cleanPatch(input) } as never);
}

// ---------- Running a runbook ----------

export interface RunbookEventStep {
  id: string;
  phase: Phase;
  title: string;
  note: string | null;
  link: RunbookLink | null;
  due_date: string | null;
  responsible_person_id: string | null;
  responsible: string | null;
  done_date: string | null;
  overdue: boolean;
}

export interface RunbookEvent {
  id: string;
  runbook: Runbook;
  label: string;
  person_id: string | null;
  person: string | null;
  event_date: string;
  note: string | null;
  closed_date: string | null;
  total: number;
  done: number;
  overdue: number;
  /** The next open step by deadline. */
  next: RunbookEventStep | null;
  steps: RunbookEventStep[];
}

/** Starts a runbook: copies its visible steps with deadlines as dates. */
export async function startRunbook(ctx: Ctx, input: { runbook: Runbook; event_date: string; person_id?: string | null; note?: string | null }): Promise<Row> {
  assertRunbook(input.runbook);
  const steps = await runbookSteps(ctx.db, input.runbook);
  return ctx.db.transaction(async (tx) => {
    const c = withDb(ctx, tx);
    const ev = await createEntity(c, "runbook_event", {
      runbook: input.runbook,
      event_date: input.event_date,
      person_id: input.person_id || null,
      note: input.note && input.note.trim() ? input.note.trim() : null,
    });
    let i = 0;
    for (const s of steps) {
      await createEntity(c, "runbook_event_step", {
        event_id: String(ev.id),
        phase: s.phase,
        title: s.title,
        note: s.note,
        link: s.link,
        due_date: s.due_days === null ? null : addDays(input.event_date, s.due_days),
        responsible_person_id: s.responsible_person_id,
        sort_order: i++,
      });
    }
    return ev;
  });
}

/** Running (and, with includeClosed, closed) events with their checklists. */
export async function runbookEvents(db: DbAdapter, opts: { today: string; includeClosed?: boolean; id?: string }): Promise<RunbookEvent[]> {
  const where = ["e.archived_at IS NULL"];
  const params: string[] = [];
  if (!opts.includeClosed) where.push("e.closed_date IS NULL");
  if (opts.id) {
    where.push("e.id = ?");
    params.push(opts.id);
  }
  const events = await db.select<Row>(
    `SELECT e.*, p.name AS person FROM runbook_event e LEFT JOIN person p ON p.id = e.person_id
      WHERE ${where.join(" AND ")} ORDER BY e.closed_date IS NOT NULL, e.event_date DESC`,
    params,
  );
  const out: RunbookEvent[] = [];
  for (const e of events) {
    const rows = await db.select<Row>(
      `SELECT s.*, p.name AS responsible FROM runbook_event_step s LEFT JOIN person p ON p.id = s.responsible_person_id
        WHERE s.event_id = ? ORDER BY s.sort_order`,
      [String(e.id)],
    );
    const steps: RunbookEventStep[] = rows.map((r) => ({
      id: String(r.id),
      phase: r.phase as Phase,
      title: String(r.title),
      note: (r.note as string | null) ?? null,
      link: (r.link as RunbookLink | null) ?? null,
      due_date: (r.due_date as string | null) ?? null,
      responsible_person_id: (r.responsible_person_id as string | null) ?? null,
      responsible: (r.responsible as string | null) ?? null,
      done_date: (r.done_date as string | null) ?? null,
      overdue: !r.done_date && !!r.due_date && String(r.due_date) < opts.today,
    }));
    const open = steps.filter((s) => !s.done_date).sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
    out.push({
      id: String(e.id),
      runbook: e.runbook as Runbook,
      label: RUNBOOK_LABELS[e.runbook as Runbook],
      person_id: (e.person_id as string | null) ?? null,
      person: (e.person as string | null) ?? null,
      event_date: String(e.event_date),
      note: (e.note as string | null) ?? null,
      closed_date: (e.closed_date as string | null) ?? null,
      total: steps.length,
      done: steps.length - open.length,
      overdue: steps.filter((s) => s.overdue).length,
      next: open[0] ?? null,
      steps,
    });
  }
  return out;
}

export async function setRunbookStepDone(ctx: Ctx, stepId: string, done: boolean): Promise<Row> {
  return updateEntity(ctx, "runbook_event_step", stepId, { done_date: done ? ctx.clock.today() : null });
}

export async function setRunbookStepResponsible(ctx: Ctx, stepId: string, personId: string | null): Promise<Row> {
  return updateEntity(ctx, "runbook_event_step", stepId, { responsible_person_id: personId || null });
}

/** Closes a running runbook (or opens it again with closed = false). */
export async function closeRunbookEvent(ctx: Ctx, id: string, closed = true): Promise<Row> {
  return updateEntity(ctx, "runbook_event", id, { closed_date: closed ? ctx.clock.today() : null });
}

// ---------- Funeral wishes and who to tell ----------

export const FUNERAL_FORMS: Record<string, string> = { burial: "Begravelse (kiste i jorden)", cremation: "Bisættelse (kremering)", undecided: "Ikke besluttet" };
export const FUNERAL_CEREMONIES: Record<string, string> = { church: "Kirkelig", civil: "Borgerlig", none: "Ingen ceremoni" };

export async function funeralWish(db: DbAdapter, personId: string): Promise<Row | null> {
  const [r] = await db.select<Row>(
    "SELECT f.*, c.name AS undertaker, c.phone AS undertaker_phone FROM funeral_wish f LEFT JOIN contact c ON c.id = f.undertaker_contact_id WHERE f.person_id = ?",
    [personId],
  );
  return r ?? null;
}

export type FuneralWishInput = Partial<Record<"form" | "ceremony" | "place" | "resting_place" | "music" | "wishes" | "undertaker_contact_id", string | null>> & { registered?: 0 | 1 };

/** Saves a person's funeral wishes (one row per person). Empty text is stored as nothing. */
export async function saveFuneralWish(ctx: Ctx, personId: string, input: FuneralWishInput): Promise<Row> {
  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) patch[k] = typeof v === "string" ? (v.trim() ? v.trim() : null) : v;
  const [existing] = await ctx.db.select<Row>("SELECT id FROM funeral_wish WHERE person_id = ?", [personId]);
  if (existing) return updateEntity(ctx, "funeral_wish", String(existing.id), patch);
  return createEntity(ctx, "funeral_wish", { person_id: personId, ...patch } as never);
}

export interface NotifyRow {
  id: string;
  name: string;
  relation: string | null;
  phone: string | null;
  email: string | null;
  note: string | null;
  person_id: string | null;
  /** True when the row is for every death in the household (person_id NULL). */
  everyone: boolean;
}

/** Who to tell when this person dies: rows for the person and rows for the whole household. */
export async function deathNotifyList(db: DbAdapter, personId: string | null): Promise<NotifyRow[]> {
  const rows = await db.select<Row>(
    `SELECT n.*, COALESCE(n.phone, p.phone, c.phone) AS any_phone, COALESCE(n.email, p.email, c.email) AS any_email
       FROM death_notify n LEFT JOIN person p ON p.id = n.notify_person_id LEFT JOIN contact c ON c.id = n.contact_id
      WHERE n.archived_at IS NULL AND (n.person_id IS NULL ${personId ? "OR n.person_id = ?" : ""})
      ORDER BY n.person_id IS NULL, n.name`,
    personId ? [personId] : [],
  );
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    relation: (r.relation as string | null) ?? null,
    phone: (r.any_phone as string | null) ?? null,
    email: (r.any_email as string | null) ?? null,
    note: (r.note as string | null) ?? null,
    person_id: (r.person_id as string | null) ?? null,
    everyone: !r.person_id,
  }));
}

// ---------- What PPM knows ----------

export interface EstateLine {
  type: "testament" | "pension" | "policy" | "loan" | "recurring_expense" | "property" | "account" | "vehicle";
  id: string;
  title: string;
  detail: string | null;
}

export interface EstateOverview {
  testaments: EstateLine[];
  pensions: EstateLine[];
  policies: EstateLine[];
  loans: EstateLine[];
  recurring: EstateLine[];
  properties: EstateLine[];
  accounts: EstateLine[];
  vehicles: EstateLine[];
}

const kr = (minor: unknown) => (minor === null || minor === undefined ? null : `${(Number(minor) / 100).toLocaleString("da-DK", { maximumFractionDigits: 0 })} kr.`);
const joined = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ") || null;

/**
 * What PPM already knows that the survivors need, for one person (or the whole household with null).
 * Testaments, pensions and recurring expenses are filtered on the person where PPM knows the owner;
 * the rest is the household's.
 */
export async function estateOverview(db: DbAdapter, personId: string | null): Promise<EstateOverview> {
  const p = personId ? [personId] : [];
  const testaments = (
    await db.select<Row>(
      `SELECT t.id, t.title, t.storage_location, t.registered, l.name AS lawyer, e.name AS executor FROM testament t
         LEFT JOIN contact l ON l.id = t.lawyer_contact_id LEFT JOIN contact e ON e.id = t.executor_contact_id
        WHERE t.archived_at IS NULL AND t.revoked_date IS NULL ${personId ? "AND (t.person_id = ? OR t.co_person_id = ? OR t.person_id IS NULL)" : ""}
        ORDER BY t.title`,
      personId ? [personId, personId] : [],
    )
  ).map((r) => ({
    type: "testament" as const,
    id: String(r.id),
    title: String(r.title),
    detail: joined(r.storage_location ? `Originalen: ${r.storage_location}` : null, r.registered === 1 && "registreret", r.lawyer ? `Advokat: ${r.lawyer}` : null, r.executor ? `Bobestyrer: ${r.executor}` : null),
  }));
  const pensions = (
    await db.select<Row>(
      `SELECT x.id, x.name, x.death_cover_minor, x.beneficiaries, x.policy_number, c.name AS provider, c.phone FROM pension x LEFT JOIN contact c ON c.id = x.provider_contact_id
        WHERE x.archived_at IS NULL ${personId ? "AND (x.person_id = ? OR x.person_id IS NULL)" : ""} ORDER BY x.name`,
      p,
    )
  ).map((r) => ({
    type: "pension" as const,
    id: String(r.id),
    title: String(r.name),
    detail: joined(r.provider as string | null, r.policy_number ? `nr. ${r.policy_number}` : null, r.phone as string | null, r.death_cover_minor ? `Ved død: ${kr(r.death_cover_minor)}` : null, r.beneficiaries ? `Begunstigede: ${r.beneficiaries}` : null),
  }));
  const policies = (
    await db.select<Row>(
      `SELECT x.id, x.title, x.policy_number, COALESCE(c.name, x.insurer_name) AS insurer, COALESCE(x.claims_phone, c.phone) AS phone FROM policy x LEFT JOIN contact c ON c.id = x.insurer_contact_id
        WHERE x.archived_at IS NULL ORDER BY x.kind NOT IN ('life','accident'), x.title`,
    )
  ).map((r) => ({ type: "policy" as const, id: String(r.id), title: String(r.title), detail: joined(r.insurer as string | null, r.policy_number ? `police ${r.policy_number}` : null, r.phone as string | null) }));
  const loans = (
    await db.select<Row>(
      `SELECT x.id, x.name, x.loan_number, x.balance_minor, c.name AS lender, c.phone FROM loan x LEFT JOIN contact c ON c.id = x.lender_contact_id WHERE x.archived_at IS NULL ORDER BY x.name`,
    )
  ).map((r) => ({ type: "loan" as const, id: String(r.id), title: String(r.name), detail: joined(r.lender as string | null, r.loan_number ? `nr. ${r.loan_number}` : null, r.balance_minor !== null ? `Restgæld ${kr(r.balance_minor)}` : null, r.phone as string | null) }));
  const recurring = (
    await db.select<Row>(
      `SELECT x.id, x.name, x.amount_minor, x.period, c.name AS company FROM recurring_expense x LEFT JOIN contact c ON c.id = x.contact_id
        WHERE x.archived_at IS NULL ${
          personId
            ? "AND (x.person_id = ? OR EXISTS (SELECT 1 FROM person_link l WHERE l.target_type = 'recurring_expense' AND l.target_id = x.id AND l.person_id = ?))"
            : ""
        } ORDER BY x.name`,
      personId ? [personId, personId] : [],
    )
  ).map((r) => ({
    type: "recurring_expense" as const,
    id: String(r.id),
    title: String(r.name),
    detail: joined(r.company as string | null, `${kr(r.amount_minor)} pr. ${({ month: "måned", quarter: "kvartal", half_year: "halvår", year: "år" } as Record<string, string>)[String(r.period)]}`),
  }));
  const properties = (await db.select<Row>("SELECT id, name, address, owned FROM property WHERE archived_at IS NULL ORDER BY name")).map((r) => ({
    type: "property" as const,
    id: String(r.id),
    title: String(r.name),
    detail: joined(r.address as string | null, r.owned === 1 ? "ejet" : "lejet"),
  }));
  const accounts = (await db.select<Row>("SELECT id, name, bank, last4 FROM account WHERE archived_at IS NULL ORDER BY name")).map((r) => ({
    type: "account" as const,
    id: String(r.id),
    title: String(r.name),
    detail: joined(r.bank as string | null, r.last4 ? `…${r.last4}` : null),
  }));
  const vehicles = (await db.select<Row>("SELECT id, name, registration FROM vehicle WHERE archived_at IS NULL ORDER BY name")).map((r) => ({
    type: "vehicle" as const,
    id: String(r.id),
    title: String(r.name),
    detail: (r.registration as string | null) ?? null,
  }));
  return { testaments, pensions, policies, loans, recurring, properties, accounts, vehicles };
}
