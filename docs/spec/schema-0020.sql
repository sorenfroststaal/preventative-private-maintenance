-- Preventative Private Maintenance: normativ migration 0020 (schemaVersion 20) – kommunikation med instanser.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0020_communication.sql.
-- 1. contact.parent_id: en kontakt kan ligge under en anden kontakt, fx en sagsbehandler under en kommune
--    eller en lærer under en skole. Flere niveauer er tilladt (kommune › jobcenter › sagsbehandler). Core
--    afviser en kontakt, der ville komme til at ligge under sig selv. contact.role er personens rolle eller
--    stilling ('Sagsbehandler', 'Klasselærer').
-- 2. comm_case: en sag med en offentlig eller privat instans (udredning, kommune, jobsøgning, arbejdsplads,
--    skole, PPR, bank, reklamation …). contact_id er instansen (typisk en kontakt på øverste niveau),
--    person_id er den i husstanden, sagen handler om. next_date er næste frist eller opfølgning og vises på
--    Overblik og tidslinjen. private_user_id: NULL = synlig for alle brugere, ellers kun for den bruger
--    (som helbred, 03). Modulet er 'communication', og sager arkiveres i stedet for at blive slettet.
-- 3. comm_case_contact: flere kontakter pr. sag, hver med en valgfri rolle på sagen.
-- 4. comm_entry: sagens log – én række pr. henvendelse (dato, retning, kanal, kontakt, emne og referat).
--    Rækkerne har ingen archived_at og slettes fysisk med audit (som gaver).
-- 5. document_link genopbygges, så bilag kan kobles til 'comm_case' og 'comm_entry'. Data og indeks bevares.

ALTER TABLE contact ADD COLUMN parent_id TEXT REFERENCES contact(id);
ALTER TABLE contact ADD COLUMN role TEXT;
CREATE INDEX idx_contact_parent ON contact(parent_id);

CREATE TABLE comm_case (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  category        TEXT NOT NULL DEFAULT 'other'
                  CHECK (category IN ('assessment','municipality','job_search','employment','school','ppr','bank','complaint','health','housing','insurance','authority','other')),
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','waiting','closed')),
  contact_id      TEXT REFERENCES contact(id),   -- instansen
  person_id       TEXT REFERENCES person(id),    -- hvem sagen handler om
  reference       TEXT,                          -- sagsnummer, journalnummer, ordrenummer
  opened_date     TEXT NOT NULL CHECK (opened_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  closed_date     TEXT CHECK (closed_date IS NULL OR closed_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  next_date       TEXT CHECK (next_date IS NULL OR next_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  next_action     TEXT,                          -- hvad der skal ske til next_date
  private_user_id TEXT REFERENCES app_user(id),  -- NULL = synlig for alle brugere
  notes           TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  archived_at     TEXT
);
CREATE INDEX idx_comm_case_status ON comm_case(status, next_date);

CREATE TABLE comm_case_contact (
  case_id    TEXT NOT NULL REFERENCES comm_case(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL REFERENCES contact(id),
  role       TEXT,                               -- rolle på sagen: 'Sagsbehandler', 'Psykolog' …
  PRIMARY KEY (case_id, contact_id)
);
CREATE INDEX idx_comm_case_contact_contact ON comm_case_contact(contact_id);

CREATE TABLE comm_entry (
  id          TEXT PRIMARY KEY,
  case_id     TEXT NOT NULL REFERENCES comm_case(id),
  entry_date  TEXT NOT NULL CHECK (entry_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  direction   TEXT NOT NULL DEFAULT 'in' CHECK (direction IN ('in','out','note')),
  channel     TEXT NOT NULL DEFAULT 'email' CHECK (channel IN ('email','letter','digital_post','phone','meeting','sms','portal','other')),
  contact_id  TEXT REFERENCES contact(id),
  subject     TEXT NOT NULL,
  summary     TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_comm_entry_case ON comm_entry(case_id, entry_date);

CREATE TABLE document_link_new (
  document_id TEXT NOT NULL REFERENCES document(id),
  target_type TEXT NOT NULL CHECK (target_type IN ('property','location','item','item_part','building_part','vehicle','pet','work_order','claim','policy','person','contact','account','loan','health_visit','health_screening','health_vaccination','health_medication','bank_transaction','task_occurrence','recurring_expense','comm_case','comm_entry')),
  target_id   TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('receipt','invoice','quote','photo','photo_before','photo_after','manual','policy_terms','warranty','contract','certificate','report','letter','other')),
  PRIMARY KEY (document_id, target_type, target_id, role)
);
INSERT INTO document_link_new (document_id, target_type, target_id, role)
  SELECT document_id, target_type, target_id, role FROM document_link;
DROP TABLE document_link;
ALTER TABLE document_link_new RENAME TO document_link;
CREATE INDEX idx_doclink_target ON document_link(target_type, target_id);
