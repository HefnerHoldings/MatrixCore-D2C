# Dokumentasjonsplan for nye sider

Hva en ny side (nettbutikk, blogg, landingsside) må levere for å kunne kobles på MatrixCORE — og hva MatrixCORE gjør med filene når de lastes opp.

---

## 1. Mappestruktur i siden sitt repo

Hver ny side er et eget Replit-prosjekt (eller mappe under `artifacts/`). Følgende struktur gjør oppkoblingen automatisk.

```
<min-side>/
├── matrixcore.json              ← manifest (sannhetskilde for koblingen)
├── README.md                    ← oversikt + run/build/deploy
├── brand/
│   ├── tokens.json              ← farger, font, spacing
│   ├── logo.svg
│   └── favicon.ico
├── public/                      ← statiske filer
├── src/                         ← kildekode
├── routes.json                  ← rute-kart (path → handler/page)
├── env.example                  ← påkrevde env-vars (uten verdier)
├── tracking.json                ← consent + pixel-config
└── dist/                        ← build-output (committes ikke)
```

---

## 2. `matrixcore.json` — manifestet (kritisk)

Dette er filen MatrixCORE leser når du laster opp siden. Den bestemmer hva som registreres i admin.

```json
{
  "schemaVersion": "1",
  "slug": "min-nye-butikk",
  "displayName": "Min nye butikk",
  "type": "storefront",
  "domain": "minnyebutikk.no",
  "hostAliases": ["www.minnyebutikk.no"],
  "apiContract": "storefront-v1",
  "capabilities": {
    "checkout": true,
    "subscriptions": true,
    "blog": false,
    "reviews": true,
    "loyalty": false
  },
  "featureFlags": {
    "abandoned-cart": true,
    "fraud-firewall": true,
    "tracking-firewall": true
  },
  "brand": {
    "tokensPath": "brand/tokens.json",
    "logoPath": "brand/logo.svg"
  },
  "build": {
    "command": "npm run build",
    "outputDir": "dist",
    "node": ">=20"
  },
  "runtime": {
    "publicEnv": ["STOREFRONT_PUBLIC_URL"],
    "secretEnv": []
  },
  "webhooks": {
    "incoming": [],
    "outgoing": ["order.created", "order.failed", "subscription.renewed"]
  }
}
```

**Felter forklart:**
- `type` — preset som forhåndsutfyller `capabilities`. Mulige verdier: `landing_single`, `landing_multi`, `webshop`, `website`, `blog_only`, `woocommerce_legacy`, `tracking_only`. Se `docs/sidetyper-og-checkout-mekanikk.md` for hva hver preset slår på.
- `apiContract` — versjon av `/api/storefront/v1` siden er bygget mot
- `capabilities` — hva siden faktisk bruker (skrur av ubrukte admin-overflater)
- `featureFlags` — hva som skal være på/av i `front_feature_flags`
- `webhooks.outgoing` — events siden vil sende til admin

---

## 3. `brand/tokens.json` — designsystem

Lastes opp til admins brandbook og brukes til å rendre konsistente e-poster, fakturaer og ad-creatives på vegne av siden.

```json
{
  "colors": {
    "primary": "#d4af37",
    "primaryInk": "#1a1a1a",
    "accent": "#8b1e3f",
    "background": "#ffffff",
    "surface": "#fafaf7"
  },
  "typography": {
    "heading": "Inter",
    "body": "Inter",
    "mono": "JetBrains Mono"
  },
  "radii": { "sm": 4, "md": 8, "lg": 16 },
  "voice": "Luksuriøs, presis, enkel norsk"
}
```

---

## 4. `routes.json` — rute-kart

Sier til MatrixCORE hvilke URLer siden eier, slik at SEO Radar, sitemap-generering og 301-redirects vet hva som finnes.

```json
{
  "routes": [
    { "path": "/", "type": "page", "title": "Hjem" },
    { "path": "/produkt/:slug", "type": "product" },
    { "path": "/checkout", "type": "checkout" },
    { "path": "/min-side", "type": "account" },
    { "path": "/blogg/:slug", "type": "article" }
  ],
  "sitemap": true,
  "robots": "default"
}
```

---

## 5. `env.example` — kontrakten for env-vars

Aldri ekte verdier — bare nøklene siden trenger. MatrixCORE bruker denne til å spørre brukeren om de manglende secrets ved opplasting.

```bash
# Påkrevd
STOREFRONT_PUBLIC_URL=
STOREFRONT_ADMIN_BASE_URL=

# Valgfritt
ANALYTICS_ID=
SENTRY_DSN=
```

---

## 6. `tracking.json` — consent + pixels

```json
{
  "consentMode": "gdpr-strict",
  "providers": {
    "ga4": { "measurementId": "from-env:GA4_MEASUREMENT_ID" },
    "metaCapi": { "pixelId": "from-env:META_PIXEL_ID" },
    "tiktokCapi": false
  },
  "events": ["page_view", "add_to_cart", "purchase"]
}
```

