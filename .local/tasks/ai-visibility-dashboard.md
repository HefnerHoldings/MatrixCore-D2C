# AI Visibility Dashboard — Komplett søkesynlighetsovervåkning

## What & Why
Ditt Produkt trenger full oversikt over hvordan merket fremstår i AI-søkemotorer (ChatGPT, Claude, Perplexity) sammenlignet med tradisjonelle søk. Dagens løsning er en minimal panel gjemt i Innholdsytelse, bruker kun GPT-4o-mini med en ledende prompt, kjøres månedlig, og mangler posisjonering, historikk, bildesøk, tredjepartsnevnelser og konkurrentranking. Det nye systemet skal sjekke alle keywords artiklene er optimalisert for, bruke flere AI-modeller med nøytrale prompts, sammenligne med tradisjonelle SERP-resultater, spore trender over tid, og gi en samlet AI Visibility Score.

## Done looks like
- Egen "AI-synlighet" seksjon i admin med dedikert dashboard
- Samlet AI Visibility Score (0-100) med ukentlig trend-graf
- Keyword-tabell som viser hvert artikkel-keyword med: LLM-posisjon per modell, SERP-posisjon, SoV, endring over tid
- Keywords hentes automatisk fra `articles.searchPhrase` + `content_plan_items.searchPhrase` — alle artikler som er produsert for spesifikke søkeord sjekkes
- Multi-modell sjekk med nøytral prompt (GPT-4o, Claude, Perplexity Sonar) som registrerer posisjon (1., 2., 3. anbefaling osv.), ikke bare ja/nei
- Tradisjonell SERP-sjekk via Brave Search for hvert keyword — sammenligner organisk rangering med LLM-rangering
- Bildesøk-sjekk via Brave Images for produktbilder og bloggbilder
- Tredjeparts-nevnelser: Hvem linker til / snakker om Ditt Produkt, betakaroten.plus og varianter
- Topp-konkurrenter med rangering per keyword i AI-søk vs tradisjonelt søk
- AI-generert ukentlig oppsummering med innsikter og anbefalinger
- Historikk lagret over tid med grafer for score, siteringsrate og SoV

## Out of scope
- Google AI Overviews / SGE-scraping (ingen API)
- Endring av eksisterende DataForSEO-integrasjon
- Automatisk innholdsoptimalisering basert på resultatene (fremtidig arbeid)

## Tasks
1. **Database-utvidelse** — Utvid `ai_citation_checks` med nye kolonner for posisjon, svar-type, modellnavn, responstekst. Ny tabell `ai_visibility_snapshots` for historiske daglige/ukentlige score-aggregeringer. Ny tabell `brand_mentions` for tredjepartsnevnelser.

2. **Keyword-innsamling fra artikler** — Lag funksjon som henter alle keywords artiklene er optimalisert for: `articles.searchPhrase`, `articles.keywords`, `content_plan_items.searchPhrase`, og `keyword_suggestions` som er godkjent. Dedupliser og returner som komplett keyword-liste.

3. **Multi-modell LLM-siteringsmotor** — Erstatt dagens enkle prompt-sjekk med en nøytral prompt som IKKE nevner Ditt Produkt. Sjekk mot GPT-4o (via callAI), Claude (via callAI), og Perplexity Sonar API. For hvert svar: parse posisjon (1., 2., 3. osv.), klassifiser svar-type (direkte anbefaling / sammenligning / nevnt i bisetning / ikke nevnt), registrer konkurrenter som nevnes og deres posisjon.

4. **Tradisjonell SERP-sjekk** — Utvid Brave Search-hjelperen til å returnere posisjon for betakaroten.plus i organiske resultater per keyword. Sjekk om Ditt Produkt har featured snippet eller People Also Ask-posisjon. Lagre og sammenlign med LLM-posisjon for å identifisere "visibility gap".

5. **Bildesøk-sjekk** — Legg til Brave Image Search-endpoint i web-search-helper. Sjekk om bilder fra betakaroten.plus dukker opp i bildesøk for relevante keywords. Registrer posisjon og bilde-URL.

6. **Tredjeparts-nevnelser** — Bruk Brave websøk til å søke etter "Ditt Produkt", "betakaroten.plus", "betakaroten+", "Betakaroten Plus" og varianter. Kartlegg tredjepartssider som nevner merket. Klassifiser om nevnelsen er positiv/nøytral/negativ via AI. Lagre i `brand_mentions` med URL, sidetittel, snippet og sentiment.

7. **Konkurrentranking-motor** — For hvert keyword, bygg en rangert liste over konkurrenter basert på LLM-svar og SERP-data. Vis topp 10 konkurrenter med gjennomsnittlig posisjon, SoV og trend. Bruk `serpSnapshot` fra eksisterende DataForSEO-data for å berike med reelle SERP-konkurrenter i stedet for hardkodet liste.

8. **Score-beregning og historikk** — Beregn samlet AI Visibility Score (0-100) basert på vektet gjennomsnitt av: siteringsrate, gjennomsnittlig posisjon, SoV, antall modeller som siterer, og SERP-sammenligning. Lagre ukentlige snapshots i `ai_visibility_snapshots`. Implementer trend-beregning (uke-for-uke endring).

9. **AI-oppsummering** — Generer ukentlig AI-rapport via callAI som analyserer all data og gir: nøkkelinnsikter, topp forbedringer, topp nedganger, konkurrenttrusler, og anbefalte tiltak.

10. **Admin dashboard-seksjon** — Bygg dedikert "AI-synlighet" seksjon i admin med: overordnet score-kort, trend-graf (linjegraf over uker), keyword-tabell med sorterings- og filteringsfunksjon, konkurrent-oversikt, tredjeparts-nevnelser-liste, bildesøk-resultater, og AI-oppsummeringspanel. Erstatt den gamle AiCitationPanel med en lenke til den nye seksjonen. Følg admin design-regler (stone-palett, flat design, ingen rounded-xl/shadows).

11. **Scheduler og API-endepunkter** — Registrer ukentlig automatisk kjøring (keywords i batches for å unngå rate-limits). API-endepunkter: hent dashboard-data, kjør manuell sjekk, hent historikk, hent tredjeparts-nevnelser. Legg til status-varsler i notification-systemet ved store endringer (score drop > 10%).

## Relevant files
- `server/ai-citation-monitor.ts`
- `client/src/components/admin/AiCitationPanel.tsx`
- `client/src/components/admin/SEOAuditTab.tsx`
- `client/src/components/admin/ContentAnalyticsTab.tsx`
- `server/web-search-helper.ts`
- `server/dataforseo.ts`
- `server/scheduler/analytics-jobs.ts`
- `shared/schema/system.ts`
- `shared/schema/core.ts`
- `shared/schema/content.ts`
- `server/ai-provider.ts`
- `server/notifications.ts`
- `client/src/pages/admin/index.tsx`
