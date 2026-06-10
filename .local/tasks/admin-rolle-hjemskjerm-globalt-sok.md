# Hjemskjerm per rolle og globalt søk

## What & Why
I dag åpner alle admin-brukere det samme dashboardet (EcomKommandoSentral) uavhengig av rolle. En markedsfører vil ha kampanje-puls øverst, en lager-ansvarlig vil ha lager- og ordre-status, en superadmin vil ha drift-helse. Vi har `usePermissions` med roller (superadmin / admin / editor / marketer / viewer) og en `GlobalSearch`-komponent (Cmd+K) som per i dag bare dekker seksjoner, ordre, artikler og kunder. Vi vil at hver rolle får en hjemskjerm tilpasset jobben sin, og at Cmd+K dekker mer (produkter, kunder, ordrer, abonnement, varsler, hurtighandlinger).

## Done looks like
- Når en bruker logger inn på admin og ikke har en spesifikk side i URL-en, lander de på en hjemskjerm tilpasset rollen sin:
  - **superadmin**: drift-helse, varsler, plattform-KPI-er, snarveier til alle hubs.
  - **admin**: dagens ordrer, smart inbox, fraud-saker, abonnement-puls.
  - **marketer**: kampanje-puls, annonse-spend, landingsside-konvertering, A/B-tester.
  - **editor**: artikkel-kø, SEO-flagg, innholds-kalender.
  - **viewer**: lese-vennlig KPI-oppsummering uten handlinger.
- Ikke-teknisk admin kan tilpasse rekkefølgen på widgetene per rolle på en ny **"Hjemskjerm-oppsett"**-side (drag-and-drop), lagret per organisasjon.
- Cmd+K-paletten dekker minst: navigasjon, ordrer, kunder, produkter, abonnement, smart-inbox-signaler, hurtighandlinger ("Ny ordre", "Pause front", "Send testmail"), og siste 10 åpnede sider.
- Globalt søk har debounced server-spørring (`/api/admin/global-search`) som returnerer typede treff med riktig rute og front-tilhørighet; respekterer rolle-filteret.
- Recent / favoritt-snarveier lagres per bruker i `admin_user_prefs`.

## Out of scope
- AI-natur-språk-søk (Orb-widget eksisterer allerede separat).
- Tilpasning per individuell bruker; rolle-nivå holder i denne runden.

## Steps
1. **Schema:** ny tabell `admin_home_layouts` (orgId, role, widgets[]) og `admin_user_prefs` (userId, recentRoutes[], favorites[]).
2. **Widget-katalog** med 12–15 navngitte widgets (issues-inbox, ordre-puls, fraud, abonnement, drift-helse, kampanje-puls, annonse-spend, artikkel-kø osv.), hver gated på rolle-permissions.
3. **HjemskjermRouter**: ny komponent som ved tom under-rute leser rolle-layout og rendrer widget-grid; default-layouts seedet per rolle.
4. **Hjemskjerm-oppsett**-side under MatrixCore: drag-and-drop-editor, forhåndsvisning per rolle, "Tilbakestill til standard"-knapp.
5. **Utvid GlobalSearch** med fanene Produkter, Abonnement, Smart-inbox, Hurtighandlinger; legg til server-endepunkt med rolle-/front-filter og 50 ms debounce.
6. **Recent/favoritter:** logg sist åpnede ruter i sidebar-klikk, expose som "Nylig"-fane i Cmd+K.
7. **Tester:** rolle-isolasjon (marketer ser ikke superadmin-widgets), hjemskjerm-layout-CRUD-authz, global-search returnerer kun front-scopede treff, snapshot-test på default-layouts.

## Relevant files
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/pages/admin/_shell/EcomKommandoSentral.tsx`
- `client/src/pages/admin/_routes.ts`
- `client/src/components/admin/GlobalSearch.tsx`
- `client/src/pages/admin/_shell/KommandoPalett.tsx`
- `client/src/hooks/usePermissions.ts`
- `shared/permissions.ts`
- `shared/schema/admin-modules.ts`
- `shared/feature-catalogs/admin-modules.ts`
