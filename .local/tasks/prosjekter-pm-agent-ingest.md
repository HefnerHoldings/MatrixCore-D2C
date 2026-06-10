# PM-agent + auto-ingestion av oppgaver fra signaler

## What & Why
Det "revolusjonerende" laget: en planlegger-agent som (a) leser inn signaler fra hele plattformen og oppretter oppgaver automatisk, og (b) kan tildele underoppgaver til andre AI-agenter (innholds-pipeline, annonse-generator, bilde-agent, oversettelse, SEO, brandbook-generator, regnskaps-sync osv.) med ekte dependencies seg imellom.

Signal-kildene som skal mates inn:
- **Helpdesk/kundeservice**: nye support-threads som ikke er besvart innen SLA, eskalerte saker.
- **E-post**: innkommende mail merket som handlings-krav (via eksisterende Resend-inbound eller IMAP-poll).
- **Møter**: notater limt inn eller transkripsjon (manuell i fase 1) → AI plukker oppgaver.
- **Lager/innkjøp**: low-stock-varsler og forecast-underdekninger blir innkjøps-oppgaver.
- **Markedsføring**: trending produkter, dårlig ad-performance, autopilot-review-køen.
- **Drift**: connector-health "warn"/"crit", failed webhooks, fraud-alerts.
- **Alt som oppdages**: et generisk `tasks.source_kind`+`source_id` slik at nye signal-kilder kan kobles på uten schema-endring.

## Done looks like
- En ny seksjon "Innboks" i prosjekt-hubben viser automatisk-genererte oppgaver fra alle signal-kilder, med kilde-merking og lenke tilbake til opphavet (helpdesk-tråd, kunde, ordre, produkt, connector).
- Bruker kan trykke "Godkjenn" eller "Avvis" på hver innboks-oppgave; godkjent flyttes til riktig prosjekt eller "Mine oppgaver".
- PM-agenten kan kjøres on-demand ("Planlegg uka") eller automatisk nattlig — leser alle åpne oppgaver, vurderer prioritet (Eisenhower), foreslår rekkefølge og evt. tildeler underoppgaver til andre agenter.
- Agent-tildelte oppgaver kjøres faktisk: PM-agent oppretter `task_agent_runs`, kaller riktig agent-tjeneste, og oppdaterer task-status basert på resultat. Eksempel: PM-agent får "Lag kampanje for Ditt Selskap sommer-relansering" → splitter i copy-oppgave (innholds-agent), bilde-oppgave (bilde-agent), Meta+TikTok-publisering (ad-agent), med dependencies.
- Agent-registry-side viser alle tilgjengelige agenter, hva de kan, gjennomsnittlig kost + tid, og siste 10 kjøringer.
- Budsjett pr prosjekt (AI-credits/øre + tid) håndheves: hard-stopp ved overskridelse, advarsel ved 80%.
- Daglig sammendrag (e-post + Orb-widget-puls) til prosjekt-eier om hva PM-agenten gjorde i går.

## Out of scope
- Live møte-transkripsjon (brukeren limer inn notater i fase 1).
- Egen kalender-integrasjon (Google/Outlook) — bruker arbeider i appen.
- Cross-tenant agent-deling.
- Ny ad-agent eller bilde-agent — denne tasken bruker eksisterende agenter, lager bare orkestreringen.

## Steps

1. **Agent-registry**: tabell `agent_capabilities` (allerede definert i fundament-tasken) populeres med eksisterende agenter (Kaptein-tools, Autopilot, Innholds-pipeline, Brandbook-generator, Annonse-DNA-generator, Tripletex-sync osv.). Hver rad: `kind`, `label`, `description`, `can_be_assigned`, `input_schema` (Zod-JSON), `output_schema`, `avg_cost_ore`, `avg_duration_seconds`.
2. **Agent-runner-grensesnitt**: en `runAgentTask(agentKind, input, taskId)` i `server/services/pm-agent/runner.ts` som dispatcher til riktig tjeneste, logger til `task_agent_runs`, oppdaterer task-status. Idempotent på `task_agent_runs.idempotency_key`.
3. **PM-agent core** (`server/services/pm-agent/planner.ts`): LLM-kall (Claude eller GPT-4o, gjenbruk eksisterende provider-velger) som tar inn (åpne oppgaver, signaler, kapasitet, budsjett) → returnerer (re-prioritering, foreslåtte underoppgaver, agent-tildelinger). Strukturert output via Zod. Kostnads-vakt via `budget_ore`.
4. **Signal-adaptere**: en mappe `server/services/pm-agent/signals/` med én fil per kilde:
   - `helpdesk.ts`: poll for SLA-brudd → `tasks` med `source_kind='helpdesk'`.
   - `email.ts`: les Resend-inbound eller en IMAP-konfig → AI klassifiserer som handlings-krav → task.
   - `meeting-notes.ts`: API + UI for å lime inn notater → AI plukker action items → tasks.
   - `low-stock.ts`: hook inn på eksisterende lav-lager-rapport → innkjøps-task med leverandør-forslag.
   - `connector-health.ts`: les `SourceHealthCheck`-resultater → driftstask når crit.
   - `marketing-signals.ts`: trending produkter (fra eksisterende analytics) + autopilot-review-køen.
   - `fraud-alerts.ts`: fraud-engine-events over en terskel.
   Hver adapter er en idempotent funksjon kalt fra scheduler (kvarter/time/dag avhengig av kilde).
5. **Innboks-UI**: ny route `/admin/prosjekter/innboks` med liste, kilde-filter, godkjenn/avvis/redirect-til-prosjekt-handlinger.
6. **Agent-registry-UI**: `/admin/prosjekter/agenter` viser alle agenter, status, siste kjøringer, kost-graf.
7. **Budsjett**: `projects.budget_ore` + `projects.budget_minutes`; runner sjekker før hver kjøring, blokkerer ved overskridelse, sender varsel ved 80%.
8. **Daglig sammendrag**: nattlig jobb sender e-post via Resend + emitter `pm-agent.daily-summary` på `orbEventBus` så Orb-widget pulser.
9. **On-demand "Planlegg uka"-knapp**: i prosjekt-hub-toppen; kjører planner med valgt scope (alle, prosjekt, mine).
10. **Audit + spor**: alle agent-kjøringer logges i `audit_logs` med `action='pm_agent_run'`. Krasj/timeout fanges og rapporteres i innboksen som "PM-agent trenger hjelp".

## Architectural constraints
- PM-agent-LLM-kallene MÅ ha timeout (≤30 s), 1 retry og budsjett-vakt. Følg samme mønster som autopilot-engine (#2380).
- Agent-runner MÅ være idempotent — samme `task_id + agent_kind + nonce` skal aldri kjøre to ganger.
- Orb-events går KUN via `orbEventBus.emit()` — ikke direkte canvas-mutering.
- Signal-adaptere kjøres fra eksisterende scheduler, ikke ny prosess; bruk `automation_runs` med kind-prefiks `pm_signal_*` for idempotens.
- Tenant-scope: agent-kjøringer på en oppgave arver oppgavens tenant; PM-agent leser kun signaler innen samme tenant.

## Relevant files
- `server/services/workflow-engine/engine.ts`
- `server/engines/autopilot-engine.ts`
- `server/kaptein-tools.ts`
- `server/orb-realtime.ts`
- `server/routes/autopilot.ts`
- `server/services/helpdesk/`
- `server/scheduler.ts`
- `client/src/lib/orbEventBus.ts`
