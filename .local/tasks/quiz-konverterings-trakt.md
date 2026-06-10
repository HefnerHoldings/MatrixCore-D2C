# Quiz-konverterings-trakt med rabatt

## What & Why
Ditt Produkt-quizzen lagrer i dag svarene i `quiz_answers` og returnerer en **anbefaling** med produkt-slug fra reglene i `front_conversion_config`. Det er ingen oppfølgings-flyt: ingen e-post, ingen rabatt, ingen tracking på "tok-quiz → kjøpte". Vi vil koble quizen til en full trakt: personalisert anbefaling, automatisk rabatt-kode med utløp, e-post-oppfølging, og rapport som viser konverteringen.

## Done looks like
- Ikke-teknisk admin kan i `QuizConfigEditor` per resultat-regel velge "Tilby rabatt": prosent eller fast kr, gyldig X timer, scope = anbefalt produkt.
- Når kunde fullfører quiz og får en anbefaling med rabatt-tilbud:
  - Anbefalings-skjermen viser produktet, en personlig forklaring (f.eks. "for tørr hud anbefaler vi ..."), og rabatt-koden med en levende nedtelling.
  - Hvis kunden oppga e-post, sendes en oppfølgings-e-post umiddelbart med samme tilbud, og en påminnelse 2 timer før utløp dersom de ikke har kjøpt.
- Rabatt-koder er per-quiz-svar (engangs-bruk per kunde) og opprettet via eksisterende `discount_codes`-systemet; auto-utløpt rydder seg selv.
- Ny **"Quiz-trakt"**-rapport-side viser per quiz: starter, fullfører, rabatt-mottakere, kjøpere, omsetning, konverterings-rate, og hvilke svar-kombinasjoner som konverterer best.
- Funksjonen er gated bak feature-toggle `quiz_conversion_funnel`; krever at minst én rabatt-regel er konfigurert for å aktiveres.
- Ærlig om mockup vs ekte: hvis e-post-integrasjon (Resend) ikke er konfigurert, vises rabatten kun på skjermen og admin ser et "E-post hoppet over (Resend ikke konfigurert)"-merke i loggen.

## Out of scope
- Vipps-/SMS-oppfølging (kun e-post i denne runden).
- AI-generert personlig forklaring (vi bruker malen admin har skrevet i regelen).
- Multi-step-trakt med flere oppfølgings-mailer; én umiddelbar + én påminnelse.

## Steps
1. **Utvid quiz-config-schema** med valgfri `discount` per resultat-regel (kind, value, hours, scope).
2. **Quiz-svar-pipeline:** ved fullføring, hvis regel har rabatt: opprett unik discount_code via storage, returner kode + utløp i recommendation-payload, lagre i ny tabell `quiz_recommendation_offers` (answerId, discountCodeId, sentEmailAt, redeemedOrderId).
3. **Storefront-quiz-resultat-skjerm:** vis kode med live nedtelling og "Kopier"-knapp; auto-fyll kurv hvis kunden klikker "Kjøp anbefalt produkt".
4. **E-post-flyt:** umiddelbar mail via Resend; scheduler-jobb sender 2-timers-påminnelse for ikke-innløste tilbud; consent-sjekk på e-post.
5. **Konverterings-tracking:** når en ordre opprettes med en quiz-discount-kode, oppdater `quiz_recommendation_offers.redeemedOrderId`.
6. **Admin-side** "Quiz-trakt" under Marked-hubben: per-quiz-trakt-graf, top-konverterende svar-paths, eksporter CSV.
7. **Utvid `QuizConfigEditor`** med rabatt-konfig-felter per regel, validering for setup-keys.
8. **Feature-toggle og setup-checks** (krever discount_codes-system + Resend for full e-post-flyt; degraderer pent uten Resend).
9. **Tester:** rabatt-genering har riktig scope og utløp, en kode kan ikke brukes to ganger, konverterings-tracking knytter ordre til quiz-svar, e-post-fallback uten Resend, admin-rapport-aggregering, gating uten konfigurert rabatt-regel.

## Relevant files
- `client/src/pages/admin/_shell/QuizConfigEditor.tsx`
- `server/services/quiz-answers-ensure.ts`
- `server/routes/storefront-v1.ts`
- `server/routes/admin-discount-codes.ts`
- `server/storage/system.ts`
- `server/services/email/dispatcher.ts`
- `server/scheduler/index.ts`
- `shared/schema/admin-modules.ts`
- `shared/feature-catalogs/admin-modules.ts`
- `shared/feature-catalogs/admin-pages.ts`
- `artifacts/storefront-template/src/pages/Quiz.tsx`
- `artifacts/storefront-template/src/lib/cart.ts`
