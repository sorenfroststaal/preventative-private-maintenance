import { describe, expect, it } from "vitest";
import {
  addShoppingItem,
  generateShoppingList,
  applyCodeList,
  getCodeListOverrides,
  getEnabledModules,
  isModuleEnabled,
  normalizeCodeListOverrides,
  normalizeEnabledModules,
  setCodeListHidden,
  setCodeListLabel,
  setModuleEnabled,
  TEXT_LISTS,
  textListValues,
  TOGGLEABLE_MODULES,
} from "../src";
import { ctxFor, newArchive } from "./helpers";

describe("module switches (Indstillinger › Moduler, wish 05.12.2026)", () => {
  it("every module is on until switched off, and the switch is stored in the archive", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const all = await getEnabledModules(archive.db);
    expect(TOGGLEABLE_MODULES.every((m) => all[m])).toBe(true);
    await setModuleEnabled(ctx, "vehicle", false);
    await setModuleEnabled(ctx, "food", false);
    const after = await getEnabledModules(archive.db);
    expect(after.vehicle).toBe(false);
    expect(after.food).toBe(false);
    expect(after.home).toBe(true);
    await setModuleEnabled(ctx, "food", true);
    expect((await getEnabledModules(archive.db)).food).toBe(true);
  });

  it("Overblik, Lister and Indstillinger cannot be switched off", async () => {
    const { env, archive } = await newArchive();
    for (const m of ["overview", "lists", "settings"]) await expect(setModuleEnabled(ctxFor(env, archive), m, false)).rejects.toThrow();
  });

  it("maps core modules to the switches: custom tasks belong to Opgaver, people are always shown", () => {
    const enabled = normalizeEnabledModules({ tasks: false, vehicle: false });
    expect(isModuleEnabled(enabled, "custom")).toBe(false);
    expect(isModuleEnabled(enabled, "vehicle")).toBe(false);
    expect(isModuleEnabled(enabled, "home")).toBe(true);
    expect(isModuleEnabled(enabled, "core")).toBe(true);
    expect(isModuleEnabled(enabled, "overview")).toBe(true);
  });

  it("a damaged setting never hides a module", () => {
    expect(normalizeEnabledModules("x").home).toBe(true);
    expect(normalizeEnabledModules({ home: "no", vehicle: 0 }).vehicle).toBe(true);
  });
});

describe("fixed value lists (Lister › Faste værdier)", () => {
  const STATUS: [string, string][] = [
    ["open", "Åben"],
    ["waiting", "Venter"],
    ["closed", "Lukket"],
  ];

  it("a value gets its own name, and an empty name restores the built-in one", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    await setCodeListLabel(ctx, "comm_case.status", "waiting", "  Afventer svar ");
    let o = await getCodeListOverrides(archive.db);
    expect(applyCodeList(STATUS, o["comm_case.status"])).toEqual([
      ["open", "Åben"],
      ["waiting", "Afventer svar"],
      ["closed", "Lukket"],
    ]);
    await setCodeListLabel(ctx, "comm_case.status", "waiting", "");
    o = await getCodeListOverrides(archive.db);
    expect(o["comm_case.status"]).toBeUndefined();
  });

  it("a hidden value is left out of dropdowns, except where a record already has it", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    await setCodeListHidden(ctx, "comm_case.status", "waiting", true);
    const o = (await getCodeListOverrides(archive.db))["comm_case.status"];
    expect(applyCodeList(STATUS, o).map(([k]) => k)).toEqual(["open", "closed"]);
    expect(applyCodeList(STATUS, o, "waiting").map(([k]) => k)).toEqual(["open", "waiting", "closed"]);
    await setCodeListHidden(ctx, "comm_case.status", "waiting", false);
    expect((await getCodeListOverrides(archive.db))["comm_case.status"]).toBeUndefined();
  });

  it("bad input is refused or dropped", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    await expect(setCodeListLabel(ctx, "policy.kind; DROP", "car", "x")).rejects.toThrow();
    await expect(setCodeListLabel(ctx, "policy.kind", "car", "x".repeat(61))).rejects.toThrow();
    expect(normalizeCodeListOverrides({ "policy.kind": { labels: { car: 3, home_contents: " Indbo " }, hidden: ["car", 5] }, "bad key!": {} })).toEqual({
      "policy.kind": { labels: { home_contents: "Indbo" }, hidden: ["car"] },
    });
  });
});

describe("Butiksafdelinger is an editable value list", () => {
  it("has the built-in sections and picks up sections used by shopping items", async () => {
    const { env, archive } = await newArchive();
    expect(TEXT_LISTS.some((l) => l.key === "shop_category")).toBe(true);
    const before = (await textListValues(archive.db, "shop_category")).map((v) => v.value);
    expect(before).toEqual(expect.arrayContaining(["Frugt og grønt", "Mejeri", "Andet"]));
    const ctx = ctxFor(env, archive);
    const { list } = await generateShoppingList(ctx, "2026-11-23");
    await addShoppingItem(ctx, String(list.id), { name: "Kaffebønner", category: "Kaffe og te" });
    const after = await textListValues(archive.db, "shop_category");
    expect(after.find((v) => v.value === "Kaffe og te")).toMatchObject({ used: 1 });
  });
});
