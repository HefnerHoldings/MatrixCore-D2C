# Lønnsomhetsmotor Fase 3 — LTV, kampanje-tak og B2B-tilbud-bygger

## What & Why
Med fase 1 (estimat) og fase 2 (faktisk) på plass kan vi automatisere beslutninger: håndheve maks-rabatt, bruke observert LTV i stedet for statisk antakelse, og gi selgerne live margin per linje når de bygger B2B-tilbud. Dette gjør at vi slutter å selge i tap uten å vite det, og at abo-priser kan settes mot faktisk LTV per segment.

## Done looks like
- Observert LTV beregnes per segment (B2C-aktiv, B2B-VIP, B2C-churned, abo-måned-3+, …) fra `customer_history`/ordre-data og lagres i `ltv_segments`. Recomputes nattlig.
- Pris-kalkulatoren (Fase 1) får et LTV-panel: "Forventet LTV: 1 240 kr — du kan bruke opptil 620 kr på CAC ved 50 % målmargin". Per abo-syklus.
- Når en kampanje opprettes / publiseres til Meta/Google/TikTok, kjøres `pricing_rules` som **block** der det er satt. Rabatten valideres mot floor-pris per produkt × kanal × fulfillment-metode. UI viser: "Denne rabatten gir negativ margin på 3 av 12 produkter — ekskluder eller juster".
- B2B-tilbud-bygger (`B2B.tsx`) viser live margin per linje, rød ramme om linja bryter `pricing_rules.min_margin_pct`, "Foreslå pris for X % margin"-knapp, og volum-trapp-generator ("for ordre over 100 stk kan vi tilby Y kr").
- B2B price-resolver (`server/services/b2b/price-resolver.ts`) konsulterer `evaluatePricingRules` og logger varsel når kontrakt-pris under floor.
- Abo-pris valideres mot LTV + churn — admin får varsel hvis abo-pris × forventet syklus-antall < CAC + COGS-sum.
- Marketing flow-bygger får ny condition-type "produkt-margin under X %" som kan trigge pause/varsel.

## Out of scope
- Sammenslåing av Sales Engine + B2B-prislister (Fase 4)
- Auto-justering av annonse-bud basert på LTV (vurderes senere)

## Datamodell
- Ny tabell `ltv_segments`:
  - `id`, `tenant_id`, `segment_key` (text, f.eks. `b2c-active`, `b2b-vip`, `subscription-cycle3plus`)
  - `avg_orders_per_lifetime` numeric, `avg_order_value_ore` int
  - `observed_retention_months` numeric, `churn_rate` numeric
  - `cohort_size` int, `confidence` numeric (0–1)
  - `computed_at`
- Indeks på (tenant_id, segment_key, computed_at).
- Ev. join-tabell `product_segment_overrides` hvis et produkt skal mappes til et annet LTV-segment enn default — `product_id`, `tenant_id`, `segment_key`.

## ProfitEngine-utvidelser
- `recomputeLtvSegments(tenantId)` — nattlig job som leser `customer_history` + ordre-historikk, beregner cohort-LTV pr. segment med rolling 6 mnd-vindu, oppdaterer `ltv_segments`.
- `computeLtvAdjustedCac(productId, segment, channel, cycleIndex?)` — returnerer `{ ltvOre, maxAllowedCacOre, currentCacOre, status }`.
- `evaluatePricingRules(...)` får `severity`-håndhevelse: `block` returnerer `mustBlock=true` slik at kampanje-publisering og B2B-quote-lagring kan stoppe.
- `validateCampaignDiscount(campaignId)` — kjøres ved publisering: returnerer per-produkt-status (ok / warn / block).
- `validateSubscriptionPrice(productId, priceOre, segment)` — sjekker abo-pris × forventet syklus-antall mot CAC + COGS.

## Integrasjoner
- **B2B price-resolver**: legg til `evaluatePricingRules`-call etter pris-resolusjon, returner varsel/blokkering.
- **B2B-tilbud-bygger UI**: per-linje-margin via API, rød ramme + "foreslå pris"-knapp.
- **Kampanje-publisering**: før Meta/Google/TikTok-publisering kall `validateCampaignDiscount`. Block-rules stopper publisering med tydelig feilmelding.
- **Marketing flow-bygger**: ny condition `product_margin_below(percent)`.
- **Subscription pricing-tjeneste**: kall `validateSubscriptionPrice` ved opprettelse/endring.

