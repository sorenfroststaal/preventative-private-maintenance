import { describe, expect, it } from "vitest";
import {
  archiveEntity,
  createEntity,
  createOutsidePerson,
  deleteEntry,
  deleteItemsPermanently,
  deleteLink,
  deleteTimelineLayout,
  lendItem,
  listTimelineLayouts,
  makeCtx,
  saveTimelineLayout,
  search,
  setRecordIcon,
  undoLabel,
  undoLast,
  UndoJournal,
  updateEntity,
  type Ctx,
} from "../src";
import { recordDeletes } from "../src/db/journal";
import { newArchive } from "./helpers";

const DOC = "00000000-0000-4000-8000-00000000d0c1";

async function setup() {
  const { env, archive } = await newArchive();
  const journal = new UndoJournal();
  const ctx: Ctx = makeCtx(env, journal.wrap(archive.db), null, "ui");
  const act = async <T>(fn: () => Promise<T>): Promise<T> => {
    journal.begin();
    try {
      return await fn();
    } finally {
      journal.end();
    }
  };
  return { env, archive, db: archive.db, journal, ctx, act };
}

/** Everything that matters about the archive's content, for before/after comparisons. */
async function snapshot(db: Ctx["db"]) {
  const out: Record<string, unknown[]> = {};
  for (const t of ["item", "document_link", "person_link", "work_order", "task", "lending", "setting", "policy", "policy_coverage", "comm_entry"]) {
    out[t] = await db.select(`SELECT * FROM ${t} ORDER BY 1, 2`);
  }
  out.search = await db.select("SELECT entity_type, entity_id, title FROM search_index ORDER BY 1, 2");
  return out;
}

