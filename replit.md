# Royal Tan Command Center

Royal Tan is a luxury e-commerce platform in Norway for subscription-based beta-carotene supplements, aiming to maximize conversion and streamline operations.

## Run & Operate

- **Run Dev Server**: `npm run dev`
- **Build**: `npm run build`
- **Typecheck**: `npm run typecheck` (alias for `tsc -b` mot prosjekt-referanser i `tsconfig.json` — splitter shared/server/client/storefront-template, parallelliserer, og bruker tsbuildinfo i `node_modules/.cache/tsc/` for inkrementelle runder < 30 s) eller `npm run check` (typecheck + alle lints: null-safe-mockups, admin-i18n, no-format-nok). Kald første-build kan ta 2-3 min totalt; etter det er warm-cache run < 30 s.
- **Database Push**: `npm run db:push -- --force` (use `--force` to bypass interactive prompts; `scripts/db-push-noninteractive.sh` handles this for automation)
- **Environment Variables**:
    - `POSTGRES_URL`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`
    - `WOOCOMMERCE_URL`, `WOOCOMMERCE_CONSUMER_KEY`, `WOOCOMMERCE_CONSUMER_SECRET` (fallback)
    - `RESEND_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`
    - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
    - `REPLIT_CONNECTORS_HOSTNAME`
    - `ADMIN_USERNAME` (for dev auto-login)
    - `STOREFRONT_PUBLIC_URL`, `STOREFRONT_ADMIN_BASE_URL` (for decoupled storefront)

**Environment Variables:**
- `WOOCOMMERCE_URL`, `WOOCOMMERCE_CONSUMER_KEY`, `WOOCOMMERCE_CONSUMER_SECRET`
- `POSTNORD_API_KEY`, `POSTNORD_API_BASE_URL`, `POSTNORD_SERVICE_CODE`, `POSTNORD_SANDBOX`
- `BRING_API_UID`, `BRING_API_KEY`, `BRING_CUSTOMER_NUMBER`, `BRING_API_BASE_URL`, `BRING_PRODUCT_CODE`, `BRING_SANDBOX`
- `SHIPPING_FROM_NAME`, `SHIPPING_FROM_STREET`, `SHIPPING_FROM_ZIP`, `SHIPPING_FROM_CITY`, `SHIPPING_FROM_COUNTRY`, `SHIPPING_FROM_EMAIL`, `SHIPPING_FROM_PHONE`, `SHIPPING_DEFAULT_CARRIER`, `SHIPPING_DEFAULT_WEIGHT_GRAMS`
- `ADMIN_USERNAME`, `RESEND_WEBHOOK_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `TWILIO_STATUS_CALLBACK_URL`
- `STOREFRONT_BOOTSTRAP_ADMIN_URL`, `STOREFRONT_DEPLOY_ALLOW_INSECURE`, `ADMIN_EMAIL`

## Stack

- **Frontend**: React 19, TypeScript, Vite 7, Tailwind CSS v4, shadcn/ui, TanStack React Query, wouter.
- **Backend**: Node.js, Express, TypeScript.
- **Database**: PostgreSQL, Drizzle ORM.
- **AI/ML**: Anthropic Claude, OpenAI GPT-4o, TensorFlow.js, ml-kmeans.
- **Image/Video**: Sharp, Remotion, fluent-ffmpeg.
- **Other**: Puppeteer (web scraping), geoip-lite, ua-parser-js.

## Where things live

- **Client Source:** `client/` (admin, customer portal, public status page)
- **Server Source:** `server/` (backend logic, routes, services, scheduler)
- **Shared Code:** `shared/` (shared types, Zod schemas, Drizzle ORM schemas)
- **Database Schemas (Source of Truth):** `shared/schema/` (e.g., `shared/schema/orders.ts`, `shared/schema/content.ts`)
- **API Contracts (Storefront):** `shared/contracts/storefront-v1.ts`
- **UI Theme Files:** `client/src/index.css` (global luxury theme), admin uses scoped CSS (`.admin-nerve-scope`).
- **Admin UI Components (NerveShell):** `client/src/pages/admin/_shell/`
- **External Mockups:** `artifacts/mockup-sandbox/`
- **Storefront Template:** `artifacts/storefront-template/`
- **Storefront Implementations:** `artifacts/storefront-royal-tan/`
- **Architecture Decisions:** `docs/architecture/`
- **Internal Storefront SDK:** `packages/storefront-sdk/`
- **Database Migrations:** `migrations/`
- **Scheduler Jobs:** `server/scheduler/`
- **Email Templates:** `server/email-templates-defaults.ts`
- **SMS Templates:** `server/sms-templates-defaults.ts`
- **AI Prompts:** `server/services/ai-prompts-store.ts`

