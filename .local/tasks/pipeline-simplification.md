# Innholdspipeline: Raskere og billigere generering

## What & Why

Dagens automatiske artikkelproduksjon gjør 5 separate Claude-kall per artikkel, noe som er tregt (2-4 minutter total ventetid) og unødvendig dyrt. Kall 1 (disposisjon) og kall 2 (full artikkel) har i praksis all konteksten begge trenger — de kan slås sammen til ett kall som returnerer begge deler. CTA kan inkluderes i samme kall som én ekstra JSON-nøkkel. Ekstern lenke-forbedring (kall 5) gir minimal SEO-verdi og kan droppes. Intern lenke-forbedring (kall 4) kan inkluderes som instruksjon i hoved-promptet.

I tillegg mangler pipelinen en "auto-godkjenn"-toggle, som betyr at admin manuelt må godkjenne hvert plan-element før generering starter — selv om innholdsplanen allerede er satt opp med ønskede nøkkelord og publiseringsdatoer.

## Done looks like

- En artikkel genereres med **2 Claude-kall** i stedet for 5:
  - Kall 1: Outline + full artikkel + CTA + interne lenkeforslagene i ett (kombinert prompt → kombinert JSON)
  - Kall 2: Beholder SEO-scoren som eget kall (lightweight, kan kjøre etter lagring)
- Ekstern lenke-forbedring fjernet fra den automatiske flyten
- `processContentPlanAutoGeneration` i `content-jobs.ts` bruker ny kombinert funksjon
- En ny `generateArticleComplete(...)` funksjon i `anthropic.ts` erstatter de tre separate kallene
- En "Auto-godkjenn planelementer"-toggle er lagt til i Innstillinger-tabben under Pipeline-seksjon
- Når toggle er på: nye plan-elementer opprettes direkte med status `"approved"` (hopper over manuell godkjenning)
- Ny boolean-kolonne `autoApproveProposals` legges til i `pipeline_settings` og eksponeres i API

## Out of scope

- Endringer i manuell artikkelgenerering fra AI-fanen (kun automatisk pipeline)
- Endringer i bildegenerering eller SEO-scoren
- Endringer i e-post/gjennomgangsflyt for admin

## Tasks

1. **Ny kombinert Claude-funksjon** — Legg til `generateArticleComplete(keyword, title, existingArticles, settings)` i `server/anthropic.ts` som i ett kall returnerer disposisjon, komplett artikkelinnhold, CTA og interne lenkeforslagene. Fjern `enhanceWithExternalLinks`-kallet fra scheduleren.

2. **Oppdater scheduler** — Erstatt de 3 sekvensielle kallene (`generateArticleOutline` → `generateFullArticleFromOutline` → `generateArticleCTA`) i `processContentPlanAutoGeneration` med det nye enkelt-kallet. Tilordne CTA og interne lenker direkte fra returverdien uten ekstra kall.

3. **Auto-godkjenn toggle i schema + pipeline** — Legg til `autoApproveProposals` boolean (default false) i `pipeline_settings` i `shared/schema.ts`. Oppdater `processAutoPipeline` til å sette status `"approved"` direkte ved oppretting av plan-elementer når toggle er aktiv.

4. **Toggle i ContentSettingsTab** — Legg til en "Auto-godkjenn nye planforslag"-toggle i Pipeline-innstillinger-seksjonen i admin. Vis en advarsel under togglen om at AI-innhold da publiseres uten manuell gjennomgang.

## Relevant files

- `server/anthropic.ts:500-620` (generateArticleOutline + generateFullArticleFromOutline)
- `server/anthropic.ts:297-350` (generateArticleCTA)
- `server/anthropic.ts:1676-1750` (enhanceWithInternalLinks + enhanceWithExternalLinks)
- `server/scheduler/content-jobs.ts:504-780` (processContentPlanAutoGeneration — generering-løkken)
- `shared/schema.ts:760-790` (pipelineSettings-tabell)
- `client/src/components/admin/ContentSettingsTab.tsx`
