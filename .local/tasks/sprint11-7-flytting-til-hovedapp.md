# Endelig flytting INN i hovedappen

## What & Why
Etter at alle 5 hub-er er migrert til ekte data i sandkassen, flytt det ferdige
admin-shellet inn i hovedappen slik at `/admin` rendrer det direkte — ikke via
sandkasse-iframe. Dette er sluttsteinen som gjør at brukerne ser den nye plattformen
når de logger inn på prod.

## Done looks like
- Alle migrerte hub-sider er kopiert/flyttet fra
  `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/` til
  `client/src/pages/admin/` med riktig mappe-organisering per hub:
  - `client/src/pages/admin/_shell/` — NerveShell + felles komponenter.
  - `client/src/pages/admin/nettbutikk/` — alle Nettbutikk-sider.
  - `client/src/pages/admin/innhold/` — alle Innhold-sider.
  - `client/src/pages/admin/marked/` — alle Marked-sider.
  - `client/src/pages/admin/koblinger/` — alle Koblinger-sider.
  - `client/src/pages/admin/matrixcore/` — alle MatrixCore-sider.
- `useAdminApi.ts` flyttet til `client/src/hooks/useAdminApi.ts` og brukes både fra
  hovedappen og (fortsatt) sandkassen via shared import-sti.
- React Router / wouter-routes oppdatert i `client/src/App.tsx` slik at:
  - `/admin` → MatrixCorePanel (Start) som default landings-side.
  - `/admin/:hub` → respektiv hub-startside.
  - `/admin/:hub/:page` → spesifikk side i hub.
  - Eksisterende `/admin/*`-ruter som ikke er erstattet, slettes eller
    redirect-mappes til nye ruter.
- Eksisterende admin-sider i `client/src/pages/admin/` som er erstattet, fjernes
  (rydder opp gamle filer).
- Sandkassen beholdes som design-laboratorium men markeres som "design-only" i en
  README — produksjonsbruker går nå mot hovedappen.
- `replit.md` oppdatert med ny seksjon "Admin-shell i hovedappen — sluttilstand".
- Browser-konsoll viser ingen feil, alle ruter laster, og end-to-end-test (login →
  navigér gjennom alle 5 hub-er) går rent.

## Out of scope
- Nye funksjoner i admin-shellet (kun flytting + ruting).
- Endringer i autorisering / requireAdmin (allerede på plass).
- Sandkassen slettes ikke — den beholdes for fremtidig design-iterasjon.

## Steps
1. **Etabler ny mappestruktur** — opprett `client/src/pages/admin/{_shell,nettbutikk,
   innhold,marked,koblinger,matrixcore}/` og flytt `_shell.tsx` + felles komponenter.
2. **Flytt + tilpass per hub** — kopier hver hubs sider fra sandkassen til riktig
   under-mappe, oppdater import-stier, og fjern sandkasse-spesifikke wrappere.
3. **Flytt datalag** — `useAdminApi.ts` fra sandkassen til
   `client/src/hooks/useAdminApi.ts` (eller til `shared/hooks/` hvis vi vil at sandkassen
   også skal kunne bruke samme fil).
4. **Oppdater ruting** — definer alle admin-ruter i `client/src/App.tsx` med wouter,
   inkludert default-redirect fra `/admin` til MatrixCorePanel.
5. **Slett gamle admin-sider** — fjern eksisterende
   `client/src/pages/admin/*.tsx`-filer som er erstattet.
6. **End-to-end-verifisering** — login som admin, navigér gjennom alle 5 hub-er,
   bekreft ingen konsoll-feil, ingen 404, ingen hardkodet mock-data synlig.
7. **Architect-review** — full review av flyttingen, fokus på import-stier, ruting og
   at ingen hub mister funksjonalitet i overgangen.

## Relevant files
- `client/src/App.tsx`
- `client/src/pages/admin/`
- `client/src/hooks/`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/_shell.tsx`
- `artifacts/mockup-sandbox/src/hooks/useAdminApi.ts`
- `replit.md`
