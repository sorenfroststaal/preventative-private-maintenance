-- Preventative Private Maintenance: normativ migration 0039 (schemaVersion 39) – målere og afskrivning.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0039_meters_and_depreciation.sql.
-- 1. meter: en måler for el, vand, varme, gas eller andet med enhed (kWh, m³, MWh …), bolig og målernummer.
--    Målere arkiveres i stedet for at blive slettet.
-- 2. meter_reading: en aflæsning (dato og tællerstand). reset = 1 betyder, at tælleren er startet forfra
--    (ny måler eller nulstilling), så forbruget regnes fra 0 i stedet for fra den forrige aflæsning.
--    En forkert aflæsning arkiveres.
-- 3. item.useful_life_years: forventet levetid i hele år til afskrivning af genstanden. NULL = standard for
--    genstandens kategori (spec 04), 0 = afskrives ikke (fx smykker og kunst).

CREATE TABLE meter (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'electricity' CHECK (kind IN ('electricity','water','heat','gas','other')),
  unit         TEXT NOT NULL DEFAULT 'kWh',
  property_id  TEXT REFERENCES property(id),
  meter_number TEXT,
  notes        TEXT,
  created_at   TEXT NOT NULL,
  archived_at  TEXT
);

CREATE TABLE meter_reading (
  id           TEXT PRIMARY KEY,
  meter_id     TEXT NOT NULL REFERENCES meter(id),
  reading_date TEXT NOT NULL CHECK (reading_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  value        REAL NOT NULL CHECK (value >= 0),
  reset        INTEGER NOT NULL DEFAULT 0 CHECK (reset IN (0,1)),
  note         TEXT,
  created_at   TEXT NOT NULL,
  archived_at  TEXT
);
CREATE INDEX idx_meter_reading ON meter_reading(meter_id, reading_date);

ALTER TABLE item ADD COLUMN useful_life_years INTEGER CHECK (useful_life_years IS NULL OR useful_life_years >= 0);
