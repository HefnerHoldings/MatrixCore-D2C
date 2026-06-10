# Lager: Datamodell-fundament (P0)

## What & Why
Utvid datamodellen for lager slik at multi-warehouse, 3PL i flere land, leverandørkatalog, transport-modus og per-SKU-lagerinnstillinger blir mulig. Dette er fundamentet alle videre lager-tasks (L-2..L-5) bygger på, og må derfor merges først.

## Done looks like
- `warehouses` har `is_3pl`, `threepl_partner_id` (FK), `serves_countries` (text[]), `priority` og egne `ship_from_*`-felter som overstyrer env-variabler.
- Ny `suppliers`-tabell med navn, land, default transport-modi, lead-time-bånd (min/max) og valuta.
- `purchase_orders` får `supplier_id` (FK til suppliers), `transport_mode` (enum: air_express, air_freight, sea_freight, truck_eu), `etd`, `eta`, `incoterm`, `customs_value_ore`, `customs_currency`.
- Ny `inventory_settings_per_sku_warehouse`-tabell med `safety_stock`, `reorder_point`, `max_stock`, `lead_time_days_override`.
- `threepl_partners` migrert fra `system_settings` til egen tabell med FK til warehouses, slik at pull-API vet hvilket fysisk lager partnerens ordrer hører til.
- Backfill-script oppretter én default-supplier ut fra eksisterende PO-data (basert på `supplierName`/`supplierEmail`) og kobler eksisterende PO-er til denne.
- `db:push --force` går rent gjennom og eksisterende lager-/PO-flyt fungerer som før (ingen funksjonell regresjon).
- Drizzle-typer i `shared/schema/inventory-ext.ts` reflekterer nye felter, og admin-UI kompilerer (uten nye visninger ennå — kun typestøtte).

## Out of scope
- Ny UI for å bruke de nye feltene (kommer i L-3/L-4).
- Forecast-logikk (L-2).
- Routing-engine og per-warehouse shipping-adaptere (L-3).
- Transport-/toll-/auto-PO-funksjonalitet (L-4).

## Steps
1. **Schema-utvidelse i Drizzle** — Utvid `warehouses`, `purchase_orders`, opprett `suppliers`, `inventory_settings_per_sku_warehouse` og ny `threepl_partners`-tabell i `shared/schema/inventory-ext.ts`. Legg til insert-/select-typer og Zod-skjemaer.
2. **Migrasjon + backfill** — Kjør `db:push --force` og skriv et idempotent backfill-script som (a) oppretter én default-supplier per unik `supplierName` på eksisterende PO-er, (b) setter `supplier_id` på PO-er, (c) migrerer `threepl_partners` fra `system_settings` til ny tabell og knytter dem til en default-warehouse.
3. **Hold eksisterende kode kompilerbar** — Oppdater storage- og service-lag som leser warehouses/PO-er slik at nye nullable felter ikke knekker eksisterende flyt. Ikke endre forretningslogikk.
4. **Røyktest** — Kjør `npm run check`, `npm run typecheck` og `bash scripts/run-tests.sh` (med test-DB) for å verifisere at lager-relaterte tester fortsatt passerer.

## Relevant files
- `shared/schema/inventory-ext.ts`
- `server/services/inventory-service.ts`
- `server/routes/inventory-v2.ts`
- `scripts/db-push-noninteractive.sh`
- `replit.md`
