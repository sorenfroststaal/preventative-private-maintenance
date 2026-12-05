import { describe, expect, it } from "vitest";
import {
  appearanceVars,
  colorWarnings,
  contrastRatio,
  createUser,
  DEFAULT_APPEARANCE,
  DEFAULT_THEME_COLORS,
  getAppearance,
  normalizeAppearance,
  normalizeHex,
  readableOn,
  resolveTheme,
  setAppearance,
  THEME_SURFACE,
} from "../src";
import { ctxFor, newArchive } from "./helpers";

describe("appearance: light/dark mode and custom colours", () => {
  it("Kommunikation has a colour that can be changed like every other module (review 05.12.2026)", () => {
    expect(DEFAULT_THEME_COLORS.light.communication).toBe("#0e6e6e");
    expect(DEFAULT_THEME_COLORS.dark.communication).toBe("#7fd6d2");
    const a = normalizeAppearance({ mode: "light", colors: { light: { communication: "#123456" }, dark: {} } });
    expect(a.colors.light.communication).toBe("#123456");
  });

  it("normalizes hex colours", () => {
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex(" #1F5E54 ")).toBe("#1f5e54");
    expect(normalizeHex("red")).toBeNull();
    expect(normalizeHex("#12345")).toBeNull();
    expect(normalizeHex(42)).toBeNull();
  });

  it("drops invalid data, unknown tokens and colours equal to the built-in ones", () => {
    expect(normalizeAppearance(null)).toEqual(DEFAULT_APPEARANCE);
    expect(normalizeAppearance("x")).toEqual(DEFAULT_APPEARANCE);
    const a = normalizeAppearance({
      mode: "dark",
      colors: {
        light: {
          accent: "#FF0000",
          home: "nope",
          bogus: "#000000",
          food: DEFAULT_THEME_COLORS.light.food,
        },
        dark: { finance: "#abc" },
      },
    });
    expect(a).toEqual({
      mode: "dark",
      colors: { light: { accent: "#ff0000" }, dark: { finance: "#aabbcc" } },
    });
    expect(normalizeAppearance({ mode: "purple" }).mode).toBe("system");
  });

  it("resolves the system mode from the OS preference", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("computes contrast like WCAG and picks a readable foreground", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#777777")).toBeCloseTo(1, 5);
    expect(readableOn("#1f5e54")).toBe("#ffffff");
    expect(readableOn("#ffe680")).toBe("#111816");
  });

  it("gives CSS variables only for custom colours, each with a foreground of at least 4.5:1", () => {
    const a = normalizeAppearance({
      colors: { light: { accent: "#ffd400", home: "#102040" }, dark: {} },
    });
    const vars = appearanceVars(a, "light");
    expect(vars).toEqual({
      "--accent": "#ffd400",
      "--accent-text": "#111816",
      "--c-home": "#102040",
      "--c-home-on": "#ffffff",
    });
    expect(contrastRatio(vars["--accent-text"]!, vars["--accent"]!)).toBeGreaterThanOrEqual(4.5);
    expect(appearanceVars(a, "dark")).toEqual({});
  });

  it("warns when a custom colour is hard to see on the background", () => {
    const a = normalizeAppearance({
      colors: { light: { accent: "#ffd400", home: "#102040" }, dark: { accent: "#102040" } },
    });
    expect(colorWarnings(a, "light").map((w) => w.token)).toEqual(["accent"]);
    expect(colorWarnings(a, "light")[0]!.message).toMatch(/mindst 4,5:1/);
    expect(colorWarnings(a, "dark").map((w) => w.token)).toEqual(["accent"]);
    expect(colorWarnings(DEFAULT_APPEARANCE, "light")).toEqual([]);
  });

  it("built-in colours meet the thresholds the warnings use", () => {
    for (const theme of ["light", "dark"] as const) {
      for (const [token, hex] of Object.entries(DEFAULT_THEME_COLORS[theme])) {
        expect(
          contrastRatio(hex, THEME_SURFACE[theme]),
          `${theme} ${token}`,
        ).toBeGreaterThanOrEqual(token === "accent" ? 4.5 : 3);
      }
    }
  });

  it("is stored per user in the archive with audit", async () => {
    const { env, archive } = await newArchive();
    const { user: anna } = await createUser(ctxFor(env, archive), { name: "Anna" });
    const { user: bo } = await createUser(ctxFor(env, archive), { name: "Bo" });
    const [u1, u2] = [anna.id as string, bo.id as string];
    expect(await getAppearance(archive.db, u1)).toEqual(DEFAULT_APPEARANCE);
    const saved = await setAppearance(ctxFor(env, archive, u1), u1, {
      mode: "dark",
      colors: { light: { accent: "#AA0000" }, dark: {} },
    });
    expect(saved.colors.light.accent).toBe("#aa0000");
    expect(await getAppearance(archive.db, u1)).toEqual(saved);
    expect(await getAppearance(archive.db, u2)).toEqual(DEFAULT_APPEARANCE);
    const audit = await archive.db.select<{ entity_id: string }>(
      "SELECT entity_id FROM audit_log WHERE entity_type = 'setting'",
    );
    expect(audit.map((r) => r.entity_id)).toContain(`appearance:${u1}`);
  });
});
