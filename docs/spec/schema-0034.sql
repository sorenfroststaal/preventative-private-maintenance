-- Preventative Private Maintenance: normativ migration 0034 (schemaVersion 34) – dagbog.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0034_diary.sql.
-- 1. diary_entry: et dagbogsindlæg med dato, titel og tekst. private_user_id: NULL = synligt for alle
--    lokale brugere, ellers kun for den bruger (som sager, 0020). author_user_id er den, der skrev det.
--    Indlæg arkiveres i stedet for at blive slettet. Dagbogen hører til modulet 'communication' og er
--    derfor aldrig delt med AI (AFVIGELSER F60).
-- 2. diary_link: et indlæg kobles til personer, genstande og komponenter, bygningsdele, biler, boliger,
--    husdyr, sager, policer og arbejdsordrer og vises også på dem.
-- 3. document_link genopbygges, så billeder og bilag kan kobles til et indlæg (target_type 'diary_entry').
--    Listen indeholder typerne fra 0023. Data og indeks bevares.

CREATE TABLE diary_entry (
  id              TEXT PRIMARY KEY,
  entry_date      TEXT NOT NULL CHECK (entry_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  title           TEXT NOT NULL,
  body            TEXT,
  private_user_id TEXT REFERENCES app_user(id),  -- NULL = synligt for alle lokale brugere
  author_user_id  TEXT REFERENCES app_user(id),
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  archived_at     TEXT
);
CREATE INDEX idx_diary_entry_date ON diary_entry(entry_date);

CREATE TABLE diary_link (
  entry_id    TEXT NOT NULL REFERENCES diary_entry(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('person','item','building_part','vehicle','property','pet','comm_case','policy','work_order')),
  target_id   TEXT NOT NULL,
  PRIMARY KEY (entry_id, target_type, target_id)
);
CREATE INDEX idx_diary_link_target ON diary_link(target_type, target_id);

CREATE TABLE document_link_new (
  document_id TEXT NOT NULL REFERENCES document(id),
  target_type TEXT NOT NULL CHECK (target_type IN ('property','location','item','item_part','building_part','vehicle','pet','work_order','claim','policy','person','contact','account','loan','health_visit','health_screening','health_vaccination','health_medication','bank_transaction','task_occurrence','recurring_expense','comm_case','comm_entry','pension','testament','defect','diary_entry')),
  target_id   TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('receipt','invoice','quote','photo','photo_before','photo_after','manual','policy_terms','warranty','contract','certificate','report','letter','other')),
  PRIMARY KEY (document_id, target_type, target_id, role)
);
INSERT INTO document_link_new (document_id, target_type, target_id, role)
  SELECT document_id, target_type, target_id, role FROM document_link;
DROP TABLE document_link;
ALTER TABLE document_link_new RENAME TO document_link;
CREATE INDEX idx_doclink_target ON document_link(target_type, target_id);
