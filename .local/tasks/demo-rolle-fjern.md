# Erstatt Demo-rolle med ekte auth

## What & Why
`_demoRolle.tsx` lagrer en "admin"/"bruker"-rolle i `localStorage` som styrer om refusjons- og slett-knapper vises i `RefusjonsWizard.tsx` og `OrdreDetaljDrawer.tsx`. Dette er en sikkerhetsrisiko: en hvilken som helst bruker kan endre `localStorage` og låse opp admin-handlinger i UIet (selv om backend-API kanskje blokkerer, gir det falsk opplevelse av tilgang). Skal byttes til ekte rolle-sjekk fra session via `useAdminMe()`.

## Done looks like
- Knapp-synlighet styres av faktisk admin-rolle returnert fra backend (`useAdminMe()`)
- Backend `/api/admin/me` returnerer rolle-felt (admin/superadmin/operatør) hentet fra session
- `_demoRolle.tsx` er slettet, `DemoRolleToggle`-knappen er borte fra alle skjermer
- Ingen referanser til `useDemoRolle` eller `DemoRolleToggle` igjen i koden
- Refusjons-/slett-knapper vises kun for brukere med riktig rolle, deaktivert med tooltip ellers

## Out of scope
- Endringer i selve auth-flyt eller session-system
- Granulær permission-modell (kun admin/non-admin nå)
- Audit-logg for rolle-endringer

## Steps
1. **Backend rolle-eksponering** — Sørg for at `/api/admin/me` returnerer brukerens rolle (sjekk om feltet allerede finnes; legg til hvis ikke).
2. **Lag `useAdminRole`-hook** — Liten wrapper rundt `useAdminMe()` som returnerer `{ rolle, kanRefundere, kanSlette }` basert på rolle-felt.
3. **Refaktorer call-sites** — Erstatt `useDemoRolle()`-kall i `RefusjonsWizard.tsx` og `OrdreDetaljDrawer.tsx` med den nye hooken. Fjern `DemoRolleToggle`-render.
4. **Slett `_demoRolle.tsx`** — Verifiser at typecheck passerer og ingen importer er igjen.

## Relevant files
- `client/src/pages/admin/_shell/_demoRolle.tsx`
- `client/src/pages/admin/_shell/RefusjonsWizard.tsx`
- `client/src/pages/admin/_shell/OrdreDetaljDrawer.tsx`
- `client/src/hooks/useAdminMe.ts`
- `server/routes/admin-me.ts`
