# GA4 — dedikert oppkoblingsflate i admin

## Mål
GA4-data brukes i `AnalyseDashboard.tsx`, men selve OAuth-oppkoblingen mot Google Analytics er ikke eksponert som en admin-flyt. Brukerne må i dag gå via Google Search Console-innstillinger for å koble til, og det er ingen klar måte å frakoble eller bytte property.

## Scope
1. Ny seksjon "GA4" under Koblinger-hub eller utvid eksisterende kobling-kort.
2. **Status-kort**: koblet/ikke-koblet, valgt property-navn, siste sync-tid, antall rader importert siste 24 t.
3. **Koble til Google**-knapp: starter OAuth-flyten (Google Analytics scope: `https://www.googleapis.com/auth/analytics.readonly`).
4. **Property-velger**: dropdown med alle tilgjengelige properties fra `GET /api/ga4/properties`. Lagring via `POST /api/ga4/select-property`.
5. **Manuell sync**-knapp: kaller `POST /api/ga4/sync` og viser progress.
6. **Frakoble**: knapp som sletter lagrede tokens og property-innstillinger (krever nytt endepunkt `DELETE /api/ga4/connection`).
7. **Sync-historikk**: tabell med siste 30 dager (dato, antall rader, varighet, feil hvis noen). Krever endepunkt `GET /api/ga4/sync-history`.

## Backend-endringer
- `DELETE /api/ga4/connection` — sletter tokens fra `dashboard_settings.ga4_oauth_tokens` og property-konfig.
- `GET /api/ga4/sync-history` — returnerer siste 30 sync-kjøringer fra `ga4_daily_metrics` eller dedikert sync-log.

## Hooks
- `useGa4Status` (med refetch hver 60 s)
- `useGa4Properties`
- `useSelectGa4Property`
- `useTriggerGa4Sync`
- `useDisconnectGa4`
- `useGa4SyncHistory`

## Akseptanse
- Klikk på "Koble til Google" starter OAuth, etter ferdig redirect tilbake til siden viser den koblet status.
- Velge property → property-navn vises og data hentes inn på AnalyseDashboard.
- Frakoble → status går til "ikke koblet", AnalyseDashboard viser tom-tilstand.
- Sync-historikk viser ekte rader fra database.

## Filer som berøres
- `client/src/pages/admin/_shell/Ga4Konfig.tsx` (ny) eller utvidet `KoblingerHub.tsx`
- `client/src/hooks/useAdminApi.ts`
- `server/routes/analytics.ts`
