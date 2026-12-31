-- Preventative Private Maintenance: normativ migration 0040 (schemaVersion 40) – events.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0040_events.sql.
-- 1. event: noget, husstanden skal til eller har været til. kind = 'invitation' (bryllup, konfirmation,
--    begravelse …), 'ticket' (koncert, teater, kamp …) eller 'other'. type er en fri tekst fra
--    værdilisten event_type. Felterne om svar bruges kun ved en invitation: response NULL ved de andre.
--    private_user_id: NULL = synligt for alle lokale brugere, ellers kun for den bruger.
--    Events arkiveres i stedet for at blive slettet og deles aldrig med AI.
-- 2. event_person: hvem der er inviteret eller skal med (personer i og uden for husstanden).
-- 3. document_link genopbygges med target_type 'event' og rollerne 'ticket' (billet) og 'invitation'.
--    De øvrige typer og roller er dem fra 0038. Data og indeks bevares.

CREATE TABLE event (
  id                 TEXT PRIMARY KEY,
  title              TEXT NOT NULL,
  kind               TEXT NOT NULL DEFAULT 'invitation' CHECK (kind IN ('invitation','ticket','other')),
  type               TEXT,                    -- fri tekst: bryllup, konfirmation, begravelse, koncert …
  start_date         TEXT NOT NULL CHECK (start_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  start_time         TEXT CHECK (start_time GLOB '[0-2][0-9]:[0-5][0-9]'),
  end_date           TEXT,                    -- kun ved flere dage
  end_time           TEXT CHECK (end_time GLOB '[0-2][0-9]:[0-5][0-9]'),
  venue              TEXT,
  address            TEXT,
  host               TEXT,                    -- hvem der inviterer, eller arrangøren
  response           TEXT CHECK (response IN ('pending','yes','maybe','no')),
  rsvp_date          TEXT,                    -- svar udbedes senest
  rsvp_to            TEXT,                    -- telefon, e-mail eller side, der svares til
  answered_date      TEXT,
  dress_code         TEXT,
  gift_note          TEXT,                    -- ønskeliste og gaveidéer
  ticket_count       INTEGER CHECK (ticket_count >= 0),
  ticket_price_minor INTEGER,                 -- pris i alt i øre
  booking_reference  TEXT,
  seats              TEXT,
  cancelled          INTEGER NOT NULL DEFAULT 0 CHECK (cancelled IN (0,1)),
  notes              TEXT,
  private_user_id    TEXT REFERENCES app_user(id),
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  archived_at        TEXT
);
CREATE INDEX idx_event_start ON event(start_date);

CREATE TABLE event_person (
  event_id  TEXT NOT NULL REFERENCES event(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES person(id),
  PRIMARY KEY (event_id, person_id)
);
CREATE INDEX idx_event_person_person ON event_person(person_id);

CREATE TABLE document_link_new (
  document_id TEXT NOT NULL REFERENCES document(id),
  target_type TEXT NOT NULL CHECK (target_type IN ('property','location','item','item_part','building_part','vehicle','pet','work_order','claim','policy','person','contact','account','loan','health_visit','health_screening','health_vaccination','health_medication','bank_transaction','task_occurrence','recurring_expense','comm_case','comm_entry','pension','testament','defect','diary_entry','tax_return','property_valuation','investment_account','rental','event')),
  target_id   TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('receipt','invoice','quote','photo','photo_before','photo_after','manual','policy_terms','warranty','contract','certificate','report','letter','ticket','invitation','other')),
  PRIMARY KEY (document_id, target_type, target_id, role)
);
INSERT INTO document_link_new (document_id, target_type, target_id, role)
  SELECT document_id, target_type, target_id, role FROM document_link;
DROP TABLE document_link;
ALTER TABLE document_link_new RENAME TO document_link;
CREATE INDEX idx_doclink_target ON document_link(target_type, target_id);
