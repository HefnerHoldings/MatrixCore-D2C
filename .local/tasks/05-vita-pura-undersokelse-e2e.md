# Ditt Selskap tilfredshets-undersøkelse + E2E-tester

## What & Why
Bygg den første konkrete undersøkelsen — Ditt Selskap kunde-tilfredshet med trinnvis belønning — gjennom byggeren laget i Task #2-#4. Dette er beviset på at hele systemet virker fra ende til ende. Inkluderer spørsmåls-bibliotek for alle 6 produkt-kategorier (Ditt Produkt, Alpha Man, Royal Burner, Vita Woman, Virena ansiktskremer, Jerngryter støpejern) og full E2E-test som verifiserer hele kunde-reisen automatisk.

## Done looks like
- Undersøkelsen "Ditt Selskap kunde-tilfredshet 2026" eksisterer publisert i admin og kan deaktiveres med ett klikk
- Spørsmåls-bibliotek seedet med produkt-kategori-spesifikke spørsmål for alle 6 kategorier (NPS + 3-4 stjerne-skalaer + fritekst)
- Trigger: ordre fullført + 30 dager + produkt ∈ Ditt Selskap/Virena/Jerngryter-katalogen + ikke-kansellert + ingen invitasjon siste 12 mnd
- Kunden får invitasjons-e-post på norsk bokmål, fullfører undersøkelsen, får 100 kr-gavekort automatisk
- Ved positivt svar avsløres trinn 2-tilbud (300 kr bilde / 500 kr video)
- Ved svært positivt svar avsløres trinn 3-tilbud (5 000 kr / årsforbruk for intervju-villighet)
- Negative svar flagges automatisk til support-kø
- Alle tre fronter (virena, vitapura, jerngryter) sender og mottar gjennom samme system
- E2E-test (Playwright eller node-basert) kjører hele kunde-reisen automatisk: seed test-ordre → trigger invitasjon → svar via API → verifisere 100 kr utstedt → laste opp test-bilde → admin godkjenner → verifisere 300 kr utstedt → kunde ser saldo på Min side
- E2E-testen kjører som del av `bash scripts/run-tests.sh` og er grønn

## Out of scope
- Å bygge byggeren (gjøres i Task #2)
- Å bygge AI-assistenten (gjøres i Task #3)
- Å bygge tilbake-komme-flyten og godkjennings-køen (gjøres i Task #4)
- Å bygge gavekort-systemet (gjøres i Task #1)
- Rapport, eksport, dashboard (gjøres i Task #6)
- Andre undersøkelser (kanselleringsårsak, leveranse) — kommer som egne tasker senere

## Steps
1. **Spørsmåls-bibliotek-seeding** — Seed `survey_question_library` med 6 kategori-grupperinger og 4-5 spørsmål hver. Hver spørsmål har: produkt-kategori, type (NPS/star/text), tekst, evt. spesifikke valg eller stjerne-labels. Henter konkrete formuleringer fra analyse-dokumentets kapittel 4.1.
2. **Produkt-katalog-mapping** — Lag mapping fra produkt-SKU/slug til kategori. For nå hardkodes mappingen for de identifiserte produktene; bygger en admin-UI for vedlikehold senere. Inkluderer Ditt Produkt, Alpha Man, Royal Burner, Vita Woman, Hydrate & Revive, Matte & Poreless, Luxe Facial Kit, Røros-serien.
3. **Bygg undersøkelse i byggeren** — Bruk byggeren fra Task #2 til å lage flyten beskrevet i analysens kapittel 3.4. Bruk AI-assistenten fra Task #3 til å foreslå spørsmål per kategori. Legg inn forgreninger på sentiment-bucket. Konfigurér premier (100 kr auto, 300/500 kr via godkjenning, 5000 kr/årsforbruk via intervju-flow). Sett pre-publish sjekkliste-haker.
4. **E-post-templates** — Bygg 6 e-post-templates på norsk bokmål: invitasjon, takk-100kr, tilbud-trinn2, påminnelse-7d/14d/21d, godkjent-300, godkjent-500, avvist, tilbud-trinn3-intervju, intervju-takk-uten-uttak.
5. **Vilkår-side** — Ny side `/vilkar/tilfredshets-undersokelse` på alle tre fronter med jurist-godkjente vilkår (placeholder inntil ekte tekst kommer fra eier — bruker tydelig "UTKAST"-markering). Lenkes fra invitasjons-e-posten og fra hver belønnings-skjerm.
6. **Aktiver trigger** — Konfigurér trigger-noden til å se etter ordre 30 dager gamle med relevant produkt. Legg til eksklusjons-filter for kunder med klage-historikk eller refusjon.
7. **Aktiver feature-bryter** — Skru på `survey_builder` + `survey_ai_assistant` + `gift_card_balance_system` + ny feature `vita_pura_satisfaction_survey_2026` (per-undersøkelse-bryter slik at hele undersøkelsen kan stenges raskt om noe går galt).
8. **E2E-test** — Skriv ny test-fil `server/e2e/satisfaction-survey-flow.e2e.test.ts` som kjører mot ekte test-DB:
   - Seed kunde + ordre + produkt
   - Trigger scheduler-jobb manuelt, verifiser invitasjon opprettet
   - Hent token, kall storefront-API som om kunden svarer NPS=10, stjerner=5, fritekst="elsker dette"
   - Verifiser 100 kr-gavekort utstedt og e-post sendt (via stub)
   - Verifiser trinn 2-tilbud avsløres (sentiment-bucket = veldig_positiv)
   - Last opp test-bilde via resume-token
   - Som admin: kall godkjenn-API med 3 haker
   - Verifiser 300 kr-gavekort utstedt
   - Verifiser bilde flyttet til `public/marketing/`
   - Verifiser kunde ser begge gavekort på Min side via API
   - Egen variant for video → 500 kr
   - Egen variant for trinn 3-flyt (viljeserklæring registrert, men ingen automatisk utbetaling)
   - Egen variant for negativt svar → flagg til support
9. **Manuell røyk-test** — Sjekkliste i `replit.md` for hvordan eier verifiserer flyten i preview før produksjon.

## Relevant files
- (skapes via byggeren fra Task #2)
- `server/scheduler/ecommerce-jobs.ts`
- `scripts/run-tests.sh`
- `replit.md`
