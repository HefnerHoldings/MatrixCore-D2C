-- Task #598 — Stop payment-webhook tests from breaking on missing 'kind'-column.
--
-- Bakgrunn: Schema-filene `shared/schema/orders.ts` (Task #451 —
-- salgsmotor) la til en haug med B2B/OSS-kolonner på både `orders` og
-- `customers`, men `drizzle-kit push` ble aldri kjørt grønt fordi
-- `tenant_registry.api_key_hash` blokkerer hele push-en med en urelatert
-- NOT NULL-feil. Resultatet er at:
--   * `webhook-handlers.integration.test.ts` og runtime-loopen
--     `[WooRetry]` krasjer på `column "kind" of relation "orders" does
--     not exist` så snart de gjør `db.insert(orders).values(...)`.
--   * `getCustomerByPhone()` (kalt fra fraud-motoren ved hver
--     `POST /api/order/create`) krasjer på `column "customer_type"
--     does not exist`.
--
-- Migrasjonen tilfører kolonnene + tilhørende indekser idempotent slik
-- at den kan kjøres flere ganger trygt og ikke krasjer på databaser hvor
-- kolonnene allerede finnes.

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'online',
  ADD COLUMN IF NOT EXISTS country_code text DEFAULT 'NO',
  ADD COLUMN IF NOT EXISTS vat_rate_override integer,
  ADD COLUMN IF NOT EXISTS oss_scheme text,
  ADD COLUMN IF NOT EXISTS org_number text,
  ADD COLUMN IF NOT EXISTS sales_offer_id varchar,
  ADD COLUMN IF NOT EXISTS created_by_admin varchar,
  ADD COLUMN IF NOT EXISTS internal_note text;

CREATE INDEX IF NOT EXISTS orders_kind_idx        ON orders (kind);
CREATE INDEX IF NOT EXISTS orders_country_idx     ON orders (country_code);
CREATE INDEX IF NOT EXISTS orders_oss_idx         ON orders (oss_scheme);
CREATE INDEX IF NOT EXISTS orders_orgnr_idx       ON orders (org_number);
CREATE INDEX IF NOT EXISTS orders_sales_offer_idx ON orders (sales_offer_id);

ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS customer_type text NOT NULL DEFAULT 'b2c',
  ADD COLUMN IF NOT EXISTS company_name text,
  ADD COLUMN IF NOT EXISTS org_number text,
  ADD COLUMN IF NOT EXISTS default_due_days integer,
  ADD COLUMN IF NOT EXISTS price_list_id varchar,
  ADD COLUMN IF NOT EXISTS vat_exempt boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS country_code text DEFAULT 'NO';

CREATE INDEX IF NOT EXISTS customers_type_idx    ON customers (customer_type);
CREATE INDEX IF NOT EXISTS customers_orgnr_idx   ON customers (org_number);
CREATE INDEX IF NOT EXISTS customers_country_idx ON customers (country_code);