## Architecture decisions

- **Multi-Front Architecture**: Supports multiple customer-facing storefronts (e.g., Royal Tan, Vita Pura) managed from a single admin backend, allowing for shared customer graph and cross-front fraud detection.
- **Decoupled Storefront**: The Royal Tan storefront is a physically separated Vite app, built and deployed independently from the admin panel, communicating via a formal API contract (`/api/storefront/v1`).
- **AI-First Approach**: Deep integration of AI (Claude, GPT-4o) across content generation, ad creation, customer support (Orb AI), and analytics, with automatic fallback mechanisms.
- **Sequential Checkout Pipeline**: A robust, multi-stage checkout process incorporating bot protection, Zod validation, identity graph scoring, fraud detection (behavioral engine), SMS verification, credit policy evaluation, and a tracking firewall.
- **Shared Cache Abstraction**: Employs a `SharedCache` abstraction with pluggable transport layers (Postgres LISTEN/NOTIFY) for cross-process cache invalidation, supporting horizontal scaling.

## Product

- **E-commerce**: Single-product subscription, automated order processing, CLV/RFM analysis, abandoned cart recovery.
- **AI-Powered Creative Suite**: AI-driven content generation, ad creation (Kreativt Verksted), brandbook generation, and creative intelligence engines.
- **Admin Panel (MatrixCORE)**: Comprehensive dashboard with modules for sales, marketing, content automation (Autopilot), creative intelligence, and analytics. Features the Orb AI assistant.
- **Customer Hub**: 360° customer profiles with order history, tracking timelines, communication logs, and AI recommendations.
- **Marketing Automation**: Visual workflow builder (iPaaS engine) for triggers, actions, conditions, splits, transformations, and cross-channel campaigns (email, SMS, push).
- **Payment Gateway Integration**: Adapter pattern for multiple PSPs (Stripe, Vipps, Klarna) with idempotent webhooks and seamless billing integration.
- **Customer Self-Service Portal (`/min-side`)**: Subscribers can view/manage subscriptions, order history, returns, and update personal info.
- **Satisfaction Survey System**: Visual builder with AI assistance, AI-powered sentiment analysis, UGC approval queues with gift card rewards, reporting, and A/B testing.
- **Ads Partners System**: Admin-side management and external portal for ad partners.
- **Content Pipeline (Autopilot)**: Automated content generation from keyword research to publication, SEO scoring, and internal linking.
- **Review System**: Product and video reviews with admin management.
- **Inventory Management**: Multi-warehouse, bundles, purchase orders, bulk price import, audit logs.
- **Billing & Accounting**: Sequential invoice numbering, KID generation, PDF invoices, 3PL integration (PostNord, Bring), NS 4102 accounting, automated payment matching.
- **Marketing Orchestration**: Drag-and-drop flow builder, push notifications, cross-channel sending, campaign publishing to Meta/Google/TikTok.

## User preferences

- Preferred communication style: Simple, everyday language (Norwegian)

## Gotchas

