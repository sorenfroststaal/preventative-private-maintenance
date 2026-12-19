/**
 * Ønske 19.12.2026: faste udgifter fundet i posteringerne og prisstigninger, afdragsplan for lån, værdi og
 * garantier, målere, dokumenter pr. skatteår og årsrapporten – rendered in the real app shell.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createArchive, createEntity, createUser, localDate, makeCtx, type Archive, type Env, type PublicUser } from "@ppm/core";
import { nodeEnv } from "@ppm/core/node";

vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => undefined }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => [] }));

import { createQueryClient } from "../src/app/queryClient";
import { SessionContext, type Session } from "../src/app/session";
import { Shell } from "../src/layout/Shell";

let env: Env;
let archive: Archive;
let user: PublicUser;
let loanId = "";
const TODAY = "2026-11-24";

beforeAll(async () => {
  const now = new Date(`${TODAY}T10:00:00.000Z`);
  env = nodeEnv({ clock: { nowIso: () => now.toISOString(), today: () => localDate(now), now: () => new Date(now) } });
  archive = await createArchive(env, join(mkdtempSync(join(tmpdir(), "ppm-eco-")), "arkiv"), { appVersion: "test" });
  const ctx = makeCtx(env, archive.db, null, "ui");
  const { user: u } = await createUser(ctx, { name: "Anne", isAdmin: true });
  user = { id: String(u.id), name: "Anne", is_admin: 1, has_pin: false, pin_length: null };
  const acc = String((await createEntity(ctx, "account", { name: "Budgetkonto" })).id);
  let n = 0;
  const tx = (date: string, text: string, kr: number) =>
    createEntity(ctx, "bank_transaction", { account_id: acc, booking_date: date, text, amount_minor: Math.round(kr * 100), dedupe_hash: `e${n++}` });
  for (const m of ["05", "06", "07", "08", "09", "10", "11"]) {
    await tx(`2026-${m}-03`, `Musiktjeneste ${m}`, -109);
    await tx(`2026-${m}-08`, `Avisabonnement ${m}`, m < "10" ? -199 : -229);
  }
  await createEntity(ctx, "recurring_expense", { name: "Avisabonnement", amount_minor: 19_900, period: "month" });
  loanId = String((await createEntity(ctx, "loan", { name: "Billån", balance_minor: 6_000_000, balance_date: "2026-01-01", interest_rate: 6, payment_minor: 200_000, payment_period: "month" })).id);
  await createEntity(ctx, "item", { name: "Køleskab", category: "Hvidevarer", purchase_price_minor: 800_000, purchase_date: "2021-11-24", warranty_until: "2026-12-15" });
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
        <MemoryRouter initialEntries={[path]}>
          <Shell />
        </MemoryRouter>
      </QueryClientProvider>
    </SessionContext.Provider>,
  );
}

describe("Økonomi og hjem (ønske 19.12.2026)", () => {
  it("Faste udgifter: a price increase is shown and accepted, and a found subscription is created", async () => {
    renderAt("/okonomi?tab=recurring");
    const warning = await screen.findByRole("status", { name: "Prisstigninger" });
    expect(warning.textContent).toContain("Avisabonnement");
    expect(warning.textContent).toContain("+15,1 %");
    fireEvent.click(within(warning).getByRole("button", { name: "Ret beløbet" }));
    await waitFor(async () => expect((await archive.db.select("SELECT amount_minor FROM recurring_expense WHERE name = 'Avisabonnement'"))[0]).toEqual({ amount_minor: 22_900 }));
    await waitFor(() => expect(screen.queryByRole("status", { name: "Prisstigninger" })).toBeNull());
    const found = await screen.findByRole("table", { name: "Mulige faste udgifter" });
    const row = within(found).getByText("Musiktjeneste").closest("tr")!;
    fireEvent.click(within(row).getByRole("button", { name: "Opret" }));
    await waitFor(async () => expect(await archive.db.select("SELECT name, amount_minor, period FROM recurring_expense WHERE name = 'Musiktjeneste'")).toEqual([{ name: "Musiktjeneste", amount_minor: 10_900, period: "month" }]));
  });

  it("Lån: the repayment plan shows the payoff date and what an extra payment saves", async () => {
    renderAt(`/okonomi?tab=loans&id=${loanId}`);
    const detail = await screen.findByRole("complementary", { name: "Lån" });
    fireEvent.click(within(detail).getByRole("tab", { name: "Afdragsplan" }));
    expect(await within(detail).findByText(/Lånet er betalt ud/)).toBeTruthy();
    expect(within(detail).getByRole("table", { name: "Afdragsplan pr. år" }).querySelectorAll("tbody tr").length).toBeGreaterThan(1);
    fireEvent.change(within(detail).getByLabelText(/Ekstra afdrag pr\. måned/), { target: { value: "1.000" } });
    expect((await within(detail).findByText(/du sparer ca\./)).textContent).toMatch(/Med 1\.000,00 kr\. ekstra/);
  });

  it("Værdi og garantier: value now, a warranty that ends soon and totals", async () => {
    renderAt("/bolig?tab=value");
    const table = await screen.findByRole("table", { name: "Værdi og garantier" });
    await within(table).findByText("Køleskab");
    const row = within(table).getByText("Køleskab").closest("tr")!;
    expect(row.textContent).toContain("10 år");
    expect(row.textContent).toMatch(/4\.000,00/);
    expect(row.textContent).toContain("Udløber snart");
    expect(await screen.findByText(/1 garanti udløber inden for 60 dage/)).toBeTruthy();
  });

  it("Målere: a meter is created, read twice and shows use per year; a lower reading is refused", async () => {
    renderAt("/bolig?tab=meters");
    fireEvent.click(await screen.findByRole("button", { name: "Ny måler" }));
    const dialog = await screen.findByRole("dialog", { name: "Ny måler" });
    fireEvent.change(within(dialog).getByLabelText("Vælg type af måler"), { target: { value: "water" } });
    await waitFor(() => expect((within(dialog).getByLabelText(/^Enhed/) as HTMLInputElement).value).toBe("m³"));
    fireEvent.click(within(dialog).getByRole("button", { name: /Opret|Gem/ }));
    const detail = await screen.findByRole("complementary", { name: "Måler" });
    const form = within(detail).getByRole("form", { name: "Ny aflæsning" });
    const read = async (date: string, value: string) => {
      fireEvent.change(within(form).getByLabelText("Dato"), { target: { value: date } });
      fireEvent.change(within(form).getByLabelText(/Tællerstand/), { target: { value } });
      fireEvent.click(within(form).getByRole("button", { name: "Gem aflæsning" }));
    };
    await read("2026-01-01", "100");
    await within(detail).findByText("100 m³");
    await read("2026-11-01", "180,5");
    await within(detail).findByText("80,5 m³");
    await read("2026-11-20", "90");
    expect(await screen.findByText(/lavere end aflæsningen før/)).toBeTruthy();
    fireEvent.click(within(detail).getByRole("tab", { name: "Forbrug pr. år" }));
    const use = await within(detail).findByRole("table", { name: "Forbrug pr. år" });
    expect(use.textContent).toContain("2026");
    expect(use.textContent).toContain("80,5 m³");
  });

  it("Eksport: the annual report shows the year and is saved as a PDF", async () => {
    renderAt("/eksport");
    const report = await screen.findByLabelText("Årsrapport 2026");
    expect(report.textContent).toContain("Vedligehold");
    expect(report.textContent).toContain("Vandmåler");
    fireEvent.click(screen.getByRole("button", { name: "Gem som PDF" }));
    const path = archive.path("eksport", "aarsrapport-2026.pdf");
    await waitFor(() => expect(existsSync(path)).toBe(true));
  });
});
