# Storefront-deploy UI-forbedringer

## What & Why
Storefront-deploy-siden er drift-teamets mest kritiske kontrollpanel, men har vokst til 1900+ linjer i én komponent med hardkodede norske tekster, ingen auto-refresh på live-status og to nesten like historikk-tabeller. Drift mister live-overblikk ved nedetid fordi siden bare oppdateres ved manuell klikk, og e-post/SMS-mottakere kan legges inn uten validering mot verifisert avsender.

## Done looks like
- Alle synlige tekster på siden er oversatt til norsk og engelsk via i18n (språk-bytte i toppbar bytter alt).
- Live-probe-status oppdateres automatisk hvert 30. sekund når panelet er synlig — drift ser endringer uten å trykke noe.
- Når `STOREFRONT_PUBLIC_URL` mangler, viser banneren konkret hvordan man fikser det med en lenke til Setup-wizard.
- Restart-historikk og Audit-logg er konsolidert til én tidslinje med filter-chips (Restart / Konfig / Test / Helse).
- Hver rad i den konsoliderte tidslinjen har en "Rull tilbake til denne konfigen"-knapp på konfig-endringer; klikk reverserer `system_settings` og trigger restart.
- Komponenten er splittet i ett underpanel per fil (RestartBanner, ProbePanel, HealthSettingsPanel, EscalationPanel, ConfigPanel, TimelinePanel, LegacyForwardsPanel) under `client/src/pages/admin/_shell/storefront-deploy/`.
- Header viser hvilken front-slug konfigen styrer (f.eks. "Du redigerer: Ditt Produkt / royal-tan").
- Eskalerings-mottakere validerer at e-post-domenet matcher en verifisert Resend-avsender og viser advarsel hvis ikke.

## Out of scope
- Per-front deploy-konfig (egen oppgave senere — krever schema-migrasjon fra `system_settings` til `fronts.deploy_config`).
- Persistering av V1 legacy-tellere (egen task — server-arbeid).
- 7d uptime-trendgrafer.

## Steps
1. **Splitt komponent** — Flytt hvert panel til egen fil under `storefront-deploy/`, behold offentlig API (`<StorefrontDeploy/>` default-eksport) intakt. Ingen funksjonsendringer i denne stegen.
2. **i18n-migrasjon** — Bytt alle hardkodede strenger til `t("storefrontDeploy.<key>")`-kall, legg til nøkler i nb.json og en.json (admin-auto-oversetter fyller ut engelske som er like norske).
3. **Auto-refresh på probe** — Sett `refetchInterval: 30000` på probe-query når panelet er synlig (bruk `useIsTabActive` eller `document.visibilityState`).
4. **Dev-hjelp på STOREFRONT_PUBLIC_URL-banner** — Når env-var mangler, vis lenke til Setup-wizard og kort kommando for å sette den lokalt.
5. **Konsolider tidslinje** — Slå sammen Restart-historikk + Audit-logg til ett `<TimelinePanel/>` som leser begge kilder, sortert kronologisk, med chips for filter på type.
6. **Rollback-knapp** — På konfig-endrings-rader i tidslinjen, vis "Rull tilbake"-knapp som POST-er til nytt endepunkt (eller gjenbruker eksisterende `PUT /api/admin/storefront-deploy` med snapshot fra audit-loggen).
7. **Front-slug-header** — Hent aktiv front-slug fra konfig og vis i panel-header.
8. **Eskalerings-validering** — Hent verifiserte Resend-avsendere via eksisterende endepunkt og marker e-post-rader hvor domenet ikke matcher.

## Relevant files
- `client/src/pages/admin/_shell/StorefrontDeploy.tsx`
- `client/src/i18n/locales/nb.json`
- `client/src/i18n/locales/en.json`
- `client/src/lib/queryClient.ts`
- `shared/schema/fronts.ts`
- `server/routes/admin-storefront-deploy.ts`
