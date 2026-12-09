/**
 * The timeline on Overblik (AFVIGELSER F59): renders the combined chart with a text summary, adds data
 * elements by button and by drag and drop with a display choice, toggles series, changes period and
 * bucket size, shows a table and saves layouts in the archive.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createArchive, createEntity, createUser, listTimelineLayouts, localDate, makeCtx, activeTimelineLayout, type Archive, type Env, type PublicUser } from "@ppm/core";
import { nodeEnv } from "@ppm/core/node";

vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => undefined }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => [] }));

import { createQueryClient } from "../src/app/queryClient";
import { SessionContext, type Session } from "../src/app/session";
import { TimelinePanel } from "../src/components/timeline/TimelinePanel";
import { assignAxes } from "../src/components/timeline/TimelineChart";
import { bucketShort, colorCss, formatTick, niceTicks, seriesColors, smoothPath } from "../src/components/timeline/chartMath";

let env: Env;
let archive: Archive;
let user: PublicUser;
const TODAY = "2026-11-24";

beforeAll(async () => {
  const now = new Date(`${TODAY}T10:00:00.000Z`);
  env = nodeEnv({ clock: { nowIso: () => now.toISOString(), today: () => localDate(now), now: () => new Date(now) } });
  archive = await createArchive(env, join(mkdtempSync(join(tmpdir(), "ppm-tl-")), "arkiv"), { appVersion: "test" });
  const ctx = makeCtx(env, archive.db, null, "ui");
  const { user: u } = await createUser(ctx, { name: "Anne", isAdmin: true });
  user = { id: String(u.id), name: "Anne", is_admin: 1, has_pin: false, pin_length: null };
  const acc = String((await createEntity(ctx, "account", { name: "Lønkonto" })).id);
  const cat = String((await createEntity(ctx, "category", { name: "Hobbyer", kind: "expense" })).id);
  let n = 0;
  for (const [d, a] of [
    ["2026-09-03", -45000],
    ["2026-10-07", -120000],
    ["2026-11-02", 2500000],
    ["2026-11-12", -80000],
  ] as const) {
    n++;
    await archive.db.execute("INSERT INTO bank_transaction (id, account_id, booking_date, text, amount_minor, category_id, dedupe_hash) VALUES (?, ?, ?, ?, ?, ?, ?)", [`t${n}`, acc, d, `Post ${n}`, a, a < 0 ? cat : null, `h${n}`]);
  }
});

afterEach(cleanup);

function renderPanel() {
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
        <MemoryRouter initialEntries={["/"]}>
          <Routes>
            <Route path="/" element={<TimelinePanel />} />
            <Route path="/okonomi/detaljer" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </SessionContext.Provider>,
  );
}

function Where() {
  const l = useLocation();
  return <p data-testid="where">{`${l.pathname}${l.search}`}</p>;
}

const chart = () => screen.findByRole("img", { name: /^Tidslinje: / });

/** Every icon-only button has aria-label and title (spec 04 Visuel stil). */
function checkButtons(container: HTMLElement) {
  for (const b of container.ownerDocument.querySelectorAll("button")) {
    const text = b.textContent?.trim();
    if (!text) {
      expect(b.getAttribute("aria-label"), b.outerHTML.slice(0, 80)).toBeTruthy();
      expect(b.getAttribute("title"), b.outerHTML.slice(0, 80)).toBeTruthy();
    }
  }
}

