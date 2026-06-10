# Tenant-scope RLS-håndhevelse + route-refactor

## What & Why
`ensureMultiTenantColumns` + scope-middleware setter `req.tenantContext`, men hver route må manuelt filtrere på tenant_id. Risiko for kryss-tenant-lekkasje når flere kunder kjører på samme DB. Må strammes før SaaS-salg.

## Done looks like
- Alle Drizzle-queries mot tabeller med `tenant_id` filtreres automatisk via en repo-wrapper
- Postgres Row-Level-Security aktiveres på de mest sensitive tabellene (orders, customers, communication_logs, audit_logs, dsr_requests)
- App-bruker setter `app.current_tenant_id` på connection så RLS-policy treffer
- Test-suite verifiserer at en tenant ikke kan lese annen tenants data via API eller direkte DB-query
- Migrations-runbook for å rulle ut RLS uten nedetid (policy-i-permissive-modus, så enforcing)
- Audit-logg får trail på alle cross-tenant-grants (eksisterende cross-org-grants ryddes inn i samme modell)

## Out of scope
- Full data-residency-splitting pr. region (egen senere fase)
- Per-bruker RBAC utover dagens roller (egen task)

## Steps
1. **Repo-wrapper-mønster** — Lag tenant-aware `db.scope(tenantId)`-helper som autom. legger på WHERE clause. Migrer eksisterende queries i batcher (start med orders, customers).
2. **RLS-policy-design** — Definer policies pr. tabell. Skill mellom platform-superadmin (alle) og tenant-bruker.
3. **Connection-bootstrap** — Sett `SET LOCAL app.current_tenant_id` ved request-start, fjern ved slutt.
4. **Audit-overgang** — Eksisterende cross-org-grants-tabell ryddes inn i ny modell, sikrer at all grant-bruk logges.
5. **Test-suite** — Vitest-tester som forsøker kryss-tenant-tilgang via faktisk DB og forventer 0 rader / 403.
6. **Gradvis utrulling** — Featureflag `RLS_ENFORCED=true`, kjør permissive i staging, så enforcing.
7. **Performance-audit** — Mål impact på de viktigste queries og legg indekser på `tenant_id` der det mangler.

## Relevant files
- `server/middleware/tenant-scope.ts`
- `shared/schema/multi-tenant.ts`
- `server/db.ts`
- `docs/multi-tenant-arkitektur.md`
