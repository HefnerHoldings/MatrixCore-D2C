# Tilbake-komme-flyt, Min side og admin-godkjennings-kø

## What & Why
Lukk kunde-flyten ved å la kunder komme tilbake senere for å laste opp bilde/video, gi dem oversikt over åpne tilbud på Min side, og bygg admin-godkjennings-køen som vurderer alt over 100 kr basert på kvalitet, representerbarhet og relevans. Dette gjør hele systemet komplett fra kunde sender inn til pengene utbetales.

## Done looks like
- Kunden får en bekreftelses-e-post etter undersøkelsen som inneholder lenke til opplastings-skjermen for trinn 2/3-tilbud (når relevant)
- Lenken er HMAC-signert resume-token, åpner direkte til opplastings-skjermen uten pålogging
- Påminnelses-e-post sendes automatisk på dag 7, 14 og 21 hvis tilbudet ikke er brukt
- Tilbud utløper etter 30 dager (konfigurérbart per undersøkelse)
- Ny "Mine tilbud"-seksjon på Min side på alle tre fronter viser åpne tilbud med tellverk, status og direkte-lenke til opplasting
- Kunden kan velge bilde (300 kr) eller video (500 kr) på samme skjerm
- Kunden ser status: "Venter på godkjenning" / "Godkjent — 300 kr utstedt" / "Avvist — årsak"
- Ny admin-side `Godkjennings-ko.tsx` med 3 faner: Bilder, Videoer, Intervju-kandidater
- Hver innsending har sjekkliste med 3 obligatoriske haker: Kvalitet OK / Representerbart OK / Relevant OK
- "Godkjenn og utbetal"-knappen er deaktivert til alle tre er krysset
- Avvisning krever valg av én av faste årsaker (kvalitet/representerbart/relevant/annet) + valgfri kommentar som sendes til kunden
- AI pre-screening setter foreslåtte verdier på hakene (men admin har siste ord): kvalitets-score for bilde, transkripsjon + innholds-flagg for video
- SLA-varsel (rød pil) når innsending er > 7 dager uten godkjenning
- Drift-varsel utløses ved 5+ ubehandlede elementer eldre enn 3 dager
- Aktivitets-logg per element viser hvem godkjente/avviste når og med hvilken kommentar

## Out of scope
- Selve gavekort-utstedelsen (gjør i Task #1)
- Selve undersøkelse-byggeren og storefront-rendereren (gjør i Task #2)
- AI-prompts-administrasjon (gjør i Task #3)
- Ditt Selskap-undersøkelsen som første konkrete bruk (gjør i Task #5)

## Steps
1. **Datamodell** — Opprett `survey_open_offers` (responseId, tier, status, expiresAt, resumeToken, remindersSent jsonb). Opprett `survey_ugc_submissions` (responseId, mediumType, filePath, quote, consents jsonb, moderationStatus, criteriaQuality bool, criteriaRepresentable bool, criteriaRelevant bool, aiPrescreenScores jsonb, approvedBy, approvedAt, rejectionReason). Opprett `survey_interview_intents` med samme criteria-felter. Opprett `survey_approval_queue` (felles kø-tabell med itemType, itemId, status, slaDeadline).
2. **Resume-token og opplastings-rute** — Ny token-type `survey_resume` i `referral-token.ts`. Ny storefront-rute `/undersokelse/opplasting/:token` som viser opplastings-skjermen direkte med valg av bilde/video.
3. **Bilde- og video-opplasting** — Bruk eksisterende `object_storage` + `video_reviews`-mønster. Lagre rå-fil i `private/survey-ugc/`. Validering: bilde max 10 MB JPEG/PNG/HEIC, video max 100 MB MP4/MOV med varighet 10-90 sek.
4. **Min side "Mine tilbud"** — Nytt endpoint `GET /api/account/survey-offers` returnerer åpne tilbud for innlogget kunde på tvers av fronter. Frontend-seksjon på Min side på alle tre fronter med tellverk og status-pills.
5. **Påminnelses-jobb** — Ny daglig jobb `survey-offer-reminder-dispatcher` som sender e-post på dag 7/14/21 og markerer `expired` på dag 30. Idempotent.
6. **Admin-godkjennings-kø** — Ny side `client/src/pages/admin/_shell/Godkjennings-ko.tsx` under marked-hub. Tre faner: Bilder, Videoer, Intervju-kandidater. Tabell med kunde, produkt, dato, tommelnegl/spiller, AI-pre-screen-score. Klikk-til-detalj med full-størrelse media, sitat, samtykker, AI-flagg, sjekkliste med 3 haker, godkjenn/avvis-knapper.
7. **AI pre-screening** — Bilder: bruk OpenAI vision til å score kvalitet (0-1), flagge AI-generert innhold, sjekke at produkt er synlig. Videoer: bruk OpenAI til transkripsjon + innholds-analyse (negative ord, helsekrav, konkurrent-omtale). Lagres i `aiPrescreenScores` ved innsending.
8. **Godkjenn-flyt** — Når alle 3 haker er krysset og admin klikker "Godkjenn og utbetal": atomisk operasjon som setter `moderationStatus='approved'`, kaller `issueGiftCard` fra Task #1 (300 eller 500 kr basert på mediumType), sender godkjent-e-post, oppdaterer `survey_open_offers.status='approved'`. Filen flyttes fra `private/survey-ugc/` til `public/marketing/`.
9. **Avvis-flyt** — Krever valg av faste årsaker. Sender avvist-e-post med årsak. Filen blir værende i `private/` for evt. anke.
10. **Intervju-kandidat-flyt** — Egen fane i godkjennings-køen. Statuser: `pending_review` → `selected_for_outreach` → `interview_scheduled` → `interview_completed` → `rights_transferred` → `rewarded`. Kontakt-knapper (mailto, click-to-call via Twilio). Notat-felt. Belønning utstedes manuelt først etter `rights_transferred`-status.
11. **SLA + drift-varsel** — Beregn `slaDeadline = createdAt + 7 dager`. Vis rød pil ved overskridelse. Daglig sjekk: hvis 5+ elementer er > 3 dager gamle og ubehandlet, kall `dispatchAdHocAlert` med kind `survey_approval_backlog`.
12. **Aktivitets-logg** — Ny tabell `survey_approval_audit` som logger alle handlinger per element. Vises som tidslinje i detaljvisningen.
13. **Tester** — Integrasjonstest mot ekte test-DB som dekker hele flyten: positiv respons → bilde lastet opp via resume-token → admin krysser 3 haker → 300 kr-gavekort utstedt → kunde ser "godkjent" på Min side. Egen test for video → 500 kr. Egen test for avvisning. Egen test for utløp etter 30 dager.

## Relevant files
- `server/services/referral-token.ts`
- `server/routes/reviews.ts`
- `client/src/pages/admin/_shell/Driftsko.tsx`
- `client/src/pages/admin/_shell/QuizTrakt.tsx`
- `server/services/notifications/driftsko-alerts.ts`
- `server/services/object-storage.ts`
