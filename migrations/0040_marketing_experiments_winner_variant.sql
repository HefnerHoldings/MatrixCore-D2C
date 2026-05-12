-- Task #2128 — la admin kåre vinner direkte fra KampanjeDetalj.
-- Lagrer vinner-variant ("A" eller "B") på marketing_experiments slik
-- at avslutnings-flyten kan registrere vinneren permanent. Nullable
-- for bakover-kompatibilitet med eksperimenter som ble avsluttet før
-- kåringen ble innført.

ALTER TABLE marketing_experiments
  ADD COLUMN IF NOT EXISTS winner_variant text;
