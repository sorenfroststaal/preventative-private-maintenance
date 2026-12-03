-- Preventative Private Maintenance: normativ migration 0026 (schemaVersion 26) – adresse på husstande og husstand som ejer.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0026_household_address_and_items.sql.
-- 1. household.address: husstandens adresse som valgfri fri tekst (fx "Eksempelvej 1, 8000 Aarhus C").
-- 2. item.household_id: en genstand eller komponent kan ejes af en hel husstand, i stedet for eller ud over
--    enkelte personer (person_link, schemaVersion 10). NULL = ingen husstand.
-- Eksisterende husstande får ingen adresse, og eksisterende genstande får ingen husstand.

ALTER TABLE household ADD COLUMN address TEXT;
ALTER TABLE item ADD COLUMN household_id TEXT REFERENCES household(id);
CREATE INDEX idx_item_household ON item(household_id);
