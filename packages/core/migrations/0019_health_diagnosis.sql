-- Preventative Private Maintenance: normativ migration 0019 (schemaVersion 19) – diagnoser under helbred.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0019_health_diagnosis.sql.
-- health_diagnosis er en diagnose for en person i husstanden: navn, eventuel kode (fx ICD-10 'J45'),
-- datoen for diagnosen og den læge eller klinik, der stillede den (contact_id). end_date er datoen, hvor
-- diagnosen ophørte eller blev afkræftet; NULL = aktiv. Modulet er 'health', og health_private_user_id
-- på personen gælder som for de øvrige helbredstabeller. Rækker slettes ikke; en afsluttet diagnose får
-- end_date.

CREATE TABLE health_diagnosis (
  id             TEXT PRIMARY KEY,
  person_id      TEXT NOT NULL REFERENCES person(id),
  name           TEXT NOT NULL,              -- 'Astma', 'Type 2-diabetes'
  code           TEXT,                       -- fx ICD-10 'J45'
  diagnosed_date TEXT CHECK (diagnosed_date IS NULL OR diagnosed_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  end_date       TEXT CHECK (end_date IS NULL OR end_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'), -- NULL = aktiv
  contact_id     TEXT REFERENCES contact(id), -- læge eller klinik, der stillede diagnosen
  notes          TEXT,
  created_at     TEXT NOT NULL
);
CREATE INDEX idx_health_diagnosis_person ON health_diagnosis(person_id);
