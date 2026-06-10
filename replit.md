# MatrixCORE

MatrixCORE er en multi-tenant e-handels- og innholdsplattform. Plattformen drifter Hefner Holdings sine egne sider (Ditt Produkt, Ditt Selskap, fremtidige selskaper) og kan tilbys som SaaS til eksterne kunder. Hierarki: **Tenant → Organization → Brand → Front (side)**.

Se `docs/multi-tenant-arkitektur.md` for full arkitektur. Plattform-superadmin: `andre@hefnerholdings.com`.

## Run & Operate

- **Dev-server**: `npm run dev`
- **Build**: `npm run build`
- **Typecheck**: `npm run typecheck` (warm < 30 s, kald 2–3 min). `npm run check` = typecheck + lints.
- **Database push**: `npm run db:push -- --force` (eller `scripts/db-push-noninteractive.sh`).
- **Test-suite**: `bash scripts/run-tests.sh` (server + storefront).

## Environment variables

- **Core**: `POSTGRES_URL`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `REPLIT_CONNECTORS_HOSTNAME`
- **Storefront**: `STOREFRONT_PUBLIC_URL`, `STOREFRONT_ADMIN_BASE_URL`, `STOREFRONT_BOOTSTRAP_ADMIN_URL`, `STOREFRONT_DEPLOY_ALLOW_INSECURE`, `STOREFRONT_ALLOWED_ORIGINS`
- **Kommunikasjon**: `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `TWILIO_STATUS_CALLBACK_URL`
- **Push**: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `FCM_SERVICE_ACCOUNT_JSON` (hele service-account JSON), `APNS_AUTH_KEY` (.p8 PEM med `\n`-rensing), `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_DEFAULT_BUNDLE_ID`, `APNS_HOST` (default `https://api.push.apple.com`)
- **Frakt**: `POSTNORD_*`, `BRING_*`, `SHIPPING_FROM_*`, `SHIPPING_DEFAULT_CARRIER`, `SHIPPING_DEFAULT_WEIGHT_GRAMS`
- **Regnskap**: `TRIPLETEX_CONSUMER_TOKEN`, `TRIPLETEX_EMPLOYEE_TOKEN` (fallback)
- **Ads**: `TIKTOK_*` (fallback)
- **WooCommerce**: `WOOCOMMERCE_URL`, `WOOCOMMERCE_CONSUMER_KEY`, `WOOCOMMERCE_CONSUMER_SECRET` (fallback — primær config i sites-tabellen)
- **Admin**: `ADMIN_USERNAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`

Tripletex/TikTok env-vars er KUN fallback — primær i `accounting_connectors.config`/`ad_platform_connections`. Bambuser: ingen globale env-vars (config per kanal i `channels.settings` + `connector_secrets`). Push: env-vars er system-default; per-tenant overrides via `connectors_installed` (kind=`notification`, provider `fcm`/`apns`/`web_push`) + `connector_secrets`. Detaljer: archive "Env-vars med config-fallback".

## Stack

- **Frontend**: React 19, TypeScript, Vite 7, Tailwind v4, shadcn/ui, TanStack React Query, wouter
- **Backend**: Node.js, Express, TypeScript
- **Database**: PostgreSQL, Drizzle ORM
- **AI/ML**: Anthropic Claude, OpenAI GPT-4o, TensorFlow.js, ml-kmeans
- **Media**: Sharp, Remotion, fluent-ffmpeg
- **Annet**: Puppeteer, geoip-lite, ua-parser-js

## Where things live

- `client/` — admin, kundeportal, public status (NerveShell admin-UI under `pages/admin/_shell/`)
- `server/` — backend, routes, services, scheduler
- `shared/` — typer, Zod-schemas, Drizzle ORM-schemas (`shared/schema/` er sannhetskilden)
- `shared/contracts/storefront-v1.ts` — storefront-API-kontrakt
- `artifacts/storefront-template/`, `artifacts/storefront-royal-tan/`, `artifacts/mockup-sandbox/`
- `packages/storefront-sdk/` — intern SDK
- `migrations/` — DB-migrasjoner
- `docs/architecture/` — arkitektur-beslutninger

## Architecture decisions

