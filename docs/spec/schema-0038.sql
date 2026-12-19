-- Preventative Private Maintenance: normativ migration 0038 (schemaVersion 38) – skat.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0038_tax.sql.
-- Skattemodulet hører til modulet 'finance' (Økonomi › Skat). PPM henter intet fra Skattestyrelsen;
-- tallene tastes ind af brugeren eller summeres fra posteringer, arbejdsordrer og kørebogen.
-- 1. Fradragstype på kategorier og posteringer. En posterings egen type vinder over kategoriens
--    (og en overkategoris); 'none' på en postering fjerner den fra fradragene.
-- 2. Servicefradrag og grøn istandsættelse på arbejdsordrer: arbejdsløn uden moms og hvem der trækker den fra.
-- 3. Købsdato og købspris på boliger (til en senere avanceopgørelse) og ejendomsvurderinger pr. år.
-- 4. tax_return: forskudsopgørelser og årsopgørelser pr. person og år.
-- 5. investment_account og investment_year: aktiesparekonto, frie midler og pension med værdi og afkast pr. år.
-- 6. mileage_trip: kørebog med pendling, erhvervsmæssig og privat kørsel.
-- 7. rental og rental_entry: udlejning med indtægter og udgifter.
-- 8. document_link genopbygges, så bilag kan kobles til opgørelser, vurderinger, depoter og udlejning.
--    Listen indeholder typerne fra 0034. Data og indeks bevares.

ALTER TABLE category ADD COLUMN tax_deduction TEXT
  CHECK (tax_deduction IS NULL OR tax_deduction IN ('commuting','service','green','interest','union','unemployment_fund','charity','private_pension','other'));
ALTER TABLE bank_transaction ADD COLUMN tax_deduction TEXT
  CHECK (tax_deduction IS NULL OR tax_deduction IN ('commuting','service','green','interest','union','unemployment_fund','charity','private_pension','other','none'));

ALTER TABLE work_order ADD COLUMN tax_deduction TEXT CHECK (tax_deduction IS NULL OR tax_deduction IN ('service','green'));
ALTER TABLE work_order ADD COLUMN labour_minor INTEGER CHECK (labour_minor IS NULL OR labour_minor >= 0);  -- arbejdsløn uden moms
ALTER TABLE work_order ADD COLUMN tax_person_id TEXT REFERENCES person(id);                                 -- hvem trækker den fra

ALTER TABLE property ADD COLUMN purchase_date TEXT;
ALTER TABLE property ADD COLUMN purchase_price_minor INTEGER CHECK (purchase_price_minor IS NULL OR purchase_price_minor >= 0);

CREATE TABLE property_valuation (
  id                   TEXT PRIMARY KEY,
  property_id          TEXT NOT NULL REFERENCES property(id),
  valuation_year       INTEGER NOT NULL CHECK (valuation_year BETWEEN 1900 AND 2200),
  property_value_minor INTEGER CHECK (property_value_minor IS NULL OR property_value_minor >= 0),  -- ejendomsværdi
  land_value_minor     INTEGER CHECK (land_value_minor IS NULL OR land_value_minor >= 0),          -- grundværdi
  property_tax_minor   INTEGER CHECK (property_tax_minor IS NULL OR property_tax_minor >= 0),      -- ejendomsværdiskat
  land_tax_minor       INTEGER CHECK (land_tax_minor IS NULL OR land_tax_minor >= 0),              -- grundskyld
  source               TEXT NOT NULL DEFAULT 'assessment' CHECK (source IN ('assessment','preliminary','own')),
  notes                TEXT,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL,
  archived_at          TEXT
);
CREATE INDEX idx_property_valuation ON property_valuation(property_id, valuation_year);

CREATE TABLE tax_return (
  id                    TEXT PRIMARY KEY,
  person_id             TEXT NOT NULL REFERENCES person(id),
  tax_year              INTEGER NOT NULL CHECK (tax_year BETWEEN 1900 AND 2200),
  kind                  TEXT NOT NULL CHECK (kind IN ('preliminary','final')),  -- forskudsopgørelse, årsopgørelse
  statement_date        TEXT,              -- datoen på opgørelsen; den nyeste af samme slags gælder
  salary_minor          INTEGER,           -- lønindkomst før AM-bidrag
  other_income_minor    INTEGER,           -- anden personlig indkomst (pension, dagpenge, SU …)
  interest_income_minor INTEGER,
  interest_expense_minor INTEGER,
  deductions_minor      INTEGER,           -- ligningsmæssige fradrag i alt
  share_income_minor    INTEGER,           -- aktieindkomst
  taxable_income_minor  INTEGER,           -- skattepligtig indkomst
  total_tax_minor       INTEGER,           -- skat i alt
  paid_tax_minor        INTEGER,           -- betalt foreløbig skat (A-skat, B-skat)
  result_minor          INTEGER,           -- restskat (+) eller overskydende skat (−); NULL = skat i alt − betalt
  notes                 TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  archived_at           TEXT
);
CREATE INDEX idx_tax_return_year ON tax_return(tax_year, person_id, kind);

