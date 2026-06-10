# Orb AI — Sanntids Voice-to-Voice

## What & Why
Oppgradere Orb fra sekvensiell tale-flyt (lytt → transkribér → tekst til Claude → tekst til tale, 3-5 sek latens) til sanntids voice-to-voice via OpenAI Realtime API. Brukeren snakker, Orb svarer umiddelbart med stemme — under 500ms latens. Alle eksisterende verktøy (navigasjon, KPI, innhold, svindel, etc) blir tilgjengelige som function calls i talesamtalen.

## Done looks like
- Orb bruker OpenAI Realtime API via WebSocket for sanntids voice-to-voice
- Server oppretter en relay-WebSocket: nettleser ↔ server ↔ OpenAI Realtime
- Brukeren snakker norsk, Orb svarer med tale på norsk — hele samtalen strømmes i sanntid
- Voice Activity Detection (VAD) — Orb oppdager automatisk når brukeren er ferdig å snakke
- Brukeren kan avbryte Orb midt i svaret ved å begynne å snakke
- Alle eksisterende 18+ verktøy registreres som tools i Realtime-sesjonen — Orb kan kalle dem mens den snakker
- Push-to-talk beholdes som alternativ (hold mellomrom eller hold orben)
- Fallback til dagens sekvensielle flyt hvis Realtime API feiler
- Tekst-chat beholdes som alternativ — brukeren kan fortsatt skrive
- Orb-widgeten viser visuelt at den er i "live" sanntidsmodus vs "tekst" modus
- Systemprompten er på norsk med Ditt Produkt-kontekst, admin-verktøy og tone

## Out of scope
- WebRTC (bruker WebSocket-relay via server for sikkerhet — API-nøkler holdes server-side)
- SIP/telefoni
- Ny animasjon eller dragging (egen oppgave)
- Nye verktøy/utvidet kontroll (egen oppgave)

## Tasks
1. **Server Realtime-relay** — Opprett WebSocket-endepunkt `/ws/orb-realtime` som relay mellom klient og OpenAI Realtime API. Autentiserer admin via session-cookie. Oppretter WebSocket til `wss://api.openai.com/v1/realtime` med API-nøkkel server-side. Videreformidler audio-events begge veier. Håndterer session.update med system-instruksjoner, norsk stemme, og VAD-konfigurasjon.

2. **Registrer verktøy i Realtime-sesjon** — Konvertér alle eksisterende COMMAND_TOOLS og ORB_EXTRA_TOOLS til Realtime API tool-format (name, description, parameters JSON Schema). Ved function_call fra OpenAI: utfør verktøyet server-side, send resultat tilbake via conversation.item.create. Behold confirm-action-mønsteret for destruktive handlinger.

3. **Frontend Realtime-klient** — Oppgrader OrbWidget til å koble til `/ws/orb-realtime` når voiceMode er aktiv. Strøm mikrofon-lyd som PCM16 base64 chunks via input_audio_buffer.append. Motta og spill av response.audio.delta chunks i sanntid via AudioContext/AudioWorklet. Vis orbState basert på server-events (listening når bruker snakker, thinking ved function_call, speaking ved audio-respons).

4. **VAD og avbrytelser** — Konfigurer server_vad med passende terskler for norsk tale. Implementer avbrytelse: når brukeren snakker mens Orb snakker, stopp avspilling umiddelbart. Send response.cancel event. Vis visuelt i orb-animasjonen.

5. **Fallback og tekst-modus** — Behold eksisterende tekst-chat og sekvensiell tale-flyt som fallback. Hvis Realtime WebSocket feiler eller OPENAI_API_KEY mangler Realtime-tilgang, fall tilbake til dagens flyt automatisk. Toggle mellom "Live" og "Tekst" modus i UI.

## Relevant files
- `client/src/components/admin/OrbWidget.tsx`
- `server/routes/orb.ts`
- `server/orb-tools.ts`
- `server/command-tools.ts`
- `server/websocket.ts`
