-- Preventative Private Maintenance: normativ migration 0016 (schemaVersion 16) – kontaktoplysninger på personer.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0016_person_contact.sql.
-- person.phone, person.email og person.address er valgfri fri tekst. Billeder af en person kræver ingen
-- ny kolonne: de er bilag med rollen 'photo' (document_link med target_type 'person', schemaVersion 6),
-- og det første af dem vises som personens billede.

ALTER TABLE person ADD COLUMN phone TEXT;
ALTER TABLE person ADD COLUMN email TEXT;
ALTER TABLE person ADD COLUMN address TEXT;
