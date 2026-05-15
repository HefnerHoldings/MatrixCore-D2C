# H. Customer Data Platform (CDP)

## Status pr. mai 2026

**Levert:**
- Identity-graph + RFM/segmenter (eksisterende, urørt).
- **Customer-Hub utvidet kraftig** i mai 2026:
  - Sammenslåing av duplikat-kunder med to-stegs bekreftelse + Vitest-lås (#2386, #2421)
  - Notater med edit-locks og "endret av X"-konflikt-banner (#2419)
  - Inline-tidslinje-kommentarer med trådede svar + @-mention-varsler via `admin_notifications` (#2420)
  - Edit-locks + konflikt-banner også for tidslinje-kommentarer (#2429)
  - IDOR-vern: forfatter/superadmin krav på PATCH/DELETE av kommentar
  - "Redigert av X"-pille på kommentarer
- Kunde-aktivitetslog + tidslinje (eksisterende, utvidet).

**Gjenstår:**
- H1 Probabilistisk identity resolution (kun deterministisk merge i dag)
- H2 Formell event-stream med Track/Identify/Page/Group + JS-SDK + schema-registry
- H3 Predictive scoring utover RFM (churn, CLV, neste kjøp, beste kanal/tid)
- H4 Reverse-ETL utgående til Meta Custom Audiences, Google Customer Match, TikTok Custom Audiences, Klaviyo, Mailchimp, Brevo
- H5 Drag-drop segment-builder med live count
- H6 Personalization-API (entitlements + segments + predict)
- Event-explorer + replay til staging

## Mål + verdi
Vi har segmenter, RFM, identity-graph og noen prediksjoner i dag — men det er spredt. En formalisert CDP samler alt: én identitet på tvers av kanaler, alle hendelser i én strøm, predictive scoring som API, og toveis sync med marketing-verktøy. Dette er fundamentet for personalisering, retargeting og smartere automasjon.

## Funksjoner

### H1. Identity resolution på tvers av kilder
- Sammenslåing av identiteter fra: e-post, telefon, hashed-pii, device-id, cookie, login-id, sosial-id, ordre-id.
- Probabilistisk + deterministisk merging.
- Konflikt-håndtering (samme device, to e-poster → behandles som husholdning eller separat?).
- Manuell merge/split i admin.
- Unified Customer Profile API.

### H2. Event-stream-bibliotek
- Standardisert event-format (Segment-spec-inspirert):
  - `Identify` (oppdater profil)
  - `Track` (handling: page_viewed, product_added, order_placed, video_watched, ...)
  - `Page` / `Screen` (sidevisning)
  - `Group` (knytt til konto/business)
- Innsamlings-SDK for nettleser, mobil, server-side.
- Real-time + batch ingest.
- Event-replay for debugging.
- Schema-registry: hver event-type har Zod-schema som valideres.

### H3. Predictive scoring
Utvider eksisterende RFM med:
- **Churn-sannsynlighet** (sannsynlighet for å forsvinne neste 30 dager)
- **CLV-prediksjon** (forventet livstidsverdi neste 12 mnd)
- **Neste kjøp** (hvilket produkt + når)
- **Best kanal-respons** (e-post vs SMS vs push)
- **Best send-tidspunkt** (per kunde)
- Modeller trent på tenant-data (TensorFlow.js har, kan utvides med Python-jobs ved behov).

### H4. Audience-eksport (Reverse ETL)
- Push segmenter til:
  - **Meta Custom Audiences** (har CAPI inn — utvid utgående)
  - **Google Ads Customer Match**
  - **TikTok Custom Audiences**
  - **Klaviyo lists** + **Mailchimp** + **Brevo**
  - **Egne webhooks**
- Sync-frekvens: real-time, hver time, daglig.
- Audit på hva som er sendt + når.
- Suppression-listene (ikke send til personer som har sagt opp).

### H5. Audience-builder
- Drag-drop UI for å definere segmenter:
  - Filter på events ("har handlet > 3 ganger siste 90 dager")
  - Filter på properties ("by = Oslo")
  - Filter på predictions ("churn-score > 0.7")
  - Boolean kombinasjoner (AND/OR/NOT)
- Live count ved konfigurasjon.
- Lagre + dele segmenter på tvers av modulene (marketing, ads, anbefalinger).

### H6. Personalization-API
- Endpoint: `GET /api/v1/customers/:id/recommendations` (overlap med G)
- Endpoint: `GET /api/v1/customers/:id/segments` (returnerer aktive segmenter)
- Endpoint: `POST /api/v1/customers/:id/predict?model=churn`
- Brukes av storefronts for personalisering, av marketing-flows for forgrening.

## Verktøy + tredjeparts-tjenester
- **PostHog** eller **Snowplow** kan brukes som collection-laget hvis vi ikke vil bygge selv. Anbefales: bygg selv lett SDK, lagre i egen Postgres + ClickHouse for queries ved skala.
- **ClickHouse** eller **DuckDB+Parquet** for event-storage på sikt (Postgres-event-tabell holder MVP).
- **TensorFlow.js** (har) for in-process scoring. Vurder Python-microservice for tunge modeller.
- **Meta Marketing API** for Custom Audiences (utgående).
- **Google Ads API** for Customer Match.
- **TikTok Marketing API** for Custom Audiences.
- **`xxhash-wasm`** for deterministisk identifisering på tvers av enheter.
- **`bcrypt`** + SHA-256 for hash-PII (e-post + telefon før de sendes til Meta/Google).

## Backend vi setter opp selv
- `server/services/cdp/` — kjerne:
  - `ingest.ts` — event-mottakelse + validering
  - `identity-resolver.ts` — merge/split av profiler
  - `profile-store.ts` — Unified Customer Profile
  - `segments.ts` — segment-definisjoner + cron-bygging
  - `predictions.ts` — modell-runner + cache
  - `reverse-etl.ts` — sync-orkestrering pr destinasjon
- `server/services/cdp/destinations/` — én adapter pr destinasjon (`meta-audiences.ts`, `google-customer-match.ts`, ...)
- `server/scheduler/cdp-jobs.ts`:
  - Hver time: re-segment for "live count"
  - Daglig: kjør predictive models, lagre scores
  - Hver natt: full reverse-ETL-sync til alle destinasjoner

## Datamodell-skisse

```ts
// shared/schema/cdp.ts
unified_profiles (id, tenant_id, primary_email, primary_phone, traits_jsonb, computed_attributes_jsonb, first_seen_at, last_seen_at, version)
identity_links (id, profile_id, identifier_type, identifier_value, confidence, linked_at)  -- e-post, telefon, device-id, cookie, login-id, ...
identity_merge_log (id, surviving_profile_id, merged_profile_id, reason, merged_at, merged_by_user_id)

events (id, tenant_id, profile_id, anonymous_id, event_type, properties_jsonb, context_jsonb, occurred_at, received_at)
-- partisjonert pr måned, med retention-policy

event_schemas (event_type, tenant_id, schema_jsonb, version, status)

segments (id, tenant_id, name, definition_jsonb, member_count, last_built_at, status)
segment_memberships (segment_id, profile_id, added_at)  -- materialized

predictions (id, profile_id, model, score, computed_at, feature_snapshot_jsonb)

cdp_destinations (id, tenant_id, type, name, credentials_secret_ref, settings_jsonb, status)
cdp_destination_syncs (id, destination_id, segment_id, sync_mode, last_run_at, members_sent, errors_jsonb)
```

## Public API-endepunkter
- `POST /api/v1/cdp/track` — send event (krever tenant-API-nøkkel ELLER public source-key)
- `POST /api/v1/cdp/identify` — oppdater profil
- `GET /api/v1/cdp/profiles/:id` — Unified Profile
- `POST /api/v1/cdp/profiles/merge` — manuell merge
- `GET /api/v1/cdp/segments`
- `POST /api/v1/cdp/segments` — opprett
- `GET /api/v1/cdp/segments/:id/members`
- `POST /api/v1/cdp/destinations`
- `POST /api/v1/cdp/destinations/:id/sync` — manuell trigger

## UI-overflater i admin
- **CDP-hub** (under `/admin/innsikt/kunder`, utvidet):
  - Profil-søk (e-post, telefon, navn)
  - Profil-detaljer: timeline, traits, predictions, segmenter
  - Manual-merge-tool
- **Segmenter** (under `/admin/innsikt/segmenter`):
  - Drag-drop-builder
  - Live count + topp-traits i segmentet
  - Brukt av (hvilke flows, ads, anbefalinger)
- **Destinasjoner** (under `/admin/innsikt/destinasjoner`):
  - Koblede destinasjoner med sync-status
  - Manuell sync-trigger
  - Sync-historikk + feilmeldinger
- **Predictions** (under `/admin/innsikt/prediksjoner`):
  - Modell-overvåking (accuracy, drift)
  - Trening-jobber (manuell + planlagte)
- **Event-explorer** (utvikler-verktøy):
  - Live event-stream
  - Filter + søk
  - Replay til staging

## Avhengigheter
- **A. BaaS** — CDP eksponeres som intern + extern API.
- Eksisterende identity-graph + RFM + customer-tabeller migreres inn.
- Kan også konsumere events fra **G. Søk** (search-events) og **F. Membership** (content-progress).

## Milepæler

| Steg | Innhold | Estimat |
|---|---|---|
| **MVP-1** | Event-ingest API + Postgres-storage + JS-SDK | 2 uker |
| **MVP-2** | Identity-resolver (deterministisk merge på e-post/telefon) | 1.5 uker |
| **V1** | Unified Profile API + admin-detaljer | 2 uker |
| **V1.1** | Segment-builder med live count | 2 uker |
| **V2** | Reverse ETL: Meta + Google Customer Match destinasjoner | 2 uker |
| **V2.1** | Klaviyo + Mailchimp + Brevo destinasjoner | 1.5 uker |
| **V3** | Predictive scoring (churn + CLV + neste kjøp) | 3 uker |
| **V3.1** | A/B-testbar best-tidspunkt + best-kanal | 2 uker |

## Risiko + åpne valg
1. **Storage-strategi ved skala** — Postgres holder til ~100M events, deretter trenger vi ClickHouse eller BigQuery. Designer schemaen så migrering er mulig.
2. **Probabilistisk merging** — falske positiver kan slå sammen feil profiler. Default = bare deterministisk merge. Probabilistisk er opt-in pr tenant.
3. **GDPR + sletting** — DSR-flow må slette profil + alle events + suppression-liste-eksport. Tett kobling til Tier 1-prioriteringer (GDPR DSR).
4. **Hash-PII for ad-platforms** — Meta/Google krever SHA-256 av e-post. Vi må aldri lagre rådata vi ikke skal ha.
5. **Bygge SDK selv vs Segment-kompatibel** — å være Segment-spec-kompatibel betyr at eksisterende Segment-SDKer fungerer. Anbefalt for adoption.
