# Konsolider meldings-flows og åpne segment-overgangs-trigger

## What & Why

Per i dag har vi fire overlappende inngangs-punkter for å lage en flow: «E-post-flyter», «SMS-flyter», «Push-flyter», «Cross-channel» og en avansert «Workflows / Workflow-bygger». Brukere må gjette hvor de skal lage en multi-kanal-trigger, og det finnes ingen native trigger for «kunde gikk fra champions til at_risk». Vi rydder ved å samle de tre kanal-spesifikke listene under én side med kanal-filter, og legger til en ny segment-overgangs-trigger i workflow-byggeren.

## Done looks like

- Sidebar-seksjonen «Meldinger» har én oppføring «Meldings-flyter» (i tillegg til «Cross-channel», «Utboks», «Mal-bibliotek»). Klikk åpner én side med kanal-filter (alle / e-post / SMS / push) og samme bygger uansett valg.
- De gamle dypene `/admin/marked/epost`, `/sms`, `/push` redirecter til den nye siden med riktig kanal-filter forhåndsvalgt.
- Workflow-byggeren har en ny trigger-type «Segment-medlemskap endret» med valg for kilde-segment, mål-segment og retning (inn/ut/begge veier).
- En bakgrunnsjobb tar daglig snapshot av segment-medlemskap og fyrer triggeren når en kunde flytter mellom de valgte segmentene.

## Out of scope

- Re-design av selve workflow-bygger-canvasen.
- Endring av cross-channel-siden.
- Nye actions (kun ny trigger).

## Steps

1. **Slå sammen til én meldings-flyt-side** — bygg en ny side som leser fra eksisterende `marketing_flows`-endepunkt og lar brukeren filtrere på kanal-tag. Behold alle test-id-er fra de gamle sidene.
2. **Sidebar + redirect** — én oppføring i menyen, redirect-tabell for legacy-URL-er som setter kanal-filter via query-param.
3. **Ny trigger i workflow-byggeren** — utvid trigger-listen og config-skjema med segment-medlemskaps-trigger.
4. **Snapshot-jobb og evaluator** — daglig (eller hyppigere) snapshot av kunde-segment-medlemskap, diff mot forrige snapshot og fyring av matchende workflow-instanser via eksisterende workflow-engine.

## Relevant files

- `client/src/pages/admin/_shell/EpostFlows.tsx`
- `client/src/pages/admin/_shell/SmsFlows.tsx`
- `client/src/pages/admin/_shell/PushFlows.tsx`
- `client/src/pages/admin/_shell/WorkflowBygger.tsx`
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/pages/admin/_routes.ts`
- `server/routes/workflows.ts`
- `server/scheduler/marketing-jobs.ts`
- `shared/schema/marketing.ts`
