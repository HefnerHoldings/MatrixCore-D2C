# Bilde-AI 2.0 for artikler

## What & Why
Dagens `image-pipeline.ts` velger Pexels stock-bilder via Claude som "art director" og roterer mellom 8 motivkategorier. Det er en god start, men: (1) DALL-E / Imagen brukes ikke aktivt for artikkel-bilder, (2) duplikat-deteksjon er kun på motiv-kategori-nivå, ikke visuelt likhet, (3) det genereres typisk kun ett hero-bilde per artikkel — ikke seksjonsvise bilder, (4) det er ingen feedback-loop fra hvilke bilder som faktisk presterer best i konverteringer, (5) `visual-engine.ts` (for annonser) har bedre konseptforståelse, men brukes ikke for artikler.

Lever en ny `visual-engine v2` for artikler som leser artikkelens innhold per H2-seksjon, sammenligner mot embeddings av siste 50 publiserte bilder for å unngå visuell repetisjon, genererer 3 varianter per nøkkelseksjon med DALL-E 3 (eller alternativ), kjører critic-pass for relevans og brand-fit, og logger valgte bilder med embedding for fremtidig deduplisering.

## Done looks like
- En ny `server/engines/visual-engine-v2.ts` som tar en artikkel og returnerer en plan med hero + per-seksjon-bilder
- Bilder genereres med DALL-E 3 (med Pexels som fallback) basert på seksjonsspesifikk prompt
- 3 varianter per nøkkelseksjon genereres parallelt; en critic-AI vurderer relevans/brand-fit/autentisitet og velger beste
- Embeddings (CLIP eller OpenAI image embeddings) lagres for hvert valgt bilde i `image_log`-tabellen
- Før et nytt bilde velges, sammenliknes embedding mot siste 50 valgte; hvis cosine-similaritet > terskel, regenereres
- Brand-DNA fra Kreativ Intelligens og produktdata brukes som kontekst i prompt-byggingen
- Artikkel-Hub-en sin "Bilder"-tab viser de nye varianter med mulighet til manuelt å bytte mellom kandidater
- Kostnader logges per bilde i `content_costs` på samme måte som tekstgenerering
- Manuell trigger fra UI: "Re-generer bilder" på en eksisterende artikkel produserer nye kandidater uten å regenerere teksten

## Out of scope
- Endring av visual-engine for annonser (kun for artikler)
- Video-generering
- Automatisk re-generering basert på ytelse (kun manuell trigger og pipeline-kjøring)
- Gallery / mediebibliotek-endringer (eksisterende `gallery-ai-engine.ts` brukes som ressurs, ikke endres)

## Steps
1. **Schema-utvidelser** — Legg til embedding-felt i `image_log` for visuell similarity-sjekk og evt. `image_variants`-tabell for å lagre alternative kandidater per artikkel.
2. **visual-engine-v2** — Bygg ny motor som tar artikkel-tekst, parser H2-seksjoner, genererer prompt per seksjon med kontekst fra Brand-DNA og produktdata.
3. **Embedding-basert duplikat-sjekk** — Integrer image embeddings (OpenAI eller CLIP via API), sammenlign nye kandidater mot siste 50 publiserte bilder, regenerer hvis terskel overskrides.
4. **Variant-generering og critic-pass** — Generer 3 kandidater per nøkkelseksjon parallelt, kjør critic-AI som scorer på relevans/brand-fit/autentisitet og velger beste.
5. **Integrasjon med pipeline** — Gjør `processArticleImages` i `image-pipeline.ts` i stand til å rute til v2 basert på pipeline-settings-flagg (gradvis utrulling).
6. **UI i Artikkel-Hub Bilder-tab** — Vis valgte bilder med "se alternativer", "regenerer", "bytt"-handlinger. Vis embedding-likhet mot eksisterende bilder.
7. **Kostnad og logging** — Logg generation-kostnader i `content_costs` med image-spesifikt costType og sørg for at det vises i kvalitetsrapporten.

## Relevant files
- `server/image-pipeline.ts`
- `server/engines/visual-engine.ts`
- `server/engines/gallery-ai-engine.ts`
- `server/anthropic/client.ts`
- `server/openai.ts`
- `shared/schema/content.ts`
- `shared/schema.ts`
- `client/src/components/admin/ContentReviewPage.tsx`
