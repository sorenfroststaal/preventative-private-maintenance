-- Preventative Private Maintenance: normativ migration 0022 (schemaVersion 22) – BBR-oplysninger på boligen.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0022_property_bbr.sql.
-- 1. property får ejendommens BBR-stamdata: BFE-nummer, matrikelnummer og ejerlav, kommune, grundens areal
--    og datoen for den BBR-meddelelse, oplysningerne er tastet efter.
-- 2. property_building: bygningerne på ejendommen, som de står i BBR (hus, garage, carport, udhus …), med
--    opførelses- og ombygningsår, arealer, etager, materialer, varme, vand, afløb og antal rum.
--    Værdierne tastes ind af brugeren; appen henter intet fra BBR (ingen netværkskald).
--    Kodede felter (anvendelse, ydervæg, tag, varme, vand, afløb) gemmes som de nøgler, Zod-skemaet kender.

ALTER TABLE property ADD COLUMN bfe_number TEXT;
ALTER TABLE property ADD COLUMN cadastral_number TEXT;      -- matrikelnummer og ejerlav, fx '12a Eksempelby By, Eksempel'
ALTER TABLE property ADD COLUMN municipality TEXT;
ALTER TABLE property ADD COLUMN plot_area_m2 INTEGER CHECK (plot_area_m2 IS NULL OR plot_area_m2 >= 0);
ALTER TABLE property ADD COLUMN bbr_date TEXT;              -- dato for BBR-meddelelsen

CREATE TABLE property_building (
  id                    TEXT PRIMARY KEY,
  property_id           TEXT NOT NULL REFERENCES property(id),
  name                  TEXT NOT NULL,                     -- 'Stuehus', 'Garage'
  bbr_building_number   INTEGER,                           -- bygningsnummer i BBR (1, 2, 3 …)
  use_code              TEXT,                              -- anvendelse, fx 'detached_house', 'garage'
  construction_year     INTEGER,
  rebuild_year          INTEGER,                           -- seneste om- eller tilbygning
  built_area_m2         INTEGER CHECK (built_area_m2 IS NULL OR built_area_m2 >= 0),       -- bebygget areal
  total_floor_area_m2   INTEGER CHECK (total_floor_area_m2 IS NULL OR total_floor_area_m2 >= 0),
  residential_area_m2   INTEGER CHECK (residential_area_m2 IS NULL OR residential_area_m2 >= 0),
  commercial_area_m2    INTEGER CHECK (commercial_area_m2 IS NULL OR commercial_area_m2 >= 0),
  basement_area_m2      INTEGER CHECK (basement_area_m2 IS NULL OR basement_area_m2 >= 0),
  attic_area_m2         INTEGER CHECK (attic_area_m2 IS NULL OR attic_area_m2 >= 0),       -- udnyttet tagetage
  floors                INTEGER CHECK (floors IS NULL OR floors >= 0),
  wall_material         TEXT,
  roof_material         TEXT,
  heating_installation  TEXT,
  heating_medium        TEXT,
  supplementary_heating TEXT,
  water_supply          TEXT,
  drainage              TEXT,
  units                 INTEGER CHECK (units IS NULL OR units >= 0),                       -- boligenheder
  rooms                 INTEGER CHECK (rooms IS NULL OR rooms >= 0),
  toilets               INTEGER CHECK (toilets IS NULL OR toilets >= 0),
  bathrooms             INTEGER CHECK (bathrooms IS NULL OR bathrooms >= 0),
  notes                 TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  archived_at           TEXT
);
CREATE INDEX idx_property_building_property ON property_building(property_id);
