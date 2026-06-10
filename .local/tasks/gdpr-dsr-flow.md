# GDPR DSR-flow

## What & Why
GDPR Data Subject Request-flow er siste Tier 1-blokker før første eksterne SaaS-kunde. Kunder må kunne be om eksport eller sletting av sine personopplysninger, og MatrixCORE må kjøre dette automatisk på tvers av tenants. Juridisk krav, ikke valgfritt.

## Done looks like
- Sluttkunde kan be om data-eksport eller sletting fra `/min-side` på enhver storefront.
- Admin ser DSR-køen i en ny fane i admin-shellen, kan se status (mottatt → behandlet → ferdig) og laste ned eksport-pakke.
- Eksport-pakke er ZIP med JSON for kunde-profil, ordrer, kommunikasjon, samtykker, tracking-events.
- Sletting maskerer PII i alle tabeller (kunder, ordrer, kommunikasjon, fraud-data, tracking) og beholder finansielle records anonymisert i 5 år (regnskapslov).
- DSR-action er audit-logget med `actor`/`reason`/`timestamp`.
- Auto-respons-frist: 72 timer mottak-bekreftelse, 30 dager fullført (GDPR art. 12).

## Out of scope
- Cookie-banner-orchestrator (egen leveranse under J).
- WCAG-skann (egen leveranse).
- Data-residency-valg (egen leveranse).

## Steps
1. **Datamodell** — `dsr_requests`-tabell med tenant/kunde-ref, type (export/erase), state, timestamps, audit-link. Ny `shared/schema/gdpr.ts`.
2. **Storefront API** — `POST /api/storefront/v1/me/dsr` (begge typer), `GET /me/dsr/:id` for status, signed download-link for eksport.
3. **Admin DSR-kø** — Ny side under "Drift" i NerveShell: liste, drawer med detaljer, manuell godkjenning før sletting, override-policy.
4. **Eksport-worker** — Bygger ZIP fra alle tabeller med kunde-PII, lagrer i privat object-storage med TTL 30 dager.
5. **Slettings-worker** — Maskerer PII (e-post→hashed, tlf→null, navn→"Slettet kunde"), tom kommunikasjons-historikk, beholder ordre-summer for regnskap. Idempotent.
6. **E-post-mal** — Mottak-bekreftelse + ferdig-varsel via Resend, per-front branding.
7. **Multi-tenant scoping** — DSR-kø respekterer `req.tenantContext`, ingen cross-tenant lekkasje. Audit-logg inkluderer tenant_id.
8. **Tester** — Vitest dekker eksport-bygging, sletting-maskering (snapshot før/etter), 72-timer-SLA-reminder.

## Relevant files
- `shared/schema/multi-tenant.ts`
- `server/middleware/tenant-scope.ts`
- `client/src/pages/admin/_shell/`
- `server/services/audit/`
- `client/src/pages/min-side/`
