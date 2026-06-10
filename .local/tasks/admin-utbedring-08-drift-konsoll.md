# Drift-konsoll: flags, status, jobber, makroer

## What & Why
Når admin må slå av/på funksjoner gjøres det med code-deploy. Når en jobb feiler er det vanskelig å manuelt re-trigge. Det finnes ingen offentlig status-side ved nedetid. Innboksen mangler SLA-tider og makroer, og det finnes ingen CSAT-måling etter saksavslutning. Denne bolken bygger en samlet drift-konsoll som lar deg styre utrulling, kjøre jobber manuelt, kommunisere status til kunder, og heve kundeservice-kvaliteten.

## Done looks like
- MatrixCore → Feature flags lar admin skru funksjoner av/på per front og per kunde-segment, med gradvis utrulling (5%/25%/100%)
- Offentlig `/status`-side viser komponentenes helsetilstand og pågående/historiske hendelser
- MatrixCore → Hendelser lar admin opprette og oppdatere incident-meldinger som vises på status-siden
- MatrixCore → Jobber lar admin se schedulerte jobber, manuelt kjøre/teste dem, og lese siste kjøre-resultat
- MatrixCore → Backup viser eksport-jobbenes status og lar deg laste ned siste backup
- Innboksen har konfigurerbare SLA-tider per kategori, ferdige svar-makroer, og automatisk CSAT-spørreskjema etter avsluttet sak
- AI-assistenten i innboksen bruker en redigerbar kunnskapsbase som drift kan vedlikeholde

## Out of scope
- A/B-eksperimenter med metrikk-evaluering (egen analyse-bolk)
- Disaster recovery på flere regioner (single-region OK foreløpig)
- Telefoni-integrasjon i innboksen (kun epost/SMS/chat)

## Steps
1. **Feature flags** — Datamodell `feature_flags` (key, frontId, segment, prosent, enabled), helper-API `isEnabled(key, ctx)`, admin-UI for å sette flagg per front/segment med gradvis utrulling.
2. **Status-page + incident management** — Offentlig side `/status` med komponenter (web, ordre, betaling, mail, sms) og incident-feed. Admin-side for å publisere/oppdatere incidents.
3. **Jobb-trigger UI** — Liste over alle scheduler-jobber, siste kjøring, neste planlagte, manuell-kjør-knapp, og logg-drill-down per kjøring.
4. **Backup-status** — Vis status på siste eksport av kritiske tabeller (ordre, kunder, regnskap), gi nedlastings-lenke, og varsel hvis backup mangler over 24 timer.
5. **Innboks-makroer + SLA** — Lagre svar-templater, konfigurer SLA-tider per kategori, vis nedtelling i innboks-listen, eskaler ved brudd.
6. **CSAT + AI-knowledge-base** — Send automatisk CSAT-skjema etter avsluttet sak, vis snittscore i admin. Knowledge-base-redaktør (markdown-artikler) som AI-assistenten henter fra ved svar.

## Relevant files
- `server/scheduler/index.ts`
- `server/scheduler/ecommerce-jobs.ts`
- `server/scheduler/subscription-renewals.ts`
- `server/services/notifications/driftsko-alerts.ts`
- `server/routes/admin-modules.ts`
- `shared/schema/system.ts`
- `shared/schema/admin-modules.ts`
- `client/src/pages/admin/_routes.ts`
- `client/src/pages/admin/_shell/_shell.tsx`
