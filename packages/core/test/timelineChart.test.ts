import { describe, expect, it } from "vitest";
import {
  activeTimelineLayout,
  createBackup,
  createEntity,
  createTask,
  createUser,
  completeOccurrence,
  defaultTimelineLayouts,
  deleteTimelineLayout,
  exportAllJson,
  kmValues,
  listTimelineLayouts,
  openArchive,
  parseTimelineLayout,
  rangeDates,
  restoreBackup,
  saveTimelineLayout,
  setActiveTimelineLayout,
  timelineBuckets,
  timelineData,
  timelineSources,
  ValidationError,
  type TimelineLayout,
  seriesHasPoints,
  monthSpan,
} from "../src";
import { ctxFor, newArchive, tempDir, track } from "./helpers";

const TODAY = "2026-11-24";

async function setup() {
  const { env, archive, root } = await newArchive();
  const ctx = ctxFor(env, archive);
  const { user } = await createUser(ctx, { name: "Anna", isAdmin: true });
  const uctx = ctxFor(env, archive, String(user.id));
  return { env, archive, root, uctx, userId: String(user.id) };
}

async function tx(uctx: ReturnType<typeof ctxFor>, accountId: string, date: string, amount: number, categoryId: string | null, n: number) {
  await uctx.db.execute(
    "INSERT INTO bank_transaction (id, account_id, booking_date, text, amount_minor, category_id, dedupe_hash) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [`t${n}`, accountId, date, `Postering ${n}`, amount, categoryId, `h${n}`],
  );
}

const layout = (series: unknown[], extra: Record<string, unknown> = {}): TimelineLayout =>
  parseTimelineLayout({ id: "l1", name: "Test", series, ...extra });

describe("timeline periods", () => {
  it("relative, ytd and custom ranges", () => {
    expect(rangeDates({ kind: "relative", back: 12, ahead: 0 }, TODAY)).toEqual({ from: "2025-12-01", to: "2026-11-30" });
    expect(rangeDates({ kind: "relative", back: 6, ahead: 3 }, TODAY)).toEqual({ from: "2026-06-01", to: "2027-02-28" });
    expect(rangeDates({ kind: "ytd", ahead: 0 }, TODAY)).toEqual({ from: "2026-01-01", to: "2026-11-30" });
    expect(rangeDates({ kind: "custom", from: "2026-05-10", to: "2026-03-01" }, TODAY)).toEqual({ from: "2026-03-01", to: "2026-05-10" });
  });

  it("ISO weeks over the new year, months and quarters", () => {
    const w = timelineBuckets("2026-12-28", "2027-01-10", "week");
    expect(w.map((b) => b.key)).toEqual(["2026-W53", "2027-W01"]);
    expect(w[0]).toMatchObject({ start: "2026-12-28", end: "2027-01-03" });
    expect(timelineBuckets("2026-01-15", "2026-03-02", "month").map((b) => `${b.key}:${b.end}`)).toEqual(["2026-01:2026-01-31", "2026-02:2026-02-28", "2026-03:2026-03-31"]);
    expect(timelineBuckets("2026-02-10", "2026-07-01", "quarter").map((b) => `${b.key}:${b.start}:${b.end}`)).toEqual(["2026-Q1:2026-01-01:2026-03-31", "2026-Q2:2026-04-01:2026-06-30", "2026-Q3:2026-07-01:2026-09-30"]);
  });
});