- **Multi-Front**: Flere kunde-frontstores deler ett admin-backend, delt kunde-graf og cross-front svindel-deteksjon.
- **Decoupled Storefront**: Ditt Produkt-storefront er en separat Vite-app, deployet uavhengig, kommuniserer via `/api/storefront/v1`.
- **AI-First**: Dyp Claude/GPT-4o-integrasjon på tvers av innhold, annonser, kundestøtte (Orb AI) og analytics, med fall-back-mekanismer.
- **Sequential Checkout Pipeline**: Bot-beskyttelse → Zod-validering → identitet-graph-scoring → svindel-deteksjon → SMS-verifisering → kreditt-policy → tracking-firewall.
- **Shared Cache Abstraction**: Pluggbar transport (Postgres LISTEN/NOTIFY) for cross-process cache-invalidering og horisontal skalering.

## Product (oversikt)

- **E-handel & lager**: Single-product abonnement, automatisk ordre-prosessering, multi-warehouse, bundles, innkjøps-ordrer, returer.
- **Kunde-graf**: 360°-profiler, CLV/RFM, abandoned-cart, kunde-selvbetjening (`/min-side`), tilfredshets-undersøkelser med UGC-godkjenning.
- **AI Creative & Autopilot**: Innholds-/annonse-/brandbook-generering, automatisk innholds-pipeline, kreativ-intelligens-motorer, smart anbefalinger.
- **Marketing**: Visuell flow-bygger (iPaaS), cross-channel (e-post/SMS/push), kampanje-publisering til Meta/Google/TikTok, ads-partner-portal.
- **Drift & økonomi**: Adapter-mønster for PSPs (Stripe/Vipps/Klarna) med idempotente webhooks, sekvensielle faktura-numre, KID, NS 4102, 3PL (PostNord/Bring), Tripletex, automatisk betaling-matching.

## User preferences

- **Språk**: Enkel, hverdags-norsk
- **Kommunikasjon**: Ingen emojis i meldinger til bruker

## Kritiske konvensjoner (ALDRI glem)