describe("undo of deletions (Ctrl+Z)", () => {
  it("brings back a permanently deleted item with its components, links, icon and detached history", async () => {
    const { db, ctx, act, journal } = await setup();
    const anna = await createEntity(ctx, "person", { name: "Anna Eksempel" });
    const karl = await createOutsidePerson(ctx, "Karl Ven");
    const printer = await createEntity(ctx, "item", { name: "Printer" });
    const hotend = await createEntity(ctx, "item", { name: "Hotend", parent_item_id: String(printer.id), component_role: "spare_part" });
    await createEntity(ctx, "item", { name: "Dyse", parent_item_id: String(hotend.id), component_role: "spare_part" });
    const id = String(printer.id);
    await db.execute(`INSERT INTO document (id, sha256, filename, ext, mime, size_bytes, source, created_at) VALUES ('${DOC}', '${"b".repeat(64)}', 'kvittering.pdf', 'pdf', 'application/pdf', 1, 'drop', 'x')`);
    await createEntity(ctx, "document_link", { document_id: DOC, target_type: "item", target_id: id, role: "receipt" });
    await createEntity(ctx, "person_link", { person_id: String(anna.id), target_type: "item", target_id: id });
    await createEntity(ctx, "work_order", { title: "Skift remme", kind: "repair", target_type: "item", target_id: id, reported_date: "2026-11-01" });
    await createEntity(ctx, "task", { title: "Rens printer", module: "home", target_type: "item", target_id: id });
    await lendItem(ctx, { item_id: id, borrower_person_id: String(karl.id), lent_date: "2026-10-01" });
    await setRecordIcon(ctx, "item", id, { icon: "package", color: "#336699" });
    // Writes outside a user action are not journaled.
    expect(journal.peek()).toBeNull();

    const before = await snapshot(db);
    await act(() => deleteItemsPermanently(ctx, [id], { withComponents: true }));
    expect(await db.select("SELECT count(*) AS n FROM item")).toEqual([{ n: 0 }]);
    expect(undoLabel(journal.peek()!)).toMatch(/er slettet$/);

    expect(await undoLast(journal, ctx)).toBe('"Printer" og 2 til er slettet');
    expect(await snapshot(db)).toEqual(before);
    expect((await search(db, "Printer")).length).toBeGreaterThan(0);
    expect(await db.select("SELECT action FROM audit_log WHERE entity_type = 'item' AND entity_id = ? ORDER BY at DESC, rowid DESC LIMIT 1", [id])).toEqual([{ action: "create" }]);
    expect(journal.peek()).toBeNull();
    expect(await undoLast(journal, ctx)).toBeNull();
  });

  it("restores an archived record and child rows removed by ON DELETE CASCADE", async () => {
    const { db, ctx, act, journal } = await setup();
    const car = await createEntity(ctx, "vehicle", { name: "Familiebil" });
    await act(() => archiveEntity(ctx, "vehicle", String(car.id)));
    expect(undoLabel(journal.peek()!)).toBe('"Familiebil" er arkiveret');
    await undoLast(journal, ctx);
    expect(await db.select("SELECT archived_at FROM vehicle")).toEqual([{ archived_at: null }]);
    expect((await search(db, "Familiebil")).length).toBeGreaterThan(0);

    // Child rows removed by ON DELETE CASCADE (budget lines under a budget) are recorded too.
    const budget = await createEntity(ctx, "budget", { year: 2026, name: "Husholdning" });
    const [cat] = await db.select<{ id: string }>("SELECT id FROM category LIMIT 1");
    await createEntity(ctx, "budget_line", { budget_id: String(budget.id), category_id: cat!.id, amount_minor: 100000 } as never);
    const before = await db.select("SELECT * FROM budget_line");
    await act(() =>
      ctx.db.transaction(async (tx) => {
        await recordDeletes(tx, "budget", "id = ?", [String(budget.id)]);
        await tx.execute("DELETE FROM budget WHERE id = ?", [String(budget.id)]);
      }),
    );
    expect(await db.select("SELECT count(*) AS n FROM budget_line")).toEqual([{ n: 0 }]);
    expect(undoLabel(journal.peek()!)).toBe('"Husholdning" og 1 til er slettet');
    await undoLast(journal, ctx);
    expect(await db.select("SELECT * FROM budget_line")).toEqual(before);
  });

  it("removes links and communication entries with their attachments and puts them back", async () => {
    const { db, ctx, act, journal, env, archive } = await setup();
    const policy = await createEntity(ctx, "policy", { kind: "car", title: "Bilforsikring" });
    const car = await createEntity(ctx, "vehicle", { name: "Bil" });
    await createEntity(ctx, "policy_coverage", { policy_id: String(policy.id), target_type: "vehicle", target_id: String(car.id) });
    await act(() => deleteLink(ctx, "policy_coverage", { policy_id: String(policy.id), target_type: "vehicle", target_id: String(car.id) }));
    expect(undoLabel(journal.peek()!)).toBe("Dækningen er fjernet");
    await undoLast(journal, ctx);
    expect(await db.select("SELECT count(*) AS n FROM policy_coverage")).toEqual([{ n: 1 }]);

    const user = await createEntity(makeCtx(env, archive.db, null, "ui"), "app_user", { name: "Bruger" });
    const uctx = { ...ctx, userId: String(user.id) };
    const kase = await createEntity(uctx, "comm_case", { title: "Klage", opened_date: "2026-11-01" } as never);
    const entry = await createEntity(uctx, "comm_entry", { case_id: String(kase.id), entry_date: "2026-11-20", direction: "out", channel: "email", subject: "Brev" } as never);
    await db.execute(`INSERT INTO document (id, sha256, filename, ext, mime, size_bytes, source, created_at) VALUES ('${DOC}', '${"c".repeat(64)}', 'brev.pdf', 'pdf', 'application/pdf', 1, 'drop', 'x')`);
    await db.execute("INSERT INTO document_link (document_id, target_type, target_id, role) VALUES (?, 'comm_entry', ?, 'letter')", [DOC, String(entry.id)]);
    const before = await snapshot(db);
    await act(() => deleteEntry(uctx, String(entry.id)));
    expect(undoLabel(journal.peek()!)).toBe('"Brev" er slettet');
    await undoLast(journal, uctx);
    expect(await snapshot(db)).toEqual(before);
  });

  it("only keeps actions that deleted something, and drops changes from a rolled-back transaction", async () => {
    const { db, ctx, act, journal } = await setup();
    const item = await createEntity(ctx, "item", { name: "Lampe" });
    await act(() => updateEntity(ctx, "item", String(item.id), { name: "Loftlampe" }));
    expect(journal.peek()).toBeNull();

    await expect(
      act(() =>
        ctx.db.transaction(async (tx) => {
          await archiveEntity({ ...ctx, db: tx }, "item", String(item.id));
          throw new Error("fejl");
        }),
      ),
    ).rejects.toThrow("fejl");
    expect(journal.peek()).toBeNull();
    expect(await db.select("SELECT archived_at FROM item")).toEqual([{ archived_at: null }]);
  });

  it("brings back a deleted timeline layout (stored as a setting)", async () => {
    const { db, ctx, act, journal } = await setup();
    const extra = await saveTimelineLayout(ctx, { id: "mit", name: "Mit layout", series: [{ id: "km", source: "vehicle.km", display: "area", color: "#ff8800" }] });
    const before = await listTimelineLayouts(db);
    await act(() => deleteTimelineLayout(ctx, extra.id));
    expect(undoLabel(journal.peek()!)).toBe('Layoutet "Mit layout" er slettet');
    await undoLast(journal, ctx);
    expect(await listTimelineLayouts(db)).toEqual(before);
  });
});
