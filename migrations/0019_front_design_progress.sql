-- Task #774 — Designer-oversikt: per-front design-fremdrift.
-- Idempotent. Kan kjøres mot eksisterende DB-er der `db-push` allerede
-- har laget tabellen — alle DDL er IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS front_design_progress (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  front_id varchar NOT NULL,
  surface text NOT NULL,
  slot_id text NOT NULL,
  status text NOT NULL DEFAULT 'placeholder',
  updated_by varchar,
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS front_design_progress_front_idx
  ON front_design_progress (front_id);

-- Sann unik-constraint på (front_id, surface, slot_id) — scanner og
-- markSlotConfigured stoler på at tuppelen er identitet for raden.
-- Dropp eventuell eksisterende ikke-unik versjon før vi legger på den
-- nye, slik at omkjøring fra db-push-tilstand er trygg.
DROP INDEX IF EXISTS front_design_progress_unique_idx;
CREATE UNIQUE INDEX IF NOT EXISTS front_design_progress_unique_idx
  ON front_design_progress (front_id, surface, slot_id);
