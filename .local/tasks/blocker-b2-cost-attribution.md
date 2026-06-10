# Cost-attribution-dashboard for AI/forbruk per tenant (O)

## What & Why
Forretnings-blokkerer for prising av SaaS-tilbudet. AI-token-forbruk logges via `automation_runs`, men det finnes ikke et samlet bilde som viser hva hver tenant koster oss pr. måned, eller som kan brukes som faktura-grunnlag.

## Done looks like
- Dashboard pr. tenant viser: AI-tokens (Claude + GPT) i kroner, SMS/e-post-volum, lagring (DB+object-storage), API-kall, bandwidth
- Aggregeres månedlig med trendlinje (siste 12 måneder)
- Per-tenant-faktura-eksport (CSV) som matcher pris-planen
- Plattform-superadmin ser samlet topp-10-liste over dyreste tenants
- Alarmer ved budsjett-overskridelse pr. tenant (varsel til admin-bruker hos tenanten)
- Cost-allocation-rapport pr. modul (hvor mye av AI-bruken er Autopilot vs. Orb vs. annonse-generering)

## Out of scope
- Full ERP-integrasjon for fakturering (CSV-eksport er nok)
- Realtids-throttling ved budsjett-overskridelse (kun varsel, ikke blokk)

## Steps
1. **Unified-cost-event-tabell** — Ny `tenant_cost_events` med kategori, sub-kategori, mengde, enhet, beløp_øre. Skrives av eksisterende emittere via en helper.
2. **Emitter-refactor** — Hekt på AI-jobber, e-post-/SMS-utsendelser, object-storage-uploads, og storefront-API-kall for å skrive cost-events.
3. **Daglig roll-up-jobb** — Aggregerer events pr. tenant pr. kategori pr. dag inn i `tenant_cost_rollups`.
4. **Dashboard-UI** — Ny side under Observability-modulen, charts via eksisterende chart-bibliotek, drill-down fra månedlig → daglig → enkelt-event.
5. **Budsjett + alarmer** — Tenant kan sette månedlig budsjett pr. kategori, varsel ved 80/100 %.
6. **Faktura-eksport** — CSV-generator + signert nedlastnings-lenke pr. måned.
7. **Plattform-rapport** — Superadmin-side med kost pr. tenant, sortert, eksporterbar.

## Relevant files
- `server/services/observability/`
- `shared/schema/automation.ts`
- `client/src/pages/admin/_shell/matrixcore/`
- `docs/utvidelser/O-observability.md`
