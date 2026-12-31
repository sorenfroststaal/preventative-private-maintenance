/**
 * Renders every page of the real app shell against a real (Node) archive and checks the
 * visual-style rules that can be tested in the DOM (spec 04 "Visuel stil", 07 fase 2b nr. 9):
 * icon-only buttons have aria-label and tooltip, charts have a text summary, decorative
 * icons are hidden, and the meal plan shows warnings and the dashboard today's dish.
 */
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { createQueryClient } from "../src/app/queryClient";
let lastQueryClient: QueryClient;
import { MemoryRouter } from "react-router-dom";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addDays,
  addMonths,
  createArchive,
  createEntity,
  setTransactionsItem,
  disposeItems,
  createRecipe,
  createGift,
  createOutsidePerson,
  setSetting,
  getSetting,
  setRecordIcon,
  createTask,
  createCase,
  createEntry,
  addCaseContact,
  createPairingCode,
  createUser,
  redeemPairingCode,
  personLinks,
  setPersonLinks,
  timelineEvents,
  importDocument,
  itemHouseholds,
  documentRelPath,
  linkDocument,
  updateEntity,
  generateShoppingList,
  getAppearance,
  makeCtx,
  planMeal,
  runTool,
  type Archive,
  type Env,
  type PublicUser,
  setTransactionLimit,
} from "@ppm/core";
import { localDate } from "@ppm/core";
import { checklistOf, checkOnly, clearColumn, sortColumn, textFilter } from "./columnMenu";
import { nodeEnv } from "@ppm/core/node";

vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => undefined }));
const picked = vi.hoisted(() => ({
  files: [] as string[],
  mobile: null as null | Record<string, unknown>,
  network: null as null | string,
  calls: [] as string[],
  args: [] as { cmd: string; args: unknown }[],
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args?: unknown) => {
    picked.calls.push(cmd);
    picked.args.push({ cmd, args });
    if (cmd === "pick_files") return picked.files.splice(0);
    if (cmd === "mobile_status") return picked.mobile;
    if (cmd === "mobile_network") return { addresses: [], network: picked.network };
    return [];
  },
}));

import { SessionContext, type Session } from "../src/app/session";
import { Shell } from "../src/layout/Shell";
import { MODULES } from "../src/lib/modules";
import { attachPending } from "../src/components/Attachments";

let env: Env;
let archive: Archive;
let user: PublicUser;
let itemId = "";
let photoPath = "";
const TODAY = "2026-11-24";
const photoPngBase64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

beforeAll(async () => {
  const now = new Date(`${TODAY}T10:00:00.000Z`);
  env = nodeEnv({
    clock: {
      nowIso: () => now.toISOString(),
      today: () => localDate(now),
      now: () => new Date(now),
    },
  });
  archive = await createArchive(env, join(mkdtempSync(join(tmpdir(), "ppm-ui-")), "arkiv"), {
    appVersion: "test",
  });
  const ctx = makeCtx(env, archive.db, null, "ui");
  const { user: u } = await createUser(ctx, { name: "Anne", isAdmin: true });
  user = { id: String(u.id), name: "Anne", is_admin: 1, has_pin: false, pin_length: null };
  const ida = await createEntity(ctx, "person", { name: "Ida" });
  await createEntity(ctx, "health_allergy", { person_id: String(ida.id), substance: "Rejer" });
  const shrimp = await createRecipe(ctx, { name: "Rejer med ris", estimated_cost_minor: 9000 }, [
    "300 g rejer",
    "250 g ris",
  ]);
  const soup = await createRecipe(ctx, { name: "Tomatsuppe" }, ["1 dåse hakkede tomater", "1 løg"]);
  await planMeal(ctx, { plan_date: TODAY, recipe_id: String(soup.id) });
  await planMeal(ctx, { plan_date: addDays(TODAY, 1), recipe_id: String(shrimp.id) });
  await generateShoppingList(ctx, TODAY);
  const dishwasher = await createEntity(ctx, "item", {
    name: "Opvaskemaskine",
    purchase_price_minor: 499900,
  });
  itemId = String(dishwasher.id);
  photoPath = join(mkdtempSync(join(tmpdir(), "ppm-ui-photo-")), "opvasker.png");
  writeFileSync(photoPath, Buffer.from(photoPngBase64, "base64"));
  // A draft group from the MCP side (only ai_draft is written).
  await runTool({ env, archive, clientName: "test" }, "propose", {
    rationale: "Ny støvsuger fra kvittering",
    ops: [
      {
        op: "create",
        type: "item",
        data: { name: "Robotstøvsuger", purchase_price_minor: 249900 },
      },
      { op: "create", type: "contact", data: { name: "Elbutikken", kind: "shop" } },
    ],
  });
});

afterEach(cleanup);

function sessionFor(): Session {
  return {
    env,
    info: { pid: 1, hostname: "test", appVersion: "test", configPath: "/tmp/x", oneDriveEnv: [] },
    archive,
    user,
    ctx: () => makeCtx(env, archive.db, user.id, "ui"),
    logout: () => undefined,
    closeArchive: async () => undefined,
    restoreFrom: async () => undefined,
  };
}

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
  const qc = createQueryClient();
  lastQueryClient = qc;
  return render(
    <SessionContext.Provider value={session}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <Shell />
        </MemoryRouter>
      </QueryClientProvider>
    </SessionContext.Provider>,
  );
}

/**
 * Types in the search box of Økonomi › Posteringer and waits until the list shows only matches (the
 * search runs once typing pauses, wish 13.12.2026).
 */
async function searchTransactions(term: string) {
  fireEvent.change(screen.getByPlaceholderText("Søg i posteringstekst og noter"), { target: { value: term } });
  const table = await screen.findByRole("table", { name: "Posteringer" });
  const needle = term.toLowerCase();
  await waitFor(() => {
    const rows = [...table.querySelectorAll("tbody tr")].filter((r) => r.querySelector("td.check-col"));
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      const notes = [...r.querySelectorAll("textarea")].map((t) => t.value).join(" ");
      expect(`${r.textContent ?? ""} ${notes}`.toLowerCase()).toContain(needle);
    }
  });
}

/** Every button needs an accessible name; buttons without visible text need aria-label and title. */
function checkButtons(container: HTMLElement, where: string) {
  const buttons = [...container.querySelectorAll("button")];
  expect(buttons.length, where).toBeGreaterThan(0);
  for (const b of buttons) {
    const text = (b.textContent ?? "").trim();
    const desc = `${where}: <button class="${b.className}">${b.innerHTML.slice(0, 80)}`;
    if (!text) {
      expect(b.getAttribute("aria-label"), desc).toBeTruthy();
      expect(b.getAttribute("title"), desc).toBeTruthy();
    }
  }
  for (const svg of container.querySelectorAll("svg")) {
    // lucide icons are decorative; charts carry role=img and a summary.
    if (svg.getAttribute("role") === "img")
      expect(svg.getAttribute("aria-label"), `${where}: chart`).toBeTruthy();
    // An interactive chart (the timeline) exposes each event as a labelled button instead.
    else if (svg.querySelector('[role="button"]'))
      for (const b of svg.querySelectorAll('[role="button"]'))
        expect(b.getAttribute("aria-label"), `${where}: chart event`).toBeTruthy();
    else
      expect(
        svg.closest('[aria-hidden="true"]') ??
          (svg.getAttribute("aria-hidden") === "true" ? svg : null),
        `${where}: svg ${svg.outerHTML.slice(0, 80)}`,
      ).not.toBeNull();
  }
}

async function settle(heading: string) {
  await screen.findByRole("heading", { level: 1, name: heading });
  // Let queries resolve.
  await new Promise((r) => setTimeout(r, 150));
}

/** Drags with pointer events, as the tree does (HTML5 drag events never reach the page in WebView2). */
async function pointerDrag(from: Element, to: Element, whileDragging?: () => Promise<unknown>) {
  const orig = document.elementFromPoint;
  document.elementFromPoint = () => to;
  try {
    fireEvent.pointerDown(from, { button: 0, clientX: 10, clientY: 10 });
    window.dispatchEvent(
      new MouseEvent("pointermove", { clientX: 60, clientY: 80, bubbles: true }),
    );
    await whileDragging?.();
    window.dispatchEvent(
      new MouseEvent("pointermove", { clientX: 62, clientY: 82, bubbles: true }),
    );
    window.dispatchEvent(new MouseEvent("pointerup", { clientX: 62, clientY: 82, bubbles: true }));
  } finally {
    document.elementFromPoint = orig;
  }
}

