# MatrixCORE WP-plugin v0.1

## What & Why
En offisiell WordPress/WooCommerce-plugin som installeres på kundens egen side. Plugin-en gjør MatrixCORE til kontroll-plan uten at vi hoster sluttkundens butikk. Dette er primær-leveransen for "gate"-modellen.

## Done looks like
- Plugin kan installeres fra `.zip` på en hvilken som helst WordPress 6+
- Innstillings-side viser status, kobler til tenant via OAuth (én knapp), og verifiserer tilkoblingen
- Plugin tar imot push-events fra MatrixCORE (produkt/pris/lager-oppdateringer) via signerte webhooks
- Plugin sender utvalgte WP/Woo-events (ordre, kunde-registrering, page-view) tilbake til MatrixCORE
- Tenant kan skru på/av enkelt-features (B2B-priser, kampanjer, Orb-anbefalinger, membership-gate) pr. side fra MatrixCORE-admin
- Plugin eksponerer PHP-hooks (`matrixcore_get_segment`, `matrixcore_get_recommendations`, `matrixcore_check_membership`) for tema-utviklere
- Tilbakemelding i Woo-admin når sync feiler

## Out of scope
- Full overtagelse av checkout (det er Edge-gate A5)
- Komplette WP-temaer / Gutenberg-blokker (kommer i v0.2)
- Distribusjon på WordPress.org plugin-repo (gjøres etter v0.1-stabilisering)

## Steps
1. **Plugin-skjelett** — PHP-plugin med standard header, aktivering-/deaktiverings-hooks, autoloader, settings-skjelett. Egen mappe i repoet (`integrations/wordpress-plugin/`).
2. **OAuth-onboarding** — Settings-side med "Koble til MatrixCORE"-knapp som starter OAuth-flow (A1), lagrer tokens kryptert i `wp_options`, viser tilkoblings-status.
3. **Inbound webhook-mottaker** — REST-endepunkt på Woo-siden som tar imot push fra MatrixCORE, verifiserer HMAC, og oppdaterer Woo-produkt/pris/lager via Woo-PHP-APIer.
4. **Outbound event-emitter** — Hekt på Woo-actions (`woocommerce_new_order`, `woocommerce_thankyou`, `user_register`) og send til MatrixCORE via stored access-token.
5. **PHP-hook-bibliotek** — Funksjoner som tema kan kalle for segment/membership/anbefalinger med kort-tids cache.
6. **Feature-toggle-bridge** — Plugin leser aktive features fra MatrixCORE og påvirker hva Woo viser (skjul pris hvis membership ikke aktiv, vis B2B-pris hvis B2B-bruker, osv.).
7. **Pakke + signert release** — Build-script som lager versjonert .zip med checksum.

## Relevant files
- `server/api-public/`
- `server/services/woocommerce/`
- `packages/storefront-sdk/src/index.ts`
- `docs/utvidelser/A-baas.md`
