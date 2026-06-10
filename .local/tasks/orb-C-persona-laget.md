# Orb persona og kontekst

## What & Why
Orben kjenner ikke brukeren eller konteksten utover hub-bytte. Vi gir den et tynt persona-lag: tid-på-dag-tint i idle, en "velkommen tilbake"-tilstand etter inaktivitet, brukerens initialer subtilt synlige ved hover, og front-tint som henter primærfarge fra aktiv front (ikke bare hub). Dette gjør orben mer personlig uten å være påtrengende.

Tasken eksponerer en ren API (`useOrbPersona`) som integrasjons-tasken plugger inn i canvas via refs.

## Done looks like
- Ny `useOrbPersona()` hook returnerer: `idleTint` (lett varmere morgen, kjøligere kveld, dempet etter 21:00), `welcomeBack` (true i 4 sekunder etter retur fra > 30 min inaktivitet), `userInitials` (string), `frontTint` (henter primary-farge fra aktiv front-data, fallback til hub-tint).
- Ny eller utvidet endepunkt returnerer `lastActiveAt` og brukerens visnings-initialer for innlogget admin.
- Inaktivitets-deteksjon basert på document visibility + siste interaksjon (eksisterende `lastInteractionRef`-mønster).
- Front-tint leser fra eksisterende front-config (samme kilde som `theme-bootstrap`) og oppdateres når aktiv front endres.
- Vitest-dekning av tid-på-dag-tint-overgang og inaktivitets-trigger.

## Out of scope
- Hvordan canvas faktisk maler tinten (skjer i integrasjons-tasken).
- Endring av eksisterende hub-palett-resolver (`resolveHubKey`) — vi utvider, ikke erstatter.
- Brukerinnstillinger for å skru av persona-laget (kommer senere hvis ønsket).

## Steps
1. **Persona-hook** — Bygg `useOrbPersona()` som aggregerer tid-på-dag, inaktivitet, initialer og front-farge.
2. **Tid-på-dag-tint** — Helper som mapper klokketime til en HSL-justering på toppen av base-tint. Skiftet skjer mykt over 2 sekunder ved lokal time-overgang.
3. **Velkommen tilbake-trigger** — Bruk Page Visibility API + siste interaksjon. Trigger `welcomeBack=true` i 4 sekunder ved retur etter > 30 min.
4. **Initialer + front-tint** — Hent fra innlogget admin og aktiv front. Front-tint må reagere på front-bytte uten reload.
5. **Tester** — Tid-på-dag-mapping, inaktivitets-terskel, front-bytte-respons.

## Relevant files
- `client/src/components/admin/OrbWidget.tsx:54,613-640`
- `client/src/components/admin/OrbWidget-types.ts:57-89`
- `artifacts/storefront-template/src/lib/theme-bootstrap.ts`
- `server/routes/admin-auth.ts` (eller tilsvarende for `/me`-endepunkt)