describe("phase 2b.9 – rendered components", () => {
  it.each(MODULES.map((m) => [m.label, m.to] as const))(
    "%s: icons in menu and header, icon-only buttons are labelled",
    async (label, to) => {
      const { container } = renderAt(to);
      await settle(label);
      // Menu: every entry has its module icon (decorative) and text.
      const nav = screen.getByRole("navigation", { name: "Hovedmenu" });
      const links = within(nav).getAllByRole("link");
      expect(links.map((l) => l.textContent?.replace(/\d+$/, "").trim())).toEqual(
        MODULES.map((m) => m.label),
      );
      for (const l of links)
        expect(l.querySelector('.module-icon[aria-hidden="true"] svg')).not.toBeNull();
      // Page header: module icon next to the h1.
      const h1 = screen.getByRole("heading", { level: 1, name: label });
      expect(h1.parentElement?.querySelector(".module-icon svg")).not.toBeNull();
      checkButtons(container, label);
    },
  );

  it("meal plan: week with allergy warning, recipes and shopping list tabs", async () => {
    const { container } = renderAt("/madplan");
    await settle("Madplan");
    expect(await screen.findByText("Rejer (Ida)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Forrige uge" })).toHaveAttribute(
      "title",
      "Forrige uge",
    );
    expect(screen.getByText(/Uge 48, 2026/)).toBeInTheDocument();
    checkButtons(container, "Madplan/Uge");

    fireEvent.click(screen.getByRole("tab", { name: "Opskrifter" }));
    fireEvent.click(await screen.findByText("Rejer med ris"));
    expect(await screen.findByRole("complementary", { name: "Opskrift" })).toBeInTheDocument();
    await screen.findByDisplayValue("rejer");
    checkButtons(container, "Madplan/Opskrifter");

    fireEvent.click(screen.getByRole("tab", { name: "Indkøbsliste" }));
    expect(await screen.findByText("Indkøb uge 48")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Kød og fisk" })).toBeInTheDocument();
    checkButtons(container, "Madplan/Indkøbsliste");
  });

  it("dashboard: key figure cards, 6-month chart and today's/tomorrow's dish", async () => {
    renderAt("/");
    await settle("Overblik");
    for (const name of [
      /^Forfaldne: \d+$/,
      /^Næste 30 dage: \d+$/,
      /^Udløber snart: \d+$/,
      /^Mangler oplysninger: \d+$/,
    ]) {
      expect(screen.getByRole("link", { name })).toBeInTheDocument();
    }
    expect(
      screen.getByRole("img", { name: /^Forbrug de seneste 6 måneder: jun .* nov / }),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("Tomatsuppe")).toBeInTheDocument());
    expect(screen.getByText("Rejer med ris")).toBeInTheDocument();
    expect(screen.getByText("Rejer (Ida)")).toBeInTheDocument();
  });

  it("AI inbox: shows the draft group and approves all through core", async () => {
    const { container } = renderAt("/ai");
    await settle("AI-indbakke");
    const group = await screen.findByRole("region", {
      name: "Forslag: Ny støvsuger fra kvittering",
    });
    expect(within(group).getByText(/1\. Opret genstand: Robotstøvsuger/)).toBeInTheDocument();
    expect(within(group).getByRole("button", { name: "Redigér operation 1" })).toHaveAttribute(
      "title",
    );
    checkButtons(container, "AI-indbakke");
    fireEvent.click(within(group).getByRole("button", { name: "Godkend alle" }));
    await waitFor(async () =>
      expect(
        await archive.db.select("SELECT id FROM item WHERE name = 'Robotstøvsuger'"),
      ).toHaveLength(1),
    );
    const audit = await archive.db.select<{ via: string }>(
      "SELECT a.via FROM audit_log a JOIN item i ON i.id = a.entity_id WHERE i.name = 'Robotstøvsuger'",
    );
    expect(audit[0]?.via).toBe("ai_draft");
  });

  it("settings: AI access with modules, channels and the access log", async () => {
    renderAt("/indstillinger?tab=ai");
    await settle("Indstillinger");
    expect(await screen.findByRole("heading", { name: "AI-adgang" })).toBeInTheDocument();
    const modules = screen.getByRole("group", { name: "Moduler, AI må læse" });
    expect(within(modules).getByRole("checkbox", { name: /Helbred/ })).not.toBeChecked();
    expect(within(modules).getByRole("checkbox", { name: /Madplan/ })).toBeChecked();
    expect(screen.getByText(/plugin install ppm@ppm/)).toBeInTheDocument();
    expect(screen.getByText("codex mcp add ppm -- ppm-mcp")).toBeInTheDocument();
    expect(await screen.findByText("propose")).toBeInTheDocument();
  });

  it("AI inbox: a proposal to replace an image shows both images before approval", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const png = (name: string, extra: string) => {
      const p = archive.path("indbakke", name);
      mkdirSync(archive.path("indbakke"), { recursive: true });
      writeFileSync(p, Buffer.concat([Buffer.from(photoPngBase64, "base64"), Buffer.from(extra)]));
      return p;
    };
    const drill = await createEntity(ctx, "item", { name: "Boremaskine" });
    const old = (await importDocument(env, archive, ctx, png("gammel.png", "a"), { source: "drop" })).document;
    await linkDocument(ctx, { document_id: String(old.id), target_type: "item", target_id: String(drill.id), role: "photo" });
    const r = await runTool({ env, archive, clientName: "test" }, "propose", {
      rationale: "Kvadratisk billede",
      ops: [{ op: "attach_document", data: { file_path: png("ny.png", "b"), replaces: String(old.id) } }],
    });
    expect(r.isError).toBeFalsy();
    URL.createObjectURL ??= () => "blob:test";
    URL.revokeObjectURL ??= () => undefined;
    renderAt("/ai");
    const group = await screen.findByRole("region", { name: "Forslag: Kvadratisk billede" });
    expect(within(group).getByText(/Erstat billedet "gammel" med ny\.png/)).toBeInTheDocument();
    expect(await within(group).findByAltText("Før")).toBeInTheDocument();
    expect(await within(group).findByAltText("Efter")).toBeInTheDocument();
  });

  it("settings: Udseende switches light/dark mode and sets custom colours per user, saved in the archive", async () => {
    const root = document.documentElement;
    renderAt("/indstillinger?tab=moduler");
    await settle("Indstillinger");
    expect(screen.getByRole("heading", { name: "Moduler og udseende" })).toBeInTheDocument();
    const modes = screen.getByRole("group", { name: "Tema" });
    expect(within(modes).getByRole("button", { name: "Følg Windows" })).toHaveAttribute("aria-pressed", "true");
    expect(root.hasAttribute("data-theme")).toBe(false);

    fireEvent.click(within(modes).getByRole("button", { name: "Mørkt" }));
    await waitFor(() => expect(root.getAttribute("data-theme")).toBe("dark"));
    await waitFor(async () => expect((await getAppearance(archive.db, user.id)).mode).toBe("dark"));
    // Editing follows the chosen theme.
    expect(within(screen.getByRole("group", { name: "Rediger farver for" })).getByRole("button", { name: "Mørkt tema" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.change(screen.getByLabelText("Bolig og inventar", { selector: "input[type=color]" }), { target: { value: "#203040" } });
    await waitFor(() => expect(root.style.getPropertyValue("--c-home")).toBe("#203040"));
    expect(root.style.getPropertyValue("--c-home-on")).toBe("#ffffff");
    // Hard to see on the dark background: a warning, but the colour is kept.
    expect(screen.getByText(/Kontrasten mod baggrunden er/)).toBeInTheDocument();
    await waitFor(async () => expect((await getAppearance(archive.db, user.id)).colors.dark.home).toBe("#203040"), { timeout: 2000 });

    fireEvent.click(screen.getByRole("button", { name: "Nulstil Bolig og inventar" }));
    await waitFor(() => expect(root.style.getPropertyValue("--c-home")).toBe(""));
    await waitFor(async () => expect((await getAppearance(archive.db, user.id)).colors.dark).toEqual({}));

    fireEvent.click(within(modes).getByRole("button", { name: "Lyst" }));
    await waitFor(() => expect(root.getAttribute("data-theme")).toBe("light"));
    fireEvent.click(within(modes).getByRole("button", { name: "Følg Windows" }));
    await waitFor(() => expect(root.hasAttribute("data-theme")).toBe(false));
    await waitFor(async () => expect((await getAppearance(archive.db, user.id)).mode).toBe("system"));
  });

  it("photos: new item offers photos and receipt; chosen files are linked after saving and shown as thumbnails", async () => {
    const session = sessionFor();
    const r = await attachPending(session, "item", itemId, [{ path: photoPath, role: "photo" }]);
    expect(r).toEqual({ linked: 1, errors: [] });
    const { container } = renderAt(`/bolig?id=${itemId}`);
    await settle("Bolig og inventar");
    expect(await screen.findByRole("button", { name: /^Vis foto: opvasker/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Flere fotos…" })).toBeInTheDocument();
    checkButtons(container, "Genstand med foto");
    fireEvent.click(screen.getAllByRole("button", { name: "Ny genstand" })[0]!);
    const dialog = await screen.findByRole("dialog", { name: "Ny genstand" });
    expect(within(dialog).getByRole("button", { name: "Tilføj fotos…" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Tilføj kvittering…" })).toBeInTheDocument();
    // The fieldset sits inside the form, above the Opret button.
    expect(
      within(dialog).getByRole("group", { name: "Fotos og kvittering" }).closest("form"),
    ).not.toBeNull();
  });

  it("dropdowns: category from an editable list with '+ Ny værdi…', and '+ Nyt rum…' creates a location and selects it", async () => {
    renderAt("/bolig");
    await settle("Bolig og inventar");
    fireEvent.click(screen.getAllByRole("button", { name: "Ny genstand" })[0]!);
    const dialog = await screen.findByRole("dialog", { name: "Ny genstand" });
    const category = within(dialog).getByLabelText("Kategori") as HTMLSelectElement;
    await waitFor(() =>
      expect([...category.options].map((o) => o.textContent)).toContain("Hvidevarer"),
    );
    expect([...category.options].at(-1)?.textContent).toBe("+ Ny værdi…");
    // An optional field offers "– ingen –" as its empty choice, a required one "– vælg –" (review 11).
    expect(category.options[0]?.textContent).toBe("– ingen –");
    fireEvent.change(category, { target: { value: "__new__" } });
    fireEvent.change(within(dialog).getByPlaceholderText("Ny værdi"), {
      target: { value: "Smarthome" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Tilføj" }));
    await waitFor(() =>
      expect((within(dialog).getByLabelText("Kategori") as HTMLSelectElement).value).toBe(
        "Smarthome",
      ),
    );

    const placement = within(dialog).getByLabelText("Placering") as HTMLSelectElement;
    expect([...placement.options].at(-1)?.textContent).toBe("+ Nyt rum…");
    fireEvent.change(placement, { target: { value: "__new__" } });
    const newRoom = await screen.findByRole("dialog", { name: "Nyt rum" });
    expect(within(newRoom).getByLabelText(/Bolig/)).toBeInTheDocument();
  });

  it("Lister: tabs for the records and value lists behind the dropdowns", async () => {
    const { container } = renderAt("/lister?liste=item_category");
    await settle("Lister");
    for (const t of [
      "Rum og placeringer",
      "Boliger",
      "Virksomheder",
      "Personer",
      "Konti",
      "Økonomikategorier",
      "Genstandskategorier",
      "Bygningsdelstyper",
    ]) {
      expect(screen.getByRole("tab", { name: t })).toBeInTheDocument();
    }
    expect(await screen.findByRole("button", { name: "Omdøb Hvidevarer" })).toHaveAttribute(
      "title",
      "Omdøb Hvidevarer",
    );
    checkButtons(container, "Lister");
    fireEvent.click(screen.getByRole("tab", { name: "Økonomikategorier" }));
    expect(await screen.findByText("Mad og dagligvarer")).toBeInTheDocument();
  });

  it("Lister → Økonomikategorier: tree order, column sort that keeps the tree, column filters", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const car = await createEntity(ctx, "category", { name: "Abil", kind: "expense" });
    const smax = await createEntity(ctx, "category", { name: "Zeta-Max", kind: "expense", parent_id: String(car.id) });
    await createEntity(ctx, "category", { name: "Dæk", kind: "expense", parent_id: String(smax.id) });
    renderAt("/lister?liste=category");
    await settle("Lister");
    await screen.findByText("Abil", { selector: "td span.text" });
    const table = screen.getAllByRole("table")[0]!;
    const names = () => screen.getAllByRole("row").slice(1).map((r) => r.querySelector("td span.text")?.textContent ?? "");
    // Subcategories right under their parent, indented; the rest by name.
    expect(names().slice(0, 4)).toEqual(["Abil", "Zeta-Max", "Dæk", "Abonnementer"]);
    const indent = (name: string) => (screen.getByText(name, { selector: "td span.text" }).closest(".tree-cell") as HTMLElement).style.paddingLeft;
    expect([indent("Abil"), indent("Zeta-Max"), indent("Dæk")]).toEqual(["0rem", "1.25rem", "2.5rem"]);
    // + / − folds the children in and out without selecting the row; folding is remembered.
    fireEvent.click(screen.getByRole("button", { name: "Fold sammen: Abil" }));
    expect(names().slice(0, 2)).toEqual(["Abil", "Abonnementer"]);
    expect(document.querySelector("aside.detail")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Fold ud: Abil" }));
    expect(names().slice(0, 3)).toEqual(["Abil", "Zeta-Max", "Dæk"]);
    fireEvent.click(screen.getByRole("button", { name: "Fold sammen: Zeta-Max" }));
    expect(names().slice(0, 3)).toEqual(["Abil", "Zeta-Max", "Abonnementer"]);
    fireEvent.click(screen.getByRole("button", { name: "Fold alle sammen" }));
    expect(names()).not.toContain("Zeta-Max");
    // Arrow keys on a row fold it out and in.
    const abil = screen.getByText("Abil", { selector: "td span.text" }).closest("tr")!;
    fireEvent.keyDown(abil, { key: "ArrowRight" });
    expect(names()).toContain("Zeta-Max");
    expect(names()).not.toContain("Dæk");
    fireEvent.keyDown(abil, { key: "ArrowLeft" });
    expect(names()).not.toContain("Zeta-Max");
    // A search shows every match even under a folded parent.
    fireEvent.change(screen.getByRole("searchbox", { name: "Søg i økonomikategorier" }), { target: { value: "dæk" } });
    expect(names()).toEqual(["Abil", "Zeta-Max", "Dæk"]);
    fireEvent.change(screen.getByRole("searchbox", { name: "Søg i økonomikategorier" }), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Fold alle ud" }));
    expect(names().slice(0, 3)).toEqual(["Abil", "Zeta-Max", "Dæk"]);
    // Sorting by name descending (column menu, as in Excel) reverses siblings but keeps each child under its parent.
    sortColumn(table, "Navn", -1);
    expect(screen.getByRole("columnheader", { name: /^Navn/ })).toHaveAttribute("aria-sort", "descending");
    expect(names().slice(-3)).toEqual(["Abil", "Zeta-Max", "Dæk"]);
    // A column filter keeps the parents of a match, so the hierarchy stays readable.
    textFilter(table, "Navn", "dæk");
    expect(names()).toEqual(["Abil", "Zeta-Max", "Dæk"]);
    textFilter(table, "Type", "indtægt");
    expect(screen.getByText("Ingen økonomikategorier passer til filtrene.")).toBeInTheDocument();
    // A flat list sorts across levels.
    fireEvent.click(screen.getByRole("button", { name: "Nulstil filtre" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Vis som træ" }));
    sortColumn(table, "Navn", 1);
    expect(names().slice(0, 3)).toEqual(["Abil", "Abonnementer", "Andet"]);
  });

  it("pets: tab under Bolig og inventar, opened from the URL", async () => {
    const { container } = renderAt("/bolig?tab=pets");
    await settle("Bolig og inventar");
    expect(screen.getByRole("tab", { name: "Husdyr", selected: true })).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "Opret dit første husdyr" }),
    ).toBeInTheDocument();
    checkButtons(container, "Husdyr");
    fireEvent.click(screen.getByRole("button", { name: "Nyt husdyr" }));
    const dialog = await screen.findByRole("dialog", { name: "Nyt husdyr" });
    for (const f of ["Navn", "Art", "Race", "Chipnummer", "Ejer", "Dyrlæge"])
      expect(within(dialog).getByLabelText(new RegExp(f))).toBeInTheDocument();
  });

  it("empty states show the module icon, a sentence and the primary action", async () => {
    renderAt("/bil");
    await settle("Bil");
    const btn = await screen.findByRole("button", { name: "Opret din første bil" });
    const box = btn.closest(".empty-state")!;
    expect(box.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(box.querySelector("p")?.textContent).toMatch(/servicebog/);
  });

  it("insurance list: covered persons as round initials; persons can be toggled on the coverage tab", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const pol = await createEntity(ctx, "policy", { kind: "accident", title: "Ulykkesforsikring" });
    const bo = await createEntity(ctx, "person", { name: "Bo Testesen" });
    await createEntity(ctx, "policy_coverage", {
      policy_id: String(pol.id),
      target_type: "person",
      target_id: String(bo.id),
    });
    const { container } = renderAt(`/forsikring?id=${String(pol.id)}`);
    await settle("Forsikring");
    const row = (await screen.findByText("Ulykkesforsikring", { selector: ".text" })).closest(
      "tr",
    )!;
    expect(within(row).getByRole("img", { name: "Bo Testesen" }).textContent).toBe("BT");
    // "Oplysninger" is the first tab in every detail panel; coverage is the next one.
    fireEvent.click(await within(await screen.findByRole("complementary", { name: "Police" })).findByRole("tab", { name: "Dækning" }));
    const group = await screen.findByRole("group", { name: "Dækkede personer" });
    expect(within(group).getByRole("button", { name: /Bo Testesen/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const ida = within(group).getByRole("button", { name: /Ida/ });
    expect(ida).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(ida);
    await waitFor(() => expect(within(row).getByRole("img", { name: "Ida" })).toBeInTheDocument());
    checkButtons(container, "Forsikring");
  });

  it("finance: overview with income/expense chart and food budget; recurring expenses have priority and can be archived", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const acc = await createEntity(ctx, "account", { name: "Budgetkonto" });
    const [food] = await archive.db.select<{ id: string }>(
      "SELECT id FROM category WHERE name = 'Mad og dagligvarer'",
    );
    await createEntity(ctx, "bank_transaction", {
      account_id: String(acc.id),
      booking_date: "2026-10-03",
      text: "Netto",
      amount_minor: -123400,
      category_id: food!.id,
      dedupe_hash: "ui1",
    });
    await createEntity(ctx, "recurring_expense", {
      name: "Streamingtjeneste",
      amount_minor: 12900,
      period: "month",
      priority: 1,
    });
    const { container } = renderAt("/okonomi");
    await settle("Økonomi");
    expect(screen.getByRole("tab", { name: "Overblik", selected: true })).toBeInTheDocument();
    expect(
      await screen.findByRole("img", { name: /^Indtægter og udgifter.*Udgifter: .*okt 1\.234,00/ }),
    ).toBeInTheDocument();
    // From/to dates (09.12.2026): only October, then back to the last 12 months.
    fireEvent.change(screen.getByLabelText("Fra"), { target: { value: "2026-10-01" } });
    fireEvent.change(screen.getByLabelText("Til"), { target: { value: "2026-10-31" } });
    const october = await screen.findByRole("img", { name: /^Indtægter og udgifter 01\.10\.2026–31\.10\.2026.*Udgifter: okt 1\.234,00/ });
    expect(october.getAttribute("aria-label")).not.toMatch(/nov/);
    expect((screen.getByLabelText("Periode") as HTMLSelectElement).value).toBe("custom");
    fireEvent.change(screen.getByLabelText("Periode"), { target: { value: "12" } });
    expect(await screen.findByRole("img", { name: /^Indtægter og udgifter de seneste 12 måneder/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Madbudget" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Sæt madbudget pr. måned"), {
      target: { value: "5000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Gem" }));
    expect(await screen.findByRole("img", { name: /Budget: .*nov 5\.000,00/ })).toBeInTheDocument();
    checkButtons(container, "Økonomi overblik");

    fireEvent.click(screen.getByRole("tab", { name: "Faste udgifter" }));
    const row = (await screen.findByText("Streamingtjeneste", { selector: "td" })).closest("tr")!;
    expect(within(row).getByText("Kan undværes")).toBeInTheDocument();
    expect(screen.getByText(/Udgifter med prioritet 1–2/)).toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: "Arkivér Streamingtjeneste" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: 'Arkivér "Streamingtjeneste"?' })).getByRole("button", { name: "Arkivér" }));
    await waitFor(() =>
      expect(screen.queryByText("Streamingtjeneste", { selector: "td" })).toBeNull(),
    );
    checkButtons(container, "Faste udgifter");
  });

  it("loans tab (migration 0006): list with totals, opened from the URL, with documents; contacts in Lister have a Bilag tab", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    await createEntity(ctx, "contact", { name: "Testkontakt", kind: "bank" });
    const loan = await createEntity(ctx, "loan", {
      name: "Testlån",
      kind: "bank",
      balance_minor: 10000000,
      payment_minor: 300000,
      interest_rate: 5.5,
    });
    const { container } = renderAt(`/okonomi?tab=loans&loan=${String(loan.id)}`);
    await settle("Økonomi");
    expect(screen.getByRole("tab", { name: "Lån", selected: true })).toBeInTheDocument();
    const row = (await screen.findByText("Testlån", { selector: "td" })).closest("tr")!;
    expect(within(row).getByText("Banklån")).toBeInTheDocument();
    expect(within(row).getByText("5,5 %")).toBeInTheDocument();
    const detail = await screen.findByRole("complementary", { name: "Lån" });
    expect(within(detail).getByRole("tab", { name: "Bilag" })).toBeInTheDocument();
    checkButtons(container, "Lån");
    cleanup();
    renderAt("/lister?liste=contact");
    await settle("Lister");
    fireEvent.click(await screen.findByText("Testkontakt", { selector: "td .text" }));
    expect(await screen.findByRole("tab", { name: "Bilag" })).toBeInTheDocument();
  });

  it("phase 4.2: category suggestions are shown on Posteringer and accepted all at once", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const acc = await createEntity(ctx, "account", { name: "Forslagskonto" });
    const [fun] = await archive.db.select<{ id: string }>(
      "SELECT id FROM category WHERE name = 'Fritid'",
    );
    let n = 0;
    const tx = (text: string, cat: string | null) =>
      createEntity(ctx, "bank_transaction", {
        account_id: String(acc.id),
        booking_date: TODAY,
        text,
        amount_minor: -9900,
        category_id: cat,
        dedupe_hash: `sg${n++}`,
      });
    await tx("Biografen Nord 111", fun!.id);
    await tx("Biografen Nord 222", fun!.id);
    await tx("Biografen Nord 333", null);
    const { container } = renderAt("/okonomi?tab=tx");
    await settle("Økonomi");
    const region = await screen.findByRole("region", { name: "Forslag til kategorier" });
    fireEvent.click(within(region).getByRole("button", { name: "Vis forslag" }));
    expect(within(region).getByText("Biografen Nord 333")).toBeInTheDocument();
    expect(within(region).getByText("som 2 tidligere posteringer")).toBeInTheDocument();
    checkButtons(container, "Forslag");
    fireEvent.click(within(region).getByRole("button", { name: "Godkend alle" }));
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Forslag til kategorier" })).toBeNull(),
    );
    const [row] = await archive.db.select<{ category_id: string; category_source: string }>(
      "SELECT category_id, category_source FROM bank_transaction WHERE text = 'Biografen Nord 333'",
    );
    expect(row).toEqual({ category_id: fun!.id, category_source: "user" });
  });

  it("phase 4.1: the import wizard recognises a bank by its headers and marks the preset as not verified", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    await createEntity(ctx, "account", { name: "Lønkonto Test" });
    picked.files = [join(__dirname, "../../../fixtures/bank/arbejdernes-landsbank-eksempel.csv")];
    const { container } = renderAt("/okonomi?tab=import");
    await settle("Økonomi");
    const account = await screen.findByRole("combobox", { name: "Konto" });
    const opt = within(account).getByRole("option", { name: "Lønkonto Test" }) as HTMLOptionElement;
    fireEvent.change(account, { target: { value: opt.value } });
    fireEvent.click(screen.getByRole("button", { name: "Vælg CSV-fil…" }));
    expect(await screen.findByRole("radio", { name: "Arbejdernes Landsbank" })).toBeChecked();
    expect(screen.getByText("Ikke verificeret")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Vis forhåndsvisning" }));
    expect(await screen.findByText(/nye posteringer/)).toBeInTheDocument();
    expect(screen.getByText("-3.125,00 kr.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ret opsætningen" }));
    expect(screen.getByRole("combobox", { name: "Beløb står i" })).toHaveValue("split");
    expect(screen.getByRole("combobox", { name: "Ud (udbetaling)" })).toHaveValue("2");
    checkButtons(container, "Import");
  });

  it("bank import: a spinner shows while the preview is built and while the transactions are imported", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    await createEntity(ctx, "account", { name: "Busykonto" });
    picked.files = [join(__dirname, "../../../fixtures/bank/arbejdernes-landsbank-eksempel.csv")];
    renderAt("/okonomi?tab=import");
    await settle("Økonomi");
    const account = await screen.findByRole("combobox", { name: "Konto" });
    fireEvent.change(account, { target: { value: (within(account).getByRole("option", { name: "Busykonto" }) as HTMLOptionElement).value } });
    fireEvent.click(screen.getByRole("button", { name: "Vælg CSV-fil…" }));
    await screen.findByRole("radio", { name: "Arbejdernes Landsbank" });
    fireEvent.click(screen.getByRole("button", { name: "Vis forhåndsvisning" }));
    const reading = await screen.findByRole("status");
    expect(reading.textContent).toBe("Læser kontoudtoget og finder dubletter…");
    expect(reading.querySelector(".spinner")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Vis forhåndsvisning" })).toBeDisabled();
    const importButton = await screen.findByRole("button", { name: /^Importér \d+ posteringer$/ });
    const n = /\d+/.exec(importButton.textContent ?? "")![0];
    fireEvent.click(importButton);
    expect((await screen.findByRole("status")).textContent).toBe(`Importerer ${n} posteringer…`);
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    const [row] = await archive.db.select<{ n: number }>("SELECT COUNT(*) AS n FROM bank_transaction t JOIN account a ON a.id = t.account_id WHERE a.name = 'Busykonto'");
    expect(row!.n).toBe(Number(n));
  });

  it("export: a spinner shows while the database is exported, and the buttons wait for it", async () => {
    renderAt("/eksport");
    await settle("Eksport");
    fireEvent.click(await screen.findByRole("button", { name: "Alt som JSON" }));
    const busy = await screen.findByText("Eksporterer hele databasen som JSON…");
    expect(busy.closest('[role="status"]')?.querySelector(".spinner")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Alt som JSON" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "CSV" })).toBeDisabled();
    await waitFor(() => expect(screen.queryByText("Eksporterer hele databasen som JSON…")).toBeNull());
    expect(screen.getByRole("button", { name: "Alt som JSON" })).not.toBeDisabled();
    expect(await env.fs.exists(archive.path("eksport", `ppm-export-${TODAY.replace(/-/g, "")}.json`))).toBe(true);
  });

  it("Eksport (own module, wish 09.12.2026): the whole program as one Excel file with the documents in a folder, or one list", async () => {
    renderAt("/eksport");
    await settle("Eksport");
    const nav = screen.getByRole("navigation", { name: "Hovedmenu" });
    const labels = within(nav).getAllByRole("link").map((a) => a.textContent?.trim());
    expect(labels.indexOf("Eksport")).toBe(labels.indexOf("Indstillinger") - 1);
    expect(screen.getByLabelText("Mappe til dokumenterne")).toHaveValue(env.fs.join(archive.path("eksport"), "Dokumenter"));
    // "Åbn mappe" opens the export folder and the documents folder (created first when missing).
    fireEvent.click(screen.getByRole("button", { name: "Åbn mappen til dokumenterne" }));
    await waitFor(() => expect(picked.args.filter((a) => a.cmd === "open_folder").at(-1)?.args).toEqual({ path: env.fs.join(archive.path("eksport"), "Dokumenter") }));
    expect(await env.fs.exists(env.fs.join(archive.path("eksport"), "Dokumenter"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Åbn mappen til eksporten" }));
    await waitFor(() => expect(picked.args.filter((a) => a.cmd === "open_folder").at(-1)?.args).toEqual({ path: archive.path("eksport") }));
    fireEvent.click(screen.getByRole("button", { name: "Eksportér hele PPM til Excel" }));
    expect(await screen.findByText("Eksporterer hele PPM og kopierer dokumenterne…")).toBeInTheDocument();
    const done = await screen.findByText(/^Gemt: .*PPM-\d{8}\.xlsx\. \d+ dokumenter er kopieret/, {}, { timeout: 15000 });
    expect(done).toBeInTheDocument();
    const stamp = TODAY.replace(/-/g, "");
    expect(await env.fs.exists(archive.path("eksport", `PPM-${stamp}.xlsx`))).toBe(true);
    // One list on its own, with Danish names in the picker.
    fireEvent.change(screen.getByLabelText("Liste"), { target: { value: "bank_transaction" } });
    fireEvent.click(screen.getByRole("button", { name: "Excel" }));
    await screen.findByText(/^Gemt: .*Posteringer-\d{8}\.xlsx/, {}, { timeout: 15000 });
    expect(await env.fs.exists(archive.path("eksport", `Posteringer-${stamp}.xlsx`))).toBe(true);
    cleanup();
    // Indstillinger points to the new module.
    renderAt("/indstillinger");
    await settle("Indstillinger");
    expect(within(screen.getByRole("main")).getByRole("link", { name: "Eksport" }).getAttribute("href")).toContain("/eksport");
  }, 30000);

  it("inventory: cars are listed among the items under Bolig og inventar and open on the Bil page", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const car = await createEntity(ctx, "vehicle", { name: "Inventarbil", registration: "AB12345", purchase_price_minor: 15_000_000 });
    renderAt("/bolig");
    await settle("Bolig og inventar");
    const cell = await screen.findByText("Inventarbil");
    const row = cell.closest("tr")!;
    expect(within(row).getByText("Bil · AB12345")).toBeInTheDocument();
    expect(within(row).getByText("150.000,00 kr.")).toBeInTheDocument();
    // No checkbox: bulk actions on items do not apply to cars.
    expect(within(row).queryByRole("checkbox")).toBeNull();
    fireEvent.click(row);
    await screen.findByRole("heading", { level: 1, name: "Bil" });
    expect(await screen.findByDisplayValue("AB12345")).toBeInTheDocument();
    await archive.db.execute("UPDATE vehicle SET archived_at = ? WHERE id = ?", [env.clock.nowIso(), String(car.id)]);
  });

  it("inventory: the items table has a Mærke column (09.12.2026)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const item = await createEntity(ctx, "item", { name: "Maerke-adapter", brand: "Maerkefirma" });
    const car = await createEntity(ctx, "vehicle", { name: "Maerkebil", make: "Bilmaerke" });
    renderAt("/bolig");
    await settle("Bolig og inventar");
    const table = (await screen.findByText("Maerke-adapter")).closest("table")!;
    const heads = within(table).getAllByRole("columnheader").map((h) => h.textContent?.trim());
    expect(heads.indexOf("Mærke")).toBe(heads.indexOf("Navn") + 1);
    expect(within(screen.getByText("Maerke-adapter").closest("tr")!).getByText("Maerkefirma")).toBeInTheDocument();
    expect(within(screen.getByText("Maerkebil").closest("tr")!).getByText("Bilmaerke")).toBeInTheDocument();
    await archive.db.execute("UPDATE vehicle SET archived_at = ? WHERE id = ?", [env.clock.nowIso(), String(car.id)]);
    await archive.db.execute("UPDATE item SET archived_at = ? WHERE id = ?", [env.clock.nowIso(), String(item.id)]);
  });

  it("inventory: an item's Posteringer tab lists the transactions that have it as Komponent (09.12.2026)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const acc = await createEntity(ctx, "account", { name: "Itemtx-konto" });
    const printer = await createEntity(ctx, "item", { name: "Itemtx-printer" });
    const nozzle = await createEntity(ctx, "item", { name: "Itemtx-dyse", parent_item_id: String(printer.id), component_role: "part" });
    const t1 = await createEntity(ctx, "bank_transaction", { account_id: String(acc.id), booking_date: "2026-11-02", text: "Itemtx køb af printer", amount_minor: -393_100, dedupe_hash: "itemtx1" });
    const t2 = await createEntity(ctx, "bank_transaction", { account_id: String(acc.id), booking_date: "2026-11-20", text: "Itemtx ny dyse", amount_minor: -12_900, dedupe_hash: "itemtx2" });
    await setTransactionsItem(ctx, [String(t1.id)], String(printer.id));
    await setTransactionsItem(ctx, [String(t2.id)], String(nozzle.id));
    renderAt(`/bolig?id=${String(printer.id)}`);
    await settle("Bolig og inventar");
    const panel = await screen.findByRole("complementary", { name: "Genstand" });
    fireEvent.click(within(panel).getByRole("tab", { name: "Posteringer" }));
    const table = await within(panel).findByRole("table", { name: "Posteringer på genstanden" });
    await within(table).findByText("Itemtx ny dyse");
    const texts = within(table).getAllByRole("row").map((r) => r.textContent ?? "");
    expect(texts[1]).toContain("Itemtx ny dyse");
    expect(texts[1]).toContain("Itemtx-printer › Itemtx-dyse");
    expect(texts[2]).toContain("Itemtx køb af printer");
    expect(within(table).getByText("I alt (2)")).toBeInTheDocument();
    expect(within(table).getByText("-4.060,00 kr.")).toBeInTheDocument();
  });

  it("phase 4.4: an item with a receipt that has text shows a banner; confirming fills price, date and vendor", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const item = await createEntity(ctx, "item", { name: "Kaffemaskine" });
    const png = join(mkdtempSync(join(tmpdir(), "ppm-ui-rc-")), "bon.png");
    writeFileSync(png, Buffer.concat([Buffer.from(photoPngBase64, "base64"), Buffer.from("rc")]));
    const { document } = await importDocument(env, archive, ctx, png, { source: "drop" });
    await updateEntity(ctx, "document", String(document.id), {
      extracted_text: "Kaffehuset\n01.09.2026\nKaffemaskine 1.899,00\nI alt 1.899,00\nMoms 379,80",
    });
    await linkDocument(ctx, {
      document_id: String(document.id),
      target_type: "item",
      target_id: String(item.id),
      role: "receipt",
    });
    const { container } = renderAt(`/bolig?id=${String(item.id)}`);
    await settle("Bolig og inventar");
    const banner = await screen.findByRole("region", { name: "Forslag fra kvittering" });
    expect(banner.textContent).toMatch(
      /købspris 1\.899,00 kr\., købsdato 01\.09\.2026, forhandler Kaffehuset/,
    );
    checkButtons(container, "Kvitteringsforslag");
    fireEvent.click(within(banner).getByRole("button", { name: "Gennemse og udfyld…" }));
    const dialog = await screen.findByRole("dialog", { name: "Udfyld fra kvittering" });
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Udfyld forhandler" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Udfyld valgte" }));
    await waitFor(async () =>
      expect(
        (
          await archive.db.select(
            "SELECT purchase_price_minor, purchase_date, vendor_name FROM item WHERE id = ?",
            [String(item.id)],
          )
        )[0],
      ).toEqual({
        purchase_price_minor: 189900,
        purchase_date: "2026-09-01",
        vendor_name: null,
      }),
    );
  });

  it("phase 4.6: the onboarding guide opens from Indstillinger, maps answers to suggestions and creates the chosen tasks", async () => {
    const { container } = renderAt("/indstillinger");
    await settle("Indstillinger");
    fireEvent.click(screen.getByRole("button", { name: "Åbn opstartsguiden" }));
    const dialog = await screen.findByRole("dialog", { name: "Opstartsguide" });
    fireEvent.change(within(dialog).getByLabelText("Hvor bor I?"), {
      target: { value: "apartment" },
    });
    fireEvent.click(
      within(
        within(dialog).getByRole("group", { name: "Ejer eller lejer I boligen?" }),
      ).getByLabelText("Lejer"),
    );
    fireEvent.click(
      within(within(dialog).getByRole("group", { name: "Har I brændeovn?" })).getByLabelText("Ja"),
    );
    fireEvent.click(
      within(within(dialog).getByRole("group", { name: "Har I bil?" })).getByLabelText("Ja"),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Vis forslag" }));
    const list = within(dialog).getByRole("list", { name: "Foreslåede opgaver" });
    expect(within(list).getByLabelText("Skorstensfejning af brændeovn")).toBeChecked();
    expect(within(list).queryByLabelText("Rens tagrender")).toBeNull(); // renting an apartment
    expect(within(list).getByLabelText("Rens gulvafløb")).not.toBeChecked();
    for (const t of ["Skift til sommerdæk", "Skift til vinterdæk", "Service af bil"])
      fireEvent.click(within(list).getByLabelText(t));
    checkButtons(container, "Opstartsguide");
    fireEvent.click(within(dialog).getByRole("button", { name: /^Opret \d+ opgaver$/ }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Opstartsguide" })).toBeNull());
    const rows = await archive.db.select<{ template_id: string }>(
      "SELECT template_id FROM task WHERE source = 'template' ORDER BY template_id",
    );
    expect(rows.map((r) => r.template_id)).toEqual(
      expect.arrayContaining([
        "home.wood_stove.check",
        "home.wood_stove.sweep",
        "home.smoke_alarm.test",
        "insurance.review",
        "vehicle.inspection",
      ]),
    );
    expect(rows.map((r) => r.template_id)).not.toContain("vehicle.tires.summer");
  });

  it("calendar: month grid with week numbers and today's events; the day panel links to the record", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    await createTask(ctx, {
      title: "Kalendertest rens filter",
      module: "maintenance",
      firstDueDate: TODAY,
    });
    const { container } = renderAt("/kalender");
    await settle("Kalender");
    expect(screen.getByRole("tab", { name: "Månedsvisning", selected: true })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "november 2026" })).toBeInTheDocument();
    const cell = container.querySelector(`[data-day="${TODAY}"]`)!;
    await waitFor(() => expect(cell.textContent).toContain("Kalendertest rens filter"));
    expect(cell.getAttribute("aria-label")).toMatch(/begivenhed/);
    const panel = screen.getByRole("complementary", { name: /Begivenheder 24\.11\.2026/ });
    expect(within(panel).getByText("Kalendertest rens filter")).toBeInTheDocument();
    checkButtons(container, "Kalender");
    // Kinds can be switched off.
    fireEvent.click(screen.getByRole("button", { name: "Opgaver", pressed: true }));
    await waitFor(() => expect(cell.textContent).not.toContain("Kalendertest rens filter"));
    fireEvent.click(screen.getByRole("button", { name: "Opgaver", pressed: false }));
    await waitFor(() => expect(cell.textContent).toContain("Kalendertest rens filter"));
    fireEvent.click(within(panel).getByText("Kalendertest rens filter"));
    await screen.findByRole("heading", { level: 1, name: "Opgaver" });
  });

  it("timeline: lanes per kind, events as labelled buttons, zoom presets change the range", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    await createEntity(ctx, "policy", {
      kind: "travel",
      title: "Rejseforsikring tidslinje",
      renewal_date: addDays(TODAY, 20),
    });
    const { container } = renderAt("/kalender?visning=timeline");
    await settle("Kalender");
    const ev = await screen.findByRole("button", {
      name: /^Fornyelse: Rejseforsikring tidslinje, 14\.12\.2026/,
    });
    expect(ev.querySelector("circle")).not.toBeNull();
    expect(container.querySelector(".tl-lane-label")?.textContent).toMatch(/i visningen/);
    const range = () => container.querySelector(".tl-range")!.textContent;
    const before = range();
    fireEvent.click(screen.getByRole("button", { name: "Uge" }));
    await waitFor(() => expect(range()).not.toBe(before));
    fireEvent.click(screen.getByRole("button", { name: /Vis som liste/ }));
    expect(
      screen.getAllByRole("button", { name: /Fornyelse: Rejseforsikring tidslinje/ }),
    ).toHaveLength(2); // in the chart and in the list
    checkButtons(container, "Tidslinje");
  });

  it("lending: lend a thing to a free name, see it in the list and on the calendar, mark it as returned", async () => {
    const { container } = renderAt("/bolig?tab=lending");
    await settle("Bolig og inventar");
    fireEvent.click(await screen.findByRole("button", { name: "Nyt udlån" }));
    const dialog = await screen.findByRole("dialog", { name: "Nyt udlån" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Registrér udlån" }));
    expect(await within(dialog).findByText(/Vælg en genstand/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Eller beskriv tingen"), {
      target: { value: "Stige 4 m" },
    });
    fireEvent.change(within(dialog).getByLabelText(/^Eller lånerens navn/), {
      target: { value: "Naboen" },
    });
    fireEvent.change(within(dialog).getByLabelText("Afleveres senest"), {
      target: { value: addDays(TODAY, 7) },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Registrér udlån" }));
    const row = (await screen.findByText("Stige 4 m", { selector: ".text" })).closest("tr")!;
    expect(within(row).getByText("Naboen")).toBeInTheDocument();
    checkButtons(container, "Udlån");
    const ev = await timelineEvents(archive.db, {
      from: TODAY,
      to: addDays(TODAY, 30),
      kinds: ["lending"],
      today: TODAY,
      userId: user.id,
    });
    expect(ev.map((e) => e.title)).toContain("Stige 4 m lånt ud til Naboen");
    fireEvent.click(within(row).getByRole("button", { name: "Markér Stige 4 m som afleveret" }));
    await waitFor(() => expect(screen.queryByText("Stige 4 m", { selector: ".text" })).toBeNull());
  });

  it("'+ Ny virksomhed…' on an item's vendor creates and selects the company without saving the item form", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const item = await createEntity(ctx, "item", { name: "Harddisk-beslag" });
    renderAt(`/bolig?id=${String(item.id)}`);
    await settle("Bolig og inventar");
    const detail = await screen.findByRole("complementary", { name: "Genstand" });
    const vendor = within(detail).getByLabelText("Forhandler (virksomhed)") as HTMLSelectElement;
    fireEvent.change(vendor, { target: { value: "__new__" } });
    const dialog = await screen.findByRole("dialog", { name: "Ny virksomhed" });
    fireEvent.change(within(dialog).getByLabelText(/^Navn/), {
      target: { value: "Netbutik Eksempel" },
    });
    fireEvent.change(within(dialog).getByLabelText(/^Type/), { target: { value: "shop" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /Opret|Gem/ }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Ny virksomhed" })).toBeNull());
    const [c] = await archive.db.select<{ id: string }>(
      "SELECT id FROM contact WHERE name = 'Netbutik Eksempel'",
    );
    expect(c).toBeTruthy();
    await waitFor(() =>
      expect(
        (within(detail).getByLabelText("Forhandler (virksomhed)") as HTMLSelectElement).value,
      ).toBe(c!.id),
    );
    // The item itself is saved only when the user saves the form (the dialog's submit must not bubble).
    expect(
      (
        await archive.db.select("SELECT vendor_contact_id FROM item WHERE id = ?", [
          String(item.id),
        ])
      )[0],
    ).toEqual({ vendor_contact_id: null });
    expect(
      await archive.db.select(
        "SELECT count(*) AS n FROM audit_log WHERE entity_type = 'item' AND entity_id = ? AND action = 'update'",
        [String(item.id)],
      ),
    ).toEqual([{ n: 0 }]);
    fireEvent.click(within(detail).getByRole("button", { name: "Gem" }));
    await waitFor(async () =>
      expect(
        (
          await archive.db.select("SELECT vendor_contact_id FROM item WHERE id = ?", [
            String(item.id),
          ])
        )[0],
      ).toEqual({ vendor_contact_id: c!.id }),
    );
  });

  it("record icons: an icon and a color chosen in the form show in the list and in the item's row", async () => {
    const { container } = renderAt("/lister?liste=person");
    await settle("Lister");
    fireEvent.click(await screen.findByRole("button", { name: "Ny person" }));
    const dialog = await screen.findByRole("dialog", { name: "Ny person" });
    fireEvent.change(within(dialog).getByLabelText(/^Navn/), { target: { value: "Ikon Eksempel" } });
    fireEvent.click(within(dialog).getByLabelText("Ikon i listen"));
    // The picker is grouped and searchable.
    expect(within(dialog).getByRole("region", { name: "Økonomi" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Kat" })).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Søg efter ikon"), { target: { value: "hund" } });
    expect(within(dialog).queryByRole("button", { name: "Kat" })).toBeNull();
    expect(within(dialog).queryByRole("region", { name: "Økonomi" })).toBeNull();
    fireEvent.change(within(dialog).getByLabelText("Søg efter ikon"), { target: { value: "zzqq" } });
    expect(within(dialog).getByText(/Ingen ikoner passer/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Søg efter ikon"), { target: { value: "hund" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Hund" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Rød" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    const [p] = await waitFor(async () => {
      const r = await archive.db.select<{ id: string }>("SELECT id FROM person WHERE name = 'Ikon Eksempel'");
      expect(r).toHaveLength(1);
      return r;
    });
    await waitFor(async () =>
      expect(await archive.db.select("SELECT value_json FROM setting WHERE key = ?", [`record_icon:person:${p!.id}`])).toEqual([
        { value_json: JSON.stringify({ icon: "dog", color: "#dc2626" }) },
      ]),
    );
    const row = (await screen.findByText("Ikon Eksempel", { selector: "td" })).closest("tr")!;
    await waitFor(() => {
      const svg = row.querySelector(".row-thumb.custom-icon svg.lucide-dog") as SVGElement | null;
      expect(svg).not.toBeNull();
      expect(svg!.getAttribute("style")).toContain("rgb(220, 38, 38)");
    });
    checkButtons(container, "Lister med ikoner");
    cleanup();

    // An item's own icon replaces the module icon and its photo in Bolig og inventar.
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const item = await createEntity(ctx, "item", { name: "Ikontest-cykel" });
    await setRecordIcon(ctx, "item", String(item.id), { icon: "bike", color: "#2563eb" });
    renderAt("/bolig");
    await settle("Bolig og inventar");
    const itemRow = (await screen.findByText("Ikontest-cykel")).closest("tr")!;
    await waitFor(() => expect(itemRow.querySelector(".row-thumb.custom-icon svg.lucide-bike")).not.toBeNull());
  });

  it("custom icons: an SVG file is uploaded in the picker, chosen, shown as an image in the list, and can be deleted", async () => {
    const { container } = renderAt("/lister?liste=person");
    await settle("Lister");
    fireEvent.click(await screen.findByRole("button", { name: "Ny person" }));
    const dialog = await screen.findByRole("dialog", { name: "Ny person" });
    fireEvent.change(within(dialog).getByLabelText(/^Navn/), { target: { value: "Svg Eksempel" } });
    fireEvent.click(within(dialog).getByLabelText("Ikon i listen"));
    const input = within(dialog).getByLabelText("Vælg en SVG-fil") as HTMLInputElement;
    expect(input.accept).toContain(".svg");
    // A file with a script is refused with a message.
    fireEvent.change(input, { target: { files: [new File(['<svg onload="alert(1)"></svg>'], "ond.svg", { type: "image/svg+xml" })] } });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/hændelser/);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#16a34a"/></svg>';
    fireEvent.change(input, { target: { files: [new File([svg], "Grøn cirkel.svg", { type: "image/svg+xml" })] } });
    // Uploaded and chosen at once.
    expect(await within(dialog).findByRole("button", { name: "Grøn cirkel", pressed: true })).toBeTruthy();
    expect(within(dialog).queryByRole("alert")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    const row = (await screen.findByText("Svg Eksempel", { selector: "td" })).closest("tr")!;
    await waitFor(() => {
      const img = row.querySelector(".row-thumb.custom-icon img.custom-svg") as HTMLImageElement | null;
      expect(img).not.toBeNull();
      expect(img!.src.startsWith("data:image/svg+xml")).toBe(true);
    });
    // The page never gets the file's markup inline.
    expect(container.querySelector('.row-thumb circle[r="10"]')).toBeNull();
    checkButtons(container, "Lister med egne ikoner");

    // Deleting the icon sends the person back to the standard icon.
    fireEvent.click(screen.getByText("Svg Eksempel", { selector: "td" }));
    const detail = await screen.findByRole("complementary");
    fireEvent.click(within(detail).getByLabelText("Ikon i listen"));
    fireEvent.click(within(detail).getByRole("button", { name: "Slet det valgte egne ikon" }));
    await waitFor(async () => expect(await archive.db.select("SELECT key FROM setting WHERE key LIKE 'custom_icon:%' OR (key LIKE 'record_icon:%' AND value_json LIKE '%custom:%')")).toEqual([]));
    await waitFor(() => expect(row.querySelector("img.custom-svg")).toBeNull());
  });

  it("Lister: a person can be created (the form has fields)", async () => {
    renderAt("/lister?liste=person");
    await settle("Lister");
    fireEvent.click(await screen.findByRole("button", { name: "Ny person" }));
    const dialog = await screen.findByRole("dialog", { name: "Ny person" });
    fireEvent.change(within(dialog).getByLabelText(/^Navn/), {
      target: { value: "Noah Eksempel" },
    });
    fireEvent.change(within(dialog).getByLabelText(/^Relation/), { target: { value: "barn" } });
    fireEvent.change(within(dialog).getByLabelText(/^Fødselsår/), { target: { value: "2016" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    await waitFor(async () =>
      expect(
        await archive.db.select(
          "SELECT relation, birth_year FROM person WHERE name = 'Noah Eksempel'",
        ),
      ).toEqual([{ relation: "barn", birth_year: 2016 }]),
    );
  });

  it("Lister: a person's birth date is saved, sets the birth year and is shown in the list", async () => {
    renderAt("/lister?liste=person");
    await settle("Lister");
    fireEvent.click(await screen.findByRole("button", { name: "Ny person" }));
    const dialog = await screen.findByRole("dialog", { name: "Ny person" });
    fireEvent.change(within(dialog).getByLabelText(/^Navn/), { target: { value: "Freja Eksempel" } });
    fireEvent.change(within(dialog).getByLabelText(/^Fødselsdato/), { target: { value: "2017-03-12" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    await waitFor(async () =>
      expect(await archive.db.select("SELECT birth_date, birth_year FROM person WHERE name = 'Freja Eksempel'")).toEqual([
        { birth_date: "2017-03-12", birth_year: 2017 },
      ]),
    );
    expect(await screen.findByText(/^f\. 12\.03\.2017 \(\d+ år\)$/)).toBeInTheDocument();
  });

  it("Lister: a person gets contact information and a photo, shown in the list and the detail", async () => {
    renderAt("/lister?liste=person");
    await settle("Lister");
    fireEvent.click(await screen.findByRole("button", { name: "Ny person" }));
    const dialog = await screen.findByRole("dialog", { name: "Ny person" });
    fireEvent.change(within(dialog).getByLabelText(/^Navn/), { target: { value: "Karl Kontakt" } });
    fireEvent.change(within(dialog).getByLabelText(/^Telefon/), { target: { value: "11 22 33 44" } });
    fireEvent.change(within(dialog).getByLabelText(/^E-mail/), { target: { value: "karl@example.invalid" } });
    fireEvent.change(within(dialog).getByLabelText(/^Adresse/), { target: { value: "Eksempelvej 2" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    await waitFor(async () =>
      expect(await archive.db.select("SELECT phone, email, address FROM person WHERE name = 'Karl Kontakt'")).toEqual([
        { phone: "11 22 33 44", email: "karl@example.invalid", address: "Eksempelvej 2" },
      ]),
    );
    expect(await screen.findByText("11 22 33 44 · karl@example.invalid")).toBeInTheDocument();
    const detail = await screen.findByRole("complementary", { name: "Karl Kontakt" });
    picked.files = [photoPath];
    fireEvent.click(within(detail).getByRole("button", { name: "Vælg billede" }));
    expect(await within(detail).findByRole("button", { name: "Skift billede" })).toBeInTheDocument();
    const [karl] = await archive.db.select<{ id: string }>("SELECT id FROM person WHERE name = 'Karl Kontakt'");
    expect(await archive.db.select("SELECT role FROM document_link WHERE target_type = 'person' AND target_id = ?", [karl!.id])).toEqual([{ role: "photo" }]);
  });

  it("documents: images get a preview and the Koblinger column names the linked records", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const item = await createEntity(ctx, "item", { name: "Koblingstest-lampe" });
    const png = join(mkdtempSync(join(tmpdir(), "ppm-ui-dl-")), "lampe.png");
    writeFileSync(png, Buffer.concat([Buffer.from(photoPngBase64, "base64"), Buffer.from("dl")]));
    const { document } = await importDocument(env, archive, ctx, png, { source: "drop" });
    await linkDocument(ctx, {
      document_id: String(document.id),
      target_type: "item",
      target_id: String(item.id),
      role: "photo",
    });
    const { container } = renderAt("/dokumenter");
    await settle("Dokumenter");
    const chip = await screen.findByRole("button", { name: /Genstand: Koblingstest-lampe/ });
    const row = chip.closest("tr")!;
    expect(row.querySelector(".row-thumb")).not.toBeNull();
    checkButtons(container, "Dokumenter");
    fireEvent.click(chip);
    await screen.findByRole("heading", { level: 1, name: "Bolig og inventar" });
  });

  it("Helbred: the Diagnoser tab adds a diagnosis and shows it as active, then as ended", async () => {
    renderAt("/helbred");
    await settle("Helbred");
    fireEvent.click(await screen.findByRole("tab", { name: "Diagnoser" }));
    fireEvent.click(await screen.findByRole("button", { name: "Ny registrering" }));
    const dialog = await screen.findByRole("dialog", { name: "Ny registrering" });
    fireEvent.change(within(dialog).getByLabelText(/^Diagnose/), { target: { value: "Astma" } });
    fireEvent.change(within(dialog).getByLabelText(/^Kode/), { target: { value: "J45" } });
    fireEvent.change(within(dialog).getByLabelText(/^Stillet$/), { target: { value: "2024-03-01" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    await waitFor(async () =>
      expect(await archive.db.select("SELECT name, code, diagnosed_date, end_date FROM health_diagnosis")).toEqual([
        { name: "Astma", code: "J45", diagnosed_date: "2024-03-01", end_date: null },
      ]),
    );
    expect(await screen.findByRole("columnheader", { name: "Status" })).toBeInTheDocument();
    const row = (await screen.findByText("Astma")).closest("tr")!;
    expect(within(row).getByText("Aktiv")).toBeInTheDocument();
    fireEvent.click(row);
    // An existing record opens in the detail panel to the right, as on every other page (review 7).
    const edit = await screen.findByRole("complementary", { name: "Astma" });
    fireEvent.change(within(edit).getByLabelText(/^Ophørt/), { target: { value: "2026-11-01" } });
    fireEvent.click(within(edit).getByRole("button", { name: /Gem/ }));
    expect(await screen.findByText("Ophørt 01.11.2026")).toBeInTheDocument();
  });

  it("Nyt rum: the only property is chosen, 'Ligger i' lists only rooms in that property and is optional", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const props = await archive.db.select<{ id: string }>(
      "SELECT id FROM property WHERE archived_at IS NULL",
    );
    for (const p of props)
      await archive.db.execute("UPDATE property SET archived_at = 'x' WHERE id = ?", [p.id]);
    const house = await createEntity(ctx, "property", { name: "Rumtest-hus", kind: "house" });
    await createEntity(ctx, "location", { property_id: String(house.id), name: "Rumtest-køkken" });
    renderAt("/lister?liste=location");
    await settle("Lister");
    fireEvent.click(await screen.findByRole("button", { name: "Nyt rum" }));
    const dialog = await screen.findByRole("dialog", { name: "Nyt rum" });
    await waitFor(() =>
      expect((within(dialog).getByLabelText(/^Bolig/) as HTMLSelectElement).value).toBe(
        String(house.id),
      ),
    );
    const parent = within(dialog).getByLabelText(/^Ligger i/) as HTMLSelectElement;
    await waitFor(() =>
      expect([...parent.options].map((o) => o.textContent)).toEqual(["– ingen –", "Rumtest-køkken"]),
    );
    fireEvent.change(within(dialog).getByLabelText(/^Navn/), { target: { value: "Rumtest-skab" } });
    fireEvent.change(parent, { target: { value: parent.options[1]!.value } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    await waitFor(async () =>
      expect(
        await archive.db.select(
          "SELECT l.name, p.name AS parent FROM location l JOIN location p ON p.id = l.parent_id WHERE l.name = 'Rumtest-skab'",
        ),
      ).toEqual([{ name: "Rumtest-skab", parent: "Rumtest-køkken" }]),
    );
    for (const p of props)
      await archive.db.execute("UPDATE property SET archived_at = NULL WHERE id = ?", [p.id]);
  });

  it("BBR: the property shows its BBR data, buildings with totals and hints, and a building can be added", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const house = await createEntity(ctx, "property", { name: "BBR-testhus", kind: "house", bfe_number: "7654321", plot_area_m2: 900 });
    await createEntity(ctx, "property_building", {
      property_id: String(house.id),
      name: "BBR-stuehus",
      use_code: "detached_house",
      construction_year: 1968,
      built_area_m2: 120,
      roof_material: "fibre_cement_asbestos",
    });
    const { container } = renderAt("/bolig?tab=property");
    await settle("Bolig og inventar");
    const panel = (await screen.findByRole("heading", { level: 3, name: "BBR-testhus" })).closest(".panel") as HTMLElement;
    await within(panel).findByText("7654321");
    expect(within(panel).getByText("900 m²")).toBeTruthy();
    expect(within(panel).getByText("BBR-stuehus")).toBeTruthy();
    const hints = await within(panel).findByRole("note", { name: "Opmærksomhedspunkter fra BBR" });
    expect(hints.textContent).toContain("fibercement med asbest");
    expect(hints.textContent).toContain("PCB");
    checkButtons(container, "BBR");
    fireEvent.click(within(panel).getByRole("button", { name: "Tilføj bygning" }));
    const dialog = await screen.findByRole("dialog", { name: "Ny bygning" });
    fireEvent.change(within(dialog).getByLabelText(/^Navn/), { target: { value: "BBR-garage" } });
    fireEvent.change(within(dialog).getByLabelText(/^Anvendelse/), { target: { value: "garage" } });
    fireEvent.change(within(dialog).getByLabelText(/^Bebygget areal/), { target: { value: "30" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    await waitFor(async () =>
      expect(await archive.db.select("SELECT name, use_code, built_area_m2 FROM property_building WHERE property_id = ? ORDER BY name", [String(house.id)])).toEqual([
        { name: "BBR-garage", use_code: "garage", built_area_m2: 30 },
        { name: "BBR-stuehus", use_code: "detached_house", built_area_m2: 120 },
      ]),
    );
    await within(panel).findByText("150 m²");
    await archive.db.execute("UPDATE property SET archived_at = 'x' WHERE id = ?", [String(house.id)]);
  });

  it("work orders and documents: several rows can be chosen and archived together (review 16)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    for (const t of ["Masse-A", "Masse-B", "Masse-C"]) await createEntity(ctx, "work_order", { title: t, kind: "repair", reported_date: "2026-11-01" });
    renderAt("/arbejdsordrer");
    await settle("Arbejdsordrer");
    const table = await screen.findByRole("table", { name: "Arbejdsordrer" });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Masse-" } });
    await waitFor(() => expect(within(table).getAllByRole("checkbox", { name: /^Vælg Masse-/ })).toHaveLength(3));
    fireEvent.click(within(table).getByRole("checkbox", { name: "Vælg Masse-A" }));
    fireEvent.click(within(table).getByRole("checkbox", { name: "Vælg Masse-B" }));
    const bar = screen.getByRole("toolbar", { name: "Handlinger for valgte arbejdsordrer" });
    expect(within(bar).getByText("2 valgt")).toBeInTheDocument();
    fireEvent.click(within(bar).getByRole("button", { name: "Arkivér…" }));
    const confirm = await screen.findByRole("dialog", { name: "Arkivér 2 arbejdsordrer?" });
    fireEvent.click(within(confirm).getByRole("button", { name: "Arkivér" }));
    await waitFor(async () =>
      expect((await archive.db.select<{ title: string }>("SELECT title FROM work_order WHERE archived_at IS NOT NULL AND title LIKE 'Masse-%' ORDER BY title")).map((r) => r.title)).toEqual(["Masse-A", "Masse-B"]),
    );
    await waitFor(() => expect(within(table).getAllByRole("checkbox", { name: /^Vælg Masse-/ })).toHaveLength(1));
    expect(screen.queryByRole("toolbar", { name: "Handlinger for valgte arbejdsordrer" })).toBeNull();
    cleanup();
    renderAt("/dokumenter");
    await settle("Dokumenter");
    const docs = await screen.findByRole("table", { name: "Dokumenter" });
    expect(within(docs).getByRole("checkbox", { name: "Vælg alle viste" })).toBeInTheDocument();
  });

  it("items: several owners can be chosen; the Ejere column filters by person and shows the owner's initials", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const owner = await createEntity(ctx, "person", { name: "Ejer Testesen" });
    const other = await createEntity(ctx, "person", { name: "Anden Ejer" });
    const bike = await createEntity(ctx, "item", { name: "Ejertest-cykel" });
    await setPersonLinks(ctx, "item", String(bike.id), [String(owner.id)]);
    renderAt("/bolig");
    await settle("Bolig og inventar");
    // No dropdown filters next to the column filters (review 3).
    expect(screen.queryByLabelText("Ejer")).toBeNull();
    const list = await screen.findByRole("table");
    await waitFor(() => expect(checklistOf(list, "Ejere")).toContain("Ejer Testesen"));
    checkOnly(list, "Ejere", ["Ejer Testesen"]);
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(1);
    expect(within(rows[0]!).getByRole("img", { name: "Ejer Testesen" }).textContent).toBe("ET");
    fireEvent.click(within(rows[0]!).getByText("Ejertest-cykel"));
    const detail = await screen.findByRole("complementary", { name: "Genstand" });
    const group = await within(detail).findByRole("group", { name: "Personer" });
    await waitFor(() =>
      expect(within(group).getByRole("button", { name: /Ejer Testesen/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );
    fireEvent.click(within(group).getByRole("button", { name: /Anden Ejer/ }));
    await waitFor(async () =>
      expect(
        (await personLinks(archive.db, "item"))
          .get(String(bike.id))
          ?.map((p) => p.id)
          .sort(),
      ).toEqual([String(owner.id), String(other.id)].sort()),
    );
  });

  it("items: a whole household can own an item or component, shown in the list and usable in the Ejere filter", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const home = await createEntity(ctx, "household", { name: "Husstandstest-hjem", address: "Eksempelvej 1, 8000 Aarhus C" });
    const tv = await createEntity(ctx, "item", { name: "Husstandstest-TV" });
    const remote = await createEntity(ctx, "item", { name: "Husstandstest-fjernbetjening", parent_item_id: String(tv.id), component_role: "accessory" });
    renderAt(`/bolig?id=${String(remote.id)}`);
    await settle("Bolig og inventar");
    const detail = await screen.findByRole("complementary", { name: "Genstand" });
    const group = await within(detail).findByRole("group", { name: "Husstand" });
    fireEvent.click(within(group).getByRole("button", { name: /Husstandstest-hjem/ }));
    await waitFor(async () => expect((await itemHouseholds(archive.db)).get(String(remote.id))?.id).toBe(String(home.id)));
    await waitFor(() => expect(within(group).getByRole("button", { name: /Husstandstest-hjem/ })).toHaveAttribute("aria-pressed", "true"));
    // The Ejere column offers the household; the component shows when components are included.
    fireEvent.click(screen.getByLabelText(/Vis også komponenter/));
    const list = screen.getAllByRole("table")[0]!;
    await waitFor(() => expect(checklistOf(list, "Ejere")).toContain("Husstand: Husstandstest-hjem"));
    checkOnly(list, "Ejere", ["Husstand: Husstandstest-hjem"]);
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(1);
    expect(within(rows[0]!).getByText("Husstandstest-hjem")).toBeTruthy();
    // Clicking again removes the household.
    fireEvent.click(within(group).getByRole("button", { name: /Husstandstest-hjem/ }));
    await waitFor(async () => expect((await itemHouseholds(archive.db)).has(String(remote.id))).toBe(false));
    await archive.db.execute("UPDATE household SET archived_at = 'x' WHERE id = ?", [String(home.id)]);
  });

  it("items: the Bolig column filters by property, including rooms nested under its rooms", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const house = await createEntity(ctx, "property", { name: "Filterhus", kind: "house" });
    const cabin = await createEntity(ctx, "property", { name: "Filtersommerhus", kind: "summerhouse" });
    const hall = await createEntity(ctx, "location", { property_id: String(house.id), name: "Filtergang" });
    const closet = await createEntity(ctx, "location", { property_id: String(house.id), parent_id: String(hall.id), name: "Filterskab" });
    const shed = await createEntity(ctx, "location", { property_id: String(cabin.id), name: "Filterskur" });
    await createEntity(ctx, "item", { name: "Filtertest-støvsuger", location_id: String(hall.id) });
    await createEntity(ctx, "item", { name: "Filtertest-strygejern", location_id: String(closet.id) });
    await createEntity(ctx, "item", { name: "Filtertest-plæneklipper", location_id: String(shed.id) });
    renderAt("/bolig");
    await settle("Bolig og inventar");
    const list = await screen.findByRole("table");
    await waitFor(() => expect(checklistOf(list, "Bolig")).toContain("Filterhus"));
    checkOnly(list, "Bolig", ["Filterhus"]);
    await waitFor(() =>
      expect(screen.getAllByRole("row").slice(1).map((r) => within(r).queryByText(/^Filtertest-/)?.textContent).filter(Boolean).sort()).toEqual([
        "Filtertest-strygejern",
        "Filtertest-støvsuger",
      ]),
    );
    expect(screen.getAllByRole("row")).toHaveLength(3);
    checkOnly(list, "Bolig", ["Filtersommerhus"]);
    await screen.findByText("Filtertest-plæneklipper");
    expect(screen.queryByText("Filtertest-støvsuger")).toBeNull();
    for (const p of [house, cabin]) await archive.db.execute("UPDATE property SET archived_at = 'x' WHERE id = ?", [String(p.id)]);
  });

  it("Økonomi 30.11.2026: posteringer default to the last 12 months with from/to dates; import creates an account in the dropdown; the budget takes amounts per month; loans show under faste udgifter", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const acc = await createEntity(ctx, "account", { name: "Periodekonto" });
    const cat = await createEntity(ctx, "category", { name: "Periode-kategori", kind: "expense" });
    const sub = await createEntity(ctx, "category", { name: "Periode-under", kind: "expense", parent_id: String(cat.id) });
    const today = env.clock.today();
    const old = addDays(today, -400);
    let n = 0;
    for (const [date, text] of [[today, "Periode ny"], [addDays(today, -200), "Periode halvt år"], [old, "Periode gammel"]] as const) {
      await createEntity(ctx, "bank_transaction", { account_id: String(acc.id), booking_date: date, text, amount_minor: -10000, category_id: String(sub.id), dedupe_hash: `per${n++}` });
    }
    renderAt("/okonomi?tab=tx");
    await settle("Økonomi");
    expect((screen.getByRole("combobox", { name: "Periode" }) as HTMLSelectElement).value).toBe("ltm");
    expect(await screen.findByText("Periode halvt år")).toBeInTheDocument();
    expect(screen.queryByText("Periode gammel")).toBeNull();
    fireEvent.change(screen.getByLabelText("Fra"), { target: { value: addDays(old, -1) } });
    expect(await screen.findByText("Periode gammel")).toBeInTheDocument();
    expect((screen.getByRole("combobox", { name: "Periode" }) as HTMLSelectElement).value).toBe("custom");
    cleanup();

    // Import: "+ Ny konto…" in the account dropdown.
    renderAt("/okonomi?tab=import");
    await settle("Økonomi");
    const account = await screen.findByRole("combobox", { name: "Konto" });
    fireEvent.change(account, { target: { value: (within(account).getByRole("option", { name: "+ Ny konto…" }) as HTMLOptionElement).value } });
    const dialog = await screen.findByRole("dialog", { name: "Ny konto" });
    fireEvent.change(within(dialog).getByLabelText(/^Navn/), { target: { value: "Ny importkonto" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    await waitFor(() => expect((within(account).getByRole("option", { selected: true }) as HTMLOptionElement).textContent).toBe("Ny importkonto"));
    cleanup();

    // Budget: create it, type a monthly amount; the subcategory's spending counts towards it.
    renderAt("/okonomi?tab=budget");
    await settle("Økonomi");
    await screen.findByRole("combobox", { name: "År" });
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Opret budget for/ }) ?? screen.queryByRole("button", { name: "Hent beløb fra faste udgifter" })).not.toBeNull());
    const create = screen.queryByRole("button", { name: /^Opret budget for/ });
    if (create) {
      fireEvent.click(create);
      const bdialog = await screen.findByRole("dialog", { name: "Nyt budget" });
      fireEvent.click(within(bdialog).getByRole("button", { name: "Opret" }));
    } else fireEvent.click(screen.getByRole("checkbox", { name: "Vis alle kategorier" }));
    const input = await screen.findByLabelText("Budget pr. måned for Periode-kategori");
    fireEvent.change(input, { target: { value: "2.500" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(async () =>
      expect(await archive.db.select("SELECT month, amount_minor FROM budget_line WHERE category_id = ?", [String(cat.id)])).toEqual([{ month: null, amount_minor: 250000 }]),
    );
    const row = (await screen.findByLabelText("Budget pr. måned for Periode-kategori")).closest("tr")!;
    await waitFor(() => expect(row.textContent).toContain("30.000,00 kr."));
    expect(screen.queryByLabelText("Budget pr. måned for Periode-under")).toBeInTheDocument();
    cleanup();

    // Loans under faste udgifter, included in the total.
    await createEntity(ctx, "recurring_expense", { name: "Periode-internet", amount_minor: 30000, period: "month" });
    await createEntity(ctx, "loan", { name: "Periode-billån", kind: "car", payment_minor: 200000, payment_period: "month" });
    renderAt("/okonomi?tab=recurring");
    await settle("Økonomi");
    const loanRow = (await screen.findByText("Periode-billån")).closest("tr")!;
    expect(loanRow.textContent).toContain("Lån");
    expect(loanRow.textContent).toContain("2.000,00 kr.");
    const total = (await screen.findByText("I alt pr. måned inkl. lån")).closest("tr")!;
    expect(total.textContent).toMatch(/kr\./);
  });
  it("households, payment channels, sorting and filters on faste udgifter, and pets on a policy (30.11.2026)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    // Households: create an external one from Lister; a person chosen into it is outside the household.
    renderAt("/lister?liste=household");
    await settle("Lister");
    fireEvent.click(await screen.findByRole("button", { name: "Ny husstand" }));
    let dialog = await screen.findByRole("dialog", { name: "Ny husstand" });
    fireEvent.change(within(dialog).getByLabelText(/^Navn/), { target: { value: "Bedsteforældre-test" } });
    fireEvent.change(within(dialog).getByLabelText(/^Art/), { target: { value: "external" } });
    fireEvent.change(within(dialog).getByLabelText(/^Adresse/), { target: { value: "Prøvevej 3, 5000 Odense C" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    expect((await screen.findAllByText("Bedsteforældre-test")).length).toBeGreaterThan(0);
    // The address is saved and shown in its own column (migration 0027).
    expect((await screen.findAllByText("Prøvevej 3, 5000 Odense C")).length).toBeGreaterThan(0);
    const [hh] = await archive.db.select<{ id: string; address: string }>("SELECT id, address FROM household WHERE name = 'Bedsteforældre-test'");
    expect(hh!.address).toBe("Prøvevej 3, 5000 Odense C");
    const mormor = await createEntity(ctx, "person", { name: "Mormor-test", household_id: hh!.id });
    expect((await archive.db.select<{ household: number }>("SELECT household FROM person WHERE id = ?", [String(mormor.id)]))[0]!.household).toBe(0);
    cleanup();

    // Payment channels under Konti, chosen on a recurring expense and shown in the Betaling column.
    const acc = await createEntity(ctx, "account", { name: "Kanalkonto" });
    renderAt("/okonomi?tab=accounts");
    await settle("Økonomi");
    const panel = (await screen.findByText("Kanalkonto")).closest("li")!;
    fireEvent.click(within(panel as HTMLElement).getByRole("button", { name: "+ Betalingskanal" }));
    dialog = await screen.findByRole("dialog", { name: "Ny betalingskanal" });
    fireEvent.change(within(dialog).getByLabelText(/^Navn/), { target: { value: "PBS-test" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    await waitFor(async () => expect(await archive.db.select("SELECT name, kind, account_id FROM payment_channel WHERE name = 'PBS-test'")).toEqual([{ name: "PBS-test", kind: "betalingsservice", account_id: String(acc.id) }]));
    const [pbs] = await archive.db.select<{ id: string }>("SELECT id FROM payment_channel WHERE name = 'PBS-test'");
    cleanup();
    await createEntity(ctx, "recurring_expense", { name: "Sort-A el", amount_minor: 90000, period: "month", priority: 5, payment_channel_id: pbs!.id });
    await createEntity(ctx, "recurring_expense", { name: "Sort-B streaming", amount_minor: 12900, period: "month", priority: 1 });
    await createEntity(ctx, "recurring_expense", { name: "Sort-C forsikring", amount_minor: 300000, period: "year", priority: 4 });
    renderAt("/okonomi?tab=recurring");
    await settle("Økonomi");
    fireEvent.change(await screen.findByPlaceholderText("Søg i faste udgifter"), { target: { value: "Sort-" } });
    const names = () => [...document.querySelectorAll('table[aria-label="Faste udgifter"] tbody tr td:first-child')].map((td) => td.textContent?.match(/Sort-[ABC]/)?.[0]).filter(Boolean);
    await waitFor(() => expect(names()).toEqual(["Sort-A", "Sort-B", "Sort-C"]));
    const elRow = screen.getByText("Sort-A el").closest("tr")!;
    expect(elRow.textContent).toContain("PBS-test");
    expect(elRow.textContent).toContain("Kanalkonto");
    const recTable = document.querySelector<HTMLElement>('table[aria-label="Faste udgifter"]')!;
    sortColumn(recTable, "Pr. måned", -1);
    expect(names()).toEqual(["Sort-A", "Sort-C", "Sort-B"]);
    expect(within(recTable).getByRole("button", { name: /^Pr\. måned/ }).closest("th")).toHaveAttribute("aria-sort", "descending");
    sortColumn(recTable, "Pr. måned", 1);
    expect(names()).toEqual(["Sort-B", "Sort-C", "Sort-A"]);
    checkOnly(recTable, "Betaling", ["PBS-test"]);
    expect(names()).toEqual(["Sort-A"]);
    checkOnly(recTable, "Betaling", ["(Tomme)"]);
    checkOnly(recTable, "Prioritet", ["1 – Kan undværes"]);
    expect(names()).toEqual(["Sort-B"]);
    expect(screen.getByText(/I alt pr\. måned for de viste \(1\)/)).toBeInTheDocument();
    cleanup();

    // Pets as buttons on a policy.
    const dog = await createEntity(ctx, "pet", { name: "Fido-test", species: "dog" });
    const pol = await createEntity(ctx, "policy", { kind: "pet", title: "Hundeforsikring-test" });
    renderAt(`/forsikring?id=${String(pol.id)}`);
    await settle("Forsikring");
    fireEvent.click(await within(await screen.findByRole("complementary", { name: "Police" })).findByRole("tab", { name: "Dækning" }));
    const group = await screen.findByRole("group", { name: "Dækkede husdyr" });
    fireEvent.click(within(group).getByRole("button", { name: /Fido-test/ }));
    await waitFor(async () => expect(await archive.db.select("SELECT target_type, target_id FROM policy_coverage WHERE policy_id = ?", [String(pol.id)])).toEqual([{ target_type: "pet", target_id: String(dog.id) }]));
    await waitFor(() => expect(within(group).getByRole("button", { name: /Fido-test/ })).toHaveAttribute("aria-pressed", "true"));
  });
  it("a policy tracks a yearly deductible, caps and sub-items with their own deductible (01.12.2026)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const pol = await createEntity(ctx, "policy", { kind: "health", title: "Tandforsikring-test", annual_deductible_minor: 100000, period_cap_minor: 500000 });
    const other = await createEntity(ctx, "policy", { kind: "travel", title: "Anden police-test" });
    await createEntity(ctx, "policy_section", { policy_id: String(other.id), name: "Fremmed underpunkt" });
    await createEntity(ctx, "claim", { policy_id: String(pol.id), incident_date: "2026-03-01", description: "Fyldning", amount_minor: 70000 });
    renderAt(`/forsikring?id=${String(pol.id)}`);
    await settle("Forsikring");
    const row = (await screen.findByText("Tandforsikring-test", { selector: ".text" })).closest("tr")!;
    expect(row.textContent).toContain("1.000,00 kr. pr. periode");

    fireEvent.click(screen.getByRole("tab", { name: "Selvrisiko og dækning" }));
    const panel = await screen.findByLabelText("Selvrisiko og dækning i perioden");
    expect(panel.textContent).toContain("01.01.2026 – 31.12.2026");
    expect(panel.textContent).toMatch(/700,00 kr\. betalt af 1\.000,00 kr\. · 300,00 kr\. tilbage/);
    const form = screen.getByRole("form", { name: "Nyt underpunkt" });
    fireEvent.change(within(form).getByLabelText(/^Underpunkt/), { target: { value: "Tandrensning-test" } });
    fireEvent.change(within(form).getByLabelText(/^Selvrisiko pr\. skade/), { target: { value: "0" } });
    fireEvent.change(within(form).getByLabelText(/^Tæller med/), { target: { value: "0" } });
    fireEvent.click(within(form).getByRole("button", { name: "Opret" }));
    const list = await screen.findByRole("list", { name: "Underpunkter" });
    await waitFor(() => expect(list.textContent).toContain("Tandrensning-test"));
    expect(list.textContent).toContain("Gratis · uden om samlet selvrisiko");

    fireEvent.click(screen.getByRole("tab", { name: "Skadesager" }));
    const claimForm = await screen.findByRole("form", { name: "Ny skadesag" });
    fireEvent.change(within(claimForm).getByLabelText(/^Skadesdato/), { target: { value: "2026-04-01" } });
    fireEvent.change(within(claimForm).getByLabelText(/^Beskrivelse/), { target: { value: "Rens" } });
    fireEvent.change(within(claimForm).getByLabelText(/^Beløb/), { target: { value: "500" } });
    const section = within(claimForm).getByLabelText(/^Underpunkt/);
    await waitFor(() => expect(within(section).getByRole("option", { name: "Tandrensning-test" })).toBeInTheDocument());
    expect(within(section).queryByRole("option", { name: "Fremmed underpunkt" })).toBeNull();
    const [sec] = await archive.db.select<{ id: string }>("SELECT id FROM policy_section WHERE name = 'Tandrensning-test'");
    fireEvent.change(section, { target: { value: sec!.id } });
    fireEvent.click(within(claimForm).getByRole("button", { name: "Opret" }));
    await screen.findByText(/Selvrisiko 0,00 kr\. · dækket 500,00 kr\. \(beregnet\)/);
    expect(screen.getByText(/Selvrisiko 700,00 kr\. · dækket 0,00 kr\./)).toBeInTheDocument();
    expect(await archive.db.select("SELECT amount_minor, section_id FROM claim WHERE description = 'Rens'")).toEqual([{ amount_minor: 50000, section_id: sec!.id }]);
  });
  it("loans show interest now, paid and left, before or after the interest deduction", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    await createEntity(ctx, "loan", { name: "Rente-boliglån", kind: "mortgage", principal_minor: 100_000_000, balance_minor: 90_000_000, balance_date: "2026-01-01", interest_rate: 4, payment_minor: 600_000, payment_period: "month", start_date: "2024-01-01" });
    renderAt("/okonomi?tab=loans");
    await settle("Økonomi");
    const row = (await screen.findByText("Rente-boliglån")).closest("tr")!;
    expect(row.textContent).toContain("3.000,00 kr.");
    expect(row.textContent).toContain("ca. 44.000,00 kr.");
    const group = screen.getByRole("group", { name: "Renter før eller efter rentefradrag" });
    fireEvent.click(within(group).getByRole("button", { name: "Efter fradrag" }));
    await waitFor(() => expect(row.textContent).toContain("2.010,00 kr."));
    expect(row.textContent).toContain("ca. 29.480,00 kr.");
    const input = screen.getByLabelText("Rentefradragets værdi i procent");
    fireEvent.change(input, { target: { value: "25" } });
    fireEvent.blur(input);
    await waitFor(() => expect(row.textContent).toContain("2.250,00 kr."));
    fireEvent.click(within(group).getByRole("button", { name: "Før fradrag" }));
    await waitFor(() => expect(row.textContent).toContain("3.000,00 kr."));
    try {
      localStorage.removeItem("ppm.loans.afterDeduction");
    } catch {
      // ignore
    }
  });
  it("Økonomi › Pension: a new scheme is saved and counted in the totals, with an old value flagged", async () => {
    renderAt("/okonomi?tab=pension");
    await settle("Økonomi");
    fireEvent.click(await screen.findByRole("button", { name: "Ny pensionsordning" }));
    const dialog = await screen.findByRole("dialog", { name: "Ny pensionsordning" });
    fireEvent.change(within(dialog).getByLabelText(/^Navn/), { target: { value: "Pens-test arbejdsmarked" } });
    fireEvent.change(within(dialog).getByLabelText(/^Depotværdi/), { target: { value: "123.456,00" } });
    fireEvent.change(within(dialog).getByLabelText(/^Værdi pr\./), { target: { value: "2020-01-01" } });
    fireEvent.change(within(dialog).getByLabelText(/^Indbetaling pr\. måned/), { target: { value: "2.500" } });
    fireEvent.change(within(dialog).getByLabelText(/^Forventet udbetaling pr\. måned/), { target: { value: "8.000" } });
    fireEvent.change(within(dialog).getByLabelText(/^Dækning ved død/), { target: { value: "400.000" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    await waitFor(async () =>
      expect(await archive.db.select("SELECT kind, value_minor, contribution_monthly_minor, payout_monthly_minor, death_cover_minor FROM pension WHERE name = 'Pens-test arbejdsmarked'")).toEqual([
        { kind: "labour_market", value_minor: 12_345_600, contribution_monthly_minor: 250_000, payout_monthly_minor: 800_000, death_cover_minor: 40_000_000 },
      ]),
    );
    const totals = await screen.findByRole("region", { name: "Pension i alt" });
    await waitFor(() => expect(totals.textContent).toContain("123.456,00 kr."));
    expect(totals.textContent).toContain("Forventet udbetaling pr. måned");
    const row = (await screen.findAllByText("Pens-test arbejdsmarked")).map((e) => e.closest("tr")).find(Boolean)!;
    expect(within(row).getByText("Arbejdsmarkedspension")).toBeInTheDocument();
    expect(within(row).getByText("Over et år gammel")).toBeInTheDocument();
    expect(row.textContent).toContain("Død 400.000,00 kr.");
    expect(await screen.findByRole("complementary", { name: "Pensionsordning" })).toBeInTheDocument();
  });
  it("Økonomi › Testamente: a new will is saved and shown with where the original is kept and a review status", async () => {
    renderAt("/okonomi?tab=testament");
    await settle("Økonomi");
    fireEvent.click(await screen.findByRole("button", { name: "Nyt testamente" }));
    const dialog = await screen.findByRole("dialog", { name: "Nyt testamente" });
    fireEvent.change(within(dialog).getByLabelText(/^Titel/), { target: { value: "Test-testamente" } });
    fireEvent.change(within(dialog).getByLabelText(/^Form$/), { target: { value: "notarial" } });
    fireEvent.change(within(dialog).getByLabelText(/^Underskrevet/), { target: { value: "2019-04-01" } });
    fireEvent.change(within(dialog).getByLabelText(/^Originalen opbevares/), { target: { value: "Brandboks i kælderen" } });
    fireEvent.change(within(dialog).getByLabelText(/^Gennemgå igen/), { target: { value: "2020-01-01" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    await waitFor(async () =>
      expect(await archive.db.select("SELECT kind, form, registered, storage_location, revoked_date FROM testament WHERE title = 'Test-testamente'")).toEqual([
        { kind: "will", form: "notarial", registered: 0, storage_location: "Brandboks i kælderen", revoked_date: null },
      ]),
    );
    const table = await screen.findByRole("table", { name: "Testamenter" });
    const row = (await within(table).findByText("Test-testamente")).closest("tr")!;
    expect(within(row).getByText("Notartestamente")).toBeInTheDocument();
    expect(within(row).getByText("Brandboks i kælderen")).toBeInTheDocument();
    expect(within(row).getByText("Gennemgå")).toBeInTheDocument();
    const detail = await screen.findByRole("complementary", { name: "Testamente" });
    expect(within(detail).getByRole("tab", { name: "Bilag" })).toBeInTheDocument();
  });
  it("Økonomi › Skat: an årsopgørelse is saved with its result, and a category marked for deduction counts its postings", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const person = await createEntity(ctx, "person", { name: "Skat-test person" });
    const account = await createEntity(ctx, "account", { name: "Skat-test konto" });
    const cat = await createEntity(ctx, "category", { name: "Skat-test fagforening", kind: "expense" });
    await createEntity(ctx, "bank_transaction", { account_id: String(account.id), booking_date: "2026-03-01", text: "Skat-test kontingent", amount_minor: -123_400, category_id: String(cat.id), dedupe_hash: "skat-test-1" });
    renderAt("/okonomi?tab=tax&sub=returns&aar=2026");
    await settle("Økonomi");
    fireEvent.click(await screen.findByRole("button", { name: "Ny årsopgørelse" }));
    const dialog = await screen.findByRole("dialog", { name: "Ny årsopgørelse" });
    await within(dialog).findByRole("option", { name: "Skat-test person" });
    fireEvent.change(within(dialog).getByLabelText(/^Person/), { target: { value: String(person.id) } });
    fireEvent.change(within(dialog).getByLabelText(/^Skat i alt/), { target: { value: "100.000" } });
    fireEvent.change(within(dialog).getByLabelText(/^Betalt foreløbig skat/), { target: { value: "98.500" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    await waitFor(async () =>
      expect(await archive.db.select("SELECT tax_year, kind, total_tax_minor, paid_tax_minor FROM tax_return WHERE person_id = ?", [String(person.id)])).toEqual([
        { tax_year: 2026, kind: "final", total_tax_minor: 10_000_000, paid_tax_minor: 9_850_000 },
      ]),
    );
    const list = await screen.findByRole("table", { name: "Opgørelser 2026" });
    await waitFor(() => expect(within(list).getByText("Skat-test person").closest("tr")!.textContent).toContain("+1.500,00 kr."));

    fireEvent.click(screen.getByRole("tab", { name: "Fradrag" }));
    const select = await screen.findByRole("combobox", { name: "Fradrag for Skat-test fagforening" });
    fireEvent.change(select, { target: { value: "union" } });
    await waitFor(async () => expect(await archive.db.select("SELECT tax_deduction FROM category WHERE id = ?", [String(cat.id)])).toEqual([{ tax_deduction: "union" }]));
    const summary = await screen.findByRole("table", { name: "Fradrag 2026" });
    await waitFor(() => expect(within(summary).getByText("Fagforening").closest("tr")!.textContent).toContain("1.234,00 kr."));
    expect(await screen.findByText("Skat-test kontingent")).toBeInTheDocument();
  });
  it("Events: an invitation is created with the invitation file and persons, answered, and moves to Har været", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const person = await createEntity(ctx, "person", { name: "Event-test Ida" });
    const file = join(mkdtempSync(join(tmpdir(), "ppm-ui-event-")), "invitation.png");
    writeFileSync(file, Buffer.concat([Buffer.from(photoPngBase64, "base64"), Buffer.from("event")]));
    renderAt("/events");
    await settle("Events");
    fireEvent.click(await screen.findByRole("button", { name: "Nyt event" }));
    const dialog = await screen.findByRole("dialog", { name: "Nyt event" });
    fireEvent.change(within(dialog).getByLabelText(/^Titel/), { target: { value: "Event-test konfirmation" } });
    fireEvent.change(within(dialog).getByLabelText(/^Dato/), { target: { value: "2026-12-05" } });
    // The fields follow the kind: a ticket has a booking number, an invitation has a reply date.
    expect(within(dialog).queryByLabelText("Bookingnummer")).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/^Slags/), { target: { value: "ticket" } });
    expect(within(dialog).getByLabelText("Bookingnummer")).toBeInTheDocument();
    expect(within(dialog).queryByLabelText("Svar senest")).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/^Slags/), { target: { value: "invitation" } });
    fireEvent.change(within(dialog).getByLabelText("Svar senest"), { target: { value: "2026-11-20" } });
    fireEvent.click(await within(dialog).findByRole("button", { name: /Event-test Ida/ }));
    picked.files = [file];
    fireEvent.click(within(dialog).getByRole("button", { name: "Tilføj invitation…" }));
    await within(dialog).findByText("invitation.png");
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));

    const detail = await screen.findByRole("complementary", { name: "Event" });
    await waitFor(() => expect(within(detail).getByText("Svarfrist overskredet")).toBeInTheDocument());
    const [e] = await archive.db.select<{ id: string }>("SELECT id FROM event WHERE title = 'Event-test konfirmation'");
    expect(await archive.db.select("SELECT role FROM document_link WHERE target_type = 'event' AND target_id = ?", [e!.id])).toEqual([{ role: "invitation" }]);
    expect(await archive.db.select("SELECT person_id FROM event_person WHERE event_id = ?", [e!.id])).toEqual([{ person_id: String(person.id) }]);
    cleanup();

    renderAt("/");
    await settle("Overblik");
    expect(await screen.findByText("Svar skulle gives 20.11.2026")).toBeInTheDocument();
    cleanup();

    renderAt(`/events?id=${e!.id}`);
    fireEvent.click(await screen.findByRole("button", { name: "Ja, vi kommer" }));
    await waitFor(async () => expect(await archive.db.select("SELECT response, answered_date FROM event WHERE id = ?", [e!.id])).toEqual([{ response: "yes", answered_date: TODAY }]));
    const row = (await screen.findAllByText("Event-test konfirmation")).map((n) => n.closest("tr")).find(Boolean)!;
    await waitFor(() => expect(row.textContent).toContain("Deltager"));
    cleanup();

    await updateEntity(ctx, "event", e!.id, { start_date: "2026-11-21" });
    renderAt("/events");
    expect(await screen.findByText("Intet planlagt.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Har været" }));
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Events" })).getByText("Event-test konfirmation").closest("tr")!.textContent).toContain("Har været til"));
  });
  it("Gavekort: a card is created with a photo and a code, partly spent, used up, and found under Brugt og udløbet", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "ppm-ui-giftcard-")), "gavekort.png");
    writeFileSync(file, Buffer.concat([Buffer.from(photoPngBase64, "base64"), Buffer.from("giftcard")]));
    renderAt("/gaver");
    await settle("Gaver og gavekort");
    fireEvent.click(await screen.findByRole("button", { name: /^(Nyt gavekort|Opret dit første gavekort)$/ }));
    const dialog = await screen.findByRole("dialog", { name: "Nyt gavekort" });
    const field = (name: RegExp, value: string) => fireEvent.change(within(dialog).getByLabelText(name), { target: { value } });
    field(/^Gavekort til/, "Korttest butik");
    field(/^Beløb/, "500");
    field(/^Kode eller kortnummer/, "KORT-123");
    field(/^Udløber/, "2026-12-20");
    field(/^Hvor ligger det helt præcist/, "Korttest pung");
    // Only a received card has a balance.
    expect(within(dialog).getByLabelText(/^Restbeløb/)).toBeInTheDocument();
    field(/^Retning/, "given");
    expect(within(dialog).queryByLabelText(/^Restbeløb/)).toBeNull();
    field(/^Retning/, "received");
    picked.files = [file];
    fireEvent.click(within(dialog).getByRole("button", { name: "Tilføj fotos…" }));
    await within(dialog).findByText("gavekort.png");
    fireEvent.click(within(dialog).getByRole("button", { name: "Gem gavekort" }));

    const detail = await screen.findByRole("complementary", { name: "Gavekort" });
    expect(within(detail).getByText("KORT-123")).toBeInTheDocument();
    expect(await within(detail).findByRole("button", { name: /^Vis foto/ })).toBeInTheDocument();
    const stored = () => archive.db.select("SELECT balance_minor, used_date FROM gift_card WHERE title = 'Korttest butik'");
    fireEvent.change(within(detail).getByLabelText("Brugt beløb"), { target: { value: "120,50" } });
    fireEvent.click(within(detail).getByRole("button", { name: "Træk fra" }));
    await waitFor(async () => expect(await stored()).toEqual([{ balance_minor: 37950, used_date: null }]));
    await waitFor(() => expect(detail.textContent).toContain("tilbage af"));
    cleanup();

    renderAt("/");
    await settle("Overblik");
    const heading = await screen.findByRole("heading", { name: /Gavekort, der snart udløber/ });
    expect(heading.closest(".panel")!.textContent).toContain("Korttest butik · Korttest pung");
    cleanup();

    renderAt("/gaver");
    fireEvent.click(await screen.findByText("Korttest butik"));
    fireEvent.click(await screen.findByRole("button", { name: "Hele kortet er brugt" }));
    await waitFor(async () => expect(await stored()).toEqual([{ balance_minor: 0, used_date: TODAY }]));
    fireEvent.click(screen.getByRole("button", { name: "Brugt og udløbet" }));
    const table = await screen.findByRole("table", { name: "Gavekort" });
    await waitFor(() => expect(within(table).getByText("Korttest butik").closest("tr")!.textContent).toContain("Brugt"));
  });
  it("work orders on components: created from the component row, listed under the item's Arbejdsordrer tab, and named by path", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const printer = await createEntity(ctx, "item", { name: "WO-printer" });
    const hotend = await createEntity(ctx, "item", { name: "WO-hotend", parent_item_id: String(printer.id), component_role: "spare_part" });
    await createEntity(ctx, "work_order", { title: "WO-kalibrering", kind: "service", target_type: "item", target_id: String(printer.id), reported_date: "2026-11-01" });
    renderAt(`/bolig?id=${String(printer.id)}&tab=components`);
    await settle("Bolig og inventar");
    const detail = await screen.findByRole("complementary", { name: "Genstand" });
    fireEvent.click(await within(detail).findByRole("button", { name: "Ny arbejdsordre på WO-hotend" }));
    const dialog = await screen.findByRole("dialog", { name: "Ny arbejdsordre på WO-hotend" });
    fireEvent.change(within(dialog).getByLabelText(/^Titel/), { target: { value: "WO-hotend: skift termistor" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    await waitFor(async () =>
      expect(await archive.db.select("SELECT target_type, target_id FROM work_order WHERE title = 'WO-hotend: skift termistor'")).toEqual([{ target_type: "item", target_id: String(hotend.id) }]),
    );
    fireEvent.click(within(detail).getByRole("tab", { name: "Arbejdsordrer" }));
    const table = await within(detail).findByRole("table", { name: "Arbejdsordrer på genstanden" });
    await waitFor(() => expect(table.textContent).toContain("WO-hotend: skift termistor"));
    expect(table.textContent).toContain("på WO-hotend");
    expect(table.textContent).toContain("WO-kalibrering");
    cleanup();
    renderAt("/arbejdsordrer");
    await settle("Arbejdsordrer");
    const row = (await screen.findByText("WO-hotend: skift termistor")).closest("tr")!;
    expect(row.textContent).toContain("WO-printer › WO-hotend");
  });
  it("work orders: the target (item or component) can be changed on the Oplysninger tab", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const pump = await createEntity(ctx, "item", { name: "Wotarget-varmepumpe" });
    const filter = await createEntity(ctx, "item", { name: "Wotarget-filter", parent_item_id: String(pump.id), component_role: "spare_part" });
    const wo = await createEntity(ctx, "work_order", { title: "Wotarget service", kind: "service", reported_date: "2026-11-01", target_type: "item", target_id: String(pump.id) });
    renderAt(`/arbejdsordrer?id=${String(wo.id)}`);
    await settle("Arbejdsordrer");
    const detail = await screen.findByRole("complementary", { name: "Arbejdsordre" });
    fireEvent.click(within(detail).getByRole("tab", { name: "Oplysninger" }));
    const group = await within(detail).findByRole("group", { name: "Gælder" });
    const save = within(group).getByRole("button", { name: "Gem" });
    expect(save).toBeDisabled();
    const select = within(group).getByLabelText("Genstand");
    await waitFor(() => expect(within(select).getByRole("option", { name: "Wotarget-varmepumpe › Wotarget-filter" })).toBeInTheDocument());
    fireEvent.change(select, { target: { value: String(filter.id) } });
    fireEvent.click(save);
    await waitFor(async () =>
      expect(await archive.db.select("SELECT target_type, target_id FROM work_order WHERE id = ?", [String(wo.id)])).toEqual([{ target_type: "item", target_id: String(filter.id) }]),
    );
    const row = (await screen.findAllByText("Wotarget service"))[0]!.closest("tr")!;
    await waitFor(() => expect(row.textContent).toContain("Wotarget-varmepumpe › Wotarget-filter"));
  });
  it("tasks: a Kategori column shows the target's category and can be filtered from its column menu", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const tv = await createEntity(ctx, "item", { name: "Taskcat-tv", category: "Taskcat-Elektronik" });
    await createTask(ctx, { title: "Taskcat støvsug bag tv", module: "home", target_type: "item", target_id: String(tv.id), firstDueDate: "2027-01-01" });
    await createTask(ctx, { title: "Taskcat uden mål", module: "custom", firstDueDate: "2027-01-02" });
    renderAt("/opgaver");
    await settle("Opgaver");
    const table = await screen.findByRole("table", { name: "Opgaver" });
    const row = (await within(table).findByText("Taskcat støvsug bag tv")).closest("tr")!;
    expect(row.textContent).toContain("Taskcat-Elektronik");
    expect(checklistOf(table, "Kategori")).toContain("Taskcat-Elektronik");
    checkOnly(table, "Kategori", ["Taskcat-Elektronik"]);
    const titles = [...table.querySelectorAll("tbody tr td:first-child")].map((td) => td.textContent);
    expect(titles).toEqual(["Taskcat støvsug bag tv"]);
  });
  it("work orders: sort by clicking the column headers and filter by target, year and price", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const pump = await createEntity(ctx, "item", { name: "Wosort-varmepumpe" });
    const drain = await createEntity(ctx, "item", { name: "Wosort-rottespærre" });
    const wo = (title: string, reported_date: string, status: "registered" | "invoiced", cost_minor: number | null, target_id: string | null) =>
      createEntity(ctx, "work_order", { title, kind: "service", reported_date, status, cost_minor, target_type: target_id ? "item" : null, target_id });
    await wo("Wosort B-service", "2025-11-06", "invoiced", 204_500, String(pump.id));
    await wo("Wosort A-installation", "2023-06-06", "invoiced", 14_692_313, String(pump.id));
    await wo("Wosort C-tilsyn", "2026-05-12", "registered", 100_900, String(drain.id));
    await wo("Wosort D-tagrende", "2025-03-01", "registered", null, null);
    renderAt("/arbejdsordrer");
    await settle("Arbejdsordrer");
    fireEvent.change(screen.getByPlaceholderText(/^Søg/), { target: { value: "Wosort" } });
    const table = await screen.findByRole("table", { name: "Arbejdsordrer" });
    const titles = () => [...table.querySelectorAll("tbody tr td:nth-child(2)")].map((td) => td.textContent?.replace("Wosort ", ""));
    // Newest first by default.
    await waitFor(() => expect(titles()).toEqual(["C-tilsyn", "B-service", "D-tagrende", "A-installation"]));
    sortColumn(table, "Titel", 1);
    expect(titles()).toEqual(["A-installation", "B-service", "C-tilsyn", "D-tagrende"]);
    expect(within(table).getByRole("columnheader", { name: /^Titel/ })).toHaveAttribute("aria-sort", "ascending");
    sortColumn(table, "Titel", -1);
    expect(titles()).toEqual(["D-tagrende", "C-tilsyn", "B-service", "A-installation"]);
    // Price: highest first, no price last.
    sortColumn(table, "Pris", -1);
    expect(titles()).toEqual(["A-installation", "B-service", "C-tilsyn", "D-tagrende"]);
    // Status in workflow order (Registreret before Faktureret).
    sortColumn(table, "Status", 1);
    expect(titles().slice(0, 2).sort()).toEqual(["C-tilsyn", "D-tagrende"]);
    sortColumn(table, "Mål", 1);
    expect(titles()).toEqual(["C-tilsyn", "B-service", "A-installation", "D-tagrende"]);
    // Filters in the column headers, as in Excel: the chosen item, year, price and no target.
    expect(checklistOf(table, "Mål")).toEqual(["Genstand: Wosort-rottespærre", "Genstand: Wosort-varmepumpe", "(Tomme)"]);
    checkOnly(table, "Mål", ["Genstand: Wosort-varmepumpe"]);
    expect(titles().sort()).toEqual(["A-installation", "B-service"]);
    expect(within(table).getByRole("button", { name: /^Mål.*filtreret/ })).toBeInTheDocument();
    // The year list only offers what the other filters leave (2025 and 2023 here).
    expect(checklistOf(table, "Registreret")).toEqual(["2025", "2023"]);
    checkOnly(table, "Registreret", ["2025"]);
    expect(titles()).toEqual(["B-service"]);
    clearColumn(table, "Mål");
    expect(titles().sort()).toEqual(["B-service", "D-tagrende"]);
    fireEvent.click(screen.getByRole("button", { name: "Nulstil filtre" }));
    fireEvent.change(screen.getByPlaceholderText(/^Søg/), { target: { value: "Wosort" } });
    await waitFor(() => expect(titles()).toHaveLength(4));
    checkOnly(table, "Pris", ["(Tomme)"]);
    expect(titles()).toEqual(["D-tagrende"]);
    clearColumn(table, "Pris");
    textFilter(table, "Titel", "TILSYN");
    expect(titles()).toEqual(["C-tilsyn"]);
    checkOnly(table, "Status", []);
    expect(screen.getByText("Ingen arbejdsordrer passer til filtrene.")).toBeInTheDocument();
  });
  it("documents: sort by clicking the column headers and filter every column (category, file type, GDPR, component, links) from its menu", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const dir = mkdtempSync(join(tmpdir(), "ppm-docsort-"));
    const mk = async (name: string, content: string | Buffer, source: "drop" | "ai") => {
      const f = join(dir, name);
      writeFileSync(f, content);
      return (await importDocument(env, archive, ctx, f, { source })).document;
    };
    const small = await mk("Sortdok-a-lille.pdf", "%PDF-1.4 a", "drop");
    await mk("Sortdok-b-stor.pdf", "%PDF-1.4 " + "x".repeat(5000), "ai");
    await mk("Sortdok-c-mellem.png", Buffer.concat([Buffer.from(photoPngBase64, "base64"), Buffer.from("y".repeat(1500))]), "drop");
    const item = await createEntity(ctx, "item", { name: "Sortdok-genstand" });
    const part = await createEntity(ctx, "item", { name: "Sortdok-hotend", parent_item_id: String(item.id) });
    await linkDocument(ctx, { document_id: String(small.id), target_type: "item", target_id: String(part.id), role: "receipt" });
    renderAt("/dokumenter");
    await settle("Dokumenter");
    fireEvent.change(screen.getByPlaceholderText("Søg i titel og tekst"), { target: { value: "Sortdok" } });
    const table = await screen.findByRole("table", { name: "Dokumenter" });
    const titles = () => [...table.querySelectorAll("tbody tr")].map((tr) => tr.textContent?.match(/Sortdok-[abc]/)?.[0]).filter(Boolean);
    await waitFor(() => expect(titles()).toHaveLength(3));
    sortColumn(table, "Størrelse", -1);
    expect(titles()).toEqual(["Sortdok-b", "Sortdok-c", "Sortdok-a"]);
    expect(within(table).getByRole("button", { name: /^Størrelse/ }).closest("th")).toHaveAttribute("aria-sort", "descending");
    sortColumn(table, "Størrelse", 1);
    expect(titles()).toEqual(["Sortdok-a", "Sortdok-c", "Sortdok-b"]);
    sortColumn(table, "Titel", 1);
    expect(titles()).toEqual(["Sortdok-a", "Sortdok-b", "Sortdok-c"]);
    // Links are filtered by kind in the column's checklist, (Tomme) for documents without links.
    expect(checklistOf(table, "Koblinger")).toEqual(["Genstand", "(Tomme)"]);
    checkOnly(table, "Koblinger", ["Genstand"]);
    expect(titles()).toEqual(["Sortdok-a"]);
    checkOnly(table, "Koblinger", ["(Tomme)"]);
    expect(titles()).toEqual(["Sortdok-b", "Sortdok-c"]);
    checkOnly(table, "Kilde", ["AI"]);
    expect(titles()).toEqual(["Sortdok-b"]);
    clearColumn(table, "Kilde");
    // The former dropdowns are columns with the same menu as every other table.
    expect(screen.queryByRole("combobox", { name: "Filtype" })).toBeNull();
    clearColumn(table, "Koblinger");
    checkOnly(table, "Filtype", ["Billeder"]);
    expect(titles()).toEqual(["Sortdok-c"]);
    expect(screen.getByText(/^1 af \d+ dokumenter$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Nulstil filtre" }));
    fireEvent.change(screen.getByPlaceholderText("Søg i titel og tekst"), { target: { value: "Sortdok" } });
    await waitFor(() => expect(titles()).toHaveLength(3));
    checkOnly(table, "Kategori", ["Kvittering"]);
    expect(titles()).toEqual(["Sortdok-a"]);
    clearColumn(table, "Kategori");
    // A document on a component shows the component in its own column.
    expect(checklistOf(table, "Komponent")).toEqual(["Sortdok-hotend", "(Tomme)"]);
    checkOnly(table, "Komponent", ["Sortdok-hotend"]);
    expect(titles()).toEqual(["Sortdok-a"]);
    textFilter(table, "Titel", "ingen-titel-som-denne");
    expect(titles()).toEqual([]);
    expect(screen.getByText("Ingen dokumenter passer til filtrene.")).toBeInTheDocument();
  });
  it("documents: show the archive name with GDPR marking, filter on it and find a document by its number", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const dir = mkdtempSync(join(tmpdir(), "ppm-docname-"));
    const f = join(dir, "Navnedok kvittering.pdf");
    writeFileSync(f, "%PDF-1.4 navnedok");
    const doc = (await importDocument(env, archive, ctx, f, { source: "drop" })).document;
    const item = await createEntity(ctx, "item", { name: "Navnedok sofa" });
    await linkDocument(ctx, { document_id: String(doc.id), target_type: "item", target_id: String(item.id), role: "receipt" });
    const g = join(dir, "Navnedok epikrise.pdf");
    writeFileSync(g, "%PDF-1.4 navnedok helbred");
    const health = (await importDocument(env, archive, ctx, g, { source: "drop" })).document;
    const person = await createEntity(ctx, "person", { name: "Navnedok person" });
    const visit = await createEntity(ctx, "health_visit", { person_id: String(person.id), visit_date: "2026-11-01", kind: "gp" });
    await linkDocument(ctx, { document_id: String(health.id), target_type: "health_visit", target_id: String(visit.id), role: "letter" });
    const no = `D${String(doc.doc_no).padStart(5, "0")}`;
    renderAt("/dokumenter");
    await settle("Dokumenter");
    const table = await screen.findByRole("table", { name: "Dokumenter" });
    fireEvent.change(screen.getByPlaceholderText("Søg i titel og tekst"), { target: { value: no } });
    await waitFor(() => expect(within(table).getByText(new RegExp(`_${no}_Inventar-Kvittering_Navnedok-sofa\\.pdf$`))).toBeInTheDocument());
    fireEvent.change(screen.getByPlaceholderText("Søg i titel og tekst"), { target: { value: "Navnedok" } });
    await waitFor(() => expect(within(table).getByText(/-F_Helbred-Brev\.pdf$/)).toBeInTheDocument());
    expect(within(table).getByText("GDPR -F")).toBeInTheDocument();
    checkOnly(table, "GDPR", ["Følsomme oplysninger (-F)"]);
    expect(within(table).queryByText(/Navnedok-sofa/)).toBeNull();
    expect(within(table).getByText(/-F_Helbred-Brev\.pdf$/)).toBeInTheDocument();
  });
  it("posteringer: category choices follow the sign, a type column, and sorting and filters on the columns", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const acc = await createEntity(ctx, "account", { name: "Typekonto" });
    const exp = await createEntity(ctx, "category", { name: "Tx-udgiftskat", kind: "expense" });
    const inc = await createEntity(ctx, "category", { name: "Tx-indtægtskat", kind: "income" });
    const today = env.clock.today();
    let n = 0;
    const tx = (text: string, amount: number, category_id?: string) =>
      createEntity(ctx, "bank_transaction", { account_id: String(acc.id), booking_date: addDays(today, -n), text, amount_minor: amount, category_id: category_id ?? null, dedupe_hash: `txt${n++}` });
    await tx("Txtest løn", 2_500_000, String(inc.id));
    await tx("Txtest supermarked", -45_000);
    await tx("Txtest refusion", 12_000);
    await tx("Txtest husleje", -800_000, String(exp.id));
    renderAt("/okonomi?tab=tx");
    await settle("Økonomi");
    await searchTransactions("Txtest");
    const table = await screen.findByRole("table", { name: "Posteringer" });
    // Column 1 is the checkbox for choosing rows, column 2 the date.
    const texts = () => [...table.querySelectorAll("tbody tr td:nth-child(3)")].map((td) => td.textContent?.replace("Txtest ", ""));
    await waitFor(() => expect(texts()).toHaveLength(4));
    // Money out offers expense categories first, money in income categories first.
    // A row's dropdowns hold every choice only once they are used (wish 13.12.2026).
    const opened = (label: string) => {
      const el = screen.getByLabelText(`Kategori for ${label}`) as HTMLSelectElement;
      fireEvent.focus(el);
      return el;
    };
    const groups = (label: string) => [...opened(label).querySelectorAll("optgroup")].map((g) => g.label);
    expect(groups("Txtest supermarked")[0]).toBe("Udgifter");
    expect(groups("Txtest refusion")[0]).toBe("Indtægter");
    const firstGroup = opened("Txtest supermarked").querySelector("optgroup")!;
    expect([...firstGroup.querySelectorAll("option")].map((o) => o.textContent)).toContain("Tx-udgiftskat");
    expect([...firstGroup.querySelectorAll("option")].map((o) => o.textContent)).not.toContain("Tx-indtægtskat");
    // The type column: the category's kind, or the sign without a category.
    const typeOf = (t: string) => screen.getByText(`Txtest ${t}`).closest("tr")!.querySelector(".tx-type")!.textContent;
    expect([typeOf("løn"), typeOf("supermarked"), typeOf("refusion"), typeOf("husleje")]).toEqual(["Indtægt", "Udgift", "Indtægt", "Udgift"]);
    sortColumn(table, "Beløb", -1);
    expect(texts()).toEqual(["løn", "refusion", "supermarked", "husleje"]);
    sortColumn(table, "Beløb", 1);
    expect(texts()).toEqual(["husleje", "supermarked", "refusion", "løn"]);
    checkOnly(table, "Type", ["Udgift"]);
    expect(texts()).toEqual(["husleje", "supermarked"]);
    checkOnly(table, "Kategori", ["(Tomme)"]);
    expect(texts()).toEqual(["supermarked"]);
    fireEvent.click(screen.getByRole("button", { name: "Nulstil filtre" }));
    expect(texts()).toHaveLength(4);
  });
  it("defects on components: registered from the component row, listed under the item's Fejl og mangler tab, and a work order is created from the defect", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const washer = await createEntity(ctx, "item", { name: "FM-vaskemaskine", complaint_until: "2099-01-01" });
    const pump = await createEntity(ctx, "item", { name: "FM-pumpe", parent_item_id: String(washer.id), component_role: "part" });
    await createEntity(ctx, "defect", { item_id: String(washer.id), title: "FM-ridse", severity: "cosmetic", found_date: "2026-10-01", status: "resolved" });
    renderAt(`/bolig?id=${String(washer.id)}&tab=components`);
    await settle("Bolig og inventar");
    const detail = await screen.findByRole("complementary", { name: "Genstand" });
    fireEvent.click(await within(detail).findByRole("button", { name: "Ny fejl eller mangel på FM-pumpe" }));
    const dialog = await screen.findByRole("dialog", { name: "Ny fejl eller mangel på FM-pumpe" });
    fireEvent.change(within(dialog).getByLabelText(/^Fejl eller mangel/), { target: { value: "FM-pumpen larmer" } });
    fireEvent.change(within(dialog).getByLabelText(/^Alvor/), { target: { value: "major" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    await waitFor(async () =>
      expect(await archive.db.select("SELECT item_id, severity, status FROM defect WHERE title = 'FM-pumpen larmer'")).toEqual([
        { item_id: String(pump.id), severity: "major", status: "open" },
      ]),
    );
    expect(await within(detail).findByText("1 åben fejl")).toBeInTheDocument();
    fireEvent.click(within(detail).getByRole("tab", { name: "Fejl og mangler" }));
    const table = await within(detail).findByRole("table", { name: "Fejl og mangler på genstanden" });
    await waitFor(() => expect(table.textContent).toContain("FM-pumpen larmer"));
    expect(table.textContent).toContain("på FM-vaskemaskine › FM-pumpe");
    expect(table.textContent).toContain("Væsentlig");
    expect(table.textContent).not.toContain("FM-ridse");
    fireEvent.click(within(detail).getByLabelText(/Vis lukkede/));
    await waitFor(() => expect(table.textContent).toContain("FM-ridse"));
    expect(table.textContent).toContain("Inden for reklamationsretten");
    fireEvent.click(within(table).getByRole("button", { name: "Opret arbejdsordre for FM-pumpen larmer" }));
    await waitFor(async () =>
      expect(
        await archive.db.select("SELECT d.status, w.title, w.target_id FROM defect d JOIN work_order w ON w.id = d.work_order_id WHERE d.title = 'FM-pumpen larmer'"),
      ).toEqual([{ status: "in_progress", title: "Udbedring: FM-pumpen larmer", target_id: String(pump.id) }]),
    );
    await waitFor(() => expect(table.textContent).toContain("Under udbedring"));
    expect(within(table).getByRole("link", { name: "Udbedring: FM-pumpen larmer" })).toBeInTheDocument();
  });
  it("posteringer: the Note column is a multiline field in the row, saved on leaving it and found by search (09.12.2026)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const acc = await createEntity(ctx, "account", { name: "Notekonto" });
    const tx = await createEntity(ctx, "bank_transaction", { account_id: String(acc.id), booking_date: env.clock.today(), text: "Notetest byggemarked", amount_minor: -89_500, dedupe_hash: "notetest1" });
    renderAt("/okonomi?tab=tx");
    await settle("Økonomi");
    const table = await screen.findByRole("table", { name: "Posteringer" });
    expect(within(table).getByRole("button", { name: "Note" })).toBeInTheDocument();
    // The old "Kobl" and "Note" links are gone.
    expect(within(table).queryByRole("button", { name: "Kobl" })).toBeNull();
    const note = (await within(table).findByLabelText("Note for Notetest byggemarked")) as HTMLTextAreaElement;
    expect(note.tagName).toBe("TEXTAREA");
    fireEvent.change(note, { target: { value: "Maling til carporten\nog til skuret" } });
    fireEvent.blur(note);
    await waitFor(async () => {
      const [row] = await archive.db.select<{ note: string | null }>("SELECT note FROM bank_transaction WHERE id = ?", [String(tx.id)]);
      expect(row!.note).toBe("Maling til carporten\nog til skuret");
    });
    await searchTransactions("carporten");
    await waitFor(() => expect(screen.getByText("Notetest byggemarked")).toBeInTheDocument());
    const again = within(screen.getByRole("table", { name: "Posteringer" })).getByLabelText("Note for Notetest byggemarked");
    expect(again).toHaveValue("Maling til carporten\nog til skuret");
    fireEvent.change(again, { target: { value: "  " } });
    fireEvent.blur(again);
    await waitFor(async () => {
      const [after] = await archive.db.select<{ note: string | null }>("SELECT note FROM bank_transaction WHERE id = ?", [String(tx.id)]);
      expect(after!.note).toBeNull();
    });
  });
  it("posteringer: account column, Personer as a multiselect and Komponent as a dropdown (09.12.2026)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const acc = await createEntity(ctx, "account", { name: "Pkonto Fælles" });
    const hh = await createEntity(ctx, "household", { name: "Ptest-hjemmet" });
    const kalle = await createEntity(ctx, "person", { name: "Ptest Kalle", household_id: String(hh.id) });
    const lise = await createEntity(ctx, "person", { name: "Ptest Lise", household_id: String(hh.id) });
    const printer = await createEntity(ctx, "item", { name: "Ptest-printer" });
    const hotend = await createEntity(ctx, "item", { name: "Dyse", parent_item_id: String(printer.id), component_role: "part" });
    const car = await createEntity(ctx, "vehicle", { name: "Ptest-bil" });
    const today = env.clock.today();
    const t1 = await createEntity(ctx, "bank_transaction", { account_id: String(acc.id), booking_date: today, text: "Ptest tøj til børnene", amount_minor: -40_000, dedupe_hash: "ptest1" });
    const t2 = await createEntity(ctx, "bank_transaction", { account_id: String(acc.id), booking_date: today, text: "Ptest husleje", amount_minor: -900_000, dedupe_hash: "ptest2" });
    renderAt("/okonomi?tab=tx");
    await settle("Økonomi");
    const table = await screen.findByRole("table", { name: "Posteringer" });
    expect(within(table).getByRole("button", { name: "Konto" })).toBeInTheDocument();
    expect(within(table).getAllByText("Pkonto Fælles").length).toBe(2);
    // The person filter and "Kun uden kategori" are gone: the column filters do the same.
    expect(screen.queryByText("Alle personer")).toBeNull();
    expect(screen.queryByLabelText(/Kun uden kategori/)).toBeNull();

    // Persons: two persons on the clothes (saved when the list closes), the household on the rent.
    fireEvent.click(await within(table).findByLabelText("Personer for Ptest tøj til børnene"));
    let pop = await screen.findByRole("group", { name: "Vælg personer for Ptest tøj til børnene" });
    fireEvent.click(within(pop).getByLabelText("Ptest Kalle"));
    fireEvent.click(within(pop).getByLabelText("Ptest Lise"));
    fireEvent.click(within(pop).getByRole("button", { name: "Færdig" }));
    await waitFor(async () =>
      expect((await archive.db.select<{ person_id: string }>("SELECT person_id FROM transaction_person WHERE transaction_id = ? ORDER BY person_id", [String(t1.id)])).map((r) => r.person_id)).toEqual(
        [String(kalle.id), String(lise.id)].sort(),
      ),
    );
    await waitFor(() => expect(within(table).getByLabelText("Personer for Ptest tøj til børnene").textContent).toBe("Ptest KallePtest Lise"));
    fireEvent.click(within(table).getByLabelText("Personer for Ptest husleje"));
    pop = await screen.findByRole("group", { name: "Vælg personer for Ptest husleje" });
    fireEvent.click(within(pop).getByLabelText("Husstand: Ptest-hjemmet"));
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(within(table).getByLabelText("Personer for Ptest husleje").textContent).toBe("Ptest-hjemmet"));
    const [rent] = await archive.db.select<{ household_id: string | null }>("SELECT household_id FROM bank_transaction WHERE id = ?", [String(t2.id)]);
    expect(rent!.household_id).toBe(String(hh.id));

    // Component: a dropdown with items, components and cars.
    const picker = (await within(table).findByLabelText("Komponent for Ptest tøj til børnene")) as HTMLSelectElement;
    expect(picker.tagName).toBe("SELECT");
    fireEvent.focus(picker);
    await waitFor(() => expect(within(picker).getByRole("option", { name: "Ptest-printer › Dyse" })).toBeInTheDocument());
    fireEvent.change(picker, { target: { value: `item:${String(hotend.id)}` } });
    await waitFor(async () =>
      expect(await archive.db.select("SELECT target_type, target_id FROM transaction_link WHERE transaction_id = ?", [String(t1.id)])).toEqual([{ target_type: "item", target_id: String(hotend.id) }]),
    );
    await waitFor(() => expect(within(table).getByLabelText<HTMLSelectElement>("Komponent for Ptest tøj til børnene").value).toBe(`item:${String(hotend.id)}`));
    // A car is a component too: the cost is booked on it and shows as "Bil: …".
    await waitFor(() => expect(within(picker).getByRole("option", { name: "Bil: Ptest-bil" })).toBeInTheDocument());
    fireEvent.change(within(table).getByLabelText("Komponent for Ptest tøj til børnene"), { target: { value: `vehicle:${String(car.id)}` } });
    await waitFor(async () =>
      expect(await archive.db.select("SELECT target_type, target_id FROM transaction_link WHERE transaction_id = ?", [String(t1.id)])).toEqual([{ target_type: "vehicle", target_id: String(car.id) }]),
    );
  });
  it("posteringer: one Debitor/Kreditor column with a dropdown of companies and persons (09.12.2026)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const acc = await createEntity(ctx, "account", { name: "Dkonto" });
    const shop = await createEntity(ctx, "contact", { name: "Dtest Byggemarked", kind: "shop" });
    const me = await createEntity(ctx, "person", { name: "Dtest Mig" });
    const tx = await createEntity(ctx, "bank_transaction", { account_id: String(acc.id), booking_date: env.clock.today(), text: "Dtest maling", amount_minor: -25_000, dedupe_hash: "dtest1" });
    const pay = await createEntity(ctx, "bank_transaction", {
      account_id: String(acc.id),
      booking_date: env.clock.today(),
      text: "Dtest løn",
      amount_minor: 2_500_000,
      dedupe_hash: "dtest2",
      debtor_person_id: String(me.id),
    });
    renderAt("/okonomi?tab=tx");
    await settle("Økonomi");
    const table = await screen.findByRole("table", { name: "Posteringer" });
    expect(within(table).getByRole("button", { name: "Debitor/Kreditor" })).toBeInTheDocument();
    expect(within(table).queryByRole("button", { name: "Debitor" })).toBeNull();
    expect(within(table).queryByRole("button", { name: "Kreditor" })).toBeNull();
    // An older debtor is still shown in the one column.
    await waitFor(() => expect(within(table).getByLabelText<HTMLSelectElement>("Debitor/Kreditor for Dtest løn").value).toBe(`person:${String(me.id)}`));

    const select = (await within(table).findByLabelText("Debitor/Kreditor for Dtest maling")) as HTMLSelectElement;
    fireEvent.focus(select);
    expect(within(select).getByRole("group", { name: "Virksomheder" })).toBeInTheDocument();
    expect(within(select).getByRole("group", { name: "Personer" })).toBeInTheDocument();
    fireEvent.change(select, { target: { value: `contact:${String(shop.id)}` } });
    await waitFor(async () => {
      const [row] = await archive.db.select<Record<string, unknown>>(
        "SELECT debtor_contact_id, debtor_person_id, creditor_contact_id, creditor_person_id FROM bank_transaction WHERE id = ?",
        [String(tx.id)],
      );
      expect(row).toEqual({ debtor_contact_id: null, debtor_person_id: null, creditor_contact_id: String(shop.id), creditor_person_id: null });
    });
    fireEvent.change(within(table).getByLabelText("Debitor/Kreditor for Dtest løn"), { target: { value: "" } });
    await waitFor(async () => {
      const [row] = await archive.db.select<Record<string, unknown>>("SELECT debtor_person_id, creditor_person_id FROM bank_transaction WHERE id = ?", [String(pay.id)]);
      expect(row).toEqual({ debtor_person_id: null, creditor_person_id: null });
    });
  });
  it("posteringer: Debitor/Kreditor, Personer and Komponent ask for one or all when several rows are chosen (09.12.2026)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const acc = await createEntity(ctx, "account", { name: "Askkonto" });
    const shop = await createEntity(ctx, "contact", { name: "Ask Butik", kind: "shop" });
    const anna = await createEntity(ctx, "person", { name: "Ask Anna" });
    const lamp = await createEntity(ctx, "item", { name: "Ask-lampe" });
    const ids: string[] = [];
    for (const i of [1, 2, 3])
      ids.push(String((await createEntity(ctx, "bank_transaction", { account_id: String(acc.id), booking_date: env.clock.today(), text: `Ask-tx ${i}`, amount_minor: -1000 * i, dedupe_hash: `asktx${i}` })).id));
    renderAt("/okonomi?tab=tx");
    await settle("Økonomi");
    await searchTransactions("Ask-tx");
    fireEvent.click(await screen.findByRole("checkbox", { name: "Vælg Ask-tx 1" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Vælg Ask-tx 2" }));
    const table = screen.getByRole("table", { name: "Posteringer" });

    // Debitor/Kreditor: "Alle 2 valgte".
    const counter = within(table).getByLabelText("Debitor/Kreditor for Ask-tx 1");
    fireEvent.focus(counter);
    await waitFor(() => expect(within(counter).getByRole("option", { name: "Ask Butik" })).toBeInTheDocument());
    fireEvent.change(counter, { target: { value: `contact:${String(shop.id)}` } });
    let dialog = await screen.findByRole("dialog", { name: "Skift debitor/kreditor" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Alle 2 valgte" }));
    await waitFor(async () =>
      expect((await archive.db.select<{ c: string | null }>("SELECT creditor_contact_id AS c FROM bank_transaction WHERE id IN (?, ?, ?) ORDER BY text", ids)).map((r) => r.c)).toEqual([
        String(shop.id),
        String(shop.id),
        null,
      ]),
    );

    // Komponent: "Kun denne postering".
    const item = within(table).getByLabelText("Komponent for Ask-tx 2");
    fireEvent.focus(item);
    await waitFor(() => expect(within(item).getByRole("option", { name: "Ask-lampe" })).toBeInTheDocument());
    fireEvent.change(item, { target: { value: `item:${String(lamp.id)}` } });
    dialog = await screen.findByRole("dialog", { name: "Skift komponent" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kun denne postering" }));
    await waitFor(async () => expect(await archive.db.select("SELECT transaction_id FROM transaction_link WHERE target_id = ?", [String(lamp.id)])).toEqual([{ transaction_id: ids[1] }]));

    // Personer: the question comes once, when the list closes.
    fireEvent.click(within(table).getByLabelText("Personer for Ask-tx 1"));
    const pop = await screen.findByRole("group", { name: "Vælg personer for Ask-tx 1" });
    fireEvent.click(within(pop).getByLabelText("Ask Anna"));
    expect(screen.queryByRole("dialog", { name: "Skift personer" })).toBeNull();
    fireEvent.click(within(pop).getByRole("button", { name: "Færdig" }));
    dialog = await screen.findByRole("dialog", { name: "Skift personer" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Alle 2 valgte" }));
    await waitFor(async () =>
      expect((await archive.db.select<{ transaction_id: string }>("SELECT transaction_id FROM transaction_person WHERE person_id = ?", [String(anna.id)])).map((r) => r.transaction_id).sort()).toEqual(
        [ids[0], ids[1]].sort(),
      ),
    );
  });
  it("posteringer: a transaction can be created by hand (09.12.2026)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const acc = await createEntity(ctx, "account", { name: "Manuelkonto" });
    renderAt("/okonomi?tab=tx");
    await settle("Økonomi");
    fireEvent.click(await screen.findByRole("button", { name: /Ny postering/ }));
    const dialog = await screen.findByRole("dialog", { name: "Ny postering" });
    const create = within(dialog).getByRole("button", { name: "Opret" });
    expect(create).toBeDisabled();
    const account = within(dialog).getByLabelText("Konto");
    await waitFor(() => expect(within(account).getByRole("option", { name: "Manuelkonto" })).toBeInTheDocument());
    fireEvent.change(account, { target: { value: String(acc.id) } });
    fireEvent.change(within(dialog).getByLabelText("Tekst"), { target: { value: "Manuel kontant loppemarked" } });
    fireEvent.change(within(dialog).getByLabelText(/Beløb/), { target: { value: "abc" } });
    expect(within(dialog).getByText(/Skriv et beløb som fx/)).toBeInTheDocument();
    expect(create).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/Beløb/), { target: { value: "-249,95" } });
    fireEvent.click(create);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Ny postering" })).toBeNull());
    expect(await within(screen.getByRole("table", { name: "Posteringer" })).findByText("Manuel kontant loppemarked")).toBeInTheDocument();
    const [row] = await archive.db.select<Record<string, unknown>>("SELECT account_id, amount_minor, import_batch_id FROM bank_transaction WHERE text = 'Manuel kontant loppemarked'");
    expect(row).toEqual({ account_id: String(acc.id), amount_minor: -24_995, import_batch_id: null });
  });
  it("Lister → Virksomheder: address and CVR; a person is linked to several companies (migration 0026)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    await createEntity(ctx, "contact", { name: "Vtest Firma A", kind: "other", cvr: "11223344", address: "Testgade 2" });
    await createEntity(ctx, "contact", { name: "Vtest Firma B", kind: "other" });
    const person = await createEntity(ctx, "person", { name: "Vtest Person" });
    renderAt("/lister?liste=person");
    await settle("Lister");
    fireEvent.click(await screen.findByText("Vtest Person", { selector: "td, td span.text" }));
    const detail = await screen.findByRole("complementary", { name: "Vtest Person" });
    const add = (await within(detail).findByLabelText("Tilføj virksomheder")) as HTMLSelectElement;
    const optionId = (name: string) => [...add.options].find((o) => o.text === name)!.value;
    fireEvent.change(add, { target: { value: optionId("Vtest Firma A") } });
    fireEvent.change(within(detail).getByLabelText("Tilføj virksomheder"), { target: { value: optionId("Vtest Firma B") } });
    fireEvent.click(within(detail).getByRole("button", { name: /^Gem/ }));
    await waitFor(async () =>
      expect((await archive.db.select("SELECT contact_id FROM person_company WHERE person_id = ?", [String(person.id)])).length).toBe(2),
    );
    const personRow = (await screen.findByText("Vtest Firma A, Vtest Firma B", { selector: "td" })).closest("tr")!;
    expect(within(personRow).getByText("Vtest Person")).toBeInTheDocument();
    cleanup();

    renderAt("/lister?liste=contact");
    await settle("Lister");
    const row = (await screen.findByText("Vtest Firma A", { selector: "td .text" })).closest("tr")!;
    expect(within(row).getByText("11223344")).toBeInTheDocument();
    expect(within(row).getByText("Testgade 2")).toBeInTheDocument();
    expect(within(row).getByText("Vtest Person")).toBeInTheDocument();
    fireEvent.click(within(row).getByText("Vtest Firma A"));
    const detail2 = await screen.findByRole("complementary", { name: "Vtest Firma A" });
    expect(within(detail2).getByLabelText("CVR-nummer")).toHaveValue("11223344");
  });
  it("recurring expense: several persons can be chosen in the dialog; the list filters by person", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const a = await createEntity(ctx, "person", { name: "Udgift Person A" });
    const b = await createEntity(ctx, "person", { name: "Udgift Person B" });
    renderAt("/okonomi?tab=recurring");
    await settle("Økonomi");
    fireEvent.click(await screen.findByRole("button", { name: "Ny fast udgift" }));
    const dialog = await screen.findByRole("dialog", { name: "Ny fast udgift" });
    fireEvent.change(within(dialog).getByLabelText(/^Navn/), {
      target: { value: "Familie-streaming" },
    });
    fireEvent.change(within(dialog).getByLabelText(/^Beløb \*/), { target: { value: "129" } });
    const group = await within(dialog).findByRole("group", {
      name: "Personer, udgiften hører til",
    });
    fireEvent.click(within(group).getByRole("button", { name: /Udgift Person A/ }));
    fireEvent.click(within(group).getByRole("button", { name: /Udgift Person B/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Ny fast udgift" })).toBeNull(),
    );
    const [rec] = await archive.db.select<{ id: string }>(
      "SELECT id FROM recurring_expense WHERE name = 'Familie-streaming'",
    );
    expect(
      (await personLinks(archive.db, "recurring_expense"))
        .get(rec!.id)
        ?.map((p) => p.id)
        .sort(),
    ).toEqual([String(a.id), String(b.id)].sort());
    const row = (await screen.findByText("Familie-streaming")).closest("tr")!;
    expect(row.textContent).toContain("Udgift Person A, Udgift Person B");
  });

  it("Indstillinger → Mobil (iPhone): QR codes for certificate and app, a pairing code, and paired phones that can be removed", async () => {
    picked.mobile = {
      ready: true,
      addresses: ["192.168.1.20"],
      httpsPort: 4730,
      httpPort: 4731,
      caFingerprint: "AA:BB",
    };
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const { code } = await createPairingCode(ctx);
    await redeemPairingCode(ctx, code, "Annas iPhone");
    // The old anchor still opens the tab with the mobile panel.
    const { container } = renderAt("/indstillinger#mobil");
    await settle("Indstillinger");
    expect(
      await screen.findByRole("img", { name: /certifikat: http:\/\/192\.168\.1\.20:4731\// }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: /QR-kode til PPM: https:\/\/192\.168\.1\.20:4730\// }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Parr en telefon" }));
    const shown = await screen.findByLabelText(/^Parringskode /);
    expect(shown.textContent).toMatch(/^[A-Z2-9]{3} [A-Z2-9]{3}$/);
    expect(await screen.findByText("Annas iPhone")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Mobiladgang er slået til/ })).toBeInTheDocument();
    checkButtons(container, "Mobil");
    fireEvent.click(
      within(screen.getByText("Annas iPhone").closest("li")!).getByRole("button", {
        name: "Fjern",
      }),
    );
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Fjern Annas iPhone?" })).getByRole("button", { name: "Fjern" }));
    await waitFor(() => expect(screen.queryByText("Annas iPhone")).toBeNull());
    picked.mobile = null;
  });
  it("gifts: a gift to a person outside the household is registered, listed and summed; outside persons are not offered as owners", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const friend = await createOutsidePerson(ctx, "Gavetest Ven", "ven");
    await createGift(ctx, {
      person_id: String(friend.id),
      title: "Gavetest-bog",
      occasion: "Jul",
      gift_date: "2026-12-24",
      amount_minor: 19900,
    });
    renderAt("/gaver?tab=gifts");
    await settle("Gaver og gavekort");
    const row = (await screen.findByText("Gavetest-bog")).closest("tr")!;
    expect(within(row).getByText(/Gavetest Ven/)).toBeTruthy();
    expect(within(row).getByText("Jul")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Pr. person/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ny gave" }));
    const dialog = await screen.findByRole("dialog", { name: "Ny gave" });
    const who = within(dialog).getByLabelText(/^Person/) as HTMLSelectElement;
    await waitFor(() =>
      expect([...who.options].map((o) => o.textContent)).toContain("Gavetest Ven"),
    );
    fireEvent.change(who, { target: { value: String(friend.id) } });
    fireEvent.change(within(dialog).getByLabelText(/^Gave/), { target: { value: "Gavetest-vin" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Gem gave" }));
    await waitFor(async () =>
      expect(
        await archive.db.select("SELECT direction, title FROM gift WHERE title = 'Gavetest-vin'"),
      ).toEqual([{ direction: "given", title: "Gavetest-vin" }]),
    );
    cleanup();
    // The owner picker on an item only offers the household.
    const bike = await createEntity(ctx, "item", { name: "Gavetest-cykel" });
    renderAt(`/bolig?id=${String(bike.id)}`);
    await settle("Bolig og inventar");
    const detail = await screen.findByRole("complementary", { name: "Genstand" });
    const group = await within(detail).findByRole("group", { name: "Personer" });
    expect(within(group).queryByRole("button", { name: /Gavetest Ven/ })).toBeNull();
  });
  it("errors: a failed load and an unhandled failed save show an error toast instead of an empty page (review D1)", async () => {
    renderAt("/bolig");
    await settle("Bolig og inventar");
    await lastQueryClient
      .fetchQuery({
        queryKey: ["d1-test"],
        queryFn: () => Promise.reject(new Error("Databasen er låst")),
      })
      .catch(() => undefined);
    expect(await screen.findByText("Kunne ikke hente data: Databasen er låst")).toBeTruthy();
    // A failed list on the page leaves a banner (not only a toast that disappears).
    const items = lastQueryClient.getQueryCache().find({ queryKey: ["item", "list"] })!;
    items.setState({ status: "error", error: new Error("x"), data: undefined });
    const banner = (await screen.findByText(/Noget kunne ikke hentes/)).closest<HTMLElement>(".load-error")!;
    // The table itself says what failed instead of showing an empty list (review 13).
    expect(await screen.findByText(/Genstandene kunne ikke hentes/)).toBeTruthy();
    fireEvent.click(within(banner).getByRole("button", { name: "Prøv igen" }));
    await waitFor(() => expect(screen.queryByText(/Noget kunne ikke hentes/)).toBeNull());
    const m = lastQueryClient
      .getMutationCache()
      .build(lastQueryClient, { mutationFn: () => Promise.reject(new Error("Disken er fuld")) });
    await m.execute(undefined).catch(() => undefined);
    expect(await screen.findByText("Kunne ikke gemme: Disken er fuld")).toBeTruthy();
    // A mutation with its own onError is not reported twice.
    const own = lastQueryClient
      .getMutationCache()
      .build(lastQueryClient, {
        mutationFn: () => Promise.reject(new Error("Egen fejl")),
        onError: () => undefined,
      });
    await own.execute(undefined).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/Egen fejl/)).toBeNull();
  });
  it("documents open in their default program and show in Stifinder, from Dokumenter and from Bilag", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const item = await createEntity(ctx, "item", { name: "Aabn-lampe" });
    const tmp = join(mkdtempSync(join(tmpdir(), "ppm-open-")), "aabn-kvittering.pdf");
    writeFileSync(tmp, "%PDF-1.4 aabn");
    const { document } = await importDocument(env, archive, ctx, tmp, { source: "drop" });
    await linkDocument(ctx, { document_id: String(document.id), target_type: "item", target_id: String(item.id), role: "receipt" });
    const file = archive.path(documentRelPath(String(document.sha256), "pdf"));
    const last = (cmd: string) => picked.args.filter((a) => a.cmd === cmd).at(-1)?.args;

    renderAt(`/dokumenter?id=${String(document.id)}`);
    await settle("Dokumenter");
    const aside = await screen.findByRole("complementary", { name: "Dokument" });
    fireEvent.click(within(aside).getByRole("button", { name: "Åbn originalt dokument" }));
    await waitFor(() => expect(last("open_file")).toEqual({ path: file }));
    fireEvent.click(within(aside).getByRole("button", { name: "Vis i Stifinder" }));
    await waitFor(() => expect(last("reveal_file")).toEqual({ path: file }));
    cleanup();

    picked.args.length = 0;
    renderAt(`/bolig?id=${String(item.id)}`);
    await settle("Bolig og inventar");
    const detail = await screen.findByRole("complementary", { name: "Genstand" });
    fireEvent.click(within(detail).getByRole("tab", { name: "Bilag" }));
    fireEvent.click(await within(detail).findByRole("button", { name: /^Åbn originalt dokument: aabn-kvittering/ }));
    await waitFor(() => expect(last("open_file")).toEqual({ path: file }));
    fireEvent.click(within(detail).getByRole("button", { name: /^Vis i Stifinder: aabn-kvittering/ }));
    await waitFor(() => expect(last("reveal_file")).toEqual({ path: file }));
  });
  it("C5: archiving an item and removing an attachment ask first; cancelling keeps them", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const item = await createEntity(ctx, "item", { name: "C5-lampe" });
    const tmp = join(mkdtempSync(join(tmpdir(), "ppm-c5-")), "kvittering.pdf");
    writeFileSync(tmp, "%PDF-1.4 c5");
    const { document } = await importDocument(env, archive, ctx, tmp, { source: "drop" });
    await linkDocument(ctx, {
      document_id: String(document.id),
      target_type: "item",
      target_id: String(item.id),
      role: "receipt",
    });
    renderAt(`/bolig?id=${String(item.id)}`);
    await settle("Bolig og inventar");
    const detail = await screen.findByRole("complementary", { name: "Genstand" });
    const confirm = vi.spyOn(window, "confirm");
    fireEvent.click(within(detail).getByRole("button", { name: "Arkivér…" }));
    let dialog = await screen.findByRole("dialog", { name: "Arkivér genstanden" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Annullér" }));
    expect(
      await archive.db.select("SELECT archived_at FROM item WHERE id = ?", [String(item.id)]),
    ).toEqual([{ archived_at: null }]);
    fireEvent.click(within(detail).getByRole("tab", { name: "Bilag" }));
    fireEvent.click(await within(detail).findByRole("button", { name: /^Fjern kvittering/ }));
    // The app's own confirmation dialog, never the browser's window.confirm.
    const ask = await screen.findByRole("dialog", { name: /^Fjern bilaget/ });
    expect(ask.textContent).toContain("Selve dokumentet bevares under Dokumenter.");
    fireEvent.click(within(ask).getByRole("button", { name: "Annullér" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /^Fjern bilaget/ })).toBeNull());
    expect(
      (
        await archive.db.select("SELECT count(*) AS n FROM document_link WHERE target_id = ?", [
          String(item.id),
        ])
      )[0],
    ).toEqual({ n: 1 });
    fireEvent.click(within(detail).getByRole("button", { name: "Arkivér…" }));
    dialog = await screen.findByRole("dialog", { name: "Arkivér genstanden" });
    fireEvent.click(within(dialog).getByRole("radio", { name: /Smidt ud/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Arkivér" }));
    await waitFor(async () =>
      expect(
        (
          await archive.db.select<{ archived_at: string | null; disposal_kind: string | null }>(
            "SELECT archived_at, disposal_kind FROM item WHERE id = ?",
            [String(item.id)],
          )
        )[0],
      ).toMatchObject({ disposal_kind: "discarded" }),
    );
    cleanup();
    // Removing what a policy covers asks first too.
    const policy = await createEntity(ctx, "policy", {
      title: "C5-police",
      kind: "home_contents",
      premium_period: "year",
    });
    const bike = await createEntity(ctx, "item", { name: "C5-cykel" });
    await createEntity(ctx, "policy_coverage", {
      policy_id: String(policy.id),
      target_type: "item",
      target_id: String(bike.id),
    });
    renderAt(`/forsikring?id=${String(policy.id)}`);
    await settle("Forsikring");
    fireEvent.click(await within(await screen.findByRole("complementary", { name: "Police" })).findByRole("tab", { name: "Dækning" }));
    fireEvent.click(await screen.findByRole("button", { name: "Fjern C5-cykel fra policen" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: 'Fjern "C5-cykel" fra policen?' })).getByRole("button", { name: "Annullér" }));
    expect(
      (
        await archive.db.select("SELECT count(*) AS n FROM policy_coverage WHERE policy_id = ?", [
          String(policy.id),
        ])
      )[0],
    ).toEqual({ n: 1 });
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });
  it("uniform UI (04.12.2026): every detail panel closes with Luk and Escape, and work orders are archived from it with the shared dialog", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const pump = await createEntity(ctx, "item", { name: "Ens-pumpe" });
    const valve = await createEntity(ctx, "item", { name: "Ens-ventil", parent_item_id: String(pump.id) });
    const wo = await createEntity(ctx, "work_order", { title: "Ens-service", kind: "service", reported_date: "2026-11-01", target_type: "item", target_id: String(valve.id) });
    renderAt(`/arbejdsordrer?id=${String(wo.id)}`);
    await settle("Arbejdsordrer");
    let panel = await screen.findByRole("complementary", { name: "Arbejdsordre" });
    // The component the work order is on has its own column.
    const table = screen.getByRole("table", { name: "Arbejdsordrer" });
    expect(within(table).getByText("Ens-service").closest("tr")!.textContent).toContain("Ens-ventil");
    expect(checklistOf(table, "Komponent")).toContain("Ens-ventil");
    // Luk closes the panel.
    fireEvent.click(within(panel).getByRole("button", { name: "Luk panelet" }));
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Arbejdsordre" })).toBeNull());
    // Escape closes it too, but not while a field has focus.
    fireEvent.click(within(table).getByText("Ens-service"));
    panel = await screen.findByRole("complementary", { name: "Arbejdsordre" });
    fireEvent.keyDown(within(panel).getByLabelText("Note"), { key: "Escape" });
    expect(screen.getByRole("complementary", { name: "Arbejdsordre" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Arbejdsordre" })).toBeNull());
    // Arkivér in the panel asks in the app's own dialog and keeps the data (migration 0028).
    fireEvent.click(within(table).getByText("Ens-service"));
    panel = await screen.findByRole("complementary", { name: "Arbejdsordre" });
    fireEvent.click(within(panel).getByRole("button", { name: "Arkivér" }));
    const ask = await screen.findByRole("dialog", { name: "Arkivér arbejdsordren?" });
    fireEvent.click(within(ask).getByRole("button", { name: "Arkivér" }));
    await waitFor(() => expect(within(table).queryByText("Ens-service")).toBeNull());
    expect((await archive.db.select<{ archived_at: string | null }>("SELECT archived_at FROM work_order WHERE id = ?", [String(wo.id)]))[0]!.archived_at).not.toBeNull();
  });
  it("uniform UI (04.12.2026): tasks have search, an Opgavetype column, x af y and an empty-filter row; a task is archived from its panel", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    await createEntity(ctx, "item", { name: "Enstask-tv", purchase_date: "2026-01-10", complaint_until: "2028-01-10" });
    await createTask(ctx, { title: "Enstask rens filter", module: "home", firstDueDate: "2027-02-01" });
    renderAt("/opgaver");
    await settle("Opgaver");
    const table = await screen.findByRole("table", { name: "Opgaver" });
    fireEvent.change(screen.getByPlaceholderText(/^Søg/), { target: { value: "Enstask" } });
    await waitFor(() => expect(within(table).getByText("Reklamationsret udløber: Enstask-tv")).toBeInTheDocument());
    const typeOf = (title: string) => within(table).getByText(title).closest("tr")!.textContent;
    expect(typeOf("Reklamationsret udløber: Enstask-tv")).toContain("Udløb af reklamationsret");
    expect(typeOf("Enstask rens filter")).toContain("Egen opgave");
    expect(screen.getByText(/^2 af \d+ opgaver$/)).toBeInTheDocument();
    checkOnly(table, "Opgavetype", ["Udløb af reklamationsret"]);
    expect(within(table).queryByText("Enstask rens filter")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText(/^Søg/), { target: { value: "Enstask rens" } });
    expect(screen.getByText("Ingen opgaver passer til filtrene.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Nulstil filtre" }));
    fireEvent.change(screen.getByPlaceholderText(/^Søg/), { target: { value: "Enstask rens" } });
    fireEvent.click(await within(table).findByText("Enstask rens filter"));
    const panel = await screen.findByRole("complementary", { name: "Opgavedetaljer" });
    fireEvent.click(within(panel).getByRole("button", { name: "Arkivér" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Arkivér opgaven?" })).getByRole("button", { name: "Arkivér" }));
    await waitFor(() => expect(within(table).queryByText("Enstask rens filter")).toBeNull());
  });
  it("uniform UI (04.12.2026): Forsikring, Bil, Udlån and Gaver have search and the empty-filter row; Oplysninger is the first tab and Bilag the last", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const pol = await createEntity(ctx, "policy", { title: "Enspol indbo", kind: "home_contents", premium_period: "year" });
    renderAt(`/forsikring?id=${String(pol.id)}`);
    await settle("Forsikring");
    const panel = await screen.findByRole("complementary", { name: "Police" });
    const tabs = within(panel).getAllByRole("tab").map((t) => t.textContent);
    expect(tabs[0]).toBe("Oplysninger");
    expect(tabs.at(-1)).toBe("Bilag");
    expect(tabs).not.toContain("Dokumenter");
    fireEvent.change(screen.getByPlaceholderText(/^Søg/), { target: { value: "Ingen-police-hedder-sådan" } });
    expect(screen.getByText("Ingen policer passer til filtrene.")).toBeInTheDocument();
    cleanup();
    await createEntity(ctx, "vehicle", { name: "Ensbil" });
    renderAt("/bil");
    await settle("Bil");
    fireEvent.change(await screen.findByPlaceholderText(/^Søg/), { target: { value: "Ingen-bil-hedder-sådan" } });
    expect(screen.getByText("Ingen biler passer til filtrene.")).toBeInTheDocument();
    cleanup();
    const friend = await createOutsidePerson(ctx, "Ensgave Ven", "ven");
    const gift = await createEntity(ctx, "gift", { direction: "given", person_id: String(friend.id), title: "Ensgave bog", gift_date: "2026-05-01" });
    renderAt(`/bolig?tab=gifts&gave=${String(gift.id)}`);
    await settle("Gaver og gavekort");
    const giftPanel = await screen.findByRole("complementary", { name: "Gave" });
    // A gift is archived like everything else, never deleted.
    expect(within(giftPanel).queryByRole("button", { name: /Slet/ })).toBeNull();
    fireEvent.click(within(giftPanel).getByRole("button", { name: "Arkivér" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Arkivér gaven?" })).getByRole("button", { name: "Arkivér" }));
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Gave" })).toBeNull());
    expect(await archive.db.select("SELECT count(*) AS n FROM gift WHERE id = ? AND archived_at IS NOT NULL", [String(gift.id)])).toEqual([{ n: 1 }]);
    cleanup();
    await createEntity(ctx, "lending", { title: "Enslån stige", borrower_name: "Nabo", lent_date: "2026-11-01" });
    renderAt("/bolig?tab=lending");
    await settle("Bolig og inventar");
    fireEvent.change(await screen.findByPlaceholderText(/^Søg/), { target: { value: "Ingen-ting-hedder-sådan" } });
    expect(screen.getByText("Ingen udlån passer til filtrene.")).toBeInTheDocument();
  });
  it("uniform UI (04.12.2026): Lister has Virksomhedstyper; a company's Type comes from it, and the inbox opens in Stifinder from Dokumenter", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    await createEntity(ctx, "contact", { name: "Enstype Tømrer", kind: "craftsman" });
    renderAt("/lister?liste=company_type");
    await settle("Lister");
    expect(await screen.findByRole("tab", { name: "Virksomhedstyper", selected: true })).toBeInTheDocument();
    expect(await screen.findByText("Håndværker")).toBeInTheDocument();
    cleanup();
    renderAt("/lister?liste=contact");
    await settle("Lister");
    const row = (await screen.findByText("Enstype Tømrer")).closest("tr")!;
    expect(row.textContent).toContain("Håndværker");
    cleanup();
    picked.args.length = 0;
    renderAt("/dokumenter");
    await settle("Dokumenter");
    fireEvent.click(await screen.findByRole("button", { name: "Åbn indbakken i Stifinder" }));
    await waitFor(() => expect(picked.args.find((a) => a.cmd === "open_folder")?.args).toEqual({ path: archive.path("indbakke") }));
  });
  it("archive reasons: an item is sold with a price, found in Arkiv, restored, and only Slet helt removes it", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const item = await createEntity(ctx, "item", { name: "Arkiv-cykel" });
    const id = String(item.id);
    renderAt(`/bolig?id=${id}`);
    await settle("Bolig og inventar");
    const detail = await screen.findByRole("complementary", { name: "Genstand" });
    fireEvent.click(within(detail).getByRole("button", { name: "Arkivér…" }));
    const dialog = await screen.findByRole("dialog", { name: "Arkivér genstanden" });
    fireEvent.click(within(dialog).getByRole("radio", { name: /Solgt/ }));
    fireEvent.change(within(dialog).getByLabelText("Pris"), { target: { value: "1.250" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Arkivér" }));
    await waitFor(async () =>
      expect(
        (
          await archive.db.select(
            "SELECT disposal_kind, disposal_price_minor FROM item WHERE id = ?",
            [id],
          )
        )[0],
      ).toEqual({ disposal_kind: "sold", disposal_price_minor: 125000 }),
    );
    cleanup();

    renderAt("/bolig?tab=archive");
    await settle("Bolig og inventar");
    const table = await screen.findByRole("table", { name: "Arkiverede genstande" });
    fireEvent.click(await within(table).findByText("Arkiv-cykel"));
    let aside = await screen.findByRole("complementary", { name: "Arkiveret genstand" });
    expect(aside.textContent).toContain("Solgt");
    expect(aside.textContent).toMatch(/1\.250/);
    fireEvent.click(within(aside).getByRole("button", { name: "Gendan" }));
    await waitFor(async () =>
      expect(
        (
          await archive.db.select("SELECT archived_at, disposal_kind FROM item WHERE id = ?", [id])
        )[0],
      ).toEqual({ archived_at: null, disposal_kind: null }),
    );

    // Archive again without a reason, then delete it for good from Arkiv (requires typing "slet").
    await disposeItems(ctx, [id], { kind: null });
    cleanup();
    renderAt("/bolig?tab=archive");
    await settle("Bolig og inventar");
    fireEvent.click(
      await within(await screen.findByRole("table", { name: "Arkiverede genstande" })).findByText(
        "Arkiv-cykel",
      ),
    );
    aside = await screen.findByRole("complementary", { name: "Arkiveret genstand" });
    fireEvent.click(within(aside).getByRole("button", { name: "Slet helt…" }));
    const del = await screen.findByRole("dialog", { name: 'Arkivér "Arkiv-cykel"' });
    const go = within(del).getByRole("button", { name: "Slet helt" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(within(del).getByLabelText("Bekræft sletning"), { target: { value: "slet" } });
    expect(go.disabled).toBe(false);
    fireEvent.click(go);
    await waitFor(async () =>
      expect(
        (await archive.db.select("SELECT count(*) AS n FROM item WHERE id = ?", [id]))[0],
      ).toEqual({ n: 0 }),
    );
  });
  it("C1: persons and finance categories are created in one place (Lister); Settings links there", async () => {
    renderAt("/indstillinger?tab=brugere");
    await settle("Indstillinger");
    expect(screen.queryByRole("button", { name: "Tilføj person" })).toBeNull();
    expect(screen.getByRole("link", { name: "Lister → Personer" }).getAttribute("href")).toContain(
      "tab=person",
    );
    fireEvent.click(screen.getByRole("tab", { name: "Moduler og udseende" }));
    expect(
      screen.getByRole("link", { name: "Lister → Økonomikategorier" }).getAttribute("href"),
    ).toContain("tab=category");
    expect(screen.queryByText("Ny kategori")).toBeNull();
  });
  it("E2: mobile access does not start by itself on another network and the panel says why", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    await setSetting(ctx, "mobile.enabled", true);
    await setSetting(ctx, "mobile.networks", ["router:aa:bb:cc:dd:ee:ff"]);
    picked.network = "router:11:22:33:44:55:66";
    picked.calls.length = 0;
    renderAt("/indstillinger?tab=ai");
    await settle("Indstillinger");
    expect(await screen.findByText(/blev ikke startet automatisk/)).toBeInTheDocument();
    expect(picked.calls).toContain("mobile_network");
    expect(picked.calls).not.toContain("mobile_start");
    cleanup();
    // On the remembered network it starts.
    picked.network = "router:aa:bb:cc:dd:ee:ff";
    picked.calls.length = 0;
    renderAt("/indstillinger");
    await settle("Indstillinger");
    await waitFor(() => expect(picked.calls).toContain("mobile_start"));
    await setSetting(ctx, "mobile.enabled", false);
    picked.network = null;
  });
  it("B2: the vehicle's monthly total counts a recurring expense with the loan's amount once and keeps one that only shares the name", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const car = await createEntity(ctx, "vehicle", { name: "B2-bil" });
    await createEntity(ctx, "loan", {
      name: "B2-bil",
      kind: "car",
      payment_minor: 250000,
      vehicle_id: String(car.id),
    });
    await createEntity(ctx, "recurring_expense", {
      name: "Afdrag",
      amount_minor: 250000,
      period: "month",
      vehicle_id: String(car.id),
    });
    await createEntity(ctx, "recurring_expense", {
      name: "B2-bil forsikring",
      amount_minor: 60000,
      period: "month",
      vehicle_id: String(car.id),
    });
    renderAt(`/bil?id=${String(car.id)}&tab=cost`);
    await settle("Bil");
    const total = await screen.findByText(/I alt pr. måned/);
    await waitFor(() => expect(total.textContent?.replace(/\s/g, " ")).toMatch(/3\.100,00/));
    expect(
      screen.getByText(/samme beløb som lånet B2-bil; tælles kun én gang/),
    ).toBeInTheDocument();
    expect(screen.getByText(/ligner lånet B2-bil/)).toBeInTheDocument();
  });
  it("components: an accessory and a spare part nest under an item, the tree expands with +, and a spare part is used in a repair", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const house = await createEntity(ctx, "property", { name: "Komptest-hus", kind: "house" });
    const room = await createEntity(ctx, "location", {
      property_id: String(house.id),
      name: "Komptest-værksted",
    });
    const printer = await createEntity(ctx, "item", {
      name: "Komptest-printer",
      location_id: String(room.id),
    });
    await createEntity(ctx, "item", {
      name: "Komptest-hotend",
      parent_item_id: String(printer.id),
      component_role: "accessory",
    });
    const wo = await createEntity(ctx, "work_order", {
      title: "Komptest-reparation",
      kind: "repair",
      target_type: "item",
      target_id: String(printer.id),
      reported_date: "2026-11-20",
    });

    renderAt(`/bolig?id=${String(printer.id)}&tab=components`);
    await settle("Bolig og inventar");
    const detail = await screen.findByRole("complementary", { name: "Genstand" });
    expect(await within(detail).findByText("Komptest-hotend")).toBeInTheDocument();
    expect(within(detail).getByRole("heading", { name: /^Tilbehør/ })).toBeInTheDocument();
    fireEvent.click(within(detail).getByRole("button", { name: "Tilføj komponent" }));
    const dialog = await screen.findByRole("dialog", { name: /Ny komponent til Komptest-printer/ });
    fireEvent.change(within(dialog).getByLabelText(/^Navn/), {
      target: { value: "Komptest-termistor" },
    });
    fireEvent.change(within(dialog).getByLabelText(/^Antal/), { target: { value: "3" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Tilføj" }));
    await waitFor(async () =>
      expect(
        await archive.db.select(
          "SELECT component_role, quantity, stock_status, location_id FROM item WHERE name = 'Komptest-termistor'",
        ),
      ).toEqual([
        {
          component_role: "spare_part",
          quantity: 3,
          stock_status: "in_stock",
          location_id: String(room.id),
        },
      ]),
    );
    const line = (await within(detail).findByText("Komptest-termistor")).closest("li")!;
    fireEvent.click(within(line).getByRole("button", { name: "Brug…" }));
    const use = await screen.findByRole("dialog", { name: "Brug Komptest-termistor" });
    fireEvent.change(within(use).getByLabelText(/^Antal/), { target: { value: "1" } });
    const woSelect = within(use).getByLabelText(/arbejdsordre/) as HTMLSelectElement;
    await waitFor(() => expect([...woSelect.options].map((o) => o.value)).toContain(String(wo.id)));
    fireEvent.change(woSelect, { target: { value: String(wo.id) } });
    fireEvent.click(within(use).getByRole("button", { name: "Registrér som brugt" }));
    await waitFor(async () =>
      expect(
        await archive.db.select(
          "SELECT quantity, stock_status, used_work_order_id FROM item WHERE name = 'Komptest-termistor' ORDER BY stock_status",
        ),
      ).toEqual([
        { quantity: 2, stock_status: "in_stock", used_work_order_id: null },
        { quantity: 1, stock_status: "used", used_work_order_id: String(wo.id) },
      ]),
    );
    cleanup();

    // The tree: house › workshop › printer, expanded with + to show its components.
    renderAt("/bolig");
    await settle("Bolig og inventar");
    fireEvent.click(screen.getByRole("button", { name: "Træ" }));
    fireEvent.change(await screen.findByLabelText(/Gruppér efter/), {
      target: { value: "location" },
    });
    const tree = await screen.findByRole("tree");
    expect(await within(tree).findByText("Komptest-printer")).toBeInTheDocument();
    expect(within(tree).queryByText("Komptest-hotend")).toBeNull();
    fireEvent.click(within(tree).getByRole("button", { name: "Fold ud: Komptest-printer" }));
    expect(await within(tree).findByText("Komptest-hotend")).toBeInTheDocument();
    expect(within(tree).getAllByText("Komptest-termistor").length).toBeGreaterThan(0);
    try {
      localStorage.removeItem("ppm.items.view");
    } catch {
      // ignore
    }
  });
  it("complaint period: a running one is shown on the item in the list and among an item's components; an expired or missing one shows nothing", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const today = env.clock.today();
    const parent = await createEntity(ctx, "item", { name: "Udløbstest-printer" });
    await createEntity(ctx, "item", {
      name: "Udløbstest-hotend",
      parent_item_id: String(parent.id),
      component_role: "accessory",
      complaint_until: addDays(today, -10),
    });
    await createEntity(ctx, "item", {
      name: "Udløbstest-dyse",
      parent_item_id: String(parent.id),
      component_role: "accessory",
      complaint_until: addDays(today, 100),
    });
    await createEntity(ctx, "item", {
      name: "Udløbstest-rem",
      parent_item_id: String(parent.id),
      component_role: "accessory",
    });
    renderAt(`/bolig?id=${String(parent.id)}&tab=components`);
    await settle("Bolig og inventar");
    const detail = await screen.findByRole("complementary", { name: "Genstand" });
    const expired = (await within(detail).findByText("Udløbstest-hotend")).closest("li")!;
    expect(within(expired).queryByText(/Reklamationsret/)).toBeNull();
    const none = within(detail).getByText("Udløbstest-rem").closest("li")!;
    expect(within(none).queryByText(/Reklamationsret/)).toBeNull();
    const fresh = within(detail).getByText("Udløbstest-dyse").closest("li")!;
    expect(within(fresh).getByText("Reklamationsret")).toBeInTheDocument();
    expect(within(fresh).queryByText(/udløbet/)).toBeNull();
  });
  it("complaint period: the item's deadline panel leaves out an expired complaint period", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const today = env.clock.today();
    const old = await createEntity(ctx, "item", {
      name: "Udløbstest-kaffemaskine",
      complaint_until: addDays(today, -10),
    });
    renderAt(`/bolig?id=${String(old.id)}`);
    await settle("Bolig og inventar");
    const detail = await screen.findByRole("complementary", { name: "Genstand" });
    await within(detail).findByLabelText(/^Reklamationsret til/);
    expect(within(detail).queryByText(/Reklamationsret til .*udløbet|udløbet/)).toBeNull();
    expect(within(detail).queryByRole("button", { name: "Meld fejl…" })).toBeNull();
  });
  it("Lager tab on a consumable: − with a note and 'Brugt på' adjusts the count (schemaVersion 31)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const host = await createEntity(ctx, "item", { name: "Lagertest-emhætte" });
    const filter = await createEntity(ctx, "item", { name: "Lagertest-filter", parent_item_id: String(host.id), component_role: "spare_part", quantity: 3 });
    renderAt(`/bolig?id=${String(filter.id)}`);
    await settle("Bolig og inventar");
    const detail = await screen.findByRole("complementary", { name: "Genstand" });
    fireEvent.click(within(detail).getByRole("tab", { name: "Lager" }));
    await within(detail).findByText(/På lager/);
    fireEvent.change(within(detail).getByLabelText("Note til rettelsen"), { target: { value: "Skiftet" } });
    fireEvent.click(within(detail).getByRole("button", { name: "Træk fra Lagertest-filter" }));
    await waitFor(async () =>
      expect(await archive.db.select("SELECT delta, note FROM stock_movement WHERE item_id = ?", [String(filter.id)])).toEqual([{ delta: -1, note: "Skiftet" }]),
    );
  });

  it("Beredskab shows the need for the household, the stock and turns the check reminder on (schemaVersion 35)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    await createEntity(ctx, "item", { name: "Beredskabstest-vand", preparedness: "water", quantity: 6, unit: "l" });
    renderAt("/beredskab");
    await settle("Beredskab");
    const table = await screen.findByRole("table", { name: "Dækning" });
    const water = await within(table).findByText("Beredskabstest-vand");
    expect(water.closest("tr")!.textContent).toMatch(/6 af \d+ l/);
    fireEvent.click(screen.getByRole("checkbox", { name: /halvårligt eftersyn/ }));
    await waitFor(async () =>
      expect(await archive.db.select("SELECT status FROM task WHERE system_ref = 'preparedness.check'")).toEqual([{ status: "active" }]),
    );
  });

  it("Kriseplan: saving a scenario keeps own steps and the meeting point (schemaVersion 36)", async () => {
    renderAt("/beredskab");
    await settle("Beredskab");
    fireEvent.click(screen.getByRole("tab", { name: "Kriseplan" }));
    const steps = await screen.findByLabelText("Trin: Brand og evakuering");
    fireEvent.change(steps, { target: { value: "Ud af huset\nRing 112" } });
    fireEvent.change(screen.getByLabelText("Mødested: Brand og evakuering"), { target: { value: "Ved postkassen" } });
    fireEvent.click(screen.getByRole("button", { name: "Gem brand og evakuering" }));
    await waitFor(async () =>
      expect(await archive.db.select("SELECT steps, meeting_point FROM preparedness_scenario WHERE scenario = 'fire'")).toEqual([{ steps: "Ud af huset\nRing 112", meeting_point: "Ved postkassen" }]),
    );
  });

  it("Køreplaner: hide a step, start the death runbook and tick off a step; Ved dødsfald adds who to tell (schemaVersion 37)", async () => {
    renderAt("/beredskab?tab=runbooks");
    await settle("Beredskab");
    const row = await screen.findByText("Skift ejer på bilen");
    fireEvent.click(within(row.closest("tr")!).getByRole("button", { name: "Skjul" }));
    await waitFor(async () => expect(await archive.db.select("SELECT hidden FROM runbook_step WHERE runbook = 'death' AND step_key = 'vehicle'")).toEqual([{ hidden: 1 }]));
    fireEvent.click(screen.getByRole("button", { name: "Sæt køreplanen i gang" }));
    fireEvent.click(await screen.findByRole("button", { name: "Sæt i gang" }));
    const done = await screen.findByLabelText("Gjort: Få en læge til at konstatere dødsfaldet");
    expect(screen.queryByLabelText("Gjort: Skift ejer på bilen")).toBeNull();
    fireEvent.click(done);
    await waitFor(async () =>
      expect(await archive.db.select("SELECT done_date IS NOT NULL AS done FROM runbook_event_step WHERE title = 'Få en læge til at konstatere dødsfaldet'")).toEqual([{ done: 1 }]),
    );

    fireEvent.click(screen.getByRole("tab", { name: "Ved dødsfald" }));
    fireEvent.click(await screen.findByRole("button", { name: /Ny på listen/ }));
    fireEvent.change(await screen.findByLabelText(/^Navn/), { target: { value: "Moster Test" } });
    fireEvent.click(screen.getByRole("button", { name: "Opret" }));
    await waitFor(async () => expect(await archive.db.select("SELECT name FROM death_notify")).toEqual([{ name: "Moster Test" }]));
    expect(await screen.findByText("Moster Test")).toBeTruthy();
    expect(screen.getByText("Testamente, ægtepagt og fuldmagt")).toBeTruthy();
  });

  it("Start forsikringssag under a policy creates the claim and the case (schemaVersion 33)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const policy = await createEntity(ctx, "policy", { title: "Sagstest-bilforsikring", kind: "car" });
    renderAt(`/forsikring?id=${String(policy.id)}`);
    await settle("Forsikring");
    fireEvent.click(await screen.findByRole("tab", { name: "Skadesager" }));
    fireEvent.click(await screen.findByRole("button", { name: "Start forsikringssag" }));
    fireEvent.change(await screen.findByLabelText("Hvad skete der?"), { target: { value: "Stenslag" } });
    fireEvent.click(within(screen.getByRole("form", { name: "Ny sag" })).getByRole("button", { name: "Start forsikringssag" }));
    await waitFor(async () =>
      expect(await archive.db.select("SELECT c.category, l.target_type FROM comm_case c JOIN comm_case_link l ON l.case_id = c.id WHERE c.title = 'Sagstest-bilforsikring: Stenslag' ORDER BY l.target_type")).toEqual([
        { category: "insurance", target_type: "claim" },
        { category: "insurance", target_type: "policy" },
      ]),
    );
  });

  it("warranty: 5 years from the purchase date in one click; the item shows time left and 'Meld fejl' creates a work order", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const today = env.clock.today();
    const ice = await createEntity(ctx, "item", {
      name: "Garantitest-ismaskine",
      purchase_date: today,
      complaint_until: addDays(today, 30),
    });
    renderAt(`/bolig?id=${String(ice.id)}`);
    await settle("Bolig og inventar");
    const detail = await screen.findByRole("complementary", { name: "Genstand" });
    fireEvent.click(within(detail).getByRole("button", { name: "5 år" }));
    const warranty = within(detail).getByLabelText(/^Garanti til/) as HTMLInputElement;
    expect(warranty.value).toBe(
      addDays(today, 0).replace(/^(\d{4})/, (y) => String(Number(y) + 5)),
    );
    fireEvent.click(within(detail).getByRole("button", { name: /^Gem/ }));
    await waitFor(async () =>
      expect(
        (
          await archive.db.select<{ warranty_until: string }>(
            "SELECT warranty_until FROM item WHERE id = ?",
            [String(ice.id)],
          )
        )[0]!.warranty_until,
      ).toBe(warranty.value),
    );
    expect(await within(detail).findByText(/30 dage tilbage/)).toBeInTheDocument();
    expect(within(detail).getByText(/ca\. 5 år tilbage|ca\. 4 år tilbage/)).toBeInTheDocument();
    fireEvent.click(within(detail).getByRole("button", { name: "Meld fejl…" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Meld fejl på Garantitest-ismaskine",
    });
    expect((within(dialog).getByLabelText(/^Titel/) as HTMLInputElement).value).toBe(
      "Fejl på Garantitest-ismaskine",
    );
    expect((within(dialog).getByLabelText(/^Beskrivelse/) as HTMLTextAreaElement).value).toMatch(
      /Reklamationsret til .* inden fristen/,
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    await waitFor(async () =>
      expect(
        await archive.db.select(
          "SELECT kind, target_type, target_id FROM work_order WHERE title = 'Fejl på Garantitest-ismaskine'",
        ),
      ).toEqual([{ kind: "repair", target_type: "item", target_id: String(ice.id) }]),
    );
  });

  it("tree: dragging an item onto a room moves it, onto another item makes it a component, and it can be undone; component groups collapse", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const house = await createEntity(ctx, "property", { name: "Trækhus", kind: "house" });
    const a = await createEntity(ctx, "location", {
      property_id: String(house.id),
      name: "Træk-bryggers",
    });
    const b = await createEntity(ctx, "location", {
      property_id: String(house.id),
      name: "Træk-kontor",
    });
    const washer = await createEntity(ctx, "item", {
      name: "Træk-vaskemaskine",
      location_id: String(a.id),
    });
    const hose = await createEntity(ctx, "item", {
      name: "Træk-slange",
      location_id: String(a.id),
    });
    renderAt("/bolig");
    await settle("Bolig og inventar");
    fireEvent.click(screen.getByRole("button", { name: "Træ" }));
    fireEvent.change(await screen.findByLabelText(/Gruppér efter/), {
      target: { value: "location" },
    });
    const tree = await screen.findByRole("tree");
    const rowOf = async (text: string) =>
      (await within(tree).findByText(text)).closest(".tree-row")!;
    // Hose → the office.
    await pointerDrag(await rowOf("Træk-slange"), await rowOf("Træk-kontor"), async () => {
      await screen.findByText(/Slip her for at gøre Træk-slange til en hovedgenstand/);
    });
    await waitFor(async () =>
      expect(
        (
          await archive.db.select<{ location_id: string }>(
            "SELECT location_id FROM item WHERE id = ?",
            [String(hose.id)],
          )
        )[0]!.location_id,
      ).toBe(String(b.id)),
    );
    expect(await screen.findByText(/Træk-slange er flyttet til Træk-kontor/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Fortryd" }));
    await waitFor(async () =>
      expect(
        (
          await archive.db.select<{ location_id: string }>(
            "SELECT location_id FROM item WHERE id = ?",
            [String(hose.id)],
          )
        )[0]!.location_id,
      ).toBe(String(a.id)),
    );
    // Hose → onto the washing machine: becomes its component.
    await waitFor(() => expect(screen.getByRole("tree").textContent).toMatch(/Træk-bryggers 2/));
    await pointerDrag(await rowOf("Træk-slange"), await rowOf("Træk-vaskemaskine"), async () => {
      await screen.findByText(/Slip her for at gøre Træk-slange til en hovedgenstand/);
    });
    await waitFor(async () =>
      expect(
        await archive.db.select("SELECT parent_item_id, component_role FROM item WHERE id = ?", [
          String(hose.id),
        ]),
      ).toEqual([{ parent_item_id: String(washer.id), component_role: "part" }]),
    );
    cleanup();
    // The component groups on the item collapse.
    renderAt(`/bolig?id=${String(washer.id)}&tab=components`);
    await settle("Bolig og inventar");
    const detail = await screen.findByRole("complementary", { name: "Genstand" });
    const toggle = await within(detail).findByRole("button", { name: /Indbyggede dele/ });
    expect(within(detail).getByText("Træk-slange")).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(within(detail).queryByText("Træk-slange")).toBeNull();
    try {
      localStorage.removeItem("ppm.items.view");
    } catch {
      // ignore
    }
  });
  it("status bar: the app version, zoom and print are at the bottom of every page, and the page header names the module (03.12.2026)", async () => {
    renderAt("/opgaver");
    await settle("Opgaver");
    const bar = screen.getByRole("contentinfo", { name: "Statuslinje" });
    expect(within(bar).getByText("PPM version test")).toBeInTheDocument();
    expect(within(bar).getByRole("slider", { name: "Zoomniveau" })).toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: /Udskriv/ })).toBeInTheDocument();
    const header = document.querySelector(".print-header")!;
    expect(header.textContent).toContain("PPM · Opgaver");
    expect(header.textContent).toContain("Udskrevet 24.11.2026 af Anne");
    checkButtons(bar, "statuslinje");
  });

  it("multi-select: Shift-click selects from the open item to the clicked one, in the list and in the tree", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    for (const n of ["Rng-A", "Rng-B", "Rng-C", "Rng-D"])
      await createEntity(ctx, "item", { name: n, category: "Rng-kategori" });
    renderAt("/bolig");
    await settle("Bolig og inventar");
    fireEvent.click(screen.getByRole("button", { name: "Liste" }));
    fireEvent.change(screen.getByPlaceholderText("Søg i genstande"), { target: { value: "Rng-" } });
    // A plain click opens Rng-B; Shift-click on Rng-D chooses B, C and D.
    fireEvent.click(await screen.findByText("Rng-B"));
    await screen.findByRole("complementary", { name: "Genstand" });
    fireEvent.click(screen.getByText("Rng-D"), { shiftKey: true });
    let bar = await screen.findByRole("toolbar", { name: "Handlinger for valgte genstande" });
    expect(within(bar).getByText("3 valgt")).toBeInTheDocument();
    expect((screen.getByRole("checkbox", { name: "Vælg Rng-A" }) as HTMLInputElement).checked).toBe(
      false,
    );
    fireEvent.click(within(bar).getByRole("button", { name: "Ryd valg" }));

    // The tree: open Rng-A, Shift-click Rng-C.
    fireEvent.click(screen.getByRole("button", { name: "Træ" }));
    fireEvent.change(await screen.findByLabelText(/Gruppér efter/), {
      target: { value: "category" },
    });
    const tree = await screen.findByRole("tree");
    fireEvent.click((await within(tree).findByText("Rng-A")).closest("button")!);
    fireEvent.click((await within(tree).findByText("Rng-C")).closest("button")!, {
      shiftKey: true,
    });
    bar = await screen.findByRole("toolbar", { name: "Handlinger for valgte genstande" });
    expect(within(bar).getByText("3 valgt")).toBeInTheDocument();
    expect(
      (within(tree).getByRole("checkbox", { name: "Vælg Rng-D" }) as HTMLInputElement).checked,
    ).toBe(false);
    try {
      localStorage.removeItem("ppm.items.view");
    } catch {
      // ignore
    }
  });
  it("posteringer: a long list draws rows in portions and fills a row's dropdowns only when used (13.12.2026)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const acc = await createEntity(ctx, "account", { name: "Langkonto" });
    await createEntity(ctx, "category", { name: "Lang-kat", kind: "expense" });
    const today = env.clock.today();
    await archive.db.transaction(async (db) => {
      for (let i = 0; i < 320; i++)
        await db.execute("INSERT INTO bank_transaction (id, account_id, booking_date, text, amount_minor, dedupe_hash) VALUES (?, ?, ?, ?, ?, ?)", [
          `langtx-${i}`,
          String(acc.id),
          addDays(today, -(i % 30)),
          `Lang-tx ${i}`,
          -100,
          `langtx${i}`,
        ]);
    });
    // The rows are removed again, so they do not push other tests' rows out of the first portion.
    onTestFinished(() => archive.db.execute("DELETE FROM bank_transaction WHERE id LIKE 'langtx-%'").then(() => undefined));
    renderAt("/okonomi?tab=tx");
    await settle("Økonomi");
    await searchTransactions("Lang-tx");
    const table = screen.getByRole("table", { name: "Posteringer" });
    const drawn = () => [...table.querySelectorAll("tbody tr")].filter((r) => r.querySelector("td.check-col")).length;
    // Only the first portion is drawn, but the total and "Vælg alle viste" cover every row.
    await waitFor(() => expect(drawn()).toBe(150));
    expect(within(table).getByText(/Viser 150 af 320 rækker/)).toBeInTheDocument();
    expect(table.querySelector("tfoot")!.textContent).toContain("I alt (320)");
    fireEvent.click(within(table).getByRole("checkbox", { name: "Vælg alle viste" }));
    expect(within(await screen.findByRole("toolbar", { name: "Handlinger for valgte posteringer" })).getByText("320 valgt")).toBeInTheDocument();
    fireEvent.click(within(table).getByRole("checkbox", { name: "Vælg alle viste" }));
    fireEvent.click(within(table).getByRole("button", { name: "Vis flere" }));
    expect(drawn()).toBe(300);
    fireEvent.click(within(table).getByRole("button", { name: "Vis flere" }));
    expect(drawn()).toBe(320);
    expect(within(table).queryByRole("button", { name: "Vis flere" })).toBeNull();
    // A row's dropdowns hold only the current value until they are used.
    const cat = within(table).getByLabelText<HTMLSelectElement>("Kategori for Lang-tx 0");
    const counter = within(table).getByLabelText<HTMLSelectElement>("Debitor/Kreditor for Lang-tx 0");
    const item = within(table).getByLabelText<HTMLSelectElement>("Komponent for Lang-tx 0");
    for (const el of [cat, counter, item]) expect(el.options.length).toBe(1);
    fireEvent.focus(cat);
    expect([...cat.options].map((o) => o.textContent)).toContain("Lang-kat");
    fireEvent.mouseDown(counter);
    await waitFor(() => expect(counter.options.length).toBeGreaterThan(1));
    fireEvent.keyDown(item);
    await waitFor(() => expect(item.options.length).toBeGreaterThan(1));
  }, 20_000);
  it("posteringer: Shift-click chooses only the range, and a category picked with several chosen asks for one or all (09.12.2026)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const acc = await createEntity(ctx, "account", { name: "Multikonto" });
    const catA = await createEntity(ctx, "category", { name: "Multi-kat A", kind: "expense" });
    const catB = await createEntity(ctx, "category", { name: "Multi-kat B", kind: "expense" });
    const today = env.clock.today();
    const ids: string[] = [];
    for (const i of [1, 2, 3, 4, 5])
      ids.push(String((await createEntity(ctx, "bank_transaction", { account_id: String(acc.id), booking_date: addDays(today, -i), text: `Multi-tx ${i}`, amount_minor: -1000 * i, dedupe_hash: `multitx${i}` })).id));
    const catsOf = async () =>
      (await archive.db.select<{ c: string | null }>(`SELECT category_id AS c FROM bank_transaction WHERE id IN (?, ?, ?, ?, ?) ORDER BY booking_date DESC`, ids)).map((r) =>
        r.c === String(catA.id) ? "A" : r.c === String(catB.id) ? "B" : null,
      );
    renderAt("/okonomi?tab=tx");
    await settle("Økonomi");
    await searchTransactions("Multi-tx");
    const box = (n: number) => screen.getByRole("checkbox", { name: `Vælg Multi-tx ${n}` }) as HTMLInputElement;
    fireEvent.click(await screen.findByRole("checkbox", { name: "Vælg Multi-tx 1" }));
    fireEvent.click(box(3));
    fireEvent.click(box(5), { shiftKey: true });
    // The earlier single choice (1) does not stay chosen: only 3–5.
    const bar = await screen.findByRole("toolbar", { name: "Handlinger for valgte posteringer" });
    expect(within(bar).getByText("3 valgt")).toBeInTheDocument();
    expect([1, 2, 3, 4, 5].map((n) => box(n).checked)).toEqual([false, false, true, true, true]);
    // A second Shift-click moves the end of the range.
    fireEvent.click(box(4), { shiftKey: true });
    expect([1, 2, 3, 4, 5].map((n) => box(n).checked)).toEqual([false, false, true, true, false]);
    fireEvent.click(box(5), { shiftKey: true });

    // Picking a category on a chosen row asks; "Alle 3 valgte" sets it on all three.
    fireEvent.focus(screen.getByLabelText("Kategori for Multi-tx 4"));
    fireEvent.change(screen.getByLabelText("Kategori for Multi-tx 4"), { target: { value: String(catA.id) } });
    let dialog = await screen.findByRole("dialog", { name: "Skift kategori" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Alle 3 valgte" }));
    await waitFor(async () => expect(await catsOf()).toEqual([null, null, "A", "A", "A"]));

    // On a row outside the choice, "Kun denne postering" changes only that row.
    fireEvent.focus(screen.getByLabelText("Kategori for Multi-tx 2"));
    fireEvent.change(screen.getByLabelText("Kategori for Multi-tx 2"), { target: { value: String(catB.id) } });
    dialog = await screen.findByRole("dialog", { name: "Skift kategori" });
    expect(within(dialog).getByRole("button", { name: "Alle 4 valgte" })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Kun denne postering" }));
    await waitFor(async () => expect(await catsOf()).toEqual([null, "B", "A", "A", "A"]));

    // The bar's own picker changes all chosen rows without asking.
    fireEvent.change(within(bar).getByLabelText("Sæt kategori på valgte"), { target: { value: "__none" } });
    await waitFor(async () => expect(await catsOf()).toEqual([null, "B", null, null, null]));

    // Ctrl-click and Shift-click on the row itself choose too.
    fireEvent.click(within(bar).getByRole("button", { name: "Ryd valg" }));
    fireEvent.click(screen.getByText("Multi-tx 1"), { ctrlKey: true });
    fireEvent.click(screen.getByText("Multi-tx 2"), { shiftKey: true });
    expect([1, 2, 3, 4, 5].map((n) => box(n).checked)).toEqual([true, true, false, false, false]);
  });
  it("posteringer: the list limit is set under Indstillinger, and a reconciled month shows as totals (09.12.2026)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const acc = await createEntity(ctx, "account", { name: "Afstemkonto" });
    const day = addDays(env.clock.today(), -200);
    const month = day.slice(0, 7);
    await createEntity(ctx, "bank_transaction", { account_id: String(acc.id), booking_date: day, text: "Recon-tx 1", amount_minor: -4200, dedupe_hash: "recontx1" });

    renderAt("/indstillinger?tab=moduler");
    await settle("Indstillinger");
    const field = (await screen.findByLabelText("Højst antal posteringer")) as HTMLInputElement;
    expect(field.value).toBe("5000");
    fireEvent.change(field, { target: { value: "3000" } });
    fireEvent.click(within(field.closest(".row") as HTMLElement).getByRole("button", { name: "Gem" }));
    await waitFor(async () => expect(await getSetting(archive.db, "finance.transaction_limit")).toBe(3000));
    fireEvent.click(screen.getByRole("checkbox", { name: "Ingen grænse" }));
    await waitFor(async () => expect(await getSetting(archive.db, "finance.transaction_limit")).toBe(0));
    fireEvent.click(screen.getByRole("checkbox", { name: "Ingen grænse" }));
    await waitFor(async () => expect(await getSetting(archive.db, "finance.transaction_limit")).toBe(5000));
    cleanup();

    renderAt("/okonomi?tab=tx");
    await settle("Økonomi");
    expect(await screen.findByText("Recon-tx 1")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Måned"), { target: { value: month } });
    fireEvent.click(screen.getByRole("button", { name: "Afstem måned" }));
    const recon = await screen.findByRole("table", { name: "Afstemte måneder" });
    await waitFor(() => expect(screen.queryByText("Recon-tx 1")).toBeNull());
    expect(within(recon).getAllByRole("row")).toHaveLength(2);
    // Showing reconciled months as single transactions brings the row back.
    fireEvent.click(screen.getByRole("checkbox", { name: "Vis afstemte måneder som enkeltposteringer" }));
    expect(await screen.findByText("Recon-tx 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Vis afstemte måneder som enkeltposteringer" }));
    fireEvent.click(within(await screen.findByRole("table", { name: "Afstemte måneder" })).getAllByRole("button", { name: "Fjern afstemning" })[0]!);
    await waitFor(() => expect(screen.queryByRole("table", { name: "Afstemte måneder" })).toBeNull());
    expect(await screen.findByText("Recon-tx 1")).toBeInTheDocument();
  });
  it("posteringer: column filters search every transaction in the period, not only those under the limit, unless turned off (13.12.2026)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const acc = await createEntity(ctx, "account", { name: "Filterkonto" });
    const shop = await createEntity(ctx, "contact", { name: "Filter-Butik", kind: "shop" });
    const today = env.clock.today();
    // The list's default period is the last 12 months; Filter-tx 3 is on its first day, the oldest of all.
    const first = addDays(addMonths(today, -12), 1);
    for (const i of [1, 2, 3])
      await createEntity(ctx, "bank_transaction", {
        account_id: String(acc.id),
        booking_date: i === 3 ? first : addDays(today, -10 * i),
        text: `Filter-tx ${i}`,
        amount_minor: -1000 * i,
        dedupe_hash: `filtertx${i}`,
        // Only the oldest has the shop, and the limit (one less than the period holds) never fetches it.
        ...(i === 3 ? { creditor_contact_id: String(shop.id) } : {}),
      });
    const [inPeriod] = await archive.db.select<{ n: number }>("SELECT COUNT(*) AS n FROM bank_transaction WHERE booking_date BETWEEN ? AND ?", [first, today]);
    await setSetting(ctx, "finance.transaction_limit", inPeriod!.n - 1);

    renderAt("/okonomi?tab=tx");
    await settle("Økonomi");
    const table = await screen.findByRole("table", { name: "Posteringer" });
    expect(await within(table).findByText("Filter-tx 1")).toBeInTheDocument();
    expect(within(table).queryByText("Filter-tx 3")).toBeNull();
    // The checklist lists every counterparty in the period, and picking one finds the old transaction.
    await waitFor(() => expect(checklistOf(table, "Debitor/Kreditor")).toContain("Filter-Butik"));
    checkOnly(table, "Debitor/Kreditor", ["Filter-Butik"]);
    expect(await within(table).findByText("Filter-tx 3")).toBeInTheDocument();
    expect(within(table).queryByText("Filter-tx 1")).toBeNull();
    clearColumn(table, "Debitor/Kreditor");
    cleanup();

    // A text filter finds all three; only the limit's 2 are drawn, the total counts all of them.
    await setSetting(ctx, "finance.transaction_limit", 2);
    renderAt("/okonomi?tab=tx");
    await settle("Økonomi");
    const small = await screen.findByRole("table", { name: "Posteringer" });
    await waitFor(() => expect(within(small).getAllByRole("row").length).toBeGreaterThan(2));
    textFilter(small, "Tekst", "Filter-tx");
    expect(await screen.findByText(/^3 posteringer passer til filtrene\. Viser de første 2/)).toBeInTheDocument();
    expect(within(small).getByText(/I alt \(3\)/)).toBeInTheDocument();
    cleanup();

    renderAt("/indstillinger?tab=moduler");
    await settle("Indstillinger");
    const box = await screen.findByRole("checkbox", { name: "Kolonnefiltre søger i alle posteringer" });
    expect(box).toBeChecked();
    fireEvent.click(box);
    await waitFor(async () => expect(await getSetting(archive.db, "finance.filter_all_transactions")).toBe(false));
    cleanup();

    await setSetting(ctx, "finance.transaction_limit", inPeriod!.n - 1);
    renderAt("/okonomi?tab=tx");
    await settle("Økonomi");
    const again = await screen.findByRole("table", { name: "Posteringer" });
    expect(await within(again).findByText("Filter-tx 1")).toBeInTheDocument();
    expect(checklistOf(again, "Debitor/Kreditor")).not.toContain("Filter-Butik");
    textFilter(again, "Tekst", "Filter-tx 3");
    expect(await within(again).findByText("Ingen posteringer passer til filtrene.")).toBeInTheDocument();
    cleanup();
    await setSetting(ctx, "finance.transaction_limit", 5000);
    await setSetting(ctx, "finance.filter_all_transactions", true);
  });
  it("posteringer: the status bar shows how many transactions are shown out of how many (13.12.2026)", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const acc = await createEntity(ctx, "account", { name: "Tællekonto" });
    const day = env.clock.today();
    for (const i of [1, 2, 3])
      await createEntity(ctx, "bank_transaction", { account_id: String(acc.id), booking_date: day, text: `Tælle-tx ${i}`, amount_minor: -100, dedupe_hash: `taelle${i}` });
    await setTransactionLimit(ctx, 2);
    const { container } = renderAt("/okonomi?tab=tx");
    await settle("Økonomi");
    const bar = container.querySelector(".statusbar") as HTMLElement;
    await waitFor(() => expect(within(bar).getByRole("status").textContent).toMatch(/^Viser 2 af \d+ posteringer$/));
    const [, shown, total] = within(bar).getByRole("status").textContent!.match(/Viser (\d+) af (\d+)/)!;
    expect(Number(shown)).toBe(2);
    expect(Number(total)).toBeGreaterThanOrEqual(3);
    // Clicking the count opens the list's settings above the status bar; raising the limit shows more.
    fireEvent.click(within(bar).getByRole("button", { name: /Viser 2 af/ }));
    const menu = await screen.findByRole("dialog", { name: "Indstillinger for posteringer" });
    const field = within(menu).getByLabelText("Højst antal posteringer") as HTMLInputElement;
    expect(field.value).toBe("2");
    fireEvent.change(field, { target: { value: "3" } });
    fireEvent.click(within(menu).getByRole("button", { name: "Gem" }));
    await waitFor(() => expect(within(bar).getByRole("status").textContent).toMatch(/^Viser 3 af \d+ posteringer$|^Viser 3 posteringer$/));
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Indstillinger for posteringer" })).toBeNull());
    cleanup();
    await setTransactionLimit(ctx, 5000);
    expect(document.querySelector(".statusbar-info")).toBeNull();
  });
  it("multi-select: choose several items (checkbox and Shift-click), move them to a room, set a role and undo; drag a selection in the tree", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const house = await createEntity(ctx, "property", { name: "Multihus", kind: "house" });
    const shed = await createEntity(ctx, "location", {
      property_id: String(house.id),
      name: "Multi-skur",
    });
    const box = await createEntity(ctx, "item", {
      name: "Multi-kasse",
      location_id: String(shed.id),
    });
    const ids: string[] = [];
    for (const n of ["Multi-A", "Multi-B", "Multi-C"])
      ids.push(String((await createEntity(ctx, "item", { name: n })).id));
    renderAt("/bolig");
    await settle("Bolig og inventar");
    fireEvent.click(screen.getByRole("button", { name: "Liste" }));
    fireEvent.change(screen.getByPlaceholderText("Søg i genstande"), {
      target: { value: "Multi-" },
    });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Vælg Multi-A" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Vælg Multi-C" }), { shiftKey: true });
    const bar = await screen.findByRole("toolbar", { name: "Handlinger for valgte genstande" });
    expect(within(bar).getByText("3 valgt")).toBeInTheDocument();
    const where = within(bar).getByLabelText("Flyt til placering") as HTMLSelectElement;
    await waitFor(() => expect([...where.options].map((o) => o.value)).toContain(String(shed.id)));
    fireEvent.change(where, { target: { value: String(shed.id) } });
    const locs = async () =>
      (
        await archive.db.select<{ location_id: string | null }>(
          `SELECT location_id FROM item WHERE id IN (?, ?, ?)`,
          ids,
        )
      ).map((r) => r.location_id);
    await waitFor(async () =>
      expect(await locs()).toEqual([String(shed.id), String(shed.id), String(shed.id)]),
    );
    fireEvent.click(await within(bar).findByRole("button", { name: "Fortryd" }));
    await waitFor(async () => expect(await locs()).toEqual([null, null, null]));
    fireEvent.change(within(bar).getByLabelText("Rolle"), { target: { value: "spare_part" } });
    await waitFor(async () =>
      expect(
        (
          await archive.db.select<{ r: string }>(
            `SELECT component_role AS r FROM item WHERE id IN (?, ?, ?)`,
            ids,
          )
        ).map((x) => x.r),
      ).toEqual(["spare_part", "spare_part", "spare_part"]),
    );
    // In the tree, dragging one of the chosen items moves all of them.
    fireEvent.click(screen.getByRole("button", { name: "Træ" }));
    fireEvent.change(await screen.findByLabelText(/Gruppér efter/), {
      target: { value: "location" },
    });
    const tree = await screen.findByRole("tree");
    const rowOf = async (t: string) => (await within(tree).findByText(t)).closest(".tree-row")!;
    await pointerDrag(await rowOf("Multi-B"), await rowOf("Multi-kasse"), async () => {
      await screen.findByText(/Slip her for at gøre 3 genstande til en hovedgenstand/);
    });
    await waitFor(async () =>
      expect(
        (
          await archive.db.select<{ p: string }>(
            `SELECT parent_item_id AS p FROM item WHERE id IN (?, ?, ?)`,
            ids,
          )
        ).map((x) => x.p),
      ).toEqual([String(box.id), String(box.id), String(box.id)]),
    );
    try {
      localStorage.removeItem("ppm.items.view");
    } catch {
      // ignore
    }
  });
});

describe("Kommunikation (migration 0020)", () => {
  it("lists cases, logs a reply that reopens a waiting case, shows contacts nested and the case on Overblik", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const kommune = await createEntity(ctx, "contact", { name: "Kommune Test", kind: "other" });
    const mette = await createEntity(ctx, "contact", { name: "Sagsbehandler Test", kind: "other", parent_id: String(kommune.id), role: "Sagsbehandler" });
    const c = await createCase(ctx, { title: "Sag om støtte", category: "municipality", contact_id: String(kommune.id), opened_date: "2026-11-01", next_date: addDays(TODAY, 3), next_action: "Svar på brev" });
    await addCaseContact(ctx, String(c.id), String(mette.id));
    await createEntry(ctx, { case_id: String(c.id), entry_date: "2026-11-02", direction: "out", channel: "digital_post", subject: "Ansøgning sendt" }, { waitForReply: true });

    const done = await createCase(ctx, { title: "Afsluttet testsag", category: "other", opened_date: "2026-10-01" });
    await archive.db.execute("UPDATE comm_case SET status = 'closed', closed_date = '2026-10-15' WHERE id = ?", [String(done.id)]);

    const { container } = renderAt("/kommunikation");
    await settle("Kommunikation");
    const row = (await screen.findByText("Sag om støtte", { selector: "td" })).closest("tr")!;
    expect(within(row).getByText("Kommune")).toBeInTheDocument();
    // Status and contacts are column filters, not dropdowns (review 3): the standard view leaves closed cases out,
    // and the Kontakter column lists the body and every contact on a case.
    expect(screen.queryByRole("combobox", { name: "Status" })).toBeNull();
    expect(screen.queryByText("Afsluttet testsag")).toBeNull();
    const cases = row.closest("table")!;
    expect(checklistOf(cases, "Kontakter")).toEqual(expect.arrayContaining(["Kommune Test", "Kommune Test › Sagsbehandler Test"]));
    fireEvent.click(screen.getByRole("button", { name: "Nulstil filtre" }));
    expect(await screen.findByText("Afsluttet testsag")).toBeInTheDocument();
    checkOnly(cases, "Kontakter", ["Kommune Test › Sagsbehandler Test"]);
    expect(screen.queryByText("Afsluttet testsag")).toBeNull();
    expect(screen.getByText("Sag om støtte", { selector: "td" })).toBeInTheDocument();
    expect(within(row).getByText("Afventer svar")).toBeInTheDocument();
    fireEvent.click(row);
    const detail = await screen.findByRole("complementary", { name: "Sag om støtte" });
    expect(await within(detail).findByText("Ansøgning sendt")).toBeInTheDocument();
    checkButtons(container, "Kommunikation");

    // Log a reply through the form: the case goes back to open.
    fireEvent.click(within(detail).getByRole("button", { name: "Modtaget" }));
    const dialog = await screen.findByRole("dialog", { name: "Modtaget henvendelse" });
    fireEvent.change(within(dialog).getByLabelText(/Emne/), { target: { value: "Svar fra kommunen" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Gem" }));
    expect(await within(detail).findByText("Svar fra kommunen")).toBeInTheDocument();
    await waitFor(async () => expect((await archive.db.select<{ status: string }>("SELECT status FROM comm_case WHERE id = ?", [String(c.id)]))[0]!.status).toBe("open"));

    // Several contacts per case, shown with the body they belong to.
    fireEvent.click(within(detail).getByRole("tab", { name: "Kontakter" }));
    expect(await within(detail).findByText("Kommune Test › Sagsbehandler Test")).toBeInTheDocument();
    expect(within(detail).getByRole("button", { name: "+ Ny person under Kommune Test" })).toBeInTheDocument();
    checkButtons(container, "Kommunikation/Kontakter");
    cleanup();

    // Lister → Virksomheder: the caseworker indented under the municipality, and a contact can be added under one.
    renderAt("/lister?liste=contact");
    await settle("Lister");
    const worker = await screen.findByText("Sagsbehandler Test", { selector: "td span.text" });
    expect((worker.closest(".tree-cell") as HTMLElement).style.paddingLeft).toBe("1.25rem");
    expect(screen.getByRole("button", { name: "Fold sammen: Kommune Test" })).toBeInTheDocument();
    fireEvent.click(screen.getByText("Kommune Test", { selector: "td, td span.text" }));
    expect(await screen.findByRole("button", { name: "+ Ny under Kommune Test" })).toBeInTheDocument();
    cleanup();

    // Overblik: the deadline within 14 days.
    renderAt("/");
    await settle("Overblik");
    const panel = (await screen.findByRole("heading", { level: 2, name: /Kommunikation/ })).closest(".panel")!;
    expect(within(panel as HTMLElement).getByText("Sag om støtte")).toBeInTheDocument();
    expect(within(panel as HTMLElement).getByText("· Svar på brev")).toBeInTheDocument();
  });
});
