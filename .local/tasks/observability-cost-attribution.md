# Cost-attribution + observability per tenant

## What & Why
Pris-modellen for SaaS er besluttet: marginpåslag på AI-bruk + per-modul månedlig pris. Uten cost-attribution per tenant per AI-funksjon kan vi ikke håndheve prisen — derfor er denne leveransen en blokkerer for første eksterne SaaS-kunde. Samtidig får tenanten en status-side og error-tracking som er konkrete salgs-argument.

## Done looks like
- Hver AI-jobb (`automation_runs`, Orb-svar, artikkel-generering, bilde-AI, fraud-scoring) skriver `tenant_id`, `module`, `model`, `input_tokens`, `output_tokens`, `cost_usd`, `request_id`.
- Admin ser dashboard "Kost & forbruk" per tenant med graf (dag/uke/mnd) per modul og per AI-modell.
- Plattform-superadmin ser cross-tenant aggregat med top 10 dyreste tenants.
- Status-side per tenant (`/status/:tenant-slug`) viser uptime siste 90 dager, pågående hendelser, ferdig-håndterte hendelser.
- Error-tracking-tabell `tenant_errors` fanger 5xx + uncaught exceptions med stack-trace, tenant-tag, request-id.
- Performance-budsjett per front (LCP/CLS-mål) konfigurerbart i admin med varsel ved brudd.
- CSV/Parquet audit-eksport-knapp i admin (DPA-krav).

## Out of scope
- Faktura-generering basert på cost (egen leveranse for billing-pipeline).
- Sentry-erstatning (bruker eksisterende error-tabell, ikke full APM).
- Real User Monitoring på storefronts (bare server-side performance).

## Steps
1. **Datamodell** — `ai_cost_events`, `tenant_errors`, `tenant_uptime_incidents`, `performance_budgets` i `shared/schema/observability.ts`.
2. **Cost-tracking-middleware** — Wrapper rundt Anthropic/OpenAI/Klaviyo-kall som logger token-bruk + beregnet kost per kall, taggert med tenant + modul.
3. **Status-page** — Public route `/status/:tenant-slug` som viser uptime + hendelser. Cachet 60 sek.
4. **Admin "Kost & forbruk"** — Ny side under "Drift" med tenant-velger, modul-graf, modell-graf, top forbrukere.
5. **Error-tracking** — Express error-handler skriver til `tenant_errors`, admin-side viser feil per tenant med stack-trace.
6. **Performance-budsjett** — Storefront sender LCP/CLS via `performance.observer` til `/api/storefront/v1/perf`, admin viser brudd-historikk.
7. **Audit-eksport** — Knapp som genererer CSV/Parquet av audit_log + cost_events for valgt tenant + periode, leverer via signed URL.
8. **Tester** — Token-counting korrekt for Claude/GPT-4o, multi-tenant scoping, status-page caching.

## Relevant files
- `server/services/automation-runs/`
- `server/services/audit/`
- `server/middleware/tenant-scope.ts`
- `shared/schema/multi-tenant.ts`
- `client/src/pages/admin/_shell/`
