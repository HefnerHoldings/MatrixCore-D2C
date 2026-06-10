# Koblinger-sidebar-rydding

## What & Why
I sidebar-en under Koblinger ser admin åtte lenker (`butikker`, `landings`, `kanaler`, `import`, `webhooks`, `apinokler`, `synclog`, `koblinger-helse-feil`) som alle peker til samme `KoblingerHub`-komponent. Det skaper inntrykk av åtte sider, men de er én side med URL-filtre. Det gir tomme klikk og forvirring. Vi rydder navigasjonen og viser ærlig hva som faktisk er tilgjengelig.

## Done looks like
- Én tydelig "Oversikt"-lenke under Koblinger som åpner `KoblingerHub`-flaten.
- Filtre/faner for butikker, landings, kanaler, import, webhooks, API-nøkler, sync-logg og helse-feil ligger inne på selve oversikts-siden som klikkbare faner — ikke som separate sidebar-lenker.
- URL-strukturen beholdes (`/admin/koblinger/butikker` osv. virker fortsatt) så bookmarks ikke knekker; men sidebar-en ruller dem opp i ett.
- Helse-feil-tellen som var sidebar-snarvei vises som badge på "Oversikt"-lenken når det finnes uleste feil.

## Out of scope
- Splitte hub-komponenten i flere reelle sider — kun rydde sidebar.
- Endre selve dataene eller endepunktene under hub-en.

## Steps
1. Reduser sidebar-rader under Koblinger til faktiske unike sider + én "Oversikt"-lenke.
2. Legg fane-bryter på `KoblingerHub` som speiler URL-filteret slik at de gamle URL-ene fortsatt virker.
3. Vis helse-feil-badge på "Oversikt"-lenken basert på eksisterende helse-sjekk-data.

## Relevant files
- `client/src/pages/admin/_routes.ts:200-240`
- `client/src/pages/admin/_shell/KoblingerHub.tsx`
- `client/src/pages/admin/_shell/_shell.tsx`
