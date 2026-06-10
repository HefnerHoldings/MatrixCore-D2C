# Blueprint-flyt før artikkelgenerering

## What & Why
I dag genereres autopilot-artikler fullstendig basert på `pipeline_settings` og keyword-pool — brukeren har ingen mulighet til å se eller justere vinkling, struktur, kilder, lenker eller bilde-konsept før selve generering starter. Resultatet er at brukeren først ser en ferdig artikkel og må deretter regenerere eller redigere mye, noe som er kostbart og tidkrevende.

Lever en "Blueprint"-flyt: før en planlagt artikkel genereres, vises et redigerbart blueprint som menneske og AI bygger sammen — vinkling, målgruppe, funnel-stadie, intent-type, topic-cluster-tilknytning, foreslåtte widgets, foreslåtte kilder, foreslåtte interne lenker, bilde-konsept med thumbnails, estimert kostnad. Brukeren godkjenner/justerer i ett skjermbilde, så starter genereringen med sterkere kontroll og bedre resultat.

Denne task bygger på Artikkel-Hub (per-artikkel-overrides), Bilde-AI 2.0 (bilde-konsept-thumbnails) og Topic clusters (cluster + rolle-velger).

## Done looks like
- Hver `content_plan_item` med status "approved" eller "planned" har en "Blueprint"-knapp som åpner blueprint-flyten
- Blueprint-skjermen viser:
  - Tema og primært søkeord (forhåndsutfylt fra keyword-research, redigerbart)
  - Vinkling med 3 AI-genererte alternativer (velg én eller skriv egen)
  - Målgruppe-segment (B2C / spesifikt segment fra audience-engine)
  - Funnel-stadie (TOFU / MOFU / BOFU) med automatisk forslag basert på søkeord
  - Intent-type (informational / commercial / transactional)
  - Topic-cluster-velger (pillar / spoke / standalone) med eksisterende clusters listet
  - Foreslåtte widgets basert på intent (FAQ, ProsCons, Stats, Checklist, CTA)
  - Foreslåtte eksterne kilder (PubMed, EFSA, FHI, etc.) med autoritets-score, brukeren kan godkjenne/avvise
  - Foreslåtte interne lenker (3-7 fra eksisterende artikler, ranket etter cluster-relevans)
  - Bilde-konsept (motiv, komposisjon, lyssetting) med 3 AI-genererte thumbnail-forslag
  - Estimert kostnad og tidsbruk
- Variant-modus: én blueprint kan generere 2-3 versjoner med små forskjeller i vinkling/tone
- Brukeren godkjenner blueprint og artikkelen genereres med disse faste valgene (overstyrer pipeline_settings-defaults)
- Når artikkelen er ferdig generert, vises den i Artikkel-Hub med en lenke tilbake til blueprintet som ble brukt
- Blueprintet lagres i ny tabell `article_blueprints` for revisjonshistorikk og senere gjenbruk

## Out of scope
- Helt autonom AI-generering uten blueprint (legacy pipeline_settings-flyt fortsetter for de som vil)
- Endring av eksisterende keyword-research eller angle-engine (brukes som leverandører til blueprint-UI)
- Real-time co-edit mellom flere brukere
- Mal-bibliotek for blueprints (kommer i senere fase)

## Steps
1. **Schema for blueprints** — Opprett `article_blueprints`-tabell som lagrer alle valg fra blueprint-skjermen, med FK til `content_plan_items`.
2. **Blueprint-aggregeringsendpoint** — Server-endpoint som tar et content_plan_item og returnerer alt som trengs for blueprint-skjermen: vinkling-alternativer fra angle-engine, foreslåtte kilder fra autoritetssjekkere, foreslåtte interne lenker fra internal-linker (cluster-aware), bilde-konsept-thumbnails fra visual-engine-v2, estimert kostnad.
3. **Blueprint-UI** — Bygg full skjerm med alle redigerbare felter, AI-foreslåtte alternativer som klikkbare kort, og "Generer artikkel"-knapp.
4. **Variant-modus i blueprint** — Knapp "Generer 3 varianter" som bruker blueprint som base og introduserer små forskjeller i vinkling/tone.
5. **Generering med blueprint** — Oppdater scheduler/content-pipeline til å lese blueprint-feltene foran pipeline_settings-defaults når et content_plan_item har et tilknyttet blueprint.
6. **Hub-integrasjon** — I Artikkel-Hub vis "Brukt blueprint" med lenke til blueprintet som ble brukt; mulighet til å se andre artikler basert på samme blueprint.
7. **Re-rut fra ContentPlan-listen** — I `ContentPlanTab.tsx` legg til "Blueprint"-handling som åpner flyten i stedet for direkte generering.

## Relevant files
- `server/scheduler/content-pipeline.ts`
- `server/engines/angle-engine.ts`
- `server/engines/strategy-engine.ts`
- `server/engines/visual-engine.ts`
- `server/internal-linker.ts`
- `server/keyword-research.ts`
- `server/anthropic/article-tools.ts`
- `client/src/components/admin/ContentPlanTab.tsx`
- `client/src/components/admin/AutopilotSeksjon.tsx`
- `shared/schema/content.ts`
- `shared/schema.ts`
