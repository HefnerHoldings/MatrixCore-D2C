# Studio render-kø — dedikert kø-side for ad creative team

## Mål
Bygg en ny side under Markedsføring → Studio som viser alle render-jobber slik at kreativ-teamet ser hvor lang køen er, hvilke jobber som feiler, og kan starte feilede jobber på nytt.

## Scope
Ny side `StudioRenderKo` på rute `/admin/marked/studio-ko` (legg til i `_routes.ts` under marked-hub).

### Layout
1. **Topp-KPI-kort**:
   - Aktive nå (queue.active-count)
   - Venter (queue.pending-count)
   - Fullført siste 24 t
   - Feilet siste 24 t (rødt hvis > 0)
2. **Filter-bar**: status (multi-select), mal-type (dropdown), kampanje (søk).
3. **Tabell**: jobb-id (siste 8 tegn), mal, format, status-chip, kampanje-link, opprettet, varighet (hvis ferdig).
4. **Rad-aksjoner**:
   - "Forhåndsvis" (åpner videoen i modal hvis `outputUrl` finnes).
   - "Start på nytt" (kun hvis status = `failed` eller `cancelled`).
   - "Avbryt" (kun hvis status = `pending` eller `processing`).
   - "Slett" (kun hvis status = `completed`, `failed` eller `cancelled`).
5. **Detalj-drawer**: åpnes ved klikk på rad. Viser hele `props`-objektet (formatert JSON), feilmelding ved feil, lenke til kampanje, opprettet-av-bruker.
6. **Auto-refresh**: poll `render-queue` og `render-jobs` hvert 5. sekund så lenge det finnes `pending` eller `processing`. Stopp polling når alt er ferdig.

## Hooks
- `useRenderQueue()` (status-counts)
- `useRenderJobs({ status, template, campaignId, limit })`
- `useRetryRenderJob`, `useCancelRenderJob`, `useDeleteRenderJob`

Alle muterende hooks invaliderer `["/api/admin/studio/render-jobs"]` og `["/api/admin/studio/render-queue"]` og `["/api/admin/sidebar-counts"]`.

### Sidebar-badge
Legg til badge-id `studio-renderkø` i `SIDEBAR_LIVE_BADGE_IDS` som viser antall `pending + processing`. Trenger felt `studioRenderActive` i `/api/admin/sidebar-counts`-responsen.

## Akseptanse
- Side viser alle jobber fra `video_render_jobs`.
- Filter på status oppdaterer listen.
- Retry på feilet jobb gir ny aktiv jobb (synlig som `pending`).
- Cancel på `processing` flytter jobben til `cancelled` innen 10 sek.
- Sidebar-badge viser ekte antall ventende/aktive.

## Avhenger av
- drift-render-ko-01-backend-utvidelser

## Filer som berøres
- `client/src/pages/admin/_shell/StudioRenderKo.tsx` (ny)
- `client/src/pages/admin/_routes.ts`
- `client/src/pages/admin/_shell/_shell.tsx` (nav)
- `client/src/hooks/useAdminApi.ts`
- `server/routes/admin-modules.ts` (sidebar-counts utvidet med `studioRenderActive`)
