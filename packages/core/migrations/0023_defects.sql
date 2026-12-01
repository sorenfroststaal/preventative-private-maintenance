-- Preventative Private Maintenance: normativ migration 0023 (schemaVersion 23) – fejl og mangler.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0023_defects.sql.
-- 1. defect: en fejl eller mangel på en genstand eller komponent (item_id). Den har titel, beskrivelse,
--    alvor (kosmetisk, mindre, væsentlig, kritisk), status (åben, under udbedring, udbedret, accepteret),
--    datoen, den blev fundet, og datoen, den blev udbedret eller accepteret. Den kan pege på den
--    arbejdsordre, der udbedrer den (work_order_id), datoen for en reklamation til sælgeren
--    (complaint_date) og en forsikringsskade (claim_id). Rækker slettes ikke; en løst fejl får status
--    'resolved' eller 'accepted' og resolved_date.
-- 2. document_link genopbygges, så fotos og bilag kan kobles til en fejl (target_type 'defect').
--    Listen indeholder også typerne fra 0020 ('comm_case', 'comm_entry') og 0021 ('pension', 'testament'),
--    så genopbygningen ikke fjerner dem. Rollerne er uændrede fra 0006.
-- Data og indeks bevares. Ingen andre tabeller peger på document_link.

CREATE TABLE defect (
  id             TEXT PRIMARY KEY,
  item_id        TEXT NOT NULL REFERENCES item(id),   -- genstanden eller komponenten
  title          TEXT NOT NULL,
  description    TEXT,
  severity       TEXT NOT NULL DEFAULT 'minor' CHECK (severity IN ('cosmetic','minor','major','critical')),
  status         TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved','accepted')),
  found_date     TEXT NOT NULL CHECK (found_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  resolved_date  TEXT CHECK (resolved_date IS NULL OR resolved_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  work_order_id  TEXT REFERENCES work_order(id),      -- arbejdsordren, der udbedrer fejlen
  complaint_date TEXT CHECK (complaint_date IS NULL OR complaint_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'), -- reklameret til sælgeren
  claim_id       TEXT REFERENCES claim(id),           -- forsikringsskade
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE INDEX idx_defect_item ON defect(item_id);
CREATE INDEX idx_defect_work_order ON defect(work_order_id);

CREATE TABLE document_link_new (
  document_id TEXT NOT NULL REFERENCES document(id),
  target_type TEXT NOT NULL CHECK (target_type IN ('property','location','item','item_part','building_part','vehicle','pet','work_order','claim','policy','person','contact','account','loan','health_visit','health_screening','health_vaccination','health_medication','bank_transaction','task_occurrence','recurring_expense','comm_case','comm_entry','pension','testament','defect')),
  target_id   TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('receipt','invoice','quote','photo','photo_before','photo_after','manual','policy_terms','warranty','contract','certificate','report','letter','other')),
  PRIMARY KEY (document_id, target_type, target_id, role)
);
INSERT INTO document_link_new (document_id, target_type, target_id, role)
  SELECT document_id, target_type, target_id, role FROM document_link;
DROP TABLE document_link;
ALTER TABLE document_link_new RENAME TO document_link;
CREATE INDEX idx_doclink_target ON document_link(target_type, target_id);
