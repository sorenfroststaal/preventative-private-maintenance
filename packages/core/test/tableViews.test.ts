import { describe, expect, it } from "vitest";
import {
  createUser,
  deleteTableView,
  getTableViews,
  moveColumn,
  normalizeLayout,
  normalizeTableViews,
  resolveColumns,
  sameLayout,
  saveTableView,
  setActiveTableView,
  tableViewsKey,
  viewNameError,
} from "../src";
import { ctxFor, newArchive } from "./helpers";

const KEYS = ["title", "kind", "status", "cost"];

describe("table views: column order, hidden columns, widths", () => {
  it("resolves the order with new and removed columns", () => {
    expect(resolveColumns(KEYS, {})).toEqual({ order: KEYS, visible: KEYS });
    expect(resolveColumns(KEYS, { order: ["cost", "title"] }).order).toEqual(["cost", "title", "kind", "status"]);
    // A removed column is ignored; a new one keeps its place after its neighbour.
    expect(resolveColumns(KEYS, { order: ["status", "gone", "title", "cost"] }).order).toEqual(["status", "title", "kind", "cost"]);
    expect(resolveColumns(KEYS, { hidden: ["kind", "cost"] }).visible).toEqual(["title", "status"]);
    // At least one column stays visible.
    expect(resolveColumns(KEYS, { hidden: KEYS }).visible).toEqual(["title"]);
  });

  it("moves a column", () => {
    expect(moveColumn(KEYS, "cost", 0)).toEqual(["cost", "title", "kind", "status"]);
    expect(moveColumn(KEYS, "title", 4)).toEqual(["kind", "status", "cost", "title"]);
    expect(moveColumn(KEYS, "title", 2)).toEqual(["kind", "title", "status", "cost"]);
    expect(moveColumn(KEYS, "nope", 1)).toEqual(KEYS);
  });

  it("drops invalid stored data and clamps widths", () => {
    expect(normalizeLayout(null)).toEqual({});
    expect(
      normalizeLayout({
        order: ["a", 3, "a", "b"],
        hidden: "x",
        widths: { a: 10, b: 5000, c: "wide", d: 123.4 },
        sort: { key: "a", dir: 2 },
        filters: { a: { text: "  x " }, b: { values: [] }, c: { text: " " }, d: "bad" },
      }),
    ).toEqual({ order: ["a", "b"], widths: { a: 40, b: 1200, d: 123 }, filters: { a: { text: "x" }, b: { values: [] } } });
    expect(normalizeTableViews({ views: [{ name: " A " }, { name: "a" }, { name: "Standard" }, { name: "" }, 4], active: "B" })).toEqual({
      views: [{ name: "A", layout: {} }],
      active: null,
    });
  });

  it("compares layouts for the columns that exist", () => {
    expect(sameLayout(KEYS, {}, { order: KEYS, hidden: [], widths: {}, filters: {} })).toBe(true);
    expect(sameLayout(KEYS, {}, { order: ["kind", "title"] })).toBe(false);
    expect(sameLayout(KEYS, {}, { hidden: ["cost"] })).toBe(false);
    expect(sameLayout(KEYS, {}, { widths: { cost: 90 } })).toBe(false);
    expect(sameLayout(KEYS, {}, { widths: { gone: 90 } })).toBe(true);
    expect(sameLayout(KEYS, { sort: { key: "cost", dir: -1 } }, { sort: { key: "cost", dir: 1 } })).toBe(false);
    expect(sameLayout(KEYS, { filters: { kind: { values: ["b", "a"] } } }, { filters: { kind: { values: ["a", "b"] } } })).toBe(true);
    expect(sameLayout(KEYS, {}, { filters: { kind: { values: [] } } })).toBe(false);
  });

  it("validates view names", () => {
    expect(viewNameError(" ")).toMatch(/navn/);
    expect(viewNameError("standard")).toMatch(/standardvisningen/);
    expect(viewNameError("x".repeat(61))).toMatch(/60/);
    expect(viewNameError("Åbne")).toBeNull();
  });

  it("saves, replaces, activates and deletes views per user and table", async () => {
    const { env, archive } = await newArchive();
    const anna = { id: String((await createUser(ctxFor(env, archive), { name: "Anna" })).user.id) };
    const bo = { id: String((await createUser(ctxFor(env, archive), { name: "Bo" })).user.id) };
    const ctx = ctxFor(env, archive, anna.id);

    expect(await getTableViews(archive.db, anna.id, "work_orders")).toEqual({ views: [], active: null });
    await saveTableView(ctx, anna.id, "work_orders", "Åbne", { hidden: ["cost"], widths: { title: 300 }, filters: { status: { values: ["Åben"] } }, sort: { key: "cost", dir: -1 } });
    let v = await saveTableView(ctx, anna.id, "work_orders", "Dyre", { sort: { key: "cost", dir: -1 } });
    expect(v.active).toBe("Dyre");
    expect(v.views.map((x) => x.name)).toEqual(["Åbne", "Dyre"]);
    // Same name, other case: replaced, not added.
    v = await saveTableView(ctx, anna.id, "work_orders", "åbne", { order: ["cost"] });
    expect(v.views.map((x) => x.name)).toEqual(["åbne", "Dyre"]);
    expect(v.views[0]!.layout).toEqual({ order: ["cost"] });
    await expect(saveTableView(ctx, anna.id, "work_orders", "Standard", {})).rejects.toThrow(/standardvisningen/);

    // Per user and per table.
    expect((await getTableViews(archive.db, bo.id, "work_orders")).views).toEqual([]);
    expect((await getTableViews(archive.db, anna.id, "documents")).views).toEqual([]);
    const raw = await archive.db.select<{ key: string }>("SELECT key FROM setting WHERE key LIKE 'table_views:%'");
    expect(raw.map((r) => r.key)).toEqual([tableViewsKey(anna.id, "work_orders")]);

    expect((await setActiveTableView(ctx, anna.id, "work_orders", "åbne")).active).toBe("åbne");
    expect((await setActiveTableView(ctx, anna.id, "work_orders", "findes ikke")).active).toBeNull();
    await setActiveTableView(ctx, anna.id, "work_orders", "Dyre");
    v = await deleteTableView(ctx, anna.id, "work_orders", "Dyre");
    expect(v).toEqual({ views: [{ name: "åbne", layout: { order: ["cost"] } }], active: null });
    expect(await getTableViews(archive.db, anna.id, "work_orders")).toEqual(v);
  });
});
