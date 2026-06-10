# Innhold-hub migrert til ekte data

## What & Why
Migrer hele Innhold-huben (lilla accent `#8B5CF6`) fra hardkodet mock til ekte data.
Backend har allerede rike artikkel-, kategori- og kampanje-endepunkter — denne tasken
kobler dem til Innhold-hubens 11 sider i sandkassen.

## Done looks like
- **InnholdsStudio (Innholds-hub-dashboard)** drevet av:
  - `/api/admin/content/stats` (fra N1) — artikler totalt, publisert, i kø, til review.
  - Liste over siste publiserte artikler fra `/api/articles` (admin-listing).
  - Generering-kø-status fra `content-plans` eller tilsvarende.
  - SEO-radar-summering fra `seo-tools`/`ai-visibility`.
- **Skap-sider** migrert:
  - Artikler — liste fra `/api/articles?admin=1`, sortbar, paginert.
  - ArtikkelDetalj + ArtikkelEditorFullskjerm — last enkel artikkel via `/api/articles/:id`.
  - Mediebibliotek — liste fra media-tabellen (eller Object Storage-listing).
  - MalBibliotek — liste fra blueprints/templates.
  - LandingsBygger — liste over landings fra campaign-pages.
  - Produkt-tekster (under "prod" i Innhold-shellen) — produktbeskrivelser fra
    products-tabellen.
- **Flyt-sider** migrert:
  - Generering-kø — content-plans/pipeline-proposals i status pending.
  - Til review — content-review-køen.
  - InnholdsAutomatikk — autopilot/automation-suggestions-listing.
- **SEO-sider** migrert:
  - SEO-radar — `/api/seo-tools` + `ai-visibility`-stats.
  - Publiseringsplan — content-plans schedule-view.
- **Eksperiment**:
  - AbTestOppsetter — experiments-tabell.
- Strikt fail-loud, a11y-mønster, kun tillatt Unicode + bokmål, lilla accent bevart.

## Out of scope
- Endelig flytting til hovedappen (N7).
- AI-genereringsflyt-endringer (kun visning av eksisterende kø/review).
- Nye redaktør-funksjoner (ArtikkelEditorFullskjerm vises i lese-modus med ekte data;
  full editor-funksjonalitet er senere arbeid).

## Steps
1. **Migrer InnholdsStudio-dashboard** — bytt hardkodede tall med hooks for content-stats
   og liste-endepunkter.
2. **Migrer Skap-sider** — Artikler, ArtikkelDetalj, ArtikkelEditorFullskjerm,
   Mediebibliotek, MalBibliotek, LandingsBygger, Produkt-tekster.
3. **Migrer Flyt-sider** — Generering-kø, Til review, InnholdsAutomatikk.
4. **Migrer SEO + eksperiment** — SEO-radar, Publiseringsplan, AbTestOppsetter.
5. **Verifisér** — gå gjennom alle Innhold-sidene i sandkassen, bekreft at ingen viser
   hardkodet mock og at AI-insights gates på `isSuccess`.

## Relevant files
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/InnholdsStudio.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Artikler.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/ArtikkelDetalj.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/ArtikkelEditorFullskjerm.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Mediebibliotek.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/MalBibliotek.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/LandingsBygger.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/InnholdsAutomatikk.tsx`
- `artifacts/mockup-sandbox/src/hooks/useAdminApi.ts`
- `server/routes/content-articles.ts`
- `server/routes/content-review.ts`
- `server/routes/content-plans.ts`
- `server/routes/seo-tools.ts`
