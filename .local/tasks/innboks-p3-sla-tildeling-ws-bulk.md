# Innboks P3: SLA-fiks, tildeling, WS-push, bulk, audit

## What & Why
SLA-monitoren matcher på `log.type` (`order_confirmation`, `shipping`) i stedet for kundeservice-kategorier — så ingen SLA aktiveres unntatt via "default"-fallback. Det finnes ingen tildeling, ingen sanntid, ingen bulk-handlinger og ingen audit på sak-lukking. Innboksen er ikke driftbar med flere agenter.

## Done looks like
- SLA-monitoren leser `support_threads.slaCategory` og matcher faktisk konfig fra `inbox_sla_configs`. Brudd trigger varsel via dunning-notifications-infrastrukturen (ikke bare `logger.warn`).
- Agenter kan plukke saker ("Ta saken"), tildele andre, og se "Henrik skriver svar nå …"-indikator (collision detect).
- Nye saker, nye meldinger, SLA-brudd og tildelinger pushes via WebSocket — ingen F5 nødvendig.
- Bulk-handlinger på saks-lista: tildel til X, sett prioritet, lukk valgte, eksporter samtale-PDF, bulk-makro-svar.
- Audit-logg på alle sak-handlinger (close, assign, priority-change, bulk-actions) med admin + ip.

## Out of scope
- Selve tråd-/inbound-modellen (P1, P2).
- AI-utkast og live-co-pilot (P4).
- Agent-leaderboard på InnboksMakroer-siden (P4).

## Steps
1. **SLA-fiks** — `inbox-sla-monitor.ts` bytter `slaByCat.get(log.type)` til `slaByCat.get(thread.slaCategory)`. Iterer `support_threads` med status NOT IN ('resolved','closed') i stedet for `communication_logs`. `firstResponseAt` regnes mot `lastCustomerMessageAt`, ikke `createdAt`. Eksisterende default-fallback beholdes.
2. **SLA-eskalering via varsling** — Når `escalateOnBreach=true`: skriv rad til `notifications`-tabellen (gjenbruker dunning-state-maskinens infrastruktur fra #1867) med kind=`support_sla_breach`, send e-post + SMS til vakthavende-listen i `inbox_sla_configs.escalationRecipients` (nytt JSONB-felt). Idempotent per (threadId, breach-type).
3. **Tildeling** — `assigned_to` på `support_threads` (FK til users.id, nullable, default null). Endpoints: `POST /api/admin/support/threads/:id/assign` ({userId | null}), `POST /api/admin/support/threads/:id/take` (tildeler til kallende admin). UI i drawer-header + i sak-rad.
4. **Collision detect** — Lett presence-mekanisme: `POST /api/admin/support/threads/:id/heartbeat` skriver `support_thread_presence(threadId, userId, lastSeenAt)` (TTL 60 s). UI henter aktive andre brukere via WS-broadcast eller polling og viser "Henrik er inne" / "Henrik skriver".
5. **WS-broadcast** — Gjenbruk `useWebSocket` (fra #1862). Nye event-typer: `support:new_thread`, `support:new_message`, `support:assigned`, `support:sla_breach`, `support:thread_closed`. Server emitter ved tråd/melding-create, assign, SLA-monitor-run.
6. **Bulk-handlinger** — Bulk-bar i `KundeserviceInnboks.tsx` (samme stil som InboxAlt + Ordre #1864): tildel valgte, sett prioritet, lukk valgte, eksporter til CSV (strømmet, samme mønster som Ordre #1861), bulk-makro-svar (velg makro + send til alle valgte tråders mottakere).
7. **Audit** — Audit-rad ved hver close, assign, priority-change, bulk-action (admin, ip, fra-/til-state). Audit-historikk-modal i drawer (samme stil som InboxAlt-historikk).

## Constraints
- WS-events må route via `paymentEventBus`-mønsteret (postgres-notify) for cross-instance levering (se replit.md gotcha om CACHE_TRANSPORT).
- Avhenger av `support_threads` fra P1.
- Bulk-handlinger må respektere RLS / front-scope (admin må kun se egne fronts).

## Relevant files
- `server/services/inbox-sla-monitor.ts`
- `server/routes/inbox-admin.ts`
- `server/routes/drift-konsoll.ts:654-720`
- `client/src/pages/admin/_shell/KundeserviceInnboks.tsx`
- `client/src/pages/admin/_shell/InboxAlt.tsx`
- `client/src/pages/admin/_shell/SakDetaljDrawer.tsx`
- `shared/schema/admin-modules.ts:1222-1253`
- `shared/schema/drift-konsoll.ts`
