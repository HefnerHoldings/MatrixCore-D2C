# Multi-tenant fundament

## What & Why
Bygger grunnlaget alle utvidelses-kategorier (A–H) hviler på: tenant → org → brand → front-hierarkiet med eierskaps-tre + presentasjons-mange-til-mange, datadelings-policy, cross-org tilgang og rolle-modell. Uten dette er alle senere moduler arkitektonisk skjøre.

## Done looks like
- Nye tabeller eksisterer og er populerte med Hefner Holdings → Ditt Selskap AS → (Ditt Selskap, Ditt Produkt) → eksisterende fronter
- Eksisterende produkter har `brand_id`, eksisterende fronter har `organization_id` + `primary_brand_id`
- Admin har en "Selskap"-velger og en "Brand"-velger som styrer hva som vises
- Kunder + fraud-graph er delt på tvers av orgs i tenant; andre data er isolert med opt-in via sharing-policy
- `tenant_owner` og `org_admin` ser cross-org kunde/fraud automatisk; andre roller får kun via eksplisitt grant
- Audit-logg for alle cross-org datatilgang
- `front_brand_assortment` styrer hvilke brands en front kan selge produkter fra

## Out of scope
- SaaS-onboarding-flyt for nye tenanter (kommer senere)
- White-labeling av admin
- Cross-org wholesale-fakturering (egen modul)

## Steps
1. **Schema + migrering** — Opprett `tenants`, `organizations`, `brands`, `front_brand_assortment`, `cross_org_wholesale_agreements`, `tenant_data_sharing_policy`, `user_cross_org_grants`, `cross_org_access_log`. Legg `tenant_id` + `organization_id` + `brand_id` på relevante tabeller. Backfill data for Ditt Selskap AS.
2. **Permissions-modell** — Implementer roller (`platform_super_admin`, `tenant_owner`, `org_admin`, `brand_admin`, `front_admin`, `operator`, `read_only`). Bygg permissions-resolver med scope (org/brand/front). Eksponer `cross_org_view:*`-permissions med automatisk grant for `org_admin`.
3. **Datadelings-policy + scope-middleware** — Bygg `tenantScope`-middleware som setter context per request. Implementer `tenant_data_sharing_policy`-resolver. Sørg for at alle eksisterende queries respekterer scope. Legg cross-org access-logging på relevante reads.
4. **Admin-UI** — Selskap-velger og Brand-velger i NerveShell-header. Permissions-aware navigasjon. Tenant-owner får cross-org rapport-aggregat. Cross-org grant-administrasjon under brukere.
5. **Produkt + front kobling** — UI for å sette `primary_brand_id` på en front, og UI for å redigere `front_brand_assortment` (hvilke brands kan selges der). Migrer eksisterende fronter med rett sortiment.

## Relevant files
- `docs/multi-tenant-arkitektur.md`
- `docs/sidetyper-og-checkout-mekanikk.md`
- `shared/schema/`
- `client/src/pages/admin/_shell/`
- `server/middleware/`
- `replit.md`
