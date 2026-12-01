/**
 * Person birth dates (migration 0015). person.birth_date is optional; person.birth_year stays for persons
 * where only the year is known. When birth_date is set, core keeps birth_year equal to its year.
 */
import { registerAfterWrite, updateEntity } from "./entities";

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
