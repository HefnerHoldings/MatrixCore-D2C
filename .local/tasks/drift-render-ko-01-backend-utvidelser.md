# Studio render-kø — backend-utvidelser for retry og sletting

## Mål
Endepunktene `render-queue` og `render-jobs` finnes, men det er ingen måte å starte en feilet jobb på nytt eller slette en jobb fra historikken. Dette må komme på plass før vi bygger UI.

## Scope
1. **Retry-endepunkt**: `POST /api/admin/studio/render-jobs/:id/retry`
   - Henter `props` og `template/format/durationSec` fra `video_render_jobs`-raden.
   - Setter inn ny rad med kopi av props + status=`pending`, og legger på in-memory-køen.
   - Returnerer ny `jobId`.
2. **Slett-endepunkt**: `DELETE /api/admin/studio/render-jobs/:id`
   - Sletter raden fra `video_render_jobs`.
   - Hvis `outputUrl` peker til Object Storage: slett objektet også (skal være best-effort, ikke blokkere).
   - Hvis jobben er aktiv (`processing`): nekt med 409 og melding "Avbryt aktiv jobb først".
3. **Avbryt-endepunkt**: `POST /api/admin/studio/render-jobs/:id/cancel`
   - Markerer rad som `cancelled` i database; in-memory-arbeideren sjekker dette flagget mellom hver render-fase og avbryter.
4. **Filter-utvidelse på `GET /render-jobs`**: query-parametere `status`, `template`, `campaignId`, `limit`, `offset`.
5. **Bulk-cleanup**: `DELETE /api/admin/studio/render-jobs?olderThan=<iso>&status=completed` — sletter rader i bulk.

## Akseptanse
- Retry på en feilet jobb gir ny aktiv jobb med samme props.
- Slette en `processing`-jobb returnerer 409.
- Cancel på `processing`-jobb stopper aktiv render innen rimelig tid (≤10 sek).
- Bulk-cleanup fjerner ≥10 rader i én operasjon.

## Filer som berøres
- `server/routes/studio.ts`
- `server/video/render-queue.ts` (cancel-flagg)
- `shared/schema/marketing.ts` (legg til `cancelled` i status-enum hvis ikke alt finnes)

## Avhenger av
- Ingen
