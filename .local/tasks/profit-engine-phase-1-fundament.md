# Lønnsomhetsmotor Fase 1 — Fundament

## What & Why
Etabler kjernen i Lønnsomhetsmotoren: en sentral tjeneste som vet hva alle ledd i kost-stacken koster per produkt — og kan svare differensiert per **kanal** (B2C, B2B, abo, kampanje), per **fulfillment-metode** (eget lager, 3PL, dropship fra produksjon/leverandør, cross-dock), og per **abo-syklus** (første sending, andre, normal recurring, lojalitets-rebate etter N). I dag regnes margin ad-hoc i `sales-dashboard-service.ts` med flate antakelser; vi mangler en sentral cost stack med disse dimensjonene, så pris- og kampanje-beslutninger tas på magefølelse.

Fase 1 leverer schema, motor-kjernen (read-only) og admin pris-kalkulator. Fase 2 (faktiske tall), Fase 3 (LTV + automatikk) og Fase 4 (konsolidering) er separate tasks som bygger på dette.

## Done looks like
- Admin kan åpne `/admin/pris-kalkulator`, velge et produkt og se en vannfall-visning av alle kost-ledd (COGS, frakt inn, lager, fulfillment, frakt ut, PSP, retur-reserve) som **endrer seg** når man bytter scenario-kolonne (B2C / B2B / Abo cyclus 1 / Abo cyclus 2+ / Kampanje) eller fulfillment-metode (eget lager / 3PL / dropship fra produksjon).
- Per kost-komponent vises hvor tallet kommer fra (manuell, PO-veid snitt, rate-card, schedule).
- Slider for "Ønsket margin" foreslår pris ut; slider for "Pris ut" viser margin og hvilke pricing-rules som ev. brytes.
- B2B-resolveren og Sales Engine sin tilbud-bygger har et endpoint de kan kalle for å hente pris-forslag og floor-pris (men håndhevelse av pricing-rules kommer i Fase 3 — her bare retur av varsler).
- Eksisterende `product_economics`-felter (cogs_per_unit, shipping_cost_intro/recurring) leses av motoren via en kompatibilitets-shim slik at ingenting i abo-kalkylen brekker; nye komponenter overstyrer når de finnes.

## Out of scope
- Snapshot av faktisk margin på `orders` (Fase 2)
- Lønnsomhets-rapport-side (Fase 2)
- LTV-segmenter og kampanje-tak-håndhevelse (Fase 3)
- Sammenslåing av Sales Engine `price_lists` med B2B-prislister (Fase 4)
- Auto-import av rate-cards fra PostNord/Bring (manuelt vedlikehold i Fase 1; auto-import vurderes senere)

## Datamodell

### Nye tabeller (i `shared/schema/profit-engine.ts`)

**`product_cost_components`** — fleksible kost-ledd per produkt med dimensjons-filter:
- `id`, `tenant_id`, `product_id` (eller `category_id` / `brand_id` for arv)
- `component_type`: `cogs` | `inbound_freight` | `storage` | `fulfillment` | `return_reserve` | `overhead_allocation` | `psp_fee` | `marketing_cac`
- `channel`: `b2c` | `b2b` | `subscription` | `campaign` | `wholesale_cross_org` | `all` (NULL behandles som `all`)
- `fulfillment_method`: `own_warehouse` | `threepl` | `dropship_production` | `dropship_supplier` | `cross_dock` | `all`
- `cycle_index`: int NULL — `1` = første abo-sending, `2` = andre, …; positiv N matcher den N-te; `NULL` = enhver syklus eller ikke abo
- `cycle_index_min` / `cycle_index_max`: int NULL — for områder ("syklus 3 og senere")
- `amount_ore`: int NULL (fast øre-beløp per enhet)
- `amount_pct`: numeric NULL (prosent av salgspris — XOR med amount_ore)
- `source`: `manual` | `po_avg` | `computed` | `rate_card` | `psp_schedule`
- `effective_from`, `effective_to`: date NULL (historikk)
- `notes`: text NULL
- Indekser på `(tenant_id, product_id, component_type, channel, fulfillment_method)` og en partial unique på (product, component_type, channel, fulfillment_method, cycle_index, effective_from) hvor effective_to IS NULL.

**`shipping_rate_cards`** — variabel frakt, nå med opprinnelse:
- `id`, `tenant_id`, `carrier`, `service_code`
- `origin_warehouse_id` varchar NULL (FK warehouses) — hvor pakken sendes FRA
- `origin_country` text NULL (for dropship-fra-produksjon: "CN", "PL", "NO")
- `destination_zone` text — Bring/PostNord-soner eller egendefinert
- `weight_min_grams`, `weight_max_grams`
- `base_cost_ore`, `per_kg_ore`, `fuel_surcharge_pct`
- `effective_from`, `effective_to`
- Resolusjon: best-match på (origin, carrier, service, vekt, sone).

