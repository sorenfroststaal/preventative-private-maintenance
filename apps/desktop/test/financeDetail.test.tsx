/**
 * Økonomi › Detaljer: the view a click on a month in the timeline opens. Expenses and income can be
 * switched on and off, are grouped by main and subcategory, categories can be ticked separately for
 * each side, the list follows, and Tilbage returns to where the user came from.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createArchive, createEntity, createUser, localDate, makeCtx, type Archive, type Env, type PublicUser } from "@ppm/core";
import { nodeEnv } from "@ppm/core/node";

vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => undefined }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => [] }));

import { createQueryClient } from "../src/app/queryClient";
import { SessionContext, type Session } from "../src/app/session";
import { FinanceDetail, periodLabel } from "../src/pages/FinanceDetail";

let env: Env;
let archive: Archive;
let user: PublicUser;
const TODAY = "2026-12-03";

beforeAll(async () => {
  const now = new Date(`${TODAY}T10:00:00.000Z`);
  env = nodeEnv({ clock: { nowIso: () => now.toISOString(), today: () => localDate(now), now: () => new Date(now) } });
  archive = await createArchive(env, join(mkdtempSync(join(tmpdir(), "ppm-fd-")), "arkiv"), { appVersion: "test" });
  const ctx = makeCtx(env, archive.db, null, "ui");
  const { user: u } = await createUser(ctx, { name: "Anne", isAdmin: true });
  user = { id: String(u.id), name: "Anne", is_admin: 1, has_pin: false, pin_length: null };
  const acc = String((await createEntity(ctx, "account", { name: "Lønkonto" })).id);
  const cat = async (name: string, kind: "expense" | "income", parent_id?: string) => String((await createEntity(ctx, "category", { name, kind, ...(parent_id ? { parent_id } : {}) })).id);
  const ins = await cat("Sikringer", "expense");
  const car = await cat("Bilsikring", "expense", ins);
  const house = await cat("Husstandssikring", "expense", ins);
  const loan = await cat("Afdrag", "expense");
  const fun = await cat("Hobbyer", "expense");
  const salary = await cat("Lønindtægt", "income");
  const kids = await cat("Børneydelse", "income");
  let n = 0;
  for (const [d, a, c, text] of [
    ["2026-06-01", 2000000, salary, "Løn juni"],
    ["2026-06-20", 350000, kids, "Børneydelse kvartal"],
    ["2026-06-02", -60000, car, "Bilsikring juni"],
    ["2026-06-03", -40000, house, "Husstand juni"],
    ["2026-06-05", -300000, loan, "Afdrag juni"],
    ["2026-06-09", -25000, fun, "Modelfly"],
    ["2026-06-12", -5000, null, "Kiosk"],
    ["2026-05-15", -77700, fun, "Maj-hobby"],
  ] as const) {
    n++;
    await archive.db.execute("INSERT INTO bank_transaction (id, account_id, booking_date, text, amount_minor, category_id, dedupe_hash) VALUES (?, ?, ?, ?, ?, ?, ?)", [`t${n}`, acc, d, text, a, c, `h${n}`]);
  }
});

afterEach(cleanup);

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
        <MemoryRouter initialEntries={["/", path]} initialIndex={1}>
          <Routes>
            <Route path="/" element={<h1>Overblik</h1>} />
            <Route path="/okonomi/detaljer" element={<FinanceDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </SessionContext.Provider>,
  );
}

const kpis = (c: HTMLElement) => [...c.querySelectorAll(".kpi")].map((k) => k.textContent);
const listTexts = () => within(screen.getByRole("table", { name: "Posteringer i perioden" })).queryAllByRole("row").slice(1, -1).map((r) => (r as HTMLTableRowElement).cells[1]?.textContent);

describe("Økonomi › Detaljer", () => {
  it("period labels", () => {
    expect(periodLabel("2026-06-01", "2026-06-30")).toBe("juni 2026");
    expect(periodLabel("2026-01-01", "2026-12-31")).toBe("2026");
    expect(periodLabel(null, null)).toBe("Alle perioder");
  });

  it("shows the month's expenses and income by category and as a list; switches sides, ticks categories per side and goes back", async () => {
    const { container } = renderAt("/okonomi/detaljer?fra=2026-06-01&til=2026-06-30");
    expect(await screen.findByRole("heading", { level: 1, name: "Udgifter og indtægter · juni 2026" })).toBeInTheDocument();
    await waitFor(() => expect(kpis(container)[0]).toMatch(/4\.300,00 kr\.Udgifter · 5 posteringer/));
    expect(kpis(container)[1]).toMatch(/23\.500,00 kr\.Indtægter · 2 posteringer/);
    expect(kpis(container)[2]).toMatch(/^19\.200,00 kr\.Netto \(overskud\)/);

    // Main categories largest first; "Sikringer" opens to show its subcategories.
    const exp = screen.getByRole("table", { name: "Udgifter pr. kategori" });
    const names = () => [...exp.querySelectorAll("tbody .fd-cat-name")].map((e) => e.textContent);
    expect(names()).toEqual(["Afdrag", "Sikringer", "Hobbyer", "Uden kategori"]);
    fireEvent.click(within(exp).getByRole("button", { name: "Vis underkategorier til Sikringer" }));
    expect(names()).toEqual(["Afdrag", "Sikringer", "Bilsikring", "Husstandssikring", "Hobbyer", "Uden kategori"]);
    expect(listTexts()).toHaveLength(7);
    expect(listTexts()).not.toContain("Maj-hobby");

    // Only insurance and loans as expenses, only child benefit as income.
    fireEvent.click(within(exp).getByRole("checkbox", { name: "Vis kun Sikringer" }));
    fireEvent.click(within(exp).getByRole("checkbox", { name: "Vis kun Afdrag" }));
    const inc = screen.getByRole("table", { name: "Indtægter pr. kategori" });
    fireEvent.click(within(inc).getByRole("checkbox", { name: "Vis kun Børneydelse" }));
    await waitFor(() => expect(kpis(container)[0]).toMatch(/4\.000,00 kr\.Udgifter \(valgte kategorier\) · 3 posteringer/));
    expect(kpis(container)[1]).toMatch(/3\.500,00 kr\.Indtægter \(valgte kategorier\) · 1 posteringer/);
    // A subcategory of a chosen category is ticked and locked.
    expect(within(exp).getByRole("checkbox", { name: "Vis kun Bilsikring" })).toBeChecked();
    expect(within(exp).getByRole("checkbox", { name: "Vis kun Bilsikring" })).toBeDisabled();
    expect(listTexts().sort()).toEqual(["Afdrag juni", "Bilsikring juni", "Børneydelse kvartal", "Husstand juni"]);

    // Switch income off: only expenses remain, and no net figure.
    fireEvent.click(screen.getByRole("button", { name: "Indtægter", pressed: true }));
    await waitFor(() => expect(screen.queryByRole("table", { name: "Indtægter pr. kategori" })).toBeNull());
    expect(kpis(container)).toHaveLength(1);
    expect(listTexts().sort()).toEqual(["Afdrag juni", "Bilsikring juni", "Husstand juni"]);

    // Reset the categories, then step back a month.
    fireEvent.click(screen.getByRole("button", { name: "Nulstil kategorier" }));
    await waitFor(() => expect(listTexts()).toHaveLength(5));
    fireEvent.click(screen.getByRole("button", { name: "Forrige periode" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Udgifter og indtægter · maj 2026" })).toBeInTheDocument();
    await waitFor(() => expect(listTexts()).toEqual(["Maj-hobby"]));

    // Every period.
    fireEvent.click(screen.getByRole("checkbox", { name: "Alle perioder" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Udgifter og indtægter · Alle perioder" })).toBeInTheDocument();
    await waitFor(() => expect(listTexts()).toHaveLength(6));

    fireEvent.click(screen.getByRole("button", { name: "Tilbage" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Overblik" })).toBeInTheDocument();
  });
});
