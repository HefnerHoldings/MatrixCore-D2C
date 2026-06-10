# ROI-drevet SEO og AI-synlighet

## What & Why
Basert på innsikter fra Search Engine Land-artikkelen om ROI-drevet SEO: AI-søk konverterer 2.7x bedre enn tradisjonell organisk søk. Ditt Produkt må gå fra "rangert" til "sitert" — bli den autoriteten LLM-er anbefaler. Systemet har allerede GEO-scoring og content-ROI, men mangler automatisert AI-siteringsovervåking, kannibaliseringsanalyse, og verktøy for å bygge "GEO hub"-sider som LLM-er favoriserer.

## Done looks like
- Dashboard viser "AI Citation Score" — automatisk sjekk av om Ditt Produkt-artikler siteres av ChatGPT/Perplexity/Gemini for relevante søkeord
- Månedlig automatisk kannibaliseringsrapport: identifiserer søkeord der vi betaler for klikk men allerede eier topp organisk posisjon
- Innholdspipelinen genererer automatisk "answer-first" strukturerte artikler med proprietære data-tabeller, ekspert-schema, og faktapåstander optimalisert for AI-ekstraksjon
- Ny "GEO Hub"-artikkeltype med kalkulatorer og sammenligningsverktøy
- Content ROI-dashboard utvidet med LTV:CAC per innholdskategori og pipeline-bidrag

## Out of scope
- Endringer i betalte annonsekampanjer (Google/Facebook Ads-oppsett)
- Ny tredjepartsintegrasjon for AI-siteringsovervåking (bruker eksisterende OpenAI-integrasjon)
- Redesign av eksisterende artikkel-layout

## Tasks

1. **AI-siteringsovervåking** — Bygg en automatisert jobb i scheduleren som månedlig sjekker et utvalg av toppnøkkelord mot OpenAI/Perplexity API for å se om Ditt Produkt siteres. Lagre resultatene og vis "AI Citation Share of Voice" i dashboardet.

2. **Forbedre GEO-scoring og artikkelgenerering** — Utvid den eksisterende LLM-scoreren med vekting for proprietære data-tabeller og ekspert-signaler. Oppdater genereringspromptene til å alltid inkludere "answer-first" svar i første avsnitt, minst én datatabell per artikkel, og eksplisitte fakta-påstander med kilder.

3. **Kannibaliseringsrapport** — Automatiser en månedlig rapport som kryssjekker Google Search Console-data (organiske topp-posisjoner) mot betalte kampanjedata for å identifisere søkeord der organisk allerede dominerer og betalte annonser kan kuttes. Vis rapporten i dashboardet under "Krever handling".

4. **GEO Hub artikkeltype** — Legg til en ny artikkeltype "hub" som støtter interaktive elementer: sammenligningstabell-widget, mini-kalkulator-widget, og strukturert FAQ-seksjon. Disse sidene skal automatisk få rikere schema-markup (HowTo, FAQPage, DataSet).

5. **Utvidet Content ROI-dashboard** — Legg til LTV:CAC-ratio per innholdskategori, "pipeline-bidrag" (konverteringer per artikkel koblet til faktisk omsetning), og trend-graf som viser organisk vekst vs. betalt annonsekostnad over tid.

## Relevant files
- `server/seo-scorer.ts`
- `server/anthropic.ts`
- `server/scheduler/content-jobs.ts`
- `server/google-search-console.ts`
- `server/keyword-research.ts`
- `client/src/components/admin/DashboardTab.tsx`
- `client/src/components/admin/ContentBudgetTab.tsx`
- `client/src/components/admin/InnholdsytelseTab.tsx`
- `client/src/components/SEOHead.tsx`
- `shared/schema.ts`
