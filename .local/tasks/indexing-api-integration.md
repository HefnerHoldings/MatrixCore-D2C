# Google Indexing API — Raskere indeksering

## What & Why
IndexNow er allerede implementert for Bing/Yandex, og Google Search Console API er aktivert. Google Indexing API (Web Search Indexing API) gir direkte push-indeksering til Google — raskere enn sitemap-pinging. Når Autopilot publiserer en artikkel, skal den pushe til både IndexNow OG Google Indexing API automatisk.

## Done looks like
- Nye artikler publisert av Autopilot pushes til Google Indexing API i tillegg til IndexNow
- Manuelt publiserte artikler pushes til begge tjenester
- Admin kan se status for indekseringsforespørsler i SEO-dashboardet (siste 10 pushes med tidspunkt og status)
- Feilet indeksering logges som admin-varsel (type: pipeline_stop)
- "Push alle til Google"-knapp i admin for bulk re-indeksering

## Out of scope
- Automatisk re-indeksering basert på GSC-data
- Indeksering av ikke-artikkel-sider (kategorier, statiske sider) via Indexing API

## Tasks
1. **Google Indexing API-klient** — Bygge en tjeneste som bruker OAuth-tokens (samme som GSC) til å sende URL_UPDATED og URL_DELETED requests til Google Indexing API.
2. **Integrere i publiseringsflyt** — Utvide notifyContentChange i indexnow.ts til å også kalle Google Indexing API ved publish/update/unpublish.
3. **Indekseringsstatus-logg** — Lagre resultatet av hvert Indexing API-kall (URL, tidspunkt, status, feilmelding) og vise de siste 10 i SEO-dashboardet.
4. **Bulk re-indeksering** — Legge til en "Push alle artikler til Google"-knapp i admin som sender batch-forespørsler via Indexing API.

## Relevant files
- `server/indexnow.ts`
- `server/google-search-console.ts:1-50`
- `server/routes/content.ts:520-535`
- `server/storage/core.ts:190-205`
- `server/routes.ts:196-250`
- `client/src/components/admin/SEOAuditTab.tsx`
