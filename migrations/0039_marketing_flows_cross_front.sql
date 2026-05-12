-- Task #2116 — Cross-front-publisering for marketing-flows.
--
-- Speiler kolonnene `articles`/`ad_campaigns` allerede har for cross-front:
--   - source_flow_id            FK til kilde-flow (NULL ⇒ raden er en kilde)
--   - auto_repush               per-kopi: skal denne kopien ta imot pushes?
--   - auto_repush_paused        per-kilde: pause alle pushes midlertidig
--   - last_auto_repushed_at     siste push-tidspunkt (også sett ved manuell
--                               re-push, slik at "lokalt redigert"-deteksjon
--                               sammenligner riktig baseline)
--
-- Indeks på source_flow_id slik at kopi-listen i CrossFrontSyncIndicator
-- ikke gjør full table scan på flows-tabellen.
--
-- Idempotent: trygg å kjøre på databaser der `drizzle-kit push` allerede
-- har lagt til kolonnene under utvikling.

ALTER TABLE marketing_flows
  ADD COLUMN IF NOT EXISTS source_flow_id VARCHAR REFERENCES marketing_flows(id) ON DELETE SET NULL;

ALTER TABLE marketing_flows
  ADD COLUMN IF NOT EXISTS auto_repush BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE marketing_flows
  ADD COLUMN IF NOT EXISTS auto_repush_paused BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE marketing_flows
  ADD COLUMN IF NOT EXISTS last_auto_repushed_at TIMESTAMP;

CREATE INDEX IF NOT EXISTS marketing_flows_source_idx
  ON marketing_flows(source_flow_id);
