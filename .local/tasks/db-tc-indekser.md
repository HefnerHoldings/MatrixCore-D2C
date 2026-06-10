# DB T-C: Indeks-pakka (FK + composite + GIN)

## What & Why
Postgres indekserer ikke fremmednøkler automatisk. Audit (mai 2026) avdekket en rekke manglende FK-indekser, tenant-leading composite-indekser og GIN-indekser på JSONB-felt som faktisk filtres på. Effekten er fullskanninger på hot-tabeller (`orders`, `order_items`, `customers`, `subscriptions`, `audit_logs`) som vil skalere dårlig etter hvert som tenant-volumet vokser.

Dette er den laveste-risiko, høyeste-gevinst-ryddejobben — kun nye indekser, ingen kolonne-/data-endringer.

## Done looks like
- Hver indeks i listen under finnes i `shared/schema/*.ts` (Drizzle) og er bekreftet i Postgres etter `npm run db:push -- --force`.
- Indekser opprettes med `CONCURRENTLY` der mulig (via raw SQL i en `ensureIndexes`-funksjon kjørt fra bootstrap, slik at db:push ikke låser tabeller i prod).
- Før/etter-måling for 3 representative spørringer (admin-ordrer-liste, kunde-historikk, abonnement-renewal-batch) dokumentert i `docs/architecture/22-db-index-impact.md` med EXPLAIN-output.
- Ingen eksisterende test/route regresserer.

## Out of scope
- Constraints, N+1-fix, transaksjonell ordre-opprettelse (T-D).
- Partisjonering / retention (T-E).
- Endre eksisterende indekser eller droppe noen.

## Steps

1. **FK-indekser** (legg til som `.index('idx_<tabell>_<kol>').on(t.<kol>)` i Drizzle):
   - `orders.customer_id`, `orders.parent_order_id`
   - `order_items.order_id`
   - `shipments.order_id`
   - `refunds.order_id`
   - `subscription_events.subscription_id`
   - `loyalty_points_ledger.customer_id`
   - `automation_runs.workflow_id`
2. **Composite tenant-leading indekser**:
   - `customers(tenant_id, email)` — checkout-identifisering
   - `subscriptions(tenant_id, status)` — admin-lister + renewal-batch
   - `orders(tenant_id, created_at DESC)` — dashboard-tidsrange
   - `audit_logs(tenant_id, created_at DESC)` — compliance-lookups
3. **GIN på JSONB**:
   - `subscriptions.metadata` (filtres på `agreementId`, `customerId`)
   - `surveys.config`
   - `system_events.payload`
4. **Migrasjon**: Definér i Drizzle for sannhetskilde + skriv en `ensureHotIndexes()`-funksjon i bootstrap som kjører `CREATE INDEX CONCURRENTLY IF NOT EXISTS` for samme settet — bruker `CONCURRENTLY` i prod uten tabell-låsing.
5. **Måling**: Velg 3 spørringer (admin-ordrer-side P95, last `/api/admin/customers?q=<email>`, scheduler `renewSubscriptions`-batch). Kjør EXPLAIN ANALYZE før (i et snapshot eller mot dev-DB med representativ data) og etter. Dokumentér i `docs/architecture/22-db-index-impact.md`.
6. **Test**: Lett vitest som verifiserer at hver indeks faktisk eksisterer (query `pg_indexes`).

## Architectural constraints
- ALL indeks-DDL skal også finnes i Drizzle-schema slik at en future `db:push` ikke dropper dem (#2381).
- `CREATE INDEX CONCURRENTLY` kan ikke kjøres i transaksjon — `ensureHotIndexes` må kalles utenfor `db.transaction`.
- Ikke endre eksisterende indekser; bare LEGG TIL.

## Relevant files
- `shared/schema/core.ts`
- `shared/schema/multi-tenant.ts`
- `shared/schema/payments.ts`
- `shared/schema/subscriptions.ts`
- `shared/schema/automation.ts`
- `shared/schema/audit.ts`
- `server/services/multi-tenant-bootstrap.ts`
