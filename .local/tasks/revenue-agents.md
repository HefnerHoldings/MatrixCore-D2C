# Revenue-agenter: Dunning Intelligence, Cancellation Save, Trial Conversion

## What & Why
Med Revenue Action Queue (forrige task) som plattform, BillingProviderAdapter som eksekveringskanal og cancellation-survey som feedback-signal kan vi nå bygge de tre første autonome revenue-agentene. Disse er ikke bare automatisering — de er lærende roller med klare KPIer, approval-policy og outcome-sporing. De representerer MatrixCORE sitt strategiske skille fra FastSpring: vi styrer ikke bare betalingen, vi *vokser og beskytter* abonnements-inntekten.

## Done looks like

**Dunning Intelligence Agent**
- Kjøres automatisk for hvert nytt failed payment (trigger via `subscription_events`-ledger).
- Leser `decline_code`, `paymentHealthScore`, plan-verdi, LTV, dager-som-kunde, åpen support-ticket.
- Klassifiserer og velger tiltak: (a) standard retry + SMS, (b) personlig e-post fra customer success, (c) betalingslenke-push, (d) grace period + phone call, (e) ikke redd kunden (margin for lav eller LTV for lav).
- Skriver anbefaling som `revenue_action` med `actionType=dunning_follow_up`; tiltak over lav risiko krever godkjenning.
- Registrerer outcome når dunning-state resolves; lagrer (input, output, godkjenning, outcome) for evals.

**Cancellation Save Agent**
- Kjøres når kunde initierer kanselleringsflyt (trigger fra kansellerings-survey-steget).
- Leser survey-svar (reason), abonnement-historikk, `churnProbability`, `paymentHealthScore`.
- Velger save-offer: pause, downgrade, 20 % rabatt i 3 måneder, support-call, feature-demo, eller "ikke redd" (dårlig fit/margin).
- Sender offer via kanalvalg (SMS, e-post, in-app) med konfigurerbar approval-threshold.
- Lagrer om tilbudet ble akseptert og hva MRR-effekten ble.
- Ukentlig Claude-rapport over hvilke offer-typer som fungerer best per churn-reason og segment.

**Trial Conversion Agent**
- Overvåker alle aktive trial-abonnement daglig.
- Leser antall core features aktivert, logg-ins siste 7 dager, dager igjen av trial.
- Klassifiserer: (a) engasjert → send "du er klar for neste steg"-mail, (b) passivt engasjert → foreslå onboarding-call, (c) ikke engasjert → foreslå feature-demo, (d) ghost → ikke bruk tid.
- Oppretter `revenue_action` med anbefalt tiltak; tiltak med høy conversion-sannsynlighet kan kjøres automatisk (lav risiko) etter konfigurerbar policy.
- Sporer trial → betalt konverteringsrate per agent-anbefaling.

**Felles infrastruktur**
- Ny `agent_runs`-tabell: `agentType`, `triggeredBy` (event ID), `input` (jsonb), `output` (jsonb), `modelUsed`, `promptVersion`, `approvalRequired`, `approvedBy`, `outcome`, `latencyMs`, `costUsd`, `createdAt`.
- Agent Control Tower-fane i admin: én rad per agent-type med success-rate, saved MRR, failed recommendations, human edit distance, cost per saved MRR, siste prompt-versjon.
- Ukentlig automatisk evaluerings-jobb: sammenligner agent-forslag med outcomes og flagger forbedrings-potensial til admin.

## Out of scope
- Expansion Agent og Pricing Experiment Agent (fase 2).
- Finance Reconciliation Agent og Compliance Agent (fase 3).
- ML-trent churn-modell (fase 2 — v1 bruker regelbasert + Claude).
- Fully autonomous execution uten human-in-the-loop (policy er godkjenning for medium+høy risiko i v1).

## Steps
1. **Agent-infrastruktur** — `agent_runs`-tabell; generisk `AgentRunner`-klasse i `server/services/agents/` med input/output-logging, approval-hook og outcome-oppdatering.
2. **Dunning Intelligence Agent** — trigger på `subscription_events` av type `charge.failed`; scoring-logikk + Claude-prompt for tiltaksvalg; skriv til `revenue_actions`.
3. **Cancellation Save Agent** — trigger på `subscription_cancellation_responses` insert; survey-reason → offer-mapping + Claude-tone; kanalvalg og sending via Resend/Twilio; outcome-logging.
4. **Trial Conversion Agent** — daglig scheduler-jobb; engagement-scoring fra abonnement-events; action-opprettelse + sending; konverteringsrate-sporing.
5. **Agent Control Tower UI** — ny fane under admin Revenue-siden; per-agent KPI-tabell; prompt-versjon-historikk; deaktiver/aktiver per agent.
6. **Ukentlig eval-jobb** — sammenligner siste 30 dagers agent-runs med outcomes; lager forbedrings-oppsummering via Claude og viser i Drift-dashbordet.

## Relevant files
- `server/services/subscription-dunning.ts`
- `server/services/subscription-actions.ts`
- `server/services/customer-ai-insights.ts`
- `server/services/billing-adapter.ts`
- `server/routes/intelligence.ts`
- `server/scheduler/index.ts`
- `shared/schema/subscription-dunning.ts`
- `shared/schema/membership.ts`