---

## 7. `README.md` — minimumsinnhold

```markdown
# <Sidens navn>

Type: storefront | blog | landing
Domene: minnyebutikk.no
API-kontrakt: storefront-v1

## Run
npm run dev

## Build
npm run build → dist/

## Deploy
Last opp i MatrixCORE → Koblinger → Sites → "Last opp ny side".
matrixcore.json leses automatisk.

## Avhengigheter
- Node >=20
- /api/storefront/v1 (admin)

## Health-endpoints
GET /healthz   → 200 OK
GET /version   → { "version": "1.2.3", "commit": "..." }
```

---

## 8. Hva MatrixCORE gjør ved opplasting

Når du klikker "Last opp ny side" i Koblinger-huben og peker på en mappe eller et zip-arkiv, kjører admin denne pipelinen:

1. **Les `matrixcore.json`** — valider mot Zod-schema. Avvis hvis manifest mangler eller `slug` allerede finnes.
2. **Opprett `fronts`-rad** — fyller `slug`, `display_name`, `domain`, `host_aliases`, `type`, `api_contract`.
3. **Skriv `front_feature_flags`** — én rad pr flag fra `featureFlags`.
4. **Importer brand-tokens** — `brand/tokens.json` lagres i `front_brand_tokens`. Logo + favicon kopieres til mediebibliotek (`media_assets`) og knyttes til fronten.
5. **Registrer ruter** — `routes.json` skriver til `front_routes` for SEO Radar og sitemap-generator.
6. **Be om secrets** — `env.example`-nøkler som ikke finnes, vises i en dialog. Brukeren limer inn verdier; MatrixCORE skriver til Replit secrets med riktig prefix per front.
7. **Konfigurer tracking** — `tracking.json` lagres i `front_tracking_config` og knyttes til consent-engine.
8. **Bygg + deploy storefront** — kjører `build.command`, kopierer `dist/` til `dist/<slug>/`, restarter storefront-prosessen med `STOREFRONT_DIST_DIR=./dist/<slug>` + `STOREFRONT_FRONT_SLUG=<slug>`.
9. **Legg origin i CORS-allowlist** — `STOREFRONT_ALLOWED_ORIGINS` får ny verdi, admin restartes.
10. **Røyktest** — admin kaller `/api/storefront/v1/{capabilities,theme,products}` og `/healthz` på siden. Viser grønt/rødt resultat.
11. **Audit-logg** — hele opplastingen skrives til `connector_audit_log` med diff av endringene.

Hvis noen steg feiler, rulles transaksjonen tilbake (DB-rader slettes, dist-bundle ryddes, secrets beholdes).

---

## 9. Sjekkliste før opplasting

- [ ] `matrixcore.json` validerer (kjør `npx matrixcore validate` lokalt)
- [ ] `brand/tokens.json` har minst `colors.primary` og en font
- [ ] `routes.json` matcher faktisk navigasjon
- [ ] `env.example` lister alle påkrevde nøkler uten verdier
- [ ] `tracking.json` reflekterer reell consent-modus
- [ ] `README.md` har run/build/deploy + healthz-eksempel
- [ ] Build-kommandoen produserer `dist/` lokalt uten feil
- [ ] `/healthz` og `/version` svarer 200 i dev

---

## 10. Pr sidetype — minste manifest

| Type | Påkrevd i `matrixcore.json` | Ekstra filer |
|---|---|---|
| `webshop` | `apiContract`, `capabilities.cart`, `capabilities.checkout_full`, `webhooks.outgoing` | `routes.json`, `tracking.json` |
| `landing_single` | `capabilities.product_form_order: true`, ett produkt-id | `routes.json` (1 rute), `tracking.json` |
| `landing_multi` | `capabilities.product_form_order: true`, liste av produkt-ids | `routes.json`, `tracking.json` |
| `website` | minst `capabilities.pages` | `routes.json` (mange sider) |
| `blog_only` | `capabilities.blog: true`, `capabilities.pages: true` | `routes.json` (artikkel-mønster) |
| `woocommerce_legacy` | `runtime.secretEnv` med Woo-nøkler | `woocommerce.json` med base-URL |
| `tracking_only` | `type`, `tracking.json` | ingen build/deploy |

---

## Anbefalt neste steg

1. Implementer Zod-schema for `matrixcore.json` i `shared/contracts/site-manifest-v1.ts`.
2. Bygg "Last opp ny side"-wizarden i Koblinger-huben (10-stegs pipeline over).
3. Lag CLI `npx matrixcore validate` slik at sider kan validere lokalt før opplasting.
4. Skriv mal-repo `templates/storefront-starter/` som inneholder alle filene over forhåndsutfylt.
