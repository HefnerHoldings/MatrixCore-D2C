# Prislister — Koble til ekte ordre/checkout-flyt (Spor B)

## What & Why
Hele B2B-modulen er per i dag en datavisning uten konsekvens — `resolvePriceListForCustomer()`/`lookupPriceListItemPrice()` brukes ikke i checkout, manual-orders eller fornyelser. Denne lukker hullet slik at en B2B-kunde faktisk får sine egne priser. Eksponerer også `minQty` og `defaultDiscountPct` som per i dag er døde felter, og hindrer typo-feil ved å binde `productSlug` til ekte produkter.

## Done looks like
- Manual-orders bruker `resolvePriceListForCustomer()` når kunde har en tildeling, og setter `orders.priceListId` på resulterende ordre
- Checkout-pipelinen sjekker for B2B-prislister når org.nr er oppgitt og overstyrer pris
- Abonnement-fornyelser respekterer prisliste-pris hvis kunden er knyttet
- `productSlug`-input i admin er en autosuggest mot `products`-tabellen — ingen typos
- `minQty` og `defaultDiscountPct` vises og kan settes/redigeres i UI
- `lookupPriceListItemPrice` håndhever `minQty` (returnerer null hvis bestilt kvantum < minQty) og anvender `defaultDiscountPct` hvis linjen ikke har egen pris
- `storefront-list-cache` invalideres ved alle prisliste-CRUD slik at storefront ser oppdaterte priser umiddelbart

## Out of scope
- Endring av synlighets-bug (Spor A)
- Admin-redigering av selve prislisten (slett, rename) — Spor C
- CSV-import (Spor C)
- Audit-logging (Spor D)

## Steps
1. **Wire i manual-orders** — Identifiser `manual-orders`-routen som lager ordre med customer-snapshot. Etter `ensureCustomer`-kall: spør `resolvePriceListForCustomer({customerId, orgNumber})`, og hvis treff, kjør `lookupPriceListItemPrice` per linje for å overstyre pris. Lagre `priceListId` på ordren.
2. **Wire i checkout-pipeline** — I sequential checkout-stegene: etter kunde-identifisering, samme oppslag. Hvis kunden ikke er innlogget men oppgir org.nr, bruk org.nr-tildelingen. Sett `priceListId` på orderen.
3. **Wire i abonnement-fornyelser** — Subscription-renewal-jobben må slå opp prisliste på fornyelses-tidspunktet. Logg eventuelle prisendringer mellom forrige og denne kjøring.
4. **Autosuggest på productSlug** — Bytt freetext-input i `Prislister.tsx` til komponent som søker mot eksisterende `/api/admin/products/search` (eller tilsvarende) og fyller `productSlug` + `productName` + `sku` automatisk fra valgt produkt.
5. **Eksponer minQty/defaultDiscountPct** — Legg til input-felt i linje-skjema (`minQty`, default 1) og i prisliste-skjema (`defaultDiscountPct`, default 0). Vis i tabell-kolonnene.
6. **Håndhev minQty/discount i lookup** — Oppdater `lookupPriceListItemPrice` til å ta `qty` og returnere `null` hvis `qty < minQty`. Hvis linjen ikke finnes men prislisten har `defaultDiscountPct > 0`, returner discount-applisert standardpris fra `products`-tabellen (krever produkt-oppslag).
7. **Cache-invalidering** — Etter alle CRUD-mutasjoner (opprett/slett liste, item, assignment) kall `invalidateSharedCache('storefront-list-cache')`.
8. **Smoke** — Opprett B2B-prisliste, tildel en kunde, opprett manuell ordre for kunden, bekreft at ordre-linjene har prislistens pris og at `priceListId` er satt. Repeter for org.nr-flyt.

## Relevant files
- `server/storage/sales-engine.ts:99-135`
- `server/routes/sales-engine.ts:456-534`
- `server/routes/manual-orders.ts`
- `server/services/checkout/`
- `server/scheduler/subscription-renewals.ts`
- `client/src/pages/admin/_shell/Prislister.tsx`
- `client/src/pages/admin/_shell/NyOrdreModal.tsx`
- `shared/schema/sales-engine.ts:22-101`
- `shared/schema/orders.ts:69`
- `server/lib/shared-cache.ts`
