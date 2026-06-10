# Recommendation engine + Unified Profile API (G + H)

## What & Why
Søk er solid (Typesense + did-you-mean + analytics). Anbefalinger og CDP-eksponering er fortsatt tidlig. To gap som henger sammen — anbefalinger trenger profil-signaler, og tredjeparts-apper trenger Unified Profile API for å bygge personalisering ovenpå.

## Done looks like
- "Kjøpt sammen" på produktside (co-purchase basert på ordre-historikk)
- "Personlig for deg" på forside og /min-side (basert på vekt av RFM, segment, kategori-affinitet)
- A/B-rammeverk: tenant kan kjøre to anbefalings-strategier mot hverandre, måle CR
- Merchandising-regler: "boost denne kategorien", "bury denne SKU" — overstyrer algoritme
- Unified Profile API: ett endepunkt `/api/v1/profiles/{customer_id}` returnerer identity, segmenter, RFM, samtykker, siste atferd, predikerte verdier
- Profil-API krever OAuth-scope `profile:read`, granuleres
- Churn-prediksjon: ML-modell som gir score 0-100 pr. kunde, brukes i segmenter og varsler

## Out of scope
- Real-time bandit-algoritmer (kommer senere)
- Cross-tenant collaborative filtering (data-isolasjon)

## Steps
1. **Co-purchase-jobb** — Nattlig jobb som beregner produkt-par-frekvens fra ordre-historikk, lagrer i `product_copurchase`-tabell.
2. **Personlig-feed-tjeneste** — Vektet kombinasjon av RFM, kategori-affinitet, siste viste produkter, segment-tilhørighet. Cache pr. kunde med kort TTL.
3. **A/B-rammeverk** — Tenant kan opprette eksperimenter med to varianter, sticky pr. session, måler konvertering.
4. **Merchandising-regel-editor** — UI for å boost/bury, regler lagres i `merchandising_rules`, evalueres i pipeline.
5. **Unified Profile API** — Endepunkt i `server/api-public/` som samler data fra CDP, RFM, predictive, samtykker. Bruker OAuth-scopes.
6. **Churn-ML** — Trening på historiske data (Python eller TensorFlow.js), scoring-jobb skriver til `customer_predictions`.
7. **Storefront-integrasjon** — Anbefalings-blokker i template + drop-in-modul i A4 så eksterne sider får samme.

## Relevant files
- `server/services/search/`
- `server/services/cdp/`
- `server/api-public/`
- `shared/schema/`
- `artifacts/storefront-template/`