## API-endepunkter
- `GET /api/admin/profit-engine/ltv?segment=&productId=` → `{ ltvOre, maxAllowedCacOre, currentCacOre, status, confidence }`
- `POST /api/admin/profit-engine/validate-campaign` body `{ campaignId }` → per-produkt-resultat
- `POST /api/admin/profit-engine/validate-subscription` body `{ productId, priceOre, segment }` → ok/warn/block + årsak
- `GET /api/admin/profit-engine/ltv-segments` (CRUD lese/justere overrides)

## UI
- LTV-panel i pris-kalkulatoren (Fase 1-side, utvides her).
- Kampanje-builder: validerings-banner med per-produkt-status og "ekskluder ulønnsomme"-knapp.
- B2B-tilbud-bygger: live margin-kolonne, rød ramme, "foreslå pris"-knapp, volum-trapp-generator.
- LTV-segmenter-side `/admin/profit-engine/ltv-segments` med tabell og override-redigering.

## Steps
1. **LTV-schema + recompute-job** — Opprett `ltv_segments` (+ ev. `product_segment_overrides`). Implementer `recomputeLtvSegments` med rolling 6 mnd cohort-analyse fra `customer_history`. Nattlig scheduler.
2. **`computeLtvAdjustedCac`** — Implementer med segment-lookup og fall-back til tenant-default. Tester for ulike segment-konfigurasjoner og abo-syklus.
3. **Pricing-rules-håndhevelse** — Oppgrader `evaluatePricingRules` til å returnere `mustBlock`. `validateCampaignDiscount` og `validateSubscriptionPrice` ovenpå. Tester for warn vs block.
4. **B2B price-resolver-integrasjon** — Hekt `evaluatePricingRules` i `server/services/b2b/price-resolver.ts` og logg varsel via `recordCrossOrgAccessForRequest` hvis cross-org. Eksisterende oppførsel uendret når ingen rules matcher.
5. **B2B-tilbud-bygger-UI** — Utvid B2B-quote-bygger med live margin per linje, rød ramme, "foreslå pris"-knapp, volum-trapp-generator. TanStack Query mot endepunktene.
6. **Kampanje-publisering-validering** — Hekt `validateCampaignDiscount` i kampanje-publiserings-flyten (Meta/Google/TikTok). Block-feil stopper publisering med tydelig melding. UI viser "ekskluder ulønnsomme"-knapp.
7. **Marketing flow condition** — Ny condition-type i flow-byggeren: `product_margin_below(percent)` som kan brukes til pause/varsel.
8. **Subscription pricing-validering** — Hekt `validateSubscriptionPrice` i `server/services/subscription-pricing.ts` ved opprettelse/endring av abo-pris. Varsel i admin-UI.
9. **Pris-kalkulator LTV-panel** — Utvid Fase 1-siden med LTV-panel som viser segment, forventet LTV, max tillatt CAC, faktisk CAC siste 30 d, og status-badge.
10. **Tester** — Integrasjonstester for kampanje-validering (block stopper publisering), B2B-resolver (varsel når under floor), subscription-validering (varsel når abo × syklus < CAC + COGS), LTV-recompute (cohort-analyse gir riktig LTV).
11. **Dokumentasjon** — Oppdater `docs/architecture/19-profit-engine.md` med LTV-segmenter, håndhevelses-flyt, og hvordan kampanje/B2B/abo-flyter integrerer. `replit.md` Pointers + gotcha om `severity=block` som stopper publisering.

## Relevant files
- `server/services/profit-engine/` (Fase 1)
- `server/services/b2b/price-resolver.ts`
- `server/services/subscription-pricing.ts`
- `server/services/sales-dashboard-service.ts`
- `server/scheduler/index.ts`
- `client/src/pages/admin/_shell/B2B.tsx`
- `client/src/pages/admin/_shell/PrisKalkulator.tsx` (Fase 1)
- `replit.md`
