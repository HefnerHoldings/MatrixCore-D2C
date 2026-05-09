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

  // Task #1882 — Pris-grunnmur. Rename `base_price` → `base_price_ore` for
  // å tvinge enheten i kolonne-navnet (samme mønster som `inventory-ext.ts`
  // der hele PO/bundle/transfer-laget er rent øre). Drizzle-rename er
  // blokkert per replit.md, så vi bruker direkte ALTER. Alle eksisterende
  // verdier audites først via SQL-sjekken under: hvis vi finner rader som
  // ser ut som *kroner* (heuristikk: > 0 og < 1000) konverterer vi dem
  // ved å gange med 100 før rename. Idempotent og safe å re-kjøre.
  const baseRename = await db.execute<{ has_old: boolean; has_new: boolean }>(sql`
    SELECT
      EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='products' AND column_name='base_price') AS has_old,
      EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='products' AND column_name='base_price_ore') AS has_new
  `);
  const renameRow = (baseRename.rows as unknown as Array<{ has_old: boolean; has_new: boolean }>)[0];
  if (renameRow?.has_old && !renameRow?.has_new) {
    // Audit: tell rader som ser ut som kroner (verdi mellom 1 og 999) før
    // rename. Disse oppskaleres med ×100 så de havner riktig i øre-kolonnen.
    const audit = await db.execute<{ kroner_count: number }>(sql`
      SELECT COUNT(*)::int AS kroner_count FROM products
      WHERE base_price IS NOT NULL AND base_price > 0 AND base_price < 1000
    `);
    const kronerCount = Number((audit.rows as unknown as Array<{ kroner_count: number }>)[0]?.kroner_count ?? 0);
    if (kronerCount > 0) {
      await db.execute(sql`
        UPDATE products SET base_price = base_price * 100
        WHERE base_price IS NOT NULL AND base_price > 0 AND base_price < 1000
      `);
    }
    await db.execute(sql`ALTER TABLE products RENAME COLUMN base_price TO base_price_ore`);
  } else if (!renameRow?.has_old && !renameRow?.has_new) {
    // Helt nytt miljø — bare opprett øre-kolonnen direkte.
    await db.execute(sql`ALTER TABLE products ADD COLUMN base_price_ore INTEGER`);
  }
  await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS compare_at_price_ore INTEGER`);
  await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS cost_price_ore INTEGER`);
  await db.execute(sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS cost_basis_source TEXT NOT NULL DEFAULT 'po_weighted_avg'`);
  // currency oppgraderes til NOT NULL DEFAULT 'NOK' så multi-front-koden
  // alltid har en valuta å formatere mot.
  await db.execute(sql`UPDATE products SET currency = 'NOK' WHERE currency IS NULL`);
  await db.execute(sql`ALTER TABLE products ALTER COLUMN currency SET DEFAULT 'NOK'`);
  await db.execute(sql`ALTER TABLE products ALTER COLUMN currency SET NOT NULL`);

  // Task #1882 — Drop redundant `product_profiles.price_info` jsonb. Pris
  // er fra nå av utelukkende `products.base_price_ore` + `products.currency`
  // — én sannhetskilde, ingen "siste skriving vinner".
  await db.execute(sql`ALTER TABLE product_profiles DROP COLUMN IF EXISTS price_info`);

  // Task #1882 — Pris-historikk. Inserts ved hver pris-mutasjon i
  // `updateProductPrice`. Indekseres på (product_id, created_at) så
  // 12-mnd margin-trend i drawer'en kan paginere effektivt.
  await db.execute(sql`CREATE TABLE IF NOT EXISTS product_price_history (
    id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id VARCHAR NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    base_price_ore INTEGER,
    compare_at_price_ore INTEGER,
    cost_price_ore INTEGER,
    actor_id VARCHAR,
    actor_email TEXT,
    reason TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  )`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS product_price_history_product_idx ON product_price_history (product_id, created_at)`);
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
