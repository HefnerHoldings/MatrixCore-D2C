// Task #2373 — Lønnsomhetsmotor Fase 2: snapshot av faktisk margin per ordre.
//
// Per-LINJE snapshot — én rad pr. (order_id, product_id) i
// `orders_actual_economics`. Outbound freight, PSP-fee, marketing CAC og
// retur-kost er ordre-nivå tall som apportioneres på linjene etter
// revenue-andel slik at produkt-/brand-/front-rapporter blir presise for
// flerpunkt-ordre.
//
// Speilet av shared/schema/profit-engine.ts. Idempotent: håndterer både
// fersk opprettelse og migrering fra den tidligere PK-en (kun order_id).
// Kjøres ved boot.
//
// NB: `orders` har INGEN `updated_at`. Snapshot lever i egen tabell.
import { sql } from "drizzle-orm";
import { db } from "../../db";

export async function ensureOrderEconomicsTables(): Promise<void> {
  await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS marketing_acquisition_cost_ore integer`);
  await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS fulfillment_cost_ore integer`);

  await db.execute(sql`ALTER TABLE order_items ADD COLUMN IF NOT EXISTS landed_cost_ore integer`);
  await db.execute(sql`ALTER TABLE order_items ADD COLUMN IF NOT EXISTS fulfillment_method text`);
  await db.execute(sql`ALTER TABLE order_items ADD COLUMN IF NOT EXISTS origin_warehouse_id varchar`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS orders_actual_economics (
      order_id varchar NOT NULL,
      product_id varchar NOT NULL,
      tenant_id varchar,
      front_id varchar,
      brand_id varchar,
      channel text,
      fulfillment_method text,
      cycle_index integer,
      quantity integer NOT NULL DEFAULT 1,
      cogs_ore integer NOT NULL DEFAULT 0,
      inbound_freight_ore integer NOT NULL DEFAULT 0,
      fulfillment_ore integer NOT NULL DEFAULT 0,
      outbound_freight_ore integer NOT NULL DEFAULT 0,
      psp_fee_ore integer NOT NULL DEFAULT 0,
      marketing_cac_ore integer NOT NULL DEFAULT 0,
      return_reserve_ore integer NOT NULL DEFAULT 0,
      return_cost_ore integer NOT NULL DEFAULT 0,
      overhead_allocation_ore integer NOT NULL DEFAULT 0,
      gross_revenue_ore integer NOT NULL DEFAULT 0,
      vat_ore integer NOT NULL DEFAULT 0,
      net_revenue_ore integer NOT NULL DEFAULT 0,
      total_cost_ore integer NOT NULL DEFAULT 0,
      contribution_margin_ore integer NOT NULL DEFAULT 0,
      contribution_margin_pct numeric,
      estimated_margin_ore integer,
      estimated_margin_pct numeric,
      scenario_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
      computed_at timestamp NOT NULL DEFAULT now(),
      recomputed_at timestamp,
      PRIMARY KEY (order_id, product_id)
    )
  `);

  // Migrer eksisterende installasjoner som hadde PK (order_id) til
  // composite PK (order_id, product_id). Idempotent.
  await db.execute(sql`
    DO $$
    DECLARE
      pk_cols text;
    BEGIN
      SELECT string_agg(a.attname, ',' ORDER BY array_position(c.conkey, a.attnum))
        INTO pk_cols
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
      WHERE c.conrelid = 'orders_actual_economics'::regclass AND c.contype = 'p';

      IF pk_cols = 'order_id' THEN
        -- Rader fra Fase 2-rev1 hadde én rad pr. ordre med NULL product_id
        -- (eller første-produkt). Disse må vi droppe før vi kan sette en
        -- composite PK — neste backfill-kjøring snapshotter dem på nytt
        -- per linje. Sletting er trygg fordi snapshot-tabellen er en ren
        -- aggregat-cache, ikke en kilde-tabell.
        DELETE FROM orders_actual_economics WHERE product_id IS NULL;
        ALTER TABLE orders_actual_economics DROP CONSTRAINT IF EXISTS orders_actual_economics_pkey;
        ALTER TABLE orders_actual_economics ALTER COLUMN product_id SET NOT NULL;
        ALTER TABLE orders_actual_economics ADD PRIMARY KEY (order_id, product_id);
      END IF;
    EXCEPTION WHEN others THEN
      -- Hvis vi ikke kan migrere (f.eks. duplikate order_id med null product_id)
      -- så lar vi tabellen være — neste deploy må håndtere det.
      RAISE NOTICE 'orders_actual_economics PK migration skipped: %', SQLERRM;
    END $$;
  `);

  await db.execute(sql`ALTER TABLE orders_actual_economics ADD COLUMN IF NOT EXISTS brand_id varchar`);
  await db.execute(sql`ALTER TABLE orders_actual_economics ADD COLUMN IF NOT EXISTS quantity integer NOT NULL DEFAULT 1`);

  await db.execute(sql`CREATE INDEX IF NOT EXISTS oae_tenant_idx ON orders_actual_economics (tenant_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS oae_front_idx ON orders_actual_economics (front_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS oae_brand_idx ON orders_actual_economics (brand_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS oae_product_idx ON orders_actual_economics (product_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS oae_channel_idx ON orders_actual_economics (channel, fulfillment_method)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS oae_computed_idx ON orders_actual_economics (computed_at DESC)`);
}
