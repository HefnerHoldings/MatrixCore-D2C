# Innhold/SEO Pakke A — SEO-løft

## What & Why
Ditt Produkt har grunnleggende SEO-verktøy på plass (Google Search Console-integrert SEO-radar, sitemap, kvalitets-scoring per artikkel), men mangler de neste laget av modne SEO-funksjoner som faktisk driver organisk vekst: pillar/spoke-strukturer, dedikert keyword-tracker, utvidet SERP-data og tydelig kobling mellom SEO-arbeid og inntekt. Denne pakken samler fire eksisterende plan-filer i én leverbar arbeidsblokk.

## Done looks like
- "Topic Clusters"-fane i SEO-radar viser pillar-artikler med sine spokes som et tre, med dekning-status per cluster
- Egen "Keyword Tracker"-side under SEO-seksjonen viser posisjons-historikk per keyword over tid (graf), med varsel ved bevegelser større enn ±3 plasseringer
- SERP-data utvides med People-Also-Ask, Featured Snippets og Related Searches per keyword (vises i en utvidbar rad)
- Hver artikkel og hvert keyword har en "Estimert månedlig omsetning"-kolonne basert på posisjon, søkevolum, CTR-kurve og konverterings-rate fra eksisterende analytics
- Ny "AI Visibility"-seksjon viser hvor ofte Ditt Produkt-innhold dukker opp i ChatGPT/Perplexity-svar (manuell stikkprøve i første runde)

## Out of scope
- Bulk-keyword-import via CSV (egen senere oppgave)
- Automatisk innholds-generering basert på topic gaps (ligger i Autopilot-pakken)
- Backlink-analyse og outreach
- Multi-språk-SEO

## Steps
1. **Topic Clusters** — Implementer pillar/spoke-datamodell og UI-visualisering i SEO-radar. Følg eksisterende plan i `.local/tasks/topic-clusters-pillar-spoke.md`.
2. **Keyword Tracker** — Bygg dedikert side med posisjons-historikk per keyword og bevegelse-varsler. Følg `.local/tasks/seo-tools-keyword-tracker.md`.
3. **SERP-utvidelse** — Utvid eksisterende GSC-integrasjon med People-Also-Ask, Featured Snippets og Related Searches. Følg `.local/tasks/seo-keyword-serp-expansion.md`.
4. **ROI-kobling** — Legg til "Estimert omsetning per keyword/artikkel"-beregning og kolonner. Følg `.local/tasks/roi-driven-seo-strategy.md`.
5. **AI Visibility** — Bygg første versjon av AI-svar-synlighet (manuell stikkprøve, ikke automatisk crawling). Følg `.local/tasks/roi-seo-ai-visibility.md`.
6. **Tester og dokumentasjon** — End-to-end-test for hver ny side, oppdater `replit.md` med SEO-konvensjoner.

## Relevant files
- `client/src/pages/admin/_shell/SeoRadar.tsx`
- `client/src/pages/admin/_shell/_shell.tsx`
- `server/google-search-console.ts`
- `server/sitemap.ts`
- `.local/tasks/topic-clusters-pillar-spoke.md`
- `.local/tasks/seo-tools-keyword-tracker.md`
- `.local/tasks/seo-keyword-serp-expansion.md`
- `.local/tasks/roi-driven-seo-strategy.md`
- `.local/tasks/roi-seo-ai-visibility.md`
- `.local/tasks/seo-llm-trafikk-konvertering-rapport.md`
- `.local/tasks/seo-llm-artikkel-smartere.md`
- `.local/tasks/seo-technical-improvements.md`