**`psp_fee_schedules`** — gebyr per provider × scheme:
- `id`, `tenant_id`, `provider` (stripe | vipps | klarna | invoice | adyen), `scheme` (card | mobilepay | bnpl | invoice | swish)
- `fixed_fee_ore`, `percent_fee` (numeric)
- `min_fee_ore` NULL, `max_fee_ore` NULL
- `currency` (default NOK), `effective_from`, `effective_to`
- Resolusjon: aktiv schedule for (tenant, provider, scheme, valuta) på betalings-tidspunktet.

**`pricing_rules`** — guardrails (lagres nå, håndheves Fase 3):
- `id`, `tenant_id`, `scope` (product | category | brand | tenant), `scope_id`
- `channel`, `fulfillment_method`, `cycle_index_min`, `cycle_index_max` (samme dimensjoner som components)
- `min_margin_pct`, `min_price_ore`, `max_discount_pct`
- `severity`: `warn` | `block` (Fase 1: bare returneres som varsel; Fase 3 håndhever `block`)
- `active`, `created_by`, `effective_from`, `effective_to`

### Endringer på eksisterende tabeller
- Ingen destruktive endringer i Fase 1. `product_economics` beholdes intakt og leses som fall-back.
- Ny kolonne `warehouses.fulfillment_kind` text default `own_warehouse` (verdier: `own_warehouse` | `threepl` | `dropship_production` | `dropship_supplier` | `cross_dock`) — gjør at motoren kan slå opp metoden ut fra hvilket lager produktet sendes fra. Tilføyes idempotent via `ensureMultiTenantColumns`-pattern.

## ProfitEngine-tjeneste (`server/services/profit-engine/`)

Kjerne-API i Fase 1:

- `resolveCostStack(productId, scenario)` — `scenario = { channel, fulfillmentMethod, cycleIndex?, quantity?, paymentMethod?, shippingZone?, originWarehouseId?, segment? }`. Returnerer `CostStack` med alle komponenter (typed list med `source` per linje), totalsum og hva som ble brukt som fallback. Resolusjon for hver komponent: mest spesifikke match vinner — `(product + channel + method + cycle)` > `(product + channel + method)` > `(product + channel)` > `(product)` > arvet fra category/brand > `product_economics`-shim.
- `resolveShipping(scenario)` — slår opp `shipping_rate_cards` basert på `originWarehouseId` (eller `originCountry` ved dropship), vekt fra `products.weight_grams`, sone, og returnerer øre-beløp + hvilken rate-card-rad ble valgt.
- `resolvePspFee(amountOre, paymentMethod)` — slår opp aktiv `psp_fee_schedules`-rad og regner `fixed + amount * percent`, klampet av min/max.
- `computePriceForMargin(productId, scenario, targetMarginPct)` — returnerer `{ recommendedPriceOre, costStack, brokenRules: [] }`.
- `computeMarginAtPrice(productId, scenario, priceOre)` — returnerer `{ marginOre, marginPct, brokenRules: [] }`.
- `previewSubscriptionLifecycle(productId, scenario, cycles)` — for et abo: returnerer per-syklus cost stack og pris (1, 2, …, N) slik at UI kan vise "første sending vs etterfølgende" tydelig.

Pricing-rules-evaluering: implementer `evaluatePricingRules(productId, scenario, priceOre)` som returnerer matchede regler + om de er overtrådt. Brukes i Fase 1 kun til varsler i UI; håndhevelse skjer i Fase 3.

## API-endepunkter (`server/routes/admin-profit-engine.ts`)
- `GET /api/admin/profit-engine/cost-stack?productId&channel&fulfillmentMethod&cycleIndex&...` → `CostStack`
- `POST /api/admin/profit-engine/price-suggest` body `{ productId, scenario, targetMarginPct }` → `{ recommendedPriceOre, costStack, warnings }`
- `POST /api/admin/profit-engine/margin-at-price` body `{ productId, scenario, priceOre }` → `{ marginOre, marginPct, warnings }`
- `GET /api/admin/profit-engine/subscription-preview?productId&cycles=12&...` → array per syklus
- CRUD for `product_cost_components`, `shipping_rate_cards`, `psp_fee_schedules`, `pricing_rules` (tenant-scopet via `req.tenantContext`).

Alle endepunkter må respektere `req.tenantContext` (cross-tenant lesninger må logges via `recordCrossOrgAccessForRequest`).

## UI

