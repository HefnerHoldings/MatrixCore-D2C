# Lønnsomhetsmotor (Profit Engine) — Fase 1

> Status: Fase 1 — Fundament (Task #2372). Read-only beregninger, manuell vedlikehold av kost-komponenter, frakt-rate-cards, PSP-gebyrer og prising-regler.

## Hvorfor

MatrixCORE har historisk regnet lønnsomhet via `product_economics`-raden — én abo-modell pr. produkt-slug, faste felter for COGS/frakt/platform-fee. Dette er for stivt for:

- B2B vs. B2C vs. POS (samme produkt — ulik margin)
- Egne lager vs. 3PL vs. dropship (ulike COGS/frakt-kostnader)
- Abo-syklus 1 (kampanjepris) vs. 2+ (fullpris) i samme stack
- Brand-/kategori-arvede satser uten å skrive samme rad N ganger
- Prising-regler (min margin, min pris) som skal holdes på tvers av kanaler

Lønnsomhetsmotoren er en pluggbar resolver som gir **hver SKU + scenario** sin egen kost-stack og pris-anbefaling.

## Datamodell

Fire nye tabeller i `shared/schema/profit-engine.ts`:

| Tabell | Hva |
|---|---|
| `product_cost_components` | Pluggbare kost-ledd (cogs, fulfillment, shipping, psp_fee, fixed_overhead, marketing, tax_offset, discount_provision, platform_fee). Scope: produkt / kategori / brand / tenant. Filtrert på kanal + fulfillment + cycle-index/range. Beløp som ØRE eller PROSENT. |
| `shipping_rate_cards` | Vekt- og sone-baserte frakt-priser pr. fraktselskap/tjeneste. Drivstoff-tillegg som prosent. |
| `psp_fee_schedules` | Faste + prosent-baserte PSP-gebyrer pr. provider/scheme/valuta, med min/maks. |
| `pricing_rules` | Vakter (min margin, min pris) pr. scope + kanal + fulfillment + sykel-range. `severity = warn|block`. |

I tillegg får `warehouses` en ny kolonne `fulfillment_kind` (`own_warehouse | third_party_3pl | dropship | cross_dock`) slik at scenarier kan differensieres pr. lager.

### ØRE-konvensjon

Alle øre-felter har `_ore`-suffiks og er HELE ØRE (`integer`). Prosent-felter er `numeric` der `12.5` betyr `12,5 %`. Aldri kr i DB.

## Resolver — slik vinner mest spesifikke match

`resolveCostStack(productId, scenario)` (i `server/services/profit-engine/index.ts`) henter alle aktive komponenter for tenant og scorer hver kandidat:

```
scope:        product=1000  category=500  brand=250  tenant-wide=100
channel:      exact=80      "all"=10
fulfillment:  exact=40      "all"=5
cycle:        exact=30      range-match=20  unspecified=1
```

Komponent med høyest score per `componentType` vinner. Hvis ingen `cogs`-rad matcher, faller resolveren tilbake til `products.cost_price_ore`. For abo (`channel=subscription`) faller den tilbake til `product_economics.shippingCostIntro/Recurring + cogsPerUnit + platformFeePercent` slik at eksisterende oppsett fortsetter å fungere uten manuell konfig.

`scoreComponent` filtrerer også på `effective_from/to` slik at fremtidige eller utløpte rater ikke matcher.

Frakt og PSP-fees kommer fra dedikerte tabeller når scenariet oppgir `shippingZone` eller `paymentMethod`. Begge får sin egen line i kost-stacken (`shipping_resolved` / `psp_fee_resolved`).

## API

Alle endepunkter er montert under `/api/admin/profit-engine` med `tenantScopeMiddleware` + `requireAdmin`.

### Read-only

- `GET /cost-stack?productId=…&channel=…&fulfillmentMethod=…&cycleIndex=…&shippingZone=…&pspProvider=…&pspScheme=…`
- `POST /price-suggest` — `{ productId, scenario, targetMarginPct }`
- `POST /margin-at-price` — `{ productId, scenario, priceOre }`
- `GET /subscription-preview?productId=…&cycles=12&…` — 12-mnd kost-/margin-stripe.

### CRUD

- `/cost-components` (GET/POST/PATCH/DELETE)
- `/shipping-rates` (GET/POST/DELETE)
- `/psp-fees` (GET/POST/DELETE)
- `/pricing-rules` (GET/POST/DELETE)

Alle write-endepunkter setter `tenantId` fra `req.tenantContext` om bruker ikke spesifiserer det.

## UI

Alle sider ligger i `client/src/pages/admin/_shell/` med `admin-nerve-scope`-styling, registrert under `nettbutikk`-hub i `_routes.ts`:

- `pris-kalkulator` → `PrisKalkulator` — interaktiv kalkulator (kost-stack, pris-forslag, margin-ved-pris, abo-preview)
- `pe-kost-komponenter` → `PeKostKomponenter`
- `pe-frakt` → `PeFrakt`
- `pe-psp` → `PePsp`
- `pe-regler` → `PeRegler`

## Bootstrap & backfill

`ensureProfitEngineTables()` kjøres ved oppstart (etter `ensureCdpTables()`). `backfillProfitEngineFromExisting()` seeder cogs-rader fra `products.cost_price_ore` og abo-rader (`fulfillment` + `psp_fee%`) fra `product_economics`. Idempotent — eksisterende rader røres ikke.

## Sales-Engine-shim

`server/services/sales-dashboard-service.ts` eksporterer `computeEconomicsViaProfitEngine()` som et tynt lag over `computeEconomics()`. Når `productId` oppgis, returneres `profitStackTotal` + `profitStackFellBack`-felter fra Profit-Engine i tillegg til de gamle LTV/CPA-feltene. Eksisterende `computeEconomics`-kallere er ikke endret.

## Roadmap

- **Fase 2 (separat task):** Bytt sales-engine til å konsumere `resolveCostStack` direkte for ordre-radlinjer, slik at margin pr. ordre/tilbud reflekterer kanal+fulfillment+sykel.
- **Fase 3:** Pricing-rule-håndhevelse (block) i checkout og B2B-tilbuds-generering.
- **Fase 4:** Per-segment/CDP-trait-baserte regler ("min margin 35% for nye kunder, 20% for VIP").

## Gotchas

- **`fulfillment_kind`** eksisterer på `warehouses`-tabellen via Drizzle (ikke bare ensure-script). `db:push` vil bevare den.
- **Beløp eller prosent — aldri begge.** API-en avviser `amount_ore` + `amount_pct` i samme rad.
- **Prosent-ledd avhenger av prisen.** `computePriceForMargin` itererer 3 ganger for å få konvergens når pricing-stacken inneholder pct-baserte ledd (PSP-fee / platform-fee).

---

# Fase 2 — Snapshot av faktisk margin per ordre (Task #2373)

> Status: Fase 2 — Snapshot ved fulfillment + retur, admin-rapport på `/admin/nettbutikk/lonnsomhet-rapport`.

## Hva ble lagt til

- `orders_actual_economics` (`shared/schema/profit-engine.ts`): én rad pr. ordre med snapshot av cost-stack og margin (alle øre-felter). `scenario_snapshot jsonb` lagrer `ProfitScenario` for replay/audit. PK = `order_id`. Idempotent UPSERT.
- Nye kolonner på `orders`: `marketing_acquisition_cost_ore`, `fulfillment_cost_ore`. NB: orders har INGEN `updated_at` — disse settes via direkte UPDATE uten å berøre noen updated-kolonne.
- Nye kolonner på `order_items`: `landed_cost_ore`, `fulfillment_method`, `origin_warehouse_id`. Settes pr. linje i samme snapshot-jobb.
- DDL er idempotent via `server/services/profit-engine/ensure-order-economics-tables.ts` (kjøres ved boot, etter `ensureProfitEngineTables`).

## Tre offentlige hooks

`server/services/profit-engine/order-economics.ts`:

| Funksjon | Når kjøres | Effekt |
|---|---|---|
| `attachMarketingCac(orderId)` | Best-effort ved konvertering / fulfillment | Setter `orders.marketing_acquisition_cost_ore` basert på UTM ↔ `ad_spend` (samme dag, samme platform). |
| `snapshotOrderEconomics(orderId)` | Ved status → completed (i `shipment-service` etter delivered-event) | Resolver kost-stacken pr. linje (kanal/fulfillment/cycle-index utledet fra ordren), oppsummerer COGS/inbound/fulfillment/outbound/PSP/CAC/return-reserve, beregner net revenue + contribution margin og UPSERTer i `orders_actual_economics`. Snapshotter også `landed_cost_ore` på linjene + `fulfillment_cost_ore` på ordren. |
| `recomputeOrderEconomics(orderId)` | I `return-auto-decision` ved approved/refunded | Re-attacher CAC og re-snapshotter. `return_cost_ore` reflekterer nå faktisk refundert sum. `recomputed_at` settes. |

Bakgrunnsjobb `processOrderEconomicsBackfill()` kjøres nattlig fra `runDailyTasks` (kind `order_economics_backfill` i `automation_runs`) — fanger ordre i terminal-status uten snapshot, eller hvor snapshot er > 7 dager gammelt og uten recompute.

## Utledning av scenario fra ordren

- `channel`: `subscription` hvis `subscriptionId`/`isRenewal`, `b2b` hvis `kind='b2b'` eller `priceListId`, `campaign` hvis `subscriptionCampaignId`, ellers `b2c`.
- `fulfillmentMethod`: slått opp via `warehouses.fulfillment_kind` (own_warehouse/threepl/dropship_supplier/dropship_production/cross_dock). Default `own_warehouse`.
- `cycleIndex`: 1 hvis `sourceKind='new'` og ikke renewal; 2 ved renewal (matcher cycle_index_min=2-komponenter).
- `paymentMethod` → provider/scheme: vipps→wallet, klarna/invoice→invoice, stripe/card→card.
- VAT trekkes fra brutto med `vatRateOverride` (default 25 %).

## Admin-rapport

Side: `client/src/pages/admin/_shell/LonnsomhetRapport.tsx`, registrert i `_routes.ts` som `nettbutikk → lonnsomhet-rapport`. Tabs:

1. **Produkter** — omsetning/kost/margin pr. produkt + diff vs estimat.
2. **Kanaler** — brutt på (kanal × cycle 1/2+), inkl. CAC og retur-kost.
3. **Fulfillment** — frakt + fulfillment-kost pr. metode.
4. **Margin-erosjon** — daglig estimert vs. faktisk margin (linje for å spotte erosjon).
5. **Retur-tap** — produkter med faktisk retur-kost > 0, sortert.

CSV-eksport via `GET /api/admin/profit-engine/report/export.csv?days=N&channel=&fulfillmentMethod=`. Alle endepunkter under `/api/admin/profit-engine/report/*` er tenant-scopet via `tenantScopeMiddleware`.

## Gotchas

- **Ingen `orders.updatedAt`.** Alle UPDATE-er på `orders` her setter kun de nye snapshot-kolonnene; snapshot-tilstand bor i egen tabell med `computed_at` / `recomputed_at`.
- **Idempotens.** Snapshot er PK på `order_id` med `ON CONFLICT DO UPDATE`. Backfill og webhook-replay er trygge.
- **Best-effort hooks.** Snapshot- og recompute-kallene i `shipment-service` og `return-auto-decision` er pakket i try/catch — feiler de skal det ikke ta hovedflyten med seg.
- **Outbound freight beregnes på order-nivå**, ikke pr. linje (én rate-card-resolve, ikke N).

## Fase 4 — Unified pris-resolver (Task #2375)

Fase 4 konsoliderer to parallelle prisliste-systemer (`price_lists` for Sales Engine + `b2b_price_lists` for B2B) til én sannhetskilde: `unified_price_lists` (+ `_items`, `_assignments`). Resolver-koden bor i `server/services/profit-engine/price-resolver.ts`.

### Datamodell
- `unified_price_lists`: `tenant_id`, `organization_id`, `brand_id`, `name`, `currency`, `channel` (`b2c`/`b2b`/`subscription`/`campaign`/`wholesale_cross_org`/`all`), `priority` (lavere vinner), `default_discount_pct`, `effective_from/to`, `active`, `legacy_source` (`sales_engine`/`b2b`/null) + `legacy_source_id`. Skjema speilet i `shared/schema/unified-pricing.ts`. Tabeller MÅ ligge i Drizzle (jf. #2381 destruktiv-drift-guard) — ensure i `ensureUnifiedPricingTables()` (kjøres etter `ensureProfitEngineTables` i `server/routes.ts`).
- `unified_price_list_items`: identifiseres med `product_id` (B2B-stil) ELLER `product_slug`/`sku` (Sales-Engine-stil), pluss volum-trapp (`min_quantity`), `fulfillment_method`, `cycle_index_min/max`, item-nivå `effective_from/to`.
- `unified_price_list_assignments`: knytter liste til `customer_id`, `business_account_id`, `segment_key` eller `org_number` med egen `priority`.

### Resolver-algoritme (`resolveUnifiedPrice`)
1. **Kontrakt** (`contract_pricing_agreements`) hvis `businessAccountId` gitt og tier matcher qty.
2. Hent assignments som matcher kunde / konto / org-nr / segment, joinet med listene.
3. Filtrer listene: `active`, `currency`, `tenantId`-scope, `organizationId`-scope (hvis listen er org-scopet), `brandId`-scope, `channel` (`all` eller eksakt), `effective_from/to`.
4. Sorter på (`assignment.priority` ASC, `list.priority` ASC).
5. For hver eligible liste: finn beste linje — variant-eksakt > generisk, fulfillment-match, cycle-index innenfor, `min_quantity ≤ qty`, sortert på høyeste `min_quantity`.
6. Hvis ingen linje matcher men listen har `default_discount_pct > 0` og kalleren ga `productBasePriceOre`: regn ut `base * (1 - pct/100)`.
7. Else: returnér `null` (kaller bruker produktets basis-pris).

Pricing-rules (`evaluatePricingRules` + `summarizePricingRules`) hektes på resultatet med `mustBlock`/`hasWarn`/-årsaker, så UI kan gate publisering uten ekstra API-kall.

### Feature-flag-rollout
`UNIFIED_PRICING_ENABLED=1` i env aktiverer unified-resolveren som *primær* flyt. Default OFF — alle eksisterende callsites bruker fortsatt sine legacy-resolvere. `server/services/b2b/price-resolver.ts#resolvePrice` konsulterer unified først når flagget er på, faller tilbake på legacy hvis unified returnerer `null` eller kaster. Sett flagget pr. miljø (dev → staging → prod) og verifisér med `--verify` før produksjon.

### Migrasjon
`scripts/migrate-price-lists-to-unified.ts` — idempotent kopierer eksisterende rader fra begge gamle systemene inn i unified-modellen. Rader gjenkjennes på (`legacy_source`, `legacy_source_id`) og oppdateres on-conflict. Bruk:
```
npx tsx scripts/migrate-price-lists-to-unified.ts --dry-run   # preview
npx tsx scripts/migrate-price-lists-to-unified.ts             # apply
npx tsx scripts/migrate-price-lists-to-unified.ts --verify    # rad-tall sammenligning
```
Migrasjonen er additiv — gamle tabellene rører vi ikke. De droppes i en senere task etter ≥1 ukes soak i prod der unified har vært primær uten regresjoner.

### Bundles (Task #2423)

Bundles eksisterer ikke som egne produkter i unified-modellen — `unified_price_lists_items` peker til `products.id`/slug/sku. For å gi B2B-kunder konsistent prising også på bundles på storefront aggregerer vi unified-pris pr. komponent og summerer med komponent-quantity. Implementert i `tryUnifiedStorefrontBundlePriceMinor` (`server/services/storefront/price-resolver.ts`), brukt fra `GET /api/storefront/v1/bundles`, `/checkout/drafts` og `/checkout/express-start`.

**Designvalg: aggregert komponent-pris (ikke egen bundle-linje i unified-listene).**
- Bundle-SKU er ikke en `products`-rad — en egen bundle-linje ville krevd kunstig produkt eller nytt skjema-felt.
- Komponentene har allerede sine unified-tildelinger; bundlen arver B2B-pris/kontrakt automatisk uten ekstra konfig.
- Aggregert sum garanterer at bundle aldri blir dyrere enn enkelt-kjøp av komponentene.

Krever at ALLE komponenter har unified-treff (alt-eller-intet). Manglende treff på én komponent ⇒ fallback til legacy `computeBundleOverridePriceMinor` (no-op shim) → discount-evaluator → `bundles.priceOre`. Anonyme besøkende (ingen `customerId`/`orgNumber`) hopper over unified-aggregat — som for standalone-produkter.

### Defererte steg (utenfor #2375)
- **Steg 6 (unified admin-UI)**: én side som dekker både B2C/B2B-prislister. Eksisterende `Prislister.tsx` (1226 linjer) + `b2b/Prislister.tsx` beholdes inntil videre. Krever eget design-pass.
- **Steg 8 (drop legacy-tabeller)**: `price_lists`, `price_list_items`, `price_list_assignments`, `b2b_price_lists`, `b2b_price_list_items`, `b2b_customer_price_list_assignments` droppes når unified har kjørt som primær i ≥1 uke uten regresjoner. Krever `ALLOW_DESTRUCTIVE_DB_PUSH=1`.
