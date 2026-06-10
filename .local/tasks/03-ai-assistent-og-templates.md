# AI-assistent og prompt-templates

## What & Why
Legg til AI-superkrefter i undersøkelse-byggeren slik at admin kan be AI om å foreslå spørsmål for et produkt, foreslå hele flyt-grafer ut fra et mål, og forbedre eksisterende flyter. AI-promptene må være redigérbare i admin (ikke gjemt i koden) slik at eier kan justere språkbruk, merkevare-tone og hva som regnes som "veldig positivt" uten å trenge utvikler.

## Done looks like
- I byggeren har admin tre AI-knapper: "Foreslå spørsmål for dette produktet", "Foreslå hel flyt fra mål", "Forbedre denne flyten"
- "Foreslå spørsmål" tar produkt-kategori + valgfri ekstra-prompt, returnerer 5-8 spørsmåls-forslag med begrunnelse, admin krysser av hvilke som skal legges til som noder
- "Foreslå flyt" tar tekst-beskrivelse av målet (f.eks. "finn ut hvorfor folk kansellerer Royal Burner-abo"), returnerer komplett node-graf som lastes inn i lerretet
- "Forbedre flyten" analyserer eksisterende graf, returnerer tekst-tilbakemelding ("du mangler eksklusjonsfilter for klagde-kunder") + valgbare forslag til endringer
- Sentiment-evaluator-tjeneste klassifiserer fritekst-svar i bucketer (`veldig_positiv`, `positiv`, `nøytral`, `negativ`, `krever_oppfølging`) med temaer og red flags
- Egen admin-side `AI-prompts.tsx` lar eier redigere alle prompt-templates, velge modell (gpt-4o, gpt-4o-mini), og se versjons-historikk
- Hver prompt-versjon er immutable; rollback til tidligere versjon mulig
- Bruksstatistikk per prompt: antall kjøringer, snitt-token-kost, snitt-respons-tid

## Out of scope
- AI-bilde-deteksjon (gjøres i Task #4 sammen med godkjennings-kø)
- AI-video-transkripsjon (gjøres i Task #4)
- Selve sentiment-bruken i undersøkelse-flyten (utløses fra logikk-node bygget i Task #2)

## Steps
1. **Datamodell** — Opprett `ai_prompt_templates` (id, key unique, name, description, model, systemPrompt, userPromptTemplate, temperature, version, isActive, createdBy, createdAt). Opprett `ai_prompt_invocations` (id, templateId, templateVersion, inputTokens, outputTokens, costOre, latencyMs, success, errorMessage, occurredAt) for sporing.
2. **Tjeneste-lag** — `server/services/survey-ai-assistant.ts` med tre hoved-funksjoner: `suggestQuestions(productCategory, extraPrompt)`, `suggestFlow(goalDescription, frontId)`, `improveFlow(existingGraph, focusArea?)`. Hver leser sin prompt-template fra DB, kaller OpenAI via eksisterende `javascript_openai`-integrasjon, logger invokasjon.
3. **Sentiment-evaluator** — `server/services/survey-ai-evaluator.ts` med `evaluateSentiment(freeText, productContext)` som returnerer `{sentiment, themes, redFlags, summary, bucket}`. Kjøres automatisk når et fritekst-svar lagres. Cache på fingeravtrykk av fritekst i 30 dager (samme tekst → samme resultat uten ny AI-kall).
4. **Seed standard prompts** — Seed-skript legger inn 5 default templates: `survey_suggest_questions`, `survey_suggest_flow`, `survey_improve_flow`, `survey_evaluate_sentiment`, `survey_evaluate_sentiment_supplement` (for kosttilskudd-spesifikk evaluering med red flag for medisinske påstander).
5. **Bygger-integrasjon** — Tre AI-knapper i `Undersokelse-Bygger.tsx` som åpner modaler. "Foreslå spørsmål"-modal viser forslag som velgbar liste, "Legg til valgte"-knapp lager nye spørsmål-noder. "Foreslå flyt"-modal viser preview av foreslått graf med "Erstatt nåværende" / "Slå sammen". "Forbedre flyten"-modal viser tekst-anbefalinger.
6. **AI-prompts-admin-side** — Ny side `client/src/pages/admin/_shell/AI-prompts.tsx` under system-hub. Liste over alle templates, klikk-til-rediger med systemPrompt og userPromptTemplate som monospace-felter. "Test"-knapp som lar eier kjøre prompten med sample-input. Versjonshistorikk-fane.
7. **Bruksstatistikk** — Endpoint `GET /api/admin/ai-prompts/:key/stats?days=N` returnerer aggregerte tall per template. Vises i prompt-detaljvisning.
8. **Funksjon-bryter** — Ny feature `survey_ai_assistant`. Hvis av: AI-knappene skjules i byggeren (manuell flyt-bygging fortsatt mulig).
9. **Tester** — Enhetstester for sentiment-bucket-logikk (deterministisk del). Integrasjonstest med stub OpenAI som verifiserer at templates leses fra DB, invokasjoner logges, cache funker.

## Relevant files
- `server/services/quiz-funnel.ts`
- `server/services/income-forecast.ts`
- `client/src/pages/admin/_shell/QuizConfigEditor.tsx`
- `shared/feature-catalogs/admin-pages.ts`
