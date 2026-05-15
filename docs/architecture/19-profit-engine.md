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
