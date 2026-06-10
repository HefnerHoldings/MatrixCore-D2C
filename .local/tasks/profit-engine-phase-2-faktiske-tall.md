# Lønnsomhetsmotor Fase 2 — Faktiske tall på ordre

## What & Why
Fase 1 ga oss estimater. Fase 2 snapshotter **faktisk** kost per ordre når den fullføres — slik at admin kan se sann margin (ikke estimat) i en lønnsomhets-rapport. Dette gir første gang ærlige tall på: "tjente vi penger på den abo-syklusen?", "ble dropship-ordren fra produksjon dyrere enn forventet?", "hva kostet kampanjen oss faktisk?".

## Done looks like
- Hver fullført ordre får snapshot av cost stack lagret på ordren: COGS, frakt inn, fulfillment, frakt ut, PSP-gebyr, marketing CAC, retur-reserve — med samme dimensjoner som Fase 1 (channel, fulfillment-metode, abo-syklus).
- Marketing CAC settes ved konvertering ut fra UTM/kampanje-attribusjon i `ad_spend`.
- Fulfillment-kost settes basert på faktisk valgt warehouse + carrier + faktisk vekt på pakken.
- Lønnsomhets-rapport-side `/admin/lonnsomhet-rapport` viser:
  - Produkt-tabell: pris, kost, faktisk margin (snitt 30 d), differanse mot estimat fra Fase 1
  - Kanal-sammenligning: B2C vs B2B vs Abo (split per syklus 1 / 2+) vs Kampanje
  - Fulfillment-sammenligning: eget lager vs 3PL vs dropship fra produksjon (faktisk margin per metode)
  - Top 10 lønnsomme / Bunn 10
  - Margin-erosjon-graf (faktisk vs estimert over tid)
  - Retur-tap (hvilke produkter koster mest i returer)
  - CSV-eksport til regnskap
- Returnerte ordre justerer snapshot — retur-kost (returfrakt + restocking + ev. destruksjon) trekkes fra margin når retur er behandlet.

## Out of scope
- LTV-segmenter (Fase 3)
- Kampanje-tak-håndhevelse (Fase 3)
- Konsolidering av Sales Engine + B2B-prislister (Fase 4)

## Datamodell
- `orders.marketing_acquisition_cost_ore` int NULL — snapshot fra ad_spend ved konvertering.
- `orders.fulfillment_cost_ore` int NULL — snapshot ved fulfillment-event.
- `order_items.landed_cost_ore` int NULL — COGS + frakt inn fordelt på linja.
- `order_items.fulfillment_method` text NULL — hvilken metode som faktisk ble brukt (eget lager / 3PL / dropship fra produksjon / …).
- `order_items.origin_warehouse_id` varchar NULL — faktisk avsender-lager.
- Ny tabell `orders_actual_economics`:
  - `order_id` PK, `tenant_id`, `cogs_ore`, `inbound_freight_ore`, `fulfillment_ore`, `outbound_freight_ore`, `psp_fee_ore`, `marketing_cac_ore`, `return_cost_ore`
  - `gross_revenue_ore`, `vat_ore`, `contribution_margin_ore`, `contribution_margin_pct`
  - `scenario_snapshot` jsonb (channel, fulfillment_method, cycle_index for abo)
  - `computed_at`, `recomputed_at`
- **MERK:** `orders` har INGEN `updatedAt` — ikke inkluder den i UPDATE-er på orders. Snapshots går i `orders_actual_economics` med egen `computed_at`.

## ProfitEngine-utvidelser
- `snapshotOrderEconomics(orderId)` — kalles når ordre settes til fullført. Bygger CostStack med faktiske valg (warehouse, carrier, payment_method, syklus-index for abo) og lagrer i `orders_actual_economics`.
- `attachMarketingCac(orderId)` — kalles ved konvertering: leser UTM/kampanje fra ordren, slår opp ad_spend i samme tidsvindu, regner `cac = spend / nye_kunder` for kanalen og snapshotter på `orders.marketing_acquisition_cost_ore`.
- `recomputeOrderEconomics(orderId)` — re-snapshot når retur registreres (oppdaterer `return_cost_ore` og recomputer `contribution_margin`).
- Nattlig scheduler-jobb `processOrderEconomicsBackfill()` — fyller manglende snapshots for ordre uten rad i `orders_actual_economics` (idempotent), samme mønster som andre nattlige jobber i `server/scheduler/index.ts`.

## API-endepunkter
- `GET /api/admin/profit-engine/report/products?days=30&channel=&fulfillmentMethod=` — produkt-tabell med faktisk margin
- `GET /api/admin/profit-engine/report/channels?days=30` — kanal-sammenligning inkl. abo-syklus-split
- `GET /api/admin/profit-engine/report/fulfillment?days=30` — sammenligning per fulfillment-metode
- `GET /api/admin/profit-engine/report/erosion?productId&days=90` — faktisk vs estimert over tid
- `GET /api/admin/profit-engine/report/export.csv?...` — CSV til regnskap
- Tenant-scope via `req.tenantContext`.

## UI
- `/admin/lonnsomhet-rapport` (NerveShell) med tabs: **Produkter** · **Kanaler** · **Fulfillment** · **Margin-erosjon** · **Retur-tap**.
- Filtre: dato-periode, kanal, fulfillment-metode, brand/front, abo-syklus (1, 2+).
- Eksport-knapp (CSV).
- Lenke fra hver produktrad til pris-kalkulatoren (Fase 1) for what-if-analyse.

## Steps
1. **Schema + migrasjon** — Legg til feltene på `orders` og `order_items`. Opprett `orders_actual_economics`. Skriv `ensureOrderEconomicsTables()`. Kjør `npm run db:push -- --force`. NB: ikke skriv `updated_at` på orders.
2. **Snapshot-hooks** — Implementer `snapshotOrderEconomics`, `attachMarketingCac`, `recomputeOrderEconomics`. Hekt på ordre-fullført-event, retur-event og UTM/konverterings-event. Idempotente UPSERTs.
3. **Backfill-job** — Nattlig scheduler-jobb som backfiller snapshots for historiske ordre i batches. Logges via `automation_runs` (kind=`order_economics_backfill`).
4. **Rapport-API** — Bygg endepunktene med aggregeringer (SUM contribution_margin gruppert på produkt/kanal/fulfillment-metode/syklus). Tenant-scope.
5. **Lønnsomhets-rapport-UI** — Bygg sider med tabeller, sammenligning, margin-erosjon-graf (Recharts/D3-line), CSV-eksport. NerveShell-pattern.
6. **Tester** — Integrasjonstest som setter opp en testordre, kjører snapshot, registrerer retur og verifiserer at `contribution_margin_ore` justeres riktig. Test også at backfill ikke dobbel-skriver.
7. **Dokumentasjon** — Oppdater `docs/architecture/19-profit-engine.md` med snapshot-flyt og rapport-endepunkter. Legg gotcha om `orders` uten `updatedAt`.

## Relevant files
- `shared/schema/orders.ts`
- `server/services/profit-engine/` (opprettes i Fase 1)
- `server/scheduler/index.ts`
- `server/services/sales-dashboard-service.ts`
- `client/src/pages/admin/_shell/`
- `docs/lonnsomhetsmotor-prisliste-analyse.md`
- `replit.md`
