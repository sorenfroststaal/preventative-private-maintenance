-- Preventative Private Maintenance: normativ migration 0036 (schemaVersion 36) – beredskab: kriseplan.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0036_crisis_plan.sql.
-- 1. preparedness_scenario: husstandens plan for fire scenarier (strøm-, vand- og varmesvigt; brand og
--    evakuering; net-, mobil- og betalingssvigt; storm, oversvømmelse og skybrud). Én række pr. scenarie
--    med trin (ét pr. linje), mødested og en ansvarlig person.
-- 2. preparedness_place: hvor vigtige ting er (fx hovedhane, sikringer, stopventil, gashane), koblet til en
--    bygningsdel, et rum eller en genstand. scenario NULL = gælder alle scenarier.
-- 3. preparedness_contact: kontakter i en krise (fx nabo, familie, elselskab). on_child_card = med på
--    kontaktkortet til børn.
-- 4. location.grab_bag: opbevaringen er husstandens beredskabstaske (grab-and-go).
-- 5. person.blood_type: blodtype til nødmappen (hører til helbred og følger health_private_user_id).
-- 6. policy.claims_phone: selskabets skadetelefon til nødmappen.

CREATE TABLE preparedness_scenario (
  id                    TEXT PRIMARY KEY,
  scenario              TEXT NOT NULL UNIQUE CHECK (scenario IN ('utility','fire','communication','weather')),
  steps                 TEXT,
  meeting_point         TEXT,
  responsible_person_id TEXT REFERENCES person(id),
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE TABLE preparedness_place (
  id               TEXT PRIMARY KEY,
  label            TEXT NOT NULL,
  scenario         TEXT CHECK (scenario IS NULL OR scenario IN ('utility','fire','communication','weather')),
  building_part_id TEXT REFERENCES building_part(id),
  location_id      TEXT REFERENCES location(id),
  item_id          TEXT REFERENCES item(id),
  note             TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  archived_at      TEXT
);

CREATE TABLE preparedness_contact (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  role          TEXT,
  phone         TEXT,
  person_id     TEXT REFERENCES person(id),
  contact_id    TEXT REFERENCES contact(id),
  on_child_card INTEGER NOT NULL DEFAULT 0 CHECK (on_child_card IN (0,1)),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  archived_at   TEXT
);

ALTER TABLE location ADD COLUMN grab_bag INTEGER NOT NULL DEFAULT 0 CHECK (grab_bag IN (0,1));
ALTER TABLE person ADD COLUMN blood_type TEXT CHECK (blood_type IS NULL OR blood_type IN ('0-','0+','A-','A+','B-','B+','AB-','AB+'));
ALTER TABLE policy ADD COLUMN claims_phone TEXT;
