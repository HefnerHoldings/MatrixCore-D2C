# Helpdesk utvidelse (Kategori I)

## What & Why
Helpdesk MVP-1 (#2445) leverte tickets, makros, SLA, e-post-kanal. Orb AI dekker admin + kundeservice (per strategi-beslutning). Det som gjenstår: live-chat-widget på storefront med Orb-handover, Instagram/TikTok DM-kanaler, eskalerings-regler, og kundeservice-rapporter (CSAT, første-svar-tid, løse-tid per agent).

## Done looks like
- Live-chat-widget kan embeddes på storefront (script-tag), åpner chat-vindu, Orb svarer først, eskalerer til menneske ved behov.
- Chat-historikk lagres som ticket, agent kan ta over i admin.
- Instagram DM + TikTok DM-kanaler: meldinger lander som tickets, svar fra admin sendes tilbake via Meta/TikTok API.
- Eskalerings-regler: automatisk re-tildeling ved SLA-brudd, eskalering til leder ved gjentatte negative CSAT, prioritets-løft basert på kunde-CLV.
- Kundeservice-rapporter: CSAT per agent, første-svar-tid, total løse-tid, SLA-overholdelse, ticket-volum per kanal.
- Rapporter eksporterbare til CSV + ukentlig e-post til admin.

## Out of scope
- WhatsApp Business (egen leveranse, krever Meta Business-godkjenning).
- Voice-kanal (telefon-integrasjon).
- Self-service knowledge-base (egen leveranse).

## Steps
1. **Datamodell utvidelse** — `helpdesk_chat_sessions`, `helpdesk_escalation_rules`, `helpdesk_csat_responses`, `channel_credentials` for IG/TikTok i `shared/schema/helpdesk.ts`.
2. **Chat-widget** — JS-bundle som lastes via `<script src="...">`, WebSocket til server, Orb-handover via eksisterende Orb event-bus.
3. **Storefront-integrasjon** — Widget-konfig per front (farger, posisjon, åpningstider), respekterer GDPR consent.
4. **Instagram DM-kanal** — Meta Graph API, OAuth-onboarding per tenant, webhook for innkommende, send-svar via API.
5. **TikTok DM-kanal** — Tilsvarende, TikTok Business API.
6. **Eskalerings-regel-motor** — Konfig i admin (trigger + action), scheduler-job som evaluerer + utfører, audit-logg.
7. **CSAT-flyt** — E-post sendes 24t etter ticket-lukk med 1–5-skala + fritekst, lagres + driver eskalering.
8. **Kundeservice-rapporter** — Admin-side med dashboards (per agent, per kanal), CSV-eksport, ukentlig e-post-job.

## Relevant files
- `server/services/helpdesk/`
- `server/services/orb/`
- `server/services/email/`
- `shared/schema/helpdesk.ts`
- `client/src/pages/admin/_shell/`
- `artifacts/storefront-template/`
