#!/usr/bin/env node
// Task #1883 — Lint: Sørger for at hver fil som muterer
// products / product_images / product_inventory / product_economics /
// bundles enten kaller `invalidateStorefrontProductsCache()` direkte
// eller pakker mutasjonen i `withCacheInvalidation(scope, fn)`.
//
// Bakgrunn: Storefront-list-cachen (60s TTL, SharedCache) blir stale
// hvis en mutasjon glemmer å invalidere — gotcha "Cache Invalidation"
// i replit.md. Tidligere hadde `intelligence.ts:129` (PATCH terskel)
// glemt kallet; dette scriptet skal forhindre at det skjer igjen.
//
// Strategi: enkel grep. Vi finner alle `db.update(<TABLE>)` /
// `tx.update(<TABLE>)` for de aktuelle tabellene under server/ og
// krever at samme fil importerer en av de to godkjente helperne.
// Allowlist-en under er for filer som er teknisk safe pga
// kontekst (test-filer, schema-bootstrap, lese-spesifikke speil).

import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";

// Drizzle-symboler vi sjekker (matcher `db.update(<sym>)` / `tx.update(<sym>)`).
const TABLES = [
  "products",
  "productImages",
  "productInventory",
  "productEconomics",
  "bundles",
];

// Raw SQL-tabeller vi også overvåker (matcher `UPDATE <tbl>` i `sql\`…\``-blokker).
// applyStockMovement i inventory-v2.ts gjør raw SQL UPDATE mot
// product_inventory; uten dette mønsteret ville lint-en gått glipp av
// stier som muterer lager via raw SQL (blokkerende funn fra code-review).
const RAW_TABLES = [
  "product_inventory",
  "product_images",
  "products",
  "product_economics",
  "bundles",
  "stock_per_warehouse",
];

// Allowlist — filer som er teknisk safe pga kontekst.
//
// Regler for å legge til en fil her:
//   1) Filen er HELPER-en/cachen selv (ingen mutasjon å invalidere).
//   2) Filen kjører kun ved boot/sync som idempotent ALTER/UPDATE for
//      kolonne-bootstrap; storefront-cachen er tom på dette tidspunktet
//      og kan ikke bli stale.
//   3) Filen er en test-fil (`*.test.ts` / `__tests__/`) — egen exclude
//      under, men kan eksplisitt listes her hvis nødvendig.
//
// IKKE legg til en fil her bare for å gjøre lint grønn — fix-en er
// nesten alltid å legge til `invalidateStorefrontProductsCache()`
// eller `withCacheInvalidation(scope, fn)` på riktig sted.
const ALLOWLIST = new Set([
  // Selve helperen + cachen er trivielt safe — de eksporterer kontrakten.
  "server/services/cache-invalidation.ts",
  "server/storage/storefront.ts",
  // Schema-/sync-bootstrap som ikke endrer storefront-relevante kolonner.
  "server/services/inventory-ext-ensure.ts",
  // Idempotent kolonne-bootstrap (ALTER + ett `UPDATE products SET
  // currency='NOK' WHERE currency IS NULL` som fyller NULL ved boot).
  // Storefront-cachen er tom på dette tidspunktet, så stale-risiko = 0.
  "server/services/store-import/ensure-columns.ts",
]);

const tableAlt = TABLES.join("|");
const rawAlt = RAW_TABLES.join("|");
// Søker etter `db.update(<TBL>)` / `tx.update(<TBL>)` ELLER `UPDATE <raw>`
// i samme fil (raw SQL inne i `sql\`...\`` blokker fanges også).
const grepCmd = `rg -l "(db|tx|executor)\\.update\\((${tableAlt})\\)|UPDATE\\s+(${rawAlt})\\b" server --type ts || true`;
const out = execSync(grepCmd, { encoding: "utf-8" });
const files = out.split("\n").map((s) => s.trim()).filter(Boolean);

const failures = [];
for (const file of files) {
  if (ALLOWLIST.has(file)) continue;
  if (file.endsWith(".test.ts") || file.includes("/__tests__/")) continue;
  // Schema-bootstrap-filer som kjører idempotent ALTER/CREATE TABLE er
  // ikke katalog-mutasjoner per se — de endrer ikke storefront-data.
  if (file.endsWith("-ensure.ts")) continue;
  const src = readFileSync(file, "utf-8");
  const hasInvalidator = /invalidateStorefrontProductsCache\s*\(/.test(src);
  const hasHelper = /withCacheInvalidation\s*\(/.test(src) || /invalidateScopes\s*\(/.test(src);
  if (!hasInvalidator && !hasHelper) {
    failures.push(file);
  }
}

if (failures.length > 0) {
  console.error("::: cache-invalidation lint FAILED — disse filene muterer katalog-tabeller");
  console.error("::: men kaller verken invalidateStorefrontProductsCache() eller withCacheInvalidation():");
  for (const f of failures) console.error(`:::   - ${f}`);
  console.error(":::");
  console.error("::: Løsning: pakk mutasjonen i withCacheInvalidation(scope, () => ...)");
  console.error("::: fra server/services/cache-invalidation.ts.");
  process.exit(1);
}

console.log(`cache-invalidation lint OK — sjekket ${files.length} fil(er)`);