describe("chart helpers", () => {
  it("ticks, labels, colours, axes and smooth paths", () => {
    expect(niceTicks(0, 95)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceTicks(-30, 70)).toContain(0);
    expect(formatTick(150000000, "money")).toBe("1,5 mio.");
    expect(formatTick(1250000, "money")).toBe("12.500");
    expect(bucketShort({ key: "2027-01", start: "2027-01-01", end: "2027-01-31" }, false)).toBe("jan 27");
    expect(bucketShort({ key: "2026-W48", start: "2026-11-23", end: "2026-11-29" }, false)).toBe("u48");
    expect(colorCss("module:finance")).toBe("var(--c-finance)");
    expect(colorCss("#ff0000")).toBe("#ff0000");
    const base = { params: {}, label: null, display: "line" as const, axis: "auto" as const, cumulative: false, dashed: false, smooth: true, visible: true };
    // Two series from the same module get different colours; an own colour wins.
    const c = seriesColors(
      [
        { ...base, id: "a", source: "x", color: null },
        { ...base, id: "b", source: "y", color: null },
        { ...base, id: "c", source: "z", color: "#123456" },
      ],
      { a: "home", b: "home", c: "home" },
    );
    expect(c.a).toBe("var(--c-home)");
    expect(c.b).not.toBe("var(--c-home)");
    expect(c.c).toBe("#123456");
    const axes = assignAxes([
      { cfg: { ...base, id: "m", source: "finance.expense", color: null }, unit: "money" },
      { cfg: { ...base, id: "k", source: "tasks.completed", color: null }, unit: "count" },
      { cfg: { ...base, id: "f", source: "tasks.due", color: null, axis: "left" }, unit: "count" },
    ]);
    expect(axes).toEqual({ m: "left", k: "right", f: "left" });
    // Monotone: no control point goes above the highest point for a peak.
    const d = smoothPath([
      [0, 50],
      [10, 0],
      [20, 50],
      [30, 40],
    ]);
    expect(d.startsWith("M0.0,50.0 C")).toBe(true);
    expect(Math.min(...d.match(/-?\d+\.\d/g)!.map(Number).filter((_, i) => i % 2 === 1))).toBeGreaterThanOrEqual(0);
  });
});

