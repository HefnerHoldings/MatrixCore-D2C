# Lager: Routing-engine + per-warehouse shipping (P2)

## What & Why
I dag går alt mot ett default-lager via globale `SHIPPING_FROM_*`-env-variabler. For å støtte NO-lager + SE-lager + 3PL-EU må ordrer rutes til riktig warehouse basert på destinasjon, beholdning og prioritet, og hvert lager må ha sin egen ship-from. 3PL-pull-API må også kobles til konkret warehouse, slik at hver partner kun ser sine egne ordrer.

## Done looks like
- Ny `server/services/warehouse-router.ts` med `pickWarehouseForOrder(order)` som velger warehouse basert på destinasjons-land/postnummer, tilgjengelig beholdning, `priority` og en deterministisk fallback-kjede.
- Shipping-adaptere (PostNord, Bring) bruker per-warehouse `ship_from_*`-felter i stedet for globale env-variabler (env beholdes som siste fallback).
- 3PL-pull-API filtrerer ordrer per `threepl_partner_id`/`warehouseId` slik at en partner kun får sine egne ordrer.
- Admin-drawer viser hvilket warehouse en ordre er rutet til, med mulighet til manuell overstyring før plukk.
- Eksisterende ordre-flyt fungerer som før når kun ett warehouse er aktivt (full bakoverkompatibilitet).

## Out of scope
- Stykk-forecast og auto-PO (L-2/L-4).
- Cross-warehouse-balansering (L-5).
- Toll/import-modul (L-4).

## Steps
1. **Routing-tjeneste** — Implementer `warehouse-router.ts` med klar fallback-kjede (foretrukket → sekundær → fallback) og enhetstester for kjente scenarier (NO-ordre, SE-ordre, ute av stock på primær).
2. **Ship-from per warehouse** — Endre PostNord-/Bring-adaptere til å lese ship-from fra warehouse-raden, med env som siste fallback.
3. **3PL-binding** — Filtrer `/api/3pl/v1/`-endepunktene på `warehouseId` koblet til partneren (FK fra L-1), og oppdater pull-/tracking-poller.
4. **UI-overstyring** — I `LagerDetaljDrawer` / ordre-detaljer vis valgt warehouse og tillat manuell overstyring før ordren går videre i plukk-flyten.

## Relevant files
- `server/services/inventory-service.ts`
- `server/routes/inventory-v2.ts`
- `server/services/3pl/`
- `client/src/pages/admin/_shell/LagerDetaljDrawer.tsx`
- `shared/schema/inventory-ext.ts`
