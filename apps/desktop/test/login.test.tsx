/**
 * Wish 09.12.2026: a simple sign-in like Windows (no archive path or archive switch on the screen; a PIN
 * signs in when its last digit is typed), an account that signs in automatically, and PIN on/off.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createArchive, createUser, listUsers, localDate, makeCtx, setPin, type Archive, type Env, type PublicUser } from "@ppm/core";
import { nodeEnv } from "@ppm/core/node";

vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => undefined }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => [] }));

import { createQueryClient } from "../src/app/queryClient";
import { SessionContext, type Session } from "../src/app/session";
import { Shell } from "../src/layout/Shell";
import { initials, Login } from "../src/screens/Login";
import { startScreen } from "../src/app/App";

let env: Env;
let archive: Archive;
let anna: PublicUser;
let bo: PublicUser;

beforeAll(async () => {
  const now = new Date("2026-12-09T10:00:00.000Z");
  env = nodeEnv({ clock: { nowIso: () => now.toISOString(), today: () => localDate(now), now: () => new Date(now) } });
  archive = await createArchive(env, join(mkdtempSync(join(tmpdir(), "ppm-login-")), "arkiv"), { appVersion: "test" });
  const ctx = makeCtx(env, archive.db, null, "ui");
  await createUser(ctx, { name: "Anna Eksempel", isAdmin: true });
  await createUser(ctx, { name: "Bo Eksempel", pin: "123456" });
  [anna, bo] = (await listUsers(archive.db)) as [PublicUser, PublicUser];
});

afterEach(() => cleanup());

const users = () => listUsers(archive.db);

describe("sign-in screen", () => {
  it("shows no archive path and no archive switch, only the account and the other users", async () => {
    render(<Login archive={archive} users={await users()} initialUserId={null} onLogin={() => undefined} />);
    expect(screen.getByRole("heading", { name: "Anna Eksempel" })).toBeInTheDocument();
    expect(screen.queryByText(archive.root)).toBeNull();
    expect(screen.queryByRole("button", { name: /Skift arkiv/ })).toBeNull();
    expect(within(screen.getByRole("list", { name: "Andre brugere" })).getByRole("button", { name: /Bo Eksempel/ })).toBeInTheDocument();
    expect(initials("Anna Eksempel")).toBe("AE");
  });

  it("an account without PIN signs in with Log på", async () => {
    const onLogin = vi.fn();
    render(<Login archive={archive} users={await users()} initialUserId={anna.id} onLogin={onLogin} />);
    fireEvent.click(screen.getByRole("button", { name: "Log på" }));
    await waitFor(() => expect(onLogin).toHaveBeenCalledWith(expect.objectContaining({ id: anna.id })));
  });

  it("signs in as soon as the PIN's last digit is typed, and clears a wrong PIN with a message", async () => {
    const onLogin = vi.fn();
    render(<Login archive={archive} users={await users()} initialUserId={bo.id} onLogin={onLogin} />);
    const field = screen.getByLabelText("PIN-kode");
    // Letters are ignored; a wrong PIN of the right length is rejected without pressing Enter.
    fireEvent.change(field, { target: { value: "65a4321" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("PIN-koden er forkert");
    expect(field).toHaveValue("");
    fireEvent.change(field, { target: { value: "12345" } });
    expect(onLogin).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "123456" } });
    await waitFor(() => expect(onLogin).toHaveBeenCalledWith(expect.objectContaining({ id: bo.id })));
  });

  it("a PIN without a saved length signs in once it is right, and Enter says when it is wrong", async () => {
    const list = (await users()).map((u) => (u.id === bo.id ? { ...u, pin_length: null } : u));
    const onLogin = vi.fn();
    render(<Login archive={archive} users={list} initialUserId={bo.id} onLogin={onLogin} />);
    const field = screen.getByLabelText("PIN-kode");
    fireEvent.change(field, { target: { value: "9999" } });
    fireEvent.click(screen.getByRole("button", { name: "Log på" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("PIN-koden er forkert");
    fireEvent.change(field, { target: { value: "123456" } });
    await waitFor(() => expect(onLogin).toHaveBeenCalled());
  });

  it("switching to another user in the corner asks for that user's PIN", async () => {
    render(<Login archive={archive} users={await users()} initialUserId={anna.id} onLogin={() => undefined} />);
    expect(screen.queryByLabelText("PIN-kode")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Bo Eksempel/ }));
    expect(screen.getByRole("heading", { name: "Bo Eksempel" })).toBeInTheDocument();
    expect(screen.getByLabelText("PIN-kode")).toBeInTheDocument();
  });
});

describe("automatic sign-in at start-up", () => {
  it("signs in an account without PIN directly, shows an account with PIN first, and never after Skift bruger", async () => {
    const list = await users();
    expect(startScreen(list, { autoLoginUserId: anna.id }, true)).toEqual({ signIn: expect.objectContaining({ id: anna.id }) });
    expect(startScreen(list, { autoLoginUserId: anna.id }, false)).toEqual({ initialUserId: anna.id });
    expect(startScreen(list, { autoLoginUserId: bo.id, lastUserId: anna.id }, true)).toEqual({ initialUserId: bo.id });
    expect(startScreen(list, { lastUserId: bo.id }, true)).toEqual({ initialUserId: bo.id });
    expect(startScreen(list, { autoLoginUserId: "gone" }, true)).toEqual({ initialUserId: null });
  });
});

describe("Indstillinger › Brugere og login", () => {
  function renderSettings(autoLogin: Session["autoLogin"]) {
    const session: Session = {
      env,
      info: { pid: 1, hostname: "test", appVersion: "test", configPath: "/tmp/x", oneDriveEnv: [] },
      archive,
      user: anna,
      ctx: () => makeCtx(env, archive.db, anna.id, "ui"),
      logout: () => undefined,
      closeArchive: async () => undefined,
      restoreFrom: async () => undefined,
      autoLogin,
    };
    return render(
      <SessionContext.Provider value={session}>
        <QueryClientProvider client={createQueryClient()}>
          <MemoryRouter initialEntries={["/indstillinger?tab=brugere"]}>
            <Shell />
          </MemoryRouter>
        </QueryClientProvider>
      </SessionContext.Provider>,
    );
  }

  it("chooses the account that signs in automatically on this computer", async () => {
    const set = vi.fn(async () => undefined);
    renderSettings({ userId: null, set });
    const select = await screen.findByLabelText(/Log automatisk på som/);
    await screen.findByRole("option", { name: "Bo Eksempel" });
    fireEvent.change(select, { target: { value: bo.id } });
    await waitFor(() => expect(set).toHaveBeenCalledWith(bo.id));
    expect(screen.getByText(/Bo Eksempel har en PIN-kode/)).toBeInTheDocument();
    fireEvent.change(select, { target: { value: "" } });
    await waitFor(() => expect(set).toHaveBeenLastCalledWith(null));
  });

  it("turns my PIN on and off with one switch", async () => {
    renderSettings(undefined);
    const sw = await screen.findByRole("switch", { name: /Brug PIN-kode/ });
    expect(sw).not.toBeChecked();
    fireEvent.click(sw);
    fireEvent.change(screen.getByLabelText("PIN", { selector: "input" }), { target: { value: "4321" } });
    fireEvent.change(screen.getByLabelText("Gentag PIN"), { target: { value: "4321" } });
    fireEvent.click(screen.getByRole("button", { name: "Gem PIN-kode" }));
    await waitFor(async () => expect((await users()).find((u) => u.id === anna.id)).toMatchObject({ has_pin: true, pin_length: 4 }));
    await waitFor(() => expect(screen.getByRole("switch", { name: /Brug PIN-kode/ })).toBeChecked());
    fireEvent.click(screen.getByRole("switch", { name: /Brug PIN-kode/ }));
    await waitFor(async () => expect((await users()).find((u) => u.id === anna.id)).toMatchObject({ has_pin: false, pin_length: null }));
    await setPin(makeCtx(env, archive.db, anna.id, "ui"), anna.id, null);
  });

  it("the archive can be switched from Indstillinger instead of the sign-in screen", async () => {
    renderSettings(undefined);
    fireEvent.click(await screen.findByRole("tab", { name: "Generelt" }));
    expect(await screen.findByRole("button", { name: "Skift arkiv…" })).toBeInTheDocument();
  });
});
