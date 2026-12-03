-- Preventative Private Maintenance: normativ migration 0025 (schemaVersion 25) – personer og husstand på posteringer.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0025_transaction_persons.sql.
-- 1. transaction_person: en postering (udgift eller indtægt) kan høre til en eller flere personer, fx tøj
--    til et barn eller en løn. Personerne kan være i eller uden for husstanden. Koblingen forsvinder
--    sammen med posteringen eller personen.
-- 2. bank_transaction.household_id: posteringen hører til en hel husstand (fx husleje eller dagligvarer),
--    i stedet for eller ud over enkelte personer. NULL = ingen husstand.
-- Eksisterende posteringer får hverken personer eller husstand.

CREATE TABLE transaction_person (
  transaction_id TEXT NOT NULL REFERENCES bank_transaction(id) ON DELETE CASCADE,
  person_id      TEXT NOT NULL REFERENCES person(id) ON DELETE CASCADE,
  PRIMARY KEY (transaction_id, person_id)
);
CREATE INDEX idx_transaction_person_person ON transaction_person(person_id);

ALTER TABLE bank_transaction ADD COLUMN household_id TEXT REFERENCES household(id);
CREATE INDEX idx_bank_transaction_household ON bank_transaction(household_id);
