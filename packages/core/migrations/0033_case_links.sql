-- Preventative Private Maintenance: normativ migration 0033 (schemaVersion 33) – sager koblet til det, de handler om.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0033_case_links.sql.
-- comm_case_link: en sag under Kommunikation kobles til det, den handler om: en genstand eller komponent,
-- en bygningsdel, en bil, en bolig, et husdyr, en person, en police, en skadesag (claim), en fejl eller
-- mangel (defect), et lægebesøg (health_visit) eller en arbejdsordre. Sagen vises så både under
-- Kommunikation og på det, den er koblet til. En forsikringssag er en sag med kategorien 'insurance', der
-- er koblet til policen og til skadesagen; *Start forsikringssag* opretter alle tre på én gang.
-- Koblingen forsvinder, når sagen slettes (sager arkiveres normalt).

CREATE TABLE comm_case_link (
  case_id     TEXT NOT NULL REFERENCES comm_case(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('item','building_part','vehicle','property','pet','person','policy','claim','defect','health_visit','work_order')),
  target_id   TEXT NOT NULL,
  PRIMARY KEY (case_id, target_type, target_id)
);
CREATE INDEX idx_comm_case_link_target ON comm_case_link(target_type, target_id);
