# Sitemap-optimalisering og GSC-dashboard

## What & Why

Sidekartet har flere hull som gjør at Google ikke ser alt innholdet korrekt: landingssider mangler fra indeksen, lastmod-datoer er hardkodet til 2025-01-15, bilde-sitekartet peker alle bilder til `/blogg` i stedet for artikkelen de tilhører, og admin-panelet mangler en dedikert GSC-visning der man kan se indekseringsstatus og søkeytelse per artikkel. GSC-backend-integrasjonen er ferdig bygget men ikke eksponert i admin-UI.

## Done looks like

- `sitemap.xml`-indeksen inkluderer alle underkart: pages, blog, categories, images, video, OG landingssider
- `lastmod`-datoer på statiske sider reflekterer faktisk siste deploy/endring (ikke hardkodet 2025-01-15)
- `sitemap-images.xml` knytter hvert bilde til artikkelen det brukes i (ikke `/blogg` generisk)
- Alle sitemap-filer inkluderer `xmlns:xhtml` med `hreflang="nb"` for å signalisere norskspråklig innhold
- SEO-fanen i admin viser en GSC-seksjon med:
  - Tilkoblingsstatus (koblet / ikke koblet)
  - Siste synk-tidspunkt
  - Topp søkeord med klikk, visninger, CTR, posisjon
  - Indekseringsstatus for de viktigste sidene
  - "Quick wins" — søkeord nær side 1 som kan forbedres
  - Knapp for manuell synk
- Sitemap-innsending til GSC fungerer via admin (knapp for å sende inn alle sidekart)

## Out of scope

- Google News-markup (ikke aktuelt for supplement-blogg)
- Flerspråklig hreflang (kun nb-NO)
- Endring av GSC OAuth-flyten (den fungerer allerede)
- IndexNow-endringer (fungerer allerede)

## Tasks

1. **Fiks sitemap-indeksen** — Legg til `sitemap-landing.xml` i `generateSitemapIndex()`. Oppdater `STATIC_PAGE_LASTMOD` til en nyere dato (f.eks. siste deploy-dato eller nåværende dato ved generering). Fiks `sitemap-images.xml` til å knytte bilder til riktig artikkel-URL i stedet for generisk `/blogg`. Legg til hreflang-markup i alle sitemap-filer.

2. **Registrer landing-sitemap-rute** — Legg til `'sitemap-landing.xml': generateLandingSitemap` i `sitemapGenerators`-objektet i `server/routes.ts` slik at ruten faktisk serveres.

3. **GSC-dashboard i admin** — Bygg en GSC-seksjon i SEOAuditTab (eller som en del av den eksisterende SEO-fanen) som viser: tilkoblingsstatus, siste synk, topp søkeord-tabell, quick wins, indekseringsstatus for nøkkelsider, og knapper for manuell synk og sitemap-innsending. Bruk eksisterende backend-funksjoner fra `server/google-search-console.ts`.

4. **Backend-endepunkter for GSC-dashboard** — Legg til API-ruter for GSC-data som admin-UI-et kan kalle: GET for søkeytelse, GET for quick wins, POST for manuell synk, POST for sitemap-innsending, GET for indekseringsstatus. Sjekk om disse allerede eksisterer i eksisterende ruter og gjenbruk.

## Relevant files

- `server/sitemap.ts`
- `server/routes.ts:127-172`
- `server/google-search-console.ts`
- `server/indexnow.ts`
- `client/src/components/admin/SEOAuditTab.tsx`
- `server/routes/marketing.ts`