describe("timeline series", () => {
  it("finance: expense, income, net, category with subcategories, account filter, cumulative and budget", async () => {
    const { archive, uctx, userId } = await setup();
    const a1 = String((await createEntity(uctx, "account", { name: "Lønkonto" })).id);
    const a2 = String((await createEntity(uctx, "account", { name: "Budgetkonto" })).id);
    const home = String((await createEntity(uctx, "category", { name: "Bolig", kind: "expense" })).id);
    const power = String((await createEntity(uctx, "category", { name: "El", kind: "expense", parent_id: home })).id);
    const salary = String((await createEntity(uctx, "category", { name: "Løn", kind: "income" })).id);
    const transfer = String((await createEntity(uctx, "category", { name: "Overførsel", kind: "transfer" })).id);
    await tx(uctx, a1, "2026-10-05", 3000000, salary, 1);
    await tx(uctx, a1, "2026-10-10", -50000, power, 2);
    await tx(uctx, a2, "2026-11-03", -120000, home, 3);
    await tx(uctx, a2, "2026-11-04", -999999, transfer, 4);
    await tx(uctx, a1, "2026-11-20", -2500, null, 5);
    const budget = String((await createEntity(uctx, "budget", { year: 2026, name: "Familiebudget" })).id);
    await createEntity(uctx, "budget_line", { budget_id: budget, category_id: home, amount_minor: 310000 });

    const l = layout(
      [
        { id: "e", source: "finance.expense" },
        { id: "i", source: "finance.income" },
        { id: "n", source: "finance.net" },
        { id: "c", source: "finance.category", params: { categoryId: home } },
        { id: "cc", source: "finance.expense", cumulative: true },
        { id: "b", source: "finance.budget" },
      ],
      { range: { kind: "relative", back: 2 } },
    );
    const d = await timelineData(archive.db, l, { today: TODAY, userId });
    expect(d.buckets.map((b) => b.key)).toEqual(["2026-10", "2026-11"]);
    const v = Object.fromEntries(d.series.map((s) => [s.id, s.values]));
    expect(v.e).toEqual([50000, 122500]);
    expect(v.i).toEqual([3000000, 0]);
    expect(v.n).toEqual([2950000, -122500]);
    expect(v.c).toEqual([50000, 120000]);
    expect(v.cc).toEqual([50000, 172500]);
    expect(v.b).toEqual([310000, 310000]);
    expect(d.series.find((s) => s.id === "c")!.label).toBe("Kategori: Bolig");
    expect(d.series[0]!.unit).toBe("money");

    // Account filter.
    const only2 = await timelineData(archive.db, { ...l, filters: { accountIds: [a2], partyIds: [] } }, { today: TODAY, userId });
    expect(only2.series.find((s) => s.id === "e")!.values).toEqual([0, 120000]);

    // Weekly budget is the month's share per day: 7/31 of 3.100 kr.
    const weekly = await timelineData(archive.db, { ...l, granularity: "week", series: [l.series[5]!] }, { today: TODAY, userId, override: { from: "2026-10-05", to: "2026-10-11" } });
    expect(weekly.series[0]!.values).toEqual([70000]);
  });

  it("km driven is interpolated between readings and never extrapolated", async () => {
    const { archive, uctx } = await setup();
    const car = String((await createEntity(uctx, "vehicle", { name: "Familiebil" })).id);
    for (const [d, km] of [
      ["2026-01-01", 10000],
      ["2026-03-01", 13000],
    ] as const)
      await createEntity(uctx, "odometer_reading", { vehicle_id: car, reading_date: d, km });
    const months = timelineBuckets("2025-12-01", "2026-04-30", "month");
    const km = await kmValues(archive.db, months);
    // Jan: 31 of 59 days, Feb: 28 of 59 days. Dec and Apr have no readings around them.
    expect(km).toEqual([null, 1576, 1424, null, null]);
    expect((km[1] ?? 0) + (km[2] ?? 0)).toBe(3000);
  });

  it("tasks and events count per bucket, with markers", async () => {
    const { archive, uctx, userId } = await setup();
    const t = await createTask(uctx, { title: "Skift filter", module: "home", firstDueDate: "2026-11-10" });
    await createTask(uctx, { title: "Rens tagrender", module: "home", firstDueDate: "2026-12-02" });
    const [occ] = await archive.db.select<{ id: string }>("SELECT id FROM task_occurrence WHERE task_id = ?", [String(t.task.id)]);
    await completeOccurrence(uctx, occ!.id, { completedDate: "2026-11-12" });
    await createEntity(uctx, "policy", { title: "Indbo", kind: "home_contents", renewal_date: "2026-12-15" });
    const l = layout(
      [
        { id: "done", source: "tasks.completed" },
        { id: "due", source: "tasks.due" },
        { id: "pol", source: "events.policy", display: "markers" },
      ],
      { range: { kind: "relative", back: 2, ahead: 1 } },
    );
    const d = await timelineData(archive.db, l, { today: TODAY, userId });
    const v = Object.fromEntries(d.series.map((s) => [s.id, s.values]));
    expect(d.buckets.map((b) => b.key)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(v.done).toEqual([0, 1, 0]);
    // The policy also gets an automatic renewal task in December.
    expect(v.due).toEqual([0, 0, 2]);
    expect(v.pol).toEqual([0, 0, 1]);
    expect(d.series[2]!.markers).toEqual([{ date: "2026-12-15", title: "Fornyelse: Indbo", ref: expect.objectContaining({ type: "policy" }) }]);
  });

  it("an unknown source gives empty values instead of failing", async () => {
    const { archive, userId } = await setup();
    const d = await timelineData(archive.db, layout([{ id: "x", source: "future.thing" }], { range: { kind: "relative", back: 3 } }), { today: TODAY, userId });
    expect(d.series[0]).toMatchObject({ unknown: true, values: [null, null, null], label: "Ukendt dataelement" });
  });

  it("the catalogue offers categories and vehicles as parameters", async () => {
    const { archive, uctx } = await setup();
    const home = String((await createEntity(uctx, "category", { name: "Bolig", kind: "expense" })).id);
    await createEntity(uctx, "category", { name: "El", kind: "expense", parent_id: home });
    await createEntity(uctx, "vehicle", { name: "Familiebil" });
    const src = await timelineSources(archive.db);
    const cat = src.find((s) => s.id === "finance.category")!;
    expect(cat.params[0]!.required).toBe(true);
    expect(cat.params[0]!.options.map((o) => o.label)).toContain("Bolig › El");
    expect(src.find((s) => s.id === "vehicle.km")!.params[0]!.options.map((o) => o.label)).toEqual(["Familiebil"]);
    expect(src.find((s) => s.id === "events.policy")!.displays).toContain("markers");
    expect(src.find((s) => s.id === "finance.expense")!.displays).not.toContain("markers");
  });
});

describe("timeline layouts", () => {
  it("defaults until saved; save, rename, choose, delete; audited", async () => {
    const { archive, uctx } = await setup();
    expect((await listTimelineLayouts(archive.db)).map((l) => l.name)).toEqual(["Økonomi", "Aktivitet"]);
    expect((await activeTimelineLayout(archive.db, uctx.userId)).id).toBe("default-finance");

    const mine = await saveTimelineLayout(uctx, { id: "mine", name: "Min bil", series: [{ id: "km", source: "vehicle.km", display: "area", color: "#ff8800" }] });
    expect(mine.updated_at).toBeTruthy();
    expect(mine.series[0]).toMatchObject({ axis: "auto", visible: true, cumulative: false });
    expect((await listTimelineLayouts(archive.db)).map((l) => l.name)).toEqual(["Økonomi", "Aktivitet", "Min bil"]);

    await expect(saveTimelineLayout(uctx, { id: "other", name: "min bil" })).rejects.toThrow(/allerede en visning/);
    await expect(saveTimelineLayout(uctx, { id: "bad", name: "X", series: [{ id: "a", source: "finance.expense", color: "red; background:url(x)" }] })).rejects.toBeInstanceOf(ValidationError);

    await saveTimelineLayout(uctx, { ...mine, name: "Bilen" });
    await setActiveTimelineLayout(uctx, "mine");
    expect((await activeTimelineLayout(archive.db, uctx.userId)).name).toBe("Bilen");
    // Another user still sees the first layout.
    expect((await activeTimelineLayout(archive.db, "someone-else")).id).toBe("default-finance");

    await deleteTimelineLayout(uctx, "mine");
    expect((await activeTimelineLayout(archive.db, uctx.userId)).id).toBe("default-finance");
    await deleteTimelineLayout(uctx, "default-activity");
    await expect(deleteTimelineLayout(uctx, "default-finance")).rejects.toThrow(/sidste visning/);

    const audit = await archive.db.select<{ entity_id: string }>("SELECT entity_id FROM audit_log WHERE entity_type = 'setting' AND entity_id = 'timeline.layouts'");
    expect(audit.length).toBeGreaterThanOrEqual(3);
  });

  it("invalid stored entries are skipped; a broken store falls back to the defaults", async () => {
    const { archive, uctx } = await setup();
    await uctx.db.execute("INSERT INTO setting (key, value_json) VALUES ('timeline.layouts', ?)", [JSON.stringify({ version: 1, layouts: [{ id: "ok", name: "OK" }, { id: 5 }] })]);
    expect((await listTimelineLayouts(archive.db)).map((l) => l.id)).toEqual(["ok"]);
    await uctx.db.execute("UPDATE setting SET value_json = '\"garbage\"' WHERE key = 'timeline.layouts'");
    expect((await listTimelineLayouts(archive.db)).map((l) => l.id)).toEqual(defaultTimelineLayouts().map((l) => l.id));
  });

  it("layouts are in the backup, survive a restore and are in the JSON export", async () => {
    const { env, archive, uctx } = await setup();
    await saveTimelineLayout(uctx, { id: "mine", name: "Mit dashboard", series: [{ id: "e", source: "finance.expense", display: "bar", color: "module:health" }] });
    await setActiveTimelineLayout(uctx, "mine");
    const res = await createBackup(env, archive, uctx, tempDir());
    await archive.close();
    const target = `${tempDir()}/gendannet`;
    await restoreBackup(env, res.path, target);
    const restored = track(await openArchive(env, target, { appVersion: "0.1.0-test" }));
    const layouts = await listTimelineLayouts(restored.db);
    expect(layouts.map((l) => l.name)).toEqual(["Økonomi", "Aktivitet", "Mit dashboard"]);
    expect(layouts[2]!.series[0]!.color).toBe("module:health");
    expect((await activeTimelineLayout(restored.db, uctx.userId)).id).toBe("mine");
    const json = JSON.parse(await exportAllJson(restored.db, "2026-11-24T10:00:00Z")) as { tables: { setting: { key: string }[] } };
    expect(json.tables.setting.map((s) => s.key)).toContain("timeline.layouts");
  });
});

describe("timeline: hide empty series and from/to periods (ønske 09.12.2026)", () => {
  it("knows which series have points, and layouts default to showing all", () => {
    const base = { id: "x", label: "X", unit: "count" as const, module: "tasks", markers: [] };
    expect(seriesHasPoints({ ...base, values: [null, 0, 0] })).toBe(false);
    expect(seriesHasPoints({ ...base, values: [null, 0, 3] })).toBe(true);
    expect(seriesHasPoints({ ...base, values: [0], markers: [{ date: "2026-12-01", title: "Police", ref: { type: "policy", id: "p" } }] })).toBe(true);
    expect(parseTimelineLayout({ id: "l1", name: "Min" }).options.hideEmpty).toBe(false);
    expect(parseTimelineLayout({ id: "l1", name: "Min", options: { hideEmpty: true } }).options.hideEmpty).toBe(true);
  });
  it("turns a from/to choice into the end month and the number of months", () => {
    expect(monthSpan("2025-12-01", "2026-11-30")).toEqual({ end: "2026-11-30", months: 12 });
    expect(monthSpan("2026-10-15", "2026-10-20")).toEqual({ end: "2026-10-20", months: 1 });
    expect(monthSpan("2026-11-30", "2026-03-01")).toEqual({ end: "2026-11-30", months: 9 });
    expect(monthSpan("2000-01-01", "2026-01-01").months).toBe(120);
  });
});
