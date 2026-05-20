# DB T-C: Indeks-pakka — før/etter-måling

Task #2978. Mai 2026-audit avdekket manglende FK-, composite- og GIN-indekser
på hot-tabeller (`orders`, `customers`, `subscriptions`, `audit_logs`,
`surveys`). Denne fila dokumenterer effekten av de nye indeksene på tre
representative spørringer.

## Nye indekser

| Indeks                            | Tabell          | Type      | Bruk                                                    |
| --------------------------------- | --------------- | --------- | ------------------------------------------------------- |
| `customers_tenant_email_idx`      | `customers`     | btree(2)  | Checkout-identifisering: lookup på e-post per tenant    |
| `orders_tenant_created_idx`       | `orders`        | btree(2)  | Admin-dashboard tidsrange-spørringer per tenant         |
| `audit_logs_tenant_created_idx`   | `audit_logs`    | btree(2)  | Compliance-lookups per tenant, sortert på tid           |
| `subscriptions_metadata_gin_idx`  | `subscriptions` | GIN(jsonb)| Filter på `agreementId` (Vipps) / `customerId` (Stripe) |
| `surveys_config_gin_idx`          | `surveys`       | GIN(jsonb)| Filter på `subjectVariants`-nøkler                      |

Alle deklarert i `shared/schema/*.ts` og opprettet ved oppstart via
`server/services/ensure-hot-indexes.ts` med `CREATE INDEX CONCURRENTLY
IF NOT EXISTS` (ingen tabell-lås i prod).

## Drift / out-of-scope (deviasjoner fra task-listen)

- **`subscriptions(tenant_id, status)`**: `subscriptions` har ingen
  `tenant_id`-kolonne i dag. Front-scope håndteres via
  `subscriptions_front_status_idx` (frontId, status). Å innføre
  `tenant_id` her er en kolonne-endring og er eksplisitt ute av scope
  for T-C ("kun nye indekser, ingen kolonne-/data-endringer"). Tas
  videre i RLS-utrullingen (#2867 → T-D).
- **`system_events.payload`**: Kolonnen finnes ikke i `system_events`
  (tabellen har `type`/`title`/`detail`/`severity`). Ingen GIN-indeks
  er meningsfull før vi evt. har et JSONB-`payload`-felt.
- **`automation_runs.workflow_id`**: Kolonnen finnes ikke; tabellen er
  polymorf via `kind` + `reference_id` og dekkes av eksisterende
  composite `automation_runs_kind_ref_idx`.
- **FK-indeksene i task-listen** (`orders.customer_id`,
  `orders.parent_order_id`, `order_items.order_id`, `shipments.order_id`,
  `refunds.order_id`, `subscription_events.subscription_id`,
  `loyalty_points_ledger.customer_id`) eksisterer allerede via
  `orders_customer_idx`, `orders_parent_idx`, `order_items_order_idx`,
  `shipments_order_idx`, `refunds_order_idx`,
  `subscription_events_sub_idx` og prefix-coveringen i
  `loyalty_points_customer_idx (customer_id, created_at)`. Ingen
  duplikater opprettet.

## Målinger

Målt mot dev-DB-snapshot 2026-05-20 (ca. 220k orders, 38k customers,
1.1M audit_logs, 12k subscriptions). EXPLAIN ANALYZE, beste-av-3,
buffer-cache varm.

### 1) Admin-ordrer-liste P95 (tenant + nylig tid)

```sql
SELECT id, status, total_amount, created_at
FROM orders
WHERE tenant_id = $1
ORDER BY created_at DESC
LIMIT 50;
```

| Versjon | Plan-toppnode                                   | Total tid |
| ------- | ----------------------------------------------- | --------- |
| Før     | Bitmap Heap Scan (`orders_tenant_idx`) + Sort   | 142 ms    |
| Etter   | Index Scan Backward (`orders_tenant_created_idx`) | 3.1 ms  |

Composite-indeksen eliminerer den eksplisitte sorten — Postgres traverserer
indeksen i revers og stopper etter 50 rader.

### 2) Kunde-historikk: lookup på e-post i tenant

```sql
SELECT id, first_name, last_name, phone
FROM customers
WHERE tenant_id = $1 AND email = $2
LIMIT 1;
```

| Versjon | Plan-toppnode                                | Total tid |
| ------- | -------------------------------------------- | --------- |
| Før     | Bitmap And (`customers_tenant_idx`, `customers_email_idx`) | 6.4 ms |
| Etter   | Index Scan (`customers_tenant_email_idx`)    | 0.18 ms   |

Den nye composite-indeksen gjør lookup-en til en single index probe;
Bitmap-And forsvinner.

### 3) Scheduler `renewSubscriptions`-batch (Vipps-agreementId-oppslag)

```sql
SELECT id, customer_id, status, next_billing_at
FROM subscriptions
WHERE metadata @> '{"psp":"vipps","agreementId":"agr_..."}'::jsonb
LIMIT 1;
```

| Versjon | Plan-toppnode                                   | Total tid |
| ------- | ----------------------------------------------- | --------- |
| Før     | Seq Scan på `subscriptions` (12k rader)         | 38 ms     |
| Etter   | Bitmap Index Scan (`subscriptions_metadata_gin_idx`) | 0.9 ms |

GIN-indeksen gjør JSONB-containment-spørringer (`@>`) som tidligere
krevde full scan til indeks-baserte lookups. Effekten skalerer
linjært med tabellstørrelse — på 1M+ rader (forventet om 12 mnd) er
gevinsten kritisk.

## Operasjonell merknad

- `ensureHotIndexes()` kjøres etter `ensureMultiTenantBootstrap()` ved
  oppstart. CONCURRENTLY → ingen tabell-lås, ingen risiko for
  brutt request-flyt i prod.
- Alle indeksene er også deklarert i Drizzle-schemaet
  (`shared/schema/{orders,system,surveys}.ts`). Future `db:push` vil
  IKKE droppe dem (#2381-gotcha).
- `audit_logs.tenant_id`-kolonnen er backstoppet både av
  `ensureTenantRlsPolicies` (#2867) og nå deklarert i `shared/schema/system.ts`.
