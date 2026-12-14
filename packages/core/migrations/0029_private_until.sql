-- Preventative Private Maintenance: normativ migration 0029 (schemaVersion 29) – privat med udløbsdato.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0029_private_until.sql.
-- 1. item.private_user_id og gift.private_user_id: NULL = synlig for alle brugere, ellers kun for den
--    bruger (som helbred og sager, 03). Bruges fx til gaver, der skal være en overraskelse.
-- 2. item.private_until og gift.private_until: den sidste dag, posten er privat. Fra dagen efter ser
--    alle brugere den. NULL = privat, indtil brugeren fjerner mærket. Core rydder ikke felterne, når
--    datoen er passeret; synligheden beregnes ud fra dagens dato.
-- Privat på en genstand gælder også dens komponenter, de bilag og posteringer, der er koblet til den,
-- og en gave, der peger på den. Privat på en gave gælder også den genstand, gaven peger på (03).
-- Det er ikke en sikkerhedsgrænse: arkivet er ikke krypteret.

ALTER TABLE item ADD COLUMN private_user_id TEXT REFERENCES app_user(id);
ALTER TABLE item ADD COLUMN private_until TEXT CHECK (private_until IS NULL OR private_until GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]');
ALTER TABLE gift ADD COLUMN private_user_id TEXT REFERENCES app_user(id);
ALTER TABLE gift ADD COLUMN private_until TEXT CHECK (private_until IS NULL OR private_until GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]');
