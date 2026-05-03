-- Task #786 — Forhåndsutfylt re-bestilling fra e-post / SMS.
--
-- Tabell for "kalde" re-bestillings-invitasjoner som genereres av den
-- daglige scheduler-jobben `ReorderInvitations`. Hver rad bærer en
-- hash av en signert nonce med 7 dagers TTL; klienten viser nonce i
-- `/rebestill/:nonce`-URL-en og storefrontet slår opp invitasjonen
-- via `GET /api/storefront/v1/reorder/:nonce`.
--
-- Idempotens er APP-styrt:
--   * 14-dagers cooldown per (customerId, productId) i
--     `createInvitationForCandidate` hindrer dupliserte invitasjoner.
--   * Race-vern under `confirmReorder` håndteres via `db.transaction`
--     + `UPDATE … WHERE used_at IS NULL` (radlås).
-- En partial unique index på `WHERE used_at IS NULL` ble vurdert,
-- men forkastet fordi Postgres partial indexes ikke kan referere
-- `now()` — en utløpt-men-ubrukt rad ville ellers blokkert nye
-- invitasjoner permanent.
--
-- Migrasjonen er idempotent slik at den kan kjøres flere ganger trygt
-- (f.eks. på en database hvor `db:push` allerede har opprettet
-- tabellen).

CREATE TABLE IF NOT EXISTS reorder_invitations (
  id            varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id   varchar NOT NULL,
  product_id    varchar NOT NULL,
  nonce         text NOT NULL,
  interval_days integer NOT NULL,
  expires_at    timestamp NOT NULL,
  used_at       timestamp,
  created_at    timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS reorder_invitations_nonce_uq
  ON reorder_invitations (nonce);

CREATE INDEX IF NOT EXISTS reorder_invitations_customer_idx
  ON reorder_invitations (customer_id, created_at);

CREATE INDEX IF NOT EXISTS reorder_invitations_customer_product_idx
  ON reorder_invitations (customer_id, product_id, created_at);
