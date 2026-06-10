# Orb telemetri-buss og event-kilder

## What & Why
Orben reagerer i dag bare på AI-tilstand, mikrofon-amplitude og drag. Den vet ingenting om hva som faktisk skjer i admin: nye ordrer, bakgrunnsjobber, deploy som ruller, fraud-flagg, leverte SMS, abandoned carts. All denne informasjonen finnes allerede i React Query og over `/ws`-kanalene — vi mangler en samlet vei inn til orben. Denne tasken bygger en intern event-buss og en `useOrbTelemetry`-hook som orkestrerer alle kildene.

Tasken endrer ingen visuelle filer i orben — den eksponerer en stabil API som integrasjons-tasken konsumerer.

## Done looks like
- Ny `orbEventBus` med typede emit/subscribe (event-typer: `order.created`, `order.failed`, `job.started`, `job.completed`, `fraud.flagged`, `sms.delivered`, `cart.abandoned`, `deploy.rolling`, `notification.new`).
- Ny `useOrbTelemetry()` hook returnerer: `pulseQueue` (køet liste av visuelle pulser med farge + severity), `tempoBpm` (avhengig av antall aktive bakgrunnsjobber), `severityLevel` (0–3 basert på siste 60 sekunders events).
- Hook lytter automatisk på React Query mutations (via QueryCache subscribe) og WebSocket-meldinger fra `/ws` og `/ws/orb-realtime`, oversetter til buss-events.
- Eksisterende kall-sites for relevante mutations (ordre, deploy, fraud) emitter events uten å påvirke retur-verdier.
- Bussen er rate-limited (maks 6 events / sek) og dropper duplikater i samme tick for å unngå puls-storm.
- Vitest-dekning av buss-rate-limit og hook-state-overgang.

## Out of scope
- Hvordan canvas tegner pulsene (skjer i integrasjons-tasken via refs).
- Persona/tid-på-dag-data (egen task).
- Endringer i selve canvas-render-koden.

## Steps
1. **Event-buss** — Lag en typed pub/sub med rate-limiting og dedup. Singleton i client.
2. **WebSocket-bro** — Lytt på eksisterende `/ws` + `/ws/orb-realtime` og oversett relevante meldinger til buss-events.
3. **React Query-bro** — Hekt på QueryCache subscribe for å fange nye/feilede mutations innen ordre/deploy/fraud-namespacene og emit events.
4. **`useOrbTelemetry`-hook** — Aggregér events til `pulseQueue` (FIFO-buffer), `tempoBpm`, `severityLevel`. Returnér stabile refs i tillegg til state for canvas-bruk.
5. **Tester** — Buss rate-limit, dedup, hook-aggregering ved burst av events.

## Relevant files
- `client/src/components/admin/OrbWidget.tsx`
- `client/src/hooks/useWebSocket.ts`
- `client/src/lib/queryClient.ts`
- `server/routes/orb-notifications.ts`
- `server/realtime/` (WS-kilder)
