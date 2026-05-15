# Lønnsomhetsmotor — Fase 3 (LTV, kampanje-tak, B2B-tilbud-bygger)

Task #2374. Bygger på Fase 1 (`19-profit-engine.md` — kost-stack, pris-
kalkulator, pricing-rules) og Fase 2 (snapshot av faktisk margin per ordre i
`orders_actual_economics`).

## 1. LTV-segmenter

### Datamodell

- **`ltv_segments`** — én rad pr. (`tenant_id`, `segment_key`). Lagrer
  observerte tall: `cohort_size`, `avg_orders_per_lifetime`,
  `avg_order_value_ore`, `observed_retention_months`, `churn_rate`,
  `confidence` (0–1, skalerer med kohort-størrelse, kapt på 1.0 ved n=200).
- **`product_segment_overrides`** — admin kan tvinge et produkt inn i et
  spesifikt segment (overstyrer `resolveSegmentForProduct`).

### Segment-nøkler

`b2c-active`, `b2c-churned`, `b2b-vip`, `b2b-standard`,
`subscription-cycle1`, `subscription-cycle3plus`. Klassifisering skjer i
`classifyOrderSegment()` ut fra `isB2b`, `isSubscription`, `cycleNumber` og
`hasRecentActivity`.

### Nattlig recompute

`recomputeLtvSegments(tenantId?)` kjøres fra
`server/scheduler/index.ts > runDailyTasks()` via `Promise.allSettled`. Kan
også trigges manuelt fra `/admin/nettbutikk/ltv-segmenter` (POST
`/api/admin/profit-engine/ltv-segments/recompute`).

## 2. LTV-justert CAC

`computeLtvAdjustedCac(productId, segmentKey, scenario, targetMarginPct)`
returnerer:

```
{
  segmentKey, ltvOre, avgOrdersPerLifetime, avgOrderValueOre,
  totalCogsOre, maxAllowedCacOre, confidence,
  status: "ok" | "no_data" | "low_confidence"
}
```

`maxAllowedCacOre = ltvOre - totalCogsOre - (ltvOre * targetMarginPct/100)`.
Status `no_data` (kohort < 5) eller `low_confidence` (< 0.5) skal vises som
gul/rød i UI — admin må velge bevisst om de stoler på tallet.

UI: nytt **LTV-panel** under hovedoppslaget i Pris-kalkulatoren
(`PrisKalkulator.tsx`).

## 3. Kampanje-publisering — pricing-rules-gate

`evaluatePricingRulesForCreative(creativeId)` (i
`server/services/profit-engine/pricing-rules.ts`) kjøres FØR upload i alle
publishers:

- `meta-publisher.ts`
- `google-publisher.ts`
- `tiktok-publisher.ts` (Task #2378 hadde allerede gate)

`product_id` resolves fra `ad_creatives.generation_context->>'productId'`
eller via `landing_page_url ILIKE '%slug%'`-join mot `products.slug`. Mangler
produkt ⇒ ingen gate (publish fortsetter — ad_creatives har ikke alltid en
produkt-binding).

Gate: `summarizePricingRules(evaluations).mustBlock === true` ⇒ throw, status
i `ad_publish_history` settes til `failed` med feilmelding som inneholder
brutt regel.

`validateCampaignDiscount(adCreativeId)` returnerer det samme verdiktet
isolert (uten å publisere), brukes av admin-UI for forhåndsvisning.

## 4. Abo-pris-validering

`validateSubscriptionPrice(productId, priceOre, segmentKey?)` sjekker at
livsløp-margin > 0 gitt observert antall sykler i segmentet. Returnerer
`{ ok, marginOre, marginPct, lifetimeRevenueOre, lifetimeCostOre, reason? }`.

Brukes av `POST /api/admin/profit-engine/validate-subscription` — admin-UI
kan kalle den før de oppretter en ny abo-plan eller justerer pris.

## 5. B2B-tilbud-bygger (UI)

`B2B.tsx > TilbudPanel` er omskrevet fra read-only liste til en interaktiv
bygger:

- Velg produkt + antall ⇒ kalkulerer kost/margin via
  `/api/admin/profit-engine/margin-at-price`.
- Live margin pr. linje + totalsum.
- **Rød ramme** når `mustBlock` (severity=block-regel violated).
- **Gul ramme** når `hasWarn` (advarsel).
- **Foreslå pris**-knapp ⇒ kaller `/price-suggest` med 35 % mål-margin og
  setter den prisen.
- **Volum-trapp**-knapp genererer trapp på (1, 10, 50, 100, 500) stk med
  fallende mål-margin.
- Banner "minst én linje bryter en pricing-regel" når noen linje har
  `mustBlock`. Faktisk lagring av tilbud blokkeres på server-laget av
  pricing-rules-summary i `b2b/price-resolver.ts`.

## 6. B2B price-resolver

`server/services/b2b/price-resolver.ts > resolvePriceForCustomer()` returnerer
nå `pricingRules: { mustBlock, hasWarn, blockReasons, warnReasons }` på
ResolvedPrice. Begge kode-baner (kontrakt + price_list) kjører
`attachPricingRules`. `mustBlock=true` skal gate kvote-/ordre-lagring i
kallere som ikke eksplisitt overstyrer.

## 7. Marketing-flow-kondisjon

`ConditionOp.product_margin_below(percent)` i
`workflow-engine/engine.ts` evaluerer via `evalConditionAsync` (lazy import
av `profit-engine.computeMarginAtPrice`). Returnerer `true` når
beregnet margin er under terskelen — typisk bruk: stopp abandoned-cart-
recovery hvis produktet allerede er ulønnsomt.

`evalConditionAsync` er ny — gamle sync-kall i `engine.ts` (linje 252, 268)
fortsetter å bruke `evalCondition`. Kondisjoner som krever async (denne) går
gjennom den nye stien.

## 8. API-endepunkter

`server/routes/admin-profit-engine.ts`:

- `POST /api/admin/profit-engine/ltv-adjusted-cac`
- `POST /api/admin/profit-engine/validate-subscription`
- `POST /api/admin/profit-engine/validate-campaign`
- `GET /api/admin/profit-engine/ltv-segments`
- `POST /api/admin/profit-engine/ltv-segments/recompute`
- `POST /api/admin/profit-engine/product-segment-overrides`
- `DELETE /api/admin/profit-engine/product-segment-overrides/:productId`

## 9. Tester

- `server/services/profit-engine/ltv.test.ts` — pure-helpers
  (`classifyOrderSegment`, `aggregateCohort`) + `summarizePricingRules`.
  Kjør: `npx tsx --test server/services/profit-engine/ltv.test.ts`.

## 10. Gotchas

- LTV-tall er observerte (historisk), ikke prognose. Ved `cohort_size < 5`
  returneres `status: no_data` og UI skal ikke bruke tallet til å låse
  beslutninger.
- `ad_creatives` har ikke `discount_percent`/`discount_price_ore` —
  `validateCampaignDiscount` resolver produkt via `generation_context.productId`
  eller landing-page-slug-join. Mangler produkt ⇒ ingen gate.
- `evalConditionAsync` brukes kun for nye async-kondisjoner. Eksisterende
  sync-kondisjoner i `engine.ts` (linje 252/268) fortsetter uendret.
- `recomputeLtvSegments` kjøres som del av `runDailyTasks` med
  `Promise.allSettled` — feil i recompute krasjer ikke andre nattlige
  jobber.
