/**
 * Person birth dates (migration 0015). person.birth_date is optional; person.birth_year stays for persons
 * where only the year is known. When birth_date is set, core keeps birth_year equal to its year.
 */
import { deleteLink, getEntity, registerAfterWrite, updateEntity, ValidationError, type Ctx } from "./entities";
import { linkDocument } from "./documents";

const yearOf = (date: unknown): number | null => (typeof date === "string" && /^\d{4}-/.test(date) ? Number(date.slice(0, 4)) : null);

registerAfterWrite("person", async (ctx, row, action) => {
  if (action !== "create" && action !== "update") return;
  const year = yearOf(row.birth_date);
  if (year !== null && Number(row.birth_year) !== year) await updateEntity(ctx, "person", String(row.id), { birth_year: year });
});

/** Age in whole years on `today` (ÅÅÅÅ-MM-DD), or null if the birth date is missing or in the future. */
export function ageOn(birthDate: string | null | undefined, today: string): number | null {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null;
  let age = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4));
  if (today.slice(5) < birthDate.slice(5)) age -= 1;
  return age >= 0 ? age : null;
}

/**
 * Short Danish text for a person's birth: "f. 12.03.2018 (8 år)" from the birth date, "f. 2018" from the
 * birth year alone, or "" when neither is known.
 */
export function personBirthText(p: { birth_date?: unknown; birth_year?: unknown }, today: string): string {
  const date = typeof p.birth_date === "string" ? p.birth_date : null;
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const [y, m, d] = date.split("-");
    const age = ageOn(date, today);
    return `f. ${d}.${m}.${y}${age === null ? "" : ` (${age} år)`}`;
  }
  return p.birth_year ? `f. ${String(p.birth_year)}` : "";
}

// ---------------------------------------------------------------- photo and contact (migration 0016)

/**
 * A person's photo is an image document linked to the person with the role 'photo' (document_link,
 * schemaVersion 6). The first one is shown as the person's picture (thumbnailsFor). This replaces the
 * picture: earlier 'photo' links on the person are removed (the documents stay under Dokumenter), and
 * `documentId` is linked. `null` only removes the picture.
 */
export async function setPersonPhoto(ctx: Ctx, personId: string, documentId: string | null): Promise<void> {
  const person = await getEntity(ctx.db, "person", personId);
  if (!person) throw new ValidationError([{ path: "id", message: "Personen findes ikke" }], "person");
  if (documentId) {
    const doc = await getEntity(ctx.db, "document", documentId);
    if (!doc) throw new ValidationError([{ path: "document_id", message: "Billedet findes ikke" }], "document_link");
    if (!PHOTO_EXTS.includes(String(doc.ext).toLowerCase())) {
      throw new ValidationError([{ path: "document_id", message: "Billedet skal være en JPG- eller PNG-fil" }], "document_link");
    }
  }
  await ctx.db.transaction(async (tx) => {
    const c = { ...ctx, db: tx };
    const old = await tx.select<{ document_id: string }>(
      "SELECT document_id FROM document_link WHERE target_type = 'person' AND target_id = ? AND role = 'photo'",
      [personId],
    );
    for (const o of old) {
      if (o.document_id === documentId) continue;
      await deleteLink(c, "document_link", { document_id: o.document_id, target_type: "person", target_id: personId, role: "photo" });
    }
    if (documentId) await linkDocument(c, { document_id: documentId, target_type: "person", target_id: personId, role: "photo" });
  });
}

/** File types a person's photo can have (the same as list thumbnails). */
export const PHOTO_EXTS = ["jpg", "jpeg", "png"];

/** One line with a person's phone and e-mail, for lists ("" when neither is known). */
export function personContactText(p: { phone?: unknown; email?: unknown }): string {
  return [p.phone, p.email].map((v) => (typeof v === "string" ? v.trim() : "")).filter(Boolean).join(" · ");
}
