/**
 * BBR value lists for property_building (migration 0022). Keys are stored in the database;
 * the Danish labels follow the wording of a BBR-meddelelse so the user can type from it.
 */
export type BbrOptions = readonly (readonly [string, string])[];

export const BBR_USE = [
  ["farmhouse", "Stuehus til landbrugsejendom"],
  ["detached_house", "Fritliggende enfamiliehus"],
  ["semi_detached_house", "Sammenbygget enfamiliehus"],
  ["terraced_house", "Række-, kæde- eller dobbelthus"],
  ["apartment_building", "Etageboligbebyggelse"],
  ["summerhouse", "Sommerhus"],
  ["garage", "Garage"],
  ["carport", "Carport"],
  ["shed", "Udhus"],
  ["greenhouse", "Drivhus"],
  ["covered_area", "Fritliggende overdækning"],
  ["conservatory", "Fritliggende udestue"],
  ["annex", "Anneks"],
  ["other", "Anden bygning"],
] as const satisfies BbrOptions;

export const BBR_WALL = [
  ["brick", "Mursten (tegl, kalksandsten m.v.)"],
  ["aerated_concrete", "Letbeton (gasbeton, letklinker)"],
  ["fibre_cement_asbestos", "Fibercement, herunder asbest"],
  ["fibre_cement", "Fibercement uden asbest"],
  ["half_timbered", "Bindingsværk"],
  ["wood", "Træ"],
  ["concrete", "Betonelementer"],
  ["metal", "Metal"],
  ["pvc", "PVC"],
  ["glass", "Glas"],
  ["none", "Ingen"],
  ["other", "Andet materiale"],
] as const satisfies BbrOptions;

export const BBR_ROOF = [
  ["built_up_low", "Tagpap med lille hældning (built-up)"],
  ["felt", "Tagpap med stor hældning"],
  ["fibre_cement_asbestos", "Fibercement, herunder asbest"],
  ["fibre_cement", "Fibercement uden asbest"],
  ["concrete_tiles", "Betontagsten"],
  ["clay_tiles", "Tegl"],
  ["metal", "Metal"],
  ["thatch", "Stråtag"],
  ["pvc", "PVC"],
  ["glass", "Glas"],
  ["green", "Grønt tag (sedum m.v.)"],
  ["none", "Ingen"],
  ["other", "Andet materiale"],
] as const satisfies BbrOptions;

export const BBR_HEATING = [
  ["district", "Fjernvarme/blokvarme"],
  ["central_one", "Centralvarme med én fyringsenhed"],
  ["central_two", "Centralvarme med to fyringsenheder"],
  ["stove", "Ovn til fast og flydende brændsel"],
  ["heat_pump", "Varmepumpe"],
  ["electric", "Elvarme"],
  ["gas_radiator", "Gasradiator"],
  ["none", "Ingen varmeinstallation"],
  ["mixed", "Blandet"],
] as const satisfies BbrOptions;

export const BBR_HEATING_MEDIUM = [
  ["electricity", "Elektricitet"],
  ["natural_gas", "Naturgas"],
  ["town_gas", "Bygas"],
  ["oil", "Flydende brændsel (olie)"],
  ["solid_fuel", "Fast brændsel (træ, pillefyr m.v.)"],
  ["straw", "Halm"],
  ["district", "Fjernvarme"],
  ["other", "Andet"],
] as const satisfies BbrOptions;

export const BBR_SUPPLEMENTARY_HEATING = [
  ["none", "Ingen"],
  ["heat_pump", "Varmepumpe"],
  ["wood_stove", "Brændeovn eller anden ovn til fast brændsel"],
  ["oil_stove", "Ovn til flydende brændsel"],
  ["solar", "Solvarme"],
  ["fireplace", "Pejs"],
  ["gas_radiator", "Gasradiator"],
  ["electric", "Elovne, elpaneler"],
  ["other", "Andet"],
] as const satisfies BbrOptions;

export const BBR_WATER = [
  ["public", "Alment vandforsyningsanlæg"],
  ["private_common", "Privat, alment vandforsyningsanlæg"],
  ["own_borehole", "Enkeltindvindingsanlæg (egen boring)"],
  ["well", "Brønd"],
  ["none", "Ingen vandforsyning"],
  ["other", "Andet"],
] as const satisfies BbrOptions;

export const BBR_DRAINAGE = [
  ["sewer", "Afløb til kloaksystem"],
  ["septic_soakaway", "Mekanisk rensning med nedsivning"],
  ["septic_outlet", "Mekanisk rensning med udledning"],
  ["holding_tank", "Afløb til samletank"],
  ["treatment_plant", "Minirenseanlæg"],
  ["none", "Intet afløb"],
  ["other", "Andet"],
] as const satisfies BbrOptions;

const keys = <T extends readonly (readonly [string, string])[]>(list: T) =>
  list.map(([k]) => k) as unknown as [T[number][0], ...T[number][0][]];

export const BBR_KEYS = {
  use_code: keys(BBR_USE),
  wall_material: keys(BBR_WALL),
  roof_material: keys(BBR_ROOF),
  heating_installation: keys(BBR_HEATING),
  heating_medium: keys(BBR_HEATING_MEDIUM),
  supplementary_heating: keys(BBR_SUPPLEMENTARY_HEATING),
  water_supply: keys(BBR_WATER),
  drainage: keys(BBR_DRAINAGE),
};

export const BBR_LISTS: Record<keyof typeof BBR_KEYS, BbrOptions> = {
  use_code: BBR_USE,
  wall_material: BBR_WALL,
  roof_material: BBR_ROOF,
  heating_installation: BBR_HEATING,
  heating_medium: BBR_HEATING_MEDIUM,
  supplementary_heating: BBR_SUPPLEMENTARY_HEATING,
  water_supply: BBR_WATER,
  drainage: BBR_DRAINAGE,
};

/** Danish label for a stored BBR key, or the key itself if unknown. */
export function bbrLabel(field: keyof typeof BBR_LISTS, value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  return BBR_LISTS[field].find(([k]) => k === value)?.[1] ?? String(value);
}
