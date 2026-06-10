# DB T-D: Constraints, N+1-fix og transaksjonell ordre-opprettelse

## What & Why
Audit (mai 2026) fant tre typer datakvalitets-/ytelses-gap som henger sammen:

1. **Manglende DB-constraints**: `status`-kolonner mangler CHECK, `customers.tenant_id` er nullable selv om koden krever den, `order_items.quantity` mangler `> 0`-vakt. Disse hadde fanget bugs tidlig om de var på plass.
2. **N+1 i checkout**: `resolveCommission` gjør 3 serielle DB-oppslag pr. handlevogn-linje (30 queries for 10 varer) — direkte målbar checkout-latens.
3. **Ordre-opprettelse ikke fullt transaksjonell**: `createFulfillmentOrdersForOrder` ligger utenfor hoved-tx → ordre kan ende opp uten fulfillment-split ved feil.
4. **Over-fetch**: `admin-survey-report.ts` og `store-import/index.ts` henter fulle rader hvor noen få kolonner brukes.

Ingen overlapp med T-C (kun indekser) eller T-E (retention/partisjonering). Ingen overlapp med pågående tasks #2967–#2974.

## Done looks like
- CHECK-constraints på `orders.status`, `subscriptions.status`, `membership.status` for kjente enum-verdier.
- `customers.tenant_id` er `NOT NULL` (med backfill-validering for eksisterende data først).
- `order_items.quantity` har `CHECK (quantity > 0)`.
- `resolveCommission` batches: én SQL henter alle relevante product-/category-/vendor-regler for hele cart-en på én gang. Måling viser ≥ 80 % reduksjon i DB-kall ved 10-vare-cart.
- `createFulfillmentOrdersForOrder` kjøres innenfor samme transaksjon som `createOrder` (eller med tydelig dokumentert kompensasjons-logikk hvis det er bevisst splittet).
- `admin-survey-report.ts` henter kun de feltene som faktisk brukes. Samme for `store-import/index.ts` der eksistens-sjekk gjøres.
- Tester: minst én ny test for hver constraint (bevis at insert med ugyldig verdi feiler), én test for batched `resolveCommission` (samme output som gammel, færre kall), én test for ordre-opprettelse-rollback ved fulfillment-feil.

## Out of scope
- Nye indekser (T-C).
- Retention/partisjonering (T-E).
- Refaktor av hele checkout-pipelinen.
- Endring av enum-verdier — bare validere det settet som finnes i dag.

## Steps

1. **Backfill-validering**: Kjør read-only spørringer som påviser at det IKKE finnes data som vil bryte de planlagte constraintene (ingen `customers.tenant_id IS NULL` i prod-snapshot, ingen ukjente status-verdier, ingen `order_items.quantity <= 0`). Hvis det finnes, fiks data først eller dokumentér unntak.
2. **CHECK-constraints**: Drizzle støtter `check()` på tabell-nivå. Legg til:
   - `orders.status` IN (kjent liste fra `ORDER_STATUSES`-konstant)
   - `subscriptions.status` IN (`SUBSCRIPTION_STATUSES`)
   - `membership.status` IN (`MEMBERSHIP_STATUSES`)
   - `order_items.quantity > 0`
3. **NOT NULL**: Endre `customers.tenant_id` til `NOT NULL`. db:push kan kreve `ALLOW_DESTRUCTIVE_DB_PUSH=1` hvis kolonnen omdefineres.
4. **Batch `resolveCommission`**: Refaktor `server/services/marketplace/commission.ts` til å ta en liste av `{productId, vendorId, categoryId}` og returnere en `Map<productId, commission>`. Bruk én WHERE-IN per regel-type. Oppdater kall-stedet i `server/services/checkout-pipeline.ts:992`.
5. **Fulfillment i tx**: I `server/services/checkout-pipeline.ts` flytt `createFulfillmentOrdersForOrder` inn i samme `db.transaction`-blokk som ordre-opprettelsen. Hvis det krever ekstern API (3PL), splitt: lagre intensjon i DB i tx, kjør ekstern booking i etterkant via en idempotent jobb.
6. **Over-fetch**: I `server/routes/admin-survey-report.ts:763` velg kun `id`, `starScores`, `aiBucket`, `npsScore`. I `server/services/store-import/index.ts` bytt `db.select().from(products)` for eksistens-sjekk med `db.select({ id: products.id })`.
7. **Tester**: per constraint en negative-test, en batch-test for commission, en rollback-test for fulfillment-feil.

## Architectural constraints
- CHECK-constraints må også legges i Drizzle-schema (sannhetskilde) — ellers droppes de neste db:push (#2381).
- `withTenantScope` brukes for transaksjonen.
- Hvis 3PL-booking flyttes til etter-tx må intensjons-raden ha `idempotency_key` og dekkes av eksisterende `automation_runs`-mønster.

## Relevant files
- `server/services/marketplace/commission.ts:124`
- `server/services/checkout-pipeline.ts:992`
- `server/routes/admin-survey-report.ts:763`
- `server/services/store-import/index.ts`
- `shared/schema/core.ts`
- `shared/schema/payments.ts`
- `shared/schema/subscriptions.ts`
