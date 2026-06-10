# Ordre-arkitektur T1: Setup-wizard + multi-front-fundament

## What & Why
Etablerer grunnmuren hele ordre-/betalings-arkitekturen hviler på: multi-front-modellen (én bakside, mange fronter), setup-wizard for førstegangs-konfigurasjon, og dokumentasjons-skjelett som alle senere oppgaver bygger videre på. Fjerner samtidig den eksisterende 500-feilen i ordre-statistikk.

Dette er fase 0+1 i den 13-fase-planen som er iterert frem over fem brukerrunder. Uten denne kan ingen senere oppgave fungere — det finnes ikke noe sted å lagre firma-info, faktura-detaljer, tracking-IDs eller per-front-overstyringer.

## Done looks like
- Admin kan kjøre gjennom et 10-stegs setup under matrixcore-hub og fylle inn firma-default, faktura-default, regnskaps-default, e-post-/SMS-avsendere, kreditt-regler, svindel-policy, samt opprette første front
- Setup-fremdrift vises som banner i admin-shell hvis ufullstendig
- En `fronts`-tabell finnes med minst én front, og admin kan opprette flere med ulik branding/firma/tracking-IDs
- Plattform-modus-bryter (woocommerce-only / hybrid / standalone) finnes i innstillinger og respekteres i ordre-listen
- 500-feil i `getOrderStats` er fikset
- Ordrer, abonnement, fakturaer og e-post-utbox har `frontId`-kolonne med fungerende fallback til default-front
- Dokumentasjons-mappe `docs/architecture/` er opprettet med skjelett-filer som senere oppgaver oppdaterer

## Out of scope
- Faktura-utstedelse (T2)
- 3PL-integrasjon (T2)
- Regnskaps-bokføring (T2)
- E-post-utsendinger med innhold (T3)
- Checkout-fasade for kunder (T4)
- Identitets-graf og SMS-verifisering (T4)
- Kreditt-regelmotor med live-sjekk (T4)
- PSP-konnektorer (T5/T8)
- Kunde-360-utvidelse (T6)
- Rapporter og SAF-T (T7)

## Steps
1. **Dokumentasjons-skjelett** — Opprett `docs/architecture/` med filer for oversikt, multi-front, datamodell, checkout, faktura, 3PL, regnskap, identitet/svindel, tracking-firewall, kreditt, rapporter, PSP-mønster, og en egen guide for hvordan en utvikler oppretter en ny front uten å knekke noe. Fyll oversikt + multi-front + datamodell-skjelett før koding starter.
2. **Datamodell for fundament** — Legg til schema for `system_settings`, `fronts`, `company_profiles`, `tracking_profiles`, `email_sender_profiles`, `terms_versions`, `customer_consents`, `payments`. Legg til `frontId`, `paymentMethod`, `paymentStatus` på orders, og `frontId` på subscriptions/invoices/email_outbox/customer_consents. Skriv migrasjon med default-front og default-firma som backfill.
3. **Storage- og service-lag** — Utvid `IStorage` med CRUD for hver ny tabell. Implementer mot Drizzle. Lag `front-resolver`-tjeneste som gir riktig konfigurasjon per ordre/request basert på frontId med fallback til system_settings.
4. **Fiks getOrderStats 500-feil** — Diagnostiser og fiks den eksisterende bug-en, dokumenter årsaken kort i datamodell-doks.
5. **Setup-wizard UI** — Bygg 10-stegs wizard under matrixcore-hub som ny side `Setup` med rute `matrixcore/setup`. Hvert steg er egen rute-segment, lagrer fortløpende, kan hoppes over og gjenopptas. Bruk `system_settings.setupProgress` (jsonb) for fremdrift.
6. **Setup-helse-banner** — Vis banner i admin-shell når oppsett er ufullstendig, med direkte lenke til neste manglende steg. Endepunkt `/api/setup/health` returnerer per-modul status.
7. **Front-administrasjon** — Bygg side under matrixcore-hub for å liste/opprette/redigere fronter med felter for slug, domene, branding, firma-overstyring, tracking-profil, e-post-/SMS-avsender, tilatte betalingsmetoder, default checkout-type.
8. **Plattform-modus-bryter** — Legg til modus-velger (woo-only/hybrid/standalone) i Innstillinger. Konsekvenser i ordre-listen: standalone skjuler Woo-kolonner, woo-only skjuler interne-ordre-knapper.
9. **Front-kontekst i request-pipeline** — Middleware som leser host/subdomene/header og setter `req.front` slik at alle senere endepunkter kan referere til aktiv front. Default-front brukes for admin-anrop uten kontekst.
10. **Dokumentasjons-oppdatering ved ferdig** — Oppdater `docs/architecture/00-overview.md`, `01-multi-front.md`, `02-data-model.md` og guide for ny-front-opprettelse med faktiske endepunkter, tabellstruktur, migrasjonsstier og admin-flyter slik bygget. Inkluder ER-diagram (mermaid) for fundamentet og sekvens-diagram for setup-flyten. Oppdater `replit.md` med kort referanse til arkitektur-doksen.

## Architectural constraints
- **Multi-front på datalag, ikke i UI-kode**: ingen `if (front === 'royal-tan')` i komponenter — all per-front-konfigurasjon hentes fra databasen via `front-resolver`.
- **Backward compat**: eksisterende ordre/abo uten frontId backfilles til default-front. Ingen NOT NULL uten DEFAULT i migrasjonen.
- **Setup-wizard er ikke-blokkerende**: alle steg kan hoppes over, men ordre kan ikke gå til "live"-status før påkrevde steg er ferdig.
- **Hub-plassering**: alt setup, firma, fronts ligger under `matrixcore`-hub. Ikke under nettbutikk eller koblinger.
- **Fraud-graf krysser fronter**: `customers`-tabellen får IKKE frontId — kunder deles på tvers slik at svindel-deteksjon ser hele bildet.

## Relevant files
- `shared/schema/orders.ts`
- `shared/schema/system.ts`
- `shared/schema/core.ts`
- `server/storage/orders.ts:178`
- `server/storage/system.ts`
- `server/routes/admin-settings.ts`
- `server/services/billing-adapter.ts`
- `client/src/pages/admin/_routes.ts`
- `client/src/pages/admin/_shell/Innstillinger.tsx`
- `client/src/pages/admin/_shell/OrgProfil.tsx`
- `client/src/pages/admin/_shell/DomenerLokaler.tsx`
- `client/src/pages/admin/_shell/Ordre.tsx`
- `replit.md`
