-- Preventative Private Maintenance: normativ migration 0026 (schemaVersion 26) – virksomheder, debitor og kreditor.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0026_companies.sql.
-- Tabellen contact vises nu som "Virksomheder" i brugerfladen. Navnet på tabellen er uændret.
-- 1. contact.address og contact.cvr: virksomhedens adresse (fri tekst) og CVR-nummer (8 cifre, uden
--    mellemrum; kontrolleres i core). Begge er valgfri.
-- 2. person_company: en person kan være knyttet til en eller flere virksomheder (fx ansat, ejer eller
--    kontaktperson), og en virksomhed kan have flere personer. Koblingen forsvinder sammen med personen
--    eller virksomheden.
-- 3. bank_transaction.debtor_* og creditor_*: posteringens debitor (den, der betaler) og kreditor (den,
--    der modtager pengene). Hver af dem er enten en virksomhed (contact_id) eller en person (person_id),
--    aldrig begge; core sikrer det. NULL = ikke angivet. Slettes virksomheden eller personen, bliver
--    feltet tomt.
-- Eksisterende posteringer får hverken debitor eller kreditor.

ALTER TABLE contact ADD COLUMN address TEXT;
ALTER TABLE contact ADD COLUMN cvr TEXT;

CREATE TABLE person_company (
  person_id  TEXT NOT NULL REFERENCES person(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL REFERENCES contact(id) ON DELETE CASCADE,
  PRIMARY KEY (person_id, contact_id)
);
CREATE INDEX idx_person_company_contact ON person_company(contact_id);

ALTER TABLE bank_transaction ADD COLUMN debtor_contact_id TEXT REFERENCES contact(id) ON DELETE SET NULL;
ALTER TABLE bank_transaction ADD COLUMN debtor_person_id TEXT REFERENCES person(id) ON DELETE SET NULL;
ALTER TABLE bank_transaction ADD COLUMN creditor_contact_id TEXT REFERENCES contact(id) ON DELETE SET NULL;
ALTER TABLE bank_transaction ADD COLUMN creditor_person_id TEXT REFERENCES person(id) ON DELETE SET NULL;
