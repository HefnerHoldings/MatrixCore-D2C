# Lager-transaksjoner, optimistic locking og cache-invalidering-helper

## What & Why
`server/routes/inventory-v2.ts:615+` (`PATCH /api/admin/inventory/transfers/:id`) oppdaterer transfer-status og to lager-rader (kilde + mål) i sekvensielle ikke-transaksjonelle UPDATE-er. Krasjer serveren mellom dem, har vi tapt eller dobbelt lager-tellingen — direkte regnskapstap. Samme problem ved PO-mottak (`purchase_orders.received_quantity` + `purchase_order_lines.received_quantity` + `inventory.quantity` i tre separate UPDATE-er).

I tillegg er cache-invalideringen inkonsistent: `server/routes/intelligence.ts:129` (`PATCH /api/admin/inventory/:sku` for lager-terskel) kaller ikke `invalidateStorefrontProductsCache()`. Per `replit.md`-gotcha må endringer på `products`, `product_images`, `inventory`, `economics` invalidere `storefront-list-cache`. Vi har ingen helper som tvinger dette — hver enkelt route må huske selv. Det betyr at uutdatert storefront er en ettertanke.

## Done looks like
- Alle multi-rad-mutasjoner i `inventory-v2.ts` (transfer, PO-mottak, justering, batch-allokering) går i `db.transaction(...)`.
- `inventory.version: integer().notNull().default(0)` lagt til. Optimistic locking: UPDATE `... WHERE version = $current` returnerer 0 rader → 409 Conflict til klient med "Beholdningen ble endret av en annen, prøv igjen".
- Ny helper `withCacheInvalidation(scope, fn)` i `server/services/cache-invalidation.ts`: pakker inn en mutasjon, kaller riktig invalidator (`storefront-list-cache`, `storefront-product:{slug}`, `inventory-low-stock`) etter commit. Kaster i dev hvis scope ikke er deklarert.
- Audit av alle PATCH/POST/DELETE på products/product_images/inventory/bundles/economics: 100 % bruker helperen. Lint-check som scanner for direkte `db.update(products)` uten helper-omslutning.
- Sentral audit-event ved hver lager-mutasjon (`inventory_event`-tabell): actor, sku, warehouse, før/etter-quantity, reason.
- IDOR re-audit: `ensureWarehouseInScope` (allerede god per analysen) konsolidert til én wrapper og brukt på alle warehouse-endpoints.
- Test som starter en transfer, kø en samtidig manuell justering, og verifiserer at én av dem får 409 (ingen tap eller dobling).

## Out of scope
- Pris-enhet og `products`-skjema (P1).
- Bilde-pipeline (P3).
- UI-endringer (P4).

## Steps
1. **Skjema** — `inventory.version` + `inventory_event`-tabell.
2. **Transaksjoner** — Pakk inn transfer-PATCH, PO-mottak, batch-justering i `db.transaction(...)`. Bruk SELECT FOR UPDATE eller `version`-WHERE.
3. **Optimistic-locking-feilhåndtering** — 409 med `error_code: "INVENTORY_VERSION_MISMATCH"`, klient viser toast og auto-refetcher.
4. **Cache-helper** — Implementer `withCacheInvalidation(scope, fn)`. Skopene er en typed enum.
5. **Migrasjon** — Sweep alle mutasjons-routes; pakk inn. Lag lint-regel som fanger nye direkte-mutasjoner uten helper.
6. **`intelligence.ts:129`-fiks** — Bruk helperen.
7. **Inventory-audit-log** — Skriv `inventory_event` inni transaksjonen (samme mønster som Abo-A3 transaksjoner).
8. **Tester** — Race-test (to parallelle UPDATE-er), krasj-test (mock UPDATE 2 til å throw, verifiser at UPDATE 1 rolles tilbake), cache-test (mutasjon → cache-key invalidert).

## Relevant files
- `server/routes/inventory-v2.ts`
- `server/routes/intelligence.ts:120-180`
- `server/services/inventory-service.ts`
- `shared/schema/inventory-ext.ts`
- `shared/schema/intelligence.ts`
- `server/services/storefront-cache.ts` (eller tilsvarende)
- `client/src/hooks/useAdminApi.ts` (409-håndtering)
