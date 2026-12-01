/** BBR information on a property and its buildings (migration 0022). */
import type { DbAdapter } from "../db/adapter";
import type { Row } from "../domain/registry";

export interface BuildingRow extends Row {
  id: string;
  property_id: string;
  name: string;
  bbr_building_number: number | null;
  use_code: string | null;
  construction_year: number | null;
  rebuild_year: number | null;
  built_area_m2: number | null;
  total_floor_area_m2: number | null;
  residential_area_m2: number | null;
  commercial_area_m2: number | null;
  basement_area_m2: number | null;
  attic_area_m2: number | null;
  floors: number | null;
  wall_material: string | null;
  roof_material: string | null;
  heating_installation: string | null;
  heating_medium: string | null;
  supplementary_heating: string | null;
  water_supply: string | null;
  drainage: string | null;
  units: number | null;
  rooms: number | null;
  toilets: number | null;
  bathrooms: number | null;
  notes: string | null;
  archived_at: string | null;
}

export interface BbrAttention {
  /** Stable key, e.g. 'asbestos_material:<building id>'. */
  key: string;
  building_id: string | null;
  text: string;
}

export interface BbrOverview {
  buildings: BuildingRow[];
  totals: {
    buildings: number;
    built_area_m2: number;
    residential_area_m2: number;
    commercial_area_m2: number;
    oldest_construction_year: number | null;
  };
  attention: BbrAttention[];
}

/** Active buildings of a property, ordered by BBR building number and then name. */
export async function listBuildings(db: DbAdapter, propertyId: string): Promise<BuildingRow[]> {
  return db.select<BuildingRow>(
    `SELECT * FROM property_building WHERE property_id = ? AND archived_at IS NULL
      ORDER BY bbr_building_number IS NULL, bbr_building_number, name COLLATE NOCASE`,
    [propertyId],
  );
}

const sum = (rows: BuildingRow[], key: keyof BuildingRow) => rows.reduce((a, r) => a + (typeof r[key] === "number" ? (r[key] as number) : 0), 0);

/**
 * Points worth knowing for maintenance, derived from the BBR values. They are hints, not facts:
 * BBR only says what was registered, and the year rules follow the general Danish guidance
 * (PCB in buildings from 1950–1977, asbestos in materials before 1986).
 */
export function bbrAttention(buildings: BuildingRow[]): BbrAttention[] {
  const out: BbrAttention[] = [];
  for (const b of buildings) {
    const where = (part: string) => `${b.name}: ${part}`;
    const asbestosParts = [
      b.roof_material === "fibre_cement_asbestos" ? "taget" : null,
      b.wall_material === "fibre_cement_asbestos" ? "ydervæggene" : null,
    ].filter(Boolean);
    if (asbestosParts.length > 0) {
      out.push({
        key: `asbestos_material:${b.id}`,
        building_id: b.id,
        text: where(`${asbestosParts.join(" og ")} er registreret som fibercement med asbest. Brug en autoriseret fagmand ved reparation, maling eller nedrivning.`),
      });
    } else if (b.construction_year !== null && b.construction_year < 1986) {
      out.push({
        key: `asbestos_year:${b.id}`,
        building_id: b.id,
        text: where(`opført før 1986. Der kan være asbest i fx tag- og facadeplader, gulvbelægning eller rørisolering. Få det undersøgt før renovering.`),
      });
    }
    const years = [b.construction_year, b.rebuild_year].filter((y): y is number => y !== null);
    if (years.some((y) => y >= 1950 && y <= 1977)) {
      out.push({
        key: `pcb:${b.id}`,
        building_id: b.id,
        text: where(`opført eller ombygget i 1950–1977. Der kan være PCB i fuger, termoruder og maling. Få det undersøgt før renovering.`),
      });
    }
    if (b.roof_material === "thatch") {
      out.push({ key: `thatch:${b.id}`, building_id: b.id, text: where("stråtag. Planlæg jævnligt eftersyn af tag og mønning.") });
    }
    if (b.heating_medium === "oil") {
      out.push({ key: `oil:${b.id}`, building_id: b.id, text: where("oliefyr. Hold øje med olietankens alder og tilstand, og planlæg udskiftning af varmekilden.") });
    }
    if (b.water_supply === "own_borehole" || b.water_supply === "well") {
      out.push({ key: `water:${b.id}`, building_id: b.id, text: where("egen vandforsyning. Få drikkevandet analyseret jævnligt.") });
    }
    if (b.drainage && ["septic_soakaway", "septic_outlet", "holding_tank", "treatment_plant"].includes(b.drainage)) {
      out.push({ key: `drainage:${b.id}`, building_id: b.id, text: where("privat spildevandsanlæg. Husk tømning og eftersyn.") });
    }
  }
  return out;
}

/** The property's buildings with totals and attention points (spec 04 Bolig og inventar › BBR). */
export async function bbrOverview(db: DbAdapter, propertyId: string): Promise<BbrOverview> {
  const buildings = await listBuildings(db, propertyId);
  const years = buildings.map((b) => b.construction_year).filter((y): y is number => y !== null);
  return {
    buildings,
    totals: {
      buildings: buildings.length,
      built_area_m2: sum(buildings, "built_area_m2"),
      residential_area_m2: sum(buildings, "residential_area_m2"),
      commercial_area_m2: sum(buildings, "commercial_area_m2"),
      oldest_construction_year: years.length > 0 ? Math.min(...years) : null,
    },
    attention: bbrAttention(buildings),
  };
}
