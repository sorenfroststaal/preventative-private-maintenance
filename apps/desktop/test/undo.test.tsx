/**
 * Ctrl+Z after a deletion: the message with "Fortryd", the shortcut outside text fields and the
 * field's own undo inside them.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider, useMutation } from "@tanstack/react-query";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { archiveEntity, createArchive, createEntity, createUser, makeCtx, type Archive, type Env, type PublicUser } from "@ppm/core";
import { nodeEnv } from "@ppm/core/node";

vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => undefined }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => [] }));

import { createQueryClient } from "../src/app/queryClient";
import { buildCtx, SessionContext, type Session } from "../src/app/session";
import { UndoToast } from "../src/components/UndoToast";

let env: Env;
let archive: Archive;
let user: PublicUser;

beforeAll(async () => {
  env = nodeEnv();
  archive = await createArchive(env, join(mkdtempSync(join(tmpdir(), "ppm-undo-")), "arkiv"), { appVersion: "test" });
  const { user: u } = await createUser(makeCtx(env, archive.db, null, "ui"), { name: "Anne", isAdmin: true });
  user = { id: String(u.id), name: "Anne", is_admin: 1, has_pin: false, pin_length: null };
});

afterEach(cleanup);

function DeleteButton({ id }: { id: string }) {
  const session = useSessionCtx();
  const m = useMutation({ mutationFn: () => archiveEntity(session.ctx(), "item", id) });
  return <button onClick={() => m.mutate()}>Slet</button>;
}

let current: Session;
const useSessionCtx = () => current;

function renderApp(id: string) {
  current = {
    env,
    info: { pid: 1, hostname: "test", appVersion: "test", configPath: "/tmp/x", oneDriveEnv: [] },
    archive,
    user,
    ctx: () => buildCtx(env, archive, user),
    logout: () => undefined,
    closeArchive: async () => undefined,
    restoreFrom: async () => undefined,
  } as Session;
  return render(
    <SessionContext.Provider value={current}>
      <QueryClientProvider client={createQueryClient()}>
        <input aria-label="Navn" />
        <DeleteButton id={id} />
        <UndoToast />
      </QueryClientProvider>
    </SessionContext.Provider>,
  );
}

const archivedAt = async (id: string) => (await archive.db.select<{ archived_at: string | null }>("SELECT archived_at FROM item WHERE id = ?", [id]))[0]!.archived_at;

describe("undo with Ctrl+Z", () => {
  it("shows Fortryd after a deletion and undoes it with Ctrl+Z, but not while typing in a field", async () => {
    const item = await createEntity(makeCtx(env, archive.db, user.id, "ui"), "item", { name: "Opvaskemaskine" });
    const id = String(item.id);
    renderApp(id);
    fireEvent.click(screen.getByRole("button", { name: "Slet" }));
    expect(await screen.findByText('"Opvaskemaskine" er arkiveret.')).toBeTruthy();
    expect(screen.getByRole("button", { name: "Fortryd" })).toBeTruthy();
    expect(await archivedAt(id)).not.toBeNull();

    // In a text field Ctrl+Z is the field's own undo.
    const input = screen.getByLabelText("Navn");
    const inField = fireEvent.keyDown(input, { key: "z", ctrlKey: true });
    expect(inField).toBe(true);
    await new Promise((r) => setTimeout(r, 50));
    expect(await archivedAt(id)).not.toBeNull();

    const outside = fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    expect(outside).toBe(false);
    await waitFor(async () => expect(await archivedAt(id)).toBeNull());
    await waitFor(() => expect(screen.queryByRole("button", { name: "Fortryd" })).toBeNull());
  });

  it("undoes with the Fortryd button", async () => {
    const item = await createEntity(makeCtx(env, archive.db, user.id, "ui"), "item", { name: "Støvsuger" });
    const id = String(item.id);
    renderApp(id);
    fireEvent.click(screen.getByRole("button", { name: "Slet" }));
    fireEvent.click(await screen.findByRole("button", { name: "Fortryd" }));
    await waitFor(async () => expect(await archivedAt(id)).toBeNull());
  });
});
