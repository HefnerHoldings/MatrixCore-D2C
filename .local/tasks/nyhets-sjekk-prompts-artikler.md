# Nyhets-sjekk for prompts og artikler

## What & Why

I dag finnes en ekte embedding-basert likhets-sjekk for **bilder** (`server/engines/visual-engine-v2.ts` — cosine, terskel 0.85, auto-regen), men for **prompts** og **artikkel-tekst** er det bare en LLM-instruksjon ("sjekk for duplikater") og en valgfri tekst-flagg `similarity_warning` på `content_plan_items`. Det betyr at samme tema, samme vinkling og samme intro-setninger lett glir gjennom uten at noen ser det.

Vi bygger en delt nyhets-sjekk som bruker samme mekanisme som bilde-engine: embed prompten/artikkelen, sammenlign mot de siste N (default 100) artiklene/promptsene, beregn cosine, og produser en `noveltyReport` med score + nærmeste naboer + spesifikke "redo"-forslag (annet tema, annen vinkling, annen approach). Resultatet vises i wizardens steg 2 (før generering) og i Article Hub (etter generering), og kan automatisk trigge regenerering på samme måte som bilder gjør.

## Sannhets­kilder

- **`articles.content` + `articles.title`**: kilden til artikkel-historikken. Ny tabell `article_embeddings` (sibling til `image_variants` sin embedding-lagring) holder embedding pr. artikkel.
- **`article_blueprints.angleTitle` / `angleHook` / `outline`**: kilden til prompt-historikken. Embedding lagres i ny tabell `prompt_embeddings` (én rad pr. blueprint).
- **`pipeline_settings`**: utvides med `prompt_novelty_threshold` (default 0.85) og `article_novelty_threshold` (default 0.82) slik at terskler er konfigurerbare på samme sted som bilde-terskelen.
- **`schedule_runs.suggestions_generated`**: forbedrings-motoren (#48) får ny regel "lav nyhets-score på X av Y artikler" som leser fra det nye `noveltyReport`-feltet.
- **OpenAI `text-embedding-3-small`**: samme modell som visual-engine-v2 bruker, ingen ny avhengighet.

## Done looks like

- Når wizarden (#49) går fra steg 1 til steg 2 og en keyword/blueprint er valgt, vises en "Nyhets-sjekk"-badge i brief-skjemaet: grønn ("nytt tema/vinkling"), gul ("ligner på X artikler — annen vinkling foreslått"), rød ("for likt: vurder å avbryte eller endre tema"). Badgen er klikkbar og viser de 3 nærmeste naboene med score.
- For gult/rødt utfall foreslår sjekken konkret hva som bør endres — annet tema (cluster-naboer som mangler dekning), annen vinkling (en av `angleAlternatives` som ikke er brukt), annen approach (case-studie i stedet for guide, intervju i stedet for FAQ, osv.).
- Etter generering kjører samme sjekk på selve artikkel-teksten. Resultatet lagres på `articles` (nytt felt `noveltyReport` jsonb) og vises i Article Hub som et nytt panel "Nyhets-sjekk" ved siden av "Kvalitets-AI". Hvis score > rød terskel, foreslår panelet automatisk en regenerering eller en omskrivning av spesifikke segmenter (intro, konklusjon — der likhet er størst).
- Embeddings cache-es i `prompt_embeddings` og `article_embeddings` slik at senere sammenligninger ikke koster nye API-kall for historiske artikler.
- Forbedrings-motoren (#48) får en ny regel: hvis siste kjøring hadde > N artikler med rød/gul nyhets-score, foreslås "endre keyword-strategi denne uken" eller "øk variant-antallet på vinkling fra 3 til 5" som forhåndskryssede forslag i wizardens steg 3.
- `pipeline_settings` har to nye terskler som kan endres fra `ProductionWizard` ➜ Strategi-steget (et lite tillegg).

## Out of scope

- Ingen ny side — alt vises som badges/paneler i eksisterende wizard og Article Hub.
- Ingen automatisk avvisning av artikler — sjekken foreslår, brukeren bestemmer (bortsett fra terskel-basert auto-regen som kan slås av).
- Ingen sammenligning mot eksternt innhold (kun internt korpus).
- Ingen finjustering av embedding-modell.

## Steps

1. **Datamodell** — Nye tabeller `prompt_embeddings` (`blueprintId`, `embedding` vector, `createdAt`) og `article_embeddings` (`articleId`, `kind` enum: full/intro/conclusion, `embedding` vector, `createdAt`). Nytt felt `noveltyReport` (jsonb) på `articles`. Utvid `pipeline_settings` med `prompt_novelty_threshold` og `article_novelty_threshold`. Skriv migrasjon, oppdater Drizzle-typer.

2. **Delt nyhets-engine** — Ny tjeneste `server/engines/novelty-engine.ts` med `computePromptNovelty(blueprint)` og `computeArticleNovelty(article)`. Begge: hent embedding via OpenAI, hent siste 100 historiske embeddings fra riktig tabell, beregn cosine, returner `{ score, nearestNeighbors: [{id, title, similarity}], suggestion }`. Mønstret etter `visual-engine-v2.ts`.

3. **Trigger ved blueprint-lagring** — I `POST /api/admin/blueprints` (allerede eksisterende): etter lagring, kjør `computePromptNovelty`, lagre embedding + `noveltyReport` på blueprint-raden (utvid med `noveltyReport` jsonb-felt). Eksponér `GET /api/admin/blueprints/:id/novelty` for wizardens steg 2.

4. **Trigger ved artikkel-fullføring** — I generator-pipelinens fullførings-hook (samme sted som aggregator i #47 hektes på): kjør `computeArticleNovelty`, lagre embedding + `noveltyReport` på artikkel-raden.

5. **Wizard steg 2 — Nyhets-badge** — I `AutomationWizard.tsx` steg 2 (fra #49): hent og vis nyhets-status for valgt blueprint. Klikkbar for naboer/forslag. For `weekly`/`campaign`-modus: kjør sjekken på alle planlagte blueprints og vis aggregat ("3 av 5 blueprints er nye, 2 har gul score").

6. **Article Hub — Nyhets-panel** — Nytt panel ved siden av "Kvalitets-AI" (`client/src/components/admin/article-hub/QualityReport.tsx`-mønstret) som leser `articles.noveltyReport`. Vis score, naboer, segment-spesifikke forslag, og en "Skriv om intro/konklusjon"-CTA som kaller eksisterende `POST /api/admin/article-hub/:articleId/fix-segment` med en novelty-fokusert prompt.

7. **Auto-regen ved rød terskel** — Konfigurerbar bryter (default på): hvis artikkel-score > rød terskel, trigg automatisk regenerering av intro+konklusjon én gang før artikkelen markeres ferdig. Logges i `ai_audit_logs`.

8. **Forbedrings-motor-regel** — Legg til en ny regel-funksjon i forbedrings-motoren (#48) som leser `noveltyReport` fra siste kjørings artikler og foreslår strategi-justering hvis > N har lav score.

9. **Terskler i ProductionWizard Strategi-steg** — Lite tillegg i `ProductionWizard-steps.tsx` Strategi-steget: to slidere for `prompt_novelty_threshold` og `article_novelty_threshold`.

## Relevant files

- `server/engines/visual-engine-v2.ts`
- `server/routes/blueprints.ts`
- `server/routes/content-plans.ts`
- `server/scheduler/content-pipeline.ts`
- `server/storage.ts`
- `shared/schema/content.ts`
- `shared/schema/core.ts`
- `client/src/pages/admin/ArticleHub.tsx`
- `client/src/components/admin/article-hub/QualityReport.tsx`
- `client/src/components/admin/ProductionWizard-steps.tsx`
- `client/src/components/admin/AutopilotSeksjon.tsx`
