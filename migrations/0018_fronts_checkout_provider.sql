-- Task #753 — Vipps Checkout → Kustom-migrasjon (tvunget Q2-Q4 2026).
-- Per-front kontroll over hvilken checkout-leverandør som er aktiv +
-- helsesjekk-felt for siste vellykkede transaksjon. Idempotent.

ALTER TABLE fronts
  ADD COLUMN IF NOT EXISTS checkout_provider text DEFAULT 'vipps_checkout';

ALTER TABLE fronts
  ADD COLUMN IF NOT EXISTS checkout_last_success_at timestamp;

ALTER TABLE fronts
  ADD COLUMN IF NOT EXISTS checkout_last_success_provider text;

-- Backfill eksisterende fronter til legacy Vipps Checkout slik at ingen
-- front uventet bytter leverandør ved deploy. Migrasjonen er en bevisst
-- admin-handling (POST /api/admin/checkout-migration/fronts/:id/provider).
UPDATE fronts SET checkout_provider = 'vipps_checkout'
 WHERE checkout_provider IS NULL;
