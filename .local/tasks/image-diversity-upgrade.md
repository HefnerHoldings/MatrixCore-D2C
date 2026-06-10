# Forbedret bildevariasjon i bildepipelinen

## What & Why

Dagens bildepipeline velger motifkategori basert på de 10 siste bildene, men har ingen kontroll over komposisjon, lyssetting eller fargepalett innad i hver kategori. To strandbilder separert med noen uker kan se nesten identiske ut. Ved å legge til eksplisitte variasjonsdimensjoner som roteres uavhengig av motifkategori, og øke lookback-vinduet, får vi merkbart mer varierte bilder.

## Done looks like

- Lookback økt fra 10 til 25 i `getRecentImageLog()` og alle kall som bruker den
- 3 nye variasjonsdimensjoner definert og rotert:
  - **Komposisjon**: `narbilde`, `vidvinkel`, `ovenfra`, `detalj_makro`, `portrett_miljø`
  - **Lyssetting**: `gyllen_morgen`, `hard_middag`, `myk_oversky`, `solnedgang_gyllen`, `blåtime`
  - **Fargetone**: `varm_gyllen`, `kjølig_blågrønn`, `jordfarger`, `pastellmyk`, `kontrast_frisk`
- `imageLog`-tabellen utvidet med 3 nye kolonner: `composition`, `lighting`, `color_tone`
- `selectImageMotif()` returnerer nå også valgt komposisjon, lyssetting og fargetone
- AI-prompten i `selectImageMotif()` inkluderer de siste 5 brukte verdiene per dimensjon og instruerer: "Du SKAL velge en annen komposisjon, lyssetting OG fargetone enn de 5 siste"
- `logGeneratedImage()` lagrer de 3 nye dimensjonene
- Scene-instruksjonen som sendes til bildegeneratoren inkluderer de valgte verdiene ("wide angle, golden morning light, cool blue-green tones")
- `pickLeastUsedCategory()` bruker nå 25-lookback i stedet for 10
- Default scene-instruksjoner i `getDefaultSceneInstruction()` varieres basert på de nye dimensjonene

## Out of scope

- Visuell hash/embedding-sammenligning av ferdiggenererte bilder
- Endring av selve bildegenererings-APIene (DALL-E, Pexels)
- Endring av de 8 motifkategoriene
- UI-endringer i admin

## Tasks

1. **Schema-utvidelse** — Legg til `composition`, `lighting`, `color_tone` (alle `text`, nullable) i `imageLog`-tabellen i `shared/schema.ts`. Definer de 3 konstantene med lovlige verdier (som `IMAGE_MOTIF_CATEGORIES`-mønsteret). Push schema.

2. **Oppgradér selectImageMotif()** — Utvid `MotifSelection`-interfacet med `composition`, `lighting`, `colorTone`. Endre AI-prompten til å velge alle 4 dimensjoner (kategori + 3 nye), med eksplisitt instruksjon om å unngå de siste 5 brukte. Øk lookback fra 10 til 25 i alle kall til `getRecentImageLog()`. Oppdater fallback-logikken med `pickLeastUsed`-funksjon for de nye dimensjonene.

3. **Oppdater logging og prompt-bygging** — Endre `logGeneratedImage()` til å lagre de 3 nye verdiene. Endre prompt-bygging (`generateContextualPrompt`, `generateFeaturedPrompt`, `getDefaultSceneInstruction`) til å inkludere komposisjon/lys/farge i scene-instruksjonen som sendes til bildegeneratoren.

## Relevant files

- `shared/schema.ts` (imageLog-tabellen, ~linje 2579)
- `server/image-pipeline.ts` (selectImageMotif, logGeneratedImage, getRecentImageLog, getDefaultSceneInstruction, generateContextualPrompt, generateFeaturedPrompt)
