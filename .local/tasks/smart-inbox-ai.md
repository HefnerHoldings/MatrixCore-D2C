# Smart inbox-AI: gruppert og prioritert handlings-kø på toppen av kommandosentralen

## Mål
Utvid eksisterende Issues Inbox (#746) på toppen av `EcomKommandoSentral.tsx` med en AI-drevet pri-liste som grupperer relaterte saker og foreslår konkrete handlinger med "utfør"-knapp (bygger på AI-copilot-mekanismen fra #751).

## Eksempler på linjer som skal genereres
- "3 abonnement vil bli kansellert i morgen — vil du tilby pause?"
- "Lager på X går tom om 4 dager basert på fart — bestill nå?"
- "23 kunder gikk ut av kassen i dag uten å handle — vil du sende rabatt?"
- "5 anmeldelser har ligget ubesvart i over 7 dager."
- "Reklame-kampanje Y har 0 konverteringer siste 48t — pause eller tweake?"

## Schema
- Ny tabell `inbox_signals`:
  - `id`, `type` (samme nøkkel-format som AI-copilot-suggestions), `severity` (`info|warn|action_needed`), `title`, `body`, `entityIds` (text[]), `dismissedBy`, `dismissedAt`, `expiresAt`, `createdAt`.
- Bygger på eksisterende `ai_action_suggestions`-tabell der det gir mening — inbox-signaler som har en "utfør"-handling, oppretter en suggestion-rad der.

## Generator
- Ny scheduler-jobb `generateInboxSignals` (kjører hvert 15. min):
  - Spør på tvers av abo, lager, drift, anmeldelser, reklame-spend, drop-offs.
  - Grupperer relaterte rader (3 like saker → én signal-rad med `entityIds` som array).
  - Skriver `inbox_signals` med `expiresAt` 24t frem.
- Bruker AI (OpenAI) til å skrive title/body på norsk, men med strikt JSON-skjema som returnert.

## API
- `GET /api/admin/inbox/signals?frontId=...` — liste, sortert på severity + createdAt.
- `POST /api/admin/inbox/signals/:id/dismiss` — utseendes en signal manuelt.
- `POST /api/admin/inbox/signals/:id/execute` — bygger på `/api/admin/ai-copilot/execute`-mønsteret, krever whitelisted handler.

## Klient
- Utvid `IssuesInboxWidget` på toppen av `EcomKommandoSentral.tsx`:
  - Vis topp 5 signaler med ikon (severity), title, body.
  - "Utfør"-knapp åpner samme bekreftelses-modal som AI-copilot.
  - "Utsett 1 dag" / "Skjul" / "Åpne detaljer".
- Ny side `InboxAlt.tsx` (lenke "Vis alle") med filter på severity/type.

## Handler-whitelist (initiell)
- `pause_subscription_proactive` — pause abo som er i ferd med å kanselleres.
- `restock_alert_create` — opprett lager-varsel.
- `pause_low_ctr_campaign` — eksisterer fra #751.
- `send_drop_off_discount` — send rabatt-kupong til kunder som droppet kassen.
- `assign_review_response` — sett anmeldelse i kø for kundeservice.

## Acceptance
- `inbox_signals` + scheduler + 5 handler-implementasjoner.
- Widget på `EcomKommandoSentral` viser ekte signaler.
- 10+ server-tester (generator-idempotens, dismiss, execute, whitelist, per-front-scoping).
- Re-bruker AI-copilot-audit-mønster: hver execute logges med actor + entity + revertPayload.

## Out of scope
- Mobil push-notifikasjoner for inbox-signaler (eget arbeid).
- Lyd / desktop-notifications (eget arbeid).

## Filer som røres
- `shared/schema/admin-modules.ts` (inbox_signals-tabell)
- `server/services/inbox-signal-generator.ts` (NY)
- `server/services/inbox-handlers/*.ts` (NYE per handler)
- `server/routes/inbox-admin.ts` (NY)
- `server/scheduler/index.ts` (registrer 15-min-jobb)
- `client/src/components/admin/IssuesInboxWidget.tsx` (utvidet)
- `client/src/pages/admin/_shell/InboxAlt.tsx` (NY)
