# Auto-fundament: motor for SMS-flyter, innholds-automatikk, rapporter og Automatiseringsbygger

## What & Why

Fire admin-sider lar brukeren konfigurere automasjoner — `SmsFlows`, `InnholdsAutomatikk`, `RapportBygger` og mockup-en `AutomatiseringsBygger` — men ingenting av dette eksekveres faktisk. Tabellene `sms_flows`/`sms_flow_steps`, `content_pipelines` og `report_definitions` lagrer konfig, men det finnes ingen scheduler-jobb som leser dem og handler. Mockup-en for AutomatiseringsBygger har `MockDataDisclaimer` og er ikke koblet til admin i det hele tatt.

I tillegg trigges to eksisterende motorer (`computeRunSuggestions` og `regenerateInsight` på AI-pulsen) bare når noen åpner riktig admin-side. De bør kjøre på cron slik at brukeren alltid møter ferdig data.

Resultatet skal være: alt som ser ut som en automasjon i admin er en automasjon. Status-pillene viser sannhet, "sist kjørt"-feltene fylles av runtime, og feilende jobber rapporteres tilbake.

## Done looks like

- Sidene `SmsFlows`, `InnholdsAutomatikk` og `RapportBygger` viser ekte "sist kjørt" / "neste kjøring" / feil-status fra database — ikke bare statisk konfig
- En SMS-flyt med trigger `cart-abandoned` sender faktisk SMS via Twilio når en handlevogn forlates
- En innholds-automatikk med trigger `weekly-digest` genererer faktisk en artikkel-utkast hver uke
- En rapport-definisjon med ukentlig schedule sender faktisk rapport-PDF/HTML til mottakerne
- AutomatiseringsBygger fra mockup-en flyttes inn som ekte admin-side under matrixCore-navet, med ekte persistens (lagre flow → kjøre flow), `MockDataDisclaimer` fjernet
- Forbedrings-motoren kjører automatisk etter hver fullførte schedule_run, resultat lagres i `schedule_runs.suggestions_generated`, badge på Autopilot Oversikt
- AI-pulsen pre-warmes ~05:00 Europe/Oslo per aktive front via cron
- Hver eksekvering skriver til en run-history-tabell slik at admin kan se "OK / Tregt / Feilet" med tidsstempel og feilmelding
- Twilio-feil, e-post-feil og generator-feil bobler opp som rød status-pill i admin og som en notifikasjon via `createAdminNotification`
- Bokmål, ingen sjargong i bruker-tekst

## Out of scope

- Visuell flow-builder med node-redigering for `sms_flows` (de bruker fortsatt linær `sms_flow_steps`-tabell). AutomatiseringsBygger får sin egen node/edge-modell, men den er separat.
- Nye trigger-typer utover de som allerede finnes som verdier i `triggerType`-kolonnene
- Push-notifikasjoner, in-app messaging, andre kanaler

## Steps

1. **Run-history-tabell** — Én tabell `automation_runs` med kolonner for `kind` (sms_flow / content_pipeline / report_definition / automation_flow), `referenceId`, `status` (running/ok/failed), `startedAt`, `finishedAt`, `errorMessage`, `details` (jsonb). Brukes av alle fire eksekvereres-typer for konsistent logg.

2. **SMS-flow-runner** — Ny scheduler-jobb som lytter på trigger-events (cart-abandoned via eksisterende `processAbandonedCartsJob`, ordre-bekreftet via order-hooks, retur-mottatt osv). Når en `sms_flow` med matching trigger og `isActive=true` finnes, kjør stegene i `sms_flow_steps` med interpolerte variabler og `sendOrderSms`-mønsteret. Idempotens via `automation_runs`.

3. **Innholds-automatikk-runner** — Ny scheduler-jobb som tikker hvert 15. min, finner `content_pipelines` med `status='active'` hvis schedule har truffet, og kaller eksisterende `processContentPlanItemById` eller direkte generator avhengig av pipeline-type (new-product, low-stock, weekly-digest).

4. **Rapport-runner** — Ny scheduler-jobb som tikker hvert 15. min, finner `report_definitions` der `nextRunAt <= NOW()` og `isActive=true`, renderer rapport-HTML fra eksisterende analyse-endepunkter, sender via Resend til `recipients`, oppdaterer `lastRunAt` og `nextRunAt`.

5. **AutomatiseringsBygger som ekte admin-side** — Flytt mockup-komponenten til `client/src/pages/admin/_shell/AutomatiseringsBygger.tsx` (ekte side, ikke mockup). Schema for nodes/edges/triggers/actions. Endepunkter `GET/POST/PUT /api/admin/automation-flows[/:id]` og `GET /api/admin/automation-flows/:id/runs`. En enkel runner som støtter minst trigger `order_created` + action `send_email`. `MockDataDisclaimer` fjernes når lagring fungerer.

6. **Auto-trigger forbedrings-motor** — Etter hver fullførte `schedule_run`, kjør `computeRunSuggestions({ lastN: 1 })` og lagre i `scheduleRuns.suggestionsGenerated`. Lite badge på Autopilot Oversikt + AI-minne-fanen som viser antall nye forslag.

7. **Auto-trigger AI-puls** — Cron-jobb ~05:00 Europe/Oslo som kjører `regenerateInsight(frontId)` for hver aktive front. Logges i scheduler-loggen. Manuell trigger fra `POST /api/admin/ai-pulse/regenerate` beholdes.

8. **Status-pillene blir ærlige** — `SmsFlows`, `InnholdsAutomatikk`, `RapportBygger` og nye AutomatiseringsBygger viser status-pille basert på siste rad i `automation_runs`: grønn = OK siste kjøring, gul = ikke kjørt enda eller > schedule-intervall siden sist, rød = siste kjøring feilet.

9. **Notifikasjoner ved feil** — Ved `failed` status: `createAdminNotification('automation_failed', ...)` slik at det dukker opp i Orb og varsel-listen.

## Relevant files

- `shared/schema/admin-modules.ts:76-176`
- `server/routes/admin-modules.ts:386-488`
- `server/scheduler/index.ts`
- `server/scheduler/content-generation.ts`
- `server/scheduler/ecommerce-jobs.ts`
- `server/services/sms/dispatcher.ts`
- `server/services/insights-engine.ts`
- `server/services/automation/suggestions.ts`
- `client/src/pages/admin/_shell/SmsFlows.tsx`
- `client/src/pages/admin/_shell/InnholdsAutomatikk.tsx`
- `client/src/pages/admin/_shell/RapportBygger.tsx`
- `client/src/pages/admin/_shell/Automatiseringer.tsx`
- `client/src/components/admin/AutopilotSeksjon.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/AutomatiseringsBygger.tsx`
- `client/src/hooks/useAdminApi.ts:2950-3271`

## Erstatter eller dekker disse eksisterende forslagene

Når denne er ferdig dekkes innholdet i forslag #179, #369, #54, #56 og #618.
