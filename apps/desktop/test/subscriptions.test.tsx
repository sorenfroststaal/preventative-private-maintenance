/**
 * Ønske 31.12.2026: Økonomi › Abonnementer with payments and budget, quality and condition on components,
 * and the crisis plan's contacts – rendered in the real app shell.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { mkdtempSync } from "node:fs";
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
let netflixId = "";
const TODAY = "2026-11-24";

beforeAll(async () => {
  const now = new Date(`${TODAY}T10:00:00.000Z`);
  env = nodeEnv({ clock: { nowIso: () => now.toISOString(), today: () => localDate(now), now: () => new Date(now) } });
  archive = await createArchive(env, join(mkdtempSync(join(tmpdir(), "ppm-sub-")), "arkiv"), { appVersion: "test" });
  const ctx = makeCtx(env, archive.db, null, "ui");
  const { user: u } = await createUser(ctx, { name: "Anne", isAdmin: true });
  user = { id: String(u.id), name: "Anne", is_admin: 1, has_pin: false, pin_length: null };
  const acc = String((await createEntity(ctx, "account", { name: "Budgetkonto" })).id);
  const cat = String((await createEntity(ctx, "category", { name: "Digitalt", kind: "expense" })).id);
  let n = 0;
  const tx = (date: string, text: string, kr: number) =>
    createEntity(ctx, "bank_transaction", { account_id: acc, booking_date: date, text, amount_minor: Math.round(kr * 100), category_id: cat, dedupe_hash: `s${n++}` });
  for (const m of ["08", "09", "10", "11"]) {
    await tx(`2026-${m}-03`, `NETFLIX.COM ${m}`, -114);
    await tx(`2026-${m}-08`, `Mofibo ${m}`, -129);
  }
  netflixId = String((await createEntity(ctx, "recurring_expense", { name: "Netflix", amount_minor: 11_400, period: "month", category_id: cat })).id);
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

const sql = (q: string) => archive.db.select(q);

describe("Abonnementer (ønske 31.12.2026)", () => {
  it("adds the suggestions, links payments, puts them in the budget and filters by type", async () => {
    renderAt("/okonomi?tab=subscriptions");
    const suggestions = await screen.findByRole("table", { name: "Forslag til abonnementer" });
    fireEvent.click(await within(suggestions).findByRole("button", { name: "Tilføj Netflix som abonnement" }));
    await waitFor(async () => expect(await sql("SELECT subscription_type FROM recurring_expense WHERE name = 'Netflix'")).toEqual([{ subscription_type: "Streaming" }]));
    fireEvent.click(await screen.findByRole("button", { name: "Tilføj Mofibo som abonnement" }));
    const table = await screen.findByRole("table", { name: "Abonnementer" });
    const mofibo = (await within(table).findByText("Mofibo")).closest("tr")!;
    expect(mofibo.textContent).toContain("Lydbøger og e-bøger");
    expect(mofibo.textContent).toContain("516,00 kr. på 12 mdr.");
    expect((await screen.findByRole("group", { name: "Abonnementer i alt" })).textContent).toContain("243,00");

    fireEvent.click(within(table).getByText("Netflix"));
    const detail = await screen.findByRole("complementary", { name: "Abonnement" });
    fireEvent.click(within(detail).getByRole("tab", { name: "Posteringer" }));
    fireEvent.click(await within(detail).findByRole("button", { name: "Kobl alle 4" }));
    expect((await within(detail).findByRole("table", { name: "Koblede posteringer" })).textContent).toContain("456,00");
    expect(await sql(`SELECT count(*) AS n FROM transaction_link WHERE target_id = '${netflixId}'`)).toEqual([{ n: 4 }]);

    fireEvent.click(await screen.findByRole("button", { name: /Læg i budgettet/ }));
    await waitFor(async () => expect(await sql("SELECT amount_minor FROM budget_line")).toEqual([{ amount_minor: 24_300 }]));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Læg i budgettet/ })).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: /^Streaming \(1\)/ }));
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Abonnementer" })).queryByText("Mofibo")).toBeNull());
  });

  it("a new subscription needs a type and opens after saving", async () => {
    renderAt("/okonomi?tab=subscriptions");
    fireEvent.click(await screen.findByRole("button", { name: "Nyt abonnement" }));
    const dialog = await screen.findByRole("dialog", { name: "Nyt abonnement" });
    expect((within(dialog).getByLabelText(/^Abonnementstype/) as HTMLSelectElement).required).toBe(true);
    await within(dialog).findByRole("option", { name: "Backup" });
    fireEvent.change(within(dialog).getByLabelText(/^Navn/), { target: { value: "Sikkerhedskopi" } });
    fireEvent.change(within(dialog).getByLabelText(/^Abonnementstype/), { target: { value: "Backup" } });
    fireEvent.change(within(dialog).getByLabelText(/^Pakke/), { target: { value: "2 TB" } });
    fireEvent.change(within(dialog).getByLabelText(/^Beløb \*/), { target: { value: "600" } });
    fireEvent.change(within(dialog).getByLabelText(/^Pr\./), { target: { value: "year" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    expect(await screen.findByRole("complementary", { name: "Abonnement" })).toBeTruthy();
    expect(await sql("SELECT subscription_type, subscription_plan, amount_minor FROM recurring_expense WHERE name = 'Sikkerhedskopi'")).toEqual([{ subscription_type: "Backup", subscription_plan: "2 TB", amount_minor: 60_000 }]);
  });
});