CREATE TABLE investment_account (
  id                  TEXT PRIMARY KEY,
  name                TEXT NOT NULL,
  kind                TEXT NOT NULL CHECK (kind IN ('share_savings','free_funds','pension','child_savings','savings','other')),
  person_id           TEXT REFERENCES person(id),
  provider_contact_id TEXT REFERENCES contact(id),
  notes               TEXT,
  created_at          TEXT NOT NULL,
  archived_at         TEXT
);

CREATE TABLE investment_year (
  id                  TEXT PRIMARY KEY,
  account_id          TEXT NOT NULL REFERENCES investment_account(id) ON DELETE CASCADE,
  tax_year            INTEGER NOT NULL CHECK (tax_year BETWEEN 1900 AND 2200),
  value_start_minor   INTEGER,             -- værdi 1. januar
  value_end_minor     INTEGER,             -- værdi 31. december
  deposits_minor      INTEGER NOT NULL DEFAULT 0 CHECK (deposits_minor >= 0),
  withdrawals_minor   INTEGER NOT NULL DEFAULT 0 CHECK (withdrawals_minor >= 0),
  dividends_minor     INTEGER,             -- udbytte (indgår i værdien)
  realized_gain_minor INTEGER,             -- realiseret gevinst (+) eller tab (−) ved salg
  tax_minor           INTEGER,             -- skat betalt eller opgjort for året
  notes               TEXT,
  UNIQUE (account_id, tax_year)
);

CREATE TABLE mileage_trip (
  id              TEXT PRIMARY KEY,
  trip_date       TEXT NOT NULL CHECK (trip_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  vehicle_id      TEXT REFERENCES vehicle(id),
  person_id       TEXT REFERENCES person(id),
  purpose         TEXT NOT NULL DEFAULT 'commute' CHECK (purpose IN ('commute','business','private')),
  from_place      TEXT,
  to_place        TEXT,
  km              REAL NOT NULL CHECK (km > 0),                     -- km pr. dag, tur og retur
  days            INTEGER NOT NULL DEFAULT 1 CHECK (days >= 1),     -- antal dage med samme tur
  allowance_minor INTEGER CHECK (allowance_minor IS NULL OR allowance_minor >= 0),  -- modtaget kørselsgodtgørelse
  notes           TEXT,
  created_at      TEXT NOT NULL,
  archived_at     TEXT
);
CREATE INDEX idx_mileage_trip_date ON mileage_trip(trip_date);

CREATE TABLE rental (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('room','summerhouse','property','parking','item','other')),
  property_id TEXT REFERENCES property(id),
  item_id     TEXT REFERENCES item(id),
  person_id   TEXT REFERENCES person(id),
  notes       TEXT,
  created_at  TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE rental_entry (
  id                  TEXT PRIMARY KEY,
  rental_id           TEXT NOT NULL REFERENCES rental(id) ON DELETE CASCADE,
  entry_date          TEXT NOT NULL CHECK (entry_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  kind                TEXT NOT NULL CHECK (kind IN ('income','expense')),
  amount_minor        INTEGER NOT NULL CHECK (amount_minor >= 0),
  text                TEXT NOT NULL,
  bank_transaction_id TEXT REFERENCES bank_transaction(id) ON DELETE SET NULL,
  created_at          TEXT NOT NULL
);
CREATE INDEX idx_rental_entry ON rental_entry(rental_id, entry_date);

CREATE TABLE document_link_new (
  document_id TEXT NOT NULL REFERENCES document(id),
  target_type TEXT NOT NULL CHECK (target_type IN ('property','location','item','item_part','building_part','vehicle','pet','work_order','claim','policy','person','contact','account','loan','health_visit','health_screening','health_vaccination','health_medication','bank_transaction','task_occurrence','recurring_expense','comm_case','comm_entry','pension','testament','defect','diary_entry','tax_return','property_valuation','investment_account','rental')),
  target_id   TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('receipt','invoice','quote','photo','photo_before','photo_after','manual','policy_terms','warranty','contract','certificate','report','letter','other')),
  PRIMARY KEY (document_id, target_type, target_id, role)
);
INSERT INTO document_link_new (document_id, target_type, target_id, role)
  SELECT document_id, target_type, target_id, role FROM document_link;
DROP TABLE document_link;
ALTER TABLE document_link_new RENAME TO document_link;
CREATE INDEX idx_doclink_target ON document_link(target_type, target_id);
