/**
 * Gift cards (schemaVersion 42): cards the household has received, with a code, the remaining balance, an
 * expiry date and where the card is, and cards it gives away. Photos and receipts are attached via
 * document_link. The code and PIN are never audited, indexed or shared with AI.
 */
import type { DbAdapter, SqlValue } from "../db/adapter";
import type { Row } from "../domain/registry";
import { addDays } from "../recurrence/dates";
import { mustGet, updateEntity, ValidationError, withDb, type Ctx } from "./entities";
import { locationPaths } from "./locations";
import { NOTHING_HIDDEN, withoutHidden, type HiddenSet } from "./privacy";

export interface GiftCardRow extends Row {
  id: string;
  direction: "received" | "given";
  title: string;
  person_id: string | null;
  person: string | null;
  occasion: string | null;
  amount_minor: number | null;
  /** What is left on a received card; null when the amount is unknown and on a given card. */
  balance_minor: number | null;
  card_code: string | null;
  card_pin: string | null;
  card_date: string | null;
  expiry_date: string | null;
  used_date: string | null;
  location_id: string | null;
  location_note: string | null;
  /** "Kontor › Skuffe · I den blå mappe", or null when nothing is known. */
  place: string | null;
  notes: string | null;
  private_user_id: string | null;
  private_until: string | null;
  documents: number;
}

/** Days before the expiry date where a card is marked as expiring soon, and shown on Overblik. */
export const GIFT_CARD_SOON_DAYS = 60;

export type GiftCardStatus = "given" | "used" | "expired" | "expiring" | "partly" | "unused";

/** Where a card stands on `today`. The expiry date is the last day it can be used. */
export function giftCardStatus(c: Pick<GiftCardRow, "direction" | "used_date" | "expiry_date" | "amount_minor" | "balance_minor">, today: string): GiftCardStatus {
  if (c.direction === "given") return "given";
  if (c.used_date) return "used";
  if (c.expiry_date && c.expiry_date < today) return "expired";
  if (c.expiry_date && c.expiry_date <= addDays(today, GIFT_CARD_SOON_DAYS)) return "expiring";
  return c.amount_minor !== null && c.balance_minor !== null && c.balance_minor < c.amount_minor ? "partly" : "unused";
}

/** Whether the household can still use the card. */
export const giftCardUsable = (c: Parameters<typeof giftCardStatus>[0], today: string): boolean => ["expiring", "partly", "unused"].includes(giftCardStatus(c, today));

/** Active gift cards, the first to expire first and cards without an expiry date last. */
export async function listGiftCards(db: DbAdapter, opts: { id?: string; hidden?: HiddenSet } = {}): Promise<GiftCardRow[]> {
  const args: SqlValue[] = opts.id ? [opts.id] : [];
  const rows = await db.select<Row>(
    `SELECT c.*, p.name AS person, (SELECT count(*) FROM document_link l JOIN document d ON d.id = l.document_id
             WHERE l.target_type = 'gift_card' AND l.target_id = c.id AND d.archived_at IS NULL) AS documents
       FROM gift_card c LEFT JOIN person p ON p.id = c.person_id
      WHERE c.archived_at IS NULL ${opts.id ? "AND c.id = ?" : ""}
      ORDER BY c.expiry_date IS NULL, c.expiry_date, c.title`,
    args,
  );
  const paths = await locationPaths(db);
  const cards = rows.map((r) => ({ ...r, place: [paths.get(String(r.location_id))?.path, r.location_note].filter(Boolean).join(" · ") || null }) as GiftCardRow);
  return withoutHidden(opts.hidden ?? NOTHING_HIDDEN, "gift_card", cards);
}

/** Registers that `amountMinor` was spent; null = the whole card is used. */
export async function spendGiftCard(ctx: Ctx, id: string, amountMinor: number | null): Promise<Row> {
  const fail = (message: string): never => {
    throw new ValidationError([{ path: "amount_minor", message }], "gift_card");
  };
  return ctx.db.transaction(async (tx) => {
    const c = withDb(ctx, tx);
    const card = await mustGet<GiftCardRow>(tx, "gift_card", id);
    if (card.direction !== "received") fail("Kun et gavekort, I har fået, kan bruges");
    if (card.used_date) fail("Gavekortet er allerede brugt");
    if (amountMinor === null) return updateEntity(c, "gift_card", id, card.balance_minor === null ? { used_date: ctx.clock.today() } : { balance_minor: 0 });
    if (card.balance_minor === null) return fail("Skriv gavekortets beløb først");
    if (!Number.isInteger(amountMinor) || amountMinor <= 0) return fail("Skriv et beløb over 0");
    if (amountMinor > card.balance_minor) return fail("Der står ikke så meget på gavekortet");
    return updateEntity(c, "gift_card", id, { balance_minor: card.balance_minor - amountMinor });
  });
}

export interface GiftCardOverview {
  /** Usable cards that expire within GIFT_CARD_SOON_DAYS, the first to expire first. */
  expiring: GiftCardRow[];
  /** Cards the household can still use, and what is left on them. */
  usable: number;
  balance_minor: number;
}

export function giftCardOverview(cards: GiftCardRow[], today: string): GiftCardOverview {
  const usable = cards.filter((c) => giftCardUsable(c, today));
  return {
    expiring: usable.filter((c) => giftCardStatus(c, today) === "expiring"),
    usable: usable.length,
    balance_minor: usable.reduce((sum, c) => sum + (c.balance_minor ?? 0), 0),
  };
}
