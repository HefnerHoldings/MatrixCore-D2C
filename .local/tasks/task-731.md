---
title: Rydd opp i tre dupliserte sider under Koblinger
---
# Rydd opp i Koblinger: tre sider finnes både som standalone og som hub-fane

## Problem
Under Koblinger-huben finnes tre admin-sider som er bygd to ganger:

1. **API-nøkler** — egen komponentfil `_shell/ApiNokler.tsx` finnes,
   men sidebar-lenken `apinokler` peker til en fane inne i
   `KoblingerHub.tsx` (`/admin/koblinger/apinokler`).
2. **Webhooks** — egen komponentfil `_shell/Webhooks.tsx` finnes,
   men sidebar-lenken `webhooks` peker til en fane inne i
   `KoblingerHub.tsx` (`/admin/koblinger/webhooks`).
3. **Sync-logg** — egen komponentfil `_shell/SyncLogg.tsx` finnes,
   men sidebar-lenken `synclog` peker til en fane inne i
   `KoblingerHub.tsx` (`/admin/koblinger/synclog`).

Det betyr at vi har to versjoner av samme funksjon. Ingen vet
hvilken som faktisk vedlikeholdes, og en endring i den ene blir
ikke synlig i den andre.

## Hva som må gjøres

Steg 1: Sjekk hvilken versjon som er den nyeste/mest komplette
av hvert par (standalone-side eller hub-fane).

Steg 2: For hver av de tre: behold bare én. To rimelige strategier:
- **A.** Behold standalone-siden, og fjern fanen fra
  `KoblingerHub.tsx`. Pek `HUB_ROUTES.koblinger.<slug>` til
  standalone-komponenten i stedet for `KoblingerHub`.
- **B.** Behold hub-fanen, og slett standalone-filen.

Anbefaling: Velg samme strategi for alle tre. Hub-fane-løsningen
gir konsistent navigasjon (samme tab-bar over alle koblinger-sider),
så B er sannsynligvis riktig — men det krever sjekk av om
standalone-versjonene har funksjoner som hub-fanen mangler.

Steg 3: Hvis B velges: slett `_shell/ApiNokler.tsx`,
`_shell/Webhooks.tsx`, `_shell/SyncLogg.tsx`. Også
`_shell/ApiNokkelDetaljDrawer.tsx` og
`_shell/WebhookDetaljDrawer.tsx` må sjekkes — de kan fortsatt
brukes av hub-fanen.

Steg 4: Hvis A velges: oppdater `HUB_ROUTES.koblinger` så slugene
`apinokler`, `webhooks`, `synclog` peker til de standalone
komponentene. Fjern de tilsvarende fane-tabene fra
`KoblingerHub.tsx`. Fjern ubrukte hjelper-komponenter som ikke
trengs lenger.

## Filer som berøres
- `client/src/pages/admin/_routes.ts`
- `client/src/pages/admin/_shell/KoblingerHub.tsx`
- `client/src/pages/admin/_shell/ApiNokler.tsx` (sannsynlig sletting)
- `client/src/pages/admin/_shell/Webhooks.tsx` (sannsynlig sletting)
- `client/src/pages/admin/_shell/SyncLogg.tsx` (sannsynlig sletting)
- `client/src/pages/admin/navBridge.ts` (hvis lenker må omdirigeres)

## Akseptanse
- Hver av de tre funksjonene finnes på nøyaktig ett sted.
- Sidebar-lenken navigerer til den gjenstående versjonen.
- Ingen død kode i `_shell/` for slettede varianter.
- Beslutningen (A eller B for hver) er dokumentert i merge-notatet.

## Ut av scope
- Forbedringer i selve funksjonaliteten (filter, eksport osv.).
- Endringer på andre sider under Koblinger (Tjenester, Tracking-veiviser,
  GA4 osv.) — de er allerede entydige.