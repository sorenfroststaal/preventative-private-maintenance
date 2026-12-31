-- Preventative Private Maintenance: normativ migration 0041 (schemaVersion 41) – abonnementer og vurdering.
-- Implementeringer kopierer denne fil uændret til packages/core/migrations/0041_subscriptions_and_rating.sql.
-- 1. Et digitalt abonnement er en fast udgift med subscription_type (fri tekst fra værdilisten
--    subscription_type: Streaming, Lydbøger og e-bøger, Cloud-lager, Backup …). NULL = ikke et abonnement.
--    Der er ingen egen tabel, så beløbet kun står ét sted og tælles med i faste udgifter og budget.
--    subscription_plan: pakken (fx Familie eller 200 GB). subscription_url: siden, hvor det styres eller
--    opsiges. trial_until: sidste dag i en gratis prøveperiode. Betalingerne er transaction_link med
--    target_type 'recurring_expense'.
-- 2. item.quality og item.condition: vurdering 1–5 (5 er bedst) af en genstands eller komponents kvalitet og
--    stand. NULL = ikke vurderet. item.rating_note er én fælles note til vurderingen.

ALTER TABLE recurring_expense ADD COLUMN subscription_type TEXT;
ALTER TABLE recurring_expense ADD COLUMN subscription_plan TEXT;
ALTER TABLE recurring_expense ADD COLUMN subscription_url TEXT;
ALTER TABLE recurring_expense ADD COLUMN trial_until TEXT;

ALTER TABLE item ADD COLUMN quality INTEGER CHECK (quality IS NULL OR quality BETWEEN 1 AND 5);
ALTER TABLE item ADD COLUMN condition INTEGER CHECK (condition IS NULL OR condition BETWEEN 1 AND 5);
ALTER TABLE item ADD COLUMN rating_note TEXT;
