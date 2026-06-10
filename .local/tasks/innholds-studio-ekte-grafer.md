# Innholds-Studio — erstatt mock-grafer med ekte data

## Mål
`InnholdsStudio.tsx` viser fortsatt fire mock-elementer:
- Linje-graf "Generering-volum" (`generertSer`/`mnd`)
- Donut "Innholds-typer" (hardkodet liste)
- Søyle-graf "Publisert denne uka" (`publBars`)
- Liste "Topp-presterende innhold" (statisk array)

KPI-tellerne i toppen av siden er allerede ekte. Det er bare visualiseringene under som mangler.

## Scope

### Backend (nye endepunkter)
1. `GET /api/admin/content/analytics/volume?months=12`
   - Returnerer: `[{ month: 'YYYY-MM', generated: int, published: int }]`
   - Hentes fra `articles` (created_at, published_at) gruppert per måned.
2. `GET /api/admin/content/analytics/types`
   - Returnerer: `[{ type: string, count: int, label: string }]`
   - Hentes fra `articles.type` (eller tilsvarende kategorisering).
3. `GET /api/admin/content/analytics/published-this-week`
   - Returnerer: `[{ day: 'mon'|'tue'|..., count: int }]`
   - Hentes fra `articles.published_at WHERE published_at > now() - 7 days`.
4. `GET /api/admin/content/analytics/top-performers?limit=5`
   - Returnerer: `[{ articleId, title, slug, views7d, ctr7d, conversions7d }]`
   - Joinet på `page_views` / `conversions` for siste 7 dager.

### Hooks
- `useContentVolume`, `useContentTypes`, `useContentPublishedThisWeek`, `useContentTopPerformers`.

### UI-endringer
- Erstatt `generertSer`/`mnd` med data fra `useContentVolume`.
- Erstatt donut-listen med data fra `useContentTypes`.
- Erstatt `publBars` med data fra `useContentPublishedThisWeek`.
- Erstatt topp-presterende-listen med data fra `useContentTopPerformers`.
- Tom-tilstand: vis "Ingen data ennå — publiser første artikkel" når en graf returnerer tomt.

## Akseptanse
- Alle fire visualiseringer henter ekte data og oppdateres når nye artikler publiseres.
- Toppliste klikkbar — fører til artikkel-editor.
- Tom-tilstand vises korrekt på en database uten artikler.

## Filer som berøres
- `server/routes/admin-content.ts` (eller `server/routes/admin-modules.ts`)
- `server/storage/content.ts` (nye query-funksjoner)
- `client/src/pages/admin/_shell/InnholdsStudio.tsx`
- `client/src/hooks/useAdminApi.ts`
