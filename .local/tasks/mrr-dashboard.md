# MRR-dashboard med Activation/Expansion/Contraction

## What & Why
Vi har `subscriptions-analytics.ts` og `profit-engine.ts`, men mangler et standardisert MRR-view med de fire kategoriene som brukes i SaaS-rapportering: Existing (uendret MRR fra forrige periode), Activation (nye abonnement), Expansion (oppgraderinger), Contraction (nedgraderinger + pauser). Uten dette kan vi ikke måle revenue momentum eller effekten av churn-tiltak.

## Done looks like
- Admin-dashbordet har en ny "Abonnement"-seksjon med:
  - Stablet søylediagram over MRR per måned (fargekodede buckets: Existing/Activation/Expansion/Contraction/Churn).
  - Nøkkel-KPIer over diagrammet: Total MRR, MRR Vekstrate, ARR, Aktive abonnenter, Churn Rate, Gjennomsnittlig MRR per kunde, Estimert LTV (= Avg MRR / Churn Rate).
  - Tabell under diagrammet med drilldown per plan/produkt og CSV-eksport.
- Datagrunnlaget beregnes av en ny daglig snapshot-jobb som lagrer MRR-bevegelse i `subscription_mrr_snapshots`-tabellen.
- Tidsvalgvelger for 3/6/12 måneder.
- Korrekt håndtering av opprydningsdata: abonnement som ble "Contraction" teller ikke som nytt "Activation" neste periode.

## Out of scope
- Trial-dashboard (eget task i Revenue OS-sporet).
- Cohort-retensjon (fase 2).
- Revenue Recognition / accrual-regnskaps-view.

## Steps
1. **Schema** — ny `subscription_mrr_snapshots`-tabell med (tenantId, date, planId, existingMrr, activationMrr, expansionMrr, contractionMrr, churnMrr); db:push.
2. **Snapshot-jobb** — daglig scheduler-jobb som sammenligner aktive abonnement mot gårsdagens snapshot og fordeler MRR-endringer på riktig bucket.
3. **API-endepunkt** — `GET /api/admin/analytics/mrr?from=&to=&planId=` som aggregerer snapshots og returnerer serien + KPI-sammendrag.
4. **Dashboard-UI** — ny fane/seksjon i admin med stablet søylediagram (Recharts), KPI-cards og drilldown-tabell med CSV-eksport.

## Relevant files
- `server/routes/subscriptions-analytics.ts`
- `server/routes/dashboard-pulse.ts`
- `server/scheduler/index.ts`
- `shared/schema/membership.ts`
- `client/src/pages/admin/`
