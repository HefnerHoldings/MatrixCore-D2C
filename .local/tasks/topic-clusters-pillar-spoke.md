# Topic clusters (pillar/spoke-modell)

## What & Why
Dagens artikkelmodell er flat — det finnes kun et `track`-felt på `content_plan_items` som kan settes til "pillar", men uten relasjonelle koblinger mellom artikler. `internal-linker.ts` bruker keyword-overlapp for å foreslå internlenker, men har ingen forståelse av "topic cluster"-strategien som ledende SEO-praksis i 2026 baserer seg på (én pillar-artikkel + flere spoke-artikler som lenker tilbake til pillar). Dette begrenser både SEO-kraften og oversikten over hvor det er hull i innholdsstrategien.

Innfør pillar/spoke-modell i datamodellen og UI: hver artikkel kan være standalone, pillar eller spoke; spokes peker til en pillar; et "Cluster"-view viser pillar i midten med tilknyttede spokes, status, ytelse, og hvilke spokes som mangler basert på keyword-research.

## Done looks like
- `articles`-tabellen har felter `pillarArticleId` (FK til seg selv) og `clusterRole` ('pillar' | 'spoke' | 'standalone')
- `topic_clusters`-tabell finnes med felter for tema, primært søkeord, opprettet-dato, eier
- En artikkel kan tilordnes en cluster og rolle direkte i Artikkel-Hub-en
- Ny "Topic Clusters"-side under Innhold viser alle clusters som visuelle kort (pillar i midten, spokes rundt) med status og ytelse-aggregering
- Gap-analyse: For hver cluster foreslår systemet hvilke spoke-emner som mangler basert på keyword-research-data
- Internal-linker forsterkes til å prioritere lenker innen samme cluster (spoke→pillar og pillar→spoke), og foreslår cross-cluster-lenker mer sparsomt
- Pre-generation kan velge cluster + rolle, og foreslåtte interne lenker reflekterer dette
- Kannibalisering-sjekken (i scheduler) bruker cluster-kontekst for å unngå at to spokes overlapper for mye innen samme cluster

## Out of scope
- Automatisk migrering av eksisterende artikler til clusters (manuell tildeling først, senere kan det automatiseres)
- Automatisk pillar-generering basert på spokes (manuelt steg i denne fasen)
- Topic-cluster-rapporter for SEO-ytelse (kommer senere)
- Eksterne SEO-verktøy-integrasjon (Ahrefs/SEMrush)

## Steps
1. **Schema-utvidelser** — Legg til `pillarArticleId` og `clusterRole` på `articles`. Opprett `topic_clusters`-tabell med navn, primært søkeord, beskrivelse. Migrasjon for eksisterende data (alle settes til 'standalone' default).
2. **Cluster-administrasjon-UI** — Ny side under Innhold (eller egen rute `/admin/innhold/clusters`) som lister clusters, lar oppretter/redigerer dem, viser pillar + spokes per cluster.
3. **Hub-integrasjon** — I Artikkel-Hub legg til kontroll for "Tilknytt cluster + rolle" i header eller egen tab.
4. **Gap-analyse** — Endpoint som tar en cluster og foreslår spoke-emner basert på keyword-research; UI for å se og handle på forslagene.
5. **Internal-linker oppdatering** — Utvid `internal-linker.ts` til å prioritere lenker innen samme cluster og inkludere cluster-kontekst i prompts til Claude.
6. **Kannibaliserings-sjekk forsterkning** — Cannibalization-analyzer tar hensyn til cluster-tilhørighet (samme cluster = mindre tolerant for overlapp).
7. **Visualisering** — Cluster-detaljside viser pillar i midten, spokes rundt, ytelse-aggregering (visninger, konverteringer, internlink-styrke).

## Relevant files
- `shared/schema/content.ts`
- `shared/schema.ts`
- `server/internal-linker.ts`
- `server/cannibalization-analyzer.ts`
- `server/keyword-research.ts`
- `server/scheduler/content-pipeline.ts`
- `client/src/components/admin/InnholdSeksjon.tsx`
- `client/src/components/admin/ContentPlanTab.tsx`
