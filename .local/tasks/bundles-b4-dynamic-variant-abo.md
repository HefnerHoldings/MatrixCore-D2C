# Bundles B-4: Dynamic + variant + bundle-abo

## What & Why
Åpner avanserte salgs-mønstre: kunden velger X av Y komponenter (mix-pack, gift-set), velger variant (smak/størrelse) per komponent, og kan abonnere på en bundle (start-pakke månedlig). Bygger på FK-fundamentet fra B-1.

## Done looks like
- Storefront-PDP for bundles med `kind = dynamic` lar kunden velge mellom `min_quantity` og `max_quantity` av valgfrie komponenter; pris reberegnes live ved valg.
- Storefront-PDP viser variant-velger pr. komponent (basert på `bundle_variants`-tabellen fra B-1). Valgt variant lagres i ordrelinjen.
- Bundle med `product_id` kan abonneres på: `subscriptions.product_id` peker på products-rad, og renewal-jobben ekspanderer komponenter via `expandBundlesInAggregate` slik at lager trekkes korrekt.
- Bundle-kategorier: bundle med `product_id` arver kategorier fra products-raden og vises i normal storefront-kategori-listing.
- Returbehandling og ordre-detalj i admin viser hvilke komponenter (og varianter) som faktisk ble trukket pr. bundle-linje.
- Pricing-engine håndterer multi-rabatt og lojalitet korrekt for bundle-abo (samme regler som vanlige abo, med komponent-ekspansjon).

## Out of scope
- AI-foreslåtte bundles, auto-pris-sync, A/B-test, kunde-konfigurator (P4/P5).

## Steps
1. **Storefront dynamic-velger** — komponent i `artifacts/storefront-royal-tan/` og template som rendrer valgfrie komponenter med +/- og live-pris.
2. **Variant-velger** — dropdown pr. komponent som leser `bundle_variants`. Valgt SKU sendes med i checkout-payload.
3. **Checkout-pipeline-utvidelse** — order-line-builder lagrer faktisk valgt variant-SKU pr. komponent (ikke bare bundle-SKU + standard-komponent).
4. **Subscription-renewal** — utvid renewal-jobben slik at bundle-abo ekspanderes korrekt; bekreft at lojalitet og multi-rabatt regnes på bundle-pris (ikke pr. komponent).
5. **Kategori-arv** — når bundle har `product_id`, eksponér kategoriene i storefront-listing-cache.
6. **Admin ordre-detalj** — utvid linje-visningen så bundle-rader kan ekspanderes til komponent + variant + antall.
7. **Returbehandling** — speil samme ekspansjon i retur-flyten.
8. **Tester** — dynamic-bundle order, variant-valg, bundle-abo renewal med pause/resume.

## Relevant files
- `artifacts/storefront-royal-tan/src/`
- `artifacts/storefront-template/src/`
- `server/services/inventory-service.ts`
- `server/storage/subscriptions.ts`
- `server/services/price-resolver.ts`
- `client/src/pages/admin/_shell/` (ordre-detalj, returbehandling)
- `shared/schema/inventory-ext.ts`
