# Fiks at preview-vinduet ikke laster

## What & Why
Preview-vinduet i workspace viser ikke appen riktig for brukeren. Serveren kjører og svarer 200 på alle ruter, men brukeren opplever at preview er tom / hvit / "fungerer ikke". Vi må finne årsaken og fjerne støyen, slik at preview-iframen viser appen pålitelig.

Kjente observasjoner fra undersøkelsen:
- `Start application`-workflowen kjører og returnerer 200 på `/`, `/api/*` og `/admin`.
- Browser-konsollen viser gjentatte `[vite] failed to connect to websocket (WebSocket closed without opened)` og en `unhandledrejection` med samme melding.
- HMR er bevisst skrudd av (`hmr: false` i `server/vite.ts:14`) for å unngå konflikt med `/ws` og `/ws/orb-realtime`. Men `@vite/client` prøver likevel å koble seg på default HMR-port (24678), feiler, og kaster en uhåndtert promise-rejection som kan trigge runtime-error-overlay og dekke appen.
- Canvas-state inneholder 7 iframe-shapes til samme komponent (`Start application`), hvorav 4 peker på en gammel/død Repl-URL (`17887363-...riker.replit.dev`) som aldri vil laste, og 3 peker på dagens URL (`119aeb77-...kirk.replit.dev`). Brukeren kan se på en av de gamle uten å vite det.

## Done looks like
- Brukeren åpner preview-vinduet (eller en av iframene på canvasen som peker på dagens Repl) og ser appen umiddelbart, uten hvit skjerm eller error-overlay.
- Browser-konsollen viser ingen `unhandledrejection` fra Vites HMR-klient lenger; eventuelle gjenværende `[vite]`-meldinger er stille info-logger.
- Canvas-en har ikke lenger iframes som peker på den gamle `riker.replit.dev`-Replen — kun aktive shapes mot dagens URL beholdes.
- Etter en hard refresh laster både `/` og `/admin` i preview innen 2 sekunder.

## Out of scope
- Re-aktivere HMR. Den er bevisst av pga `/ws`-konflikt (se `replit.md` "Gotchas"). Vi prøver ikke å skru den på igjen.
- Endringer i mockup-sandbox-workflowen (port 23637) — den kjører og er ikke det brukeren refererer til.
- Generell ytelsesoptimalisering av admin-bundle.
- Re-design av canvasen utover å fjerne døde iframe-shapes.

## Steps
1. **Bekreft hva brukeren faktisk ser** — Be brukeren om en kort beskrivelse eller skjermbilde fra preview-vinduet (hvit, error-overlay, "kan ikke nå serveren", gammel URL?). Sjekk samtidig om feilen oppstår i workspace-preview, eller kun i en av canvas-iframene.
2. **Stille HMR-klienten i Vite** — Konfigurer Vite slik at `@vite/client` ikke prøver å åpne en HMR-WebSocket når serveren har `hmr: false`. Mål: ingen `unhandledrejection` i konsollen, ingen runtime-error-overlay som dekker appen. Constraint: HMR skal fortsatt være av — vi skrur ikke den på.
3. **Sjekk runtime-error-overlay** — Verifiser at `@replit/vite-plugin-runtime-error-modal` ikke fanger HMR-WS-feilen og dekker appen. Hvis den gjør det, filtrer ut Vite-WS-rejections fra overlayet.
4. **Rydd opp i canvas-iframes** — Slett de 4 iframe-shapene som peker på `17887363-...riker.replit.dev` (døde URL-er fra gammel Repl). Behold de 3 som peker på dagens `119aeb77-...kirk.replit.dev`. Eventuelt konsolider dem til én ren preview-iframe i et ryddig område.
5. **Verifiser i preview-vinduet** — Hard refresh av workspace-preview, last `/` og `/admin`, se etter at appen vises og at konsollen er stille. Ta et skjermbilde for verifikasjon.

## Relevant files
- `vite.config.ts:95-110`
- `server/vite.ts:11-30`
- `client/index.html`
- `replit.md`
