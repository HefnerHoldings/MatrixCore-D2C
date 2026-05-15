# MatrixCORE

MatrixCORE er en multi-tenant e-handels- og innholdsplattform. Plattformen drifter Hefner Holdings sine egne sider (Royal Tan, Vita Pura, fremtidige selskaper) og skal også kunne tilbys som SaaS til eksterne kunder. Hierarki: **Tenant → Organization → Brand → Front (side)**. Royal Tan og Vita Pura er bare to fronter blant mange — ingen av dem er hjertet i systemet.

Se `docs/multi-tenant-arkitektur.md` for full arkitektur, datadeling, tilgangsmodell og SaaS-leveransen. Plattform-superadmin: `andre@hefnerholdings.com`.

## Run & Operate

- **Dev-server**: `npm run dev`
- **Build**: `npm run build`
- **Typecheck**: `npm run typecheck` (`tsc -b` mot prosjekt-referanser; warm-cache < 30 s, kald første-build 2–3 min). `npm run check` = typecheck + lints (null-safe-mockups, admin-i18n, no-format-nok).
- **Database push**: `npm run db:push -- --force` (eller `scripts/db-push-noninteractive.sh` for automasjon).
- **Test-suite**: `bash scripts/run-tests.sh` (server + storefront).

### Environment variables

