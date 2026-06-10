# Kansellerings-survey med AI-oppsummering

## What & Why
Når en kunde kansellerer et abonnement vet vi ikke *hvorfor*. Vi har win-back-e-post (7/21/45d), men ingen feedback-loop. En kansellerings-survey gir strukturert churn-data, og Claude kan oppsummere fritekst-svar automatisk slik at admin slipper å lese hundrevis av åpne svar.

## Done looks like
- Ny `subscription_cancellation_responses`-tabell med felt for `subscriptionId`, `customerId`, `reason` (enum), `freeText`, og `savedBy` (pause/downgrade/none — for å måle om save-tilbudet hjalp).
- Kanselleringsflyten på `/min-side` viser en enkel modal med 6 reasons (Pris, Produktet passer ikke, Bruker det ikke, Mangler funksjonalitet, Støtteopplevelese, Alternativ løsning) + fritekst-felt.
- Etter innsending tilbys kunden et soft-save-tilbud (pause, rabatt, downgrade) basert på valgt reason.
- Survey-data er synlig i admin under Kunde-detalj og som aggregert rapport (reason-fordeling, fritekst-liste) under Abonnement-analytikk.
- En ukentlig Claude-summary-jobb leser alle nye fritekst-svar og produserer 3 konkrete forbedring-forslag per tenant, vist som kort i admin Drift-dashbordet.
- Win-back-flyten i `subscription-actions.ts` merkes med `cancellationReason` slik at riktig win-back-mal sendes (pris → rabatt-mail, mangler funksjonalitet → feature-roadmap-mail).

## Out of scope
- Automatisk sending av save-tilbud uten admin-godkjenning (kommer i Revenue Agents-task).
- CSAT/NPS-undersøkelse (annet task).

## Steps
1. **Schema** — ny `subscription_cancellation_responses`-tabell; db:push.
2. **Kansellerings-modal** — utvid kanselleringsflyten i `/min-side` med survey-steg + soft-save-steg; POST til nytt endepunkt.
3. **Backend** — lagre svar, koble til win-back-flow med reason-tag.
4. **Admin UI** — vis svar i Kunde-detalj; legg til aggregert rapport i Abonnement-analytikk.
5. **Claude-summary-jobb** — ukentlig scheduler-jobb som sender fritekst-svar til Claude og lagrer summary som `system_settings`-nøkkel per tenant; vis i Drift-dashbordet.

## Relevant files
- `server/services/subscription-actions.ts`
- `server/services/subscription-notifications.ts`
- `shared/schema/membership.ts`
- `server/scheduler/index.ts`
- `client/src/pages/min-side/`
- `server/routes/subscriptions-analytics.ts`
