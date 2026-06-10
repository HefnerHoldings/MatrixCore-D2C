# Smart widget-anbefalinger i artikler

## What & Why

I dag finnes 12 widget-typer som Tiptap-noder (Callout, Akkordion/FAQ, CTA, Embed, Pros/Cons, Testimonial, Related Content, Image Gallery, Stats, Checklist, TOC, Columns) i `client/src/components/editor-widgets/`. Brukeren legger dem inn manuelt via `/`-kommandoen i editoren, og det finnes et felt `articleBlueprints.suggested_widgets` + en svak AI-Critic-flyt — men i praksis blir mange artikler publisert uten widgets, eller med tilfeldig plassering.

Vi bygger en widget-anbefaler som leser den genererte artikkel­teksten, identifiserer mønstre (mange H2 → TOC; tall i kropp → Stats; spørsmål-aktige H3 → Akkordion-FAQ; sammenlignings-språk → Pros/Cons; statistikk-kilder → Callout med kilde; relevante artikler i samme cluster → Related Content), og foreslår + auto-injekterer widgets på riktig sted. Resultatet vises i Article Hub som forslag brukeren godtar/avviser, og høy-konfidens-forslag kan auto-injiseres under generering.

## Sannhets­kilder

- **`articles.content`** (HTML med `data-type`-attributter — uendret format): kilde og mål. Widgets lagres som i dag.
- **Eksisterende widget-noder** i `client/src/components/editor-widgets/`: ingen nye widget-typer i denne oppgaven, kun smartere plassering.
- **`article_blueprints.suggested_widgets`**: utvides fra fritekst-felt til strukturert jsonb `[{type, position, payload, confidence, rationale}]`.
- **`articles`** får nytt felt `widgetReport` jsonb: hva ble foreslått, hva ble akseptert/avvist (sporing).
- **`pipeline_settings`** får `widget_auto_inject_min_confidence` (default 0.85) og `widget_max_per_article` (default 6).
- **Eksisterende slash-kommando-meny** i `client/src/components/editor-widgets/SlashCommand.tsx`: uendret som manuell inngang; widget-anbefaler er en parallell, ikke-erstattende inngang.

## Done looks like

