-- Task #638 — Persistér resultatet av storefront-kontrakt-smoke på fronten
-- så Temaer-flaten kan vise «sist sjekket»-tidspunkt uten å re-kjøre.
--
-- Tre felter:
--   contract_checked_at  TIMESTAMP  — når smoke-en sist ble kjørt
--   contract_status      TEXT       — "ok" | "failed" | NULL (aldri kjørt)
--   contract_detail      TEXT       — rå JSON av siste rapport (passed/failed/skipped + first error)
--
-- Migrasjonen er idempotent slik at den kan kjøres trygt på databaser
-- hvor `drizzle-kit push` eller `ensureFrontProvisioningColumns` allerede
-- har lagt til kolonnene under utvikling.

ALTER TABLE fronts ADD COLUMN IF NOT EXISTS contract_checked_at TIMESTAMP;
ALTER TABLE fronts ADD COLUMN IF NOT EXISTS contract_status TEXT;
ALTER TABLE fronts ADD COLUMN IF NOT EXISTS contract_detail TEXT;
