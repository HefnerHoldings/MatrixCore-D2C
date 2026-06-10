# Feilhåndtering — eliminer stille feil

## What & Why
Kodebasen har mange tomme `catch {}`-blokker som svelger feil uten logging, spesielt i sikkerhetskritiske komponenter (svindelmotoren, scheduler-jobber, Orb WebSocket, autentisering). Dette gjør det umulig å oppdage systemproblemer før de blir alvorlige.

## Done looks like
- Alle tomme `catch {}`-blokker erstattet med `logger.warn()` eller `logger.error()` med beskrivende tag og kontekst
- Konsistent bruk av `logger` i stedet for `console.error` i alle serverfiler
- Express async-ruter har en felles feilhåndterings-wrapper som fanger uventede feil
- Ingen stille feil i svindelmotoren, scheduleren, eller WebSocket-håndtering

## Out of scope
- Omskriving av forretningslogikk — kun feilhåndtering oppdateres
- Frontend feilhåndtering (kun server-side)
- Ny feilrapportering-tjeneste (Sentry o.l.)

## Tasks
1. **Erstatt tomme catches** — Gå gjennom alle `catch {}` og `catch (e) {}` i serverfiler og legg til `logger.warn` eller `logger.error` med kontekst. Prioriter svindelmotoren, scheduleren, og autentisering.
2. **Async route wrapper** — Lag en `asyncHandler`-wrapper for Express-ruter som automatisk fanger uventede async-feil og sender dem til den globale feilhåndtereren.
3. **Konsolider console.error** — Erstatt direkte `console.error`-kall med den sentrale `logger`-funksjonen for konsistent format.

## Relevant files
- `server/fraud-engine.ts:120,212,260,299`
- `server/scheduler/marketing-jobs.ts:210,255,491,501`
- `server/orb-realtime.ts:106,113,208,271,277`
- `server/auth.ts:198,207,235`
- `server/index.ts:135,139`
- `server/logger.ts`
