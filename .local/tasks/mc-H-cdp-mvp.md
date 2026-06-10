# CDP MVP

## What & Why
Formaliserer kunde-laget: én identitet på tvers av kanaler, alle hendelser i én strøm, segment-builder. Utgangspunkt for personalisering, retargeting og smartere automasjon. MVP dekker H1, H2 og H5 (identity + events + segments). Reverse ETL og predictive scoring kommer i V2.

## Done looks like
- Event-ingest-API mottar `track`/`identify`/`page`-events fra storefronts og lagrer i Postgres
- JS-SDK for storefronts (inkluderer i runtime-config-bundle) sender events automatisk
- Identity-resolver merger profiler basert på e-post/telefon (deterministisk) med audit-logg
- Unified Customer Profile API returnerer alle traits + timeline + segmenter pr kunde
- Admin har segment-builder med filter på events + properties + boolean-kombinasjoner og live count
- Segmenter er gjenbrukbare på tvers av marketing-flows, ads og anbefalinger

## Out of scope
- Reverse ETL til Meta/Google/Klaviyo (V2)
- Predictive scoring (churn/CLV/neste kjøp) (V2)
- ClickHouse-migrasjon (Postgres holder MVP-volum)
- Probabilistisk identity-merging (kun deterministisk i MVP)

## Steps
1. **Schema + ingest-API** — Opprett `unified_profiles`, `identity_links`, `identity_merge_log`, `events` (partisjonert pr måned), `event_schemas`, `segments`, `segment_memberships`. POST /api/v1/cdp/track + /identify-endepunkter med Zod-validering.
2. **JS-SDK + auto-instrumentering** — Lett SDK i `packages/storefront-sdk/` (Segment-spec-kompatibel). Auto-track page_viewed, product_viewed, add_to_cart, order_placed via storefront-runtime-bridge.
3. **Identity-resolver + manuell merge** — Deterministisk merge på e-post/telefon. Admin-UI for profil-søk, profil-detaljer (timeline + traits + segmenter) og manuell merge/split med audit.
4. **Segment-builder** — Drag-drop UI med filter (events, properties, boolean). Live count via async query. Lagre + dele segmenter på tvers av modulene. Materialiser `segment_memberships` med cron.
5. **Migrer eksisterende data** — Backfill `unified_profiles` fra `customers`. Lim eksisterende segmenter, RFM-scores og identity-graph inn i CDP-modellen.

## Relevant files
- `docs/utvidelser/H-cdp.md`
- `packages/storefront-sdk/`
- `server/services/`
- `shared/schema/`
- `client/src/pages/admin/`
