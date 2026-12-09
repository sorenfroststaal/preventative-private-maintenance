import { describe, expect, it } from "vitest";
import { nextChosen } from "../src/components/Selection";

const order = ["a", "b", "c", "d", "e"];
const sorted = (s: Set<string>) => [...s].sort();

describe("nextChosen (multi-select in tables)", () => {
  it("a plain click toggles one row", () => {
    expect(sorted(nextChosen(new Set(), order, null, "b", {}))).toEqual(["b"]);
    expect(sorted(nextChosen(new Set(["b", "d"]), order, "b", "b", {}))).toEqual(["d"]);
  });
  it("Shift-click chooses only the range from the anchor; an earlier single choice does not stay", () => {
    expect(sorted(nextChosen(new Set(["a", "c"]), order, "c", "e", { shiftKey: true }))).toEqual(["c", "d", "e"]);
    // Upwards, and a second Shift-click shrinks the range.
    expect(sorted(nextChosen(new Set(["c", "d", "e"]), order, "c", "a", { shiftKey: true }))).toEqual(["a", "b", "c"]);
    expect(sorted(nextChosen(new Set(["c", "d", "e"]), order, "c", "d", { shiftKey: true }))).toEqual(["c", "d"]);
  });
  it("Ctrl/Cmd+Shift-click adds the range to what is chosen", () => {
    expect(sorted(nextChosen(new Set(["a"]), order, "c", "d", { shiftKey: true, ctrlKey: true }))).toEqual(["a", "c", "d"]);
    expect(sorted(nextChosen(new Set(["a"]), order, "c", "d", { shiftKey: true, metaKey: true }))).toEqual(["a", "c", "d"]);
  });
  it("without a shown anchor, Shift-click toggles the row", () => {
    expect(sorted(nextChosen(new Set(["a"]), order, null, "d", { shiftKey: true }))).toEqual(["a", "d"]);
    expect(sorted(nextChosen(new Set(["a"]), order, "zz", "d", { shiftKey: true }))).toEqual(["a", "d"]);
  });
});
