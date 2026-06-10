# Kategori H — CDP MVP-1

## What & Why
Vi har segmenter, RFM, identity-graph og en kraftig utvidet Customer-Hub. MVP-1 formaliserer event-stream-laget og åpner for utgående audience-sync til Meta og Klaviyo. Dette er fundamentet G (personalisert søk) og B (audience-push til kanaler) bygger på.

## Done looks like
- En JS-SDK (`packages/cdp-sdk-js`) eksponerer `track`, `identify`, `page`, `group` med Segment-spec-kompatibel signatur og kan inkluderes i storefront via `<script>`.
- Events lander i `cdp_events` (månedlig partisjonert) og knyttes til en customer-profil via deterministisk identity resolution (e-post, telefon, device-id).
- Admin kan se siste 100 events for en kunde i Customer-Hub-tidslinjen.
- Et segment ("siste 30 dager > 1000 kr brukt") kan defineres i `/admin/innsikt/segmenter` og pushes til Meta Custom Audiences eller Klaviyo via "Eksporter"-knapp.
- En reverse-ETL-jobb kjører nattlig og holder begge audiences i synk (delta-push, ikke full).
- Audit-spor for alle audience-eksporter (hvem trigget, hvor mange profiler, status).

## Out of scope
- Probabilistisk identity (cookie-stitching uten e-post) — V1.
- Predictive scoring utover RFM (churn, LTV-modell) — V2.
- Drag-drop segment-builder med live count — V1.1.
- Personalization-API for runtime-bruk (entitlements + segments + predict) — V2.
- Reverse-ETL til Google Customer Match, TikTok, Mailchimp, Brevo — V1.1.

## Steps
1. **Event-stream-skjema** — `cdp_events` (partisjonert per måned), `cdp_source_keys`, `cdp_ingest_idempotency`, alle med `tenant_id`, append-only.
2. **Ingest-endepunkt** — `POST /api/public/v1/cdp/events` (krever A.BaaS-nøkkel) med batch-støtte og idempotency-key.
3. **JS-SDK** — `packages/cdp-sdk-js` med Segment-kompatibel API, queue+flush, retry, anonymousId-cookie.
4. **Identity resolution** — `resolveProfile(payload)` som matcher på e-post/telefon/device-id og merger til samme `customer_id`.
5. **Segment-eval** — `previewSegment(definition)` returnerer count + 50 sample-rows; eksisterende segment-tabell utvides med `last_evaluated_at` + `member_count`.
6. **Reverse-ETL-adapter** — `AudienceDestinationAdapter`-grensesnitt, implementer `meta-custom-audiences-adapter.ts` og `klaviyo-list-adapter.ts`.
7. **Sync-scheduler** — Nattlig delta-sync per audience-kobling, status-tracking i `cdp_realtime_sync_queue`, retry+backoff.
8. **Admin-UI** — `/admin/innsikt/eventstream` (live-feed), `/admin/innsikt/segmenter` (liste + editor + eksporter-knapp), `/admin/innsikt/destinasjoner` (audience-koblinger).

Bygger videre på eksisterende identity-graph + RFM. Customer-Hub-tidslinje (Task #2420/#2429) får en ny event-fane. Cache-invalidering via `CACHE_TRANSPORT=postgres-notify`.

## Relevant files
- `docs/utvidelser/H-cdp.md`
- `shared/schema/cdp.ts`
- `shared/schema/events.ts`
- `server/routes/customer-extras.ts`
- `client/src/pages/admin/CustomerHub.tsx`
