# Tenant RLS — utrullings-runbook (Task #2867)

Postgres Row-Level Security er aktivert i **permissive** modus by default.
Tabeller dekket: `orders`, `customers`, `communication_logs`,
`audit_logs`, `dsar_requests`.

Policy-mønster (alle fem tabellene):

```sql
USING (
     tenant_id IS NULL
  OR current_setting('app.current_tenant_id', true) = '*'
  OR current_setting('app.current_tenant_id', true) = ''
  OR tenant_id = current_setting('app.current_tenant_id', true)
)
```

NULL-rader er synlige for alle (legacy/global-data). `'*'` er
platform-superadmin-sentinelen. Tom streng (GUC ikke satt) er fallback
så uskopede queries ikke blokkeres før vi er ferdig migrert.

## Komponenter

| Fil | Ansvar |
|---|---|
| `migrations/0048_tenant_rls_foundation.sql` | Durabel DDL — legger til `tenant_id` på audit_logs/communication_logs, lager indekser, oppretter policy-er, `ENABLE` (ikke `FORCE`). |
| `server/services/tenant-rls-ensure.ts` | Idempotent oppstarts-ensure. Toggler `FORCE` basert på `RLS_ENFORCED`. |
| `server/db-scope.ts` | `withTenantScope(tenantId, fn)` — wrapper som setter `app.current_tenant_id` i transaksjonen. `'*'` = superadmin. |
| `server/__tests__/tenant-rls-isolation.test.ts` | Verifiserer policy-syntaks + at GUC settes i scope. |

## Faser

### Fase 1 — Permissive (dagens default)

- `RLS_ENFORCED` *ikke satt* eller `false`.
- `ALTER TABLE … ENABLE ROW LEVEL SECURITY` + `NO FORCE`.
- Owner-rollen (matrixcore) bypasser policy → ingen atferdsendring.
- Mål: validere DDL og policy-syntaks på prod uten å bryte trafikk.

### Fase 2 — Backfill + scope-migrering

1. Backfill `tenant_id` på alle eksisterende `audit_logs` og
   `communication_logs`-rader (kjør én gang):
   ```sql
   UPDATE audit_logs SET tenant_id = (
     SELECT tenant_id FROM organizations LIMIT 1
   ) WHERE tenant_id IS NULL;
   UPDATE communication_logs cl SET tenant_id = c.tenant_id
     FROM customers c WHERE cl.related_entity_type='customer'
       AND cl.related_entity_id = c.id AND cl.tenant_id IS NULL;
   ```
2. Migrér ruter til `withTenantScope(ctx.tenantId, tx => ...)` i
   batcher. Start med `orders` og `customers` (mest sensitive).
   Hver batch: oppdater route, kjør test-suite, deploy permissive.
3. Inserts MÅ sette `tenant_id` — policy-ens `WITH CHECK` blokkerer
   insert uten match når enforcing slås på.

### Fase 3 — Enforcing

- Sett `RLS_ENFORCED=true` i staging først.
- Restart admin. `ensureTenantRlsPolicies` switcher til
  `FORCE ROW LEVEL SECURITY`.
- Smoke-test: alle admin-flows + storefront-checkout.
- Etter 24 t uten regresjon: rull til prod.

### Rollback

- Sett `RLS_ENFORCED=false` (eller fjern env) → restart → `NO FORCE`
  gjeninnføres. Policy-ene blir stående men håndheves ikke. Ingen
  data tapt, ingen DDL endret.

## Audit-trail for cross-tenant-grants

Eksisterende `userCrossOrgGrants`-modell brukes uendret. Hver
create/revoke logger i `audit_logs` via `logAudit(req, "create"|"delete",
"user_cross_org_grant", …)` — allerede på plass i
`server/routes/admin-multi-tenant.ts`. Når audit_logs får
`tenant_id`-kolonnen (denne tasken), backfilles tenant-id der mulig så
RLS-filtrering også gjelder grant-loggen.

## Performance

Nye/ekstra indekser:
- `orders_tenant_id_idx`, `customers_tenant_id_idx`,
  `dsar_requests_tenant_id_idx`, `audit_logs_tenant_idx`,
  `communication_logs_tenant_idx`.

Policy-en bruker `current_setting()` som STABLE — planner inliner
verdien per query, så indeks-bruk på `tenant_id`-kolonnen er bevart.
Mål med `EXPLAIN ANALYZE` på de tyngste queries før Fase 3.