- **Core**: `POSTGRES_URL`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `REPLIT_CONNECTORS_HOSTNAME`
- **WooCommerce (fallback — primær config i `sites`-tabellen)**: `WOOCOMMERCE_URL`, `WOOCOMMERCE_CONSUMER_KEY`, `WOOCOMMERCE_CONSUMER_SECRET`
- **Storefront**: `STOREFRONT_PUBLIC_URL`, `STOREFRONT_ADMIN_BASE_URL`, `STOREFRONT_BOOTSTRAP_ADMIN_URL`, `STOREFRONT_DEPLOY_ALLOW_INSECURE`
- **Kommunikasjon**: `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `TWILIO_STATUS_CALLBACK_URL`
- **Push**: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
- **Frakt — PostNord/Bring**: `POSTNORD_API_KEY`, `POSTNORD_API_BASE_URL`, `POSTNORD_SERVICE_CODE`, `POSTNORD_SANDBOX`, `BRING_API_UID`, `BRING_API_KEY`, `BRING_CUSTOMER_NUMBER`, `BRING_API_BASE_URL`, `BRING_PRODUCT_CODE`, `BRING_SANDBOX`
- **Regnskap — Tripletex (fallback — primær config i `accounting_connectors.config`)**: `TRIPLETEX_CONSUMER_TOKEN`, `TRIPLETEX_EMPLOYEE_TOKEN`
- **Avsender**: `SHIPPING_FROM_NAME`, `SHIPPING_FROM_STREET`, `SHIPPING_FROM_ZIP`, `SHIPPING_FROM_CITY`, `SHIPPING_FROM_COUNTRY`, `SHIPPING_FROM_EMAIL`, `SHIPPING_FROM_PHONE`, `SHIPPING_DEFAULT_CARRIER`, `SHIPPING_DEFAULT_WEIGHT_GRAMS`
- **Admin**: `ADMIN_USERNAME`, `ADMIN_EMAIL`
- **TikTok Ads**: `TIKTOK_ACCESS_TOKEN`, `TIKTOK_ADVERTISER_ID`, `TIKTOK_APP_ID`, `TIKTOK_SECRET` (fallback — primær config i `ad_platform_connections`-raden med `platform = 'tiktok'`)

## Stack

- **Frontend**: React 19, TypeScript, Vite 7, Tailwind v4, shadcn/ui, TanStack React Query, wouter
- **Backend**: Node.js, Express, TypeScript
- **Database**: PostgreSQL, Drizzle ORM
- **AI/ML**: Anthropic Claude, OpenAI GPT-4o, TensorFlow.js, ml-kmeans
- **Media**: Sharp, Remotion, fluent-ffmpeg
- **Annet**: Puppeteer, geoip-lite, ua-parser-js

## Where things live

- `client/` — admin, kundeportal, public status
- `server/` — backend, routes, services, scheduler
- `shared/` — typer, Zod-schemas, Drizzle ORM-schemas (`shared/schema/` er sannhetskilden)
- `shared/contracts/storefront-v1.ts` — storefront-API-kontrakt
- `client/src/index.css` — global luksus-tema (admin scopet via `.admin-nerve-scope`)
- `client/src/pages/admin/_shell/` — NerveShell admin-UI
- `artifacts/mockup-sandbox/` — eksterne mockups
- `artifacts/storefront-template/`, `artifacts/storefront-royal-tan/` — storefront
- `packages/storefront-sdk/` — intern SDK
- `migrations/` — DB-migrasjoner
- `server/scheduler/` — bakgrunnsjobber
- `server/email-templates-defaults.ts`, `server/sms-templates-defaults.ts` — meldings-maler
- `server/services/ai-prompts-store.ts` — AI-prompts
- `docs/architecture/` — arkitektur-beslutninger
- `shared/schema/multi-tenant.ts` — Tenant/Org/Brand-hierarki + sharing-policy + cross-org-grants/log
- `server/services/multi-tenant-bootstrap.ts` — idempotent oppsett av Hefner Holdings tenant + Vita Pura AS org + brands
- `server/services/multi-tenant-columns.ts` — kolonne-ensure som MÅ kjøre før ensureDefaultFront
- `server/middleware/tenant-scope.ts` — `req.tenantContext` (tenant/org/brand/roller/cross-org)
- `server/routes/admin-multi-tenant.ts` — admin-API for orgs/brands/sortiment/policy/grants

## Architecture decisions

- **Multi-Front**: Flere kunde-frontstores (Royal Tan, Vita Pura) deler ett admin-backend, delt kunde-graf og cross-front svindel-deteksjon.
- **Decoupled Storefront**: Royal Tan-storefront er en separat Vite-app, bygget og deployet uavhengig, med kommunikasjon via `/api/storefront/v1`.
- **AI-First**: Dyp Claude/GPT-4o-integrasjon på tvers av innhold, annonser, kundestøtte (Orb AI) og analytics, med fall-back-mekanismer.
- **Sequential Checkout Pipeline**: Bot-beskyttelse → Zod-validering → identitet-graph-scoring → svindel-deteksjon → SMS-verifisering → kreditt-policy → tracking-firewall.
- **Shared Cache Abstraction**: Pluggbar transport (Postgres LISTEN/NOTIFY) for cross-process cache-invalidering og horisontal skalering.

## Product

- **E-handel**: Single-product abonnement, automatisk ordre-prosessering, CLV/RFM-analyse, abandoned-cart recovery.
- **AI Creative Suite**: Innholds-/annonse-/brandbook-generering og kreativ-intelligens-motorer.
- **Admin (MatrixCORE)**: Sales, marketing, content automation (Autopilot), kreativ intelligens, analytics. Orb AI-assistent.
- **Kunde-hub**: 360°-profiler med ordre-historikk, sporings-tidslinje, kommunikasjons-logg, AI-anbefalinger.
- **Marketing automation**: Visuell flow-bygger (iPaaS), triggers/actions/conditions/splits/transformations, cross-channel (e-post/SMS/push).
- **Betaling**: Adapter-mønster for flere PSPs (Stripe, Vipps, Klarna) med idempotente webhooks.
- **Kunde-selvbetjening (`/min-side`)**: Abonnement-styring, ordre-historikk, returer, profilendringer.
- **Tilfredshets-undersøkelser**: Visuell bygger med AI, sentiment-analyse, UGC-godkjenning med gavekort, A/B-testing.
- **Ads partners**: Admin-styring + ekstern partner-portal.
- **Innholds-pipeline (Autopilot)**: Automatisk innholds-generering fra keyword-research til publisering, SEO-scoring, intern-lenking.
- **Reviews**: Produkt + video, admin-håndtering.
- **Lager**: Multi-warehouse, bundles, innkjøps-ordrer, bulk pris-import, audit-logger.
- **Fakturering & regnskap**: Sekvensielle faktura-numre, KID, PDF, 3PL (PostNord/Bring), NS 4102, automatisk betaling-matching.
- **Marketing orchestration**: Drag-and-drop flow-bygger, push, cross-channel sending, kampanje-publisering til Meta/Google/TikTok.

## User preferences

- **Språk**: Enkel, hverdags-norsk
- **Kommunikasjon**: Ingen emojis i meldinger til bruker

## Gotchas (aktive konvensjoner)

For task-spesifikke historiske notater, se `docs/architecture/gotchas-archive.md`.

### Database & schema

- **Skjema-endringer**: `npm run db:push -- --force` er kanonisk. Sørg for at endringen er reflektert i Drizzle-schemafiler først. Unngå manuell `psql`.
- **Drizzle DDL-grenser**: Kolonne-renames og kompliserte endringer kan blokkere `db:push` — fall tilbake på direkte `ALTER TABLE`. **`orders` har ingen `updatedAt`** — ikke inkluder den i update-operasjoner.
- **Destruktiv-drift-guard (Task #2381)** *(kritisk)*: `db-push-filter.py` returnerer exit-kode `3` når drizzle-kit har applisert `DROP TABLE`/`DROP COLUMN`/`DROP INDEX`/`DROP CONSTRAINT`. `--force` auto-aksepterer alle data-loss-prompter, så uten guarden kunne ensure-only-tabeller (`driftsko_alert_*`, `survey_reply_idempotency`) eller ensure-only-kolonner (`source_platform/source_id/source_front_id`, `search_analytics_events`-utvidelser) bli droppet stille og recreated først ved neste server-boot. **Fix**: legg objektet til i `shared/schema/`-skjemaet. **Bevisst drop**: `ALLOW_DESTRUCTIVE_DB_PUSH=1 npm run db:push -- --force`. CI-bruk: `npm run db:check-drift` (samme wrapper, propagerer exit 3).
- **Ensure-only-objekter MÅ ligge i Drizzle**: Hvis et `CREATE TABLE IF NOT EXISTS`/`ADD COLUMN IF NOT EXISTS` i en `ensure*`-funksjon mangler tilsvarende Drizzle-definisjon, vil `db:push` droppe det hver gang. Ensure-tabeller som nå ER i skjemaet: `driftsko_alert_dispatches`/`_snoozes`/`_snooze_history` (`shared/schema/drift-konsoll.ts`), `survey_reply_idempotency` (`shared/schema/surveys.ts`). Source-import-kolonner (`source_platform`, `source_id`, `source_front_id` + per-front unique-indeks) ligger nå på `customers`, `orders`, `products`. `search_analytics_events` har fått `query_id`, `took_ms`, `had_typo_correction`, `device_class`, `from_query`, `session_id`, `visitor_id` + sine indekser.
- **Kjent gjenstående drift (utenfor #2381 scope)**: drizzle-kit re-genererer FK-navn fra `<tab>_<col>_<reftab>_id_fkey` (Postgres-default) til `..._id_fk` (Drizzle-default), og re-genererer partial unique-indekser med `COALESCE(...)` i `WHERE` hver push. Disse er kosmetisk DROP+ADD, men blir nå flagget som destruktive — kjør med `ALLOW_DESTRUCTIVE_DB_PUSH=1` inntil egen task håndterer FK-rename / COALESCE-diff-bugen.
- **Pris-felter er ØRE i DB** *(kritisk)*: `orders.order_value` og alle aggregater (`totalRevenue`, `pendingRevenue`, `averageOrderValue`, `currency-breakdown.revenue`, `customers.total_revenue`) lagres som **øre**. WooCommerce-import gjør `Math.round(total*100)`. Bruk `formatCurrency(amountInOre, currency)` (i `useAdminApi.ts`) eller `formatOreAsKr()`. **`formatNok()` er deprecated** — bruk kun for kr-felter (faktura.amount, accounting.totalAmount, adCampaigns.spend/budget). Schema-konvensjon: `_ore`-suffiks ⇒ ØRE. **Unntak:** `sales_offers.subtotal_ex_vat`, `vat_total`, `total_inc_vat` er ØRE selv uten `_ore`-suffiks.
- **Fraud Engine**: `composite_fraud_score` og `signature_match_ids` på `orders` oppdateres via raw SQL (ikke i Drizzle-schema).
- **Unified pricing-resolver (Task #2375)**: `unified_price_lists` (+ `_items`, `_assignments`) er én sannhetskilde for B2C/B2B/abo/kampanje/wholesale. Skjema i `shared/schema/unified-pricing.ts`, ensure i `server/services/profit-engine/ensure-unified-pricing.ts` (kjøres etter `ensureProfitEngineTables` — MÅ ligge i Drizzle pga. #2381 destruktiv-drift-guard). Resolver: `resolveUnifiedPrice` i `server/services/profit-engine/price-resolver.ts` — kontrakt > assignment-eligible liste > beste linje (variant-eksakt > generisk, høyeste matchende `min_quantity`, fulfillment + cycle-index-filter) > listens `default_discount_pct` mot `productBasePriceOre`. Pricing-rules (Task #2374) hektes på resultatet. **Feature-flag**: `UNIFIED_PRICING_ENABLED=1` — default OFF i alle miljøer. Når på, prøver `b2b/price-resolver.ts#resolvePrice` unified først og faller tilbake til legacy ved `null`/feil. Migrasjon: `npx tsx scripts/migrate-price-lists-to-unified.ts [--dry-run|--verify]` — idempotent, gjenkjenner rader på (`legacy_source`, `legacy_source_id`). **Defererte steg**: Steg 6 (unified admin-UI som erstatter både `Prislister.tsx`-filene) og Steg 8 (drop gamle `price_lists*` + `b2b_price_lists*` etter ≥1 ukes soak) er separate task-er. Se `docs/architecture/19-profit-engine.md` "Fase 4".
- **Profit Engine Fase 2 (Task #2373)**: Snapshot av faktisk margin pr. ordre lagres i `orders_actual_economics` (PK: order_id, alle `_ore`-felter). Hooks: `snapshotOrderEconomics(orderId)` ved fulfillment (`shipment-service` når delivered), `recomputeOrderEconomics(orderId)` i `return-auto-decision` (approved/refunded), og `attachMarketingCac(orderId)` mot `ad_spend` (UTM samme dag). Backfill-jobb i `runDailyTasks` (kind `order_economics_backfill`). UI på `/admin/nettbutikk/lonnsomhet-rapport`. **MERK**: `orders` har INGEN `updated_at` — UPDATE-er på de nye kolonnene `marketing_acquisition_cost_ore` / `fulfillment_cost_ore` setter ALDRI en updated-kolonne; snapshot-tilstand (`computed_at`/`recomputed_at`) bor i egen tabell.

### Regnskap

- **Tripletex-konnektor (Task #2376)**: Bruker session-token (consumer + employee → cachet til 60 s før expiry, refresh ved 401). 5xx/429 retries med eksponentiell backoff (200/600/1800 ms), 4xx er permanent feil og logges i `automation_runs` med `kind='tripletex_<op>'`. Idempotens via `accounting_sync_log` (UNIQUE `connector_row_id+kind+ref`) — `pushJournal` splitter periode-rapporten i ett bilag per `voucherNumber` og hopper over allerede pushede rader. Mangler tokens (verken row-config eller env) ⇒ stub-fallback returnerer `tripletex-stub:*`-refs uten å kalle ut. Se `docs/architecture/06-accounting.md`.

### Sikkerhet & integrasjoner

- **SSRF**: Eksterne URL-oppslag har SSRF-vern. Bypass lokalt: `WOO_ALLOW_INSECURE_URL=true` eller `STOREFRONT_DEPLOY_ALLOW_INSECURE=true`.
- **Webhook-signering**: `RESEND_WEBHOOK_SECRET`, `STRIPE_WEBHOOK_SECRET`, `KLARNA_WEBHOOK_SECRET` er kritiske i prod.
- **Klarna webhooks** har ingen signering — bruker delt bearer-token.
- **Twilio DLR** er fail-closed: uten `TWILIO_AUTH_TOKEN` returnerer 503 for usignerte requests.
- **Vipps recurring**: `agreementId` MÅ ligge i subscription-metadata for fornyelser.
- **Stripe API versioning**: Ikke pin `apiVersion` — la SDK-en velge default.
- **WooCommerce config**: env-vars er fallback; primær config er i `sites`-tabellen.
- **Bambuser Live Shopping (Task #2379)**: Adapter ligger i `server/services/channels/bambuser-adapter.ts`. Konfig per kanal: `workspace_id`/`region`/`currency` i `channels.settings`, `api_key` (Bearer) + `webhook_secret` (HMAC `x-bambuser-signature`) i `connector_secrets`. **Ingen globale env-vars**. Mangler `api_key` ⇒ adapter returnerer no-op og markerer kanalen `pending_setup`. Webhook `POST /api/webhooks/marketplace/bambuser/:channelId` parser `purchase.completed`-events, oppretter ekte ordre med `source_kind='bambuser'`, `engine='internal'`, `utm_source='bambuser'`, `utm_campaign=<bambuser_show_id>`, og dekrementerer lager via `decrementStockForOrder`. Live-show kobles via `live_shows.bambuser_show_id` + admin-endepunktet `POST /api/admin/live-shopping/:id/bambuser-sync`. Se `docs/architecture/bambuser-integration.md`.

### Orb-widget

- **Orb-events MÅ gå via `orbEventBus`** *(kritisk)*: Visuelle reaksjoner på admin-events (puls, halo-flash, alert-flash, ring-in, tempo-up) må publiseres via `orbEventBus.emit({ type, severity?, color?, source?, dedupKey })`. To hooks lytter på busen og driver canvas via stable refs som `OrbWidget` mater ned i `OrbCanvas`:
  - `useOrbTelemetry` (`client/src/hooks/useOrbTelemetry.ts`) — `pulseQueue` (alle event-typer), `tempoBpm` (kombinerer mutation-jobber + bus-jobber via `recomputeTempo`; `job.started`/`job.completed` med `source="mutation"` ignoreres for å unngå dobbel-telling), `severityLevel` (fraud-events).
  - `useOrbEventVisuals` (`client/src/hooks/useOrbEventVisuals.ts`) — `transientHalo` (per-event halo-boost: `order.failed` 3 s burgunder, `fraud.flagged` 2 s severity-skalert, `notification.new` 1.2 s i event-fargen) + `ringInPulse` (`sms.delivered` 800 ms innover-fallende ring) + `onAlertFlash`-callback som `OrbWidget` bruker til å sette `orbState="alert"` (1500 ms for `order.failed`, 2000 ms for `fraud.flagged` sev≥3) gjennom en tracked `Set<timeout>` som ryddes ved unmount.
  Direkte canvas-prop-mutering (eller å snakke direkte til `OrbCanvas`) omgår dedupe, rate-limit og cross-tab-bro og må ikke gjøres. Default-farger (gull = `#d4af37` for `order.created`, burgunder = `#8b1e3f`/`#a01a3a` for `order.failed`/`fraud.flagged`, gul = `#eab308` for `notification.new`, sky = `#0ea5e9` for `sms.delivered`) bor i `client/src/lib/orbEventBus.ts` — bytt der, ikke i komponentene. `useOrbPersona` driver idle-tint, welcome-back-bølge (`Date.now()` skrevet til `welcomeBackRef` ved `persona.welcomeBack=true`) og initialer som vises på hover (`isHoveringRef`). Notification-dot på orb-knappen er fjernet (halo-puls fra `notification.new` erstatter den); bell-knappen i panel-headeren beholder sin egen dot.

### Annonse-publisering (Meta / Google / TikTok)

- **TikTok-publisher (Task #2378)**: `server/services/ad-platforms/tiktok-publisher.ts` følger samme `AdPlatformPublisher`-grensesnitt som Meta/Google. Registrert i `index.ts` under nøkkelen `tiktok` (eneste TikTok-key, ingen alias). Bruker TikTok Marketing API v1.3 (`/adgroup/get/`, `/file/{video,image}/ad/upload/`, `/ad/create/`, `/ad/status/update/`, `/ad/get/`). TikTok returnerer HTTP 200 selv ved feil — `code != 0` indikerer feil og må sjekkes i body. Annonser opprettes alltid pauset (umiddelbar `DISABLE` etter `create`). `fetchAdStatus` mapper `secondary_status`/`operation_status` til vår `AdPlatformReviewStatus`-enum; 40002/40105 mappes til `removed`. Pricing-rules-validering kjøres FØR upload (gate-kall til `evaluatePricingRulesForCreative`). Status-poll er lagt til `inArray`-filteret i `ad-publish-status-sync.ts` så TikTok-annonser plukkes opp av nattlig sync. Se `docs/architecture/ad-platforms-tiktok.md`.

### Tracking & cache

- **Tracking event-typer**: Bruk spesifikke kinds (`purchase_pixel`, `purchase_capi`) — ikke generisk `"purchase"`.
- **Tracking firewall**: Checkout-pipelinen køer/dropper events basert på fraud-score.
- **Cache-invalidering**: Endringer i produkter, produkt-bilder, økonomi eller lager må invalidere `storefront-list-cache`.
- **Delt betalings-buss (CACHE_TRANSPORT)** *(kritisk for prod)*: Prod/staging MÅ kjøre med `CACHE_TRANSPORT=postgres-notify` så `SharedCache` og `paymentEventBus` (MCP long-poll for `tool_checkout_status`) router via Postgres LISTEN/NOTIFY. Uten flagget faller vi tilbake til in-memory og en webhook på node A vekker IKKE en agent som venter på node B. Settes i `.replit` ved å wrappe deploy-`run` med `bash -c "CACHE_TRANSPORT=postgres-notify node ./dist/index.cjs"` (oppdater via `deployConfig()`).
- **Feature flags**: Storefront-features styres per-front i `front_feature_flags`.

### Frontend & i18n

- **Vite HMR isolation**: HMR kjører på `/__vite_hmr` (`clientPort: 443`, `wss`) for å dele HTTP-server med `/ws` og `/ws/orb-realtime` uten path-kollisjon. `hmr: false` ville gitt reload-loop i workspace-preview.
- **Admin CSS isolation**: Global tema i `client/src/index.css`; admin scopet via `.admin-nerve-scope`. `@source`-direktiver må peke til admin-komponentfiler for Tailwind v4.
- **React deduplisering**: Sørg for at React + relaterte libs er deduppet ved sandbox-integrasjoner (ellers `useContext`-feil pga. flere React-instanser).
- **Admin auto-oversetter (LLM-cache)**: For nøkler hvor `en.json` = `nb.json` (ikke ekte oversatt) køer `client/src/i18n/auto-translate.ts` batches til `/api/admin/i18n/auto-translate`. Server (`server/routes/admin-i18n-translate.ts`) sjekker `admin_i18n_translations` (PK: key+locale, kilde: nb), kaller `gpt-4o-mini` for cache-miss, UPSERT og returnerer. Klient injiserer via `i18n.addResource`. Sessionsstorage hindrer retry samme sesjon. Tabellen opprettes idempotent via `ensureTable()`. Endring i nb.json invaliderer cache automatisk via lagret kilde-tekst.
- **i18n `t`-scope**: `t("ns:key")` krever `import { useTranslation } from "react-i18next"` + `const { t } = useTranslation()`. Bruk IKKE i `describe`/`it`-callbacks i tester (bare i React-komponenter).

### Multi-tenant (Task #2294)

- **Hierarki**: `tenants → organizations → brands → fronts`. Brand eier produkter (IP); front presenterer dem. `front_brand_assortment` styrer hvilke brands en front får selge fra (mange-til-mange). `fronts.primary_brand_id` setter visuell hoved-identitet.
- **Bootstrap**: `ensureMultiTenantBootstrap()` kjøres ved oppstart (etter `ensureDefaultFront`). Idempotent — oppretter Hefner Holdings tenant + Vita Pura AS org + Vita Pura/Royal Tan brands, lenker eksisterende fronter, backfiller `products.brand_id`/`tenant_id`, `customers.tenant_id`, `orders.tenant_id` (replacer literal `'matrixcore'`-default). **`ensureMultiTenantColumns()` MÅ kjøre FØR `ensureDefaultFront`** ellers krasjer Drizzle-select på de nye kolonnene.
- **Datadeling**: Styres av `tenant_data_sharing_policy` (én rad pr. tenant + domene). `customers` og `fraud_signals` er hardcodet `always-shared` på tenant-nivå (cross-org svindel-graf). Andre domener defaulter til `isolated` inntil tenant_owner åpner dem. `accounting` skal aldri deles.
- **Tenant-roller** (`shared/permissions.ts`): `platform_super_admin`, `tenant_owner`, `org_admin`, `brand_admin`, `front_admin`, `operator`, `read_only`. Mappes fra legacy `users.role` i `tenant-scope`-middleware (superadmin→platform_super_admin, admin→tenant_owner). `platform_super_admin` + `tenant_owner` har implisitt cross-org-tilgang; andre må ha `userCrossOrgGrants`-rad.
- **Scope-middleware**: `server/middleware/tenant-scope.ts` attacher `req.tenantContext = { userId, tenantId, organizationId, brandId, roles, crossOrgPermissions, hasImplicitCrossOrg }`. Mountes på `/api/admin` av `registerAdminMultiTenantRoutes(app)`. Cache pr. front_id i 60 s — `invalidateFrontOrgCache(frontId)` ved endring av `primary_brand_id`/`organization_id`. Cross-org datalesninger SKAL logges via `recordCrossOrgAccessForRequest()` (`server/services/cross-org-access-log.ts`).
- **Aktiv org/brand i sesjonen**: `session.activeOrgId` + `session.activeBrandId`. POST `/api/admin/me/active-org` nullstiller `activeBrandId` (gammelt brand kan tilhøre annen org). Pickere i NerveShell-headeren (`OrgBrandPicker`) — disabled når brukeren har bare én org/brand.
- **NB håndhevelse**: Middleware er en attach-context-shim, ikke en RLS-enforcer. Eksisterende queries er IKKE refactored; route-laget må selv konsultere `req.tenantContext` for scope-filtrering. Full RLS/repo-refactor er en seinere task.

### Multi-front (ny front)

- **Ny front = DB + DNS + storefront-deploy + CORS**: Ingen admin-deploy trengs. Følg `docs/architecture/16-new-front-runbook.md` ende-til-ende. Kort: opprett front i admin → DNS-CNAME → bygg `dist/<slug>/`-Vite-bundle → deploy ved å gjenbruke den slug-agnostiske `dist/storefront-royal-tan.cjs`-binæren med `STOREFRONT_DIST_DIR=./dist/<slug>` + `STOREFRONT_FRONT_SLUG=<slug>` + `STOREFRONT_ADMIN_BASE_URL` + `STOREFRONT_PUBLIC_URL` → legg origin i admin-env `STOREFRONT_ALLOWED_ORIGINS` → restart admin → røyk-test mot `/api/storefront/v1/{capabilities,theme,products}`. (Per-slug server-binær er ikke implementert i `script/build.ts` ennå — se runbookens §5.)
- **`STOREFRONT_ALLOWED_ORIGINS`** er fail-closed i prod (kun listede origins får CORS-respons). Glemmer du å restarte admin etter env-endring, får browseren CORS-feil selv om origin er listet. I dev (`NODE_ENV !== "production"`) speiles enhver Origin.
- **Runtime-injeksjon**: Storefront-bundlen leser admin-URL fra `window.__MATRIXCORE__` (injisert av `server/storefront-server.ts` ved request) — ikke fra `VITE_*` på build-tid. Bytte av admin-URL = sett env + restart storefront-prosessen, **ingen rebuild**.
- **Default-front-fallback**: Hvis Host-header ikke matcher noen `fronts.domain`/`host_aliases`, faller resolveren tilbake til `system_settings.default_front_id`. "Min nye front viser Royal Tan-content" ⇒ DNS eller `host_aliases` mangler.

### B2B kreditt-sjekk (Task #2377)

- **Aldri lagre API-nøkler i `b2b_credit_provider_config`** — kolonnen `credentials_secret_ref` er kun en peker (env-prefix). Tjenesten leser `${prefix}_CLIENT_ID` osv. fra `process.env`. Default-prefix er provider-navn i UPPER (f.eks. `BISNODE`).
- **Cache-TTL**: `credit_checks.expires_at` styrer gjenbruk. Default 30 d for ekte providere, 1 t for stub, 5 min for `not_configured`/`error` (så vi ikke "låser inn" en feil i 30 d). `forceRefresh: true` på POST `/credit-check` hopper over cache.
- **Provider-valg-rekkefølge**: tenant_config (is_default) → env-hint (`BISNODE_*`/`EXPERIAN_*`/`LINDORFF_*`) → fail-closed til Bisnode-adapter uten credentials (returnerer `not_configured`). Stub-fallback brukes KUN i dev/test (`NODE_ENV !== "production"` eller `B2B_CREDIT_ALLOW_STUB=1`) — i prod får admin **aldri** en fake "ok"/"high_risk"-score fra stub, kun en tydelig `not_configured`-status. Sett alltid eksplisitt tenant-default for SaaS-kunder, ellers kan en SaaS-tenant ende opp med å bruke Hefner Holdings sine env-secrets.
- **Override-policy (kritisk)**: `provider`-felt på `POST /credit-check` aksepterer KUN providere som er kjørbare i miljøet. `manual` er aldri kjørbar (returnerer `not_configured`). `stub` er kun lov i dev/test (samme `B2B_CREDIT_ALLOW_STUB`/`NODE_ENV`-regel). `GET /credit-providers` filtrerer også ut ikke-kjørbare providere — UI viser dem ikke i prod, så admin kan ikke trigge en fabrikkert score via dropdown.
- **Provider-anbefaling strammer inn admin-grensen**: `evaluateCreditForOrder` bruker `min(business_accounts.creditLimitOre, latestCheck.recommendedLimitOre)` som effektiv grense — provider kan stramme inn, men aldri utvide. Risk-band `red` + status `high_risk` blokkerer uavhengig. Admin overstyrer ved å heve `creditLimitOre` eller kjøre ny sjekk.
- **Audit**: alle sjekker (også cache-treff) skriver `audit_logs` med `action=b2b_credit_check` og `entity_type=business_account`. Cache-treff merkes via `details.fromCache=true`. Bruk dette til "hvorfor godkjente vi denne ordren?"-revisjon.
- Se `docs/architecture/b2b-credit.md` for mapping, env-vars og provider-skjeletter.

### Konfigurerbare terskler (Task #2380)

- **Fraud-score-terskel** (`shouldHold` i `runFraudCheck`): Lagres i `system_settings.fraud_score_threshold` som `{value, updatedAt, updatedBy}`. Default 31 (matcher tidligere hardkodet konstant). Range 0–100. Endring tar effekt uten restart via 30 s cache i `server/services/auto-tuning-config.ts`. Admin-UI: Automatiseringer-siden, "Auto-tuning"-kort. API: `GET/PUT /api/admin/auto-tuning`. Fallback ved DB-feil: `FRAUD_THRESHOLD_FALLBACK = 31` i `server/fraud-engine.ts`.
- **Default frakt-vekt** (gram, brukt når produkt mangler vekt): Lagres i `system_settings.shipping_default_weight_grams`. Fallback-rekkefølge: system_settings → env `SHIPPING_DEFAULT_WEIGHT_GRAMS` → 500. `server/services/shipping/parcel.ts` kaller nå `await resolveDefaultParcelWeightGrams()` (async).
- **Klaviyo API revision**: `KLAVIYO_API_VERSION` env-var (default `2024-10-15`). Sett env + restart for å oppgradere uten kode-deploy.
- **Autopilot tekst-generering** (`server/engines/autopilot-engine.ts`): `generateTextVariant` og `scoreTextQuality` bruker nå LLM via prompt-keys `autopilot_text_variant` + `autopilot_text_critique` (gjennom `runTemplate`). Cost-control: timeout 20 s, 1 retry, budsjett 50 000 øre / 500 kr per kjøring. Ved timeout/feil/budsjett-overskridelse: fall-back til regel-basert score, markert med `fallback_score=true` (og `fallback_text=true` for variant) i `qualityGateFeedback` på `autopilot_review_items`. Random-scoring er fjernet.

### Drift

- **AI-kost**: GPT-4o kan bli dyrt — overvåk AI-features.
- **Rate limits**: Twilio, Resend, Anthropic, OpenAI.
- **FFmpeg**: Maks 2 parallelle render-jobber for å hindre overbelastning.
- **Test-DB-guard**: `scripts/run-tests.sh` aborterer (exit 2) hvis `DATABASE_URL`-navnet ikke inneholder `test`/`_test`/`ci`/`vitest`. Integrasjonstester skriver ekte rader. Override (ikke anbefalt): `ALLOW_TEST_AGAINST_NON_TEST_DB=1`.
- **Retention på telemetri-tabeller**: Nattlig prune-jobb (`processAiSuggestionLatencyPrune`) sletter rader i `ai_suggestion_latency_samples` eldre enn 30 dager (default). Konfigurerbar via `system_settings.ai_suggestion_latency_retention` eller env `AI_SUGGESTION_LATENCY_RETENTION_DAYS` (1–365). Tilsvarende: `lp_daily_prune` (default 365 d), `storefront_product_events_prune` (default 365 d), `processDriftskoSnoozeHistoryPrune` på `driftsko_alert_snooze_history` (default 90 d, env `DRIFTSKO_SNOOZE_HISTORY_RETENTION_DAYS`, range 7–365), `processStorefrontLegacyForwardsPrune` på `storefront_legacy_forward_buckets` (default 30 d, env `STOREFRONT_LEGACY_FORWARDS_RETENTION_DAYS`, system_settings `storefront_legacy_forwards_retention`, range 7–365), `processCdpAccuracyHistoryPrune` på `cdp_model_accuracy_history` (default 365 d, env `CDP_ACCURACY_HISTORY_RETENTION_DAYS`, system_settings `cdp_accuracy_history_retention`, range 30–730).

## Pointers

- **AI-prompts**: `server/services/ai-prompts-store.ts`
- **Multi-Front**: `docs/architecture/00-overview.md`, `01-multi-front.md`, `02-data-model.md`
- **Lønnsomhetsmotor**: `docs/architecture/19-profit-engine.md` — kost-stack, pris-kalkulator, frakt-rate-cards, PSP-fees, prising-regler (Fase 1), order-economics-snapshot (Fase 2), kampanje-discount-validering (Fase 3), unified pris-resolver (Fase 4 — Task #2375)
- **Ny-front-runbook (drift)**: `docs/architecture/16-new-front-runbook.md` — sjekkliste fra "opprett i admin" til "live + rollback"
- **Front-til-backend-integrasjon (utvikler)**: `docs/architecture/18-front-backend-integration.md` — hva fronten må gjøre for at backend-funksjoner virker (SDK, runtime-config, feature-gates)
- **Checkout-pipeline**: `docs/architecture/03-checkout-pipeline.md`, `07-fraud-and-identity.md`
- **E-post & angrerett**: `docs/architecture/03b-email-and-withdrawal.md`
- **Faktura-livssyklus**: `docs/architecture/04-invoice-lifecycle.md`
- **3PL-integrasjon**: `docs/architecture/05-3pl-integration.md`
- **Regnskap**: `docs/architecture/06-accounting.md`
- **Storefront vs admin**: `docs/architecture/14-front-vs-admin.md`
- **Scroll-engasjement**: `docs/architecture/scroll-engagement-signal.md`
- **Tilfredshets-undersøkelse**: `.local/analyse-tilfredshet-undersokelse-2026.md`
- **Historiske gotchas**: `docs/architecture/gotchas-archive.md`
