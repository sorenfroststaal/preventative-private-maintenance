/**
 * Table views (SharePoint-like): the view button in the last header cell hides, shows and moves
 * columns, headers can be dragged and resized, and the table (columns, sort, filters) is saved as a
 * named view per user in the archive.
 */
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { mkdtempSync, readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createArchive, createEntity, createUser, getFilterShowAllValues, getTableViews, localDate, makeCtx, setFilterShowAllValues, type Archive, type Env, type PublicUser } from "@ppm/core";
import { nodeEnv } from "@ppm/core/node";
import { createQueryClient } from "../src/app/queryClient";
import { SessionContext, type Session } from "../src/app/session";
import { Shell } from "../src/layout/Shell";
import { checkOnly, openColumn } from "./columnMenu";

vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => undefined }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => [] }));

let env: Env;
let archive: Archive;
let user: PublicUser;

beforeAll(async () => {
  const now = new Date("2026-11-24T10:00:00.000Z");
  env = nodeEnv({ clock: { nowIso: () => now.toISOString(), today: () => localDate(now), now: () => new Date(now) } });
  archive = await createArchive(env, join(mkdtempSync(join(tmpdir(), "ppm-views-")), "arkiv"), { appVersion: "test" });
  const ctx = makeCtx(env, archive.db, null, "ui");
  const { user: u } = await createUser(ctx, { name: "Anne", isAdmin: true });
  user = { id: String(u.id), name: "Anne", is_admin: 1, has_pin: false, pin_length: null };
  const c = makeCtx(env, archive.db, user.id, "ui");
  await createEntity(c, "work_order", { title: "Vis A-service", kind: "service", reported_date: "2026-01-10", status: "registered", cost_minor: 50_000 });
  await createEntity(c, "work_order", { title: "Vis B-reparation", kind: "repair", reported_date: "2026-03-10", status: "invoiced", cost_minor: 120_000 });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function renderAt(path: string) {
  const session: Session = {
    env,
    info: { pid: 1, hostname: "test", appVersion: "test", configPath: "/tmp/x", oneDriveEnv: [] },
    archive,
    user,
    ctx: () => makeCtx(env, archive.db, user.id, "ui"),
    logout: () => undefined,
    closeArchive: async () => undefined,
    restoreFrom: async () => undefined,
  };
  return render(
    <SessionContext.Provider value={session}>
      <QueryClientProvider client={createQueryClient()}>
        <MemoryRouter initialEntries={[path]}>
          <Shell />
        </MemoryRouter>
      </QueryClientProvider>
    </SessionContext.Provider>,
  );
}

async function workOrders() {
  renderAt("/arbejdsordrer");
  const table = await screen.findByRole("table", { name: "Arbejdsordrer" });
  await waitFor(() => expect(table.querySelectorAll("tbody tr")).toHaveLength(2));
  return table;
}

const headers = (table: HTMLElement) => [...table.querySelectorAll("thead th:not(.check-col)")].map((th) => th.getAttribute("data-col-key"));
const firstRow = (table: HTMLElement) => [...table.querySelectorAll("tbody tr:first-child td:not(.check-col)")].map((td) => td.textContent);
const titles = (table: HTMLElement) => [...table.querySelectorAll("tbody tr")].map((tr) => tr.textContent?.match(/Vis [AB]-(service|reparation)/)?.[0]);
const openViews = (table: HTMLElement) => {
  fireEvent.click(within(table).getByRole("button", { name: "Visninger og kolonner" }));
  return screen.getByRole("dialog", { name: "Visninger og kolonner" });
};

describe("table views", () => {
  it("hides, shows and moves columns from the view button; the cells follow the headers", async () => {
    const table = await workOrders();
    expect(headers(table)).toEqual(["title", "kind", "target", "component", "status", "reported", "cost"]);
    // The view button sits in the last header cell.
    expect(within(table).getByRole("button", { name: "Visninger og kolonner" }).closest("th")).toHaveAttribute("data-col-key", "cost");

    let menu = openViews(table);
    fireEvent.click(within(menu).getByRole("checkbox", { name: "Vis Mål" }));
    expect(headers(table)).toEqual(["title", "kind", "component", "status", "reported", "cost"]);
    expect(firstRow(table)).toHaveLength(6);
    // The price moves to the front, and its cell with it.
    // The hidden column keeps its place in the list, so the price passes six columns.
    for (let i = 0; i < 6; i++) fireEvent.click(within(menu).getByRole("button", { name: "Flyt Pris til venstre" }));
    expect(headers(table)).toEqual(["cost", "title", "kind", "component", "status", "reported"]);
    expect(firstRow(table)[0]).toMatch(/1\.200,00/);
    expect(firstRow(table)[1]).toBe("Vis B-reparation");
    fireEvent.click(within(menu).getByRole("button", { name: "Flyt Titel til højre" }));
    expect(headers(table)).toEqual(["cost", "kind", "title", "component", "status", "reported"]);
    fireEvent.click(within(menu).getByRole("checkbox", { name: "Vis Mål" }));
    expect(headers(table)).toContain("target");
    // The standard view is now changed and can be put back.
    expect(within(menu).getByText("(ændret)")).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole("button", { name: "Fortryd ændringer" }));
    expect(headers(table)).toEqual(["title", "kind", "target", "component", "status", "reported", "cost"]);
    // The last visible column cannot be hidden.
    for (const name of ["Titel", "Type", "Mål", "Komponent", "Status", "Registreret"]) fireEvent.click(within(menu).getByRole("checkbox", { name: `Vis ${name}` }));
    expect(headers(table)).toEqual(["cost"]);
    expect(within(menu).getByRole("checkbox", { name: "Vis Pris" })).toBeDisabled();
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Visninger og kolonner" })).toBeNull();
    menu = openViews(table);
    fireEvent.click(within(menu).getByRole("button", { name: "Fortryd ændringer" }));
    expect(headers(table)).toHaveLength(7);
  });

  it("drags a header to a new place and resizes a column; the columns are kept on this computer", async () => {
    let table = await workOrders();
    const title = table.querySelector<HTMLElement>('th[data-col-key="title"]')!;
    // jsdom has no layout, so every header is at x = 0 and a drag to the right drops it last.
    fireEvent.pointerDown(title, { button: 0, clientX: 10 });
    fireEvent.pointerMove(window, { clientX: 60 });
    expect(table.querySelector(".col-drop-after")).not.toBeNull();
    fireEvent.pointerUp(window, { clientX: 60 });
    expect(headers(table)).toEqual(["kind", "target", "component", "status", "reported", "cost", "title"]);
    expect(firstRow(table)[6]).toBe("Vis B-reparation");
    // The click that ends a drag is swallowed until the next tick.
    await new Promise((r) => setTimeout(r, 0));
    // A click without movement still opens the column menu.
    fireEvent.pointerDown(title, { button: 0, clientX: 10 });
    fireEvent.pointerUp(window, { clientX: 10 });
    fireEvent.click(within(table).getByRole("button", { name: /^Status/ }));
    expect(screen.getByRole("dialog", { name: /^Sortér og filtrér Status/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Annullér" }));

    const handle = within(table).getByRole("separator", { name: "Bredde på Type" });
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    // No layout in jsdom: the width starts from the 120 px fallback.
    expect(table.querySelector<HTMLElement>('th[data-col-key="kind"]')!.style.width).toBe("136px");
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(table.querySelector<HTMLElement>('th[data-col-key="kind"]')!.style.width).toBe("152px");

    // Opening the page again keeps the order and widths (but not an unsaved filter).
    checkOnly(table, "Status", ["Registreret"]);
    expect(titles(table)).toEqual(["Vis A-service"]);
    cleanup();
    table = await workOrders();
    expect(headers(table)).toEqual(["kind", "target", "component", "status", "reported", "cost", "title"]);
    expect(table.querySelector<HTMLElement>('th[data-col-key="kind"]')!.style.width).toBe("152px");
    fireEvent.doubleClick(within(table).getByRole("separator", { name: "Bredde på Type" }));
    expect(table.querySelector<HTMLElement>('th[data-col-key="kind"]')!.style.width).toBe("");
  });

  it("saves the table as a named view with sort and filters, switches views and deletes one", async () => {
    let table = await workOrders();
    let menu = openViews(table);
    fireEvent.click(within(menu).getByRole("checkbox", { name: "Vis Type" }));
    fireEvent.keyDown(menu, { key: "Escape" });
    checkOnly(table, "Status", ["Faktureret"]);
    expect(titles(table)).toEqual(["Vis B-reparation"]);

    menu = openViews(table);
    fireEvent.change(within(menu).getByPlaceholderText(/^Navn/), { target: { value: "Standard" } });
    fireEvent.click(within(menu).getByRole("button", { name: "Gem visning" }));
    expect(await within(menu).findByRole("alert")).toHaveTextContent(/standardvisningen/);
    fireEvent.change(within(menu).getByPlaceholderText(/^Navn/), { target: { value: "Fakturerede" } });
    fireEvent.click(within(menu).getByRole("button", { name: "Gem visning" }));
    await waitFor(() => expect(within(menu).getByRole("radio", { name: "Fakturerede" })).toBeChecked());
    const stored = await getTableViews(archive.db, user.id, "work_orders");
    expect(stored.active).toBe("Fakturerede");
    expect(stored.views[0]!.layout).toMatchObject({ hidden: ["kind"], filters: { status: { values: ["Faktureret"] } }, sort: { key: "reported", dir: -1 } });

    // The standard view shows everything; the saved view brings back its columns and filter.
    fireEvent.click(within(menu).getByRole("radio", { name: "Standard" }));
    expect(titles(table)).toHaveLength(2);
    expect(headers(table)).toContain("kind");
    fireEvent.click(within(menu).getByRole("radio", { name: "Fakturerede" }));
    expect(titles(table)).toEqual(["Vis B-reparation"]);
    expect(headers(table)).not.toContain("kind");

    // A change to a saved view can be saved into it.
    fireEvent.click(within(menu).getByRole("checkbox", { name: "Vis Mål" }));
    fireEvent.click(within(menu).getByRole("button", { name: "Gem ændringer i “Fakturerede”" }));
    await waitFor(async () => expect((await getTableViews(archive.db, user.id, "work_orders")).views[0]!.layout.hidden?.sort()).toEqual(["kind", "target"]));

    // The view chosen last opens next time, from the archive (also on another computer).
    cleanup();
    localStorage.clear();
    table = await workOrders().catch(async () => screen.findByRole("table", { name: "Arbejdsordrer" }));
    await waitFor(() => expect(titles(table)).toEqual(["Vis B-reparation"]));
    expect(headers(table)).toEqual(["title", "component", "status", "reported", "cost"]);

    menu = openViews(table);
    fireEvent.click(within(menu).getByRole("button", { name: "Slet “Fakturerede”" }));
    fireEvent.click(within(menu).getByRole("button", { name: "Klik igen for at slette" }));
    await waitFor(() => expect(within(menu).queryByRole("radio", { name: "Fakturerede" })).toBeNull());
    expect(within(menu).getByRole("radio", { name: "Standard" })).toBeChecked();
    expect(titles(table)).toHaveLength(2);
    expect(await getTableViews(archive.db, user.id, "work_orders")).toEqual({ views: [], active: null });
  });

  it("Eksportér til Excel saves the table as shown: visible columns, sorted, filtered (wish 09.12.2026)", async () => {
    const table = await workOrders();
    const menu = openViews(table);
    fireEvent.click(within(menu).getByRole("checkbox", { name: "Vis Mål" }));
    fireEvent.click(within(menu).getByRole("button", { name: "Eksportér til Excel" }));
    const status = await within(menu).findByRole("status");
    expect(status.textContent).toMatch(/^2 rækker er gemt i /);
    const path = status.textContent!.replace(/^2 rækker er gemt i /, "");
    expect(path).toMatch(/Arbejdsordrer-\d{8}\.xlsx$/);
    const files = unzipSync(new Uint8Array(readFileSync(path)));
    const xml = strFromU8(files["xl/worksheets/sheet1.xml"]!);
    expect(xml).toContain("Vis A-service");
    expect(xml).toContain("Vis B-reparation");
    expect(xml).not.toContain(">Mål<");
    // The price is a number in Excel, not the text "500,00 kr.".
    expect(xml).toMatch(/<c r="[A-Z]+\d+"><v>500<\/v><\/c>/);
  });
});

describe("filter checklists with many values (wish 13.12.2026)", () => {
  it("list the first 300 with Vis alle, or every value when the setting is on", async () => {
    const c = makeCtx(env, archive.db, user.id, "ui");
    for (let i = 0; i < 320; i++) await createEntity(c, "work_order", { title: `Mange ${String(i).padStart(3, "0")}`, kind: "service", reported_date: "2026-02-01", status: "registered" });
    onTestFinished(async () => {
      await archive.db.execute("DELETE FROM work_order WHERE title LIKE 'Mange %'");
      await setFilterShowAllValues(c, false);
    });
    renderAt("/arbejdsordrer");
    const table = await screen.findByRole("table", { name: "Arbejdsordrer" });
    await waitFor(() => expect(table.querySelectorAll("tbody tr").length).toBe(322));
    const values = (menu: HTMLElement) => within(menu).getAllByRole("checkbox").length - 1;
    let menu = openColumn(table, "Titel");
    expect(values(menu)).toBe(300);
    expect(within(menu).getByText(/Viser 300 af 322/)).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole("button", { name: "Vis alle" }));
    expect(values(menu)).toBe(322);
    expect(within(menu).queryByRole("button", { name: "Vis alle" })).toBeNull();
    fireEvent.click(within(menu).getByRole("button", { name: "Annullér" }));
    cleanup();

    // The setting under Indstillinger › Moduler og udseende lists every value at once.
    renderAt("/indstillinger?tab=moduler");
    const box = await screen.findByRole("checkbox", { name: "Vis altid alle værdier i filtermenuer" });
    await waitFor(() => expect(box).not.toBeDisabled());
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    await waitFor(async () => expect(await getFilterShowAllValues(archive.db)).toBe(true));
    cleanup();
    renderAt("/arbejdsordrer");
    const again = await screen.findByRole("table", { name: "Arbejdsordrer" });
    await waitFor(() => expect(again.querySelectorAll("tbody tr").length).toBe(322));
    menu = openColumn(again, "Titel");
    await waitFor(() => expect(values(menu)).toBe(322));
    expect(within(menu).queryByRole("button", { name: "Vis alle" })).toBeNull();
  }, 30_000);
});
