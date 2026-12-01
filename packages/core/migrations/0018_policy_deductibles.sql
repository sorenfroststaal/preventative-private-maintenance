-- Preventative Private Maintenance: normativ migration 0018 (schemaVersion 18) – selvrisiko, dækningsloft og underpunkter på policer.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0018_policy_deductibles.sql.
-- 1. policy.deductible_minor (schemaVersion 1) er selvrisiko pr. skade. policy.annual_deductible_minor er en
--    samlet selvrisiko pr. periode, der opbruges af flere skader eller behandlinger (fx tandforsikring: 1.000 kr.
--    om året); når den er nået, dækker policen resten af perioden. policy.claim_cap_minor er højeste udbetaling
--    pr. skade, og policy.period_cap_minor er højeste samlede udbetaling pr. periode.
-- 2. policy.period_reset_md (MM-DD) er den dag, perioden starter forfra (NULL = 1. januar).
-- 3. policy_section: underpunkter på en police (fx "Tandrensning" eller "Krone"), hvor selvrisikoen er en anden
--    end policens. deductible_minor NULL = policens selvrisiko pr. skade, 0 = gratis. annual_deductible = 0 betyder,
--    at underpunktet hverken bruger af eller venter på den årlige selvrisiko. claim_cap_minor NULL = policens loft.
-- 4. claim.amount_minor er skadens eller behandlingens beløb (før selvrisiko), og claim.section_id er underpunktet.
--    Core beregner brugt selvrisiko og dækning ud fra beløbene; se 03-datamodel.md.

ALTER TABLE policy ADD COLUMN annual_deductible_minor INTEGER CHECK (annual_deductible_minor IS NULL OR annual_deductible_minor >= 0);
ALTER TABLE policy ADD COLUMN claim_cap_minor INTEGER CHECK (claim_cap_minor IS NULL OR claim_cap_minor >= 0);
ALTER TABLE policy ADD COLUMN period_cap_minor INTEGER CHECK (period_cap_minor IS NULL OR period_cap_minor >= 0);
ALTER TABLE policy ADD COLUMN period_reset_md TEXT CHECK (period_reset_md IS NULL OR period_reset_md GLOB '[0-1][0-9]-[0-3][0-9]');

CREATE TABLE policy_section (
  id                TEXT PRIMARY KEY,
  policy_id         TEXT NOT NULL REFERENCES policy(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  deductible_minor  INTEGER CHECK (deductible_minor IS NULL OR deductible_minor >= 0),
  annual_deductible INTEGER NOT NULL DEFAULT 1 CHECK (annual_deductible IN (0,1)),
  claim_cap_minor   INTEGER CHECK (claim_cap_minor IS NULL OR claim_cap_minor >= 0),
  notes             TEXT,
  created_at        TEXT NOT NULL,
  archived_at       TEXT
);
CREATE INDEX idx_policy_section_policy ON policy_section(policy_id);

ALTER TABLE claim ADD COLUMN amount_minor INTEGER CHECK (amount_minor IS NULL OR amount_minor >= 0);
ALTER TABLE claim ADD COLUMN section_id TEXT REFERENCES policy_section(id);
