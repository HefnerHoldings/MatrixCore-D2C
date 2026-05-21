// Task #2372 — Idempotent oppretting av Lønnsomhetsmotor-tabeller.
// Speilet med shared/schema/profit-engine.ts.
import { sql } from "drizzle-orm";
import { db } from "../../db";

export async function ensureProfitEngineTables(): Promise<void> {
  // warehouses.fulfillment_kind — eget lager / 3PL / dropship / cross-dock.
  await db.execute(sql`
    ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS fulfillment_kind text NOT NULL DEFAULT 'own_warehouse'
  `);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS product_cost_components (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      product_id varchar,
      category_id varchar,
      brand_id varchar,
      component_type text NOT NULL,
      channel text NOT NULL DEFAULT 'all',
      fulfillment_method text NOT NULL DEFAULT 'all',
      cycle_index integer,
      cycle_index_min integer,
      cycle_index_max integer,
      amount_ore integer,
      amount_pct numeric,
      source text NOT NULL DEFAULT 'manual',
      effective_from date,
      effective_to date,
      notes text,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS pcc_tenant_product_idx ON product_cost_components (tenant_id, product_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS pcc_lookup_idx ON product_cost_components (product_id, component_type, channel, fulfillment_method)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS pcc_brand_idx ON product_cost_components (brand_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS pcc_category_idx ON product_cost_components (category_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS shipping_rate_cards (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      carrier text NOT NULL,
      service_code text NOT NULL,
      origin_warehouse_id varchar,
      origin_country text,
      destination_zone text NOT NULL,
      weight_min_grams integer NOT NULL DEFAULT 0,
      weight_max_grams integer NOT NULL DEFAULT 999999,
      base_cost_ore integer NOT NULL DEFAULT 0,
      per_kg_ore integer NOT NULL DEFAULT 0,
      fuel_surcharge_pct numeric NOT NULL DEFAULT 0,
      effective_from date,
      effective_to date,
      notes text,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS src_lookup_idx ON shipping_rate_cards (tenant_id, carrier, service_code, destination_zone)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS src_origin_idx ON shipping_rate_cards (origin_warehouse_id, origin_country)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS psp_fee_schedules (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      provider text NOT NULL,
      scheme text NOT NULL,
      fixed_fee_ore integer NOT NULL DEFAULT 0,
      percent_fee numeric NOT NULL DEFAULT 0,
      min_fee_ore integer,
      max_fee_ore integer,
      currency text NOT NULL DEFAULT 'NOK',
      effective_from date,
      effective_to date,
      notes text,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS psp_lookup_idx ON psp_fee_schedules (tenant_id, provider, scheme, currency)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS pricing_rules (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      scope text NOT NULL,
      scope_id varchar,
      channel text NOT NULL DEFAULT 'all',
      fulfillment_method text NOT NULL DEFAULT 'all',
      cycle_index_min integer,
      cycle_index_max integer,
      min_margin_pct numeric,
      min_price_ore integer,
      max_discount_pct numeric,
      severity text NOT NULL DEFAULT 'warn',
      active boolean NOT NULL DEFAULT true,
      created_by varchar,
      effective_from date,
      effective_to date,
      notes text,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS pr_scope_idx ON pricing_rules (tenant_id, scope, scope_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS pr_active_idx ON pricing_rules (active)`);

  // Task #2374 — Fase 3: LTV-segmenter + product overrides.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS ltv_segments (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      segment_key text NOT NULL,
      avg_orders_per_lifetime numeric NOT NULL DEFAULT 0,
      avg_order_value_ore integer NOT NULL DEFAULT 0,
      observed_retention_months numeric NOT NULL DEFAULT 0,
      churn_rate numeric NOT NULL DEFAULT 0,
      cohort_size integer NOT NULL DEFAULT 0,
      confidence numeric NOT NULL DEFAULT 0,
      computed_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS ltv_segments_tenant_key_uq ON ltv_segments (tenant_id, segment_key)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS ltv_segments_computed_idx ON ltv_segments (computed_at)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS product_segment_overrides (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar,
      product_id varchar NOT NULL,
      segment_key text NOT NULL,
      notes text,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS pso_tenant_product_uq ON product_segment_overrides (tenant_id, product_id)`);

  // Task #3015 — Blended attribution + SKU-profitt-dashboard.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS profit_facts (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      day date NOT NULL,
      channel text NOT NULL,
      campaign_id text,
      campaign_name text,
      product_id varchar,
      sku text,
      product_name text,
      units integer NOT NULL DEFAULT 0,
      orders_count integer NOT NULL DEFAULT 0,
      revenue_ore integer NOT NULL DEFAULT 0,
      cogs_ore integer NOT NULL DEFAULT 0,
      shipping_cost_ore integer NOT NULL DEFAULT 0,
      psp_fee_ore integer NOT NULL DEFAULT 0,
      refunds_ore integer NOT NULL DEFAULT 0,
      returns_cost_ore integer NOT NULL DEFAULT 0,
      attributed_ad_spend_ore integer NOT NULL DEFAULT 0,
      attribution_model text NOT NULL DEFAULT 'last_touch',
      computed_at timestamp NOT NULL DEFAULT now()
    )
  `);
  // Unique uten campaign_id/product_id NULL er problematisk i Postgres
  // (NULL distinct). Vi bruker COALESCE-uttrykk i unique-indeksen for å
  // få ekte UPSERT-semantikk på "ingen kampanje" / "ingen produkt".
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS profit_facts_unique_idx
      ON profit_facts (tenant_id, day, channel,
        COALESCE(campaign_id, ''), COALESCE(product_id, ''))
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS profit_facts_tenant_day_idx ON profit_facts (tenant_id, day)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS profit_facts_channel_idx ON profit_facts (channel)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS profit_facts_product_idx ON profit_facts (product_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS profit_alert_rules (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      name text NOT NULL,
      metric text NOT NULL,
      operator text NOT NULL,
      threshold numeric NOT NULL,
      window_days integer NOT NULL DEFAULT 7,
      scope text NOT NULL DEFAULT 'tenant',
      scope_filter jsonb DEFAULT '{}'::jsonb,
      consecutive_periods integer NOT NULL DEFAULT 1,
      active boolean NOT NULL DEFAULT true,
      created_by varchar,
      notes text,
      created_at timestamp NOT NULL DEFAULT now(),
      last_evaluated_at timestamp,
      last_triggered_at timestamp
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS profit_alert_rules_tenant_idx ON profit_alert_rules (tenant_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS profit_alert_rules_active_idx ON profit_alert_rules (active)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS ai_artifacts (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      kind text NOT NULL,
      scope_key text,
      period_start date,
      period_end date,
      version integer NOT NULL DEFAULT 1,
      model text,
      prompt_hash text,
      body_md text NOT NULL,
      source_pointers jsonb DEFAULT '{}'::jsonb,
      quality_score numeric,
      quality_notes text,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS ai_artifacts_tenant_kind_idx ON ai_artifacts (tenant_id, kind)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS ai_artifacts_period_idx ON ai_artifacts (period_end)`);
}

// Backfill: seed cogs-rader fra products.cost_price_ore + abo-rader fra
// product_economics. Idempotent — kjører bare hvis ingen rad finnes for
// (product_id, component_type='cogs', channel='all', fulfillment_method='all').
export async function backfillProfitEngineFromExisting(): Promise<void> {
  // COGS fra products.cost_price_ore for alle produkter som mangler en cogs-rad.
  await db.execute(sql`
    INSERT INTO product_cost_components
      (tenant_id, product_id, component_type, channel, fulfillment_method, amount_ore, source, notes)
    SELECT
      p.tenant_id,
      p.id,
      'cogs',
      'all',
      'all',
      COALESCE(p.cost_price_ore, 0),
      CASE WHEN p.cost_basis_source = 'po_weighted_avg' THEN 'po_avg' ELSE 'manual' END,
      'Backfill fra products.cost_price_ore (Task #2372)'
    FROM products p
    WHERE NOT EXISTS (
      SELECT 1 FROM product_cost_components c
      WHERE c.product_id = p.id
        AND c.component_type = 'cogs'
        AND c.channel = 'all'
        AND c.fulfillment_method = 'all'
        AND c.cycle_index IS NULL
    )
  `);

  // Abo-spesifikke kost-ledd fra product_economics. Kobles mot products via slug.
  // Intro (cycle 1): cogs_per_unit + shipping_cost_intro.
  // Recurring (cycle 2+): cogs_per_unit + shipping_cost_recurring.
  // Platform-fee som prosent: én rad pr. produkt på subscription-kanalen.
  await db.execute(sql`
    INSERT INTO product_cost_components
      (tenant_id, product_id, component_type, channel, fulfillment_method,
       cycle_index, amount_ore, source, notes)
    SELECT
      p.tenant_id,
      p.id,
      'fulfillment',
      'subscription',
      'all',
      1,
      COALESCE(pe.shipping_cost_intro, 0),
      'manual',
      'Backfill abo-intro frakt fra product_economics (Task #2372)'
    FROM products p
    JOIN product_economics pe ON pe.product_slug = p.slug
    WHERE NOT EXISTS (
      SELECT 1 FROM product_cost_components c
      WHERE c.product_id = p.id
        AND c.component_type = 'fulfillment'
        AND c.channel = 'subscription'
        AND c.cycle_index = 1
    )
  `);

  await db.execute(sql`
    INSERT INTO product_cost_components
      (tenant_id, product_id, component_type, channel, fulfillment_method,
       cycle_index_min, amount_ore, source, notes)
    SELECT
      p.tenant_id,
      p.id,
      'fulfillment',
      'subscription',
      'all',
      2,
      COALESCE(pe.shipping_cost_recurring, 0),
      'manual',
      'Backfill abo-recurring frakt fra product_economics (Task #2372)'
    FROM products p
    JOIN product_economics pe ON pe.product_slug = p.slug
    WHERE NOT EXISTS (
      SELECT 1 FROM product_cost_components c
      WHERE c.product_id = p.id
        AND c.component_type = 'fulfillment'
        AND c.channel = 'subscription'
        AND c.cycle_index_min = 2
    )
  `);

  await db.execute(sql`
    INSERT INTO product_cost_components
      (tenant_id, product_id, component_type, channel, fulfillment_method,
       amount_pct, source, notes)
    SELECT
      p.tenant_id,
      p.id,
      'psp_fee',
      'subscription',
      'all',
      pe.platform_fee_percent,
      'manual',
      'Backfill platform-fee fra product_economics (Task #2372)'
    FROM products p
    JOIN product_economics pe ON pe.product_slug = p.slug
    WHERE pe.platform_fee_percent > 0
      AND NOT EXISTS (
        SELECT 1 FROM product_cost_components c
        WHERE c.product_id = p.id
          AND c.component_type = 'psp_fee'
          AND c.channel = 'subscription'
          AND c.cycle_index IS NULL
          AND c.cycle_index_min IS NULL
      )
  `);
}
