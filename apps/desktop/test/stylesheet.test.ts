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
});
