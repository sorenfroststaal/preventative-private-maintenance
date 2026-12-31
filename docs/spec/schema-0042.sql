-- Preventative Private Maintenance: normativ migration 0042 (schemaVersion 42) – gavekort og billeder på gaver.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0042_gift_cards.sql.
-- 1. gift_card: et gavekort, husstanden har fået (direction 'received') eller giver ('given').
--    title er butikken eller det, kortet gælder til. person_id er giveren eller modtageren (valgfri).
--    balance_minor er restbeløbet på et kort, husstanden har fået; NULL, når beløbet er ukendt, og ved 'given'.
--    used_date er dagen, kortet blev brugt op. location_id og location_note siger, hvor kortet ligger.
--    card_code og card_pin skrives aldrig i audit_log eller search_index og deles aldrig med AI.
--    private_user_id og private_until virker som på gift (0029). Gavekort arkiveres i stedet for at blive slettet.
-- 2. document_link genopbygges med target_type 'gift' og 'gift_card'. De øvrige typer og roller er dem
--    fra 0040. Data og indeks bevares.

CREATE TABLE gift_card (
  id              TEXT PRIMARY KEY,
  direction       TEXT NOT NULL DEFAULT 'received' CHECK (direction IN ('received','given')),
  title           TEXT NOT NULL,             -- butik, kæde eller oplevelse
  person_id       TEXT REFERENCES person(id),
  occasion        TEXT,                      -- fri tekst fra værdilisten gift_occasion
  amount_minor    INTEGER CHECK (amount_minor > 0),
  balance_minor   INTEGER CHECK (balance_minor >= 0),
  card_code       TEXT,                      -- kortnummer eller kode
  card_pin        TEXT,                      -- pinkode eller kontrolkode
  card_date       TEXT,                      -- fået eller givet
  expiry_date     TEXT,                      -- sidste dag, kortet kan bruges
  used_date       TEXT,
  location_id     TEXT REFERENCES location(id),
  location_note   TEXT,                      -- fx i pungen eller i mailen
  notes           TEXT,
  private_user_id TEXT REFERENCES app_user(id),
  private_until   TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  archived_at     TEXT
);
CREATE INDEX idx_gift_card_expiry ON gift_card(expiry_date);
CREATE INDEX idx_gift_card_person ON gift_card(person_id);

CREATE TABLE document_link_new (
  document_id TEXT NOT NULL REFERENCES document(id),
  target_type TEXT NOT NULL CHECK (target_type IN ('property','location','item','item_part','building_part','vehicle','pet','work_order','claim','policy','person','contact','account','loan','health_visit','health_screening','health_vaccination','health_medication','bank_transaction','task_occurrence','recurring_expense','comm_case','comm_entry','pension','testament','defect','diary_entry','tax_return','property_valuation','investment_account','rental','event','gift','gift_card')),
  target_id   TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('receipt','invoice','quote','photo','photo_before','photo_after','manual','policy_terms','warranty','contract','certificate','report','letter','ticket','invitation','other')),
  PRIMARY KEY (document_id, target_type, target_id, role)
);
INSERT INTO document_link_new (document_id, target_type, target_id, role)
  SELECT document_id, target_type, target_id, role FROM document_link;
DROP TABLE document_link;
ALTER TABLE document_link_new RENAME TO document_link;
CREATE INDEX idx_doclink_target ON document_link(target_type, target_id);
