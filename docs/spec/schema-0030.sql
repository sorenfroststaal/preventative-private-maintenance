-- Preventative Private Maintenance: normativ migration 0030 (schemaVersion 30) – opbevaring under rum.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0030_storage.sql.
-- location.kind: NULL = et rum eller område (som før). Ellers er stedet en opbevaring, og kind er dens
-- type som fri tekst fra listen "Opbevaringstyper" under Lister (standard: Skab, Reol, Hylde, Skuffe,
-- Kasse, Flyttekasse, Bøtte, Pose, Andet), som brugeren selv retter og udvider.
-- En opbevaring ligger altid i et rum eller en anden opbevaring (parent_id) i samme bolig. Core afviser
-- en opbevaring uden parent_id, et sted i en anden bolig end det, det ligger i, og et sted, der ville
-- komme til at ligge i sig selv. Genstande placeres i en opbevaring med item.location_id som i et rum.

ALTER TABLE location ADD COLUMN kind TEXT;
CREATE INDEX idx_location_parent ON location(parent_id);
