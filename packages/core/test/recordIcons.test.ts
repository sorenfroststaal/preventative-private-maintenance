import { describe, expect, it } from "vitest";
import {
  createEntity,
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
