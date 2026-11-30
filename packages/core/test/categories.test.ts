import { describe, expect, it } from "vitest";
import {
  categoryPathMap,
  categoryRulesWithNames,
  createEntity,
  listTransactions,
  masterListRows,
  monthFinance,
  recurringSummary,
  suggestCategories,
  updateEntity,
  ValidationError,
} from "../src";
import { ctxFor, newArchive } from "./helpers";

describe("category paths", () => {
  it("builds the full path root first and stops at a parent cycle", () => {
    const m = categoryPathMap([
      { id: "a", name: "Bolig", parent_id: null },
      { id: "b", name: "Ejendomsudgifter", parent_id: "a" },
      { id: "c", name: "Service", parent_id: "b" },
      { id: "x", name: "X", parent_id: "y" },
      { id: "y", name: "Y", parent_id: "x" },
    ]);
    expect(m.get("c")).toBe("Bolig › Ejendomsudgifter › Service");
    expect(m.get("a")).toBe("Bolig");
    expect(m.get("x")).toBe("Y › X");
  });

  it("lists show which parent a repeated subcategory name belongs to", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const db = archive.db;
    const car = await createEntity(ctx, "category", { name: "Bil", kind: "expense" });
    const house = await createEntity(ctx, "category", { name: "Ejendomsudgifter", kind: "expense" });
    const carService = await createEntity(ctx, "category", { name: "Service", kind: "expense", parent_id: String(car.id) });
    const houseService = await createEntity(ctx, "category", { name: "Service", kind: "expense", parent_id: String(house.id) });

    await createEntity(ctx, "recurring_expense", { name: "Rottespærre", amount_minor: 69500, period: "year", category_id: String(houseService.id) });
    await createEntity(ctx, "recurring_expense", { name: "Bilservice", amount_minor: 300000, period: "year", category_id: String(carService.id) });
    const rec = await recurringSummary(db);
    expect(rec.items.find((i) => i.name === "Rottespærre")?.category_name).toBe("Ejendomsudgifter › Service");
    expect(rec.items.find((i) => i.name === "Bilservice")?.category_name).toBe("Bil › Service");

    const acc = await createEntity(ctx, "account", { name: "K" });
    await createEntity(ctx, "bank_transaction", { account_id: String(acc.id), booking_date: "2026-11-02", text: "Værksted", amount_minor: -100000, category_id: String(carService.id), dedupe_hash: "1" });
    expect((await listTransactions(db))[0]?.category_name).toBe("Bil › Service");

    await createEntity(ctx, "category_rule", { match_type: "contains", pattern: "Værksted", category_id: String(carService.id) });
    expect((await categoryRulesWithNames(db)).find((r) => r.pattern === "Værksted")?.category_name).toBe("Bil › Service");
    await createEntity(ctx, "bank_transaction", { account_id: String(acc.id), booking_date: "2026-11-03", text: "Værksted Nord", amount_minor: -5000, dedupe_hash: "2" });
    expect((await suggestCategories(db)).find((s) => s.text === "Værksted Nord")?.category_name).toBe("Bil › Service");

    const sub = await createEntity(ctx, "category", { name: "Dæk", kind: "expense", parent_id: String(carService.id) });
    expect((await masterListRows(db, "category")).find((r) => r.id === sub.id)?.parent_name).toBe("Bil › Service");
  });
});

describe("category parent cycles", () => {
  it("a category cannot be its own parent or sit under its own subcategory", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const a = await createEntity(ctx, "category", { name: "A", kind: "expense" });
    const b = await createEntity(ctx, "category", { name: "B", kind: "expense", parent_id: String(a.id) });
    const c = await createEntity(ctx, "category", { name: "C", kind: "expense", parent_id: String(b.id) });
    await expect(updateEntity(ctx, "category", String(a.id), { parent_id: String(a.id) })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateEntity(ctx, "category", String(a.id), { parent_id: String(c.id) })).rejects.toBeInstanceOf(ValidationError);
    const [row] = await archive.db.select<{ parent_id: string | null }>("SELECT parent_id FROM category WHERE id = ?", [String(a.id)]);
    expect(row?.parent_id).toBeNull();
    // Moving to an unrelated parent still works.
    const d = await createEntity(ctx, "category", { name: "D", kind: "expense" });
    await expect(updateEntity(ctx, "category", String(c.id), { parent_id: String(d.id) })).resolves.toMatchObject({ parent_id: d.id });
  });

  it("the month overview does not hang on a cycle already stored in an old archive", async () => {
    const { env, archive } = await newArchive();
    const ctx = ctxFor(env, archive);
    const a = await createEntity(ctx, "category", { name: "A", kind: "expense" });
    const b = await createEntity(ctx, "category", { name: "B", kind: "expense", parent_id: String(a.id) });
    await archive.db.execute("UPDATE category SET parent_id = ? WHERE id = ?", [String(b.id), String(a.id)]);
    const acc = await createEntity(ctx, "account", { name: "K" });
    await createEntity(ctx, "bank_transaction", { account_id: String(acc.id), booking_date: "2026-11-02", text: "x", amount_minor: -1000, category_id: String(b.id), dedupe_hash: "1" });
    const m = await monthFinance(archive.db, "2026-11");
    expect(m.rows.reduce((s, r) => s + r.actual, 0)).toBe(1000);
  });
});
