# SEO/LLM-laget: nyhets-sjekk, smarte widgets og auto-forbedring av artikler

## What & Why

Auto-publiseringen av artikler kjører i dag via `processScheduledPublishing` og `processContentPlanAutoGeneration`, men SEO/LLM-kvaliteten lener seg på generator-prompten alene. Tre hull gjør at samme innhold kan gli gjennom uten at noen merker det:

1. **Ingen tekst-novelty-sjekk.** Bilder har embedding-basert duplikat-sjekk (`server/engines/visual-engine-v2.ts`, cosine 0.85, auto-regen) — men prompts og artikkel-tekst har bare en LLM-instruksjon "sjekk for duplikater" og en valgfri tekst-flagg. Samme tema/vinkling/intro kan publiseres flere ganger.
2. **Widgets plasseres manuelt.** 12 Tiptap-widgets finnes (Callout, Akkordion/FAQ, CTA, Embed, Pros/Cons, Testimonial, Related Content, Image Gallery, Stats, Checklist, TOC, Columns), men de legges inn med `/`-kommando i editoren. Mange auto-publiserte artikler har ingen widgets, eller tilfeldig plassering. Dette svekker både lesbarhet og structured data.
3. **Forbedrings-motoren venter på menneske.** `computeRunSuggestions` kjører bare når noen åpner Autopilot-siden. Ingen automatisk respons på "siste 5 artikler hadde lav novelty-score".

Punkt 3 er teknisk dekket av Auto-fundament-leveransen (auto-trigger etter hver run). Det denne oppgaven legger til er at de auto-genererte forslagene faktisk leser fra novelty-data, og at høy-konfidens-widget-forslag auto-injiseres.

## Done looks like

- Når Wizard går fra steg 1 til 2 viser den en novelty-badge for valgt blueprint: grønn (nytt), gul (ligner X eksisterende), rød (for likt). Klikk åpner naboer + konkrete "endre tema/vinkling/approach"-forslag.
- Etter generering kjører novelty-sjekk på selve artikkel-teksten. Resultat lagres på `articles.noveltyReport` (jsonb) og vises som eget panel ved siden av "Kvalitets-AI" i Article Hub.
- Hvis novelty-score > rød terskel: auto-regen av intro+konklusjon én gang, så markeres artikkelen ferdig. Loggføres i `ai_audit_logs`.
- Smart widget-anbefaler: leser ferdig artikkel, identifiserer mønstre (mange H2 → TOC, tall → Stats, spørsmåls-H3 → Akkordion, sammenligning → Pros/Cons, statistikk-kilder → Callout), og foreslår plassering. Høy konfidens → auto-injisert under generering. Lavere konfidens → vises i Article Hub som forslag brukeren godtar/avviser.
- Forbedrings-motoren får ny regel: "X av Y artikler i siste kjøring hadde lav novelty" → forhåndskryssede forslag i Wizard steg 3 ("endre keyword-strategi", "øk vinkling-varianter fra 3 til 5").
- Tersklene `prompt_novelty_threshold` og `article_novelty_threshold` (default 0.85 / 0.82) eksponeres som slidere i ProductionWizard Strategi-steget.
- Bokmål, ingen sjargong i bruker-tekst.

## Out of scope

- Ingen nye widget-typer — kun smartere plassering av eksisterende 12.
- Ingen sammenligning mot eksternt innhold (kun internt korpus).
- Ingen finjustering av embedding-modellen.
- "Mer menneskelig AI-tekst" (#53) — eget tema, ikke i denne leveransen.
- Auto-trigger av forbedrings-motor og AI-puls — dekkes av Auto-fundament-task.

## Steps

1. **Datamodell** — Nye tabeller `prompt_embeddings` og `article_embeddings` (kind: full/intro/conclusion) etter mønster fra `image_variants`. Nytt felt `noveltyReport` (jsonb) på `articles` og `article_blueprints`. Utvid `pipeline_settings` med `prompt_novelty_threshold` og `article_novelty_threshold`. Migrasjon + Drizzle-typer.

2. **Novelty-engine** — `server/engines/novelty-engine.ts` med `computePromptNovelty(blueprint)` og `computeArticleNovelty(article)`. Begge: hent embedding via OpenAI `text-embedding-3-small` (samme modell som visual-engine-v2), hent siste 100 historiske embeddings, beregn cosine, returner `{ score, nearestNeighbors[], suggestion }`.

3. **Hekt på blueprint-lagring** — Etter `POST /api/admin/blueprints`: kjør novelty, lagre embedding + report. `GET /api/admin/blueprints/:id/novelty` for Wizard.

4. **Hekt på artikkel-fullføring** — I generator-pipelinens fullførings-hook: kjør novelty på full tekst + intro + konklusjon. Lagre embeddings + report. Ved rød: auto-regen intro+konklusjon én gang.

5. **Wizard novelty-badge** — Steg 2 i `AutomationWizard`: badge med klikk-til-naboer. For weekly/campaign-modus: aggregat ("3 av 5 blueprints er nye, 2 har gul").

6. **Article Hub novelty-panel** — Nytt panel ved siden av `QualityReport`: score, naboer, segment-spesifikke "Skriv om intro/konklusjon"-CTA via eksisterende `POST /api/admin/article-hub/:articleId/fix-segment`.

7. **Smart widget-engine** — `server/engines/widget-recommender.ts`: parser artikkel-HTML, kjører heuristikker (telle H2 → TOC, regex på tall → Stats, FAQ-mønster → Akkordion, sammenligning → Pros/Cons), returnerer `{ widgetType, position, confidence, reason }[]`.

8. **Auto-injeksjon ved generering** — I generator-pipelinens etter-fullføring: forslag med `confidence > 0.8` injiseres direkte i `articles.content` som `data-type`-noder. Lavere lagres til `articles.widgetSuggestions` (jsonb) for visning i Article Hub.

9. **Article Hub widget-forslag** — Nytt panel viser ikke-injiserte forslag med "Sett inn"-knapp som modifiserer `articles.content`.

10. **Forbedrings-motor-regel** — Ny regel-funksjon i `server/services/automation/suggestions.ts` som leser novelty + widget-statistikk fra siste kjøring og foreslår strategi-justering.

11. **ProductionWizard terskel-slidere** — To slidere i Strategi-steget for `prompt_novelty_threshold` og `article_novelty_threshold`.

## Relevant files

- `server/engines/visual-engine-v2.ts`
- `server/engines/quality-gate-engine.ts`
- `server/scheduler/content-generation.ts`
- `server/scheduler/content-pipeline.ts`
- `server/routes/blueprints.ts`
- `server/routes/article-hub.ts`
- `server/services/automation/suggestions.ts`
- `server/storage.ts`
- `shared/schema/content.ts`
- `client/src/components/editor-widgets/`
- `client/src/components/admin/article-hub/QualityReport.tsx`
- `client/src/components/admin/AutomationWizard.tsx`
- `client/src/components/admin/ProductionWizard-steps.tsx`
- `client/src/pages/admin/ArticleHub.tsx`

## Erstatter eller dekker disse eksisterende forslagene

Når denne er ferdig dekkes innholdet i forslag #51 og #52.
