# Ukentlig Autopilot & Intelligent Targeting

## What & Why
Bygg den komplette automatiserte produksjonsloopen: en scheduler som ukentlig analyserer ytelsesdata, oppdaterer Playbook, genererer nye kreative assets (tekst, bilde, video, landingssider), kjører dem gjennom Quality Gate, og legger alt i review-kø for admin-godkjenning. Koblet med intelligent targeting som foreslår optimal målgruppe per kreativ basert på historisk data. Synlig i både Admin og Partner Portal.

## Done looks like
- Ukentlig scheduler (konfigurerbar dag/tid) som automatisk kjører komplett produksjonsflyt
- Produksjonsflyt per uke: (a) importere ytelsesdata, (b) oppdatere Playbook, (c) generere kampanjerapport, (d) produsere N annonsetekster, M bilder, K videoer, L landingssider basert på Playbook-mønstre
- Review-kø i admin: visuell liste med forhåndsvisning, Quality Gate-score, targeting-forslag, og godkjenn/avvis/rediger actions
- Intelligent targeting per kreativ: "Denne hook-type+tone har historisk best ROAS hos [demografisk segment] via [plassering]"
- Segment-kobling: RFM-segmenter og visitor clusters informerer strategibrief-generering
- Produksjonslogg med full historikk: hva ble generert, Quality Gate-score, godkjenningsstatus, ytelse etter publisering
- Partner Portal: partnere ser sin ukentlige rapport, nye anbefalte kreative assets, og targeting-forslag
- Dashboard-widget i admin som viser autopilot-status og neste kjøring

## Out of scope
- Automatisk publisering uten admin-godkjenning (alltid review først)
- Budsjettallokering mot annonseplattformer
- Automatisk pausering/skalering av kampanjer

## Tasks

1. **Autopilot scheduler** — Cron-basert scheduler som kjører ukentlig. Konfigurerbar i admin (dag, tid, antall assets per type). Statusovervåkning med siste kjøring, neste kjøring, og feillogging.

2. **Produksjonsflyt-orkestrering** — Utvid orchestrator.ts med ny flyt: (a) hent Playbook, (b) generer strategibrief basert på Playbook + segmentdata, (c) kjør angle→copy→visual→compliance pipeline for konfigurert antall varianter, (d) generer landingssider, (e) kjør Quality Gate på alt, (f) legg resultater i review-kø.

3. **Review-kø UI** — Ny admin-seksjon under Markedsføring: visuell liste over autopilot-genererte assets med forhåndsvisning (bilde, tekst, video-thumbnail, LP-preview). Bulk-godkjenning, individuelle redigeringer, og avvisning med feedback.

4. **Intelligent targeting-motor** — Koble Playbook winning patterns til demografisk ytelsesdata. For hver ny kreativ: beregn "optimal målgruppe" basert på historiske krysskoblinger mellom kreative DNA-trekk og demografiske segmenter med best ROAS.

5. **Segment-informert brief-generering** — Utvid strategibrief-generering til å ta inn RFM-distribusjonen og visitor cluster-data. Briefs bør adressere: "Du har 340 'at_risk'-kunder — generer re-engagement kreative" eller "Dine champions er 70% kvinner 30-45 — optimer for denne gruppen."

6. **Produksjonslogg og historikk** — Ny tabell `autopilot_runs` med full historikk: tidspunkt, antall genererte per type, Quality Gate pass/fail rate, godkjenningsrate, og post-publish ytelse (kobles til variant-data etter 7 dager).

7. **Partner Portal — Ukentlig rapport og anbefalinger** — Partnere ser en auto-generert ukentlig oppsummering med: topp-varianter, demografiske innsikter, nye anbefalte kreative assets (fra autopilot), og targeting-forslag for deres kampanjer.

8. **Dashboard-widget** — Admin-dashboard-kort som viser: autopilot-status (aktiv/pauset), neste kjøring, sist kjøring med resultatoppsummering, og snarvei til review-kø.

## Relevant files
- `server/engines/orchestrator.ts`
- `server/engines/strategy-engine.ts`
- `server/engines/playbook-engine.ts`
- `server/engines/analysis-engine.ts`
- `server/scheduler/marketing-jobs.ts`
- `server/scheduler/content-generation.ts`
- `server/services/segment-service.ts`
- `server/rfm-engine.ts`
- `server/prediction-engine.ts`
- `shared/schema/intelligence.ts`
- `shared/schema/marketing.ts`
- `client/src/pages/admin/index.tsx`
- `client/src/pages/partner/PartnerPortal.tsx`
- `client/src/pages/partner/sections/Rapporter.tsx`
