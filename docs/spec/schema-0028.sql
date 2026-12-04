-- Preventative Private Maintenance: normativ migration 0028 (schemaVersion 28) – arkivering af flere poster og egne virksomhedstyper.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0028_archive_and_company_types.sql.
-- 1. archived_at på work_order, lending, gift og document: posterne arkiveres fra detaljepanelet som alle
--    andre poster (spec README "Sletning") i stedet for at blive slettet eller ikke at kunne fjernes fra
--    listerne. NULL = aktiv. Arkiverede poster vises ikke i listerne, men bevares og kommer med i eksporten.
-- 2. contact.company_type: virksomhedens type som fri tekst fra listen "Virksomhedstyper" under Lister,
--    som brugeren selv kan rette og udvide. Kolonnen kind beholdes (den kan ikke ændres uden at genskabe
--    tabellen) og sættes af core ud fra typen: en af de faste typer, ellers 'other'.
-- Eksisterende virksomheder får den type, der svarer til deres kind.

ALTER TABLE work_order ADD COLUMN archived_at TEXT;
ALTER TABLE lending ADD COLUMN archived_at TEXT;
ALTER TABLE gift ADD COLUMN archived_at TEXT;
ALTER TABLE document ADD COLUMN archived_at TEXT;

ALTER TABLE contact ADD COLUMN company_type TEXT;
UPDATE contact SET company_type = CASE kind
  WHEN 'craftsman' THEN 'Håndværker'
  WHEN 'shop' THEN 'Butik'
  WHEN 'insurer' THEN 'Forsikringsselskab'
  WHEN 'doctor' THEN 'Læge'
  WHEN 'dentist' THEN 'Tandlæge'
  WHEN 'workshop' THEN 'Værksted'
  WHEN 'bank' THEN 'Bank'
  ELSE 'Andet'
END;
