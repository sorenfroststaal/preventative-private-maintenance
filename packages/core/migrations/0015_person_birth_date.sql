-- Preventative Private Maintenance: normativ migration 0015 (schemaVersion 15) – fødselsdato på personer.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0015_person_birth_date.sql.
-- person.birth_date er personens fødselsdato (ÅÅÅÅ-MM-DD) og er valgfri. person.birth_year beholdes, så
-- personer, hvor kun året kendes, fortsat kan registreres. Er birth_date udfyldt, holder core birth_year
-- lig med årstallet i birth_date. Eksisterende personer beholder deres fødselsår og får ingen fødselsdato.

ALTER TABLE person ADD COLUMN birth_date TEXT CHECK (birth_date IS NULL OR birth_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]');
