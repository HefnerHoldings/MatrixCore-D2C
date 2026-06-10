# Markedsføring UI-rens og døde knapper

## What & Why

Markedsføring-huben har fire synlige hull i UI-overflaten som hver for seg er små, men sammen får den til å føles uferdig. Vi lukker dem som én sammenhengende UI-pakke siden alt ligger i admin-shellen og deler samme komponent-tre.

## Done looks like

- Når en redaktør går gjennom kampanje-veiviseren og klikker «Fullfør» blir det opprettet en faktisk kampanje som dukker opp i Annonser-listen og i Markedsplassen-oversikten.
- «Godkjenn»-knappene i Ad Creative Studio flytter den valgte kreativen til status «Godkjent» og synlig i Annonser med ferskt cache.
- Sidebaren under «Markedsføring» viser ekte antall aktive kampanjer (ikke teksten «· 14»).
- Annonse-DNA-siden viser faktisk creative-intelligence-data i stedet for det 38-linjers stub-kortet.

## Out of scope

- Push av kreativer til Meta/Google (egen oppgave).
- Endring av meldings-flow-strukturen (egen oppgave).
- Cross-front-kopiering av kampanjer (egen oppgave).

## Steps

1. **Wire kampanje-veiviseren til faktisk lagring** — siste steg i veiviseren skal POSTe et komplett objekt og lukke modalen ved suksess, vise feil ved problemer. Invalider relevante lister.
2. **Aktiver godkjenn-/avvis-knappene i Ad Creative Studio** — gi dem reelle handlere som mutater status og refresher Annonser-listen.
3. **Live KPI i sidebaren** — bytt den hardkodede strengen ut med et tall fra eksisterende marketing-stats-endepunkt, med trygg fallback.
4. **Bygg ut Annonse-DNA-siden** — fyll den med ekte data fra creative-intelligence-tjenesten (variant-grupper, vinnende motiver, score-trend), slik at den ikke lenger føles som et placeholder-kort.

## Relevant files

- `client/src/pages/admin/_shell/KampanjeWizard.tsx`
- `client/src/pages/admin/_shell/AdCreativeStudio.tsx:325-345`
- `client/src/pages/admin/_shell/AnnonseDna.tsx`
- `client/src/pages/admin/_shell/MarkedsPlassen.tsx`
- `client/src/pages/admin/_shell/_shell.tsx:980-985`
- `client/src/hooks/useAdminApi.ts`
- `server/routes/ads.ts`
- `server/routes/marketing-center.ts`