describe("timeline on Overblik", () => {
  it("shows the default layout as a combined chart with a text summary, legend toggles and a table", async () => {
    const { container } = renderPanel();
    const svg = await chart();
    expect(svg.getAttribute("aria-label")).toMatch(/^Tidslinje: Økonomi\. Udgifter: dec 25 0,00 kr\., .*sep 450,00 kr\., okt 1\.200,00 kr\., nov 800,00 kr\./);
    expect(svg.querySelectorAll("rect.ot-bar").length).toBeGreaterThan(0);
    expect(svg.querySelector(".ot-area path.ot-area-fill")).not.toBeNull();
    expect(svg.querySelector(".ot-series.dashed")).not.toBeNull(); // the budget line
    checkButtons(container);

    // Hide "Udgifter" from the legend: the summary no longer has it, and the layout is now unsaved.
    fireEvent.click(screen.getByRole("button", { name: "Udgifter" }));
    await waitFor(async () => expect((await chart()).getAttribute("aria-label")).not.toMatch(/Udgifter:/));
    expect(screen.getByText("Ikke gemt")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Fortryd" }));
    await waitFor(async () => expect((await chart()).getAttribute("aria-label")).toMatch(/Udgifter:/));

    // Period and bucket size.
    fireEvent.click(screen.getByRole("button", { name: "3 mdr." }));
    await waitFor(async () => expect((await chart()).getAttribute("aria-label")).toMatch(/Udgifter: sep 26 450,00 kr\., okt 1\.200,00 kr\., nov 800,00 kr\./));
    fireEvent.click(screen.getByRole("button", { name: "Kvartal" }));
    await waitFor(async () => expect((await chart()).getAttribute("aria-label")).toMatch(/Udgifter: K3 26 450,00 kr\., K4 26 2\.000,00 kr\./));

    // Table view.
    fireEvent.click(screen.getByRole("button", { name: "Vis som tabel" }));
    const table = await screen.findByRole("table");
    expect(within(table).getByRole("cell", { name: "4. kvartal 2026" })).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: "Netto" })).toBeInTheDocument();

    // Keyboard: arrows show the tooltip for a period.
    fireEvent.click(screen.getByRole("button", { name: "Vis som tabel" }));
    const wrap = (await chart()).closest(".ot-chart") as HTMLElement;
    fireEvent.keyDown(wrap, { key: "End" });
    expect(await screen.findByRole("status")).toHaveTextContent(/4\. kvartal 2026.*Udgifter2\.000,00 kr\./);
  });

  it("from/to dates at the top choose any period (09.12.2026)", async () => {
    renderPanel();
    await chart();
    expect(screen.getByLabelText("Fra dato")).toHaveValue("2025-12-01");
    expect(screen.getByLabelText("Til dato")).toHaveValue("2026-11-30");
    fireEvent.change(screen.getByLabelText("Fra dato"), { target: { value: "2026-10-01" } });
    fireEvent.change(screen.getByLabelText("Til dato"), { target: { value: "2026-10-31" } });
    await waitFor(async () => expect((await chart()).getAttribute("aria-label")).toMatch(/Udgifter: okt 26 1\.200,00 kr\.\./));
    expect(screen.getByRole("button", { name: "12 mdr." })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("Ikke gemt")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "12 mdr." }));
    await waitFor(() => expect(screen.getByLabelText("Fra dato")).toHaveValue("2025-12-01"));
  });

  it("the legend of bar series is not cut off, and 'Skjul kategorier uden punkter' leaves out empty series (09.12.2026)", async () => {
    renderPanel();
    await chart();
    fireEvent.change(screen.getByLabelText("Visning"), { target: { value: "default-activity" } });
    const legend = await screen.findByRole("group", { name: "Serier" });
    const done = await within(legend).findByRole("button", { name: "Udførte opgaver" });
    // The display is a class of its own: the app's global ".bar" (a progress bar, 8px high) no longer applies.
    expect(done.classList.contains("bar")).toBe(false);
    expect(done.classList.contains("ot-d-bar")).toBe(true);
    // Nothing happened in the test archive's activity: every series is empty and is left out.
    fireEvent.click(screen.getByLabelText("Skjul kategorier uden punkter"));
    await waitFor(() => expect(within(legend).queryByRole("button", { name: "Udførte opgaver" })).toBeNull());
    expect(within(legend).queryByRole("button", { name: "Arbejdsordrer" })).toBeNull();
    fireEvent.click(screen.getByLabelText("Skjul kategorier uden punkter"));
    expect(await within(legend).findByRole("button", { name: "Udførte opgaver" })).toBeInTheDocument();
    // Back to the default layout for the other tests.
    fireEvent.change(screen.getByLabelText("Visning"), { target: { value: "default-finance" } });
    await waitFor(async () => expect((await chart()).getAttribute("aria-label")).toMatch(/^Tidslinje: Økonomi/));
  });

  it("a click on a month (or Enter) opens the expense/income detail view for that month", async () => {
    renderPanel();
    const svg = await chart();
    expect(screen.getByText(/Klik på en måned for detaljer/)).toBeInTheDocument();
    const wrap = svg.closest(".ot-chart") as HTMLElement;
    fireEvent.keyDown(wrap, { key: "End" });
    expect(await screen.findByRole("status")).toHaveTextContent(/november 2026.*Klik for detaljer/);
    fireEvent.keyDown(wrap, { key: "Enter" });
    expect((await screen.findByTestId("where")).textContent).toBe("/okonomi/detaljer?fra=2026-11-01&til=2026-11-30");
  });

  it("the person filter limits the money series and is passed on to the detail view", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const kid = String((await createEntity(ctx, "person", { name: "Tidslinjebarn" })).id);
    renderPanel();
    await chart();
    fireEvent.click(await screen.findByText("Alle personer"));
    fireEvent.click(await screen.findByLabelText("Tidslinjebarn"));
    expect(await screen.findByText("Tidslinjebarn", { selector: "summary" })).toBeInTheDocument();
    // Nothing belongs to the child yet: November has no expenses.
    const wrap = (await chart()).closest(".ot-chart") as HTMLElement;
    fireEvent.keyDown(wrap, { key: "End" });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/november 2026.*Udgifter0,00 kr\./));
    fireEvent.keyDown(wrap, { key: "Enter" });
    expect((await screen.findByTestId("where")).textContent).toBe(`/okonomi/detaljer?fra=2026-11-01&til=2026-11-30&personer=${kid}`);
  });

  it("a mouse click on the chart picks the month under the pointer", async () => {
    renderPanel();
    const svg = await chart();
    const hit = svg.querySelector("rect.ot-hit.pickable")!;
    expect(hit).not.toBeNull();
    // jsdom has no layout: the SVG's box is 0 wide, so the pointer lands on the first month.
    fireEvent.mouseDown(hit, { clientX: 0 });
    fireEvent.mouseUp(hit, { clientX: 0 });
    expect((await screen.findByTestId("where")).textContent).toBe("/okonomi/detaljer?fra=2025-12-01&til=2025-12-31");
  });

  it("adds a data element by drag and drop and by button, chooses the display and saves the layout", async () => {
    const { container } = renderPanel();
    await chart();
    fireEvent.click(screen.getByRole("button", { name: "Tilpas tidslinjen" }));
    const palette = await screen.findByRole("complementary", { name: "Dataelementer" });
    checkButtons(container);

    // Drag "Kategori" into the chart.
    const chip = within(palette).getByText("Kategori").closest(".ot-chip") as HTMLElement;
    const store: Record<string, string> = {};
    const dataTransfer = {
      setData: (k: string, v: string) => (store[k] = v),
      getData: (k: string) => store[k] ?? "",
      get types() {
        return Object.keys(store);
      },
      effectAllowed: "",
      dropEffect: "",
    };
    fireEvent.dragStart(chip, { dataTransfer });
    const stage = container.querySelector(".ot-stage") as HTMLElement;
    fireEvent.dragOver(stage, { dataTransfer });
    expect(await screen.findByText("Slip for at tilføje til tidslinjen")).toBeInTheDocument();
    fireEvent.drop(stage, { dataTransfer });
    const dialog = await screen.findByRole("dialog", { name: "Tilføj Kategori" });
    fireEvent.change(within(dialog).getByLabelText("Kategori"), { target: { value: (await archive.db.select<{ id: string }>("SELECT id FROM category WHERE name = 'Hobbyer'"))[0]!.id } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Område" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Hindbær" }));
    fireEvent.click(within(dialog).getByLabelText("Løbende total (kumuleret)"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Tilføj til tidslinjen" }));
    await waitFor(async () => expect((await chart()).getAttribute("aria-label")).toMatch(/Kategori: Hobbyer: dec 25 0,00 kr\., .*okt 1\.650,00 kr\., nov 2\.450,00 kr\./));

    // Add policy renewals as markers with the button.
    fireEvent.click(within(palette).getByRole("button", { name: "Tilføj Forsikringer" }));
    const d2 = await screen.findByRole("dialog", { name: "Tilføj Forsikringer" });
    expect(within(d2).getByRole("button", { name: "Markører" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(d2).getByRole("button", { name: "Tilføj til tidslinjen" }));
    await waitFor(async () => expect((await chart()).getAttribute("aria-label")).toMatch(/Forsikringer: 0 begivenheder/));

    // Save as a new layout: stored in the archive and chosen for this user.
    fireEvent.click(screen.getByRole("button", { name: "Gem som ny…" }));
    const saveDialog = await screen.findByRole("dialog", { name: "Gem som ny visning" });
    fireEvent.change(within(saveDialog).getByLabelText("Navn"), { target: { value: "Fritid og forsikring" } });
    fireEvent.click(within(saveDialog).getByRole("button", { name: "Gem" }));
    await waitFor(async () => expect((await listTimelineLayouts(archive.db)).map((l) => l.name)).toContain("Fritid og forsikring"));
    const stored = (await listTimelineLayouts(archive.db)).find((l) => l.name === "Fritid og forsikring")!;
    expect(stored.series.find((s) => s.source === "finance.category")).toMatchObject({ display: "area", color: "module:health", cumulative: true });
    expect(stored.series.find((s) => s.source === "events.policy")).toMatchObject({ display: "markers" });
    await waitFor(async () => expect((await activeTimelineLayout(archive.db, user.id)).id).toBe(stored.id));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Visning" })).toHaveValue(stored.id));
    expect(screen.queryByText("Ikke gemt")).not.toBeInTheDocument();

    // Remove a series in the editor and switch back to the first layout.
    fireEvent.click(screen.getByRole("button", { name: "Fjern Forsikringer" }));
    expect(screen.getByText("Ikke gemt")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Visning" }), { target: { value: "default-finance" } });
    await waitFor(async () => expect((await chart()).getAttribute("aria-label")).toMatch(/^Tidslinje: Økonomi/));
  });
});
