-- Preventative Private Maintenance: normativ migration 0031 (schemaVersion 31) – forbrugsvarer og lagerbevægelser.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0031_consumables.sql.
-- 1. item.consumable: 1 = forbrugsvare (skruer, filtre, filament …), som tælles på lager. Core sætter den,
--    når en komponent får rollen 'consumable' eller 'spare_part', medmindre brugeren selv har valgt.
--    Eksisterende forbrugsstoffer og reservedele får 1.
-- 2. item.unit: enheden for quantity som fri tekst fra listen "Enheder" under Lister (standard: stk., m,
--    cm, mm, g, kg, l, ml, pakke, rulle, sæt, par), som brugeren selv retter og udvider. NULL = stk.
--    quantity må have decimaler (fx 2,5 m), så længe det ikke er negativt.
-- 3. stock_movement: én række pr. regulering af antallet op eller ned med dato, ændring (delta), antal
--    bagefter, note og evt. den genstand eller komponent, varen blev brugt på (used_on_item_id). Rækken
--    vises i Historik på varen og på den genstand, den blev brugt på. Rækker ændres ikke bagefter.

ALTER TABLE item ADD COLUMN consumable INTEGER NOT NULL DEFAULT 0 CHECK (consumable IN (0,1));
ALTER TABLE item ADD COLUMN unit TEXT;
UPDATE item SET consumable = 1 WHERE component_role IN ('consumable','spare_part');

CREATE TABLE stock_movement (
  id              TEXT PRIMARY KEY,
  item_id         TEXT NOT NULL REFERENCES item(id),
  movement_date   TEXT NOT NULL CHECK (movement_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  delta           REAL NOT NULL CHECK (delta <> 0),
  quantity_after  REAL NOT NULL CHECK (quantity_after >= 0),
  note            TEXT,
  used_on_item_id TEXT REFERENCES item(id),
  user_id         TEXT REFERENCES app_user(id),
  created_at      TEXT NOT NULL
);
CREATE INDEX idx_stock_movement_item ON stock_movement(item_id, movement_date);
CREATE INDEX idx_stock_movement_used_on ON stock_movement(used_on_item_id);
