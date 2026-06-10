# Customer Revenue Profile + Revenue Action Queue

## What & Why
Vi har identitets-graph, profit-engine og CDP, men ingen samlet "revenue health"-view per kunde og ingen operativ handlings-kø der teamet ser hvilke kunder som krever handling denne uken. Uten dette er analytics bare dashboards — data som ikke fører til handling. Revenue Action Queue gjør innsikten operativ: en prioritert liste over kunder med forventet MRR-risiko, anbefalt tiltak, approval-krav og outcome-sporing.

## Done looks like
- Ny `customer_revenue_profiles`-tabell: `customerId`, `tenantId`, `paymentHealthScore` (0–100), `usageHealthScore`, `churnProbability`, `expansionPotential`, `totalMrr`, `ltv`, `lastPaymentStatus`, `openDunningStage`, `lastCalculatedAt`. Oppdateres daglig av en bakgrunns-jobb.
- Ny `revenue_actions`-tabell: `id`, `tenantId`, `customerId`, `subscriptionId`, `actionType` (enum: `dunning_follow_up`, `save_offer`, `trial_nudge`, `expansion_prompt`, `payment_link`), `priority` (high/medium/low), `suggestedAction` (tekst), `estimatedMrrAtRisk`, `expectedEffect`, `requiresApproval` (bool), `assignedTo`, `dueAt`, `status` (open/approved/done/dismissed), `outcome`, `closedAt`.
- Daglig jobb beregner revenue health per kunde og oppretter `revenue_actions` for kunder med høy churn-risiko eller åpen dunning; bruker enkle regler i v1 (score-terskel, dunning-stage, dager siden siste betaling).
- Claude-prompt oppsummerer kontekst per kunde og foreslår `suggestedAction`-tekst.
- Admin "Revenue"-side med to faner: (1) Handlingskø — liste over åpne actions sortert på MRR-risiko, med godkjenn/avvis/fullfør-knapper og filter på type/status/assigned; (2) Kundehelse-oversikt — tabell over alle kunder med health scores, churn-sannsynlighet og LTV.
- For actions som krever godkjenning (rabatter, refunds, plan-endringer) kobles inn i eksisterende approval-mekanisme.

## Out of scope
- ML-basert churn-prediksjon (v1 bruker regelbasert scoring; ML-modell i fase 2).
- Automatisk sende tilbud uten godkjenning (agents-tasken bygger på toppen av dette).
- Customer Revenue Profile for B2B-kunder uten abonnement.

## Steps
1. **Schema** — `customer_revenue_profiles` og `revenue_actions`-tabeller; db:push.
2. **Scoring-jobb** — daglig bakgrunns-jobb som regner ut health scores fra `subscription_mrr_snapshots`, `subscription_dunning_state`, `subscriptions`; oppdaterer profiles og oppretter/oppdaterer actions.
3. **Claude-enrichment** — for hvert action-element hentes 2–3 setninger med kontekst fra subscription-historikk, og Claude genererer `suggestedAction`-tekst (lav token-kost, bruker hurtig modell).
4. **Backend API** — CRUD-endepunkter for `revenue_actions`; koble godkjenningsavhengige handlinger til eksisterende approval-queue.
5. **Admin Revenue-side** — ny side med handlingskø-tab (approve/avvis/fullfør + outcome-felt) og kundehelse-tab; koble til MRR-dashbordet (task #N) for felles flyt.

## Relevant files
- `server/routes/subscriptions-analytics.ts`
- `server/routes/intelligence.ts`
- `server/services/subscription-dunning.ts`
- `server/services/customer-ai-insights.ts`
- `shared/schema/membership.ts`
- `shared/schema/subscription-dunning.ts`
- `server/scheduler/index.ts`
- `client/src/pages/admin/`
