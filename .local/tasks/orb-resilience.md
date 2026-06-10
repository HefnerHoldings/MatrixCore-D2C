# Orb AI — feilgjenoppretting og robusthet

## What & Why
Orb har 40+ verktøy, men hvis et verktøykall feiler (f.eks. WooCommerce-sync, kampanjeoppretting), gir den bare en feilmelding uten å foreslå alternativer. WebSocket-tilkoblingen har mange tomme catch-blokker som svelger feil. Systemhelse-sjekken baserer seg på `job_queue`-tabellen som kan bli utdatert.

## Done looks like
- Orb foreslår proaktivt alternative handlinger ved verktøy-feil (f.eks. "WooCommerce feiler — vil du se ordre-loggen?")
- Kritiske Orb-verktøy har retry-logikk (maks 2 forsøk) for transiente feil
- WebSocket-tilkoblingen logger feil i stedet for å svelge dem
- Systemhelse-sjekken inkluderer faktisk server-status (minne, oppetid, siste scheduler-kjøring) i tillegg til job_queue
- Orb gir tydelig tilbakemelding når den er koblet fra / tilkoblet

## Out of scope
- Nye Orb-verktøy — kun forbedring av eksisterende
- Endring av stemme/TTS-funksjonalitet
- UI-endringer i OrbWidget

## Tasks
1. **Retry-logikk i verktøy** — Legg til automatisk retry (1-2 forsøk med eksponentiell backoff) for verktøy som kaller eksterne API-er (WooCommerce-sync, kampanje-API).
2. **Kontekstuell feilhåndtering** — Oppdater verktøy-feilmeldinger til å inkludere foreslåtte neste-steg (f.eks. "Prøv igjen", "Se loggen", "Kontakt support").
3. **Forbedret systemhelse** — Utvid `check_system_health`-verktøyet til å inkludere server-oppetid, minnebruk, siste scheduler-kjøring, og antall ventende jobber.
4. **WebSocket feillogging** — Erstatt tomme catch-blokker i orb-realtime.ts med logger.warn-kall.

## Relevant files
- `server/orb-tools.ts`
- `server/orb-realtime.ts:106,113,208,271,277,373,385`
- `server/command-tools.ts`
