import { describe, expect, it } from "vitest";
import { createEntity, hideFolded, masterListRows, treeOrder } from "../src";
import { ctxFor, newArchive } from "./helpers";

const rows = [
  { id: "1", name: "Bil", parent_id: null, kind: "expense" },
  { id: "9", name: "Skat", parent_id: "2", kind: "expense" },
  { id: "2", name: "S-Max", parent_id: "1", kind: "expense" },
  { id: "3", name: "Bolig", parent_id: null, kind: "expense" },
  { id: "4", name: "Forbrug", parent_id: "3", kind: "expense" },
  { id: "5", name: "Løn", parent_id: null, kind: "income" },
  { id: "8", name: "Service", parent_id: "2", kind: "expense" },
  { id: "6", name: "Orphan", parent_id: "missing", kind: "expense" },
  { id: "x", name: "X", parent_id: "y", kind: "expense" },
  { id: "y", name: "Y", parent_id: "x", kind: "expense" },
];
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "da");

describe("tree order", () => {
  it("puts each row right under its parent, siblings sorted, orphans at the top and cycles flat at the end", () => {
    expect(treeOrder(rows, { compare: byName }).map((r) => [r.name, r.depth])).toEqual([
      ["Bil", 0],
      ["S-Max", 1],
      ["Service", 2],
      ["Skat", 2],
      ["Bolig", 0],
      ["Forbrug", 1],
      ["Løn", 0],
      ["Orphan", 0],
      ["X", 0],
      ["Y", 0],
    ]);
  });

  it("sorting reverses siblings but keeps the hierarchy", () => {
    const desc = treeOrder(rows, { compare: (a, b) => -byName(a, b) }).map((r) => r.name);
    expect(desc.slice(0, 7)).toEqual(["Orphan", "Løn", "Bolig", "Forbrug", "Bil", "S-Max", "Skat"]);
    expect(desc.indexOf("Service")).toBe(desc.indexOf("Skat") + 1);
  });

  it("folding a row hides everything below it, but not the row itself or its siblings", () => {
    const ordered = treeOrder(rows, { compare: byName });
    const names = (folded: string[]) => hideFolded(ordered, new Set(folded)).map((r) => r.name);
    expect(names([])).toHaveLength(ordered.length);
    expect(names(["1"]).slice(0, 3)).toEqual(["Bil", "Bolig", "Forbrug"]);
    // Folding S-Max hides its children; Bil's other rows stay.
    expect(names(["2"]).slice(0, 3)).toEqual(["Bil", "S-Max", "Bolig"]);
    // A folded row inside a folded row stays hidden with its parent, and comes back folded.
    expect(names(["1", "2"]).slice(0, 2)).toEqual(["Bil", "Bolig"]);
    expect(names(["1", "3"])).toEqual(["Bil", "Bolig", "Løn", "Orphan", "X", "Y"]);
  });

  it("a filter keeps the parents of a match, marked as context", () => {
    const hit = treeOrder(rows, { compare: byName, keep: (r) => r.name === "Service" });
    expect(hit.map((r) => [r.name, r.depth, r.match])).toEqual([
      ["Bil", 0, false],
      ["S-Max", 1, false],
      ["Service", 2, true],
    ]);
    expect(treeOrder(rows, { keep: (r) => r.kind === "income" }).map((r) => r.name)).toEqual(["Løn"]);
  });

  it("Lister → Økonomikategorier comes in tree order with depth", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const before = (await masterListRows(archive.db, "category")).length;
    const car = await createEntity(ctx, "category", { name: "ÅÅ Bil", kind: "expense" });
    const smax = await createEntity(ctx, "category", { name: "S-Max", kind: "expense", parent_id: String(car.id) });
    await createEntity(ctx, "category", { name: "ÅÅ Fritid", kind: "expense" });
    // Created last, but listed under S-Max, not at the bottom.
    await createEntity(ctx, "category", { name: "Service", kind: "expense", parent_id: String(smax.id) });
    const list = await masterListRows(archive.db, "category");
    expect(list.slice(before).map((r) => [r.name, r.depth, r.parent_name ?? null])).toEqual([
      ["ÅÅ Bil", 0, null],
      ["S-Max", 1, "ÅÅ Bil"],
      ["Service", 2, "ÅÅ Bil › S-Max"],
      ["ÅÅ Fritid", 0, null],
    ]);
  });
});
