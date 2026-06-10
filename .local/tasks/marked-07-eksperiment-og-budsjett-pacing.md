# Eksperimenter i kampanjer og budsjett-pacing

## What & Why

`marketing_experiments`-tabellen finnes og A/B-test-opprettelse fungerer fra Sider, men eksperimenter er en silo: kampanje-detaljsiden vet ingenting om kjørende eksperimenter, og det finnes ingen prognose for budsjett-pacing på Markedsplassen. Vi knytter eksperimenter inn i kampanje-livssyklusen og legger til en pacing-prognose som varsler før budsjettet brennes opp.

## Done looks like

- Kampanje-detaljsiden viser et eksperiment-panel med kjørende og fullførte eksperimenter knyttet til kampanjen, inklusive variant-fordeling og statistisk signifikans (når nok data).
- Nytt eksperiment kan opprettes direkte fra panelet med kampanjen forhåndsvalgt.
- Markedsplassen har et nytt KPI-kort «Budsjett-pacing» som ekstrapolerer dagens spend-rate mot månedsbudsjettet og viser estimert oppbruk-dato.
- Når estimert oppbruk er innen 7 dager, varsles redaktør via portal-alarm-kanalen.

## Out of scope

- Holdout/incrementality-tester (kan komme som follow-up).
- Endring av selve eksperiment-CRUD-en.

## Steps

1. **Eksperiment-panel i kampanje-detalj** — leser eksperimenter knyttet til kampanjen, viser variant-fordeling og signifikans-status.
2. **Opprett-eksperiment-snarvei** — gjenbruk eksisterende eksperiment-modal med kampanje-id forhåndsvalgt.
3. **Budsjett-pacing-beregning** — tjeneste som ser på spend-trend siste N dager, ekstrapolerer mot månedsbudsjett per kampanje og aggregert.
4. **KPI-kort + portal-alarm** — vis pacing på Markedsplassen og send portal-alarm når terskel brytes.

## Relevant files

- `client/src/pages/admin/_shell/KampanjeDetalj.tsx`
- `client/src/pages/admin/_shell/MarkedsPlassen.tsx`
- `server/routes/experiments.ts`
- `server/routes/marketing-center.ts`
- `server/services/portal-alerts/`
- `shared/schema/marketing.ts`

## Avhengigheter

Avhenger av UI-rens-oppgaven for å unngå konflikt på Markedsplassen-fila.
