import { describe, expect, it } from "vitest";
import {
  addCustomIcon,
  checkSvgIcon,
  createEntity,
  CUSTOM_ICON_MAX_BYTES,
  customIconId,
  customIcons,
  removeCustomIcon,
  deleteItemsPermanently,
  getRecordIcon,
  RECORD_ICON_COLORS,
  RECORD_ICON_GROUPS,
  RECORD_ICON_KEYWORDS,
  RECORD_ICON_NAMES,
  RECORD_ICONS,
  recordIcons,
  searchRecordIcons,
  setRecordIcon,
  ValidationError,
} from "../src";
import { ctxFor, newArchive } from "./helpers";

describe("record icons", () => {
  it("sets, changes and removes a record's icon and color, with audit", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const drill = await createEntity(ctx, "item", { name: "Boremaskine" });
    const lamp = await createEntity(ctx, "item", { name: "Lampe" });
    const id = String(drill.id);

    await setRecordIcon(ctx, "item", id, { icon: "drill", color: "#DC2626" });
    await setRecordIcon(ctx, "item", String(lamp.id), { icon: "lamp" });
    expect(await getRecordIcon(archive.db, "item", id)).toEqual({ icon: "drill", color: "#dc2626" });
    const all = await recordIcons(archive.db, "item");
    expect(all.size).toBe(2);
    expect(all.get(String(lamp.id))).toEqual({ icon: "lamp", color: null });
    // Other types do not see them.
    expect((await recordIcons(archive.db, "vehicle")).size).toBe(0);

    await setRecordIcon(ctx, "item", id, { icon: "wrench", color: "#2563eb" });
    expect(await getRecordIcon(archive.db, "item", id)).toEqual({ icon: "wrench", color: "#2563eb" });
    await setRecordIcon(ctx, "item", id, null);
    expect(await getRecordIcon(archive.db, "item", id)).toBeNull();

    const audit = await archive.db.select<{ action: string }>("SELECT action FROM audit_log WHERE entity_type = 'setting' AND entity_id = ? ORDER BY rowid", [`record_icon:item:${id}`]);
    expect(audit.map((a) => a.action)).toEqual(["create", "update", "delete"]);
  });

  it("rejects unknown icons, bad colors and types without icons", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const car = await createEntity(ctx, "vehicle", { name: "Bilen" });
    const id = String(car.id);
    await expect(setRecordIcon(ctx, "vehicle", id, { icon: "rocket-ship" })).rejects.toBeInstanceOf(ValidationError);
    await expect(setRecordIcon(ctx, "vehicle", id, { icon: "car", color: "red" })).rejects.toBeInstanceOf(ValidationError);
    await expect(setRecordIcon(ctx, "audit_log", id, { icon: "car" })).rejects.toBeInstanceOf(ValidationError);
    await expect(setRecordIcon(ctx, "vehicle", "x", { icon: "car" })).rejects.toBeInstanceOf(ValidationError);
    expect(await getRecordIcon(archive.db, "vehicle", id)).toBeNull();
  });

  it("offers plenty of icons and colors, and the icon goes when an item is deleted for good", async () => {
    expect(RECORD_ICON_NAMES.length).toBeGreaterThanOrEqual(250);
    for (const c of RECORD_ICON_COLORS) expect(c.color).toMatch(/^#[0-9a-f]{6}$/);
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const item = await createEntity(ctx, "item", { name: "Gammel stol" });
    await setRecordIcon(ctx, "item", String(item.id), { icon: "armchair", color: "#78716c" });
    await deleteItemsPermanently(ctx, [String(item.id)], { withComponents: false });
    expect(await getRecordIcon(archive.db, "item", String(item.id))).toBeNull();
  });

  it("keeps the icons stored by earlier versions and puts every icon in exactly one group", () => {
    // Names from the first icon set (01.12.2026) may be stored in archives.
    for (const n of ["package", "house", "drill", "lamp", "car", "bike", "dog", "paw-print", "piggy-bank", "shield", "archive", "tag"]) {
      expect(n in RECORD_ICONS).toBe(true);
    }
    const grouped = RECORD_ICON_GROUPS.flatMap((g) => g.icons);
    expect(new Set(grouped).size).toBe(grouped.length);
    expect([...grouped].sort()).toEqual([...RECORD_ICON_NAMES].sort());
    for (const g of ["Hjem og bolig", "Økonomi", "Køretøjer og transport", "Sundhed og forsikring", "Hobby og sport"]) {
      expect(RECORD_ICON_GROUPS.some((x) => x.label === g)).toBe(true);
    }
    // Labels name the buttons, so they must be unique.
    const labels = Object.values(RECORD_ICONS);
    expect(new Set(labels).size).toBe(labels.length);
    for (const n of Object.keys(RECORD_ICON_KEYWORDS)) expect(n in RECORD_ICONS).toBe(true);
  });

  it("searches icons by Danish label, search word, group and Lucide name", () => {
    expect(searchRecordIcons("")).toEqual(RECORD_ICON_NAMES);
    expect(searchRecordIcons("  ")).toEqual(RECORD_ICON_NAMES);
    expect(searchRecordIcons("Køleskab")).toContain("refrigerator");
    expect(searchRecordIcons("benzin")).toContain("fuel");
    expect(searchRecordIcons("økonomi")).toContain("piggy-bank");
    expect(searchRecordIcons("washing")).toContain("washing-machine");
    expect(searchRecordIcons("bad bruser")).toEqual(["shower-head"]);
    expect(searchRecordIcons("bil")).not.toContain("dog");
    expect(searchRecordIcons("zzqq")).toEqual([]);
  });
});

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h20v20H2z" fill="#16a34a"/></svg>';

