// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { transformWithEsbuild } from "vite";

/**
 * The stylesheet must parse: an unbalanced brace (e.g. from a merge) silently drops every rule after
 * it in the built app, which broke the sticky detail panel and drag and drop in the tree.
 */
describe("styles.css", () => {
  it("has no CSS syntax errors", async () => {
    const css = readFileSync(join(__dirname, "../src/styles.css"), "utf8");
    const result = await transformWithEsbuild(css, "styles.css", { loader: "css", logLevel: "silent" });
    expect(result.warnings.map((w) => `${w.location?.line}: ${w.text}`)).toEqual([]);
  });
  it("gives a toolbar row and the box below it space, and keeps table cells as table cells (review 05.12.2026)", () => {
    const css = readFileSync(join(__dirname, "../src/styles.css"), "utf8");
    const rule = /\.row \+ :is\(([^)]*)\),[^{]*\{([^}]*)\}/.exec(css);
    expect(rule?.[1]).toMatch(/\.panel/);
    expect(rule?.[1]).toMatch(/table/);
    expect(rule?.[2]).toMatch(/margin-top:\s*0\.8rem/);
    expect(css).toMatch(/table \+ :is\(\.row, \.panel, table\)/);
    // A cell with display: flex loses its place in the row, so its border no longer lines up.
    expect(css).not.toMatch(/td(:first-child)?\s*\{[^}]*display:\s*flex/);
  });
  it("lines up a filter row with inline labels: buttons get no label margin there (13.12.2026)", () => {
    const css = readFileSync(join(__dirname, "../src/styles.css"), "utf8");
    expect(css).toMatch(/\.row:has\(> label:not\(\.inline-label\)\) > button \{\s*margin-bottom: 0\.7rem;/);
    expect(css).not.toMatch(/\.row:has\(> label\) > button/);
    expect(css).toMatch(/\.row:has\(> \.inline-label\):not\(:has\(> label:not\(\.inline-label\)\)\) \{\s*align-items: center;/);
  });
  it("keeps the status bar fixed at the bottom, 50 px high, and the page header out of the normal view", () => {
    const css = readFileSync(join(__dirname, "../src/styles.css"), "utf8");
    expect(css).toMatch(/--statusbar-h:\s*50px/);
    const bar = /\n\.statusbar \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(bar).toMatch(/position:\s*fixed/);
    expect(bar).toMatch(/bottom:\s*0/);
    expect(bar).toMatch(/height:\s*var\(--statusbar-h\)/);
    // "PPM · <side>  Udskrevet …" only on paper and in the page layout view.
    expect(/\n\.print-header \{([^}]*)\}/.exec(css)?.[1]).toMatch(/display:\s*none/);
    expect(css).toMatch(/html\[data-view="page"\] \.print-header \{\s*display:\s*flex/);
  });
  it("uses the design values for radii, type sizes and shadows instead of loose numbers (review 15)", () => {
    for (const file of ["../src/styles.css", "../src/components/timeline/timeline.css"]) {
      const css = readFileSync(join(__dirname, file), "utf8");
      // Only 0, round (50%) and hairline radii (1–3 px, e.g. bars in a chart) may be written as numbers.
      const radii = [...css.matchAll(/border-radius:\s*([^;]+);/g)].map((m) => m[1]!.trim()).filter((v) => !/^(0|50%|[1-3]px|var\(--radius(-sm|-lg|-pill)?\))$/.test(v));
      expect(radii, file).toEqual([]);
      // Type sizes come from the --fs-* scale; only the root size (15px), em sizes and print pt sizes are literal.
      const sizes = [...css.matchAll(/font-size:\s*([^;]+);/g)].map((m) => m[1]!.trim()).filter((v) => !/^(15px|[0-9.]+em|[0-9.]+pt|var\(--fs-[a-z]+\)|inherit)$/.test(v));
      expect(sizes, file).toEqual([]);
    }
    const css = readFileSync(join(__dirname, "../src/styles.css"), "utf8");
    for (const t of ["--radius-sm", "--radius", "--radius-lg", "--radius-pill", "--fs-xs", "--fs-sm", "--fs-lg", "--shadow-sm", "--shadow-md", "--shadow-lg"]) expect(css).toMatch(new RegExp(`${t}:`));
    // No colour fallbacks next to theme variables: the light and dark themes always define them.
    expect(css).not.toMatch(/var\(--(border|surface|bg|accent|danger),\s*#/);
  });
});
