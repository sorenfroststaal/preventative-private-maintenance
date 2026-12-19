-- Preventative Private Maintenance: normativ migration 0035 (schemaVersion 35) – beredskab: lager.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0035_preparedness.sql.
-- 1. item.preparedness: genstanden er en del af husstandens beredskab (myndighedernes råd "Forberedt på
--    kriser": kunne klare sig i 3 døgn). Kategorien bruges til at beregne, om lageret dækker husstanden.
--    NULL = ikke beredskab. En beredskabsvare er altid en forbrugsvare (core sætter consumable = 1).
-- 2. item.expiry_date: sidste holdbarhedsdag (fx vand, mad, medicin, batterier). Udløbne varer tæller ikke
--    med i dækningen. For beredskabsvarer laver core en automatisk opgave på datoen.
-- Antal døgn (standard 3) og påmindelser gemmes som indstillinger (preparedness.*), ikke i skemaet.

ALTER TABLE item ADD COLUMN preparedness TEXT CHECK (preparedness IS NULL OR preparedness IN ('water','food','medicine','first_aid','hygiene','heat','light','power','cash','radio','iodine','pet','other'));
ALTER TABLE item ADD COLUMN expiry_date TEXT CHECK (expiry_date IS NULL OR expiry_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]');
CREATE INDEX idx_item_preparedness ON item(preparedness) WHERE preparedness IS NOT NULL;
