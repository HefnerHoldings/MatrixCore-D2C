# E-post-utboks — sanntidskø, retry og leveringsstatistikk

## Mål
`communication_log` finnes som arkiv (vist i `KommunikasjonsloggTab.tsx`), men det er ingen operasjonell utboks som skiller mellom **i kø**, **sendt**, **bouncet**, **mislykket**. Driftsansvarlig kan ikke se om en faktura-e-post sitter fast eller om en bekreftelse aldri ble sendt.

## Scope

### Schema-utvidelse
- Utvid `communication_log.status`-enum med `queued` og `bouncing`.
- Legg til kolonne `next_retry_at` (timestamp, nullable) for retry-scheduling.
- Legg til kolonne `retry_count` (int, default 0).
- Indeks på `(channel, status, created_at)` for utboks-spørringer.

### Backend
1. **Webhook-mottak fra Resend** (`server/routes/webhooks-resend.ts` finnes — utvide):
   - Behandle `email.bounced` og `email.delivery_delayed` events.
   - Oppdater `communication_log` med ny status (`bouncing` / `failed`).
2. **Retry-endepunkt**: `POST /api/admin/communication-log/:id/retry`
   - Henter rad, bygger ny e-post med samme payload, sender via `emailService`.
   - Inkrementerer `retry_count`, oppdaterer status.
3. **Outbox-stats**: `GET /api/admin/email-outbox/stats?window=24h`
   - Returnerer: queued, sent, bounced, failed, snitt-leveringstid (sent − created), bounce rate.
4. **Bulk-retry**: `POST /api/admin/email-outbox/bulk-retry?status=failed&olderThan=...`

### UI
Ny side `EpostOutbox` under Markedsføring-hub (rute: `/admin/marked/utboks`).

1. **KPI-rad**: Queued | Sendt 24t | Bouncet 24t | Mislykket 24t | Snitt leveringstid | Bounce rate.
2. **Filter-bar**: status (multi-select), kanal (e-post/sms), søk i mottaker, dato-fra/til.
3. **Tabell**: tidspunkt, mottaker, emne, status-chip, retry-count, applikasjons-område.
4. **Rad-aksjoner**: "Detaljer" (eksisterende drawer), "Send på nytt" (kun for `failed`/`bouncing`).
5. **Bulk-retry-knapp**: synlig når flere rader er valgt.
6. **Sidebar-badge**: antall `failed` siste 24t (rødt).

## Akseptanse
- Bouncet e-post fra Resend-webhook oppdaterer status.
- Manuell retry på en mislykket e-post sender på nytt og logger ny status.
- KPI-tall stemmer med direkte SQL-spørring.
- Sidebar-badge viser ekte tall.

## Filer som berøres
- `shared/schema/system.ts` eller `shared/schema/communication.ts`
- `server/routes/communication-log.ts`
- `server/routes/webhooks-resend.ts`
- `server/routes/admin-modules.ts` (sidebar-counts utvidet)
- `client/src/pages/admin/_shell/EpostOutbox.tsx` (ny)
- `client/src/pages/admin/_routes.ts`
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/hooks/useAdminApi.ts`
