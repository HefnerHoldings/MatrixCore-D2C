# Modul J — Compliance + tilgjengelighet fullføres

## What & Why
Tier-1-blokker før første eksterne SaaS-kunde. consent_log og audit-logger eksisterer. Gjenstående er GDPR DSR-flow (juridisk krav), full cookie-banner-orchestrator, WCAG 2.2-skann av storefronts, data-residency-valg pr. tenant, og DPA-håndtering.

## Done looks like
- Kunde kan be om data-eksport via storefront → automatisk pipeline samler all PII på tvers av tabeller → leverer signert ZIP innen 30 dager.
- Kunde kan be om sletting → automatisk pipeline anonymiserer på tvers av tabeller (med respekt for regnskaps-retensjon) → bekrefter til kunden.
- Cookie-banner-orchestrator viser tenant-tilpasset banner med faktiske kategorier som styrer hvilke trackings-pixels som laster.
- WCAG 2.2-skann kjøres nattlig pr. storefront-front med rapport i admin.
- Data-residency velges per tenant ved opprettelse (EU eller US) og håndheves i lagrings-laget.
- DPA-mal eksponeres pr. integrasjon og signeres ved aktivering.
- Modul-kortet viser "Levert" for J.

## Out of scope
- HIPAA / FedRAMP-sertifisering.
- Aktiv data-overføring mellom residency-regioner.

## Steps
1. **GDPR DSR-flow (eksport)** — Kunde-initiert request (selvbetjent eller via support), scheduler-jobb samler PII fra alle relevante tabeller, krypterer ZIP, leverer via signert link, audit-spores.
2. **GDPR DSR-flow (sletting)** — Anonymiserings-pipeline som respekterer regnskaps-retensjon (faktura forblir, kunde-PII anonymiseres), audit + bekreftelse.
3. **Cookie-banner-orchestrator** — Sentral tag-manager-stil komponent som kobler consent-status til pixel-lasting, redigerbar pr. tenant.
4. **WCAG 2.2-skann** — Puppeteer + axe-core kjør nattlig pr. front, rapport i admin med prioriterte regresjoner.
5. **Data-residency-valg** — Region-felt på tenant, lagrings-laget respekterer (Postgres replica + object storage region).
6. **DPA-håndtering** — Mal pr. integrasjon, signering ved aktivering, audit-spor.
7. **Oppdater modul-katalogen** — Status "Levert".

## Relevant files
- `shared/schema/` (DSR-requests, consent)
- `server/services/compliance/`
- `docs/utvidelsesmuligheter-backend.md:159-167`
- `client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`
