/**
 * Events for the calendar and the timeline: dates from across the app in one shape. Each kind can be
 * switched on and off. Health events respect private health data (spec 03).
 */
import type { DbAdapter, SqlValue } from "../db/adapter";
import { hiddenFor, isHidden, targetHidden } from "./privacy";

export const TIMELINE_KINDS = [
  { id: "task", label: "Opgaver", module: "tasks" },
  { id: "event", label: "Events", module: "events" },
  { id: "work_order", label: "Arbejdsordrer", module: "maintenance" },
  { id: "purchase", label: "Køb", module: "home" },
  { id: "warranty", label: "Garanti og reklamationsret", module: "home" },
  { id: "lending", label: "Udlån", module: "home" },
  { id: "gift", label: "Gaver", module: "gifts" },
  { id: "gift_card", label: "Gavekort, der udløber", module: "gifts" },
  { id: "policy", label: "Forsikringer", module: "insurance" },
  { id: "recurring", label: "Faste udgifter og bindinger", module: "finance" },
  { id: "loan", label: "Lån", module: "finance" },
  { id: "meal", label: "Madplan", module: "food" },
  { id: "health", label: "Helbred", module: "health" },
  { id: "document", label: "Dokumenter", module: "documents" },
  { id: "communication", label: "Kommunikation", module: "communication" },
] as const;

export type TimelineKind = (typeof TIMELINE_KINDS)[number]["id"];
export const DEFAULT_TIMELINE_KINDS: TimelineKind[] = ["task", "event", "work_order", "purchase", "warranty", "lending", "gift_card", "policy", "recurring", "loan", "communication"];

export interface TimelineEvent {
  id: string;
  kind: TimelineKind;
  /** YYYY-MM-DD */
  start: string;
  /** Last day of a period (inclusive), or null for a single day. */
  end: string | null;
  /** The period is still going on; `end` is today, not a real end date. */
  ongoing?: boolean;
  title: string;
  detail: string | null;
  status: "open" | "done" | "overdue" | null;
  /** The record behind the event, for navigation. */
  ref: { type: string; id: string };
}

interface Opts {
  from: string;
  to: string;
  kinds?: TimelineKind[];
  today: string;
  /** The logged-in user; persons with health data private to another user are left out. */
  userId: string | null;
}

type Raw = Record<string, SqlValue>;
/** 2026-11-23 → 23.11.2026 (Danish date in event details). */
const da = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const str = (v: SqlValue | undefined) => (v === null || v === undefined ? null : String(v));

