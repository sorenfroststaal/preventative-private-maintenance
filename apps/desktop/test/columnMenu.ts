import { fireEvent, screen, within } from "@testing-library/react";

/** Test helpers for the shared Excel-style column menu (ColumnMenu.tsx). */

const headName = (label: string | RegExp) => (typeof label === "string" ? new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) : label);

/** Clicks a column header in `scope` (a table) and returns the menu that opens. */
export function openColumn(scope: HTMLElement, label: string | RegExp): HTMLElement {
  fireEvent.click(within(scope).getByRole("button", { name: headName(label) }));
  return screen.getByRole("dialog", { name: /^Sortér og filtrér/ });
}

/** Sorts a column ascending (1: A–Å, smallest, oldest first) or descending (-1) through its menu. */
export function sortColumn(scope: HTMLElement, label: string | RegExp, dir: 1 | -1 = 1) {
  const menu = openColumn(scope, label);
  fireEvent.click(within(menu).getByRole("button", { name: dir === 1 ? /^Sortér fra (A til Å|mindste|ældste)/ : /^Sortér fra (Å til A|største|nyeste)/ }));
}

/** Ticks only the given checklist entries of a column and presses OK. */
export function checkOnly(scope: HTMLElement, label: string | RegExp, entries: string[]) {
  const menu = openColumn(scope, label);
  const all = within(menu).getByRole("checkbox", { name: "(Markér alle)" }) as HTMLInputElement;
  if (!all.checked) fireEvent.click(all);
  fireEvent.click(all);
  for (const e of entries) fireEvent.click(within(menu).getByRole("checkbox", { name: e }));
  fireEvent.click(within(menu).getByRole("button", { name: "OK" }));
}

/** The checklist entries a column offers. */
export function checklistOf(scope: HTMLElement, label: string | RegExp): string[] {
  const menu = openColumn(scope, label);
  const names = within(menu)
    .getAllByRole("checkbox")
    .slice(1)
    .map((c) => c.closest("label")?.textContent ?? "");
  fireEvent.click(within(menu).getByRole("button", { name: "Annuller" }));
  return names;
}

/** Sets a column's text filter ("contains") and presses OK. */
export function textFilter(scope: HTMLElement, label: string | RegExp, text: string) {
  const menu = openColumn(scope, label);
  fireEvent.change(within(menu).getByRole("searchbox", { name: /^Tekstfilter for/ }), { target: { value: text } });
  fireEvent.click(within(menu).getByRole("button", { name: "OK" }));
}

/** "Ryd filter fra …" in a column's menu. */
export function clearColumn(scope: HTMLElement, label: string | RegExp) {
  const menu = openColumn(scope, label);
  fireEvent.click(within(menu).getByRole("button", { name: /^Ryd filter fra/ }));
}
