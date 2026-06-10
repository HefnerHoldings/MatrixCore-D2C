# Funksjons-bryter 2.0: enhetlig system for storefront, admin-hubs og admin-sider

## Mål
Utvid eksisterende `front_feature_flags` til ett enhetlig bryter-system som dekker storefront, admin-hubs og admin-sider, med rullende utrulling, test-modus, ferdige profiler ("presets"), og "krever oppsett"-grade.

## Bakgrunn
Vi har allerede `STOREFRONT_FEATURE_CATALOG` (15 nøkler), `front_feature_flags`-tabellen, audit-historikk og `FunksjonerPerFront.tsx`. Vi mangler:
- Bryter for admin-hubs og enkelt-sider (179 sider er for mye for en ikke-teknisk eier).
- `mode=rollout` (5 % av besøkende, kun mobil osv.) og `mode=test` (kun for navngitt bruker).
- Ferdige presets ("Ditt Produkt standard", "B2B-faktura", "Single-product brand", "Vedlikehold").
- "Krever oppsett"-grade som hindrer at lojalitet skrus på uten konfigurert program.
- Auto-skjuling av venstremeny-elementer som er av.

## Schema
- Ny tabell `feature_toggles` (eller utvidelse av `front_feature_flags` med nye kolonner):
  - `scope` enum: `platform | front | admin_module | admin_page`
  - `target_id` (front-id, hub-id, eller side-id avhengig av scope)
  - `key` text
  - `mode` enum: `on | off | rollout | test`
  - `rollout_percent` int (0-100)
  - `target_segments` text[] (`mobile`, `subscriber`, `returning`, ...)
  - `test_user_ids` text[] / `test_customer_ids` text[]
  - `requires_setup_keys` text[]
  - `disabled_message` text
  - `updated_by`, `updated_at`
- Audit-strøm: utvid `front_feature_flag_events` med `mode`-felter (eller ny tabell `feature_toggle_events`).

## Kataloger
- Behold `STOREFRONT_FEATURE_CATALOG` som er.
- Ny `ADMIN_MODULE_CATALOG` — én oppføring per hub (`hub:lojalitet`, `hub:matrix-core`, `hub:partner`, ...). Default `on` for superadmin.
- Ny `ADMIN_PAGE_CATALOG` — tunge / ikke-alle-trenger-sider (`page:bestilling-prognose`, `page:mcp-klienter`, `page:ai-copilot`, `page:checkout-migrasjon`, `page:designer`, ...). Default `off` for vanlige brukere, `on` for superadmin.

## Server
- Utvid `requireFrontFeature` (server/middleware/storefront-feature.ts) til å håndtere `mode=rollout` (deterministisk hash på besøkende-id mod 100 < percent) og `mode=test` (sjekk session-bruker mot test_user_ids).
- Ny middleware `requireAdminFeature(featureKey)` for admin-routes.
- Ny helper `useFeatureMode(key)` for klient.

## Klient (admin)
- Omdøp / utvid `FunksjonerPerFront.tsx` → `Funksjoner.tsx` med tre faner:
  - **Storefront** (eksisterende 15 brytere).
  - **Admin** (Hubs + Sider; samme bulk-/audit-mønster).
  - **Profiler** (presets med ett-trykks anvendelse, atomisk batch-skriving).
- Ny meny-filter i `_shell.tsx` som skjuler hub/side-elementer som er av for innlogget bruker.
- "Krever oppsett"-warning i UI når en bryter kan slås på men `requires_setup_keys` ikke er oppfylt.

## Presets (initiell liste)
1. **Ditt Produkt standard** — abo + lojalitet + faktura-flyt + cookie + tracking.
2. **Ren engangs-DTC** — uten abo, uten lojalitet, kun express checkout.
3. **B2B-faktura** — kun faktura, uten Vipps Express, uten exit-intent.
4. **Pilot/test-merke** — alt på men i `mode=test` mot superadmin.
5. **Vedlikeholds-modus** — alt utenom drift+økonomi midlertidig av.

## Acceptance
- `feature_toggles`-tabell + migrasjon, eller utvidelse av `front_feature_flags` (avhengig av hva som er enklest å migrere).
- Endepunkter: `GET/PUT /api/admin/feature-toggles`, `POST /api/admin/feature-toggles/apply-preset`, `GET /api/admin/feature-toggles/audit/:key`.
- Klient-side filter på venstremeny basert på admin-modul/-side-bryterne.
- 5 presets implementert + UI for å anvende dem.
- 12+ server-tester (rollout-prosent-deterministikk, test-modus, preset-batch, audit, "krever oppsett"-blokkering, per-front-tilgang).
- Bakoverkompatibilitet: eksisterende `front_feature_flags`-rader migreres uten manuelt arbeid; eksisterende `requireFrontFeature`-bruk forblir uendret semantisk.

## Out of scope
- Faktisk innebygd A/B-platform med statistisk signifikans (Tier 3, eget arbeid).
- White-label admin (Tier 3).

## Filer som røres
- `shared/schema/fronts.ts` (utvidelse) eller `shared/schema/feature-toggles.ts` (NY)
- `server/middleware/storefront-feature.ts` (utvidet)
- `server/middleware/admin-feature.ts` (NY)
- `server/routes/feature-toggles-admin.ts` (NY)
- `client/src/pages/admin/_shell/Funksjoner.tsx` (omdøp + utvidet)
- `client/src/pages/admin/_shell/_shell.tsx` (meny-filter)
- `shared/feature-catalogs/admin-modules.ts` (NY)
- `shared/feature-catalogs/admin-pages.ts` (NY)
- `shared/feature-catalogs/presets.ts` (NY)
