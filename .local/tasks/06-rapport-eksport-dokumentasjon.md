# Rapport, eksport og endelig dokumentasjon

## What & Why
Lukk loopen ved å bygge admin-rapportering på tvers av alle undersøkelser, eksport-funksjonalitet, dashboard-widgets, og oppdatere all systemdokumentasjon (replit.md + analyse-dokumentet) til å reflektere det faktisk leverte systemet etter at E2E-tester fra Task #5 har bestått.

## Done looks like
- Ny admin-side `Tilfredshets-rapport.tsx` viser per-undersøkelse-statistikk: antall invitasjoner, fullføringsrate, NPS-snitt, sentiment-fordeling, antall belønninger utstedt per trinn, total kostnad, top temaer fra AI
- Drill-down: klikk på en undersøkelse for å se per-spørsmål-fordeling, fritekst-oppsummering generert av AI, liste over siste 50 svar
- A/B-testing av invitasjons-emnefelt: bygger støtter to varianter, rapporten viser åpne-rate per variant med signifikans-test
- CSV/Excel-eksport per undersøkelse (alle svar, alle godkjente UGC, alle intervju-kandidater)
- Dashboard-widget på hovedsiden viser: åpne ubehandlede godkjenninger, ny-svar-i-dag, NPS-trend siste 30 dager
- Negative svar flagges automatisk til support-systemet (eksisterende driftskø)
- Sentiment-trender vises i Inntekts-prognose-siden (parallell tids-akse: omsetning vs NPS)
- `replit.md` oppdatert med beskrivelse av hele systemet, hvilke flagg som styrer det, og hvordan det henger sammen med eksisterende komponenter
- Analyse-dokumentet `.local/analyse-tilfredshet-undersokelse-2026.md` oppdatert med "Implementert"-sjekkmerker per komponent, og en "Avvik fra planen"-seksjon hvis noe ble løst annerledes
- E2E-testen fra Task #5 dokumentert i `replit.md` med kommando for å kjøre den

## Out of scope
- Bygging av selve undersøkelsene (gjøres i Task #5 og senere undersøkelse-tasker)
- Cross-sell-bruk av godkjente UGC (egen task senere)
- Multi-språk-rapport (kommer hvis behov)

## Steps
1. **Rapport-endpoint** — `GET /api/admin/surveys/:id/report?days=N` returnerer aggregerte tall for én undersøkelse: invitasjoner sendt, fullført, NPS-fordeling (0-10 buckets), sentiment-fordeling, belønninger per trinn, total kostnad i kr, gjennomsnittlig sentiment-score over tid.
2. **Drill-down-endpoint** — `GET /api/admin/surveys/:id/responses?cursor=&limit=&filter=` returnerer paginerte svar med fritekst, AI-bucket, evt. UGC-status. AI-oppsummering av siste 100 fritekst-svar via egen prompt-template (cacher resultatet 24t).
3. **Tilfredshets-rapport-side** — Ny side `client/src/pages/admin/_shell/Tilfredshets-rapport.tsx` under marked-hub. Velgbare undersøkelser, datointervall, KPI-kort, NPS-fordelings-graf, sentiment-pie, belønnings-liste, drill-down-tabell.
4. **A/B-emnefelt** — Utvid `survey_invitations` med `subjectVariantKey`. Trigger-noden støtter nå to varianter med vekt. Rapport viser åpne-rate per variant (krever åpnings-tracking — bruk Resend webhooks).
5. **CSV/Excel-eksport** — `GET /api/admin/surveys/:id/export.csv` og `.xlsx`. Tre eksport-typer: alle svar, godkjente UGC (med public URL), intervju-kandidater.
6. **Dashboard-widget** — Ny widget i `client/src/pages/admin/_shell/Hjemskjerm.tsx` (per-rolle): "Tilfredshet" som viser ubehandlede godkjenninger, dagens nye svar, NPS-trend mini-graf.
7. **Negativ-svar-til-support** — Ved sentiment-bucket = `negativ` eller `krever_oppfølging`: opprette automatisk en `communication_log`-rad i support-systemet med tilbakemelding + kunde-info + lenke tilbake til svar-detaljvisning.
8. **Sentiment-trend i prognose** — Utvid `InntektsPrognose.tsx` med valgfri NPS-tids-akse (sekundær Y-akse) for å se om omsetning-endringer korrelerer med NPS-endringer.
9. **Oppdater replit.md** — Skriv ny seksjon "Tilfredshets-undersøkelse-system" som beskriver: hva det er, hvilke flagg som styrer det, hvilke admin-sider som finnes, hvordan en ny undersøkelse lages, hvordan E2E-testen kjøres.
10. **Oppdater analyse-dokument** — Marker hvert kapittel i `.local/analyse-tilfredshet-undersokelse-2026.md` med "✓ Implementert" eller "✗ Avvik (se nedenfor)". Legg til ny seksjon "11. Implementeringsavvik" som dokumenterer ev. forskjeller mellom planen og det leverte. Oppdater åpne spørsmål: marker hvilke som ble besvart, hvilke som fortsatt er åpne.
11. **Tester** — Tester for rapport-aggregering, A/B-signifikans-beregning, CSV-eksport-format. Snapshot-test av rapport-siden.

## Relevant files
- `client/src/pages/admin/_shell/QuizTrakt.tsx`
- `client/src/pages/admin/_shell/InntektsPrognose.tsx`
- `client/src/pages/admin/_shell/Hjemskjerm.tsx`
- `server/routes/quiz-funnel-report.ts`
- `replit.md`
- `.local/analyse-tilfredshet-undersokelse-2026.md`
