# SaaS-økonomi: tenant-fakturering, ressursforbruk, rate-limit per front

## What & Why
Når vi kan provisjonere fronter for kunder utenfor egen organisasjon må vi også kunne ta betalt for plattformen, måle hva hver kunde faktisk bruker, og hindre at én kunde drar ned hele systemet med trafikk-spikes. Denne bolken legger på SaaS-økonomi-laget: målere som teller bruk per front, faktura-generator for plattform-abonnement, og rate-limit per front i API-laget.

## Done looks like
- Ny side "Plattform-fakturering" under MatrixCore (kun super-admin) viser hver front sin nåværende plan, månedlig forbruk og neste faktura
- Plan-katalog: Start (1 front, X ordre), Vekst (5 fronter, Y ordre), Skala (ubegrenset, Z ordre) — definert i database, kan endres
- Forbruks-måler teller per front og per måned: antall ordre, antall e-poster sendt, antall SMS sendt, antall AI-tokens, lagring-MB i object storage, webhook-events, workflow-kjøringer
- Faktura genereres månedlig per front (fast plan-pris + overstigning) og sendes til front-eier via eksisterende mail-system
- Per-front API-rate-limit konfigurerbar (default: X req/min, premium: Y req/min) håndhevet i admin-API-middleware
- Quota-varsler: når front nærmer seg månedlig-grensen sendes notifikasjon til front-eier (80%, 95%, 100%)
- Front-detalj-side viser bruks-graf siste 12 måneder per metric

## Out of scope
- Stripe-checkout for ekstern betaling av plattform-abonnement (manuell faktura via Resend i v1)
- Reseller-modell (sub-tenants under en partner) — senere
- Detaljert kost-fordeling per workflow-kjøring eller AI-call (aggregat per front holder for v1)

## Steps
1. **Datamodell** — Nye tabeller `tenant_plans` (kode, navn, månedspris, kvoter), `tenant_subscriptions` (front_id, plan_kode, startet, neste_faktura), `usage_metrics` (front_id, metric, periode, value, last_updated), `tenant_invoices` (front_id, periode, base_amount, overage_amount, status, pdf_url).
2. **Forbruks-målere** — Sett inn lette målere på alle eksisterende skrive-paths (ordre opprettet, e-post sendt, SMS sendt, AI-call gjort, workflow-kjøring fullført). Aggregeres til `usage_metrics` periodisk.
3. **Plan-katalog og admin-side** — Side for å se/redigere plan-katalog, og side per front for å sette aktiv plan og se forbruk vs kvote.
4. **Faktura-generator** — Månedlig cron som leser hver fronts forbruk, regner ut overstigning, oppretter `tenant_invoices`, genererer PDF (gjenbruk eksisterende PDF-tjeneste), e-poster til front-eier.
5. **Per-front rate-limit-middleware** — Admin-API-middleware som teller requests per front + minute, returnerer 429 med "retry-after" når kvoten brytes. Per-front-overstyring i plan.
6. **Quota-varsler** — Cron som sjekker forbruk vs kvote daglig og sender Resend-mail ved 80%, 95%, 100%.
7. **Bruks-graf** — Komponent på front-detalj-side som viser tidsserie per metric siste 12 måneder.
8. **Tester** — Dekk: måler-aggregering, plan-overstigning-regning, rate-limit-håndhevelse, faktura-PDF-generering, varsel-tersklene.

## Relevant files
- `client/src/pages/admin/_shell/Fronter.tsx`
- `client/src/pages/admin/_routes.ts`
- `server/middleware/auth.ts`
- `server/scheduler/index.ts`
- `server/services/billing/invoice-service.ts`
- `server/services/billing/pdf.ts`
- `server/email.ts`
- `shared/schema/billing.ts`
- `shared/schema/fronts.ts`
