# Artikkel-projeksjon — lett listevisning

## What & Why
`getArticles()` og `getArticlesByCategory()` henter alle kolonner inkludert det potensielt store `content`-feltet (kan være 50-100 KB per artikkel) og `seoDetails` (JSONB), selv for listevisninger der bare tittel, slug, status og metadata trengs. Ved 50+ artikler betyr dette megabytes med unødvendig data fra databasen.

## Done looks like
- Listevisninger (admin artikkel-bibliotek, kategoriside, magasinsiden) bruker en "summary"-projeksjon som utelater `content` og `seoDetails`
- Full artikkeldata lastes kun ved redigering eller enkeltvisning
- Admin-panelet og magasinsiden laster merkbart raskere med mange artikler

## Out of scope
- Endring av artiklenes datamodell eller database-skjema
- Paginering (eksisterer allerede)
- Caching av artikkelinnhold

## Tasks
1. **Lag summary-projeksjon** — Opprett en `getArticlesSummary()`-funksjon i storage-laget som bruker `db.select({...})` med kun de nødvendige kolonnene (id, title, slug, status, excerpt, publishedAt, views, categoryId, featuredImage, author).
2. **Oppdater listevisnings-ruter** — Endre API-endepunkter for artikkellister til å bruke summary-projeksjonen i stedet for full data.
3. **Behold full data for enkeltruter** — Sørg for at redigerings- og enkeltartikkel-endepunkter fortsatt returnerer full data.

## Relevant files
- `server/storage/core.ts:60-130`
- `server/routes/content-categories.ts:120-170,338-354`
- `server/routes/content-articles.ts`
