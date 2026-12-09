/**
 * Saved layouts for the timeline on Overblik (AFVIGELSER F59). A layout is a list of series (what
 * to show and how), a period, a bucket size, filters and display options. Layouts live in the
 * `setting` table, so they are part of the database snapshot in every backup, the JSON export and
 * the audit log. No migration is needed.
 */
import { z } from "zod";
import type { DbAdapter } from "../db/adapter";
import { recordUndo } from "../db/journal";
import { ValidationError, type Ctx } from "../repo/entities";
import { getSetting, setSetting } from "../repo/settings";

export const LAYOUTS_KEY = "timeline.layouts";
export const activeLayoutKey = (userId: string | null) => `timeline.active:${userId ?? "none"}`;

export const SERIES_DISPLAYS = ["bar", "line", "area", "step", "markers"] as const;
export type SeriesDisplay = (typeof SERIES_DISPLAYS)[number];
export const GRANULARITIES = ["week", "month", "quarter"] as const;
export type Granularity = (typeof GRANULARITIES)[number];

/** A colour is a hex code or a theme token ("module:finance", "accent", "danger"). Null = automatic. */
const colorSchema = z
  .string()
  .regex(/^(#[0-9a-fA-F]{6}|module:[a-z]+|accent|danger|text|muted)$/, "Ugyldig farve")
  .nullable();

const idSchema = z.string().min(1).max(80);

export const seriesSchema = z.object({
  id: idSchema,
  source: z.string().min(1).max(80),
  /** Source parameters, for example the category or the vehicle. */
  params: z.record(z.string().max(80)).default({}),
  label: z.string().max(80).nullable().default(null),
  display: z.enum(SERIES_DISPLAYS).default("line"),
  color: colorSchema.default(null),
  axis: z.enum(["auto", "left", "right"]).default("auto"),
  /** Running total over the period. */
  cumulative: z.boolean().default(false),
  dashed: z.boolean().default(false),
  smooth: z.boolean().default(true),
  visible: z.boolean().default(true),
});
export type TimelineSeries = z.infer<typeof seriesSchema>;

export const rangeSchema = z.discriminatedUnion("kind", [
  /** `back` months up to and including this month, plus `ahead` months after it. */
  z.object({ kind: z.literal("relative"), back: z.number().int().min(1).max(120), ahead: z.number().int().min(0).max(36).default(0) }),
  /** From the first of January this year. */
  z.object({ kind: z.literal("ytd"), ahead: z.number().int().min(0).max(36).default(0) }),
  z.object({
    kind: z.literal("custom"),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
]);
export type TimelineRange = z.infer<typeof rangeSchema>;

export const layoutSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1, "Layoutet skal have et navn").max(60),
  range: rangeSchema.default({ kind: "relative", back: 12, ahead: 0 }),
  granularity: z.enum(GRANULARITIES).default("month"),
  series: z.array(seriesSchema).max(24, "Højst 24 serier i en visning").default([]),
  filters: z
    .object({
      /** Only transactions on these accounts (empty = all). */
      accountIds: z.array(idSchema).max(50).default([]),
      /** Only transactions for these persons or households, or "none" for neither (empty = all). */
      partyIds: z.array(idSchema).max(50).default([]),
    })
    .default({}),
  options: z
    .object({
      stackBars: z.boolean().default(false),
      grid: z.boolean().default(true),
      animate: z.boolean().default(true),
      height: z.enum(["s", "m", "l"]).default("m"),
      /** Show a dashed "today" line. */
      today: z.boolean().default(true),
      /** Leave out series without a single point in the period (chart, table and legend; ønske 09.12.2026). */
      hideEmpty: z.boolean().default(false),
    })
    .default({}),
  updated_at: z.string().nullable().default(null),
});
export type TimelineLayout = z.infer<typeof layoutSchema>;
export type TimelineLayoutInput = z.input<typeof layoutSchema>;

const storeSchema = z.object({ version: z.literal(1), layouts: z.array(z.unknown()) });

/** The layouts every archive starts with. They are only stored once the user saves a change. */
export function defaultTimelineLayouts(): TimelineLayout[] {
  return [
    layoutSchema.parse({
      id: "default-finance",
      name: "Økonomi",
      range: { kind: "relative", back: 12, ahead: 0 },
      series: [
        { id: "s-expense", source: "finance.expense", display: "bar", color: "module:food" },
        { id: "s-income", source: "finance.income", display: "bar", color: "module:finance" },
        { id: "s-net", source: "finance.net", display: "area", color: "module:overview" },
        { id: "s-budget", source: "finance.budget", display: "line", color: "text", dashed: true, smooth: false },
      ],
    }),
    layoutSchema.parse({
      id: "default-activity",
      name: "Aktivitet",
      range: { kind: "relative", back: 6, ahead: 3 },
      granularity: "week",
      options: { stackBars: true },
      series: [
        { id: "s-done", source: "tasks.completed", display: "bar", color: "module:tasks" },
        { id: "s-due", source: "tasks.due", display: "bar", color: "module:calendar" },
        { id: "s-wo", source: "events.work_order", display: "line", color: "module:maintenance" },
        { id: "s-policy", source: "events.policy", display: "markers", color: "module:insurance" },
        { id: "s-warranty", source: "events.warranty", display: "markers", color: "module:home" },
      ],
    }),
  ];
}

/** Parses one layout, dropping nothing silently: invalid input throws a ValidationError in Danish. */
export function parseTimelineLayout(input: unknown): TimelineLayout {
  const r = layoutSchema.safeParse(input);
  if (!r.success) throw ValidationError.fromZod(r.error, "timeline_layout");
  const ids = new Set<string>();
  for (const s of r.data.series) {
    if (ids.has(s.id)) throw new ValidationError([{ path: "series", message: "To serier har samme id" }], "timeline_layout");
    ids.add(s.id);
  }
  return r.data;
}

/** Stored layouts (invalid entries from a newer version are skipped), or the defaults if none are stored. */
export async function listTimelineLayouts(db: DbAdapter): Promise<TimelineLayout[]> {
  const raw = await getSetting<unknown>(db, LAYOUTS_KEY, null);
  const store = storeSchema.safeParse(raw);
  if (!store.success) return defaultTimelineLayouts();
  const out: TimelineLayout[] = [];
  for (const l of store.data.layouts) {
    const p = layoutSchema.safeParse(l);
    if (p.success) out.push(p.data);
  }
  return out.length ? out : defaultTimelineLayouts();
}

async function writeLayouts(ctx: Ctx, layouts: TimelineLayout[]): Promise<void> {
  await setSetting(ctx, LAYOUTS_KEY, { version: 1, layouts });
}

/** Creates or replaces a layout (matched by id). Returns the stored layout. */
export async function saveTimelineLayout(ctx: Ctx, input: unknown): Promise<TimelineLayout> {
  const layout = { ...parseTimelineLayout(input), updated_at: ctx.clock.nowIso() };
  const all = await listTimelineLayouts(ctx.db);
  const i = all.findIndex((l) => l.id === layout.id);
  if (i >= 0) all[i] = layout;
  else {
    if (all.length >= 30) throw new ValidationError([{ path: "", message: "Højst 30 visninger" }], "timeline_layout");
    if (all.some((l) => l.name.toLowerCase() === layout.name.toLowerCase()))
      throw new ValidationError([{ path: "name", message: `Der findes allerede en visning med navnet "${layout.name}"` }], "timeline_layout");
    all.push(layout);
  }
  await writeLayouts(ctx, all);
  return layout;
}

/** Deletes a layout. The last layout cannot be deleted. */
export async function deleteTimelineLayout(ctx: Ctx, id: string): Promise<void> {
  const all = await listTimelineLayouts(ctx.db);
  const rest = all.filter((l) => l.id !== id);
  if (rest.length === all.length) return;
  if (rest.length === 0) throw new ValidationError([{ path: "", message: "Den sidste visning kan ikke slettes" }], "timeline_layout");
  await writeLayouts(ctx, rest);
  recordUndo(ctx.db, { kind: "mark", label: `Layoutet "${all.find((l) => l.id === id)!.name}" er slettet` });
}

/** The layout the user last chose (falls back to the first layout). */
export async function activeTimelineLayout(db: DbAdapter, userId: string | null): Promise<TimelineLayout> {
  const all = await listTimelineLayouts(db);
  const id = await getSetting<string>(db, activeLayoutKey(userId), "");
  return all.find((l) => l.id === id) ?? all[0]!;
}

export async function setActiveTimelineLayout(ctx: Ctx, id: string): Promise<void> {
  await setSetting(ctx, activeLayoutKey(ctx.userId), id);
}
