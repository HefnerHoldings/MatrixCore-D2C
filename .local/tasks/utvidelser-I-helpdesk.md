# Kategori I — Helpdesk MVP-1

## What & Why
Vi har Orb AI som kunde-assistent men ingen ticket-modell og ingen menneske-handoff. MVP-1 leverer en samlet innboks (e-post inn via Resend + web-chat), Orb som førstelinje med handoff-trigger til menneske-agent, og enkel macros + SLA. Flere kanaler (Twilio SMS, Instagram DM, TikTok messages) og full KB kommer i V1.

## Done looks like
- En kunde-e-post til support@<tenant>.no havner som ticket i `/admin/kundeservice/innboks` via Resend inbound webhook.
- En kunde kan klikke chat-bobla på storefront og snakke med Orb. Orb avgjør (3 triggere: lav confidence, frustrasjon detektert, eksplisitt "menneske") og handoff-er til kø.
- En agent ser køen i `/admin/kundeservice/innboks`, plukker en chat, ser kunde-kontekst (siste ordre, RFM, åpne tickets) i sidebar.
- Macros lar agent svare på vanlige spørsmål med ett klikk (`/admin/kundeservice/macros`).
- SLA-policy: første-svar-mål pr. tier (5 min for VIP, 4 t for standard); klokken pauses utenfor åpningstid (`business_hours` per tenant); brudd flagges i kø-visningen.
- Audit-spor for alle ticket-aksjoner.

## Out of scope
- Twilio SMS inbound (V1).
- Instagram/TikTok DM (V1.1, krever Meta Business API + TikTok Direct Messages).
- Knowledge base m/Orb-grunnlag (V1) — Article Hub er foreløpig kunnskapsgrunnlag.
- Eskalerings-regler (auto-tildel til senior agent ved SLA-brudd) — V2.
- Tilfredshets-måling pr. ticket — V2.

## Steps
1. **Skjema** — `tickets`, `ticket_messages`, `ticket_channels`, `ticket_macros`, `sla_policies`, `business_hours`, `business_holidays`, `helpdesk_inbound_idempotency`, alle `tenant_id`.
2. **Resend inbound** — Webhook på `/api/webhooks/helpdesk/email/:tenantId` som parser e-post → oppretter ticket eller appender til eksisterende (Message-ID-tråding); idempotency-tabell.
3. **Web-chat-widget** — `client/src/features/chat-widget/` (lett embed-bare bundle), wouter-uavhengig, snakker med samme Orb-realtime WS-kanal.
4. **Orb-handoff** — Utvid eksisterende Orb-flow: `decideHandoff(conversationState)` returnerer `keep` | `handoff(reason)`; ved handoff opprettes ticket med transcript og chat-en kobles til en agent.
5. **Agent-kø** — `server/services/helpdesk/queue-service.ts` med plukk/tildel/release; admin-UI med live-oppdatering via WS.
6. **Macros + SLA** — `ticket_macros` med variabler (`{{customer.firstName}}`); `sla-clock.ts` regner mot `business_hours`.
7. **Admin-UI** — `/admin/kundeservice/innboks` (kø + ticket-detalj med chat-rute + sidebar med kunde-kontekst fra H.CDP), `/admin/kundeservice/macros`, `/admin/kundeservice/sla`, `/admin/kundeservice/apningstider`.
8. **Storefront** — Chat-bobla på storefront-template + storefront-royal-tan + nye fronter.

Krever A.BaaS for webhooks. Kunde-kontekst i sidebar bruker H.CDP-tidslinje. Reuser orb-realtime-WS-kanalen.

## Relevant files
- `docs/utvidelser/I-helpdesk.md`
- `server/services/ai-prompts-store.ts`
- `client/src/pages/admin/CustomerHub.tsx`
