import type { TransactionColumnFilter } from "@ppm/core";
import { isActive, type ColumnFilter } from "./columnFilter";

/**
 * The column filters of Økonomi › Posteringer that the query can apply itself (wish 13.12.2026), so the
 * database leaves out what they exclude before the list limit. Only ticked checklist entries that map
 * exactly onto a column in the database are passed on; every filter is still applied to the fetched rows
 * as well, so this only makes the fetch smaller, never different.
 */
export function transactionQueryFilters(filters: Record<string, ColumnFilter>, categoryIdsByPath: ReadonlyMap<string, readonly string[]>): TransactionColumnFilter {
  const ticked = (key: string) => (isActive(filters[key]) ? filters[key]!.values : undefined);
  const out: TransactionColumnFilter = {};
  const years = ticked("date");
  if (years) out.years = years;
  const accounts = ticked("account");
  if (accounts) out.accounts = accounts;
  const counterparties = ticked("counterparty");
  if (counterparties) out.counterparties = counterparties;
  const persons = ticked("persons");
  if (persons) out.persons = persons;
  // A blank category cell can also be a category the list does not know, so "(Tomme)" is left to the rows.
  const categories = ticked("category");
  if (categories && !categories.includes("")) out.categoryIds = categories.flatMap((path) => [...(categoryIdsByPath.get(path) ?? [])]);
  return out;
}
