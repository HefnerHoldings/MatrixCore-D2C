# @matrixcore/dropin-bundle

Konsolidert drop-in `matrixcore.js` for kunder uten WordPress/WooCommerce — én `<script>`-tag aktiverer hele MatrixCORE-stacken på en hvilken som helst HTML-side.

```html
<script src="https://cdn.matrixcore.no/v1/matrixcore.js"
        data-tenant="acme"
        data-front="acme-no"
        async></script>
```

## Public API (`window.MatrixCORE`)

| Metode | Beskrivelse |
| --- | --- |
| `MatrixCORE.cart.add(sku, qty?, meta?)` | Legg vare i kurv (localStorage + serversync). |
| `MatrixCORE.cart.remove(sku)` / `setQty(sku, qty)` / `clear()` | Mutasjoner. |
| `MatrixCORE.checkout.start(opts?)` | Starter express-kasse (Vipps/Stripe/Klarna). |
| `MatrixCORE.checkout.draft(opts?)` | Henter draft uten redirect. |
| `MatrixCORE.membership.check()` | Returnerer `{ authenticated, level }`. |
| `MatrixCORE.membership.hasLevel(level)` | Boolean-sjekk. |
| `MatrixCORE.orb.open()` / `close()` | Åpner/lukker chat-widget (alias for `chat`). |
| `MatrixCORE.fraud.check(input)` | Sender behavioral-signaler + returnerer risk-band. |
| `MatrixCORE.recommendations.fetch(slot)` | Henter anbefalinger for slot. |
| `MatrixCORE.track(kind, props?)` | Sender ett tracking-event. |
| `MatrixCORE.identify(traits)` | Tilskriver session til kunde. |
| `MatrixCORE.on(event, handler)` | Lytt på cross-modul-events. |
| `MatrixCORE.load(modulName)` | Tving lazy-load uten å kalle en metode. |
| `MatrixCORE.ready` | Promise som resolves når boot er ferdig. |
| `MatrixCORE.config`, `.version` | Read-only. |

## Auto-inject (DOM-attributter)

| Attributt | Effekt |
| --- | --- |
| `data-matrixcore-buy-button="sku-123"` | Click → `cart.add("sku-123")`. Sett `data-matrixcore-qty="2"` for antall. |
| `data-matrixcore-checkout` | Click → `checkout.start()`. |
| `data-matrixcore-membership-gate="premium"` | Skjuler element til medlems-nivået er nådd. `data-matrixcore-gate-fallback="#login"` viser et alternativt element. |
| `data-matrixcore-chat` | Click → åpner chat. |
| `<body data-matrixcore-chat-auto>` | Auto-monter chat-widget. |
| `data-matrixcore-recommendations="slot-name"` | Henter + rendrer anbefalinger i elementet. |
| `<html data-matrixcore-no-auto-pageview>` | Skrur av auto-pageview. |
| `<html data-matrixcore-no-track>` | Skrur av tracking-modul (auto-load). |

## Konfig-attributter på `<script>`-taggen

| Attributt | Default | Effekt |
| --- | --- | --- |
| `data-tenant` | (påkrevd) | Tenant-ID. |
| `data-front` | (påkrevd) | Front-slug. |
| `data-api` | Origin på script-src | Override admin-API origin. |
| `data-matrixcore-preload="chat,cart"` | tom | Komma-liste moduler som eager-lastes. |
| `data-matrixcore-auto-inject="false"` | true | Skru av DOM-scanner. |
| `data-matrixcore-auto-boot="false"` | true | Krever manuell `MatrixCORE.boot()`. |

Programmatisk: sett `window.MatrixCOREConfig = {...}` FØR `<script src="...matrixcore.js">`.

## Cross-modul-events

Tracking-modulen lytter automatisk og oversetter til standardiserte tracking-kinds:

| Bus-event | Tracking-kind |
| --- | --- |
| `cart:item-added` | `add_to_cart` |
| `cart:item-removed` | `remove_from_cart` |
| `checkout:start` | `begin_checkout` |
| `recommendations:rendered` | `view_promotion` |
| `recommendations:add-to-cart` | `select_promotion` |

Andre events: `matrixcore:ready`, `cart:changed`, `membership:resolved`, `membership:gate-open|gate-block`, `chat:loading|opened|closed`, `fraud:ready`.

## Content Security Policy

Bundlen bruker **ingen** `eval`, `new Function` eller inline-script. Den lazy-laster ES-modul-chunks fra samme origin som `matrixcore.js`. Minimum CSP-direktiver for tenanten:

```
script-src  'self' https://cdn.matrixcore.no;
connect-src 'self' https://api.matrixcore.no https://cdn.matrixcore.no;
img-src     'self' https://cdn.matrixcore.no data:;
style-src   'self' 'unsafe-inline';   # chat-widget bruker inline style
frame-src   https://*.vipps.no https://checkout.stripe.com;
```

`'unsafe-inline'` for `style-src` skyldes at chat-widget (`storefront-chat-widget.ts`) bruker inline style — kan strammes til `'unsafe-hashes'` når widget-koden får eksternt stilark.

## SRI / integrity

Build-pipelinen (`vite build`) genererer en hashed bundle. For å låse versjon med Subresource Integrity, kjør:

```bash
npx vite build --mode production
openssl dgst -sha384 -binary dist/matrixcore.js | openssl base64 -A
```

Bruk den i `<script integrity="sha384-..." crossorigin="anonymous">`. Bundle distribueres med immutable cache-headers; alias `v1.js` peker mot siste minor.

## Build & test

```bash
npm --prefix packages/dropin-bundle install   # ingen kjøretids-deps; vite+vitest er dev-only
npm --prefix packages/dropin-bundle run build # → dist/matrixcore.js + modules/*.js
npm --prefix packages/dropin-bundle test
```

## Demo

`artifacts/dropin-demo/index.html` viser alle moduler i bruk for kvalifisering.
