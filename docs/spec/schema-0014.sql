-- Preventative Private Maintenance: normativ migration 0014 (schemaVersion 14) – husstande og betalingskanaler.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0014_households_and_payment.sql.
-- 1. household: navngivne husstande. 'internal' er brugerens egne (fx hjemmet og sommerhuset), 'external'
--    er andres (fx bedsteforældre eller naboer). En person kan høre til én husstand (person.household_id).
--    person.household (schemaVersion 11) følger husstandens art: 1 for 'internal', 0 for 'external'.
--    Findes der personer i husstanden, oprettes husstanden "Husstanden" ('internal'), og de knyttes til den.
-- 2. payment_channel: måder at betale på (Betalingsservice, MobilePay, PayPal, betalingskort, overførsel,
--    faktura, kontant, andet), eventuelt knyttet til den konto, der trækkes fra. En fast udgift kan
--    pege på kanalen (recurring_expense.payment_channel_id).

CREATE TABLE household (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'internal' CHECK (kind IN ('internal','external')),
  notes       TEXT,
  created_at  TEXT NOT NULL,
  archived_at TEXT
);
ALTER TABLE person ADD COLUMN household_id TEXT REFERENCES household(id);
CREATE INDEX idx_person_household ON person(household_id);

INSERT INTO household (id, name, kind, created_at)
  SELECT lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' ||
         substr('89ab', 1 + abs(random()) % 4, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
         'Husstanden', 'internal', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
   WHERE EXISTS (SELECT 1 FROM person WHERE household = 1 AND archived_at IS NULL);
UPDATE person SET household_id = (SELECT id FROM household WHERE kind = 'internal' LIMIT 1) WHERE household = 1;

CREATE TABLE payment_channel (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'other' CHECK (kind IN ('betalingsservice','mobilepay','paypal','card','bank_transfer','invoice','cash','other')),
  account_id  TEXT REFERENCES account(id),
  notes       TEXT,
  created_at  TEXT NOT NULL,
  archived_at TEXT
);
ALTER TABLE recurring_expense ADD COLUMN payment_channel_id TEXT REFERENCES payment_channel(id);
CREATE INDEX idx_recurring_channel ON recurring_expense(payment_channel_id);
