# Undersøkelse-bygger og storefront-renderer

## What & Why
Bygg den visuelle node-graf-baserte undersøkelse-byggeren som lar admin lage hvilken som helst spørreundersøkelse uten å skrive kode. Inkluderer datamodell, admin-side med React Flow, og storefront-rendereren som lar kunder svare gjennom node-grafen. Dette er motoren som hele tilfredshets-systemet bygger på, og som skal kunne gjenbrukes til kanselleringsårsak-, leveranse-, og produkt-research-undersøkelser senere.

## Done looks like
- Admin kan opprette ny undersøkelse, dra-og-slipp noder fra et bibliotek, koble dem med edges, og publisere
- Node-typer: trigger (3 varianter), målgruppe-filter (4 varianter), spørsmål (5 varianter inkl. NPS, stjerne-skala, multi-valg, fritekst, bilde/video-opplasting), logikk (forgrening med regel-editor, slutt-node), handling (send e-post, send SMS, utsted gavekort, logg samtykke, flagg til kø, åpne tilbud)
- Inspector-panel viser konfigurasjon av valgt node (inkl. AI-foreslåtte spørsmåls-templates, premie-verdi, e-post-template-velger)
- Hver undersøkelse versjoneres — publisering oppretter immutable snapshot
- Pre-publish sjekkliste blokkerer publisering inntil 4 haker er krysset (samtykke-tekst gjennomgått, belønning ≤1000 kr eller rapporterings-rutine, 18+ filter, vilkår-side koblet)
- Storefront-renderer leser `graphJson` og navigerer kunden gjennom flyten på alle tre nettsteder
- Engangs-token i e-post-lenke (HMAC) gjør at kunden kan starte uten pålogging
- Daglig scheduler-jobb sender invitasjoner basert på trigger-regler (ordre + N dager, abo-kansellert, manuell, segment)
- Funksjon-bryter `survey_builder` styrer hele systemet

## Out of scope
- AI-assistent-funksjoner (foreslå spørsmål/flyt/forbedre) — gjøres i Task #3
- Tilbake-komme-flyt og Min side-integrasjon — gjøres i Task #4
- Admin-godkjennings-kø — gjøres i Task #4
- Selve Ditt Selskap-undersøkelsen — gjøres i Task #5
- Rapport og eksport — gjøres i Task #6

## Steps
1. **Datamodell** — Opprett `surveys`, `survey_versions` (graphJson), `survey_invitations` (med HMAC-token), `survey_responses` (med starScores jsonb, freeText, aiSentiment, aiBucket placeholder). Drizzle + ensure-tjeneste.
2. **Admin-side med React Flow** — Ny side `Undersokelse-Bygger.tsx` under marked-hub. Tre-kolonne-layout (node-bibliotek venstre, lerret midt, inspector høyre). Bruk `@xyflow/react` samme måte som `WorkflowBygger.tsx`. Custom node-renderere per node-type.
3. **Node-bibliotek** — Implementer alle node-typene listet i analysens kapittel 3.3. Hver node har en config-form i inspector-panelet med felter relevant for typen.
4. **Forgrenings-logikk** — Logikk-noden støtter regler som "hvis NPS >= 9 OG snitt-stjerner >= 4.5 → grein A". Regel-editor med kombinerings-operator (AND/OR) og operand-velger som peker tilbake til tidligere spørsmål-noder.
5. **Versjonering og publisering** — `POST /api/admin/surveys/:id/publish` validerer graf (alle paths fører til slutt-node, ingen sykler, alle påkrevde noder er konfigurert), sjekker pre-publish sjekkliste, skriver immutable `survey_versions`-rad. Aktive invitasjoner låses til den versjonen de ble opprettet med.
6. **Storefront-renderer** — Ny route `/undersokelse/:token` på alle tre fronter. Komponent `SurveyRunner.tsx` henter graf + svar-state, viser én node-skjerm av gangen, holder svar i serverside-state mellom skjermer (ikke localStorage — må fungere på tvers av enheter).
7. **Scheduler-jobb** — Ny daglig jobb `survey-invitation-dispatcher` i drift-job-registry. Leser publiserte undersøkelser, evaluerer trigger-regler mot ordre-/abo-/segment-data, sender e-post med token-lenke. Idempotent (én invitasjon per kunde+undersøkelse+produkt+12mnd).
8. **HMAC-token-tjeneste** — Ny token-type `survey_invite` i `referral-token.ts`-mønsteret. 14 dagers utløp.
9. **E-post-templates** — Standard invitasjons-template (norsk bokmål, ingen emoji) som kan overrides per undersøkelse i byggeren.
10. **Tester** — Enhetstester for graf-validering og forgrening. Integrasjonstest mot ekte test-DB: opprett undersøkelse, publiser, generer invitasjon, simuler respons via API, verifiser lagring.

## Relevant files
- `client/src/pages/admin/_shell/WorkflowBygger.tsx`
- `client/src/pages/admin/_shell/QuizConfigEditor.tsx`
- `artifacts/storefront-template/src/pages/Quiz.tsx`
- `server/services/quiz-funnel.ts`
- `server/services/referral-token.ts`
- `server/services/drift-job-registry.ts`
- `server/scheduler/ecommerce-jobs.ts`
- `shared/feature-catalogs/admin-pages.ts`
