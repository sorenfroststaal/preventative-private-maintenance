/**
 * Events (schemaVersion 40): invitations (weddings, confirmations, funerals …), tickets (concerts, matches …)
 * and other things the household is going to or has been to, with an answer and a deadline for invitations,
 * who is going, and tickets and invitations attached via document_link.
 */
import type { DbAdapter, SqlValue } from "../db/adapter";
import type { Row } from "../domain/registry";
import { addDays } from "../recurrence/dates";
import { createEntity, deleteLink, mustGet, updateEntity, ValidationError, withDb, type Ctx } from "./entities";

export const EVENT_KINDS = ["invitation", "ticket", "other"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
export const EVENT_RESPONSES = ["pending", "yes", "maybe", "no"] as const;
export type EventResponse = (typeof EVENT_RESPONSES)[number];

export interface EventRow extends Row {
  id: string;
  title: string;
  kind: EventKind;
  type: string | null;
  start_date: string;
  start_time: string | null;
  end_date: string | null;
  end_time: string | null;
  venue: string | null;
  address: string | null;
  host: string | null;
  response: EventResponse | null;
  rsvp_date: string | null;
  rsvp_to: string | null;
  cancelled: 0 | 1;
  private_user_id: string | null;
  persons: { id: string; name: string }[];
  /** Tickets, invitations and other attachments. */
  documents: number;
}

/** The last day of the event. */
export const eventEnd = (e: Pick<EventRow, "start_date" | "end_date">): string => e.end_date ?? e.start_date;

export type EventStatus = "cancelled" | "declined" | "attended" | "past" | "overdue" | "pending" | "maybe" | "attending" | "upcoming";

/** Where an event stands on `today`. An unanswered invitation is `overdue` once its reply date has passed. */
export function eventStatus(e: Pick<EventRow, "kind" | "response" | "rsvp_date" | "cancelled" | "start_date" | "end_date">, today: string): EventStatus {
  if (e.cancelled) return "cancelled";
  const invitation = e.kind === "invitation";
  if (invitation && e.response === "no") return "declined";
  // An invitation without a yes says nothing about whether the household went.
  if (eventEnd(e) < today) return invitation && e.response !== "yes" ? "past" : "attended";
  if (!invitation) return "upcoming";
  if (e.response === "yes") return "attending";
  if (e.response === "maybe") return "maybe";
  return e.rsvp_date && e.rsvp_date < today ? "overdue" : "pending";
}

/** Events the user may see; soonest first. */
export async function listEvents(db: DbAdapter, opts: { userId: string | null; id?: string; includeArchived?: boolean }): Promise<EventRow[]> {
  const where = ["(e.private_user_id IS NULL OR e.private_user_id IS ?)"];
  const args: SqlValue[] = [opts.userId];
  if (!opts.includeArchived) where.push("e.archived_at IS NULL");
  if (opts.id) {
    where.push("e.id = ?");
    args.push(opts.id);
  }
  const rows = await db.select<Row>(
    `SELECT e.*, (SELECT count(*) FROM document_link l JOIN document d ON d.id = l.document_id
                   WHERE l.target_type = 'event' AND l.target_id = e.id AND d.archived_at IS NULL) AS documents
       FROM event e WHERE ${where.join(" AND ")}
      ORDER BY e.start_date, e.start_time IS NULL, e.start_time, e.title`,
    args,
  );
  const persons = await db.select<{ event_id: string; id: string; name: string }>(
    "SELECT ep.event_id, p.id, p.name FROM event_person ep JOIN person p ON p.id = ep.person_id ORDER BY p.household DESC, p.name",
  );
  const by = new Map<string, { id: string; name: string }[]>();
  for (const { event_id, id, name } of persons) by.set(event_id, [...(by.get(event_id) ?? []), { id, name }]);
  return rows.map((r) => ({ ...r, persons: by.get(String(r.id)) ?? [] }) as EventRow);
}

export async function getEvent(db: DbAdapter, id: string, userId: string | null): Promise<EventRow | null> {
  return (await listEvents(db, { userId, id, includeArchived: true }))[0] ?? null;
}

/** Answers an invitation. The day of the answer is set by the event rules (entities.ts). */
export async function answerInvitation(ctx: Ctx, id: string, response: EventResponse): Promise<Row> {
  const e = await mustGet(ctx.db, "event", id);
  if (e.kind !== "invitation") throw new ValidationError([{ path: "response", message: "Kun en invitation kan besvares" }], "event");
  return updateEntity(ctx, "event", id, { response });
}

/** Sets exactly these persons as invited or going (adds and removes links, with audit). */
export async function setEventPersons(ctx: Ctx, id: string, personIds: string[]): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const c = withDb(ctx, tx);
    const e = await mustGet(tx, "event", id);
    if (e.private_user_id && e.private_user_id !== ctx.userId) throw new ValidationError([{ path: "person_id", message: "Posten er privat for en anden bruger" }], "event");
    const now = new Set((await tx.select<{ person_id: string }>("SELECT person_id FROM event_person WHERE event_id = ?", [id])).map((r) => r.person_id));
    const want = new Set(personIds);
    for (const p of want) {
      if (now.has(p)) continue;
      await mustGet(tx, "person", p);
      await createEntity(c, "event_person", { event_id: id, person_id: p });
    }
    for (const p of now) if (!want.has(p)) await deleteLink(c, "event_person", { event_id: id, person_id: p });
  });
}

export interface EventOverview {
  /** Unanswered invitations (also "maybe"), the earliest deadline first. */
  unanswered: EventRow[];
  /** What the household is going to within the horizon, soonest first. */
  upcoming: EventRow[];
  /** Number of events the user can see, so the panel can stay away until there is one. */
  total: number;
}

export async function eventOverview(db: DbAdapter, opts: { today: string; userId: string | null; days?: number }): Promise<EventOverview> {
  const { today } = opts;
  const until = addDays(today, opts.days ?? 30);
  const all = await listEvents(db, { userId: opts.userId });
  const status = (e: EventRow) => eventStatus(e, today);
  const deadline = (e: EventRow) => e.rsvp_date ?? e.start_date;
  return {
    unanswered: all.filter((e) => ["pending", "overdue", "maybe"].includes(status(e))).sort((a, b) => deadline(a).localeCompare(deadline(b))),
    upcoming: all.filter((e) => ["attending", "upcoming"].includes(status(e)) && e.start_date <= until),
    total: all.length,
  };
}
