# Multi-channel utvidelse (Kategori B)

## What & Why
Multi-channel MVP-1 (#2443) leverte feed-generator + kanal-mapping + sync-status. Bambuser live shopping (#2379), TikTok ads-publisher (#2378) og POS-PWA (#2456) er på plass. Det som gjenstår for å gjøre MatrixCORE til en troverdig multi-channel-plattform er marketplace-konnektorer (Amazon SP-API, eBay, Etsy, Komplett), full social commerce (TikTok Shop, Pinterest, Meta Shop med checkout-on-IG) og Kiosk-modus.

## Done looks like
- Tenant kan koble Amazon SP-API, sync-er produkter ut og henter ordrer inn med korrekt source-tagging.
- eBay-konnektor fungerer tilsvarende: lister, oppdaterer og henter ordrer.
- Etsy + Komplett-adaptere på samme mønster.
- TikTok Shop-checkout: produkter publiseres til TikTok-katalogen, kunde kan kjøpe i appen, ordre lander i MatrixCORE.
- Meta Shop med checkout-on-Instagram: tilsvarende flow via Meta Commerce API.
- Pinterest catalog-feed sync-es daglig, kjøp via "Shopping pin".
- Kiosk-modus PWA: fullskjerm, auto-reset etter 60 sek inaktivitet, scanner produkter, betaler via Stripe Terminal.

## Out of scope
- CommentSold (alternativ til Bambuser — egen vurdering).
- Marketplace-konnektorer for vertikal-spesifikke (Finn-bil, Finn-eiendom).
- TikTok Shop USA — kun Norge/EU i MVP.

## Steps
1. **Amazon SP-API-adapter** — `server/services/channels/amazon-adapter.ts`, OAuth-onboarding, produkt-listing, ordre-import. Throttle-håndtering (Amazon har strikt rate-limit).
2. **eBay-adapter** — Tilsvarende, eBay Trading API + Inventory API.
3. **Etsy + Komplett-adaptere** — Mindre marketplaces, samme mønster.
4. **TikTok Shop-adapter** — Produkt-sync til katalogen, webhook for ordre, lager-oppdatering tilbake.
5. **Meta Shop checkout-on-IG** — Commerce API-integrasjon, dynamic product feed.
6. **Pinterest catalog-feed** — Daglig CSV/XML-eksport til Pinterest, OAuth-kobling.
7. **Kiosk-modus** — Ny PWA-rute `/kiosk`, fullskjerm, barcode-scanner via WebRTC + ZXing, Stripe Terminal-integrasjon, auto-reset.
8. **Multi-tenant + audit** — Hver kanal-kobling scoped til tenant + front, ordre-import audit-logget med source-data.

## Relevant files
- `server/services/channels/`
- `server/services/pos/`
- `shared/schema/channels.ts`
- `shared/schema/pos.ts`
- `client/src/pages/admin/_shell/`
- `artifacts/storefront-template/`
