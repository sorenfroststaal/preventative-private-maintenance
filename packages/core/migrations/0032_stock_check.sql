-- Preventative Private Maintenance: normativ migration 0032 (schemaVersion 32) – lagerstatus.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0032_stock_check.sql.
-- item.stock_checked_date: den dag, varen sidst blev tjekket af under en optælling i Lagerstatus (på pc
-- eller telefon). NULL = ikke tjekket. Afkrydsningen kan fjernes igen.

ALTER TABLE item ADD COLUMN stock_checked_date TEXT CHECK (stock_checked_date IS NULL OR stock_checked_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]');
