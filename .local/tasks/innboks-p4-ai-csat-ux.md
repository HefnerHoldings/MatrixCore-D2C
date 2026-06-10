# Innboks P4: Live AI-utkast, CSAT-auto, KPI-rebuild, UX-løft

## What & Why
Drawer-en viser fortsatt en "Send svar"-knapp uten onClick, AI-utkastet er statisk, KB-treff har ingen sett-inn-knapp, CSAT-link kopieres til utklipp i stedet for å sendes automatisk, og KPI-strippen måler e-post-volum i stedet for kundeservice-tall. Vi konsoliderer også den splittede inbox-strukturen (innboks vs inboks) og fjerner død UI.

## Done looks like
- AI-utkast i drawer er ekte: kall mot Anthropic eller OpenAI med tråd-historikk + kunde-kontekst + relevante KB-artikler. Strømmes inn etter hvert som tokens kommer.
- "Sett inn"-knapp på KB-treff limer artikkel-tekst inn i svar-feltet og teller `usageCount` opp.
- "Send svar" er wired: sender via Resend/Twilio, oppretter `support_messages`-rad med direction='out', oppdaterer `lastAgentMessageAt`, setter `firstResponseAt` hvis null.
- CSAT-mail sendes automatisk (idempotent) ved sak-lukking via Resend, med konfigurerbar mal i `email-templates`. Copy-paste-flyten fjernes.
- KPI-strip viser ekte sak-tall: åpne saker, snitt første-respons (siste 7d) vs SLA-mål, CSAT-snitt 30d, saker brutt SLA, backlog per agent, kanal-mix.
- Konsolidert IA: `KundeserviceInnboks` får en "Smart innsikt"-fane som viser InboxAlt-signalene. Den separate `/admin/.../inboks`-ruten redirecter eller fjernes.
- "Ny sak"- og "Eksporter"-knappene er wired (modal for outbound + strømmet CSV).
- Disclaimer-banneret kan dismisses og er presist (eller fjernes helt når P1+P2+P3+P4 er ute).
- Resend-creds-cachen har TTL (15 min) eller invalideres ved 401.
- Telemetri-events: `support.ai_draft.used`, `support.macro.used`, `support.kb.inserted`, `support.thread.handle_time` per tråd.
- Agent-leaderboard på `InnboksMakroer`-siden: CSAT-snitt, snitt løsningstid, makro-bruk per agent siste 30 d.

## Out of scope
- Voice-til-tekst, Slack/Teams-bro, auto-translate (egne nice-to-have-tasks).
- Sentiment-prediksjon før sak lukkes.
- Co-pilot live-typing-mode.

## Steps
1. **Live AI-utkast** — `POST /api/admin/support/threads/:id/ai-draft` (SSE eller streaming JSON). Bygger prompt fra tråd-historikk + customer-360 + top 3 KB-treff via embeddings/keyword (gjenbruker `ai-prompts-store.ts` for system-prompt). Returnerer utkast strømmet. Drawer viser "Generer utkast"-knapp + auto-trigger ved drawer-open hvis siste melding er innkommende og ingen utkast finnes.
2. **KB sett-inn** — Knapp på hvert KB-treff i drawer. Klikk lim inn `kbArticles.body` i textarea, POST `/api/admin/kb/:id/used` for å telle `usageCount` opp.
3. **Send svar** — Wire `Send svar`-knapp til ny `POST /api/admin/support/threads/:id/messages` ({body, channel}). Sender via Resend (e-post) eller Twilio (SMS), oppretter `support_messages`-rad med communicationLogId-link. Validering: ikke-tom body, threaden er ikke `closed`.
4. **CSAT-auto-send** — Ved tråd-close: sjekk `system_settings.csat_autosend_enabled` (default true), send e-post med CSAT-link (samme som genereres i dag). Idempotent via `support_thread_events.kind=csat_sent`. Fjern copy-to-clipboard-grenen i drawer.
5. **KPI-rebuild** — Erstatt `useCommunicationLogStats` med `useSupportInboxKpi` som henter åpne saker, snitt første-respons 7d, SLA-brudd-antall, kanal-mix, backlog per agent. CSAT-snitt 30d gjenbrukes fra `/api/admin/csat`.
6. **IA-konsolidering** — `KundeserviceInnboks` får tabs: "Saker" (default), "Smart innsikt" (AI-signaler fra InboxAlt). `/admin/...inboks` redirecter til `?tab=smart`. Fjern `InboxAlt.tsx` etter at tab-en er på plass.
7. **Ny sak + Eksporter** — Modal for outbound: velg kanal, mottaker (kunde-søk), mal/makro, send. Skriver til `support_threads` + `support_messages` + ekte send via Resend/Twilio. Eksport-knapp: strømmet CSV av aktiv filtrering (mønster fra Ordre #1861).
8. **Resend-creds TTL** — `cachedCreds` får `expiresAt` (Date.now() + 15min) og invalideres ved 401-respons fra Resend.
9. **Telemetri + leaderboard** — Skriv events til `support_thread_events` ved AI-bruk, makro-bruk, KB-bruk, send. Aggregat-endpoint `/api/admin/support/agent-stats?days=30` driver leaderboard-kort på `InnboksMakroer`.
10. **Fjern død UI** — Slett `getSakDrawerData`-mock + `drawerData.ts` etter at drawer er på ekte data. Disclaimer-banner fjernes (eller blir til en presis status-pill).

## Constraints
- Avhenger av P1 (tråd-modell) og P2 (inbound-meldinger for å gi mening til AI-utkast).
- AI-streaming må håndtere abort (drawer lukkes mens generering pågår).
- CSAT-auto må respektere kunde-samtykke (sjekk `consent_log`).

## Relevant files
- `client/src/pages/admin/_shell/SakDetaljDrawer.tsx`
- `client/src/pages/admin/_shell/KundeserviceInnboks.tsx`
- `client/src/pages/admin/_shell/InboxAlt.tsx`
- `client/src/pages/admin/_shell/InnboksMakroer.tsx`
- `client/src/pages/admin/_shell/drawerData.ts`
- `server/routes/inbox-admin.ts`
- `server/routes/drift-konsoll.ts:654-720`
- `server/routes/communication-log.ts:62-126`
- `server/services/ai-prompts-store.ts`
- `server/routes/support.ts`
