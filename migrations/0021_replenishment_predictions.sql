-- Proaktive "Tomt-snart"-prediksjoner med ferdig handlekurv.
--
-- Daglig scheduler-jobb (`ReplenishmentPredictions`) detekterer kunder
-- som ut fra historisk reorder-mønster forventes å gå tom 5–10 dager
-- frem i tid, oppretter en rad her, og sender e-post (+ SMS hvis
-- marketing-consent) med en signert engangs-lenke til
-- `/forhandsfyll/:token` på storefrontet.
--
-- Engangs-bruk håndheves app-styrt:
--   * `markPrefillUsed` setter `used_at` atomisk via
--     `UPDATE … WHERE used_at IS NULL` (radlås) — andre samtidige klikk
--     får `already_used`.
--   * Token-en er HMAC-signert per id; vi lagrer ikke selve tokenet i
--     databasen.
--
-- Throttling i tjenestelaget hindrer dupliserte rader (14-dagers
-- cooldown per (customerId, productId), 14 dagers respekt for
-- eksisterende reorder_invitations, og 7 dagers respekt for nylige
-- ordre).
--
-- Migrasjonen er idempotent slik at den kan kjøres trygt på databaser
-- der `db:push` allerede har opprettet tabellen.

CREATE TABLE IF NOT EXISTS replenishment_predictions (
  id                    varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  front_id              varchar,
  customer_id           varchar NOT NULL,
  product_id            varchar NOT NULL,
  interval_days         integer NOT NULL,
  last_order_at         timestamp NOT NULL,
  predicted_runout_at   timestamp NOT NULL,
  expected_quantity     integer NOT NULL DEFAULT 1,
  last_unit_price_minor integer,
  status                text    NOT NULL DEFAULT 'pending',
  notified_channels     text[]  NOT NULL DEFAULT '{}',
  notified_at           timestamp,
  used_at               timestamp,
  expires_at            timestamp NOT NULL,
  created_at            timestamp NOT NULL DEFAULT now(),
  updated_at            timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS replenishment_predictions_customer_idx
  ON replenishment_predictions (customer_id, created_at);

CREATE INDEX IF NOT EXISTS replenishment_predictions_customer_product_idx
  ON replenishment_predictions (customer_id, product_id, created_at);

CREATE INDEX IF NOT EXISTS replenishment_predictions_front_status_idx
  ON replenishment_predictions (front_id, status, predicted_runout_at);

CREATE INDEX IF NOT EXISTS replenishment_predictions_runout_idx
  ON replenishment_predictions (predicted_runout_at);
