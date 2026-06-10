# Modul O — Observability for tenanter fullføres

## What & Why
Audit-logg, cross-org-access-log, automation_runs og perf-budsjett-side er levert. Gjenstående er status-side pr. tenant, Sentry-stil error-tracking, **cost-attribution pr. tenant pr. AI-funksjon** (blokkerer SaaS-launch — beslutning #5) og audit-eksport til kundens DWH (Parquet). Cost-attribution er forutsetning for å fakturere marginpåslag på AI.

## Done looks like
- Tenant har egen status-side (offentlig eller intern) med uptime, pågående hendelser, planlagt vedlikehold.
- Error-tracking samler stack-traces pr. tenant, deduperer, sender varsel ved nye feil.
- Cost-attribution-dashboard viser hvor mye hver AI-funksjon koster pr. tenant pr. måned (basis for fakturering).
- Audit-logg kan eksporteres til kundens DWH som Parquet på schedule eller on-demand.
- Modul-kortet viser "Levert" for O.

## Out of scope
- SLA-credit-automatikk (egen kommersiell beslutning).
- Multi-region-uptime-aggregat (vi er single-region i dag).

## Steps
1. **Status-side pr. tenant** — Offentlig + admin-intern variant, drevet av uptime-checks og admin-publiserte hendelser.
2. **Error-tracking** — Sentry SDK-integrasjon (eller egen) som scoper feil pr. tenant, deduperer, varsler ved nye feil-grupper.
3. **Cost-attribution-dashboard** — Aggregér `automation_runs` + LLM-token-bruk pr. tenant pr. funksjon pr. måned; eksponer i admin og som faktura-grunnlag.
4. **Audit-eksport til DWH** — Parquet-eksport av audit-logg på schedule (S3/GCS) eller on-demand via admin-UI.
5. **Oppdater modul-katalogen** — Status "Levert".

## Relevant files
- `server/services/observability/`
- `shared/schema/audit.ts`
- `docs/architecture/20-audit-parquet-export.md`
- `client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`