- En ny tjeneste analyserer ferdig-generert artikkel og returnerer en strukturert liste forslag: hver med widget-type, eksakt innsettings­posisjon (anker i HTML), pre-utfylt payload, en konfidens-score 0–1, og en kort rasjonal ("3 H2-overskrifter → TOC anbefales øverst").
- I Article Hub vises et nytt "Widget-forslag"-panel ved siden av "Kvalitets-AI". Hvert forslag har "Aksepter", "Avvis", og forhåndsvisning. Aksept setter widgeten inn i editoren på riktig sted.
- Forslag med konfidens > `widget_auto_inject_min_confidence` blir automatisk injisert under generering, og merket som "auto-injisert (kan fjernes)" i panelet, slik at brukeren ser hva systemet gjorde og kan reversere.
- Det maks-antall-widgets-pr-artikkel håndheves slik at en artikkel ikke fylles med 12 widgets — anbefaleren prioriterer høyest konfidens.
- Widget-bruk logges i `articles.widgetReport`. Forbedrings-motoren (#48) får en ny regel: hvis siste kjøringer viser at en widget-type konsekvent avvises, senker den konfidens-scoren for den typen automatisk.
- `article_blueprints.suggested_widgets` brukes nå i begynnelsen av generering: hvis blueprintet eksplisitt nevner widgets (f.eks. "inkluder pros/cons"), prioriteres de og kombineres med post-analyse-forslagene.
- Anbefaleren er deterministisk-først (regel-basert mønster-matching mot HTML-struktur og innhold) med valgfri LLM-bekreftelse på toppen — ingen LLM-only black box.

## Out of scope

- Ingen nye widget-typer (kun smartere bruk av eksisterende 12).
- Ingen redesign av selve widget-komponentene eller slash-kommando-menyen.
- Ingen widget-anbefaling for sider utenfor `articles` (kampanje-sider, landingssider).
- Ingen A/B-test av widget-effekt på engasjement.

## Steps

1. **Datamodell** — Endre `article_blueprints.suggested_widgets` fra fritekst til strukturert jsonb `WidgetSuggestion[]`. Nytt felt `articles.widgetReport` jsonb. Utvid `pipeline_settings` med `widget_auto_inject_min_confidence` og `widget_max_per_article`. Skriv migrasjon med backfill (eksisterende fritekst flyttes til en `legacyText`-nøkkel slik at intet går tapt).

2. **Widget-anbefaler-tjeneste** — Ny `server/services/widget-recommender.ts` med `recommendWidgets(article)`: returnerer `WidgetSuggestion[]`. Implementér én regel-funksjon per widget-type (f.eks. `recommendTOC` teller H2/H3, `recommendStats` regex-matcher tall+enhet, `recommendFAQ` ser etter spørsmåls-H3-er, `recommendProsCons` ser etter "fordeler"/"ulemper"/"vs"). Hver regel returnerer 0..N forslag med score 0–1.

3. **Posisjonsanker** — Hvert forslag inneholder en stabil HTML-posisjons-referanse (CSS-selector eller node-path) slik at injeksjonen er deterministisk og editoren kan re-applikere etter manuelle endringer.

4. **Auto-injeksjon under generering** — I generator-pipelinens fullførings-hook: kjør anbefaleren, injiser alle forslag med `confidence >= widget_auto_inject_min_confidence`, men ikke flere enn `widget_max_per_article`. Lagre alt (auto + manuell) i `articles.widgetReport`.

5. **Article Hub — Widget-forslag-panel** — Nytt panel i `client/src/pages/admin/ArticleHub.tsx` (mønstret etter `QualityReport.tsx`): leser `articles.widgetReport`, viser hver forslag med forhåndsvisning, "Aksepter"/"Avvis"/"Reverser auto" og en "Hvor?"-knapp som scroller editoren til ankeret. Aksept legger inn noden via Tiptap-API-et i `ContentWorkspace.tsx`.

6. **Re-kjør på forespørsel** — En "Analyser på nytt"-knapp i Widget-forslag-panelet som re-kjører anbefaleren mot dagens artikkel-tekst (etter manuelle endringer), uten å overstyre eksisterende widgets.

7. **Blueprint-input** — I `POST /api/admin/blueprints` validér `suggested_widgets` mot ny skjema-form. Wizardens steg 2 (#49) får et lite "Foreslå widgets"-blokk som kaller anbefaleren mot blueprint-utkastet og forhåndsviser hva som vil bli injisert.

8. **Forbedrings-motor-regel** — Legg til regel i forbedrings-motoren (#48) som leser `widgetReport` fra siste kjøringer: hvis en widget-type avvises >= 70% av gangene, senk dens base-konfidens i `pipeline_settings` (eller foreslå justering av `widget_auto_inject_min_confidence`).

## Relevant files

- `client/src/components/editor-widgets/CalloutWidget.tsx`
- `client/src/components/editor-widgets/AccordionWidget.tsx`
- `client/src/components/editor-widgets/StatsWidget.tsx`
- `client/src/components/editor-widgets/ProsConsWidget.tsx`
- `client/src/components/editor-widgets/TOCWidget.tsx`
- `client/src/components/editor-widgets/RelatedContentWidget.tsx`
- `client/src/components/editor-widgets/SlashCommand.tsx`
- `client/src/components/admin/ContentWorkspace.tsx`
- `client/src/pages/admin/ArticleHub.tsx`
- `client/src/components/admin/article-hub/QualityReport.tsx`
- `client/src/lib/article-widgets.ts`
- `server/routes/blueprints.ts`
- `server/scheduler/content-pipeline.ts`
- `shared/schema/content.ts`
- `shared/schema/core.ts`
