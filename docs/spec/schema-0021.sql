-- Preventative Private Maintenance: normativ migration 0021 (schemaVersion 21) – pension og testamente.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0021_pension_and_testament.sql.
-- 1. pension: en pensionsordning (fx fra PensionsInfo.dk) i modulet 'finance': ejer (person), type,
--    pensionsselskab (kontakt), police-/aftalenummer, depotværdi pr. dato, indbetaling pr. måned,
--    forventet udbetaling pr. måned (før skat) fra en alder eller dato og i et antal år (NULL = livsvarig),
--    dækninger ved død, tab af erhvervsevne og kritisk sygdom, og begunstigede som fri tekst.
-- 2. testament: et testamente eller en beslægtet aftale (gensidigt testamente, ægtepagt, fremtidsfuldmagt)
--    i modulet 'finance': person (og medtestator ved gensidigt testamente), form, underskriftsdato,
--    registrering i Centralregistret for Testamenter, hvor originalen opbevares, advokat og bobestyrer
--    (kontakter), arvinger som fri tekst, næste gennemgang og tilbagekaldelse (NULL = gældende).
-- 3. document_link genopbygges, så bilag også kan kobles til 'pension' og 'testament'. Listen tager også
--    'comm_case' og 'comm_entry' fra schemaVersion 20 (kommunikation) med, så de bevares. Rollerne er
--    uændrede fra schemaVersion 6. Data og indeks bevares.
-- Beløb er i øre. Ingen af tabellerne opretter automatiske opgaver.

CREATE TABLE pension (
  id                       TEXT PRIMARY KEY,
  name                     TEXT NOT NULL,              -- 'Arbejdsmarkedspension', 'Ratepension i banken'
  person_id                TEXT REFERENCES person(id), -- ejeren
  kind                     TEXT NOT NULL DEFAULT 'other' CHECK (kind IN ('labour_market','private','rate','life_annuity','age_savings','capital','atp','public','other')),
  provider_contact_id      TEXT REFERENCES contact(id),
  policy_number            TEXT,
  value_minor              INTEGER CHECK (value_minor IS NULL OR value_minor >= 0),   -- depotværdi pr. value_date
  value_date               TEXT CHECK (value_date IS NULL OR value_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  contribution_monthly_minor INTEGER CHECK (contribution_monthly_minor IS NULL OR contribution_monthly_minor >= 0),
  payout_monthly_minor     INTEGER CHECK (payout_monthly_minor IS NULL OR payout_monthly_minor >= 0), -- forventet, før skat
  payout_start_age         INTEGER CHECK (payout_start_age IS NULL OR payout_start_age BETWEEN 40 AND 100),
  payout_start_date        TEXT CHECK (payout_start_date IS NULL OR payout_start_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  payout_years             INTEGER CHECK (payout_years IS NULL OR payout_years > 0), -- NULL = livsvarig/ukendt
  death_cover_minor        INTEGER CHECK (death_cover_minor IS NULL OR death_cover_minor >= 0),      -- engangsbeløb ved død
  disability_monthly_minor INTEGER CHECK (disability_monthly_minor IS NULL OR disability_monthly_minor >= 0), -- ved tab af erhvervsevne
  critical_illness_minor   INTEGER CHECK (critical_illness_minor IS NULL OR critical_illness_minor >= 0),
  beneficiaries            TEXT,                       -- begunstigede, fri tekst
  notes                    TEXT,
  created_at               TEXT NOT NULL,
  archived_at              TEXT
);
CREATE INDEX idx_pension_person ON pension(person_id);

CREATE TABLE testament (
  id                   TEXT PRIMARY KEY,
  title                TEXT NOT NULL,                  -- 'Gensidigt testamente 2024'
  kind                 TEXT NOT NULL DEFAULT 'will' CHECK (kind IN ('will','mutual_will','marital_agreement','power_of_attorney','other')),
  person_id            TEXT REFERENCES person(id),     -- testator
  co_person_id         TEXT REFERENCES person(id),     -- medtestator ved gensidigt testamente/ægtepagt
  form                 TEXT CHECK (form IN ('notarial','witness','emergency','other')),
  signed_date          TEXT CHECK (signed_date IS NULL OR signed_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  registered           INTEGER NOT NULL DEFAULT 0 CHECK (registered IN (0,1)), -- i Centralregistret for Testamenter
  storage_location     TEXT,                           -- hvor originalen ligger
  lawyer_contact_id    TEXT REFERENCES contact(id),
  executor_contact_id  TEXT REFERENCES contact(id),    -- ønsket bobestyrer
  heirs                TEXT,                           -- arvinger og fordeling, fri tekst
  review_date          TEXT CHECK (review_date IS NULL OR review_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  revoked_date         TEXT CHECK (revoked_date IS NULL OR revoked_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'), -- NULL = gældende
  notes                TEXT,
  created_at           TEXT NOT NULL,
  archived_at          TEXT
);

CREATE TABLE document_link_new (
  document_id TEXT NOT NULL REFERENCES document(id),
  target_type TEXT NOT NULL CHECK (target_type IN ('property','location','item','item_part','building_part','vehicle','pet','work_order','claim','policy','person','contact','account','loan','pension','testament','comm_case','comm_entry','health_visit','health_screening','health_vaccination','health_medication','bank_transaction','task_occurrence','recurring_expense')),
  target_id   TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('receipt','invoice','quote','photo','photo_before','photo_after','manual','policy_terms','warranty','contract','certificate','report','letter','other')),
  PRIMARY KEY (document_id, target_type, target_id, role)
);
INSERT INTO document_link_new (document_id, target_type, target_id, role)
  SELECT document_id, target_type, target_id, role FROM document_link;
DROP TABLE document_link;
ALTER TABLE document_link_new RENAME TO document_link;
CREATE INDEX idx_doclink_target ON document_link(target_type, target_id);
