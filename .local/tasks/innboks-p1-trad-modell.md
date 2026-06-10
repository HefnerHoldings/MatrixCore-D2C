# Innboks P1: Tråd- og sak-modell

## What & Why
KundeserviceInnboks viser i dag `communication_logs`-rader (utgående utsendinger) som "saker", og `SakDetaljDrawer` viser hardkodet mock-samtale via `getSakDrawerData`. Vi trenger en ekte sak-/tråd-modell før noe annet i innboksen kan stoles på. Uten dette kan agenter lukke saker og trigge CSAT-utsendinger basert på fiksjon.

## Done looks like
- Hver sak i Kundeservice-innboksen er en ekte tråd som grupperer flere meldinger på samme kunde + emne, ikke én utsending.
- Drawer viser ekte samtale-historikk, ekte kunde-360 (ordre, abo, tidligere saker) og ekte interne notater — ingen mock.
- Bootstrap migrerer eksisterende `communication_logs` til tråder (én tråd per recipient + dag + relatedEntity som heuristikk) slik at sak-listen ikke blir tom etter rollout.
- "Marker som løst" og CSAT-utsendelse virker mot ekte tråd-status, ikke mot enkeltrad i communication_logs.
- Disclaimer-banneret oppdateres til å reflektere faktisk modnings-grad (ikke "ingen sak-modul ennå" lenger).

## Out of scope
- Inbound-kanaler (egen task — P2).
- SLA-omlegging, tildeling, WS-push, bulk (egen task — P3).
- Live AI-utkast, KB-sett-inn, CSAT-auto-send, KPI-rebuild (egen task — P4).

## Steps
1. **Schema** — Legg til `support_threads` (id, frontId, customerId, channel, subject, status, priority, slaCategory, firstResponseAt, resolvedAt, lastCustomerMessageAt, lastAgentMessageAt, assignedTo (nullable), createdAt) og `support_messages` (id, threadId, direction in/out, body, channel, sender, communicationLogId nullable, createdAt). Indekser på (status, frontId), (customerId), (assignedTo, status), (lastCustomerMessageAt). FK til customers og communication_logs (ON DELETE SET NULL). Push via `npm run db:push -- --force`.
2. **Bootstrap-migrasjon** — Idempotent boot-tids ensure som leser eksisterende `communication_logs` (siste 90 d) og oppretter én tråd per (recipientAddress, kalenderdag, relatedEntityId) med direction='out' melding. Match `customers.email/phone` for å sette `customerId`. Kjøres én gang, beskyttet av `automation_runs`-flagg.
3. **Tråd-API** — `GET /api/admin/support/threads` (filter: status, channel, assignedTo, search, slaCategory, frontId), `GET /api/admin/support/threads/:id` (med messages + customer-360-payload), `POST /api/admin/support/threads/:id/close` (erstatter eksisterende `/api/admin/inbox/cases/:logId/close`, beholder samme CSAT-link-generering). Audit på close (admin, ip, fra-/til-status).
4. **Liste-omlegging** — `KundeserviceInnboks.tsx` bytter fra `useCommunicationLog` til `useSupportThreads`. Beholder filtre (kanal, status, søk) + SLA-pill. `priorityFromLog` byttes til `thread.priority` fra DB.
5. **Drawer-omlegging** — `SakDetaljDrawer` bytter `getSakDrawerData`-mock til `useSupportThread(id)`-query: ekte samtale-historikk, ekte kunde-360 fra `customers` + ordre + abo, ekte interne notater (ny `support_thread_notes`-tabell eller bruk `communication_logs.metadata`). KB-søk og CSAT-link-flow beholdes (flyttes i P4).
6. **Disclaimer** — Bytter "Backend har ikke en chat-/sak-modul ennå" til en presis status-pill ("Tråd-modell aktiv. Inbound-kanal og live-AI kommer.") med dismiss-knapp lagret i `system_settings.disclaimers_dismissed`.
7. **Tester** — Integrasjonstest for bootstrap (dummy communication_logs → forventet antall tråder), tråd-close-flyten (idempotent, CSAT-link generert én gang), og drawer-data-route (ekte payload-form).

## Constraints
- DB-skjema-endringer KUN via Drizzle + `npm run db:push -- --force` (se replit.md gotcha).
- Ingen rename av eksisterende `inbox_signals` eller `inbox_macros` — disse beholdes som de er.
- `/api/admin/inbox/cases/:logId/close` beholdes som backwards-shim som internt resolver til tråd via `communicationLogId`-mapping i én release-syklus.

## Relevant files
- `client/src/pages/admin/_shell/KundeserviceInnboks.tsx`
- `client/src/pages/admin/_shell/SakDetaljDrawer.tsx`
- `client/src/pages/admin/_shell/drawerData.ts`
- `server/routes/inbox-admin.ts`
- `server/routes/drift-konsoll.ts:654-720`
- `server/routes/communication-log.ts`
- `shared/schema/system.ts:1089-1126`
- `shared/schema/admin-modules.ts:1222-1253`
- `shared/schema/drift-konsoll.ts:265-317`
