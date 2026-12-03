-- Preventative Private Maintenance: normativ migration 0024 (schemaVersion 24) – dokumentnumre og GDPR-markering.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0024_document_naming.sql.
-- 1. document.doc_no: løbenummer for hele arkivet (vises som D00042). Tildeles ved import og genbruges aldrig.
--    Eksisterende dokumenter nummereres i den rækkefølge, de blev importeret (ældste = 1).
-- 2. document.gdpr: den laveste GDPR-markering, brugeren har valgt for dokumentet ('none', 'personal' = -P,
--    'sensitive' = -F). Core beregner den endelige markering som den strengeste af denne og den, der følger af
--    koblingerne og teksten (CPR-numre). Markeringen kan hæves, men aldrig sænkes under det beregnede.
-- Bilagsfilerne i bilag/ beholder deres SHA-256-navne; arkivnavnet beregnes af core og gemmes ikke.

ALTER TABLE document ADD COLUMN doc_no INTEGER;
ALTER TABLE document ADD COLUMN gdpr TEXT NOT NULL DEFAULT 'none' CHECK (gdpr IN ('none','personal','sensitive'));

UPDATE document SET doc_no = (
  SELECT n FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY created_at, id) AS n FROM document) AS numbered
   WHERE numbered.id = document.id
);

CREATE UNIQUE INDEX idx_document_doc_no ON document(doc_no);
