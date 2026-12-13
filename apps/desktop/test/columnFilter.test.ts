import { describe, expect, it } from "vitest";
import { applyTable, BLANK_LABEL, checklist, sortLabels, type ColumnDef } from "../src/lib/columnFilter";

interface R {
  name: string;
  kind: string;
  amount: number | null;
  date: string | null;
}

const rows: R[] = [
  { name: "Æbler", kind: "Mad", amount: 1200, date: "2026-03-01" },
  { name: "bil service", kind: "Bil", amount: 450000, date: "2025-11-20" },
  { name: "Abonnement 10", kind: "Fast", amount: null, date: null },
  { name: "Abonnement 9", kind: "Fast", amount: 9900, date: "2026-01-15" },
];

const cols: ColumnDef<R>[] = [
  { key: "name", label: "Navn", text: (r) => r.name },
  { key: "kind", label: "Type", text: (r) => r.kind },
  { key: "amount", label: "Beløb", type: "number", text: (r) => (r.amount == null ? "–" : `${r.amount / 100} kr.`), value: (r) => r.amount },
  { key: "date", label: "Dato", type: "date", text: (r) => r.date ?? "", value: (r) => r.date },
];
const names = (rs: R[]) => rs.map((r) => r.name);

describe("column sort and filter (Excel-style)", () => {
  it("sorts A–Å and Å–A with Danish letters, numbers in text and case ignored", () => {
    expect(names(applyTable(rows, cols, { sort: { key: "name", dir: 1 }, filters: {} }))).toEqual(["Abonnement 9", "Abonnement 10", "bil service", "Æbler"]);
    expect(names(applyTable(rows, cols, { sort: { key: "name", dir: -1 }, filters: {} }))).toEqual(["Æbler", "bil service", "Abonnement 10", "Abonnement 9"]);
  });

  it("sorts numbers by value and keeps blanks last in both directions", () => {
    expect(names(applyTable(rows, cols, { sort: { key: "amount", dir: 1 }, filters: {} }))).toEqual(["Æbler", "Abonnement 9", "bil service", "Abonnement 10"]);
    expect(names(applyTable(rows, cols, { sort: { key: "amount", dir: -1 }, filters: {} }))).toEqual(["bil service", "Abonnement 9", "Æbler", "Abonnement 10"]);
  });

  it("filters on text (contains, case-insensitive) and on checked values, combined over columns", () => {
    expect(names(applyTable(rows, cols, { sort: null, filters: { name: { text: "ABON" } } }))).toEqual(["Abonnement 10", "Abonnement 9"]);
    expect(names(applyTable(rows, cols, { sort: null, filters: { kind: { values: ["Mad", "Bil"] } } }))).toEqual(["Æbler", "bil service"]);
    expect(names(applyTable(rows, cols, { sort: null, filters: { kind: { values: ["Fast"] }, amount: { values: [""] } } }))).toEqual(["Abonnement 10"]);
    expect(applyTable(rows, cols, { sort: null, filters: { kind: { values: [] } } })).toEqual([]);
  });

  it("lists distinct values from the rows the other filters keep, blanks last as (Tomme), dates by year", () => {
    expect(checklist(rows, cols[1]!, cols, {}).map((e) => e.label)).toEqual(["Bil", "Fast", "Mad"]);
    expect(checklist(rows, cols[1]!, cols, { name: { text: "abon" } }).map((e) => e.label)).toEqual(["Fast"]);
    // A checked value stays in its own list even when nothing else is checked.
    expect(checklist(rows, cols[1]!, cols, { kind: { values: ["Mad"] } }).map((e) => e.label)).toEqual(["Bil", "Fast", "Mad"]);
    expect(checklist(rows, cols[2]!, cols, {}).map((e) => e.label)).toEqual(["12 kr.", "99 kr.", "4500 kr.", BLANK_LABEL]);
    expect(checklist(rows, cols[3]!, cols, {}).map((e) => e.label)).toEqual(["2026", "2025", BLANK_LABEL]);
    expect(names(applyTable(rows, cols, { sort: null, filters: { date: { values: ["2026"] } } }))).toEqual(["Æbler", "Abonnement 9"]);
  });

  it("adds a column's extra options (values beyond the rows) only while no other column is filtered", () => {
    const withOptions = cols.map((c) => (c.key === "kind" ? { ...c, options: ["Hus", "Mad", ""] } : c));
    const kind = withOptions[1]!;
    expect(checklist(rows, kind, withOptions, {}).map((e) => e.value)).toEqual(["Bil", "Fast", "Hus", "Mad", ""]);
    expect(checklist(rows, kind, withOptions, { name: { text: "abon" } }).map((e) => e.value)).toEqual(["Fast"]);
  });
  it("uses Excel's wording for the sort commands", () => {
    expect(sortLabels()).toEqual(["Sortér fra A til Å", "Sortér fra Å til A"]);
    expect(sortLabels("number")[0]).toBe("Sortér fra mindste til største");
    expect(sortLabels("date")[1]).toBe("Sortér fra nyeste til ældste");
  });
});
