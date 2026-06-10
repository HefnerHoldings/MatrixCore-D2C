# Kunder K-1: Datamodell og analytics-fundament

## What & Why
Legger fundamentet for hele Kunder-løftet: nye felter på `customers`, nye tabeller for notater/oppgaver/helse-historikk, denormalisering av NPS, og en daglig job som beregner Health Score, predikert neste-ordre-dato og predikert 12-mnd CLV. Uten dette kan ikke K-2/K-3/K-4 bygge UI eller segment-regler på toppen.

## Done looks like
- `customers`-tabellen har nye felter: `health_score` (0–100), `predicted_next_order_at`, `predicted_clv_12m_ore`, `last_nps_score`, `last_nps_at`, `tags` (text[]), `credit_limit_ore` (B2B).
- Nye tabeller finnes og er migrert: `customer_notes` (admin_id, customer_id, body, pinned, created_at), `customer_tasks` (assignee, due_at, status, related_thread_id, customer_id), `customer_health_history` (customer_id, snapshot_date, health_score, components-JSON).
- Daglig scheduler-job kjører i `server/scheduler/` og oppdaterer `health_score`, `predicted_next_order_at`, `predicted_clv_12m_ore` for alle aktive kunder, og skriver ett rad pr kunde til `customer_health_history`.
- Health Score-formel implementert med vekter: 40 % RFM-score, 30 % (1 − churn_prob fra `dropout_profiles`), 20 % NPS (normalisert 0–100), 10 % support-friksjon (åpne saker / SLA-brudd siste 30 dg). Vektene leses fra `system_settings.customer_health_weights` så de kan justeres uten kode-endring.
- NPS denormaliseres: trigger eller scheduler oppdaterer `last_nps_score`/`last_nps_at` på `customers` når nye `survey_responses` med NPS-spørsmål kommer inn.
- Backfill-script (`scripts/backfill-customer-health.ts`, idempotent) fyller historiske `customer_health_history` for siste 90 dg så tidslinjen i K-2 har data fra dag 1.
- `phone unique` er løsnet til `unique nullable` eller erstattet av compound-constraint så B2B-kontaktpersoner uten telefon kan opprettes (K22).

## Out of scope
- All UI-bygging (skjer i K-2/K-3/K-4).
- Selve ML-modellen for `predicted_next_order_at` — bruk en enkel heuristikk (RFM-frekvens-snitt + recency) som første versjon. Bytt til ML-modell senere.
- B2B-bedrifts-hierarki/parent-child-orgnummer (K-4).

## Steps
1. **Schema-utvidelse** — Legg til de nye feltene på `customers` og opprett `customer_notes`, `customer_tasks`, `customer_health_history` i `shared/schema/orders.ts` (eller egen `customer-extras.ts`). Kjør `npm run db:push -- --force`.
2. **Health Score-tjeneste** — Implementer `server/services/customer-health-service.ts` med `computeHealthScore(customerId)` som leser RFM, churn, NPS og support-tickets og returnerer score + komponent-breakdown. Vektene fra `system_settings`.
3. **Predikert neste ordre + CLV** — Implementer `predictNextOrderDate(customer)` (heuristikk) og `predictClv12mOre(customer)` (RFM-monetary × forventet frekvens × 12 mnd) i samme service.
4. **NPS-denormalisering** — Hook i NPS-survey-respons-handler (eller daglig backfill) som oppdaterer `customers.last_nps_score` / `last_nps_at`.
5. **Daglig scheduler-job** — Ny job i `server/scheduler/` (`customer-health-daily.ts`) som looper aktive kunder, beregner alle tre, oppdaterer `customers` og skriver snapshot til `customer_health_history`. Idempotent pr (customer_id, snapshot_date).
6. **Backfill-script** — `scripts/backfill-customer-health.ts` for historiske 90 dg + initial fyll av denormaliserte felter.
7. **Phone-constraint** — Drop `unique`-constraint på `customers.phone` eller bytt til partial unique index (`WHERE phone IS NOT NULL`).

## Relevant files
- `shared/schema/orders.ts`
- `server/services/segment-service.ts`
- `server/services/loyalty-service.ts`
- `server/scheduler/`
- `client/src/pages/admin/_shell/Kunde360Drawer.tsx`
- `client/src/pages/admin/_shell/KundeVerkstedet.tsx`