- **Abo-maler + multi-rabatt (M-1..M-5):** Plan-maler i `subscription_plan_templates` (delt `phases`/`loyaltyTiers`-JSON pr. front). `subscriptions.template_id` peker valgfritt til mal; scheduler bruker `getEffective{Phases,LoyaltyTiers}ForPlan(plan)` (`server/storage/subscriptions.ts`) som faller tilbake til instans-felter hvis ingen mal. Lojalitet: `subscriptions.loyalty_streak_days_active` oppdateres ved hver fornyelse via `computePauseAdjustedStreakDays(subscriptionId, startDate, now, maxPauseDaysForLoyalty)` — pause ≤ `maxPauseDaysForLoyalty` (default 180 dager fra mal) bevarer streak (vinduet trekkes fra), pause > maks resetter til resume-tidspunkt. Leser `subscription_events.kind in ('paused','resumed')` med `created_at` (ikke `occurred_at` — schema har kun `created_at`). Multi-abo-rabatt: `multi_subscription_discount_rules` (PK + `front_id` + `min_active_subs` + `discount_mode in ('percent_off','fixed_off_ore')` + `value`). Pricing-engine teller via `countActiveSubscriptionsForCustomerOnFront(customerId, frontId, excludeSubscriptionId)` (inkluderer 'active' + 'paused' for symmetri med M-4) og finner høyest matchende `min_active_subs`; rabatten stackes ETTER lojalitet med `kind: "multi_sub"` i `PricingSubscription.appliedDiscounts`. Admin-UI: `/admin/nettbutikk/abo-maler` (`client/src/pages/admin/_shell/Abomaler.tsx`) med faner Maler/Multi-rabatt — fanen er sentralt i `ABO_HUB_TABS` (`HubTabs.tsx`). Routes: `/api/admin/subscription-plan-templates` + `/api/admin/multi-subscription-discount-rules` (CRUD, `requireAdmin` + `mutationLimit`). GET multi-rules: front-scopet admin (sessionFrontId satt og role !== "superadmin") MÅ sende `frontId`-query, ellers 400. PATCH validerer mot resulterende state (`effectiveMode`/`effectiveValue`, ikke bare patch-feltet) — endring av kun `discountMode` til `percent_off` validerer eksisterende `value` mot 0..100. UNIQUE-violation (23505) på (front_id, min_active_subs) returnerer 409 fra create/update.


