# Tracking-automasjon for sendte ordre

## What & Why
I dag må admin manuelt klikke "oppdater sporing" i ordre-drawer for hver ordre, og ratelimit-cooldown er 60 s. Det betyr at status-tabellen og kunde-portalen viser stale carrier-data inntil noen titter. Vi automatiserer pollingen mot PostNord og Bring for ordre med status `shipped` (alder < 14 dager) og pusher endringer ut til UI via eksisterende realtime-buss.

## Done looks like
- Scheduler-jobb kjører hvert 10. minutt og puller carrier-status for alle åpne, sendte ordre under 14 dager gamle.
- Endring i carrier-status oppdaterer `tracking_events` og trigger en realtime-push til alle åpne admin-vinduer (drawer + listerad).
- Manuell refresh-knapp beholdes som "force-poll", men sjelden nødvendig.
- Sent-leveranse-KPI på Ordre-siden oppdaterer seg uten reload.
- Ingen carrier-API-overforbruk: per-ordre cooldown 5 min for scheduler-poll, 60 s for manuell.

## Out of scope
- Endringer i carrier-adapterne (PostNord/Bring) selv.
- Kunde-portal-push (eksisterer allerede via egen kanal).

## Steps
1. **Scheduler-jobb** — Ny jobb under `server/scheduler/` som plukker ordre med `status='shipped' AND shipped_at > now() - interval '14 days'` og kaller carrier-adapter for hver. Batch-størrelse + concurrency cap.
2. **Diff og persistens** — Kun skriv nye `tracking_events`-rader når carrier returnerer en ny hendelse. Oppdater `last_tracking_poll_at` på ordren.
3. **Realtime-kanal** — Publiser `order.tracking_updated`-event på eksisterende SharedCache-buss (postgres LISTEN/NOTIFY) med `{order_id, status, last_event}`. Drawer og liste-rad subscriber via SSE/WebSocket-koblingen som allerede finnes.
4. **Klient-subscription** — Drawer (`OrdreDetaljDrawer.tsx`) og list-rad-komponent invaliderer relevant React Query-key når event mottas, slik at refetch trigges automatisk. Ingen polling i klient.
5. **Cooldown-justering** — Behold manuell refresh, men senk scheduler-cooldown til 5 min per ordre. Konfig i `system_settings`.
6. **Observability** — Logg per kjøring: antall ordre prosessert, antall API-kall, antall faktiske oppdateringer, feilrate. Eksponer på drift-dashboard.

## Out of scope
- Oppgradering av selve carrier-adapterne.

## Relevant files
- `server/scheduler/`
- `server/services/shipping/`
- `server/routes/orders.ts`
- `client/src/pages/admin/_shell/OrdreDetaljDrawer.tsx`
- `client/src/pages/admin/_shell/Ordre.tsx`
- `client/src/hooks/useAdminApi.ts`
