// Task #2375 — Idempotent oppretting av unified-pricing-tabellene.
// Speilet med shared/schema/unified-pricing.ts. MÅ ligge i Drizzle-skjemaet
// (jf. destruktiv-drift-guard #2381) ellers droppes tabellen ved hver
// `db:push --force`.
import { sql } from "drizzle-orm";
import { db } from "../../db";

export async function ensureUnifiedPricingTables(): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS unified_price_lists (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      organization_id varchar,
      brand_id varchar,
      name text NOT NULL,
      description text,
      currency text NOT NULL DEFAULT 'NOK',
      channel text NOT NULL DEFAULT 'all',
      priority integer NOT NULL DEFAULT 100,
      default_discount_pct integer NOT NULL DEFAULT 0,
      effective_from timestamp,
      effective_to timestamp,
      active boolean NOT NULL DEFAULT true,
      legacy_source text,
      legacy_source_id varchar,
      created_by varchar,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS upl_tenant_idx ON unified_price_lists (tenant_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS upl_active_idx ON unified_price_lists (active)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS upl_channel_idx ON unified_price_lists (channel)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS upl_legacy_idx ON unified_price_lists (legacy_source, legacy_source_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS unified_price_list_items (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      price_list_id varchar NOT NULL REFERENCES unified_price_lists(id) ON DELETE CASCADE,
      product_id varchar,
      variant_id varchar,
      product_slug text,
      sku text,
      product_name text,
      price_ore integer NOT NULL,
      min_quantity integer NOT NULL DEFAULT 1,
      fulfillment_method text NOT NULL DEFAULT 'all',
      cycle_index_min integer,
      cycle_index_max integer,
      effective_from timestamp,
      effective_to timestamp,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS upli_list_idx ON unified_price_list_items (price_list_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS upli_product_idx ON unified_price_list_items (product_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS upli_slug_idx ON unified_price_list_items (product_slug)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS upli_sku_idx ON unified_price_list_items (sku)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS unified_price_list_assignments (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      price_list_id varchar NOT NULL REFERENCES unified_price_lists(id) ON DELETE CASCADE,
      customer_id varchar,
      business_account_id varchar,
      segment_key text,
      org_number text,
      priority integer NOT NULL DEFAULT 100,
      effective_from timestamp,
      effective_to timestamp,
      notes text,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS upla_list_idx ON unified_price_list_assignments (price_list_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS upla_customer_idx ON unified_price_list_assignments (customer_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS upla_account_idx ON unified_price_list_assignments (business_account_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS upla_segment_idx ON unified_price_list_assignments (segment_key)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS upla_orgnr_idx ON unified_price_list_assignments (org_number)`);
}
