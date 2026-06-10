# Rabatt R-4: Batch + BOGO/Trapp + LTV-attribusjon

## What & Why
Når fundamentet (R-1) og paraplyen (R-3) er på plass, kan vi bygge tre høy-ROI-features: batch-generering for SMS-/influencer-kampanjer, avanserte rabatt-typer (BOGO, trapp, bundle) for AOV-løft, og LTV-attribusjon som svarer på "hvilken kode ga høyest livstidsverdi".

## Done looks like
- Admin kan generere 1000 unike koder fra en mal (`SUMMER-{6CHAR}`) på ett klikk og laste ned som CSV
- Rabatt-typer utvidet: `tiered` (10 % > 500, 15 % > 1000), `bxgy` (kjøp 2 få 1 gratis), `bundle_fixed` (3 produkter for 999 kr)
- LTV-rapport per kode: "kunder som brukte SUMMER25 har snittet kr X i 12-mnd-omsetning vs. baseline kr Y"
- Anti-misbruk: rate-limit per IP på `apply`-endepunktet, blokkering av kjent-misbruk-mønstre
- Webhook ut når kode innløses (Klaviyo/HubSpot/regnskap via eksisterende connector-registry)

## Out of scope
- A/B-testing-engine (kan komme i egen task hvis ROI-rapport viser det er verdt)
- Affiliate/partner-koder (kobling til `ads_partners` — egen task)
- Multi-currency UI-løft (kun relevant hvis Ditt Selskap går globalt)

## Steps
1. **Batch-endepunkt** — `POST /api/admin/discount-codes/batch` med body `{ template, count, naming_strategy, base_config }`. Genererer koder i én transaksjon, returnerer CSV-stream. Validerer kollisjon mot eksisterende koder før commit.
2. **Batch-UI** — Ny modal "Generer batch" i Rabatter.tsx: forhåndsvisning av første 10 koder, valg av lengde/format, total-count, last-ned-knapp.
3. **Rabatt-type `tiered`** — Schema utvidelse: `tiers: [{ minOrderValue, discountValue }]`. Pricing-helper finner høyest matchende trinn. UI: tabell-editor i RabattSkaper når type=tiered.
4. **Rabatt-type `bxgy`** — Schema: `buy_quantity`, `get_quantity`, `get_product_ids[]` (eller `same_as_bought`). Checkout-pipeline beregner billigste matchende vare som "gratis".
5. **Rabatt-type `bundle_fixed`** — Schema: `bundle_product_ids[]`, `bundle_total_ore`. Pipeline sjekker at alle produkter er i kurv før prising overstyres.
6. **LTV-rapport** — Ny side `/admin/nettbutikk/rabatt/ltv-rapport` som viser per kode: antall unike kunder, snitt-LTV 12 mnd, retensjon-rate, baseline-sammenligning. Backend-aggregasjon kjører som scheduler-job (daglig) og caches.
7. **Anti-misbruk på `apply`** — Eksisterende rate-limiter utvides til `/api/discount-codes/apply` med IP-bucket (10 forsøk per minutt). Gjentatte mislykkede forsøk fra samme IP blokkeres i 1 time.
8. **Innløsnings-webhook** — Ny event `discount_code_redeemed` på connector-buss; eksponert i admin-connector-UI så bruker kan koble Klaviyo/HubSpot til.
9. **Tester** — BOGO med edge-case (kun 1 vare i kurv), trapp som velger riktig trinn, bundle som mangler en vare, batch-kollisjon-håndtering, anti-misbruk-throttling.

## Constraints
- Batch-generering må bruke kryptografisk-sikker random (ikke `Math.random`).
- LTV-rapport må respektere personvern — aggreger, ikke vis individuelle kunder uten admin-tilgang.
- BOGO/trapp/bundle må være kompatible med stackable-matrisen fra R-3 (default: ikke stackable med hverandre).
- Webhook-payload må ekskludere PII utover ordre-id og koden selv.

## Relevant files
- `shared/schema/system.ts:1227-1262`
- `shared/schema/orders.ts`
- `server/routes/admin-discount-codes.ts`
- `server/services/checkout-pipeline.ts`
- `server/scheduler/index.ts`
- `server/connectors/`
- `client/src/pages/admin/_shell/Rabatter.tsx`
- `client/src/pages/admin/_shell/RabattSkaper.tsx`
- `client/src/pages/admin/_routes.ts`

## Dependency note
Avhenger av R-1 (datamodell, `discount_code_uses` for LTV) og R-3 (promotion-paraply, stackable-matrise). Kan starte design + skjema-utkast parallelt, men implementasjon committer etter R-3 er merget.
