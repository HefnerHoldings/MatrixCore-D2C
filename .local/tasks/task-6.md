---
title: ROI-drevet SEO, AI-synlighet og teknisk SEO
---
# ROI-drevet SEO, AI-synlighet og teknisk SEO

## What & Why
Basert på innsikter fra Search Engine Land-artikkelen om ROI-drevet SEO: AI-søk konverterer 2.7x bedre enn tradisjonell organisk søk. Ditt Produkt må gå fra "rangert" til "sitert" — bli den autoriteten LLM-er anbefaler. Systemet har allerede GEO-scoring, content-ROI, sitemap, robots.txt, IndexNow, intern lenking og SEO-audit, men mangler automatisert AI-siteringsovervåking, kannibaliseringsanalyse, GEO Hub-sider, og dypere teknisk SEO-optimalisering (Core Web Vitals-overvåking, schema-markup-utvidelse, crawl-budsjett-optimalisering, redirect-håndtering og side-ytelsessjekker).

## Done looks like
- Dashboard viser "AI Citation Score" — automatisk sjekk av om Ditt Produkt-artikler siteres av ChatGPT/Perplexity/Gemini for relevante søkeord
- Månedlig automatisk kannibaliseringsrapport: identifiserer søkeord der vi betaler for klikk men allerede eier topp organisk posisjon
- Innholdspipelinen genererer automatisk "answer-first" strukturerte artikler med proprietære data-tabeller, ekspert-schema, og faktapåstander optimalisert for AI-ekstraksjon
- Ny "GEO Hub"-artikkeltype med kalkulatorer og sammenligningsverktøy
- Content ROI-dashboard utvidet med LTV:CAC per innholdskategori og pipeline-bidrag
- SEO-audit utvidet med teknisk ytelseskategori: Core Web Vitals-estimater, schema-validering, redirect-kjeder, crawl-dybde-analyse, og bilde-optimalisering (lazy loading, WebP, dimensjoner)
- Ny "Teknisk SEO"-seksjon i admin med automatisert redirect-manager, 404-overvåking, og intern lenke-graf
- Schema-markup utvidet til alle artikkeltyper (Product, Article, HowTo, FAQPage, BreadcrumbList, Organization)
- Automatisk varsling ved tekniske SEO-problemer (f.eks. 404-er, manglende schema, trege sider)

## Out of scope
- Endringer i betalte annonsekampanjer (Google/Facebook Ads-oppsett)
- Ny tredjepartsintegrasjon for AI-siteringsovervåking (bruker eksisterende OpenAI-integrasjon)
- Redesign av eksisterende artikkel-layout
- Server-side rendering (SSR) — holder seg til eksisterende SPA-arkitektur med SEOHead-komponent

## Tasks

1. **AI-siteringsovervåking** — Bygg en automatisert jobb i scheduleren som månedlig sjekker et utvalg av toppnøkkelord mot OpenAI API for å se om Ditt Produkt siteres. Lagre resultatene og vis "AI Citation Share of Voice" i dashboardet.

2. **Forbedre GEO-scoring og artikkelgenerering** — Utvid den eksisterende LLM-scoreren med vekting for proprietære data-tabeller og ekspert-signaler. Oppdater genereringspromptene til å alltid inkludere "answer-first" svar i første avsnitt, minst én datatabell per artikkel, og eksplisitte fakta-påstander med kilder.

3. **Kannibaliseringsrapport** — Automatiser en månedlig rapport som kryssjekker Google Search Console-data (organiske topp-posisjoner) mot betalte kampanjedata for å identifisere søkeord der organisk allerede dominerer og betalte annonser kan kuttes. Vis rapporten i dashboardet under "Krever handling".

4. **GEO Hub artikkeltype** — Legg til en ny artikkeltype "hub" som støtter interaktive elementer: sammenligningstabell-widget, mini-kalkulator-widget, og strukturert FAQ-seksjon. Disse sidene skal automatisk få rikere schema-markup (HowTo, FAQPage, DataSet).

5. **Utvidet Content ROI-dashboard** — Legg til LTV:CAC-ratio per innholdskategori, "pipeline-bidrag" (konverteringer per artikkel koblet til faktisk omsetning), og trend-graf som viser organisk vekst vs. betalt annonsekostnad over tid.

6. **Teknisk SEO-audit utvidelse** — Utvid det eksisterende SEO-audit-systemet med nye tekniske sjekker: Core Web Vitals-estimater (LCP, CLS, FID basert på sidestørrelse/ressurser), schema-markup-validering (sjekk at alle sider har riktig JSON-LD), redirect-kjede-deteksjon, crawl-dybde-analyse (ingen side bør være mer enn 3 klikk fra forsiden), og bilde-optimalisering (manglende dimensjoner, lazy loading, format).

7. **404-overvåking og redirect-manager** — Legg til en ny tabell for å logge 404-feil fra besøkende, med admin-grensesnitt for å se topp 404-URLer og opprette redirects. Inkluder automatisk redirect fra gamle slugs når en artikkel endrer slug.

8. **Utvidet schema-markup** — Forbedre SEOHead-komponenten og server-side rendering av schema til å inkludere BreadcrumbList på alle sider, Organization-schema på forsiden, Product-schema på produktsidene, og automatisk generert Article/NewsArticle-schema med author, datePublished, dateModified for alle artikler.

9. **Intern lenke-analyse og optimalisering** — Utvid den eksisterende internal-linker med en graf-visualisering i admin som viser lenke-strukturen, identifiserer "foreldreløse" sider uten innkommende lenker, og foreslår nye interne lenker basert på søkeord-overlapp. Vis dette som en ny tab eller seksjon i SEO-audit.

## Relevant files
- `server/seo-scorer.ts`
- `server/seo-audit.ts`
- `server/anthropic.ts`
- `server/scheduler/content-jobs.ts`
- `server/google-search-console.ts`
- `server/keyword-research.ts`
- `server/sitemap.ts`
- `server/indexnow.ts`
- `server/internal-linker.ts`
- `server/index.ts`
- `server/storage.ts`
- `server/routes/content.ts`
- `server/routes/content-analytics.ts`
- `server/routes/content-intelligence.ts`
- `server/routes/media-seo.ts`
- `server/routes/admin.ts`
- `client/src/components/admin/DashboardTab.tsx`
- `client/src/components/admin/ContentBudgetTab.tsx`
- `client/src/components/admin/InnholdsytelseTab.tsx`
- `client/src/components/admin/SEOAuditTab.tsx`
- `client/src/components/admin/SEOScorePanel.tsx`
- `client/src/components/SEOHead.tsx`
- `shared/schema.ts`