/** All events overlapping [from, to], sorted by start date. */
export async function timelineEvents(db: DbAdapter, o: Opts): Promise<TimelineEvent[]> {
  const kinds = new Set<TimelineKind>(o.kinds ?? DEFAULT_TIMELINE_KINDS);
  const out: TimelineEvent[] = [];
  const inRange = (d: string | null) => d !== null && d >= o.from && d <= o.to;
  const overlaps = (s: string, e: string | null) => s <= o.to && (e ?? s) >= o.from;
  const sel = (sql: string, params: SqlValue[] = []) => db.select<Raw>(sql, params);
  // Private items, gifts and documents of another user, and events about them, are left out (schemaVersion 29).
  const hidden = await hiddenFor(db, o.userId, o.today);
  const push = (e: TimelineEvent, target?: { type: SqlValue | undefined; id: SqlValue | undefined }) => {
    if (isHidden(hidden, e.ref.type, e.ref.id) || (target && targetHidden(hidden, target.type, target.id))) return;
    if (overlaps(e.start, e.end)) out.push(e);
  };

  if (kinds.has("task")) {
    const rows = await sel(
      `SELECT o.id, o.due_date, o.completed_date, o.status, t.id AS task_id, t.title, t.module, t.target_type, t.target_id FROM task_occurrence o JOIN task t ON t.id = o.task_id
         LEFT JOIN person p ON t.target_type = 'person' AND p.id = t.target_id
        WHERE t.status != 'archived' AND o.status != 'skipped'
          AND NOT (t.module = 'health' AND p.health_private_user_id IS NOT NULL AND p.health_private_user_id IS NOT ?)
          AND ((o.status = 'open' AND o.due_date BETWEEN ? AND ?) OR (o.status = 'done' AND o.completed_date BETWEEN ? AND ?))`,
      [o.userId, o.from, o.to, o.from, o.to],
    );
    for (const r of rows) {
      const done = r.status === "done";
      const date = String(done ? r.completed_date : r.due_date);
      push({ id: `task:${r.id}`, kind: "task", start: date, end: null, title: String(r.title), detail: done ? "Udført" : null, status: done ? "done" : date < o.today ? "overdue" : "open", ref: { type: "task", id: String(r.task_id) } }, { type: r.target_type, id: r.target_id });
    }
  }
  if (kinds.has("event")) {
    // Declined and cancelled events are left out; private ones by `push` (schemaVersion 40).
    const going = "archived_at IS NULL AND cancelled = 0 AND COALESCE(response, '') != 'no'";
    for (const r of await sel(`SELECT id, title, start_date, start_time, end_date, venue, response FROM event WHERE ${going} AND start_date <= ? AND COALESCE(end_date, start_date) >= ?`, [o.to, o.from])) {
      const detail = [r.start_time ? `kl. ${r.start_time}` : null, r.venue, r.response === "pending" ? "Mangler svar" : r.response === "maybe" ? "Måske" : null].filter(Boolean).join(" · ");
      push({ id: `event:${r.id}`, kind: "event", start: String(r.start_date), end: r.end_date === r.start_date ? null : str(r.end_date), title: String(r.title), detail: detail || null, status: null, ref: { type: "event", id: String(r.id) } });
    }
    for (const r of await sel(`SELECT id, title, rsvp_date, rsvp_to FROM event WHERE ${going} AND response = 'pending' AND rsvp_date BETWEEN ? AND ?`, [o.from, o.to]))
      push({ id: `event:rsvp:${r.id}`, kind: "event", start: String(r.rsvp_date), end: null, title: `Svar udbedes: ${r.title}`, detail: str(r.rsvp_to), status: String(r.rsvp_date) < o.today ? "overdue" : "open", ref: { type: "event", id: String(r.id) } });
  }
  if (kinds.has("work_order")) {
    const rows = await sel(
      `SELECT id, title, status, reported_date, completed_date, target_type, target_id FROM work_order WHERE archived_at IS NULL AND status != 'cancelled' AND reported_date <= ? AND COALESCE(completed_date, ?) >= ?`,
      [o.to, o.today > o.to ? o.to : o.today, o.from],
    );
    for (const r of rows) {
      const done = ["done", "invoiced", "closed"].includes(String(r.status));
      const end = str(r.completed_date) ?? (done ? null : o.today);
      push({ id: `work_order:${r.id}`, kind: "work_order", start: String(r.reported_date), end, ongoing: !done && !r.completed_date, title: String(r.title), detail: done ? null : "I gang", status: done ? "done" : "open", ref: { type: "work_order", id: String(r.id) } }, { type: r.target_type, id: r.target_id });
    }
  }
  if (kinds.has("purchase")) {
    for (const r of await sel("SELECT id, name, purchase_date FROM item WHERE archived_at IS NULL AND purchase_date BETWEEN ? AND ?", [o.from, o.to]))
      push({ id: `purchase:item:${r.id}`, kind: "purchase", start: String(r.purchase_date), end: null, title: `Købt: ${r.name}`, detail: null, status: null, ref: { type: "item", id: String(r.id) } });
    for (const r of await sel("SELECT id, name, purchase_date FROM vehicle WHERE archived_at IS NULL AND purchase_date BETWEEN ? AND ?", [o.from, o.to]))
      push({ id: `purchase:vehicle:${r.id}`, kind: "purchase", start: String(r.purchase_date), end: null, title: `Købt: ${r.name}`, detail: null, status: null, ref: { type: "vehicle", id: String(r.id) } });
  }
  if (kinds.has("warranty")) {
    const rows = await sel(
      "SELECT id, name, warranty_until, complaint_until FROM item WHERE archived_at IS NULL AND (warranty_until BETWEEN ? AND ? OR complaint_until BETWEEN ? AND ?)",
      [o.from, o.to, o.from, o.to],
    );
    for (const r of rows) {
      if (inRange(str(r.warranty_until))) push({ id: `warranty:${r.id}`, kind: "warranty", start: String(r.warranty_until), end: null, title: `Garanti udløber: ${r.name}`, detail: null, status: null, ref: { type: "item", id: String(r.id) } });
      if (inRange(str(r.complaint_until))) push({ id: `complaint:${r.id}`, kind: "warranty", start: String(r.complaint_until), end: null, title: `Reklamationsret udløber: ${r.name}`, detail: null, status: null, ref: { type: "item", id: String(r.id) } });
    }
  }
  if (kinds.has("lending")) {
    const rows = await sel(
      `SELECT l.id, l.item_id, l.lent_date, l.due_date, l.returned_date, COALESCE(i.name, l.title) AS thing, COALESCE(p.name, c.name, l.borrower_name) AS borrower
         FROM lending l LEFT JOIN item i ON i.id = l.item_id LEFT JOIN person p ON p.id = l.borrower_person_id LEFT JOIN contact c ON c.id = l.borrower_contact_id
        WHERE l.archived_at IS NULL AND l.lent_date <= ?`,
      [o.to],
    );
    for (const r of rows) {
      const returned = str(r.returned_date);
      const due = str(r.due_date);
      const end = returned ?? (due && due > o.today ? due : o.today);
      const overdue = !returned && due !== null && due < o.today;
      push({ id: `lending:${r.id}`, kind: "lending", start: String(r.lent_date), end, ongoing: !returned && end === o.today, title: `${r.thing} lånt ud til ${r.borrower}`, detail: returned ? `Afleveret ${da(returned)}` : due ? `Afleveres ${da(due)}` : "Ingen afleveringsdato", status: returned ? "done" : overdue ? "overdue" : "open", ref: { type: "lending", id: String(r.id) } }, { type: "item", id: r.item_id });
    }
  }
  if (kinds.has("gift")) {
    const rows = await sel(
      `SELECT g.id, g.direction, g.title, g.occasion, g.gift_date, p.name AS person FROM gift g JOIN person p ON p.id = g.person_id WHERE g.archived_at IS NULL AND g.gift_date BETWEEN ? AND ?`,
      [o.from, o.to],
    );
    for (const r of rows)
      push({ id: `gift:${r.id}`, kind: "gift", start: String(r.gift_date), end: null, title: r.direction === "received" ? `Gave fra ${r.person}: ${r.title}` : `Gave til ${r.person}: ${r.title}`, detail: str(r.occasion), status: null, ref: { type: "gift", id: String(r.id) } });
  }
  if (kinds.has("gift_card")) {
    // Only cards the household can still use (or could have used); private ones are left out by `push` (schemaVersion 42).
    for (const r of await sel("SELECT id, title, expiry_date, location_note FROM gift_card WHERE archived_at IS NULL AND direction = 'received' AND used_date IS NULL AND expiry_date BETWEEN ? AND ?", [o.from, o.to]))
      push({ id: `gift_card:${r.id}`, kind: "gift_card", start: String(r.expiry_date), end: null, title: `Gavekort udløber: ${r.title}`, detail: str(r.location_note), status: String(r.expiry_date) < o.today ? "overdue" : "open", ref: { type: "gift_card", id: String(r.id) } });
  }
  if (kinds.has("policy")) {
    for (const r of await sel("SELECT id, title, renewal_date FROM policy WHERE archived_at IS NULL AND renewal_date BETWEEN ? AND ?", [o.from, o.to]))
      push({ id: `policy:${r.id}`, kind: "policy", start: String(r.renewal_date), end: null, title: `Fornyelse: ${r.title}`, detail: null, status: null, ref: { type: "policy", id: String(r.id) } });
  }
  if (kinds.has("recurring")) {
    const rows = await sel(
      "SELECT id, name, next_date, binding_until, end_date FROM recurring_expense WHERE archived_at IS NULL AND (next_date BETWEEN ? AND ? OR binding_until BETWEEN ? AND ? OR end_date BETWEEN ? AND ?)",
      [o.from, o.to, o.from, o.to, o.from, o.to],
    );
    for (const r of rows) {
      const ref = { type: "recurring_expense", id: String(r.id) };
      if (inRange(str(r.next_date))) push({ id: `recurring:next:${r.id}`, kind: "recurring", start: String(r.next_date), end: null, title: `Betaling: ${r.name}`, detail: null, status: null, ref });
      if (inRange(str(r.binding_until))) push({ id: `recurring:binding:${r.id}`, kind: "recurring", start: String(r.binding_until), end: null, title: `Binding slutter: ${r.name}`, detail: null, status: null, ref });
      if (inRange(str(r.end_date))) push({ id: `recurring:end:${r.id}`, kind: "recurring", start: String(r.end_date), end: null, title: `Slutter: ${r.name}`, detail: null, status: null, ref });
    }
  }
  if (kinds.has("loan")) {
    for (const r of await sel("SELECT id, name, start_date, end_date FROM loan WHERE archived_at IS NULL AND (start_date IS NOT NULL OR end_date IS NOT NULL)")) {
      const start = str(r.start_date);
      const end = str(r.end_date);
      if (start && end) push({ id: `loan:${r.id}`, kind: "loan", start, end, title: String(r.name), detail: `Sidste ydelse ${da(end)}`, status: null, ref: { type: "loan", id: String(r.id) } });
      else if (end) push({ id: `loan:${r.id}`, kind: "loan", start: end, end: null, title: `Sidste ydelse: ${r.name}`, detail: null, status: null, ref: { type: "loan", id: String(r.id) } });
      else if (start) push({ id: `loan:${r.id}`, kind: "loan", start, end: null, title: `Lån optaget: ${r.name}`, detail: null, status: null, ref: { type: "loan", id: String(r.id) } });
    }
  }
  if (kinds.has("meal")) {
    const rows = await sel(
      "SELECT m.id, m.plan_date, m.meal, COALESCE(r.name, m.title) AS name FROM meal_plan_entry m LEFT JOIN recipe r ON r.id = m.recipe_id WHERE m.plan_date BETWEEN ? AND ?",
      [o.from, o.to],
    );
    const MEAL: Record<string, string> = { breakfast: "Morgenmad", lunch: "Frokost", dinner: "Aftensmad", snack: "Mellemmåltid" };
    for (const r of rows) push({ id: `meal:${r.id}`, kind: "meal", start: String(r.plan_date), end: null, title: String(r.name), detail: MEAL[String(r.meal)] ?? null, status: null, ref: { type: "meal_plan_entry", id: String(r.id) } });
  }
  if (kinds.has("health")) {
    const visible = "(p.health_private_user_id IS NULL OR p.health_private_user_id IS ?)";
    const VISIT: Record<string, string> = { gp: "Læge", dentist: "Tandlæge", specialist: "Speciallæge", hospital: "Hospital", physio: "Fysioterapeut", other: "Besøg" };
    for (const r of await sel(`SELECT v.id, v.visit_date, v.kind, p.name, p.id AS pid FROM health_visit v JOIN person p ON p.id = v.person_id WHERE ${visible} AND v.visit_date BETWEEN ? AND ?`, [o.userId, o.from, o.to]))
      push({ id: `health:visit:${r.id}`, kind: "health", start: String(r.visit_date), end: null, title: `${VISIT[String(r.kind)] ?? "Besøg"}: ${r.name}`, detail: null, status: String(r.visit_date) < o.today ? "done" : "open", ref: { type: "person", id: String(r.pid) } });
    for (const r of await sel(`SELECT v.id, v.vaccine, v.next_due_date, p.name, p.id AS pid FROM health_vaccination v JOIN person p ON p.id = v.person_id WHERE ${visible} AND v.next_due_date BETWEEN ? AND ?`, [o.userId, o.from, o.to]))
      push({ id: `health:vacc:${r.id}`, kind: "health", start: String(r.next_due_date), end: null, title: `Vaccination (${r.vaccine}): ${r.name}`, detail: null, status: null, ref: { type: "person", id: String(r.pid) } });
  }
  if (kinds.has("document")) {
    for (const r of await sel("SELECT id, COALESCE(title, filename) AS title, doc_date FROM document WHERE archived_at IS NULL AND doc_date BETWEEN ? AND ?", [o.from, o.to]))
      push({ id: `document:${r.id}`, kind: "document", start: String(r.doc_date), end: null, title: String(r.title), detail: null, status: null, ref: { type: "document", id: String(r.id) } });
  }
  if (kinds.has("communication")) {
    // Cases private to another user are left out, with their entries (migration 0020).
    const visible = "(c.private_user_id IS NULL OR c.private_user_id IS ?)";
    const DIR: Record<string, string> = { in: "Fra", out: "Til", note: "Note" };
    const rows = await sel(
      `SELECT e.id, e.entry_date, e.direction, e.subject, c.id AS case_id, c.title AS case_title, k.name AS contact
         FROM comm_entry e JOIN comm_case c ON c.id = e.case_id LEFT JOIN contact k ON k.id = COALESCE(e.contact_id, c.contact_id)
        WHERE c.archived_at IS NULL AND ${visible} AND e.entry_date BETWEEN ? AND ?`,
      [o.userId, o.from, o.to],
    );
    for (const r of rows) {
      const who = r.direction === "note" ? "Note" : r.contact ? `${DIR[String(r.direction)]} ${r.contact}` : null;
      push({ id: `communication:entry:${r.id}`, kind: "communication", start: String(r.entry_date), end: null, title: String(r.subject), detail: [r.case_title, who].filter(Boolean).join(" · "), status: null, ref: { type: "comm_case", id: String(r.case_id) } });
    }
    for (const r of await sel(`SELECT c.id, c.title, c.next_date, c.next_action FROM comm_case c WHERE c.archived_at IS NULL AND c.status != 'closed' AND ${visible} AND c.next_date BETWEEN ? AND ?`, [o.userId, o.from, o.to]))
      push({ id: `communication:next:${r.id}`, kind: "communication", start: String(r.next_date), end: null, title: `Frist: ${r.title}`, detail: str(r.next_action), status: String(r.next_date) < o.today ? "overdue" : "open", ref: { type: "comm_case", id: String(r.id) } });
  }
  return out.sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title, "da"));
}
