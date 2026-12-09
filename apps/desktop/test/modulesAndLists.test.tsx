/**
 * Wish 05.12.2026: modules can be switched off under Indstillinger › Moduler, and every dropdown is
 * backed by a list that can be edited under Lister (free values as value lists, fixed codes under
 * Faste værdier, where they can be renamed and hidden).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BBR_LISTS, createArchive, createUser, ENTITY_TYPES, getEnabledModules, localDate, makeCtx, setCodeListLabel, setModuleEnabled, setSetting, type Archive, type Env, type PublicUser } from "@ppm/core";
import { nodeEnv } from "@ppm/core/node";

vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => undefined }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => [] }));

import { createQueryClient } from "../src/app/queryClient";
import { SessionContext, type Session } from "../src/app/session";
import { Shell } from "../src/layout/Shell";
import { COMPONENT_FIELDS, fieldsFor, optionLabel, POLICY_KIND, type FieldDef } from "../src/lib/entityFields";
import { CODE_LISTS } from "../src/lib/codeLists";
import { codeListKeyOf } from "../src/lib/codeListStore";

let env: Env;
let archive: Archive;
let user: PublicUser;

beforeAll(async () => {
  const now = new Date("2026-11-24T10:00:00.000Z");
  env = nodeEnv({ clock: { nowIso: () => now.toISOString(), today: () => localDate(now), now: () => new Date(now) } });
  archive = await createArchive(env, join(mkdtempSync(join(tmpdir(), "ppm-modules-")), "arkiv"), { appVersion: "test" });
  const { user: u } = await createUser(makeCtx(env, archive.db, null, "ui"), { name: "Anne", isAdmin: true });
  user = { id: String(u.id), name: "Anne", is_admin: 1, has_pin: false, pin_length: null };
});

afterEach(async () => {
  cleanup();
  // Every test starts with all modules on and no own names.
  const ctx = makeCtx(env, archive.db, user.id, "ui");
  await setSetting(ctx, "modules.enabled", {});
  await setSetting(ctx, "lists.codes", {});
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

describe("Indstillinger › Moduler", () => {
  it("switching a module off removes it from the menu and its page says it is off; switching it on brings it back", async () => {
    renderAt("/indstillinger?tab=moduler");
    const nav = screen.getByRole("navigation", { name: "Hovedmenu" });
    expect(within(nav).getByRole("link", { name: /Bil/ })).toBeInTheDocument();
    const sw = await screen.findByRole("switch", { name: /Bil/ });
    expect(sw).toBeChecked();
    fireEvent.click(sw);
    await waitFor(() => expect(within(nav).queryByRole("link", { name: /Bil/ })).toBeNull());
    expect((await getEnabledModules(archive.db)).vehicle).toBe(false);
    // Overblik, Lister and Indstillinger have no switch.
    expect(screen.queryByRole("switch", { name: /Overblik|Lister|Indstillinger/ })).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: /Bil/ }));
    await waitFor(() => expect(within(nav).getByRole("link", { name: /Bil/ })).toBeInTheDocument());
  });

  it("a switched-off module's page and calendar types are hidden", async () => {
    await setModuleEnabled(makeCtx(env, archive.db, user.id, "ui"), "finance", false);
    renderAt("/okonomi");
    expect(await screen.findByText("Modulet er slået fra.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Slå det til under Indstillinger/ })).toBeInTheDocument();
    cleanup();
    renderAt("/kalender");
    const chips = await screen.findByRole("group", { name: "Vis på kalender og tidslinje" });
    expect(within(chips).getByRole("button", { name: /Arbejdsordrer/ })).toBeInTheDocument();
    await waitFor(() => expect(within(chips).queryByRole("button", { name: "Lån" })).toBeNull());
    expect(within(chips).queryByRole("button", { name: /Faste udgifter/ })).toBeNull();
  });

  it("the overview leaves out the panels of switched-off modules", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    renderAt("/");
    expect(await screen.findByRole("heading", { name: /Økonomi denne måned/ })).toBeInTheDocument();
    cleanup();
    await setModuleEnabled(ctx, "finance", false);
    await setModuleEnabled(ctx, "ai", false);
    renderAt("/");
    expect(await screen.findByRole("heading", { name: /Mangler oplysninger/ })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Økonomi denne måned/ })).toBeNull();
    expect(screen.queryByRole("heading", { name: /AI-indbakke/ })).toBeNull();
  });
});

describe("every dropdown is backed by an editable list", () => {
  it("every fixed-value dropdown in the forms is under Lister › Faste værdier (yes/no and official BBR codes excepted)", () => {
    const bbr = new Set(Object.keys(BBR_LISTS));
    const selects: { where: string; f: FieldDef }[] = [
      ...ENTITY_TYPES.flatMap((t) => fieldsFor(t).filter((f) => f.type === "select").map((f) => ({ where: `${t}.${f.key}`, f }))),
      ...COMPONENT_FIELDS.filter((f) => f.type === "select").map((f) => ({ where: `component.${f.key}`, f })),
    ];
    expect(selects.length).toBeGreaterThan(20);
    const missing = selects
      .filter(({ f }) => !bbr.has(f.key))
      .filter(({ f }) => !f.options!.every(([k]) => k === "0" || k === "1"))
      .filter(({ f }) => !codeListKeyOf(f.options!))
      .map(({ where }) => where);
    expect(missing).toEqual([]);
    // Keys are unique, and every list has values.
    expect(new Set(CODE_LISTS.map((l) => l.key)).size).toBe(CODE_LISTS.length);
    for (const l of CODE_LISTS) expect(l.options.length, l.key).toBeGreaterThan(1);
  });

  it("an own name is used in the dropdowns and labels, and a hidden value is not offered", async () => {
    const ctx = makeCtx(env, archive.db, user.id, "ui");
    await setCodeListLabel(ctx, "policy.kind", "car", "Bilforsikring");
    renderAt("/lister?tab=codes");
    const nav = await screen.findByRole("navigation", { name: "Faste værdilister" });
    fireEvent.click(within(nav).getByRole("button", { name: "Policetyper" }));
    expect(await screen.findByRole("heading", { name: "Policetyper" })).toBeInTheDocument();
    expect(screen.getByLabelText("Eget navn for Bil")).toHaveValue("Bilforsikring");
    expect(optionLabel(POLICY_KIND, "car")).toBe("Bilforsikring");
    // Hide "Rejse".
    fireEvent.click(screen.getByRole("checkbox", { name: "Vis Rejse i rullelister" }));
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Vis Rejse i rullelister" })).not.toBeChecked());
    cleanup();
    renderAt("/forsikring");
    fireEvent.click(await screen.findByRole("button", { name: /Ny police/ }));
    await screen.findAllByLabelText(/^Type/);
    const kind = screen.getAllByLabelText(/^Type/).find((el): el is HTMLSelectElement => el instanceof HTMLSelectElement && [...el.options].some((o) => o.value === "car"))!;
    const texts = [...kind.options].map((o) => o.textContent);
    expect(texts).toContain("Bilforsikring");
    expect(texts).not.toContain("Bil");
    expect(texts).not.toContain("Rejse");
  });

  it("Lister has the shop sections as a value list and the fixed values as a tab", async () => {
    renderAt("/lister");
    expect(await screen.findByRole("tab", { name: "Butiksafdelinger" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Faste værdier" })).toBeInTheDocument();
  });
});
