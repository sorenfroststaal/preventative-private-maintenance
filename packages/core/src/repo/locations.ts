/**
 * Rooms and storage (schemaVersion 30): a location with kind NULL is a room or area; with a kind it is
 * a storage (Skab, Hylde, Flyttekasse, Bøtte …) inside a room or another storage (parent_id).
 */
import type { DbAdapter } from "../db/adapter";
import type { Row } from "../domain/registry";
import { ValidationError } from "./entities";

export interface LocationPath {
  id: string;
  property_id: string;
  name: string;
  kind: string | null;
  /** "Garage › Skab › Bøtte 3": the room and every storage down to this place. */
  path: string;
  /** The room (or area) the place is in: itself for a room, the nearest room above for a storage. */
  room_id: string | null;
  room: string | null;
  /** The storage part below the room: "Skab › Bøtte 3", or null for a room. */
  storage: string | null;
}

/** Every active location with its path, room and storage part, keyed by id. */
export async function locationPaths(db: DbAdapter): Promise<Map<string, LocationPath>> {
  const rows = await db.select<{ id: string; property_id: string; parent_id: string | null; name: string; kind: string | null }>(
    "SELECT id, property_id, parent_id, name, kind FROM location WHERE archived_at IS NULL",
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = new Map<string, LocationPath>();
  for (const r of rows) {
    // Walk up to the top (at most as many steps as there are places, so a cycle in old data ends).
    const chain = [r];
    let cur = r;
    for (let i = 0; i < rows.length && cur.parent_id && byId.has(cur.parent_id); i++) {
      cur = byId.get(cur.parent_id)!;
      if (chain.includes(cur)) break;
      chain.unshift(cur);
    }
    let roomIdx = -1;
    for (let i = chain.length - 1; i >= 0; i--) {
      if (!chain[i]!.kind) {
        roomIdx = i;
        break;
      }
    }
    const room = roomIdx >= 0 ? chain[roomIdx]! : null;
    const below = chain.slice(roomIdx + 1);
    out.set(r.id, {
      id: r.id,
      property_id: r.property_id,
      name: r.name,
      kind: r.kind,
      path: chain.map((c) => c.name).join(" › "),
      room_id: room?.id ?? null,
      room: room?.name ?? null,
      storage: below.length ? below.map((c) => c.name).join(" › ") : null,
    });
  }
  return out;
}

/** Active locations sorted as a tree (each place right after the place it is in), with depth. */
export async function locationTree(db: DbAdapter, propertyId?: string): Promise<(LocationPath & { depth: number; parent_id: string | null })[]> {
  const rows = await db.select<{ id: string; parent_id: string | null; name: string; property_id: string }>(
    "SELECT id, parent_id, name, property_id FROM location WHERE archived_at IS NULL AND (? IS NULL OR property_id = ?)",
    [propertyId ?? null, propertyId ?? null],
  );
  const paths = await locationPaths(db);
  const ids = new Set(rows.map((r) => r.id));
  const kids = new Map<string | null, typeof rows>();
  for (const r of rows) {
    const p = r.parent_id && ids.has(r.parent_id) ? r.parent_id : null;
    kids.set(p, [...(kids.get(p) ?? []), r]);
  }
  for (const list of kids.values()) list.sort((a, b) => a.name.localeCompare(b.name, "da"));
  const out: (LocationPath & { depth: number; parent_id: string | null })[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const r of kids.get(parent) ?? []) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      out.push({ ...paths.get(r.id)!, depth, parent_id: r.parent_id });
      walk(r.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/**
 * Rules for a location before it is written: a storage lies in a room or another storage, a place lies
 * in the same property as the place it is in, and never in itself.
 */
export async function checkLocation(db: DbAdapter, row: Row, id: string | null): Promise<void> {
  const fail = (path: string, message: string) => {
    throw new ValidationError([{ path, message }], "location");
  };
  const kind = typeof row.kind === "string" ? row.kind.trim() : null;
  const parentId = (row.parent_id as string | null) ?? null;
  if (kind && !parentId) fail("parent_id", "Vælg det rum eller den opbevaring, opbevaringen står i");
  if (!parentId) return;
  if (id && parentId === id) fail("parent_id", "Et sted kan ikke ligge i sig selv");
  const [parent] = await db.select<{ property_id: string }>("SELECT property_id FROM location WHERE id = ?", [parentId]);
  if (!parent) fail("parent_id", "Stedet findes ikke");
  if (parent!.property_id !== row.property_id) fail("parent_id", "Stedet skal ligge i samme bolig");
  if (id) {
    // Not inside one of its own places.
    const below = await db.select<{ id: string }>(
      `WITH RECURSIVE sub(id) AS (SELECT id FROM location WHERE parent_id = ? UNION SELECT l.id FROM location l JOIN sub s ON l.parent_id = s.id)
       SELECT id FROM sub`,
      [id],
    );
    if (below.some((b) => b.id === parentId)) fail("parent_id", "Et sted kan ikke ligge i et af de steder, der ligger i det");
  }
}

/** Active items per location id (for the counts in the tree of rooms and storage). */
export async function itemCountsPerLocation(db: DbAdapter): Promise<Map<string, number>> {
  const rows = await db.select<{ id: string; n: number }>(
    "SELECT location_id AS id, count(*) AS n FROM item WHERE archived_at IS NULL AND location_id IS NOT NULL GROUP BY location_id",
  );
  return new Map(rows.map((r) => [r.id, r.n]));
}
