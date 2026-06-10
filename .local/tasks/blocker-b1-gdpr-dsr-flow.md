# GDPR DSR-flow ferdig + selvbetjenings-UI (J)

## What & Why
Juridisk blokkerer for å selge MatrixCORE som SaaS til eksterne kunder. Export- og slett-pipelinen finnes som worker, men sluttkunde-UI og admin-godkjenning er ikke ferdig.

## Done looks like
- Sluttkunde kan be om sin data (eksport) eller sletting fra `/min-side` på enhver storefront
- Eksport leverer komplett JSON+CSV-pakke (profil, ordre, kommunikasjon, samtykker, atferd-events) via signert nedlastings-lenke (utløp 7 dager)
- Sletting går gjennom 30-dagers grace-periode med varsel, kan kanselleres
- Etter grace: PII anonymiseres, ordre beholdes med pseudonymisert kunde-id (regnskaps-krav), audit-logg bevares
- Admin har egen kø der DSR-forespørsler kan godkjennes/avvises manuelt, med begrunnelse
- Data Processing Agreement (DPA) genereres automatisk for hver ny tenant
- Cookie-banner-orchestrator: tenant kan definere kategorier, sluttkunde får faktisk consent-styring som påvirker tracking

## Out of scope
- Full WCAG-skann (egen oppfølging — vi har varslings-policy fra før)
- Data-residency-valg pr. region (kommer i Edge-gate-fase)

## Steps
1. **DSR-domene-modell** — Tabell `dsr_requests` med type, status, requested_at, grace_until, fulfilled_at, requester-id, audit-logg per state-overgang.
2. **Eksport-pipeline-ferdigstilling** — Bygg ferdig `export-worker.ts`: samle PII fra alle relevante tabeller, generer ZIP, last opp til object-storage, signert URL.
3. **Slette-pipeline** — Anonymiserings-jobb som tråler tabeller med kjent PII-felt-katalog, beholder ordre/økonomi med pseudonym.
4. **Sluttkunde-UI** — Min-side får "Last ned mine data" og "Slett min konto" med tydelig forklaring og bekreftelse.
5. **Admin-kø** — Ny side i Compliance-modulen som lister DSR-forespørsler, lar admin godkjenne/avvise, viser pakke-status.
6. **Cookie-banner-orchestrator** — Tenant-konfig for kategorier + samtykker, ny `consent.js`-modul i drop-in-bundle (A4) som håndterer banner og setter scope for tracking.
7. **DPA-generator** — Mal som auto-fylles med tenant-detaljer ved onboarding, lagres i tenant-dokumenter.

## Relevant files
- `server/services/compliance/`
- `shared/schema/`
- `client/src/pages/admin/_shell/matrixcore/Compliance.tsx`
- `client/src/pages/min-side/`
