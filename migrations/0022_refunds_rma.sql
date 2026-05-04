-- Task #739 — Refusjoner / RMA-tabell.
--
-- Bakgrunn: Refusjoner-skjermen i admin-shell proxiet til nå kansellerte
-- og refunderte ordre fra `orders` for å vise et refusjons-volum, men
-- det skiller ikke mellom kunde-angre, betalings-feil og varereturer.
-- Vi trenger en kanonisk refusjons-/RMA-logg for å rapportere riktig
-- og tilbakeføre lager når en RMA er mottatt og restockes.
--
-- Migrasjonen er idempotent (CREATE TABLE IF NOT EXISTS) slik at den
-- kan kjøres trygt på databaser hvor `drizzle-kit push` eller
-- `ensureRefundsTables()` allerede har lagt til tabellene under
-- utvikling.
--
-- Forholdet til `withdrawal_requests`: angrerett-saker fra kunde-
-- portalen er et separat 14-dagers konsept. Når en angrerett refunderes
-- kan vi opprette en `refunds`-rad som peker på samme `order_id` for
-- økonomi-sporing, men de to tabellene er uavhengige.

CREATE TABLE IF NOT EXISTS refunds (
  id                     VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id               VARCHAR NOT NULL,
  front_id               VARCHAR,
  customer_id            VARCHAR,
  type                   TEXT NOT NULL DEFAULT 'full',
  amount_ore             INTEGER NOT NULL DEFAULT 0,
  currency               TEXT NOT NULL DEFAULT 'NOK',
  reason                 TEXT NOT NULL DEFAULT 'other',
  reason_text            TEXT,
  status                 TEXT NOT NULL DEFAULT 'open',
  created_by             TEXT,
  approved_by            TEXT,
  approved_at            TIMESTAMP,
  rejected_at            TIMESTAMP,
  rejection_reason       TEXT,
  received_at            TIMESTAMP,
  restocked              BOOLEAN NOT NULL DEFAULT FALSE,
  psp_refund_reference   TEXT,
  psp_refunded_at        TIMESTAMP,
  admin_note             TEXT,
  created_at             TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS refunds_order_idx     ON refunds (order_id);
CREATE INDEX IF NOT EXISTS refunds_status_idx    ON refunds (status);
CREATE INDEX IF NOT EXISTS refunds_reason_idx    ON refunds (reason);
CREATE INDEX IF NOT EXISTS refunds_front_idx     ON refunds (front_id);
CREATE INDEX IF NOT EXISTS refunds_customer_idx  ON refunds (customer_id);
CREATE INDEX IF NOT EXISTS refunds_created_idx   ON refunds (created_at);

CREATE TABLE IF NOT EXISTS refund_line_items (
  id                   VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  refund_id            VARCHAR NOT NULL,
  order_item_id        VARCHAR NOT NULL,
  sku                  TEXT,
  product_name         TEXT NOT NULL,
  quantity             INTEGER NOT NULL DEFAULT 1,
  unit_price_ore       INTEGER NOT NULL DEFAULT 0,
  line_amount_ore      INTEGER NOT NULL DEFAULT 0,
  warehouse_id         VARCHAR,
  stock_adjustment_id  VARCHAR,
  created_at           TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS refund_line_items_refund_idx     ON refund_line_items (refund_id);
CREATE INDEX IF NOT EXISTS refund_line_items_order_item_idx ON refund_line_items (order_item_id);