### Pris-kalkulator (`/admin/pris-kalkulator`)
- Produkt-velger (søk + recent).
- Scenario-tabs/kolonner: **B2C** · **B2B** · **Abo (syklus 1)** · **Abo (syklus 2+)** · **Kampanje**. Side-om-side så man ser forskjellene.
- Per scenario: nedtrekk for **fulfillment-metode** (eget lager / 3PL / dropship fra produksjon / dropship leverandør / cross-dock) og **opprinnelses-lager**. Bytte oppdaterer cost stack live.
- Vannfall-tabell: hvert ledd med beløp + kilde-badge ("PO-veid snitt", "Bring sone 3, 350 g", "Stripe kort 1.4% + 1,80 kr", "manuell").
- Slider "Ønsket margin %" → foreslått pris. Slider "Pris ut" → margin %. Pricing-rule-varsler vises som gule/røde badges.
- Abo-spesifikt panel: bytt "Cyclus" 1, 2, 3, … 12 og se hvordan kostnadene og marginen utvikler seg over levetiden.

### Admin-skjermer for vedlikehold
- `/admin/profit-engine/cost-components` — tabell + redigering av kost-komponenter per produkt med kanal/metode/syklus-filter.
- `/admin/profit-engine/shipping-rates` — rate-cards med opprinnelse, sone, vekt-bånd.
- `/admin/profit-engine/psp-fees` — gebyr-skjema per provider × scheme.
- `/admin/profit-engine/pricing-rules` — guardrails (kanal × metode × syklus) — håndheves Fase 3, vises som varsler nå.

Alle skjermer scopes via `req.tenantContext` og bruker NerveShell-shellet (`client/src/pages/admin/_shell/`).

## Steps
1. **Schema + ensure-tables** — Opprett `shared/schema/profit-engine.ts` med de fire nye tabellene og insert-schemas. Legg til `warehouses.fulfillment_kind`. Skriv `ensureProfitEngineTables()` (idempotent CREATE TABLE IF NOT EXISTS) etter mønster fra `server/services/cdp/ensure-tables.ts`. Kjør `npm run db:push -- --force`. Backfill-skript: legg én rad i `product_cost_components` per produkt med `component_type=cogs`, `channel=all`, `source=manual` lest fra `products.cost_price_ore`, og tilsvarende for abo-felter fra `product_economics` (channel=subscription, cycle_index=1 for intro, cycle_index_min=2 for recurring).
2. **ProfitEngine-tjeneste** — Implementer resolverne (`resolveCostStack`, `resolveShipping`, `resolvePspFee`) med spesifisitets-rangering og fall-back til `product_economics`. Implementer `computePriceForMargin`, `computeMarginAtPrice`, `previewSubscriptionLifecycle`, `evaluatePricingRules`. Enhetstester (Vitest) som dekker: dimensjons-resolusjon (mest spesifikk vinner), abo-syklus 1 vs 2+, dropship-fra-produksjon vs eget lager (ulike rate-cards), psp-fee min/max-clamp, fall-back når komponenter mangler.
3. **API-laget** — Opprett `server/routes/admin-profit-engine.ts` med endepunktene over. Mountes på `/api/admin` etter `tenant-scope`-middleware. CRUD bruker `req.tenantContext` for scope. Zod-validering på alle bodies.
4. **Pris-kalkulator UI** — Bygg `/admin/pris-kalkulator` i `client/src/pages/admin/_shell/PrisKalkulator.tsx` med scenario-kolonner, fulfillment-metode-velger, vannfall-tabell, slidere, abo-syklus-panel. Bruk TanStack Query mot endepunktene. Test-IDer på alle interaktive elementer.
5. **Vedlikeholds-skjermer** — Bygg cost-components, shipping-rates, psp-fees og pricing-rules-tabeller i admin med filter pr. dimensjon. Bulk-import (CSV) for rate-cards.
6. **Sales-dashboard-shim** — Refaktor `computeEconomics` i `server/services/sales-dashboard-service.ts` slik at den kaller `ProfitEngine.resolveCostStack` med `channel='subscription'` og kan ta `cycleIndex`-parameter. Gammel oppførsel beholdes som fallback hvis ingen cost-components finnes for produktet.
7. **Dokumentasjon** — Legg `docs/architecture/19-profit-engine.md` med diagram, dimensjons-resolusjons-regler, data-modell og hvordan B2B/Sales Engine integrerer i Fase 3/4. Oppdater `replit.md` Pointers-seksjon og legg gotcha om "ØRE i alle profit-engine-tabeller — `_ore`-suffiks gjelder; pricing_rules.min_price_ore er ØRE; amount_pct er numeric prosent (12.5 = 12,5 %)".

## Relevant files
- `docs/lonnsomhetsmotor-prisliste-analyse.md`
- `shared/schema/marketing.ts:840-850`
- `shared/schema/intelligence.ts:20-30`
- `shared/schema/inventory-ext.ts:69-150`
- `shared/schema/orders.ts:140-170`
- `server/services/sales-dashboard-service.ts`
- `server/services/b2b/price-resolver.ts`
- `server/services/subscription-pricing.ts`
- `server/services/product-price-service.ts`
- `server/services/cdp/ensure-tables.ts`
- `server/middleware/tenant-scope.ts`
- `client/src/pages/admin/_shell/`
- `replit.md`
