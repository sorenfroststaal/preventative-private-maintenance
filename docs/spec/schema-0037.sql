-- Preventative Private Maintenance: normativ migration 0037 (schemaVersion 37) – beredskab: køreplaner.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0037_runbooks.sql.
-- 1. runbook_step: husstandens tilpasninger af køreplanerne ved dødsfald ('death'), alvorlig sygdom
--    ('illness') og efter brand eller vandskade ('fire'). PPM har et forslag med trin i code; en række med
--    step_key retter eller skjuler et af PPM's trin, en række uden step_key er husstandens eget trin.
--    phase: de første døgn, første uge, første måned eller senere. due_days: frist i dage efter hændelsen.
--    responsible_person_id: hvem der gør det.
-- 2. runbook_event: en køreplan, der er sat i gang, fx et dødsfald: hvem det gælder og hvornår det skete.
-- 3. runbook_event_step: trinnene kopieres til hændelsen, når den sættes i gang, med frist som dato og
--    hvornår trinnet er gjort. Senere ændringer af køreplanen ændrer ikke en igangværende hændelse.
-- 4. funeral_wish: en persons ønsker til begravelse eller bisættelse (én række pr. person).
-- 5. death_notify: hvem der skal have besked ved en persons død. person_id NULL = ved dødsfald i husstanden.
-- Ingen af tabellerne opretter automatiske opgaver.

CREATE TABLE runbook_step (
  id                    TEXT PRIMARY KEY,
  runbook               TEXT NOT NULL CHECK (runbook IN ('death','illness','fire')),
  step_key              TEXT,                      -- PPM's trin, som rækken retter; NULL = eget trin
  phase                 TEXT NOT NULL CHECK (phase IN ('hours','week','month','later')),
  title                 TEXT NOT NULL,
  note                  TEXT,
  due_days              INTEGER CHECK (due_days IS NULL OR due_days >= 0),
  responsible_person_id TEXT REFERENCES person(id),
  hidden                INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0,1)),
  sort_order            INTEGER NOT NULL DEFAULT 0,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  archived_at           TEXT,
  UNIQUE (runbook, step_key)
);

CREATE TABLE runbook_event (
  id          TEXT PRIMARY KEY,
  runbook     TEXT NOT NULL CHECK (runbook IN ('death','illness','fire')),
  person_id   TEXT REFERENCES person(id),          -- den afdøde eller den syge
  event_date  TEXT NOT NULL CHECK (event_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  note        TEXT,
  closed_date TEXT CHECK (closed_date IS NULL OR closed_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE runbook_event_step (
  id                    TEXT PRIMARY KEY,
  event_id              TEXT NOT NULL REFERENCES runbook_event(id) ON DELETE CASCADE,
  phase                 TEXT NOT NULL CHECK (phase IN ('hours','week','month','later')),
  title                 TEXT NOT NULL,
  note                  TEXT,
  link                  TEXT,                      -- hvor i PPM oplysningerne står, fx 'pension'
  due_date              TEXT CHECK (due_date IS NULL OR due_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  responsible_person_id TEXT REFERENCES person(id),
  done_date             TEXT CHECK (done_date IS NULL OR done_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  sort_order            INTEGER NOT NULL DEFAULT 0,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);
CREATE INDEX idx_runbook_event_step_event ON runbook_event_step(event_id);

CREATE TABLE funeral_wish (
  id                    TEXT PRIMARY KEY,
  person_id             TEXT NOT NULL UNIQUE REFERENCES person(id),
  form                  TEXT CHECK (form IS NULL OR form IN ('burial','cremation','undecided')), -- begravelse, bisættelse
  ceremony              TEXT CHECK (ceremony IS NULL OR ceremony IN ('church','civil','none')),   -- kirkelig, borgerlig, ingen
  place                 TEXT,                      -- kirke, kapel eller sted for ceremonien
  resting_place         TEXT,                      -- gravsted, urnehave, askespredning over havet
  music                 TEXT,
  wishes                TEXT,                      -- øvrige ønsker: blomster, mindesamvær, tøj
  undertaker_contact_id TEXT REFERENCES contact(id),
  registered            INTEGER NOT NULL DEFAULT 0 CHECK (registered IN (0,1)), -- ønskerne er også registreret hos myndighederne
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE TABLE death_notify (
  id               TEXT PRIMARY KEY,
  person_id        TEXT REFERENCES person(id),     -- hvis død; NULL = ved dødsfald i husstanden
  name             TEXT NOT NULL,
  relation         TEXT,
  phone            TEXT,
  email            TEXT,
  contact_id       TEXT REFERENCES contact(id),
  notify_person_id TEXT REFERENCES person(id),
  note             TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  archived_at      TEXT
);
