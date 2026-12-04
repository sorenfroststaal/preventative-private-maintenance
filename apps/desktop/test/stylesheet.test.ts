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
});
