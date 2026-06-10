# SEO Teknisk Forbedring — Sitemaps, Structured Data og Audit

## What & Why
Sitemaps mangler viktig metadata (changefreq, priority, bilde-caption/title), VideoObject schema finnes ikke på kundehistorie-siden, Product schema er hardkodet med statiske data, llms.txt viser kun 15 artikler, og SEO-auditen mangler sjekker for video-schema, product-schema-kvalitet og orphan pages. Disse tekniske forbedringene styrker grunnlaget for søkemotorsynlighet — både tradisjonell og AI-basert.

## Done looks like
- Alle sitemaps inkluderer `changefreq` og `priority` tilpasset innholdstypen
- `sitemap-images.xml` skriver ut `image:title` og `image:caption` som allerede hentes fra databasen
- `sitemap-video.xml` inkluderer `lastmod` per video
- `sitemap-pages.xml` inkluderer `lastmod` basert på sist endret
- VideoObject JSON-LD schema på `/historier`-siden med thumbnail, description, duration
- Product schema på forsiden oppdateres dynamisk med pris og AggregateRating fra faktiske anmeldelser
- llms.txt utvides med alle publiserte artikler gruppert etter kategori, produktinfo og FAQ-seksjon
- SEO-audit får nye sjekker: VideoObject-schema, Product-schema-kvalitet, orphan pages (sider uten innkommende lenker)
- Eksisterende audit-resultater uendret — kun nye sjekker legges til

## Out of scope
- Core Web Vitals-integrasjon i audit (krever ekstern API/Lighthouse)
- Hreflang for flere språk (kun nb-NO foreløpig)
- Endring av artikkel-JSON-LD (Article, FAQ, HowTo — disse er allerede gode)

## Tasks
1. **Sitemap-metadata-forbedring** — Legg til `changefreq` og `priority` i alle sitemap-generatorer: forsiden 1.0/daily, bloggartikler 0.8/weekly, kategorier 0.6/weekly, landingssider 0.7/monthly, bilder 0.5/monthly, video 0.6/monthly. Fiks `sitemap-images.xml` til å faktisk skrive ut `image:title` og `image:caption` i XML-output. Legg til `lastmod` i sitemap-video og sitemap-pages.

2. **VideoObject structured data** — Legg til VideoObject JSON-LD på `/historier`-siden (kundehistorier) med name, description, thumbnailUrl, contentUrl, uploadDate og duration for hver video.

3. **Dynamisk Product schema** — Oppdater Product JSON-LD på forsiden til å hente pris dynamisk og inkludere AggregateRating basert på faktiske anmeldelser fra databasen via et API-endepunkt.

4. **Utvidet llms.txt** — Utvid genereringen til å inkludere alle publiserte artikler gruppert etter kategori, en produktinfo-seksjon med ingredienser og bruksområder, og en FAQ-seksjon med de vanligste spørsmålene.

5. **Nye SEO audit-sjekker** — Legg til sjekker i seo-audit.ts: VideoObject-schema på video-sider, Product-schema med oppdatert pris/anmeldelser, og orphan pages (publiserte sider uten innkommende interne lenker).

## Relevant files
- `server/sitemap.ts`
- `server/seo-audit.ts`
- `client/src/pages/article.tsx`
- `client/src/pages/home.tsx`
- `client/src/components/SEOHead.tsx`
- `shared/schema/core.ts`
- `shared/schema/content.ts`
