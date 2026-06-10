# Bilde-pipeline (Sharp + varianter) og to-stegs bulk-pris-import

## What & Why
`server/services/product-images-ensure.ts` har ingen Sharp-pipeline: bilder lastes opp uten EXIF-stripping (lekker GPS/kamera-info), uten max-dimensjon-validering (én 50 MB stockfoto kan tette object-storage-kvoten), og uten å generere responsive varianter (admin-listen og storefront laster rå-URL = sløsing). I tillegg mangler SSRF-guard ved upload via ekstern URL — `replit.md` sier vi har guard i WooCommerce-flyten, men den er ikke gjenbrukt for bilde-fetch.

`server/routes/inventory-v2.ts:1085+` har bulk-pris-import med diff-preview, men `Lager.tsx` viser ikke en eksplisitt to-stegs bekrefte-modal med fullt før/etter-table per SKU. Én feil CSV kan endre alle priser uten retur-mulighet — katastrofalt for et prisstyrt premium-produkt.

Saken rydder begge områdene parallelt — de er forskjellige filer og kollisjonsfrie.

## Done looks like
**Bilde-pipeline:**
- Ny pipeline i `product-images-ensure.ts`: `sharp(buffer).rotate().withMetadata({ exif: {} })` (strip EXIF, behold orientering), max 4096×4096 (avvis større med 422), generer 3 WebP + 3 AVIF-varianter (`-thumb` 320 w, `-medium` 800 w, `-full` 1600 w). Original kun for arkiv.
- Object-storage-keys: `products/{productId}/{imageId}-{size}.{format}`. Lagre `srcset`-data i `product_images.variants` (jsonb).
- Admin-lista (`Produkter.tsx`) og drawer bruker `-thumb`/`-medium`. Storefront `<img srcset>` bruker alle.
- SSRF-guard på ekstern URL-fetch: gjenbruk `safeFetch`-helper fra WooCommerce-flyten. Allow-list for kjente CDN-er.
- Slett-flyt: soft-delete (`deleted_at`) + cleanup-jobb etter 30 d. Forhindrer admin fra å slette eneste produktbilde uten bekreftelse.

**To-stegs bulk-pris-import:**
- POST `/api/admin/inventory/bulk-price-imports` lagrer "draft" med diff i ny tabell `bulk_price_import_drafts` (TTL 24 t).
- Modal i `Lager.tsx`: viser før/etter-table for alle SKU-er, gruppert per type endring (pris ↑, pris ↓, ny SKU, ukjent SKU). Eksport-knapp for diff-tabellen.
- Eksplisitt bekreft-knapp (disabled inntil admin har scrollet gjennom hele lista) → POST `/api/admin/inventory/bulk-price-imports/:draftId/confirm`.
- Audit-log per draft: `actor`, `file_hash`, `row_count`, `committed_at`, lenke til diff-snapshot. Synlig i Lager-historikk.
- Rollback: hver bekreftet import lager en "reverse-draft" som kan kjøres innen 7 d for å rulle tilbake (samme mønster som Drizzle-migrations).
- Test: load 1000-rads CSV, verifiser at draft-fasen ikke endrer noe før eksplisitt confirm.

## Out of scope
- Pris-enhet på `products` (P1).
- Cache-invalidering-helper (P2 — bilde-pipeline kaller `withCacheInvalidation('product-images')` når den finnes).
- AI-foreslått alt-tekst (allerede dekket i eksisterende `product-image-alt-suggester.ts`).

## Steps
**Bilde-pipeline:**
1. Ny `processProductImage(buffer)`-funksjon med Sharp-pipeline.
2. Skjema: `product_images.variants` jsonb + `deleted_at`.
3. Bytt admin og storefront til `-thumb`/`srcset`.
4. SSRF-guard på URL-import.
5. Migrasjon: skriv om eksisterende bilder til varianter (chunked, idempotent).

**Bulk-pris-import:**
6. Ny `bulk_price_import_drafts`-tabell (FK til `products`, jsonb-diff, TTL).
7. Splitt eksisterende endpoint i `POST /preview` (lager draft) + `POST /:id/confirm`.
8. Modal-komponent i `Lager.tsx` med progresjon, scroll-tracking, eksport.
9. Audit-event + rollback-mekanisme.
10. Test (med dry-run på fixture-CSV).

## Relevant files
- `server/services/product-images-ensure.ts`
- `server/services/product-image-lookup.ts`
- `server/routes/inventory-v2.ts:1085-1320`
- `client/src/pages/admin/_shell/Produkter.tsx`
- `client/src/pages/admin/_shell/Lager.tsx`
- `client/src/pages/admin/_shell/ProduktDetaljDrawer.tsx`
- `shared/schema/intelligence.ts` (product_images.variants)
- `shared/schema/inventory-ext.ts` (bulk_price_import_drafts)
