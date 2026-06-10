# Bildevariasjon i artikkelproduksjonen

## What & Why

Automatisk genererte artikkelbilder på bloggen er for like — nesten alle viser en enkelt kvinne i varmt lys mot nøytral bakgrunn. Problemet skyldes tre ting: (1) promptene genereres uten å vite hva som nylig er brukt, (2) stildirektivet tvinger nesten utelukkende "mennesker med solbrun hud"-motiver, og (3) det finnes ingen kategorisering eller logging av motivtyper som sikrer variasjon på tvers av artikler.

I tillegg mangler det et standard Ditt Produkt-produktbilde som plasseres over CTA-seksjoner i artikler — dette gir gjenkjennelig merkevare-plassering og kobler innholdet til produktet.

## Done looks like

### Bildesporer og logger
- Hver genererte bildefil logges i en `imageLog`-tabell med: artikkel-ID, motivkategori, prompt brukt, genereringsmetode (AI/Pexels), tidspunkt, og en kort AI-generert beskrivelse av det ferdige bildet
- Loggen er tilgjengelig i admin-panelet (synlig i eksisterende pipeline/drift-visning) slik at man kan se bildeoversikten og identifisere mønstre
- Loggen brukes aktivt av prompt-generering for å unngå repetisjon

### AI-drevet motivvalg
- Før hvert bilde genereres, kjøres en AI-vurdering (Claude) som:
  1. Analyserer artikkelens innhold, tema og tone
  2. Henter de siste 10 publiserte artiklenes bildekategorier fra loggen
  3. Velger den motivkategorien som (a) passer best til artikkelen OG (b) er minst nylig brukt
  4. Returnerer en spesifikk scene-instruksjon som sendes videre til bildegeneratoren
- Motivkategorier (minst 8 distinkte):
  - **Strand/kyst** — sandstrand, bølger, kystlinje, solbading
  - **Basseng/spa** — svømmebasseng, spa, avslapning ved vannet
  - **Aktiv utendørs** — løping, sykling, yoga, surfing, padling
  - **Mat/ingredienser** — gulrøtter, mango, smoothie, kosttilskudd, kjøkkenscene
  - **Livsstil/venner** — vennegjeng, piknik, uteservering, ferie, feiring
  - **Morgenrutine/bad** — baderomsscene, speil, morgenrutine, naturlig lys
  - **Natur/solnedgang** — solnedgang, gyllen time, naturlandskap uten mennesker
  - **Tanning/sol** — aktiv soling, solkrem, solseng, balkongtanning

### Standard produktbilde ved CTA
- Et fast Ditt Produkt-produktbilde (pakningsshot/lifestyle med produktet) settes inn automatisk over CTA-seksjoner i alle artikler
- Bildet er et statisk asset (ikke AI-generert hver gang) som viser Ditt Produkt-produktet i en premium setting
- Fungerer som visuell ankring: leseren ser alltid produktet i tilknytning til handlingsoppfordringen

### Generelt
- Bildene varierer merkbart mellom artikler — ingen to på rad med samme motivtype
- Sunn blanding av bilder med og uten mennesker (minst 30% uten mennesker)
- Admin kan fortsatt overstyre stildirektivet via pipeline-innstillinger

## Out of scope

- Manuell bildebank/opplasting (eksisterer allerede)
- Endring av Pexels-fallback-logikken (fungerer greit)
- Endring av bildestørrelse eller kvalitetsinnstillinger
- Videogenerering
- Redesign av CTA-komponenten (kun bildeinnsetting over den)

## Tasks

1. **Bildesporer-tabell og logging** — Opprett `imageLog`-tabell (artikkel-ID, kategori, prompt, metode, bildeURL, AI-beskrivelse, tidspunkt). Integrer logging i `generateAIImage()` og Pexels-fallback slik at hvert bilde som genereres automatisk logges med kategori og prompt. Bygg `getRecentImageLog(limit)` som returnerer de siste N loggede bildene med kategorier.

2. **AI-drevet motivvalg** — Ny funksjon `selectImageMotif(articleTitle, articleContent, recentLog)` som bruker Claude til å (a) analysere artikkelens tema, (b) se de siste 10 brukte kategoriene, (c) velge optimal kategori som passer artikkelen men unngår repetisjon, og (d) returnere en spesifikk scene-instruksjon. Integrer dette som første steg i `generateFeaturedPrompt()` og `generateContextualPrompt()`.

3. **Oppdater stildirektiv og prompter** — Skriv om `DEFAULT_STYLE_DIRECTIVE` til å balansere mellom alle 8 motivkategorier med like vekt. Fjern den sterke slagsiden mot "enkeltperson med solbrun hud". Oppdater begge prompt-funksjoner til å inkludere historikk-kontekst ("De siste bildene var: X, Y, Z — velg noe HELT annerledes") og den valgte kategorien som eksplisitt instruksjon.

4. **Standard produktbilde over CTA** — Legg til et statisk Ditt Produkt-produktbilde (asset) som automatisk settes inn over CTA-widgeten (`data-widget="cta"`) i artikkelproduksjonen. Bildet skal vises i alle artikler som en merkevare-ankring rett over handlingsoppfordringen. Oppdater artikkelgenerering i `server/anthropic.ts` og/eller `processArticleImages()` til å injisere dette.

5. **Admin-synlighet** — Vis bildelog-oversikt i admin-panelet (kan være en enkel tabell/liste under drift eller pipeline-fanen) slik at admin ser de siste genererte bildene med kategori, prompt, og artikkel. Gir innsikt i variasjonen over tid.

## Relevant files

- `server/image-pipeline.ts:1-50`
- `server/image-pipeline.ts:294-425`
- `server/image-pipeline.ts:428-500`
- `server/scheduler/content-jobs.ts`
- `shared/schema.ts:2455-2468`
- `server/anthropic.ts`
- `client/src/components/admin/DriftTab.tsx`