- **`orders` har INGEN `updated_at`** — ikke inkluder i UPDATE-er. Snapshot-tilstand bor i egne tabeller.
- **Pris-felter er ØRE i DB**: `_ore`-suffiks ⇒ ØRE. Bruk `formatCurrency(amountInOre, currency)` eller `formatOreAsKr()`. `formatNok()` er deprecated. Unntak: `sales_offers.subtotal_ex_vat`/`vat_total`/`total_inc_vat`.
- **`npm run db:push -- --force` er kanonisk**. Ensure-only-objekter (`CREATE IF NOT EXISTS` i `ensure*`-funksjoner) MÅ ligge i `shared/schema/`, ellers droppes de hver push. `db-push-filter.py` returnerer exit 3 ved DROP. Bevisst drop / kjent kosmetisk FK-rename + COALESCE-drift: `ALLOW_DESTRUCTIVE_DB_PUSH=1 npm run db:push -- --force`. Kolonne-renames: bruk direkte `ALTER TABLE`. Detaljer: archive #2381.
- **`CACHE_TRANSPORT=postgres-notify` i prod/staging** — uten det brytes `paymentEventBus` på multi-node. Settes i `.replit` ved å wrappe deploy-`run` med `bash -c "CACHE_TRANSPORT=postgres-notify node ./dist/index.cjs"`.
- **`STOREFRONT_ALLOWED_ORIGINS` er fail-closed i prod** — kun listede origins får CORS-respons. Restart admin etter env-endring. Dev speiler enhver Origin. Host-header uten match i `fronts.domain`/`host_aliases` faller til `system_settings.default_front_id`.
- **`ensureMultiTenantColumns()` MÅ kjøre FØR `ensureDefaultFront`** — ellers krasjer Drizzle-select på nye kolonner. Scope-middleware er kun attach-context-shim, ikke RLS — route-laget må selv lese `req.tenantContext` for filtrering.
- **RLS (#2867)**: `orders`/`customers`/`communication_logs`/`audit_logs`/`dsar_requests` har tenant-isolasjons-policy. Default permissive (`NO FORCE`); `RLS_ENFORCED=true` switcher til `FORCE` ved restart. Bruk `withTenantScope(tenantId, tx => …)` fra `server/db-scope.ts` — setter `app.current_tenant_id` i transaksjonen. `'*'` = platform-superadmin. Runbook: `docs/architecture/17-tenant-rls-runbook.md`.
- **Visuelle Orb-reaksjoner går KUN via `orbEventBus.emit()`** — direkte canvas-prop-mutering omgår dedupe, rate-limit og cross-tab-bro. Default-farger i `client/src/lib/orbEventBus.ts`. Detaljer: archive "Orb-widget".
- **Sikkerhet**: SSRF-vern på alle eksterne URL-oppslag (bypass: `WOO_ALLOW_INSECURE_URL=true` / `STOREFRONT_DEPLOY_ALLOW_INSECURE=true` lokalt). `RESEND_WEBHOOK_SECRET`/`STRIPE_WEBHOOK_SECRET`/`KLARNA_WEBHOOK_SECRET` kritiske i prod. Klarna har ingen signering — delt bearer-token. Twilio DLR fail-closed uten `TWILIO_AUTH_TOKEN` (503 for usignerte requests).
- **Betaling**: Vipps recurring krever `agreementId` i subscription-metadata. Stripe: ikke pin `apiVersion` — la SDK velge default.
- **Tracking event-typer**: spesifikke kinds (`purchase_pixel`, `purchase_capi`) — ikke generisk `"purchase"`. Cache-invalidering for produkt/bilder/økonomi/lager må treffe `storefront-list-cache`.
- **Unified pris-resolver bak `UNIFIED_PRICING_ENABLED`** (default OFF). Når på: prøver unified først, faller tilbake til legacy ved null/feil. Detaljer: archive #2375.
- **Frontend**: Vite HMR på `/__vite_hmr` (`clientPort: 443`, `wss`) — `hmr: false` gir reload-loop. Admin scopet via `.admin-nerve-scope`; Tailwind `@source` må peke til admin-komponentfiler. Sandbox-integrasjoner må deduppe React. `t("ns:key")` krever `useTranslation()` — IKKE i `describe`/`it`-callbacks.
- **Drift**: Test-DB-guard aborterer hvis `DATABASE_URL` mangler `test`/`_test`/`ci`/`vitest` (override: `ALLOW_TEST_AGAINST_NON_TEST_DB=1`). FFmpeg maks 2 parallelle render-jobber. GPT-4o kan bli dyrt. Telemetri prunes nattlig — retention-defaults i archive "Retention på telemetri-tabeller".

## Pointers

- **Multi-tenant**: `docs/multi-tenant-arkitektur.md`, `shared/schema/multi-tenant.ts`, `server/middleware/tenant-scope.ts`
- **Multi-Front**: `docs/architecture/00-overview.md`, `01-multi-front.md`, `02-data-model.md`, `04-front-resolver.md`
- **Ny-front-runbook (drift)**: `docs/architecture/16-new-front-runbook.md`
- **Front-til-backend-integrasjon (utvikler)**: `docs/architecture/18-front-backend-integration.md`
- **Lønnsomhetsmotor (alle 4 faser inkl. unified pris-resolver #2375)**: `docs/architecture/19-profit-engine.md`
- **Checkout-pipeline & fraud**: `docs/architecture/03-checkout-pipeline.md`, `07-fraud-and-identity.md`, `08-fraud-cross-front.md`, `13-behavioral-fraud-and-pattern-engine.md`
- **E-post & angrerett**: `docs/architecture/03b-email-and-withdrawal.md`
- **Faktura-livssyklus**: `docs/architecture/04-invoice-lifecycle.md`
- **3PL-integrasjon**: `docs/architecture/05-3pl-integration.md`
- **Regnskap (inkl. Tripletex #2376)**: `docs/architecture/06-accounting.md`
- **Storefront vs admin**: `docs/architecture/14-front-vs-admin.md`
- **Storefront-søk**: `docs/architecture/15-storefront-search.md`
- **B2B kreditt-sjekk (#2377)**: `docs/architecture/b2b-credit.md`
- **Bambuser Live Shopping (#2379)**: `docs/architecture/bambuser-integration.md`
- **TikTok ads-publisher (#2378)**: `docs/architecture/ad-platforms-tiktok.md`
- **Scroll-engasjement**: `docs/architecture/scroll-engagement-signal.md`
- **Tilfredshets-undersøkelse**: `.local/analyse-tilfredshet-undersokelse-2026.md`
- **AI-prompts**: `server/services/ai-prompts-store.ts`
- **Historiske gotchas**: `docs/architecture/gotchas-archive.md`

> **NB**: Task-spesifikke implementasjons-notater hører hjemme i `gotchas-archive.md`, ikke i `replit.md`. Hold denne fila under ~110 linjer / 4000 tokens.
