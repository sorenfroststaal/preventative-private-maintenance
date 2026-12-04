import { describe, expect, it } from "vitest";
import { archiveEntities, createEntity, workOrdersWithNames } from "../src";
import { ctxFor, newArchive } from "./helpers";

describe("archiveEntities – archiving the rows chosen in a table (review 16)", () => {
  it("archives every chosen record once, skips ones already archived, and refuses types that cannot be archived", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const mk = (title: string) => createEntity(ctx, "work_order", { title, kind: "repair", reported_date: "2026-11-01" });
    const a = await mk("Masse-A");
    const b = await mk("Masse-B");
    const c = await mk("Masse-C");
    expect(await archiveEntities(ctx, "work_order", [String(a.id), String(b.id), String(a.id)])).toBe(2);
    expect(await archiveEntities(ctx, "work_order", [String(b.id)])).toBe(0);
    const left = (await workOrdersWithNames(archive.db)).map((w) => String(w.title)).filter((t) => t.startsWith("Masse-"));
    expect(left).toEqual(["Masse-C"]);
    expect(c.id).toBeTruthy();
    await expect(archiveEntities(ctx, "work_order_event", ["x"])).rejects.toThrow(/kan ikke arkiveres/);
  });
});