describe("custom SVG icons (wish 09.12.2026)", () => {
  it("accepts plain SVG files from drawing programs, and refuses anything active or linked", () => {
    expect(checkSvgIcon(`\uFEFF  ${SVG}\n`)).toBe(SVG);
    const illustrator = `<?xml version="1.0" encoding="utf-8"?>\n<!-- Generator: Adobe Illustrator -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n${SVG}`;
    expect(checkSvgIcon(illustrator)).not.toMatch(/DOCTYPE/);
    expect(() => checkSvgIcon('<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"/></defs><use href="#g"/><rect fill="url(#g)"/><image href="data:image/png;base64,AAAA"/></svg>')).not.toThrow();
    const bad = [
      "",
      "<html><body/></html>",
      "<svg><rect/>",
      '<svg><script>alert(1)</script></svg>',
      '<svg onload="alert(1)"><rect/></svg>',
      '<svg><rect ONCLICK = "x()"/></svg>',
      '<svg><a href="java\nscript:alert(1)"><rect/></a></svg>',
      '<svg><foreignObject><div/></foreignObject></svg>',
      '<!DOCTYPE svg [<!ENTITY x "y">]><svg>&x;</svg>',
      '<svg><image href="https://example.invalid/a.png"/></svg>',
      '<svg><use xlink:href="other.svg#a"/></svg>',
      '<svg><style>@import "x.css";</style></svg>',
      '<svg><rect style="fill:url(https://example.invalid/x)"/></svg>',
      `<svg>${"x".repeat(CUSTOM_ICON_MAX_BYTES)}</svg>`,
    ];
    for (const b of bad) expect(() => checkSvgIcon(b), b.slice(0, 60)).toThrow(ValidationError);
  });

  it("uploads an icon, uses it on records, and removing it sends the records back to their standard icon", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const drill = await createEntity(ctx, "item", { name: "Boremaskine" });
    const lamp = await createEntity(ctx, "item", { name: "Lampe" });
    const mine = await addCustomIcon(ctx, "Min boremaskine.svg", SVG);
    expect(mine.name).toBe("Min boremaskine");
    expect((await customIcons(archive.db)).map((c) => c.name)).toEqual(["Min boremaskine"]);

    await setRecordIcon(ctx, "item", String(drill.id), { icon: `custom:${mine.id}`, color: null });
    await setRecordIcon(ctx, "item", String(lamp.id), { icon: "lamp" });
    expect(await getRecordIcon(archive.db, "item", String(drill.id))).toEqual({ icon: `custom:${mine.id}`, color: null });
    expect(customIconId(`custom:${mine.id}`)).toBe(mine.id);
    expect(customIconId("lamp")).toBeNull();
    // An unknown custom icon is refused.
    await expect(setRecordIcon(ctx, "item", String(lamp.id), { icon: "custom:00000000-0000-0000-0000-000000000000" })).rejects.toThrow(ValidationError);
    await expect(addCustomIcon(ctx, "Ond", '<svg onload="x()"/>')).rejects.toThrow(ValidationError);

    await removeCustomIcon(ctx, mine.id);
    expect(await customIcons(archive.db)).toEqual([]);
    expect(await getRecordIcon(archive.db, "item", String(drill.id))).toBeNull();
    expect(await getRecordIcon(archive.db, "item", String(lamp.id))).toEqual({ icon: "lamp", color: null });
    // The SVG is not copied into the audit log.
    const audit = await archive.db.select<{ diff_json: string | null }>("SELECT diff_json FROM audit_log WHERE entity_id = ?", [`custom_icon:${mine.id}`]);
    expect(audit).toHaveLength(2);
    expect(audit.map((a) => a.diff_json ?? "").join("")).not.toContain("<svg");
  });
});
