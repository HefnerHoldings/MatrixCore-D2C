// Task #2296 — Idempotent kolonne-/tabell-ensure for PIM + DAM.
//
// Kjører ved oppstart (etter ensureMultiTenantColumns) slik at
// Drizzle-select på `products.master_status`/`products.current_version_id`
// + nye PIM/DAM-tabeller ikke krasjer før db:push har kjørt på prod.
import { sql } from "drizzle-orm";
import { db } from "../db";

export async function ensurePimDamSchema(): Promise<void> {
  // products: master_status + current_version_id (PIM-state).
  await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS master_status text NOT NULL DEFAULT 'draft'`);
  await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS current_version_id varchar`);
  await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS attributes jsonb DEFAULT '{}'::jsonb`);
  await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS category text`);

  // product_variants: ean + dimensjoner + lagerbeholdning (variant-matrise).
  await db.execute(sql`ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS ean text`);
  await db.execute(sql`ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS gtin text`);
  await db.execute(sql`ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS weight_grams integer`);
  await db.execute(sql`ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS length_cm integer`);
  await db.execute(sql`ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS width_cm integer`);
  await db.execute(sql`ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS height_cm integer`);
  await db.execute(sql`ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS inventory_qty integer NOT NULL DEFAULT 0`);
  await db.execute(sql`ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS axis_values jsonb DEFAULT '{}'::jsonb`);
  await db.execute(sql`ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active'`);

  // PIM-tabeller.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS product_versions (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      product_id varchar NOT NULL,
      version_number integer NOT NULL,
      status text NOT NULL DEFAULT 'draft',
      payload jsonb NOT NULL,
      notes text,
      created_by varchar,
      reviewed_by varchar,
      approved_by varchar,
      published_by varchar,
      reviewed_at timestamp,
      approved_at timestamp,
      published_at timestamp,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS product_versions_product_version_uq ON product_versions(product_id, version_number)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS product_versions_product_idx ON product_versions(product_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS product_versions_status_idx ON product_versions(status)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS product_version_events (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      version_id varchar NOT NULL,
      product_id varchar NOT NULL,
      from_status text,
      to_status text NOT NULL,
      actor_id varchar,
      reason text,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS product_version_events_version_idx ON product_version_events(version_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS product_version_events_product_idx ON product_version_events(product_id, created_at)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS product_attribute_schemas (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      category text NOT NULL,
      fields jsonb NOT NULL,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS product_attribute_schemas_tenant_category_uq ON product_attribute_schemas(tenant_id, category)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS product_translations (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      product_id varchar NOT NULL,
      locale text NOT NULL,
      field text NOT NULL,
      value text NOT NULL,
      source text NOT NULL DEFAULT 'manual',
      reviewed_at timestamp,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS product_translations_product_locale_field_uq ON product_translations(product_id, locale, field)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS product_translations_product_idx ON product_translations(product_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS product_channel_overrides (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      product_id varchar NOT NULL,
      channel_key text NOT NULL,
      field text NOT NULL,
      value text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS product_channel_overrides_uq ON product_channel_overrides(product_id, channel_key, field)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS channel_field_mappings (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      channel_key text NOT NULL,
      category text NOT NULL DEFAULT '*',
      rules jsonb NOT NULL,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS channel_field_mappings_uq ON channel_field_mappings(tenant_id, channel_key, category)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS product_feeds (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      brand_id varchar,
      name text NOT NULL,
      format text NOT NULL,
      slug text NOT NULL,
      signing_secret text NOT NULL,
      filter_status text DEFAULT 'published',
      locale text NOT NULL DEFAULT 'nb',
      currency text NOT NULL DEFAULT 'NOK',
      last_built_at timestamp,
      last_built_size integer,
      last_built_item_count integer,
      last_error text,
      cached_output_path text,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS product_feeds_tenant_slug_uq ON product_feeds(tenant_id, slug)`);

  // DAM-tabeller.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS assets (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      brand_id varchar,
      type text NOT NULL DEFAULT 'image',
      status text NOT NULL DEFAULT 'ready',
      original_url text NOT NULL,
      filename text,
      mime_type text,
      width integer,
      height integer,
      byte_size integer,
      ai_tags jsonb DEFAULT '[]'::jsonb,
      ai_tagged_at timestamp,
      alt_text_translations jsonb DEFAULT '{}'::jsonb,
      focal_x integer,
      focal_y integer,
      approval_status text NOT NULL DEFAULT 'approved',
      approved_by varchar,
      approved_at timestamp,
      uploaded_by varchar,
      deleted_at timestamp,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS assets_tenant_idx ON assets(tenant_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS assets_brand_idx ON assets(brand_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS assets_status_idx ON assets(status)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS assets_deleted_idx ON assets(deleted_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS assets_approval_idx ON assets(approval_status)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS asset_variants (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      asset_id varchar NOT NULL,
      label text NOT NULL,
      format text NOT NULL DEFAULT 'webp',
      url text NOT NULL,
      width integer NOT NULL,
      height integer NOT NULL,
      byte_size integer,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS asset_variants_asset_label_format_uq ON asset_variants(asset_id, label, format)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS asset_variants_asset_idx ON asset_variants(asset_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS product_assets (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      product_id varchar NOT NULL,
      asset_id varchar NOT NULL,
      role text NOT NULL DEFAULT 'gallery',
      position integer NOT NULL DEFAULT 0,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS product_assets_product_asset_uq ON product_assets(product_id, asset_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS product_assets_product_idx ON product_assets(product_id, position)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS product_assets_asset_idx ON product_assets(asset_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS variant_assets (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      variant_id varchar NOT NULL,
      asset_id varchar NOT NULL,
      position integer NOT NULL DEFAULT 0,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS variant_assets_variant_asset_uq ON variant_assets(variant_id, asset_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS variant_assets_variant_idx ON variant_assets(variant_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS asset_collections (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      name text NOT NULL,
      description text,
      parent_id varchar,
      is_system boolean NOT NULL DEFAULT false,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS asset_collections_tenant_idx ON asset_collections(tenant_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS asset_collection_items (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      collection_id varchar NOT NULL,
      asset_id varchar NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS asset_collection_items_uq ON asset_collection_items(collection_id, asset_id)`);

  // Task #2439 — PIM/DAM MVP-1: validation, variant-matrise-spec,
  // embeddings, tag-jobber. Speilet i shared/schema/{pim,dam}.ts pga.
  // destruktiv-drift-guard (#2381).
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS product_attribute_validations (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      brand_id varchar,
      product_id varchar NOT NULL,
      version_id varchar,
      channel_key text,
      field text NOT NULL,
      severity text NOT NULL DEFAULT 'error',
      message text NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS pav_product_idx ON product_attribute_validations(product_id, created_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS pav_version_idx ON product_attribute_validations(version_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS pav_tenant_idx ON product_attribute_validations(tenant_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS product_variant_matrix (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      brand_id varchar,
      product_id varchar NOT NULL,
      axes jsonb NOT NULL,
      sku_pattern text,
      excluded_combinations jsonb DEFAULT '[]'::jsonb,
      updated_at timestamp NOT NULL DEFAULT now(),
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS product_variant_matrix_product_uq ON product_variant_matrix(product_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS product_variant_matrix_tenant_idx ON product_variant_matrix(tenant_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS asset_embeddings (
      asset_id varchar PRIMARY KEY,
      tenant_id varchar NOT NULL,
      brand_id varchar,
      model text NOT NULL,
      embedding jsonb NOT NULL,
      dim integer NOT NULL,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS asset_embeddings_tenant_idx ON asset_embeddings(tenant_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS asset_embeddings_brand_idx ON asset_embeddings(brand_id)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS asset_tag_jobs (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      brand_id varchar,
      asset_id varchar NOT NULL,
      status text NOT NULL DEFAULT 'queued',
      attempts integer NOT NULL DEFAULT 0,
      last_error text,
      idempotency_key text NOT NULL,
      adapter text,
      started_at timestamp,
      finished_at timestamp,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS asset_tag_jobs_idem_uq ON asset_tag_jobs(idempotency_key)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS asset_tag_jobs_status_idx ON asset_tag_jobs(status, created_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS asset_tag_jobs_asset_idx ON asset_tag_jobs(asset_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS asset_tag_jobs_tenant_idx ON asset_tag_jobs(tenant_id)`);

  // Task #2439 — Engangs-backfill: legacy-produkter (status='active') som
  // ble opprettet før PIM-state-maskinen ble innført har default
  // master_status='draft' og ingen currentVersionId. Storefronten skal kun
  // vise master_status='published'; uten denne backfillen ville legacy-
  // sortimentet plutselig forsvunnet fra fronten. Idempotent — kjører
  // ingenting når det ikke finnes flere rader å oppgradere.
  await db.execute(sql`
    UPDATE products SET master_status = 'published'
    WHERE status = 'active'
      AND master_status = 'draft'
      AND current_version_id IS NULL
  `);

  // Task #2439 — Rename status 'review' → 'in_review' for å matche kontrakten
  // (draft → in_review → published). Speiles på products.master_status og
  // product_versions.status. Idempotent.
  await db.execute(sql`UPDATE products SET master_status = 'in_review' WHERE master_status = 'review'`);
  await db.execute(sql`UPDATE product_versions SET status = 'in_review' WHERE status = 'review'`);

  // Task #2496 — DAM rights-management. Lisens-kolonner på assets +
  // dam_license_history audit-tabell. Speiles i shared/schema/dam.ts.
  await db.execute(sql`ALTER TABLE assets ADD COLUMN IF NOT EXISTS license_type text NOT NULL DEFAULT 'unknown'`);
  await db.execute(sql`ALTER TABLE assets ADD COLUMN IF NOT EXISTS license_holder text`);
  await db.execute(sql`ALTER TABLE assets ADD COLUMN IF NOT EXISTS license_proof_url text`);
  await db.execute(sql`ALTER TABLE assets ADD COLUMN IF NOT EXISTS license_notes text`);
  await db.execute(sql`ALTER TABLE assets ADD COLUMN IF NOT EXISTS license_expires_at timestamp`);
  await db.execute(sql`ALTER TABLE assets ADD COLUMN IF NOT EXISTS license_expiry_warning_sent_at timestamp`);
  await db.execute(sql`ALTER TABLE assets ADD COLUMN IF NOT EXISTS license_hidden_at timestamp`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS assets_license_expires_idx ON assets(license_expires_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS assets_license_type_idx ON assets(license_type)`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS dam_license_history (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      asset_id varchar NOT NULL,
      action text NOT NULL,
      before_json jsonb,
      after_json jsonb NOT NULL,
      actor_id varchar,
      reason text,
      created_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS dam_license_history_asset_idx ON dam_license_history(asset_id, created_at)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS dam_license_history_tenant_idx ON dam_license_history(tenant_id, created_at)`);

  // Task #2496 — product_channel_projections. AI-oversettelses-output
  // pr. (product, channel, locale). Speiles i shared/schema/pim.ts.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS product_channel_projections (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      product_id varchar NOT NULL,
      channel_key text NOT NULL DEFAULT 'default',
      locale text NOT NULL,
      locale_data jsonb NOT NULL,
      source text NOT NULL DEFAULT 'manual',
      reviewed_at timestamp,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS product_channel_projections_uq ON product_channel_projections(product_id, channel_key, locale)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS product_channel_projections_tenant_idx ON product_channel_projections(tenant_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS product_channel_projections_locale_idx ON product_channel_projections(locale)`);
}