- **DB Schema Drift:** `npm run db:push -- --force` is the canonical way to apply schema changes. `scripts/db-push-noninteractive.sh` handles this for automation. Avoid manual `psql` unless absolutely necessary; ensure changes are reflected in Drizzle schema files.
- **Drizzle DDL Limitations:** Column renames and complex schema changes can block `db:push`, sometimes requiring direct SQL `ALTER TABLE` statements. The `orders` table does not have an `updatedAt` column; do not include it in update operations.
- **Vite HMR isolation:** Vite HMR kjører på egen sti `/__vite_hmr` (med `clientPort: 443`, `protocol: "wss"`) i `server/vite.ts` for å dele HTTP-serveren med `/ws` og `/ws/orb-realtime` uten path-kollisjon. Tidligere `hmr: false` førte til at `@vite/client` poll-et og kjørte `location.reload()` i loop, som ga reload-crash i workspace-preview. Endring til full HMR-config med egen sti løser loopen og gjenoppretter HMR.
- **SSRF Guards:** External URL lookups include robust SSRF protection; `WOO_ALLOW_INSECURE_URL=true` or `STOREFRONT_DEPLOY_ALLOW_INSECURE=true` can bypass locally.
- **Webhook Secrets:** `RESEND_WEBHOOK_SECRET`, `STRIPE_WEBHOOK_SECRET`, and `KLARNA_WEBHOOK_SECRET` are crucial for webhook verification in production.
- **Klarna Webhooks:** Do not have signing; rely on a shared bearer token.
- **Twilio DLR:** Twilio DLR route is fail-closed; if `TWILIO_AUTH_TOKEN` is not configured, it returns 503 for unsigned requests.
- **Vipps Recurring:** `agreementId` must be present in subscription metadata for renewals.
- **Stripe API Versioning:** Avoid pinning `apiVersion` in the Stripe adapter; let the SDK pick up the default.
- **Tracking Event Kinds:** Use specific event kinds like `purchase_pixel` and `purchase_capi` for tracking, not generic `"purchase"`.
- **Tracking Firewall:** Checkout pipeline includes a tracking firewall that queues or discards tracking events based on fraud scores.
- **Rate Limiting:** Be aware of API rate limits for Twilio, Resend, Anthropic, and OpenAI.
- **Feature Flags:** Storefront features are controlled by per-front feature flags (`front_feature_flags` table).
- **Cache Invalidation:** Changes to products, product images, economics, or inventory require invalidating the `storefront-list-cache` for immediate reflection on the storefront.
- **AI Model Costs:** OpenAI GPT-4o usage can incur significant costs; monitor AI-powered features.
- **Admin CSS Isolation:** Global CSS in `client/src/index.css` applies luxury styling; admin-specific styling is scoped via `.admin-nerve-scope` to prevent leakage. Ensure `@source` directives in `client/src/index.css` correctly point to admin component files for Tailwind.
- **FFmpeg Concurrency:** FFmpeg render jobs are limited to 2 parallel executions to prevent server overload.
- **WooCommerce Config:** Environment variables are fallback; primary config is in the `sites` table.
- **Fraud Engine Column Update:** `composite_fraud_score` and `signature_match_ids` on `orders` are updated via raw SQL due to not being in Drizzle schema.
- **React Deduplication:** When integrating sandbox components, ensure React and related libraries are deduplicated to avoid `useContext` errors due to multiple React instances.
- **Connector Weekly Report:** Mandag 07:xx Europe/Oslo via `runHourlyTasks`; idempotent pr. ISO-uke i `automation_runs` (kind=`connector_weekly_report`). Konfig under `system_settings.CONNECTOR_WEEKLY_REPORT`. CSV-vedlegg sendes via `getResendClient()` (eksportert fra `server/email.ts`).
- **Cross-front auto-pause-tuning:** Tersklene for burst-detekteringen i `CrossFrontSyncIndicator` (klient-komponent i `client/src/components/admin/CrossFrontPublishDialog.tsx`) er ikke hardkodet — de hentes fra `system_settings.cross_front_auto_pause_tuning` (skjema i `server/services/cross-front-auto-pause-tuning.ts`). Telemetri lagres i `cross_front_auto_pause_events` og vises på `/admin/koblinger/auto-pause-innsikt` der superadmin også justerer terskler.
- **Pris-felter er ØRE i DB:** `orders.order_value` (og alle aggregater som summerer det — `totalRevenue`, `pendingRevenue`, `averageOrderValue`, `currency-breakdown.revenue`, `customers.total_revenue`) lagres som **øre** i databasen. WooCommerce-import gjør `Math.round(total*100)` (`server/services/store-import/index.ts:1020`). Frontend MÅ bruke `formatCurrency(amountInOre, currency)` (Task #1863, definert i `client/src/hooks/useAdminApi.ts` linje 2054) eller `formatOreAsKr()` for å vise disse verdiene som kroner. `formatNok()` er **deprecated** og viser tall rått — bruk kun for felter som er lagret som kroner uten `_ore`-suffiks (faktura.amount, accounting.totalAmount, adCampaigns.spend/budget — alle `integer` uten `_ore`). Schema-konvensjon: `_ore`-suffiks ⇒ ØRE, ellers ⇒ KR. **Unntak (Task #1938):** `sales_offers.subtotal_ex_vat`, `vat_total` og `total_inc_vat` lagres som **ØRE** selv uten `_ore`-suffiks — `NyOrdreModal.computeTotals` regner i øre (input multipliseres med 100), og `salesEngine.totalIncVat` i admin-tilbud-listen er derfor også ØRE. Bruk `formatCurrency()` på disse. De 11 admin-sidene som tidligere var listet her som buggy (Returbehandling, Kunde360Drawer, GlobalSok, KundeVerkstedet, HjemskjermRouter, MatrixCorePanel, _PulseToppen, RapportBygger, MarkedsPlassen, TrafikkKonvertering, Attribusjon) ble migrert til `formatCurrency()` som en del av Task #1863 og er nå korrekte. Audit kjørt 2026-05-09: alle gjenværende `formatNok`-bruk i admin (ca. 30 filer) er på KR-felter eller dividerer eksplisitt med 100 før kallet, så ingen aktive ØRE-bugs gjenstår.
- **Admin auto-oversetter (LLM-cache):** For nøkler hvor `en.json`-verdien fortsatt er identisk med `nb.json`-verdien (dvs. ikke ekte oversatt), kjører klient-postprosessoren `client/src/i18n/auto-translate.ts` ved hvert `t()`-kall. Den køer uoversatte nøkler, batcher (≤80) og POSTer til `/api/admin/i18n/auto-translate`. Server (`server/routes/admin-i18n-translate.ts`) sjekker `admin_i18n_translations` (PK: key+locale, kilde: nb), kaller OpenAI `gpt-4o-mini` for cache-miss, lagrer (UPSERT) og returnerer. Klienten injiserer via `i18n.addResource` og emitter `languageChanged` for re-render. Sessionsstorage hindrer gjentatte forsøk på samme nøkkel innen samme sesjon. Hver streng treffer LLM kun én gang globalt (på tvers av brukere). Tabellen opprettes idempotent via `ensureTable()` (samme mønster som `admin-home.ts`). Kun `en` støttes pr. nå; SUPPORTED_TARGETS i route-fila utvides ved nye språk. NB: Kilde-tekst lagres slik at endring i nb.json invaliderer cache automatisk.
- **i18n `t`-scope i admin (Task #1752):** Etter Task #1732 manglet 145 admin-komponenter `const { t } = useTranslation();` i scope, og en seinere automasjon hadde også injisert `useTranslation()` på `describe(...)`-callbacks i 7 test-filer (ulovlig — bare React-komponenter kan kalle hooks). Begge er nå reparert. Når du legger til `t("ns:key")`-kall i en admin-komponent: husk både `import { useTranslation } from "react-i18next"` og `const { t } = useTranslation()` — IKKE i `describe`/`it`-callbacks i tester (bruk literal-strenger der). Gjenstående test-rødt (Funksjoner, RapportBygger.filter-editor) er manglende nøkler i `nb.json` — egen i18n-progresjons-task.
- **Autopilot-styring i InnholdsAutomatikk (Task #1755):** Toggle, manuell trigg-knapp og kjørings-historikk er nå i `client/src/pages/admin/_shell/InnholdsAutomatikk.tsx` (NerveShell-siden, ikke den døde `InnholdSeksjon.tsx`-monolitten). Bruker hookene `useAutopilotConfig`/`useUpdateAutopilotConfig`/`useTriggerAutopilot` i `useAdminApi.ts` (linje ~2482). NB: Pga global `staleTime: Infinity` MÅ `useTriggerAutopilot.onSuccess` invalidere ALLE `/api/autopilot/runs?limit=N`-varianter via `predicate` — IKKE bare en hardkodet `limit=20`-key, ellers refetcher ikke kortet sin `useAutopilotRuns(5)`-liste etter manuell trigg.
- **Delt betalings-buss (CACHE_TRANSPORT):** Prod/staging-deploy MÅ kjøre med `CACHE_TRANSPORT=postgres-notify` så både `SharedCache` (cross-process cache-invalidering) og `paymentEventBus` (MCP long-poll for `tool_checkout_status`) router via Postgres `LISTEN/NOTIFY`. Uten flagget faller transporten tilbake til in-memory og en Stripe/Vipps-webhook som lander på node A vekker IKKE en agent som venter på node B. Flagget settes i `.replit` ved å wrappe deploy-`run` med `bash -c "CACHE_TRANSPORT=postgres-notify node ./dist/index.cjs"` (oppdater via `deployConfig()` — direkte `.replit`-edit er blokkert). Smoke-verifisering: send Stripe-webhook mot node A og bekreft at en MCP-`wait_ms`-klient mot node B returnerer < timeout med korrekt status; logg `PaymentEventBus remote <orderId> → <status>` på mottaker-noden er bevis på at NOTIFY ble levert cross-instans.
- **Scroll-engasjement:** Produkt-side scroll-dybde (`touchpoints.scroll_depth_max` der `page ~* '/produkt/<slug>'`) brukes som retargeting-signal (`reached_product_scroll_50/90` i `segment-service.ts`) og som re-rank-vekt i same-order-anbefalinger. Tjeneste: `server/services/scroll-engagement-service.ts`. Doks: `docs/architecture/scroll-engagement-signal.md`.
- **Lager-fundament multi-warehouse/3PL/suppliers (Task #1969):** Datamodellen er utvidet for L-2..L-5 (forecast, routing, transport/toll). Nye tabeller: `suppliers` (navn, land, default-transport-modi, lead-time-bånd min/max, valuta, incoterm), `threepl_partners` (migrert fra `system_settings.threepl_partners`, har FK `default_warehouse_id` til lageret partneren pakker fra), `inventory_settings_per_sku_warehouse` (safety_stock, reorder_point, max_stock, lead_time_days_override per SKU per lager). `warehouses` har fått `is_3pl`, `threepl_partner_id` (FK), `serves_countries TEXT[]`, `priority` (lavere = høyere), og `ship_from_*`-felter som overstyrer `SHIPPING_FROM_*`-env per lager. `purchase_orders` har fått `supplier_id` (FK, nullable for legacy), `transport_mode` (`air_express|air_freight|sea_freight|truck_eu`), `etd`/`eta`, `incoterm`, `customs_value_ore`, `customs_currency`. Sirkulær FK warehouses↔threepl_partners er løst med begge nullable + idempotent ALTER i `server/services/inventory-ext-ensure.ts`. Backfill: `npx tsx scripts/backfill-inventory-fundament.ts` (idempotent) — migrerer legacy 3PL-config og lager én default-supplier pr. unik `supplier_name` på eksisterende PO-er. `server/services/threepl/api-key-auth.ts` leser fortsatt fra `system_settings.threepl_partners`; bytte til ny tabell skjer i en senere task slik at denne forblir et rent fundament uten funksjonell regresjon.
- **Storefront-søk FTS (Task #2011, SS-1):** Server-side full-text-søk på `/api/storefront/v1/search` + `/search/suggest` (kontrakter i `shared/contracts/storefront-v1.ts`). `products` har fått `search_terms text` (Drizzle) + `search_vector tsvector GENERATED ALWAYS AS STORED` (DB-only, satt opp via `server/services/storefront-search-ensure.ts`) med vekter A=name/B=description/C=search_terms og `'norwegian'`-stemmer. GIN på vector + GIN trgm på `name`. Pipeline: `plainto_tsquery` først, `word_similarity()`-trigram-fall-back ved 0 treff (terskel 0.2). Genererte tsvector-kolonner kan ikke referere andre tabeller, så kategori-navn må denormaliseres til `search_terms` i SS-3. Produkt-katalogen er ikke front-scopet pr. nå (`frontId`-param er forberedt men no-op for produkter), men suggest-spørringer fra `search_analytics_events` ER front-scopet. `search_performed`-eventer på `/tracking/event` rate-limites til 30/min per (visitorHash + IP) via in-memory bucket — 429 ved overskridelse. SS-2 monterer UI; SS-3 gjør synonymer/tag-vedlikehold.
- **Kunde360 K-2 utvidelser (Task #1984):** Drawer (`client/src/pages/admin/_shell/Kunde360Drawer.tsx`) har nå tre nye faner — `helse` (HelsePanel: score-trend siste 90 dager fra `customer_health_history` + komponenter + neste-ordre/CLV/NPS-prediksjoner), `notater` (NotaterPanel: notater + oppgaver med pin/done/cancel) og `anbefalinger` (AnbefalingerPanel: AI-forslag via eksisterende `/api/admin/customers/:id/recommendations`). Inline send-epost/SMS-knapper i Aktivitet-fanen åpner samme `InlineMessageModal` som footer-knappene. Tag-chip editor i header (TagChipEditor) PATCH-er `/api/admin/customers/:id/tags`. Nye REST-endepunkter ligger i `server/routes/customer-extras.ts` (registrert i `server/routes.ts`): notes/tasks CRUD, health-current/history, loyalty-snapshot, subscription-summary, recent-cases, tags PATCH, send-sms POST. Hooks i `client/src/hooks/useAdminApi.ts` (`useCustomerNotes`, `useCustomerTasks`, `useCustomerHealth*`, `useCustomerLoyaltySnapshot`, `useCustomerSubscriptionSummary`, `useCustomerRecentCases`, `useCustomerRecommendations`, `useUpdateCustomerTags`, `useSendCustomerSms/Email`, `useMergeCustomers`). i18n-nøkler under `customers.drawer.{health,notes,tasks,recommendations,tags,send,merge,detaljer}` i `nb.json`; `en.json` fylles automatisk via LLM-cache (auto-translate). Merge-knapp i Sporing åpner `MergeDialog` som POSTer til eksisterende `/api/admin/customers/merge`. K-1-fundamentet (`customer_notes`, `customer_tasks`, `customer_health_history`) ligger i `shared/schema/customer-extras.ts`.
- **Søk SS-6 personalisering/AB/bot (Task #2016):** `searchAnalyticsEvents` har fått `language` (nb/en/other), `abVariant` (`<expId>::<variantKey>`) og `botFlagged` (bool). Nye tabeller: `search_ab_experiments` (varianter som JSONB med valgfrie `weights`-tall, `traffic_split` 0..100, status `draft|active|paused|archived`, Zod krever minst én `control`-variant) og `search_bot_flags` (UNIQUE per (front_id, visitor_hash)). Re-rank: `server/services/search-personalization.ts` bygger kontekst fra siste-30d kategori-views (`storefront_product_events.event_name='view_item'`) + RFM-segment, klamper score-multiplikator til 0.85..1.15 og applies kun når personalized-vekten i variant-konfig er > 1. AB-tildeling er deterministisk (SHA1 av `experimentId|visitorHash` mod 100) — samme visitor får samme variant for hvert eksperiment, og `traffic_split=0` ekskluderer alle. Bot-deteksjon: `recordSearchAndCheckBot()` holder 5-min sliding window per visitor (in-mem + SharedCache for cross-process), flagger ved >50 unike normaliserte spørringer, persisterer UPSERT til `search_bot_flags`. Bot-flaggede events får `bot_flagged=TRUE` og ekskluderes fra alle aggregater (`AB-rapport`, `languages`, `by-front`). Språk: `franc-min` + æøå-heuristikk for korte spørringer (< 10 tegn faller tilbake til regex). Trending: `getTrendingSearchQueries(frontId, n=5)` cacher topp-N siste 24t i SharedCache med 5-min TTL og filtrerer bot-events. Endpoints: `GET /api/storefront/v1/search/trending`, `GET/POST/PATCH/DELETE /api/admin/search-ab-experiments`, `GET /api/admin/reports/search-ab`, `GET /api/admin/search-bot-flags` (+ DELETE for un-flag), `GET /api/admin/reports/search-analytics/by-front` (superadmin-only — front-bundet admin får 403), `GET /api/admin/reports/search-analytics/languages`. Admin-UI: nye faner `AB-test` og `Bot-flagg` i `Sokeanalyse.tsx`. Multi-front-isolasjon: alle CRUD/list-endpoints respekterer `currentSessionFrontId(req)` + `userCanAccessFront()`; `by-front`-aggregatet er eksplisitt blokkert for front-bundet admin. Tester: `server/services/search-ss6.test.ts`.
- **Artikkel-scroll-engasjement (Task #1514):** Speiler produkt-scroll-mønsteret (Task #921 + #1411) for blogg-/artikkel-sider. Storefront fyrer `view_article` (én gang per mount) og `view_article_scroll` (50 % / 90 %, én gang per terskel per mount) fra både `artifacts/storefront-template/src/pages/Article.tsx` (via `useTracking`) og `artifacts/storefront-royal-tan/src/pages/Article.tsx` (via `sdk.trackEvent` direkte — royal-tan har ingen useTracking-hook). Server gater på `STOREFRONT_ARTICLE_EVENT_NAMES` i `server/routes/storefront-v1.ts` og persisterer til `storefront_article_events` (egen tabell, `article_slug` i stedet for `product_slug`). Threshold serialiseres inn i `event_name` som `view_article_scroll_50`/`_90` — samme prefiks-trick som `view_item_scroll_*`. Aggregat: `getArticleScrollEngagement(days, opts)` i `storefront-analytics.ts`, eksponert via `/api/analytics/article-scroll-engagement`. Admin-panel: `ArticleScrollEngagementCard` i `client/src/pages/admin/_shell/InnholdsAutomatikk.tsx` (gjenbruker bouncer-flagget: `views ≥ 20 && scroll50Rate < 0.3`).

## Pointers

- **AI Prompt Templates**: `server/services/ai-prompts-store.ts`
- **Multi-Front Architecture Documentation**: `docs/architecture/00-overview.md`, `01-multi-front.md`, `02-data-model.md`
- **Checkout Pipeline Design**: `docs/architecture/03-checkout-pipeline.md`, `07-fraud-and-identity.md`
- **Email & Withdrawal Architecture**: `docs/architecture/03b-email-and-withdrawal.md`
- **Invoice Lifecycle**: `docs/architecture/04-invoice-lifecycle.md`
- **3PL Integration**: `docs/architecture/05-3pl-integration.md`
- **Accounting Principles**: `docs/architecture/06-accounting.md`
- **Storefront vs. Admin Decoupling**: `docs/architecture/14-front-vs-admin.md`
- **Satisfaction Survey Design**: `.local/analyse-tilfredshet-undersokelse-2026.md`
- **Test Command**: `bash scripts/run-tests.sh` (runs all server and storefront tests)
- **Test-DB-guard:** `scripts/run-tests.sh` avbryter med exit 2 hvis `DATABASE_URL` peker på en DB hvis navn ikke inneholder `test`/`_test`/`ci`/`vitest`. Integrasjonstestene skriver ekte rader (Ola-ordre, `customer-fallback-…@test.local`-kunder, `…@example.test`-nyhetsbrev) som ellers forurenser dev-DB-en. Override med `ALLOW_TEST_AGAINST_NON_TEST_DB=1` (ikke anbefalt). Provisjon en egen test-DB for å kjøre testene.