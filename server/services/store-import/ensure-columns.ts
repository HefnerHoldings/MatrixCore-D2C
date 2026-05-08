// Task #741 — Idempotente ALTER-er som sikrer at `source_platform`,
// `source_id` og `source_front_id` finnes på products/customers/orders, slik
// at importerte rader kan re-importeres (oppdatere) i stedet for å duplisere
// — OG slik at to ulike fronter kan importere fra to ulike kilde-butikker
// uten at samme `source_id` kolliderer på tvers.
//
// Dedup-nøklene er PER-FRONT (eller per `front_id` der tabellen har den):
//   products            : (source_front_id, source_platform, source_id)
//   customers           : (source_front_id, source_platform, source_id)
//   orders              : (front_id,         source_platform, source_id)
//   product_categories  : (source_front_id, source_platform, source_id)
//
// Dette gjør at front A og front B kan importere "produkt 42" fra hver sin
// Shopify-butikk uten å overskrive hverandre.
//
// Kjøres ved boot — samme pattern som ensureFrontProvisioningColumns.

import { sql } from "drizzle-orm";
import { db } from "../../db";

export async function ensureStoreImportColumns(): Promise<void> {
  // ---------------- product_economics ----------------
  // Task #1706 — Eksplisitt "Abonner og spar X%"-prosent satt av admin
  // per produkt. Storefront-laget (server/storage/storefront.ts) selecter
  // kolonnen i `getStorefrontProducts`/`getStorefrontProductBySlug`, så
  // miljøer som ikke har kjørt `npm run db:push` enda ville krasjet med
  // `column "subscription_discount_percent" does not exist`. Idempotent
  // ALTER (samme mønster som de øvrige radene under) løser det.
  await db.execute(
    sql`ALTER TABLE product_economics ADD COLUMN IF NOT EXISTS subscription_discount_percent INTEGER`,
  );

  // ---------------- products ----------------
  await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS source_platform TEXT`);
  await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS source_id TEXT`);
  await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS source_front_id VARCHAR`);
  // Task #1098 — base_price (i øre / minor units) og currency lagres direkte
  // på produktet slik at importerte priser fra Woo/Shopify vises i admin uten
  // å tvinge frem en hel `product_economics`-rad ved import. Begge er
  // nullable: priser som mangler i kilden skrives ikke over til 0.
  await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS base_price INTEGER`);
  await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS currency TEXT`);
  // Migrer bort fra eventuell tidligere global unique-indeks som ikke
  // inkluderte front-id (ville krasje to fronter mot samme source-id).
  await db.execute(sql`DROP INDEX IF EXISTS products_source_uq`);
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS products_source_per_front_uq
    ON products (source_front_id, source_platform, source_id)
    WHERE source_platform IS NOT NULL AND source_id IS NOT NULL AND source_front_id IS NOT NULL
  `);

  // ---------------- customers ----------------
  // customers.phone er allerede UNIQUE; (source_front_id, source_platform, source_id)
  // gir oss re-import-evne med per-front-skille uten å rote til phone-deduppen.
  await db.execute(sql`ALTER TABLE customers ADD COLUMN IF NOT EXISTS source_platform TEXT`);
  await db.execute(sql`ALTER TABLE customers ADD COLUMN IF NOT EXISTS source_id TEXT`);
  await db.execute(sql`ALTER TABLE customers ADD COLUMN IF NOT EXISTS source_front_id VARCHAR`);
  await db.execute(sql`DROP INDEX IF EXISTS customers_source_uq`);
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS customers_source_per_front_uq
    ON customers (source_front_id, source_platform, source_id)
    WHERE source_platform IS NOT NULL AND source_id IS NOT NULL AND source_front_id IS NOT NULL
  `);

  // ---------------- orders ----------------
  // orders har allerede `front_id` (eier-fronten). wooOrderId finnes også, men
  // er Woo-spesifikk. (front_id, source_platform, source_id) gir én felles
  // dedup-nøkkel som dekker både Woo, Shopify og fremtidige plattformer.
  await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS source_platform TEXT`);
  await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS source_id TEXT`);
  await db.execute(sql`DROP INDEX IF EXISTS orders_source_uq`);
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS orders_source_per_front_uq
    ON orders (front_id, source_platform, source_id)
    WHERE source_platform IS NOT NULL AND source_id IS NOT NULL AND front_id IS NOT NULL
  `);

  // ---------------- store_import_jobs ----------------
  await db.execute(sql`CREATE TABLE IF NOT EXISTS store_import_jobs (
    id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
    front_id VARCHAR NOT NULL,
    platform TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    scope JSONB NOT NULL DEFAULT '{"products":true,"customers":true,"orders":true,"categories":true}'::jsonb,
    source_url TEXT NOT NULL,
    preview_snapshot JSONB,
    progress JSONB NOT NULL DEFAULT '{"productsImported":0,"productsFailed":0,"customersImported":0,"customersFailed":0,"ordersImported":0,"ordersFailed":0,"categoriesImported":0,"categoriesFailed":0}'::jsonb,
    failed_row_samples JSONB NOT NULL DEFAULT '[]'::jsonb,
    attempts INTEGER NOT NULL DEFAULT 0,
    error_message TEXT,
    summary TEXT,
    started_at TIMESTAMP,
    finished_at TIMESTAMP,
    created_by VARCHAR,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
  )`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS store_import_jobs_front_idx ON store_import_jobs (front_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS store_import_jobs_status_idx ON store_import_jobs (status)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS store_import_jobs_created_idx ON store_import_jobs (created_at)`);

  // ---------------- store_import_preview_cache ----------------
  await db.execute(sql`CREATE TABLE IF NOT EXISTS store_import_preview_cache (
    id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
    front_id VARCHAR NOT NULL,
    platform TEXT NOT NULL,
    source_url TEXT NOT NULL,
    preview JSONB NOT NULL,
    credentials_ref TEXT NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  )`);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS store_import_preview_uq ON store_import_preview_cache (front_id, platform, source_url)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS store_import_preview_expires_idx ON store_import_preview_cache (expires_at)`);
}
