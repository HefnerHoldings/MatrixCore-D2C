# Konsolidert matrixcore.js drop-in-bundle

## What & Why
I dag har vi tre separate JS-snippets: `behav.js` (svindel-sensor), `storefront-chat/widget.js` (support-chat), og fragmenterte tracking-snutter. Kunder uten WP/Woo trenger ett samlet kall som gir dem hele MatrixCORE-stack på en hvilken som helst HTML-side.

## Done looks like
- Én `<script src="https://cdn.matrixcore.no/v1/matrixcore.js" data-tenant="..." data-front="..." async></script>` aktiverer alt
- Modulær lasting: chat, fraud, cart, checkout, membership, recommendations, tracking lastes on-demand basert på hva siden bruker
- Eksponerer global `window.MatrixCORE` med dokumenterte metoder (`MatrixCORE.cart.add()`, `MatrixCORE.checkout.start()`, `MatrixCORE.membership.check()`, `MatrixCORE.orb.open()`, `MatrixCORE.track()`)
- Auto-injiserer features ved data-attributter (`data-matrixcore-buy-button="sku-123"`, `data-matrixcore-membership-gate="premium"`)
- Bundle < 30 KB initial, lazy-loader resten
- CSP-vennlig, ingen inline-eval, fungerer på sider med streng Content-Security-Policy

## Out of scope
- Avansert UI-tema-overstyring (basis CSS-vars støttes)
- Native mobil-SDK (egen task K)
- Kjøp av domene + CDN-distribusjon (ops-oppgave)

## Steps
1. **Mono-repo-pakke** — Lag `packages/dropin-bundle/` med Vite library-mode-build og chunked output.
2. **Kjerne-loader** — Liten kjerne som leser data-attributter, autentiserer mot public API, og laster moduler dynamisk.
3. **Modul-fasader** — Slå sammen behav.js og chat-widget i nye modul-fasader. Legg til cart/checkout/membership/recommendations/track som nye moduler bygd på `packages/storefront-sdk`.
4. **Auto-inject** — DOM-scanner som finner `data-matrixcore-*`-elementer og kobler på event-handlers/widgets.
5. **CSP + integrity** — Genererer SRI-hash, dokumenterer CSP-direktiver tenanten må sette.
6. **Distribusjon** — Build-pipeline som publiserer versjonert bundle til object-storage med immutable cache, alias `v1.js` peker mot siste minor.
7. **Demo-side** — Statisk HTML i `artifacts/dropin-demo/` som viser alle moduler i bruk for kvalifisering.

## Relevant files
- `public/sdk/v1/behav.js`
- `server/routes/storefront-chat-widget.ts`
- `packages/storefront-sdk/src/index.ts`
- `client/src/lib/snippet-injector.ts`
