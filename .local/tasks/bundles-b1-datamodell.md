# Bundles B-1: Datamodell + FK + audit

## What & Why
Løft datamodellen for bundles slik at komponenter peker på ekte produkter (FK), ikke fritekst-SKU-er, og slik at bundles kan være tidsbegrenset, ha forskjellige rabatt-modeller, støtte dynamic/variant-velg, og logges i audit. Dette er fundamentet alle de andre bundle-forbedringene bygger på.

## Done looks like
- `bundles`-tabellen har nye felter: `product_id` (FK til products, nullable), `kind` (static | dynamic | seasonal | gift_set), `valid_from`, `valid_to`, `discount_kind` (fixed_total | percent_off_components | fixed_off_components | bxgy), `discount_value`, `image_url`, `pick_instructions`.
- `bundle_components` har `product_id` (FK NOT NULL etter backfill), `is_optional`, `min_quantity`, `max_quantity`. `componentSku` beholdes som denormalisert kopi.
- Ny tabell `bundle_variants` for "velg din variant per komponent".
- Ny tabell `bundle_audit_log` (eller utvidelse av eksisterende `audit_log`) som logger create/update/delete/status-toggle med diff og bruker.
- Idempotent backfill-script som kobler eksisterende `componentSku` → `product_id` der det finnes match i `products`, og logger orphans som må håndteres manuelt.
- `expandBundlesInAggregate` og `price-resolver` fungerer fortsatt for eksisterende static-bundles uten regresjon.
- Storefront-endepunktet `/api/storefront/v1/bundles` returnerer fortsatt samme kontrakt for legacy-konsumenter (nye felt er additive).

## Out of scope
- UI-endringer i `Bundles.tsx` (egen task B-2).
- Scheduler-job som faktisk flipper `is_active` ved valid_from/valid_to (egen task B-3).
- Storefront-render av dynamic/variant-bundles (egen task B-4).
- Kannibaliserings-rapport, attribusjon-funnel, AI-builder.

## Steps
1. **Schema-utvidelse i `shared/schema/inventory-ext.ts`** — legg til alle nye kolonner og tabeller. Kjør `npm run db:push -- --force`.
2. **Backfill-script** — `scripts/backfill-bundle-product-fks.ts` (idempotent). Kobler `componentSku` → `product_id`. Rapporterer orphans.
3. **Audit-hook** — wrap CRUD-ruter i `server/routes/inventory-v2.ts` slik at hver mutasjon skriver til `bundle_audit_log` med før/etter-diff.
4. **Discount-modell-evaluator** — ny modul `server/services/bundle-pricing.ts` som tar bundle + komponent-priser og returnerer effektiv pris pr. `discount_kind`. Brukes av `price-resolver.ts`.
5. **Storefront-kontrakt** — utvid `shared/contracts/storefront-v1.ts` med nye additive felt; bekreft at GET fortsatt validerer mot eksisterende klienter.
6. **Tester** — utvid eksisterende inventory-tester med cases for hver `discount_kind`, FK-cascade, og audit-rad-skriving.

## Relevant files
- `shared/schema/inventory-ext.ts`
- `server/routes/inventory-v2.ts`
- `server/services/inventory-service.ts`
- `server/services/price-resolver.ts`
- `server/routes/storefront-v1.ts`
- `shared/contracts/storefront-v1.ts`
- `client/src/pages/admin/_shell/Bundles.tsx`
