#!/bin/bash
set -e

echo "[post-merge] Installing npm dependencies..."
npm install --no-audit 2>&1 || echo "[post-merge] npm install failed (non-fatal)"

echo "[post-merge] Pushing database schema with Drizzle..."

push_success=false

if printf '+\n%.0s' {1..20} | npx drizzle-kit push --force 2>&1; then
  echo "[post-merge] drizzle-kit push succeeded"
  push_success=true
else
  echo "[post-merge] drizzle-kit push failed, trying fallback..."

  if npx drizzle-kit generate 2>&1; then
    echo "[post-merge] drizzle-kit generate succeeded, applying migrations in order..."

    migration_applied=false
    for migration_file in $(ls migrations/*.sql 2>/dev/null | sort); do
      echo "[post-merge] Applying migration: $migration_file"
      if psql "$DATABASE_URL" -f "$migration_file" 2>&1; then
        echo "[post-merge] Applied: $migration_file"
        migration_applied=true
      else
        echo "[post-merge] Failed to apply: $migration_file (non-fatal, continuing)"
      fi
    done

    if [ "$migration_applied" = true ]; then
      push_success=true
    fi
  else
    echo "[post-merge] drizzle-kit generate also failed (non-fatal)"
  fi
fi

if [ "$push_success" = false ]; then
  echo "[post-merge] Schema sync failed — running idempotent safety DDL"

  psql "$DATABASE_URL" <<'EOSQL' 2>&1 || true
    CREATE TABLE IF NOT EXISTS "session" (
      "sid" varchar NOT NULL COLLATE "default",
      "sess" json NOT NULL,
      "expire" timestamp(6) NOT NULL,
      CONSTRAINT "session_pkey" PRIMARY KEY ("sid") NOT DEFERRABLE INITIALLY IMMEDIATE
    );
    CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire");

    CREATE TABLE IF NOT EXISTS campaign_packs (
      id varchar PRIMARY KEY,
      brief jsonb NOT NULL,
      status text NOT NULL DEFAULT 'pending',
      progress integer NOT NULL DEFAULT 0,
      status_message text NOT NULL DEFAULT '',
      angles jsonb DEFAULT '[]'::jsonb,
      platform_copy jsonb DEFAULT '[]'::jsonb,
      main_image_url text,
      image_exports jsonb DEFAULT '[]'::jsonb,
      videos jsonb DEFAULT '[]'::jsonb,
      error text,
      created_at timestamp DEFAULT now() NOT NULL,
      completed_at timestamp
    );
    CREATE INDEX IF NOT EXISTS campaign_packs_status_idx ON campaign_packs (status);
    CREATE INDEX IF NOT EXISTS campaign_packs_created_idx ON campaign_packs (created_at);

    ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS platform text DEFAULT 'custom';
    ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS share_token varchar;
    ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS utm_source text;
    ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS utm_medium text;
    ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS goal_type text;
    ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS goal_value integer;
    ALTER TABLE ad_creative_variants ADD COLUMN IF NOT EXISTS utm_id text;
    ALTER TABLE ad_creative_variants ADD COLUMN IF NOT EXISTS utm_source text;
    ALTER TABLE ad_creative_variants ADD COLUMN IF NOT EXISTS utm_medium text;

    -- Task #598: salgsmotor-kolonner på orders. Drizzle push blokkeres av
    -- urelatert NOT NULL på tenant_registry, så vi sikrer at orders har
    -- disse kolonnene uansett — ellers krasjer Klarna/Vipps webhook-
    -- handlerne og [WooRetry] med "column \"kind\" does not exist".
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'online';
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS country_code text DEFAULT 'NO';
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS vat_rate_override integer;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS oss_scheme text;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS org_number text;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS sales_offer_id varchar;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS created_by_admin varchar;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS internal_note text;
    CREATE INDEX IF NOT EXISTS orders_kind_idx        ON orders (kind);
    CREATE INDEX IF NOT EXISTS orders_country_idx     ON orders (country_code);
    CREATE INDEX IF NOT EXISTS orders_oss_idx         ON orders (oss_scheme);
    CREATE INDEX IF NOT EXISTS orders_orgnr_idx       ON orders (org_number);
    CREATE INDEX IF NOT EXISTS orders_sales_offer_idx ON orders (sales_offer_id);

    -- Task #598: tilsvarende salgsmotor-kolonner på customers. Uten disse
    -- krasjer fraud-motoren (getCustomerByPhone) ved hver order/create.
    ALTER TABLE customers ADD COLUMN IF NOT EXISTS customer_type text NOT NULL DEFAULT 'b2c';
    ALTER TABLE customers ADD COLUMN IF NOT EXISTS company_name text;
    ALTER TABLE customers ADD COLUMN IF NOT EXISTS org_number text;
    ALTER TABLE customers ADD COLUMN IF NOT EXISTS default_due_days integer;
    ALTER TABLE customers ADD COLUMN IF NOT EXISTS price_list_id varchar;
    ALTER TABLE customers ADD COLUMN IF NOT EXISTS vat_exempt boolean NOT NULL DEFAULT false;
    ALTER TABLE customers ADD COLUMN IF NOT EXISTS country_code text DEFAULT 'NO';
    CREATE INDEX IF NOT EXISTS customers_type_idx    ON customers (customer_type);
    CREATE INDEX IF NOT EXISTS customers_orgnr_idx   ON customers (org_number);
    CREATE INDEX IF NOT EXISTS customers_country_idx ON customers (country_code);
EOSQL

  echo "[post-merge] Safety DDL completed"
fi

echo "[post-merge] Done"
