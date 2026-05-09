-- Task #1862 — Persistent cooldown for tracking-poller (auto + manuell).
-- Lagrer siste vellykkede carrier-poll pr. shipment slik at cooldown
-- overlever prosess-restart og deles cross-instans (auto-poll, hourly-
-- poll og manuell refresh leser/skriver samme felt).
ALTER TABLE "shipments"
  ADD COLUMN IF NOT EXISTS "last_tracking_poll_at" timestamp;

-- Indeks brukes av cooldown-filteret i scheduler-spørringen
-- (status='shipped' AND last_tracking_poll_at IS NULL OR < cutoff).
CREATE INDEX IF NOT EXISTS "shipments_last_tracking_poll_idx"
  ON "shipments" ("last_tracking_poll_at");
