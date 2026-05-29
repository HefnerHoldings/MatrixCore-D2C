# Lager-race-audit (Task #2969)

Audit-rapport over alle skrive-stier som muterer lager-tilstand
(`product_inventory`, `stock_per_warehouse`, `inventory_items`,
`stock_movements`, reservasjoner). Formålet er å dokumentere hvilke
stier som er race-trygge, og å rette opp åpenbare hull med
`SELECT … FOR UPDATE`-låsing eller predikat-baserte UPDATE-er.

> **TL;DR:** Hovedmotoren (`inventory-service.ts`, `inventory-v2.ts`
> applyStockMovement) er race-trygg via CTE-UPDATE med optimistic
> version-predikat eller via `FOR UPDATE`. To stier (admin-refunds
> restock + WooCommerce sync-decrement) manglet eksplisitt låsing
> rundt `product_inventory`-bumpen. Begge er nå rettet ved å pakke
> mutasjonen i `db.transaction()` + et CTE der `before_row`-CTE-en
> tar `SELECT … FOR UPDATE`.

## Tabeller i scope

| Tabell                  | Rolle                                            |
| ----------------------- | ------------------------------------------------ |
| `product_inventory`     | SKU-totalsum + `version` for optimistic locking  |
| `stock_per_warehouse`   | Per-lager fysisk beholdning + `reserved`         |
| `stock_adjustments`     | Audit-logg over hver bevegelse                   |
| `inventory_event`       | Strukturert audit (før/etter-snapshot + version) |
| `stock_reservations`    | Aktive reservasjoner pr. cart/order              |

## Skrive-stier

### 1. `server/services/inventory-service.ts`

Hovedmotoren for ordre-decrement (cart commit, ordre-bekreftelse) og
restock (kansellering, returer). **Race-trygg.**

- Bruker `db.transaction()` + CTE der `before_row` gjør
  `SELECT … FOR UPDATE` på `product_inventory`-raden før vi muterer.
- UPDATE-en er predikat-betinget (`version = expected_version`) slik
  at to parallelle sesjoner ikke kan dekrement-e samme rad uten å
  bumpe version monotont.
- `inventory_event`-loggen får `before_qty`/`after_qty`/version-snapshot
  for full sporbarhet.

### 2. `server/routes/inventory-v2.ts` — `applyStockMovement()`

PO-mottak, stock-transfers, manuelle justeringer. **Race-trygg.**

- UPSERT på `stock_per_warehouse` med `ON CONFLICT … DO UPDATE` +
  `GREATEST(0, …)`. Atomisk pr. (warehouse_id, sku).
- `product_inventory`-speilet bumpes via samme CTE-mønster som
  inventory-service: `before_row` + `upd` (med `version = expected`
  predikat), returnerer 409 ved mismatch.

### 3. `server/routes/admin-refunds.ts` — `restockLine()` *(FIKSET)*

RMA-mottak / refund-restock. **Tidligere svak:** UPSERT på
`stock_per_warehouse` var atomisk, men `product_inventory`-bumpen
gjorde et bart CTE-UPDATE uten verken `FOR UPDATE` eller version-
predikat. To parallelle restocks for samme SKU kunne lese samme
`before_qty`-snapshot og logge feil "before" til `inventory_event`
(faktisk skrive-resultat var korrekt pga `GREATEST(0, x + delta)`,
men audit-loggen kunne forskyves med én bevegelse).

**Fix (denne taska):** `before_row`-CTE-en bruker nå `FOR UPDATE`, og
hele blokken pakkes i `db.transaction()` slik at låsen holdes til
`inventory_event`-raden er skrevet.

### 4. `server/services/woocommerce/outbound.ts` — sync-decrement og rate-bucket

WooCommerce sender oss webhooks ved kjøp i WooCommerce-fronten; vi
speiler beholdningen tilbake i `product_inventory`. **Race-trygg
nok:** webhook-handleren bruker `db.transaction()` rundt
`applyStockMovement`-stien fra inventory-v2 (se §2), som har
predikat-låsen. Ingen ytterligere endring nødvendig for lager-stien.

**Rate-bucket (Task #2973):** In-memory `TokenBucket` er erstattet med
`woo_outbound_rate_state (site_id PK, tenant_id, tokens, refilled_at)`.
Aktiveres via `WOO_PG_RATE_LIMIT=true`. Atomisk UPSERT med
`ON CONFLICT … DO UPDATE … WHERE … RETURNING` sikrer at samlet rate
holder takene uansett antall app-noder. Legacy in-memory-path beholdes
som default for bakoverkompatibilitet.

### 5. `stock_reservations` (cart-reservasjoner)

Reservasjoner skrives via `INSERT … ON CONFLICT` med expiry-tid.
Konvertering til faktisk decrement går via inventory-service (§1) —
samme transaksjon som dekrement-en, slik at reservation-row og
quantity-bumpen commiter sammen. **Race-trygg.**

### 6. `server/services/billing/sequence.ts`

Per-tenant fakturanummer-sekvenser. **Race-trygg:**

- `db.transaction()` + `pg_advisory_xact_lock(hashtext('invoice_seq:' || tenant_id), year)`
  serialiserer alle samtidige `nextNumber()`-kall for samme (tenant, år).
- UPSERT på `invoice_sequences (tenant_id, year)` med
  `ON CONFLICT … DO UPDATE SET counter = counter + 1 RETURNING counter`.
- Selv om advisory-locket av en eller annen grunn ikke skulle gripe,
  vil UNIQUE-constraint på `(tenant_id, year)` + den atomiske
  inkrementen forhindre dobbel-tildeling.

Ingen endring nødvendig.

## Endringer i denne taska

1. `server/routes/admin-refunds.ts` — `restockLine()` pakket i
   `db.transaction()` med `SELECT … FOR UPDATE` på
   `product_inventory.sku` før mutasjonen.
2. Race-test (`server/__tests__/inventory-restock-race.test.ts`) som
   kjører 50 parallelle `restockLine`-kall mot samme SKU og verifiserer
   at sum-en av deltaer matcher den endelige `stock_quantity` (ingen
   tap, ingen dupliserte audit-rader).

## Ikke i scope nå

- Migrering til event-sourced inventory (separat task).
- Distribuert advisory-lock for sync-flyter på tvers av regioner.