describe("Kvalitet og stand (ønske 31.12.2026)", () => {
  it("are columns that stay empty when not filled in, and are edited on the component", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const printer = String((await createEntity(ctx, "item", { name: "Printer" })).id);
    const nozzle = String((await createEntity(ctx, "item", { name: "Dyse", parent_item_id: printer, component_role: "part", quality: 4, rating_note: "Købt brugt" })).id);
    await createEntity(ctx, "item", { name: "Rem", parent_item_id: printer, component_role: "part" });
    const { container } = renderAt("/bolig");
    fireEvent.click(await screen.findByLabelText("Vis også komponenter"));
    const cells = (name: string) => {
      const heads = [...container.querySelectorAll("table.list thead th")].map((h) => h.textContent ?? "");
      const row = [...container.querySelectorAll("table.list tbody tr")].find((r) => r.querySelector(".text")?.textContent === name)!;
      return ["Kvalitet", "Stand", "Note til kvalitet og stand"].map((h) => row.children[heads.findIndex((x) => x.startsWith(h))]!.textContent);
    };
    await waitFor(() => expect(cells("Dyse")).toEqual(["4 – God", "", "Købt brugt"]));
    expect(cells("Rem")).toEqual(["", "", ""]);
    cleanup();

    renderAt(`/bolig?id=${nozzle}`);
    const detail = await screen.findByRole("complementary", { name: "Genstand" });
    fireEvent.change(await within(detail).findByLabelText("Stand (1-5)"), { target: { value: "2" } });
    fireEvent.click(within(detail).getByRole("button", { name: "Gem" }));
    await waitFor(async () => expect(await sql("SELECT quality, condition FROM item WHERE name = 'Dyse'")).toEqual([{ quality: 4, condition: 2 }]));
    cleanup();

    renderAt(`/bolig?id=${printer}&tab=components`);
    expect(await screen.findByText("Kvalitet: 4 – God · Stand: 2 – Slidt · Købt brugt")).toBeTruthy();
    expect(screen.getByText("Rem").closest("li")!.textContent).not.toMatch(/Kvalitet|Stand/);
  });
});

describe("Beredskab › Kontakter og steder", () => {
  it("saves a new contact without the child card, and editing keeps the linked person", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    const person = String((await createEntity(ctx, "person", { name: "Mormor", household: 0, phone: "11 11 11 11" })).id);
    renderAt("/beredskab?tab=contacts");
    fireEvent.click(await screen.findByRole("button", { name: "Ny kontakt" }));
    const dialog = await screen.findByRole("dialog", { name: "Ny kontakt" });
    await within(dialog).findByRole("option", { name: "Mormor" });
    fireEvent.change(within(dialog).getByLabelText(/^Navn/), { target: { value: "Mormor Test" } });
    fireEvent.change(within(dialog).getByLabelText("Person"), { target: { value: person } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Opret" }));
    const row = (await screen.findByText("Mormor Test")).closest("tr")!;
    expect(row.textContent).toContain("11 11 11 11");
    fireEvent.click(within(row).getByRole("button", { name: "Ret" }));
    const edit = await screen.findByRole("dialog", { name: "Ret kontakt" });
    await waitFor(() => expect((within(edit).getByLabelText("Person") as HTMLSelectElement).value).toBe(person));
    fireEvent.change(within(edit).getByLabelText(/^Rolle/), { target: { value: "Bedstemor" } });
    fireEvent.click(within(edit).getByRole("button", { name: "Gem" }));
    await waitFor(async () =>
      expect(await sql("SELECT role, phone, person_id, on_child_card FROM preparedness_contact")).toEqual([{ role: "Bedstemor", phone: null, person_id: person, on_child_card: 0 }]),
    );
  });
});
