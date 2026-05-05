# Royal Tan Command Center

## Overview
Royal Tan (betakaroten.plus) is a luxury e-commerce platform in Norway for subscription-based beta-carotene supplements. It aims to maximize conversion and streamline operations through a public website, an administrative dashboard (MatrixCORE Admin), an external ad partner portal (Vita Pura Ads Portal), and a mobile admin interface. The project emphasizes advanced AI for content generation, multi-platform ad tracking, customer intelligence, fraud detection, and an interactive voice-enabled AI assistant to dominate the luxury supplement market.

## User Preferences
- Preferred communication style: Simple, everyday language (Norwegian)

## System Architecture

### Frontend
- **Framework**: React 19 with TypeScript and Vite 7.
- **Styling**: Tailwind CSS v4, integrated with shadcn/ui. Public pages use a dark/gold luxury theme; admin uses a white/stone palette with strict design (no rounded corners, no shadows, stone colors, no blue accents).
- **State Management**: TanStack React Query.
- **Routing**: wouter.
- **Admin Module Loading**: Eager import (not lazy) due to Vite 7 dynamic import incompatibility with the admin module's dependency graph. Other pages use `lazy()` for code splitting.
- **Bundle Splitting**: Vite `manualChunks` isolates heavy libraries into named vendor chunks (`vendor-recharts`, `vendor-tiptap`, `vendor-framer-motion`) for better caching and build visibility. @dnd-kit is now used client-side from `client/src/components/admin/ProductImagesPanel.tsx` (Task #898). Remotion is not imported client-side. TensorFlow.js is server-only.
- **Rich Text Editor**: Tiptap (isolated in `vendor-tiptap` chunk).
- **Data Visualization**: Recharts + D3 (isolated in `vendor-recharts` chunk).
- **Animations**: Framer Motion (isolated in `vendor-framer-motion` chunk).
- **Drag & Drop**: @dnd-kit (`@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`) — first client-side use is `ProductImagesPanel` for å sortere produktbilder (Task #898).
- **Video Processing**: Remotion (server-side only, not in client bundle).

### Backend
- **Runtime**: Node.js with Express and TypeScript.
- **AI Integration**: Anthropic Claude for content/ad generation with automatic OpenAI GPT-4o fallback for failures. OpenAI GPT-4o powers the Orb AI assistant and advanced analytics. Central `ai-provider.ts` manages AI calls, tracks provider status, and sends admin notifications.
- **Machine Learning**: TensorFlow.js for conversion prediction and ml-kmeans for visitor clustering.
- **Modular Structure**: Organized into 46 modular route files, 9 business logic services, 4 specialized engine files, and 5 job modules.

### Data Storage
- **ORM**: Drizzle ORM with PostgreSQL.
- **Schema**: 6 domain-specific files (`core`, `orders`, `content`, `marketing`, `system`, `intelligence`).
- **TypeScript Aliases**: `@/` for client source, `@shared/` for shared code.
- **Order line items**: `order_items` table (in `shared/schema/orders.ts`) stores per-product breakdown (`order_id`, `product_id`, `product_name`, `product_slug`, `quantity`, `unit_price`). Snapshot fields keep historical accuracy if a product is renamed/removed. `/api/analytics/top-products` aggregates units/revenue from `order_items` joined to `orders`, so per-SKU sales stay correct as the catalog grows beyond a single product.

### Core Features
- **E-commerce**: Single-product subscription, automated order processing, fraud detection, WooCommerce integration, CLV/RFM analysis, abandoned cart recovery via SMS, Norwegian phone/address lookup.
- **Tracking & Attribution**: Dual-layer visitor/session ID tracking. Integrates Meta Pixel/CAPI, Google Ads/GA4 Enhanced Conversions, and internal tracking (GeoIP, device, VPN, multi-touch attribution). Includes partner tracking.
- **AI Systems**:
    - **Orb AI Assistant**: GPT-4o powered admin copilot with 18+ tools, voice support, memory, and proactive notifications.
    - **Content Production**: Claude-based generation of Norwegian SEO articles with GEO-optimization and dual SEO+LLM scoring. Auto-tracks article keywords (searchPhrase + keywords) in the keyword monitoring list when articles are published.
    - **Kreativt Verksted (Creative Studio)**: 5-step AI-driven ad production wizard for image and video creation, compositing product photos onto AI-generated scenes. Video creation includes template selection, format, duration, and FFmpeg rendering with text overlays.
    - **Creative Intelligence Engines**: Structured AI pipeline for sophisticated ad creative generation, optimization, EFSA compliance, and brand consistency.
    - **Brand Gallery v2**: Intelligent media library with hierarchical categorization, AI auto-analysis (color, quality, object detection, tags), advanced UI, and partner portal asset access.
    - **Multi-Motor Generation & Quality Gate**: Engine system for 4 image and 2 video engines. Features GPT-4o vision-based quality evaluation on 6 axes with configurable thresholds, auto-regeneration, and admin UI for engine management.
    - **Bilde-AI 2.0 (Visual Engine V2 for Articles)**: Per-H2-section image generation with 3 parallel variants, critic-AI scoring (relevance/brand-fit/authenticity), embedding-based deduplication via cosine similarity against the last 50 published images, and brand-DNA aware prompts. Variants stored in `image_variants` table with quality scores; UI in ContentReviewPage "Bilder" panel allows swapping between candidates with similarity warnings. Flag-based rollout via `pipelineSettings.useVisualEngineV2`; falls back to Pexels on failure. Costs logged as `image_generation_v2`.
    - **Comprehensive Brandbook System**: Auto-scrapes betakaroten.plus (7 pages) to extract colors, fonts, copy, CTAs, headings, and uses AI to generate a complete 11-section brandbook: Merkevare-DNA, Distinctive Brand Assets (Fame/Uniqueness grid), Fargesystem (with WCAG contrast), Typografi, Visuell stil, Merkevare-stemme (tone spectrum + channel cards), Innholdsrammeverk, Kreativ-matrise (Hook × Vinkel × Format × Persona), Fatigue-forebygging, Plattformretningslinjer, and Målgrupper (ICP). Admin page at Kreativ Intelligens → Brandbook.
    - **AI Visibility Dashboard**: Monitors brand presence across AI search engines (GPT-4o, Claude) and traditional SERP. Tracks AI Visibility Score, Share of Voice, citations, mentions, competitor rankings, and SERP positions.
    - **Ads Analysis**: GPT-4o-mini for campaign scoring and recommendations.
    - **Performance Analytics**: Demographic tracking, creative × audience matrix, creative fatigue detection, landing page attribution, AI-powered targeting suggestions, and automated weekly reports.
    - **Creative Feedback Pipeline**: Reviewers rate generated ad creatives 1–5 with optional notes per variant directly in Markedsføring → Annonser → variant-kortet. Stored in `creative_feedback` table (creative_id, variant_id, rater_id, rating, notes, judge_score/notes/model). `POST /api/ai/creative/feedback` saves the rating and (when `runJudge` ≠ false and OPENAI_API_KEY is set) calls GPT-4o as a "kreativ direktør" judge that returns a 0–10 score + JSON-parsed notes; `GET /api/ai/creative/feedback?creativeId=...` returns the entries plus aggregate (count/avg rating/avg judge score/histogram).
    - **Rapportverkstedet**: Natural language to visual report generation.
    - **Prediction Engine**: Real-time conversion probability and visitor clustering.
- **Campaign Page Engine (Kampanjeside-motor)**: AI-powered generation of 3 template types (Conversion LP, Native Advertorial, Editorial Review) with dynamic routing, JSON rendering, message-match validation, A/B testing, UTM tracking, SEO metadata, and conversion element checks.
- **Article → Campaign Automation**: Automatically generates campaign drafts with AI-generated ad angles and copy for Facebook and VG Native when an article is published.
- **Admin Panel (MatrixCORE)**: Customizable dashboard with modules for sales, articles, content automation (Autopilot), marketing, Creative Intelligence, ads partner management, and analytics. The Analyse section includes dedicated SEO Rapport and LLM Rapport pages with KPIs, trend charts, and detailed breakdowns alongside the full SEO audit tab.
- **Kunde-Hub (Customer Hub)**: Dedicated 360° customer profile at `/admin/salg/kunder/:id` with header KPIs (RFM/CLV/orders/dates), 5 tabs (Profil, Ordrehistorikk, Sporings-tidslinje, Kommunikasjon, AI-anbefalinger) and a tools sidebar (send e-post via Resend, eksport CSV, slå sammen duplikater, manuell RFM-justering, blokker/avblokker). Cross-session timeline aggregates orders + visitor sessions/touchpoints/page views/funnel events. Customer table rows and OrderDetailDialog deep-link to the hub.
- **Ads Partners System**: Admin-side partner and campaign management with a dedicated external portal (Vita Pura branded) for tracking, reports, and read-only brand gallery access.
- **Content Pipeline (Autopilot)**: Automated content generation from keyword research to publication, SEO scoring, and internal linking. Features a 4-tab interface, Kanban board, AI experiment system for A/B testing content strategies with automatic rollback, and proactive AI suggestions.
- **Weekly Autopilot & Intelligent Targeting**: Configurable scheduler for full production flow (analysis → brief → asset generation → quality gate → review). Includes intelligent targeting, segment-informed brief generation, and admin review queue.
- **Review System**: Product reviews (`/erfaringer`) with a 3-step wizard (emoji, star rating, interview interest) and video reviews (`/videoomtale`) with submission forms, rewards, and admin management.
- **Article Hub** (`/admin/innhold/[id]`): Consolidated per-article workspace with tabs (Innhold, Bilder, SEO, Kilder, Lenker, Ytelse, AI-historie, Varianter, Review) and persistent right sidepanel. The sidepanel hosts Kvalitets-AI (CriticResult-based score circles + weakness list with per-item "Fiks med AI" buttons that regenerate only the affected segment), per-article overrides on `content_plan_items` (tone/length/audience/image-count/internal-link-count/widget-set/external-sources/variants-count) that take precedence over `pipeline_settings` defaults during generation, and AI-handlinger (generate 2-3 variants, regenerate based on weaknesses). Variants tab supports preview + apply. Endpoints: `/api/admin/article-hub/:id` (GET bundle, PATCH overrides), `/critic`, `/fix-segment`, `/variants`, `/regenerate`. ContentReviewPage is embedded as the Review tab; legacy `/admin/review/:id` route preserved.
- **Real-Time Capabilities**: WebSocket server for events (orders, visitors, content, fraud, Orb notifications) and OpenAI Realtime API for Orb's voice. Vite HMR disabled (`hmr: false` in `server/vite.ts`) to avoid WebSocket upgrade conflicts with `/ws` and `/ws/orb-realtime` servers.

## Performance Optimizations
- **Startup DDL**: All `ensure*Table()` checks run in parallel via `Promise.all()` instead of sequentially, reducing boot time.
- **Performance Indexes**: Created in parallel; includes `sessions(visitor_id, last_seen)`, `orders(status)`, `orders(created_at)`.
- **DB Query Optimization**: `getArticleStats`, `getOrderStats`, `getCustomerStats`, `getNewsletterStats` use SQL aggregation (`count(*) filter`, `sum()`) instead of fetching all rows into JS memory.
- **Scheduler Parallelism**: Quick tasks run via `Promise.allSettled()` so one slow/failing task doesn't block others.
- **Article views**: `incrementArticleViews` is fire-and-forget (not awaited) on the read endpoint to avoid blocking response.
- **Cache headers**: `/api/categories/tree` has `Cache-Control: public, max-age=300`.

## External Dependencies

### Third-Party Services
- **PostgreSQL**: Primary database.
- **Anthropic Claude**: AI for content and ad generation.
- **OpenAI GPT-4o**: AI for Orb assistant and advanced analytics.
- **WooCommerce**: E-commerce fulfillment. Tilkoblings-credentials lagres primært i `sites`-tabellen (`woo_consumer_secret` peker til `vault://...`-marker, ekte secret krypteres i SecretStore med connectorId `woo-site:<siteId>`). `WOOCOMMERCE_URL`/`WOOCOMMERCE_CONSUMER_KEY`/`WOOCOMMERCE_CONSUMER_SECRET` env-variabler er fortsatt støttet som fallback, men kan deaktiveres via `site_settings` key `woocommerce.env_disabled`. Aktiv tilkobling administreres fra Koblinger-hub > Oversikt (panel «WooCommerce — TILKOBLET/IKKE TILKOBLET») via 6 endepunkter under `/api/admin/woo/*` (status, test, connect, sites/:id/disconnect, disconnect-env, reconnect-env). Disconnect setter `is_active=false` + nuller credentials på rad — historikk (ordrer/produkter/sync-logger/webhooks) beholdes intakt. Wizard-en har 3 steg (intro med WP-veiledning → creds-form → test/lagre) og kjører `wc/v3/system_status` mot URL-en for å validere før lagring. Kun én aktiv woo-site av gangen. **Connect-flyten** er trefaset for å unngå outage: (1) opprett ny rad inaktiv + skriv secret + roundtrip-verifiser — gammel kobling intakt hvis dette feiler, (2) atomisk DB-cutover i transaksjon (deaktiver gamle + aktiver ny), (3) best-effort opprydning av gamle secrets. Prosess-lokal mutex serialiserer samtidige connect-kall. **SSRF-guard** i både `/test` og `/connect`: krever `https://`, blokkerer literal localhost/private IPv4 (10/8, 127/8, 169.254/16, 172.16-31, 192.168/16)/IPv6 (::1, fe80::/10, fc/fd, IPv4-mapped) og `.local`/`.internal`-suffiks; gjør i tillegg `dns.lookup(all=true)` og avviser hostname som resolverer til private områder; setter `redirect: 'manual'` på fetch og avviser 3xx for å hindre redirect-bypass. Kan omgås i utvikling via `WOO_ALLOW_INSECURE_URL=true`.
- **Facebook CAPI**: Conversion tracking.
- **Google Ads API**: Enhanced conversions.
- **Google Analytics 4**: Web traffic analytics.
- **Google Search Console**: SEO performance.
- **DataForSEO**: Keyword research.
- **Resend**: Transactional email.
- **Twilio**: SMS.
- **Brave Search**: Web search for Orb AI.
- **Pexels**: Stock images.
- **Object Storage**: Media asset management.
- **PostNord Shipping API**: Frakt-/returetiketter (Task #611). Konfigureres med `POSTNORD_API_KEY`, valgfritt `POSTNORD_API_BASE_URL` (default `https://api2.postnord.com`), `POSTNORD_SERVICE_CODE` (default `19`), `POSTNORD_SANDBOX=1` for test.
- **Bring (Mybring) Shipping API**: Alternativ frakt-/returetikett-leverandør (Task #611). Konfigureres med `BRING_API_UID`, `BRING_API_KEY`, `BRING_CUSTOMER_NUMBER`, valgfritt `BRING_API_BASE_URL` (default `https://api.bring.com`), `BRING_PRODUCT_CODE` (default `PAKKE_I_POSTKASSEN`), `BRING_SANDBOX=1`. Begge adapterne faller tilbake til en deterministisk stub-modus uten ekte API-kall hvis nøklene ikke er satt — slik at dev/test-flyten alltid leverer et tracking-nr og en placeholder-PDF. Default-avsenderadresse styres av `SHIPPING_FROM_NAME/STREET/ZIP/CITY/COUNTRY/EMAIL/PHONE`, `SHIPPING_DEFAULT_CARRIER` (postnord|bring) og `SHIPPING_DEFAULT_WEIGHT_GRAMS`. Implementert i `server/services/shipping/{types,util,postnord-adapter,bring-adapter,index}.ts`. Kunde-portalens retur-flyt (`POST /api/customer-portal/returns`) bestiller nå en ekte returetikett, lagrer `tracking_number`/`shipping_label_url` på `withdrawal_requests`-raden, og setter `carrier_state` til `label_issued` eller `label_failed` (med `Hent ny fraktlapp`-knapp via `POST /api/admin/withdrawals/:id/retry-label`). Admin-ordredialogen (`OrdersTab-detail.tsx`) har et nytt Frakt-panel som viser eksisterende lapp/sporing eller `Generer fraktlapp`-knapp (`POST /api/admin/orders/:id/shipping-label`, idempotent). Sporings-URL bygges via `https://sporing.posten.no/sporing?KOLLINUMMER=...` (PostNord) og `https://tracking.bring.no/tracking/...` (Bring). Vekt hentes fra produktdata (sum av `products.weightGrams * orderItems.quantity`) og faller tilbake til `SHIPPING_DEFAULT_WEIGHT_GRAMS` (default 500g).
- **SMS-varsel ved fraktlapp (Task #629)**: Etter at e-posten med fraktlapp er sendt (både utgående ordre via `POST /api/admin/orders/:id/shipping-label` og retur via `POST /api/customer-portal/returns`), forsøker serveren å sende et SMS-varsel via Twilio i tillegg. To nye kinds — `shipping_label_ready_sms` og `return_label_ready_sms` — defineres i `server/sms-templates-defaults.ts` (norske defaults med tracking-URL). Dispatcher i `server/services/sms/dispatcher.ts` håndterer: idempotens via UNIQUE-indeks `sms_outbox_order_kind_uq` på (`related_order_id`, `kind`) i nytt `sms_outbox`-table (mirror av `email_outbox`); samtykke-sjekk mot `consent_log` (skipper hvis `transactional` eller `marketing` eksplisitt er false — manglende samtykke tolkes som "tillatt"); Twilio-send med `statusCallback` og speiling til `sms_log`/`communication_log`. SMS-feil kastes aldri ut av handleren (kun `logger.warn`) — e-posten forblir den primære kanalen.

### Key NPM Packages
- **UI Components**: `@radix-ui/*`, `lucide-react`, `recharts`, `react-filerobot-image-editor`, `framer-motion`, `@dnd-kit/*`, `cmdk`.
- **Editor**: `@tiptap/*`.
- **Database**: `drizzle-orm`, `drizzle-zod`, `pg`, `connect-pg-simple`.
- **Image/Video Processing**: `sharp`, `remotion`, `@remotion/renderer`, `fluent-ffmpeg`. FFmpeg render jobs use a concurrency-limited queue (max 2 parallel, `server/video/render-queue.ts`).
- **AI/ML**: `@anthropic-ai/sdk`, `openai`, `@tensorflow/tfjs`, `ml-kmeans`.
- **Security**: `bcryptjs`, `express-rate-limit`, `dompurify`.
- **PDF Generation**: `pdfkit`.
- **Web Scraping**: `puppeteer`.
- **Geo/Device Detection**: `geoip-lite`, `ua-parser-js`.
- **File Uploads**: `@uppy/core`, `@uppy/aws-s3`, `multer`.
- **Data Export**: `archiver`, `xlsx`.
## Kampanje-Hub & Driftsoversikt (Apr 2026)
Per-campaign control hub at `/admin/markedsforing/kampanjer/:id` (`KampanjeHub.tsx`) with header KPIs, 6 tabs (Annonser, Landingssider, Tilknyttede artikler, A/B-tester, Målgrupper, Ytelse-tidsserie), tools sidepanel and bidirectional article↔campaign linking via the `campaignArticleLinks` join table (see `shared/schema/marketing.ts`). System-wide flow visualisation lives at `/admin/markedsforing/drift` (`DriftsoversiktPage.tsx`) — custom SVG Sankey of Landing → Kampanje → Artikkel → Ordre with node drilldown. Backend lives in `server/routes/campaign-hub.ts` (registered in `server/routes.ts`); endpoints: `GET /api/admin/marketing-center/campaigns/:id/hub`, `GET|POST|DELETE /api/admin/marketing-center/campaigns/:id/articles[/:aid]`, `GET /api/admin/marketing-center/articles/:id/campaigns`, `GET /api/admin/marketing-center/drift/sankey`, `GET /api/admin/marketing-center/drift/drilldown`. Campaign rows in `KampanjerDashboard` now navigate to the hub.

## Replenishment-prediksjon (Task #818, Mai 2026)
Proaktive "tomt-snart"-varsler 5–10 dager før forventet utløp, med ferdig handlekurv-lenke. Ny tabell `replenishmentPredictions` i `shared/schema/admin-modules.ts` (migrasjon: `migrations/0021_replenishment_predictions.sql`), ny detektor `detectProactivePatterns` i `server/services/reorder-pattern-detector.ts`, signert HMAC-token (`server/services/replenishment-token.ts` — fail-closed i produksjon hvis ingen secret er satt) og `server/services/replenishment-service.ts` med daglig generator (kalt fra `server/scheduler/index.ts`), `consumePrefill` (atomisk consume + payload), `lookupPrefill` (read-only preview) og admin-helpere `listPredictions`/`sendPredictionNow`/`skipPrediction`. Pris hentes alltid live fra katalogen via `getStorefrontProductBySlug` — `lastUnitPriceMinor` er KUN cache for admin-visning. E-post-kanalen markeres som sendt kun når dispatcher-status er `sent` (e-post-malen `replenishment_prediction` er registrert i `email-templates-defaults.ts` + SMS-mal i `sms-templates-defaults.ts`). Throttling: skipper kunder med fersk reorder-invitasjon (14 d), nylig ordre (7 d) eller eksisterende prediksjon (14 d cooldown). Admin-side `/admin/nettbutikk/tomt-snart` (`TomtSnart.tsx`) viser bucketer 0–7 / 8–14 / 15–30 / senere med "Send nå" og "Hopp over". Storefront-side `/forhandsfyll/:token` (`Forhandsfyll.tsx`) gjør én POST mot `/used` (atomisk consume), fyller `sessionStorage`-kurven og redirecter til `/kasse`. Begge gates av feature-flagget `replenishment_prediction` (default off, per front) og admin-pagen `page:tomt-snart` (default off). Routes: `GET /api/storefront/v1/replenishment/prefill/:token` (preview), `POST /api/storefront/v1/replenishment/prefill/:token/used` (consume + payload), `GET/POST /api/admin/replenishment/predictions[/...]`. Tester: `replenishment-token.test.ts`, utvidet `reorder-pattern-detector.test.ts`, `Forhandsfyll.test.tsx`.

## Database Schema Sync — Blueprints (Apr 2026)
`shared/schema/content.ts` is the source of truth for `topic_clusters` and `article_blueprints`. These tables were previously created ad-hoc with psql because `npm run db:push` blocked on a rename prompt. The canonical structure is now captured in `migrations/0003_blueprints_and_visual_engine.sql` (idempotent — uses `IF NOT EXISTS` and `DO $$ BEGIN ... EXCEPTION WHEN duplicate_object`). The same migration: (1) creates `topic_clusters` and `article_blueprints` with all FKs and indexes, (2) adds the `pipeline_settings.use_visual_engine_v2` / `visual_engine_v2_variants` / `visual_engine_v2_similarity_threshold` columns referenced by the scheduler, and (3) adds the per-item override columns to `content_plan_items` that drive blueprint generation (`tone_override`, `target_audience_override`, `article_length_override`, `image_count_override`, `internal_link_count_override`, `widget_set_override`, `external_sources_override`, `variants_count`, `pillar_article_id`, `cluster_role`) plus the matching FK and `content_plan_items_pillar_idx`. After this, `npm run db:push -- --force` no longer prompts for the blueprint tables and the scheduled publishing job stops failing with `column "use_visual_engine_v2"/"tone_override" does not exist`. Note: other unrelated tables in `shared/schema/content.ts` (e.g. `image_variants`) are still missing in the DB and continue to trigger Drizzle rename prompts; sync those in dedicated tasks.

## Automation runtime — admin-modulene kjører faktisk (Task #636, Mai 2026)
Tidligere var SmsFlows / InnholdsAutomatikk / RapportBygger / AutomatiseringsBygger ren CRUD: rader ble lagret i Postgres, men ingenting ble noensinne utløst. Task #636 introduserer en runtime-engine og en gjennomgående run-history slik at status-pillene i admin er sannferdige.

**Nye tabeller** (`shared/schema/admin-modules.ts`, applisert via `npm run db:push -- --force`):
- `automation_runs` — felles run-history: `kind` (`sms_flow` | `content_pipeline` | `report_definition` | `automation_flow` | `ai_pulse`), `referenceId`, `frontId`, `status` (`running`/`completed`/`failed`/`skipped`), `startedAt`, `finishedAt`, `errorMessage`, `details` jsonb. To indekser: `(kind, reference_id, started_at)` og `front_id`.
- `automation_flows` — visuell flow-bygger: `nodes`/`edges`/`settings` jsonb, `trigger`, `isActive`, `lastRunAt`. Brukes av AutomatiseringsBygger.
- `report_definitions.is_active` + `report_definitions.next_run_at` (med `next_run_idx`) for skedulert rapport-utsending.

**Server-runners** (`server/scheduler/*-runner.ts`, alle wrappet i `Promise.allSettled` fra `runQuickTasks` i `server/scheduler/index.ts`):
- `sms-flows-runner.ts` — plukker opp `sms_flows.isActive=true` og itererer trigger-spesifikke matches: `order_created` (siste 24t) og `cart_abandoned` (`abandoned_carts` globalt — har ingen `frontId`-kolonne). Hver match går gjennom `queueFlowStep` (UNIQUE `(related_order_id, kind)` for idempotens) og `dispatchOutboxRow` (kaller `sendGenericSms` fra `server/sms.ts`, oppdaterer `sms_outbox.status` til `sent`/`failed` med `attemptCount`/`lastError`/`sentAt`). For cart-abandoned settes `smsSent=true`/`smsSentAt` etter vellykket Twilio-svar. Run markeres `failed` (m/ admin-varsel) hvis ALLE forsøk feilet, ellers `completed` med per-kategori-tellere (`queued`/`sent`/`failed`/`skipped`).
- `content-pipelines-runner.ts` — itererer aktive `content_pipelines` matchet på trigger-cadence (`weekly`/`ukentlig` ⇒ 7d, `hour` ⇒ 1t, default ⇒ 24t, `manual` ⇒ aldri). Plan-item-claim: `recentlyProcessedPlanItemIds()` leser siste 7 dagers `automation_runs.details->>'planItemId'` og ekskluderer dem via `notInArray` slik at to pipelines ikke racer på samme rad. `low`/`lav`-triggere filtrerer ekstra på `estimatedTraffic <= 50`. Kaller eksisterende `processContentPlanItemById`. (Plan-items mangler `frontId`-kolonne — full per-front-isolasjon krever schema-endring, oppfølger #642.)
- `report-definitions-runner.ts` — itererer `report_definitions.isActive=true` der `schedule IS NOT NULL` AND `schedule != 'manual'` AND (`nextRunAt IS NULL` OR `nextRunAt <= now`). Manual/null ekskluderes for å unngå perpetual re-run når `nextRunFromSchedule()` returnerer null. Kjører `dataSource` (`orders` | `articles`) mot Drizzle og dispatcher i format dictert av `def.format`: `csv` (vedlegg), `html` (inline tabell, ingen vedlegg), `pdf` (PDFKit-generert vedlegg). Oppdaterer `lastSentAt` + `nextRunAt` basert på `daily`/`weekly`/`monthly`.
- `automation-flows-runner.ts` — leser `automation_flows.isActive=true` og parser `nodes`/`edges` til en `FlowGraph`. Trigger-noder eksponerer downstream-actions via BFS over edges. Action-typer som er implementert: `send_email` (kaller `services/email/automation-email.ts` → Resend), `send_sms` (kaller `sendGenericSms`), `log` (no-op for audit). Kontekst-templating: `{firstName}` / `{orderNumber}` / `{email}` / `{phone}` interpoleres fra ordre/cart. For `order_created` itereres siste 60 min ordre (filtrert på `flow.frontId` hvis satt). Run-status er ærlig: `failed` hvis NOEN action feilet, m/ admin-varsel + per-action `executed`-array i details. Eksponerer `runAutomationFlowNow(flowId)` for manuell "Kjør nå"-trigger fra UI. Hvis flowen ikke har noder ennå (kun trigger valgt), faller den tilbake til match-count-evaluering for ærlig "evaluert"-status.

**Run-history wrapper**: `server/services/automation/run-history.ts` eksporterer `startRun(...)` (insert m/ status=`running`) + `finishRun({ runId, status, error?, details? })`. Ved `status=failed` kalles `createAdminNotification('automation_failed')` (lagt til i `NotificationType`-enum) automatisk slik at varsler-bjella i NerveShell viser kjørings-feil i sanntid.

**AI-pulse pre-warm cron**: `runAiPulsePrewarm` i `server/scheduler/index.ts` kjører fra `runHourlyTasks`, sjekker mot `Intl.DateTimeFormat('Europe/Oslo')` om det er kl. 05, itererer alle `fronts.isActive=true`, og kaller `regenerateInsight(front.id)` (BuildOptions støtter kun `{ now? }`). Resultatet er at AI-pulsen er ferdig pre-warmet før norske admins logger inn om morgenen.

**Auto-trigger av computeRunSuggestions**: `server/services/automation/post-run-suggestions.ts` (`generateSuggestionsForRun`) hookes inn i alle 3 schedule_run-completion-sites i `server/scheduler/content-generation.ts` (linje 309/777/920). Forslagene blir tilgjengelige i InnholdsAutomatikk uten manuell trigger.

**API-flate** (`server/routes/admin-modules.ts`, alle bak `requireAdmin`): `GET/POST/PATCH/DELETE /api/admin/automation/flows`, `POST /api/admin/automation/flows/:id/run`, `GET /api/admin/automation/runs?kind=&referenceId=&limit=`. Run-history-endepunktet tar valgfri `kind` + `referenceId` slik at hver admin-side kan hente "siste kjøring per rad" for sin status-pille.

**Klient** (`client/src/hooks/useAdminApi.ts`): `useAutomationFlows`, `useAutomationRuns`, `adminModulesApi.runAutomationFlow`, m/ `AutomationFlowRow` og `AutomationRunRow` typer. SmsFlows.tsx, InnholdsAutomatikk.tsx og RapportBygger.tsx slår opp `lastRunByX` Map fra `useAutomationRuns({ kind: '...', limit: 100 })` og rendrer en ekstra StatusPill ("Sist OK"/"Sist feilet"/"Sist hoppet over"/"Kjører") ved siden av eksisterende status-indikator. Ny side: `client/src/pages/admin/_shell/AutomatiseringsBygger.tsx` (registrert som `autobygger` i `HUB_ROUTES.matrixcore`) gir CRUD + "Kjør nå" + run-history-tabell for visuelle flows.

**Convention**: Status-pillene i `_shell.tsx` aksepterer ikke `data-testid`-prop direkte; testID-er settes på en wrapper (`<span data-testid="..."><StatusPill ...></span>`) for stabile selectors.

## Unified Automation Wizard (Apr 2026)
Four legacy "generer"-CTAer i Autopilot er konsolidert til én 4-stegs `AutomationWizard` (`client/src/components/admin/AutomationWizard.tsx`) med tre moduser: `weekly` (ukentlig batch), `campaign` (topic-cluster-serie), `single` (én artikkel). Wizard-flyt: (1) modusvelger, (2) brief auto-utfylt fra `pipeline_settings` + aktive `ai_feedback_rules` med "Tilpass detaljert →"-deeplink til `BlueprintEditor`, (3) opp til 4 forslag fra `GET /api/admin/automation/suggestions` (autoChecked styres av API), (4) sammendrag + "Start nå"/"Planlegg til [tidspunkt]". Ved bekreft: `POST /api/admin/schedule-runs` (oppretter run-rad med `mode`/`settings_snapshot`/`cost_estimated_nok`) → `POST /api/admin/automation/suggestions/accept` → dispatch til eksisterende generer-endepunkt (`/api/admin/content-plan/generate-week` for weekly, `/api/admin/content-plan-items/:id/generate-now` for single, loop over cluster-medlemmer for campaign). Entry points: `WeekSummary` i `AutopilotSeksjon.tsx` ("Start automatisering"-knapp) og `PlansSubTab` i `ContentPlanTab-plans.tsx` ("Generer ny plan"-knapp + per-rad "Generer nå"). Blueprint-roundtrip: `BlueprintEditor.tsx` leser `?from=wizard&runDraftId=…`, viser "Tilbake til wizard"-CTA i header, og persisterer blueprint-snapshot til `sessionStorage[wizardRunDraft:${runDraftId}:blueprint]` ved Lagre. Wizard rehydrerer wizard-state fra `sessionStorage[wizardRunDraft:${runDraftId}]` når den åpnes med `?wizard=open&runDraftId=…&step=4&mode=single` på autopilot-siden. Nye DB-kolonner: `schedule_runs.mode` (text), `schedule_runs.settings_snapshot` (jsonb), `schedule_runs.cost_estimated_nok` (real) — definert i `shared/schema/content.ts` og applisert via direkte `ALTER TABLE` (`db:push` trigget interaktiv prompt). Ny ruteregistrering: `server/routes/schedule-runs.ts` registrert i `server/routes.ts` etter `registerAutomationSuggestionRoutes`.

## Admin mockup canvas — komplett 5-hub-oversikt
Kanvas-tavla viser nå hele matrixCORE-admin organisert i 5 hub-rader (22 sider totalt) under seksjons-tittelen "Komplett admin — alle hubs og sider" på y≈18500:

- **MatrixCore** (5 sider): Sentralpanel, Start (3-lags), Varsler, AI-assistent, Innstillinger
- **Nettbutikk** (6 sider): Butikk-puls, Kunder, Abonnementer, Ordre, Produkter, Lager
- **Innhold & SEO** (4 sider): Innholds-studio, Artikler, SEO-radar, Mediebibliotek
- **Markedsføring** (4 sider): Markedsplassen, Kampanje-detalj, E-post & flows, Målgrupper
- **Koblinger** (3 sider): Koblinger-hub, Kilde-detalj (Shopify), Sync-logg

Alle sider deler `NerveShell` fra `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/_shell.tsx` og bruker hub-spesifikke ACCENTS-farger (cyan/blue/violet/pink/emerald). 14 nye mockup-filer ble lagt til i samme mappe i parallell.

## Admin-shell i hovedappen — 5 hub-faner (Apr 2026)
`/admin` er nå en ny shell med 5 toppfaner som viser nerve-hub-variantene direkte fra mockup-sandkassen, uten filkopiering. Fanene: V1 Butikk-puls (`EcomKommandoSentral`, default), V2 Kundeverkstedet (`KundeVerkstedet`), V3 Abo-motor (`AbonnementsMotoren`), V4 Markedsplassen (`MarkedsPlassen`), V5 Innholds-studio (`InnholdsStudio`). Aktiv fane lagres i URL (`?v=v1..v5`) og `localStorage["admin.activeHub.v1"]`, med `popstate`-håndtering. Alle ~100 sub-sider og drawere fra `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/` kan åpnes via `/admin/p/:component` (dynamisk lazy-load via `import.meta.glob`); helper-filer som starter med `_` filtreres bort. Drawere fungerer transparent via eksisterende `useOverlayParam` (URL search-params). Auth-gating via `client/src/pages/admin/AdminAuthGate.tsx` (kaller `/api/admin/session`) — beskytter både hub-shell og dynamic page-route. Nye filer: `client/src/pages/admin/index.tsx` (erstatter den 893-linjers AdminDashboard, samme default-export-signatur for App.tsx-kompatibilitet), `client/src/pages/admin/Page.tsx`, `client/src/pages/admin/AdminAuthGate.tsx`, `client/src/lib/useMockApi.ts` (proxy som re-eksporterer fra `@admin-nerve-lib/useMockApi` — nødvendig fordi enkelte sandkasse-komponenter importerer `@/lib/useMockApi` som ville pekt feil i hovedappen). Vite-bridge: `vite.config.ts` har nye aliaser `@admin-nerve`, `@admin-nerve-lib`, `@admin-nerve-mockups`, og `server.fs.allow` utvidet til å inkludere `artifacts/mockup-sandbox/`. To plugins flyttet inn i hovedappen og parameterisert med eksplisitt sti: `vite-plugins/mockApiPlugin.ts` (serverer `/__mock-api/{orders,refunds,customers,articles}/:id` fra sandkassens `mock-api/`) og `vite-plugins/hubApiPlugin.ts` (serverer `/__hub/{order-notes,refund-comments,article-drafts}/:id` GET/PUT mot `node_modules/.cache/mockup-hub/state.json`, nå med `configurePreviewServer`-støtte). `tsconfig.json` har matching `paths` og inkluderer sandkasse-mappene. Ruten `/admin/p/:component` er registrert i `client/src/App.tsx` FØR `/admin/:tab` så den matcher først. Eksisterende `/admin/innhold/:articleId` (ArticleHub) og `/admin/blueprint/:planItemId` (BlueprintEditor) er bevart uendret.

### Navigasjon i venstre rail (Apr 2026 — oppfølging)
NerveShell i sandkassen eksponerer nå en valgfri `NerveNavSelectProvider` (definert i `_shell.tsx`). Når provider er satt blir hver nav-knapp klikkbar; uten provider er knappene fortsatt rene visuelle elementer (sandkassen forblir uendret). Hovedappen leverer handler via `client/src/pages/admin/navBridge.ts` (`useAdminNavSelect` + `NAV_ID_MAP`) som ruter nav-id-er til enten top-tab-bytte (puls/kunder/abo/plass/studio → V1..V5), `kind:"root"` (→ `/admin`), eller `/admin/p/<Komponent>`. Både `index.tsx` (hub-shellen) og `Page.tsx` (sub-side-routen) wrapper sitt innhold med `<NerveNavSelectProvider value={handleNavSelect}>` så nav fungerer overalt. Mappet: hub-shell-rail (rapport, ordre, ref, svindel, rabatt, prod, lager, anm/review, seg/malg, nytt-segment, innboks, rma, loyal, gavekort, ai, ann, art, attr, auto, epost, kalender, lp, media, radar, sider, ko/google/meta/tiktok → KoblingerHub, kamp → KampanjeWizard) PLUS sub-side-rail (start → root, varsler → Varsler, hub-nett/innhold/marked/kobl → samme mål som top-hub-stripen, team → TeamRoller, innst → Innstillinger). Bevisst u-mappet: `sms`, `aff` (komponenter finnes ikke), `sok` (Global søk — bør åpne cmd+k-paletten; krever egen context).

### Top hub-strip i NerveShell (Apr 2026 — videre oppfølging)
NerveShell sin top-hub-strip (MatrixCore / Nettbutikk / Innhold / Marked / Koblinger) er nå klikkbar via samme context-mønster som venstre nav-rail. Ny `NerveHubSelectProvider`-context i `_shell.tsx` (default null = sandkassen forblir uendret). Hovedappen leverer handler via `useAdminHubStripSelect` i `navBridge.ts` med `HUB_STRIP_MAP`: matrixcore → `/admin/p/MatrixCorePanel`, nettbutikk → tab V1, innhold → tab V5, marked → tab V4, koblinger → `/admin/p/KoblingerHub`. Både `index.tsx` og `Page.tsx` wrapper hub/sub-side-innhold med begge providers (`NerveNavSelectProvider` og `NerveHubSelectProvider`). `NerveHubKey`-typen importeres direkte fra `_shell.tsx` (ikke duplisert) for å unngå drift.

### Kommando-paletten (cmd+k) (Apr 2026 — videre oppfølging)
NerveShell sin cmd+k-palett er nå navigerbar via samme context-mønster. `PaletteItem`-typen er eksportert fra `_shell.tsx` og en ny `NervePaletteSelectProvider`-context (default null = sandkassen lukker bare paletten som før). Klikk OG Enter-tasten trigger handler-en før paletten lukkes. Hovedappen leverer handler via `useAdminPaletteSelect` i `navBridge.ts`: `kind:"page"` med `hub`-felt → ruter via samme `useAdminHubStripSelect` (gjenbruker hub-strip-mappingen for konsistens); `kind:"action"` → `PALETTE_ACTION_MAP` (a-ordre → NyOrdreModal, a-artikkel → ArtikkelEditorFullskjerm, a-kampanje → KampanjeWizard, a-kobling → KoblingerHub); `kind:"customer"` → `/admin/p/KundeDetalj` (mock — alle peker til samme demo-kundedetalj-side). Begge `index.tsx` og `Page.tsx` wrapper innholdet i alle tre providers (nav, hub, palette).

### Sub-side chrome (Apr 2026 — fix)
`Page.tsx` (sub-side-routen `/admin/p/:component`) hadde tidligere en sticky breadcrumb-header («↶ tilbake / ADMIN / X») som krasjet visuelt med NerveShells egen toppfane (workspace-velger + hub-strip + søkefelt). Den heldekkende header-baren er fjernet; i stedet har vi en kompakt flytende «↶ tilbake»-pille `fixed bottom-4 right-4 z-[60]` som sitter over NerveShell uten å konkurrere om vertikal plass. NerveShell eier hele toppen som forventet.

### CSS-isolasjon for admin-nerve (Apr 2026 — fix)
`client/src/index.css` har globale luksusregler i `@layer base` (`* { @apply border-border }` gir gull-borders, `body { bg-background text-foreground }` gir mørk bakgrunn med off-white tekst, `h1,h2,h3,h4,h5,h6 { font-serif tracking-tight text-primary }` gir Playfair Display + gull-tekst på alle headinger). Disse er designet for det offentlige Royal Tan-temaet og lakk inn i NerveShell (som forventer Inter + slate-palett), så «God morgen, Silje» ble gull/serif og kort-borders + tekstfarger ble feil. Løsning: `.admin-nerve-scope` klasse på begge admin-wrappers (`client/src/pages/admin/index.tsx` linje 142 og `client/src/pages/admin/Page.tsx` linje 88), pluss scoped CSS-overrides nederst i `client/src/index.css` (linje 360+) som setter Inter font-family, resetter border-color på alle descendants (`.admin-nerve-scope *` (0,1,0) > globalt `*` (0,0,0)), og resetter h1-h6 til `color: inherit` (`.admin-nerve-scope :is(h1..h6)` (0,1,1) > globalt h-tag (0,0,1)). Reglene må ligge inne i `@layer base` så Tailwind-utilities i `@layer utilities` (senere lag) alltid vinner. Sandkassen forblir uberørt — den har sin egen `index.css` med light theme.

**Tailwind v4 @source for sandkasse-klasser (Apr 2026 — kritisk fix):** Etter scope-CSS var på plass, så hovedinnholdet fortsatt mørkt fordi Tailwind v4s auto-deteksjon kun skanner filer som er importert via vanlig modul-graf — `import.meta.glob` på sandkasse-mappa registreres ikke som "kilde". Dermed ble klasser som kun forekommer i `artifacts/mockup-sandbox/`-filer (f.eks. `bg-slate-50`, `text-slate-900`, `text-slate-800`) ALDRI generert i hovedappens CSS, og `bg-slate-50` på NerveShell-wrapperen falt tilbake til den mørke luksus-`body`-bakgrunnen som lekte gjennom transparente etterkommere. Verifisert med `node fetch` mot `http://localhost:5000/src/index.css?direct` + regex på selektorene. Fix: to `@source`-direktiver øverst i `client/src/index.css` (rett etter `@import "tailwindcss"`) som peker eksplisitt på `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/**/*.{ts,tsx}` og `matrixcore-logos/**/*.{ts,tsx}`. Etter fix: `bg-slate-50`, `text-slate-900` osv. genereres, hub-cards/headers rendres korrekt på lys bakgrunn med mørke titler.

**NerveShell main-scroll (Apr 2026 — fix):** Sub-side-routen `/admin/p/:component` (Page.tsx) wrapper NerveShell i `h-screen overflow-hidden`, så når innholdet i `<main>` overskred viewport-høyden ble bunnen klippet bort uten scroll. NerveShells `<main>` hadde kun `flex-1 px-8 py-6 space-y-6` — ingen overflow + manglende `min-h-0` i flex-kjeden. Fix i `_shell.tsx`: main-kolonnen (`flex-1 min-w-0 flex flex-col`) fikk `min-h-0`, og main-elementet fikk `min-h-0 overflow-y-auto`. Dermed scroller kun hovedinnholdet mens hub-stripe + sidemeny + header forblir låst (klassisk dashboard-mønster). Fungerer i alle tre kontekster: `/admin/p/X` (h-screen-wrapper, intern scroll), `/admin` (toppfaner + parent overflow-auto, både parent og main scroller), og standalone sandkasse (min-h-screen forblir korrekt — main scroller innenfor sitt eget område).

**Sandkasse React-dedupe (Apr 2026 — kritisk fix):** Etter at navBridge-omleggingen (#132) introduserte `import { useSearch } from "wouter"` i `MarkedsPlassen.tsx` og `Artikler.tsx` for å lytte på query-string-endringer (åpne wizard via `?wizard=kampanje`, bytte filter via `?filter=ko|review|produkt`), krasjet komponentene i sandkasse-iframe-rendering med `Cannot read properties of null (reading 'useContext')`. Rotårsak: sandkassen hadde sin EGEN `react@19.1.0` installert i `artifacts/mockup-sandbox/node_modules/react`, mens wouter (i root `node_modules/wouter`) ble bundlet med root sin `react@19.2.0`. To React-instanser i samme runtime → `useContext` returnerer null. Fix i `artifacts/mockup-sandbox/vite.config.ts`: lagt til alias `react` og `react-dom` som peker eksplisitt til root sitt `node_modules/react` og `node_modules/react-dom`, pluss `dedupe: ["react", "react-dom"]`. Dette tvinger hele sandkasse-import-grafen (inkludert wouter) til å dele én React-instans. Verifisert: både `/admin?v=v4` (Markedsplassen) og `/admin/p/Artikler?filter=ko` (Generering-kø) rendrer rent uten console-errors.

### Emoji-rensing av admin-nerve-mockups (Apr 2026)
Prosjektets allowed Unicode-liste er strikt: `◧ ≡ ◎ ↻ ▤ ✓ ✉ ◐ ★ ◈ $ ⊕ ⌕ ⌂ ⚙ ◉ ◇ ◔ ⊙ ▦ ▣ → ✎ ◯ ● ! % ↶`. 30 emoji-brudd fjernet på tvers av 19 filer i `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/`. Mapping brukt: 👋→fjernet, 🛒→$, 🌐→◎, 🛍→$, 📷→◇, 🅺→K, 🎬→▣, 🖼→▦, 🔒→⌂, ⚠→!, ✕→!, ❝→◈, ⚿→⌕, ✦→★. Fix gjort med ett-pass skript via `code_execution`.

### Hierarkisk navBridge + tverrhub-konsolidering (Apr 2026 — task #132)
`navBridge.ts` er refaktorert fra én flat `NAV_ID_MAP` til hierarkisk `HUB_NAV_MAPS` keyed by `NerveHubKey` (`_global` + `matrixcore` | `nettbutikk` | `innhold` | `marked` | `koblinger`). Hver hub har sitt eget id→target-map, med `_global`-base for delte ids (start, varsler, team, innst, hub-bytter). Lookup-rekkefølge: hub-spesifikk → `_global`. Eliminerer ID-kollisjoner som `prod` (Produkter i nettbutikk vs Produkthistorikk i innhold) og `kamp` (KampanjeWizard vs MarkedsPlassen). `useAdminNavSelect` tar nå `currentNerveHub: NerveHubKey` som argument; `_shell.tsx` `NerveNavSelectHandler` har signaturen `(id, currentHub?) => void` og sidebar passerer `activeHub`. Ny `kind:"overlayParam"` target-type for å åpne URL-baserte overlays (`?segment=ID`) — brukt av `MalgruppeDetalj`-snarveier.

**Single entry-points + manglende drawers/modals wiret:** `kamp` mappet kun via MarkedsPlassen sin "+ Lansér"-knapp (én vei inn til KampanjeWizard, ikke to konkurrerende). Også cmd+k-handlingen `a-kampanje` ruter til SAMME inline-wizard: `useAdminPaletteSelect` bytter til v4-tab + setter `?wizard=kampanje`, og `MarkedsPlassen` har en `useEffect` som leser query-paramet ved montering, åpner `KampanjeWizardOverlay` og rensker URL via `replaceState`. Ingen separat `/admin/p/KampanjeWizard`-rute lenger fra paletten. Fem tidligere ubrukte komponenter eksporterer nå `*Overlay`-wrappere og er wiret inn: `RabattSkaperOverlay` (Rabatter `btn-new-code`), `SegmentByggerOverlay` (Malgrupper `btn-new-segment`), `AbTestOppsetterOverlay` (MarkedsPlassen header `btn-new-abtest` + AdCreativeStudio `btn-abtest-{i}`), `KampanjeDetaljDrawerOverlay` (MarkedsPlassen kampanje-rader via `useOverlayParam("kampanje")`). Ny `client/src/pages/admin/AdminSegmentOverlayHost.tsx` lytter på `?segment=` og åpner `MalgruppeSegmentDetaljDrawerOverlay` globalt; mountet i BÅDE `index.tsx` (hub-shell) og `Page.tsx` (sub-side-rute) så `seg`-snarveien fungerer fra alle nettbutikk-kontekster.

**Innhold-hub distinct route semantics:** `prod`/`ko`/`review` i innhold-hub deler `Artikler`-komponent men får distinkte URLs via `params`-feltet på `kind:"page"` target — `?filter=produkt`, `?filter=ko`, `?filter=review`. Lookup i `useAdminNavSelect` serialiserer params via `URLSearchParams` til query-streng, så Artikler-komponenten kan lese `?filter=` for å vise riktig listevisning. Artikler bruker wouter sin `useSearch()` (typed, ingen monkey-patching av `history` globals) — den reagerer på BÅDE `popstate` (back/forward) OG programmatisk navigasjon via `setLocation`/`pushState`, slik at klikk på en annen innhold-nav-id mens man allerede er på Artikler oppdaterer filter-vyen umiddelbart. Wouter resolves fra root `node_modules` og sin `useSearch` faller tilbake til en default browser-router uten `<Router>`-Provider, så sandbox-komponenten trenger ingen ekstra wrapper. Samme hook brukes av `MarkedsPlassen` for å gjøre `?wizard=kampanje`-trigger reaktiv: gjentatte cmd+k-trykk åpner wizard på nytt selv om komponenten allerede er montert på v4 (tidligere mount-only `useEffect([])` taklet kun første gang).

**ORGANISASJON & SIKKERHET-seksjon i MatrixCorePanel:** Seks tidligere foreldreløse komponenter (`OrgProfilSettings`, `DomenerLokalerSettings`, `SsoIdentitetSettings`, `AiPolicySettings`, `AuditLoggViewer`, `FaktureringAbonnementSettings`) eksponert som ny nav-seksjon (org-profil, dom-lok, sso, ai-pol, audit, fakt-abo) i MatrixCore-shellens venstre rail.

**KoblingerHub interne tabs (embedder eksisterende komponenter):** Refaktorert fra flat side til tab-shell (`oversikt` | `kilder` | `webhooks` | `apinokler` | `synclog`) via lokal `NerveNavSelectProvider`-override + `TAB_ALIAS`-map som fanger nav-ids (butikker/landings/import/kanaler → kilder, webhooks → webhooks, apinokler → apinokler, synclog → synclog). `tracking` og `feil` er IKKE i TAB_ALIAS — de forwardes til parent navBridge → standalone-sider `SporingsSnippets.tsx` og `Feilrapport.tsx`. For å unngå duplisert markup ble `Webhooks.tsx`, `ApiNokler.tsx` og `SyncLogg.tsx` refaktorert til å eksportere `WebhooksPanel({embedded?})`, `ApiNoklerPanel({embedded?})` og `SyncLoggPanel({embedded?})` som named exports — selvstendige innholdspaneler som eier egen state, overlays og (i embedded-modus) inline action-bar med `+ Ny webhook` / `↻ Roter alle` / `↧ Eksporter logg` osv. Default-export på hver fil pakker panelet i en standalone `<NerveShell>` for `/admin/p/Webhooks`-ruten (bakoverkompatibilitet). KoblingerHub rendrer `<WebhooksPanel embedded />` / `<ApiNoklerPanel embedded />` / `<SyncLoggPanel embedded />` inline når tilhørende fane er aktiv. `navBridge.ts` koblinger-hub-mappet markerer webhooks/apinokler/synclog som `kind:"noop"` siden TAB_ALIAS i KoblingerHub plukker dem opp før forwarding — ingen redirect til standalone-sider. Forwarding av andre nav-ids skjer via `useNerveNavSelect()` (sandbox-context).

**Slettede orphan-filer:** `MatrixCoreStartV2.tsx` (duplikat — `MatrixCorePanel` er kanonisk start), `SegmentDetalj.tsx` (erstattet av `MalgruppeSegmentDetaljDrawer`).

**KoblingerHub header-knapper (`+ NY KOBLING` og `⟳ TEST ALLE SYNCER`)** er koblet til to dialoger i `client/src/pages/admin/_shell/KoblingerActions.tsx`. `NyKoblingDialog` viser en katalog over 14 koblings-typer i 4 kategorier (Nettbutikk, Markedsføring, Infrastruktur, E-post & SMS) med ærlige status-badges: `KLAR` (ferdig implementert — Ny front-wizard, Woo, Webhook, API-nøkkel), `KREVER KONFIG` (krever manuell oppsett — Meta, Google, TikTok, Resend, Twilio) og `IKKE AKTIVERT` (ikke implementert i nåværende build — Shopify, Magento, BigCommerce, Klaviyo, CSV-import). Klikk på en oppføring lukker dialogen og enten åpner FrontProvisioningWizard, scroller til Woo-panelet i oversikt-tab, eller navigerer til riktig admin-rute. `TestAlleDialog` looper sekvensielt over testbare kilder (admin-sites + marketing-connections med `status !== "disconnected"`) via `adminModulesApi.testSourceHealthNow(sourceId)` med 1-basert progress-bar og 3-tall-sammendrag (OK / Tregt / Feilet). Felles `Overlay`-wrapper implementerer focus trap (Tab/Shift+Tab holdes innenfor), focus restore (returnerer til triggerelementet ved lukking), Esc-lukking og klikk-utenfor-lukking. Re-entry-guard på `state.fase === "kjører"` hindrer dobbeltklikk på "Start test".

### Hub-nav-konsolidering — sentrale helpers (Apr 27, 2026)
Alle 5 hub-er bruker nå sentrale nav-helpers fra `_shell.tsx` (én sannhetskilde per hub) i stedet for hardkodede sidebar-arrays per side. Strategi-notat: `.local/notes/hub-strategi.md`. Dette er steg 1 av 7 i hub-konsolideringen.

**Nav-helpers i `_shell.tsx`:** `nettbutikkNav(activeId?)`, `innholdNav(active?)`, `markedNav(active?)`, `koblingerNav(active?)`, `matrixcoreNav(active?)`. De fire nye aksepterer `ActiveMatch = string | ((id: string) => boolean) | null` via en intern `matcher()`-helper, slik at sider som har egne tab-systemer (KoblingerHub) kan sende inn predikat. Hver helper returnerer `NavSection[]`.

**Migrering (38 sider):** Et JS-script byttet `NavSection`-import til riktig hub-helper, slettet `const nav: NavSection[] = [...]`-blokker, og endret `nav={nav}` til `nav={hubNav("X")}`. Manuelt migrert: `Artikler.tsx` (`innholdNav(meta.navId)` i useMemo) og `KoblingerHub.tsx` (`koblingerNav(predicate)` via TAB_ALIAS — uten "ny"/"domener", med "kanaler"). Manuelt opprydd: `MarkedsPlassen.tsx` (gammelt nav-array slettet siden regex ikke fanget det).

**Fikset 6 sider med feil aktiv-id:** `AiPolicies` (innst → ai-pol), `AuditLogg` (innst → audit), `DomenerLokaler` (innst → dom-lok), `FakturaAbo` (innst → fakt-abo), `OrgProfil` (innst → org-profil), `MatrixCorePanelTilgangNektet` (start → fakt-abo per page-context).

**Domener flyttet ut av Koblinger til MatrixCore.** Per strategi (`hub-strategi.md` §1.4) bor en side ett sted. Domener er nå kun i MatrixCore (`dom-lok` under ORGANISASJON); Koblinger TAB_ALIAS har ikke "domener" lenger.

**Unicode-rensing:** Erstattet 6 forbudte tegn i `_shell.tsx` (kun tillatt liste): `↑` (CSV-import) → `→`, `⇆` (Webhooks) → `↻`, `≣` (Sporings-snippets) → `⊙`, `≣` (Audit-logg) → `▤`, `◍` (Org-profil) → `◉`, `⛨` (SSO & MFA) → `✓`. Også team → `◐` for å unngå duplikat-ikon med org-profil.

**Gjenstår (steg 2-7):** Flytt Lojalitet/Gavekort/Returer i nettbutikkNav, bygg manglende liste-sider (Kampanjer, Segmenter, Aktivitets-strøm), bygg manglende AI-produksjon-sider (Generering-kø, Til review, Produkt-tekster), bygg manglende infrastruktur-sider (Sporings-snippets, Feilrapport), hub-fargen gjennom alt. Code review (Apr 27) anbefaler også typestramning til hub-spesifikke ID-unioner senere.

### Datalag-mønster — sandkasse mot ekte API (Apr 28, 2026 — runde 10)
Nettbutikk-hubens 4 nøkkelsider (`KundeVerkstedet`, `Ordre`, `Produkter`, `Lager`) i `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/` bruker nå ekte data fra hovedappens API i stedet for hardkodede mock-arrays. Mønsteret skal gjenbrukes for resten av sidene.

**Sandkasse-bridge (`artifacts/mockup-sandbox/vite.config.ts`):**
- `server.proxy["/api"]` → `http://127.0.0.1:5000` (hovedappens port). Sandkassens `fetch("/api/...")` treffer hovedappens Express via proxy.
- `dedupe: ["react", "react-dom", "@tanstack/react-query"]` + alias mot root `node_modules` så React Query bruker samme React-instans (samme problem som beskrevet i sandkasse React-dedupe-fixet).
- `@tanstack/react-query` lagt til i sandkassens `package.json`; `main.tsx` wrapper roten i `<QueryClientProvider>`.

**Datalag (`artifacts/mockup-sandbox/src/hooks/useAdminApi.ts`):**
- Hooks: `useCustomerStats`, `useCustomers`, `useOrderStats`, `useOrders`, `useProducts`, `useProductStats` — alle React Query med `credentials: "include"` for session-cookien.
- Helpers: `formatNok`, `formatRelative`, `customerName`, `customerInitials`, `rowKeyboardProps` (a11y for klikkbare table-rader).
- `fetchJson` kaster Error med status + body — strikt fail-loud; ingen silent fallback til mock.

**Backend-endepunkter (i `server/routes/intelligence.ts`):**
- `GET /api/admin/products` — returnerer drizzle-rader fra `products`-tabellen (default limit 100, maks 500).
- `GET /api/admin/products/stats` — aggregert `count() filter (where status = ...)` for `total/active/draft/archived`.
- Begge bak `requireAdmin` som auto-loginer i dev via `ADMIN_USERNAME`-env.

**Fail-loud i sider:**
- Hver query har 3 grener: `isLoading` → "Henter…", `isError` → eksplisitt "Kunne ikke hente …: <feil>" i UI, ellers ekte data.
- AI-insight-tekst er gated på `isSuccess`/`isError` så feil ikke maskeres som "Ingen avbrutte ordre". Ved feil: "Data utilgjengelig" + feilmelding i sub-tekst.
- Lager-status-fordelingen bruker aggregat fra `/products/stats` (ikke klient-slice av paginert liste), med disclaimer om utvalg vs total når utvalget er mindre enn aggregatet.

**A11y:** Klikkbare `<tr>`-rader bruker `rowKeyboardProps()` som setter `role="button"`, `tabIndex=0`, `onKeyDown` for Enter/Space, pluss `aria-label` per rad og `focus:bg-slate-100`.

**Lager-side er bevisst transparent:** Lokal `products`-tabell har ingen beholdning. Sider viser katalog-status fra DB + Datakilde-kort som forklarer at lagerdata kommer fra WooCommerce og at synk-koblingen ikke er aktivert ennå. "Bestill alle kritiske"-knapp er disabled.

### Nettbutikk-hub: full migrering + Butikk-puls-redesign (Apr 28, 2026 — runde 11)
Hele Nettbutikk-huben i `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/` er migrert fra hardkodede mock-arrays til ekte API. `EcomKommandoSentral` (Butikk-puls) er redesignet som salgs-kommandobro: KPI-rad (omsetning, ordre, konverteringsrate, aktive handlekurver) henter eksplisitte dag-bøtter fra nytt `/api/analytics/daily-snapshot?days=7`-endepunkt (lager `today`/`yesterday`/`buckets[7]` med revenue/orders/completed/pending/cancelled per dag — ingen «cumulative window»-deltaer som før). 12-mnd omsetning bruker `/api/analytics/monthly-revenue?months=12` og rendrer både i-år og i-fjor-linje (utvidet `LineChart` i `_shell.tsx` med `previousSeries`-prop som tegner stiplet linje). Ukens ordre er nå sanne 7-dagers bøtter (ikke 7 mnd). Live-aktivitet (`useActivityStream`) og daglig snapshot (`useDailySnapshot`) har eksplisitt `refetchInterval` (15s/30s) siden global default ikke poller. AI-insights gates strikt på `isSuccess` av lager-/ordre-/kanal-queryer; ved feil vises «AI-data utilgjengelig», ved loading vises «Henter sanntidssignaler…», og «Ingen kritiske varsler»-fallback vises kun når alle kilder er klare og ingen funn er gjort. Eksplisitt disclaimer under KPI-raden klargjør at konverteringsrate er fullført/totalt-ordre (ikke besøkende→kjøp) og at aktive handlekurver er proxy fra ordrestatus pending/processing inntil WooCommerce-handlekurv-telemetri er synket.

**Nye hooks i `useAdminApi.ts`:** `useMonthlyRevenue` (12 mnd-omsetning + ordretelling), `useAdminReviews`/`useAdminReviewStats` (anmeldelser + AI-flagg), `useCommunicationLog`/`useCommunicationLogStats` (kundeservice-meldinger), `useFraudHighRisk`/`useFraudProfiles` (svindel-deteksjon).

**Migrerte sider (10 utover de 4 fra runde 10):** `Anmeldelser` (real reviews + AI-stats), `AbonnementsMotoren` (RFM som proxy + disclaimer), `KundeserviceInnboks` (communication-log med kanal-mapping), `Returbehandling` + `Refusjoner` (kansellerte ordre som proxy + disclaimer), `Rabatter` (disclaimer-only), `SvindelSenter` (fraud high-risk + profiler), `SegmentBygger`-overlay (customer-stats + champions-preview), `Lojalitetsprogram` (RFM→nivå-mapping, lifetime/10 som poeng-est), `Gavekort` (disclaimer-only), `RapportBygger` (channel-split-tabell + monthly-revenue linjegraf).

**Best-effort + transparent disclaimer:** Sider uten reell backend-tabell (rabatter, gavekort, lojalitet, refusjoner, returer, abonnement) viser tydelig advarsels-banner som forklarer hva som er proxy-data og hva som mangler. Ingen silent fallback. AiInsight-tone er begrenset til `kritisk | mulighet | advarsel` (ingen `info`).

**Fortsatt utenfor scope:** WooCommerce-stocksynk, sub-sider/drawere som bruker mock-records.

## Endelig flytting INN i hovedappen (Apr 2026 — task #164)
Hele admin-shellen er flyttet ut av sandkassen og inn i hovedappen. `/admin` rendres nå direkte fra `client/src/pages/admin/_shell/` (ingen sandkasse-iframe, ingen import.meta.glob mot `artifacts/`). Tidligere V1–V5-tab-shell er fjernet (`client/src/pages/admin/index.tsx` slettet). Ny URL-struktur: `/admin` → `MatrixCorePanel` (Start), `/admin/:hub` → hub-startside (matrixcore/nettbutikk/innhold/marked/koblinger), `/admin/:hub/:page` → spesifikk side (kart i `client/src/pages/admin/_routes.ts`, `HUB_ROUTES` med `start` + `pages`-slugger). Power-user-snarveien `/admin/p/:component` er bevart.

**Filflytting:** 116 filer (ALLE `_shell.tsx` + nerve-variant-sider + helpers) flyttet flat fra `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/` til `client/src/pages/admin/_shell/`. Wordmark-logoer (3 filer) flyttet til `client/src/pages/admin/_shell/matrixcore-logos/` for å bevare `../matrixcore-logos/WordmarkRule`-importen i `_shell.tsx`. `useAdminApi.ts` flyttet fra `artifacts/mockup-sandbox/src/hooks/` til `client/src/hooks/useAdminApi.ts` — alle 51 sandkasse-importer (`from "../../../hooks/useAdminApi"`) bulk-erstattet til `from "@/hooks/useAdminApi"`. **Bevisst avvik fra plan:** filene ble holdt FLAT (ikke pushet ned i `nettbutikk/innhold/marked/koblinger/matrixcore`-undermapper) fordi 96+ filer importerer `./_shell` og andre søsken-baner — splitting hadde krevd omskrivning av ~1000 importlinjer. `_shell.tsx` sin parent-import `../matrixcore-logos/WordmarkRule` er bevart ved å speile den strukturen.

**Vite-aliaser:** `@admin-nerve` peker nå på `client/src/pages/admin/_shell` (ikke lenger sandkassen). `@admin-nerve-lib` og `@admin-nerve-mockups` peker fortsatt på sandkassen og brukes kun av `client/src/lib/useMockApi.ts` (proxy som re-eksporterer `useMockApi` så enkelte komponenter som importerer `@/lib/useMockApi` fortsatt fungerer). Tailwind `@source` i `client/src/index.css` peker nå på `./pages/admin/_shell/**/*.{ts,tsx}` (ikke lenger på `artifacts/`).

**Page.tsx-refaktor:** En felles intern `AdminPageRenderer` (komponentnavn → lazy-import fra `./_shell/*.tsx` via `import.meta.glob`) brukes av fire route-handlere: default `AdminPage` (`/admin/p/:component`), `AdminRootPage` (`/admin` → `MatrixCorePanel`), `AdminHubPage` (`/admin/:hub`), `AdminHubSubPage` (`/admin/:hub/:page`). Alle wrapper innholdet i `NerveNavSelectProvider` + `NerveHubSelectProvider` + `NervePaletteSelectProvider` + `AdminSegmentOverlayHost` så cmd+k, hub-strip-klikk og nav-rail fungerer overalt. Floating «↶ tilbake»-pille vises kun på `/admin/p/:component` (legacy-sider), ikke på hub-rutene (de har sin egen NerveShell-navigering).

**URL-bruddsendring:** `/admin/innhold/:articleId` (ArticleHub) flyttet til `/admin/artikkel/:articleId` for å unngå kollisjon med ny `/admin/innhold/:page`-rute (innhold-hubens slugger som `art`, `studio`, `sider` ville ellers bli tolket som artikkel-IDer). To kallere oppdatert: `client/src/components/admin/AutopilotSeksjon.tsx` (2 setLocation-kall) og `client/src/pages/admin/BlueprintEditor.tsx` (1 href). `ArticleHub` sin egen «tilbake»-knapp peker nå til `/admin/innhold/studio` (innhold-hubens startside).

**Slettet/fjernet:** `client/src/pages/admin/index.tsx` (893-linjers V1–V5 tab-shell — ikke lenger nødvendig). Alle legacy AdminDashboard-deeplinks som ikke fungerte (`/admin/markedsforing/kampanjer/:id`, `/admin/markedsforing/drift`, `/admin/salg/kunder/:id`, `/admin/review/:articleId`, `/admin/:tab` catch-all) er fjernet fra `App.tsx` — de pekte på en AdminDashboard som allerede ignorerte sine `initialTab`/`initialCustomerHubId`/etc.-props etter forrige refaktor (faktisk dødt). `STATIC_ROUTES`-listen redusert fra 22 admin-baner til 6 (root + 5 hub-startsider) for prerender. Tomme placeholder-mapper i sandkassen (`mockups/admin-nerve-variants/`, `mockups/matrixcore-logos/`) ryddet bort.

**Sandkassen merket som design-only:** Ny `artifacts/mockup-sandbox/README.md` dokumenterer at sandkassen ikke lenger serverer `/admin` — den er rent en isolert Vite-preview for visuell iterasjon på mockup-komponenter som ennå ikke er promotert til hovedappen.

**navBridge migrert til kanoniske hub-baner:** `client/src/pages/admin/navBridge.ts` ble omskrevet for å emittere `/admin/<hub>` og `/admin/<hub>/<page>` direkte i stedet for det gamle `?v=` + `/admin/p/*`-mønsteret. Nytt data-modell (`NavTarget` med `kind: "hub" | "hubPage" | "component" | "root" | "overlayParam" | "noop"`), nytt `findCanonicalRoute()`-helper i `_routes.ts` som reverse-mapper komponentnavn → hub-page med valgfri hub-hint (slik at delte komponenter som `RapportBygger` og `Publiseringsplan` beholder hub-konteksten). Hub-strip-klikk emitterer `/admin/<hub>` (matrixcore = `/admin`). Power-user-fallbacken `/admin/p/<component>` brukes kun for komponenter som ikke er registrert i `HUB_ROUTES` (f.eks. `NyOrdreModal`, `ArtikkelEditorFullskjerm`, `KundeDetalj`, `GlobalSok`). `AdminNavOptions` (`onTabSwitch`/`currentHub`) fjernet — den var kun nødvendig for det slettede V1–V5-tabshellet.

### Min side — kundeportal (Apr 28, 2026 — task #195; e-post-kanal lagt til Apr 29, 2026)
Selvbetjenings-portal for abonnenter på `/min-side/*` (lazy-rute, mobile-first norsk UI). To likestilte innloggingskanaler — kunden velger Telefon eller E-post i en faneveksler på login-skjermen. Telefon-kanal sender 6-sifret kode på SMS (Twilio) + e-post som backup hvis kunderaden har adresse; e-post-kanal sender koden kun til adressen kunden skrev. Begge kanaler bruker samme `/auth/request-code` og `/auth/verify-code` med en discriminert union (enten `phone` eller `email`). `request-code` er konto-enumerering-trygg (returnerer alltid 200 med generisk melding), 6-sifret kode hashet med bcrypt, 10 min TTL, maks 5 verifiserings-forsøk per kode, rate-limit 5/time/telefon, 5/time/e-post, og 20/time/IP. Koder er strengt kanal-separerte: en e-post-kode kan ikke verifiseres mot en telefon-identifier (lookup matcher på både `channel` og identifier-kolonne). Hvis to kunderader deler samme e-post (datakvalitetsfeil — `customers.email` er ikke unik), nektes e-post-login og brukeren får beskjed om å bruke telefon i stedet (logges som `ambiguous_email` i `customer_login_attempts`). Pre-fill av identifier via `?phone=` eller `?email=` query-param. Sesjon binder `customerId` + `customerPhone` på `req.session` (regenerert ved verify mot session-fixation), bruker eksisterende admin-cookie. Innlogget kan kunden se aktive abonnement, ordrehistorikk, endre neste leveringsdato, hoppe over neste, pause/resume, oppdatere adresse og avbryte (atPeriodEnd eller umiddelbart, valgfri grunn). Alle handlinger logges i `subscription_events` med `actor='customer'` via `subActions.*` (`setNextBillingAt`, `skipNextCycle`, `pauseSubscription`, `resumeSubscription`, `cancelSubscription`); cancel-grunn lagres som separat `cancel_reason`-event etter selve cancel. Hver vellykket handling sender SMS via `sendCustomerPortalActionSMS` + e-post via `sendCustomerPortalEmail` (6 nye templates i `email-templates-defaults.ts`: portal_login_code, subscription_date_changed/skip_next/paused/resumed/cancelled).

**Backend-filer:**
- `server/routes/customer-portal.ts` — alle 11 endepunkter under `/api/customer-portal/*` (auth/request-code, auth/verify-code, auth/logout, me GET, me/address PUT, orders GET, subscription/:id/{change-next-date,skip-next,pause,resume,cancel}). `loadOwnedSubscription` validerer eierskap både via `customer_id` og `phone`-fallback for legacy-rader uten `customer_id`. `phoneVariants()` slår opp kunde mot tre representasjoner (E.164 `+47…`, uten `+`, og bare 8-sifret) siden eldre kunderader ble importert med inkonsekvent telefonformat.
- `server/storage/customer-portal.ts` — code-create (genererer kryptografisk 6-sifret kode + bcrypt-hash), verifyCode (konstanttids-bcrypt-sammenligning + attempts-teller), rate-limit-tellere mot `customer_login_attempts`.
- `shared/schema/orders.ts` — to nye tabeller: `customer_login_codes` (id, phone, code_hash, expires_at, attempts, consumed_at, created_at), `customer_login_attempts` (id, phone, ip_address, kind, created_at).
- `server/auth.ts` — `customerId` + `customerPhone` lagt til `SessionData`-utvidelsen.
- `server/sms.ts` — `formatNorwegianPhone` eksportert (E.164-normalisering: 8-sifret → +47…, `00`→`+`, eksisterende `+` beholdt), nye `sendLoginCodeSMS` + `sendCustomerPortalActionSMS`.
- `server/email.ts` — ny `sendCustomerPortalEmail(to, type, vars)` som henter template fra `email_templates`-DB med fallback til `EMAIL_TEMPLATE_DEFAULTS`.

**Frontend-filer:**
- `client/src/pages/min-side/MinSideApp.tsx` — alle visninger (login, dashbord, ordre, adresse, cancel) i én fil. Wouter sub-router under `/min-side/*`, React Query mot `/api/customer-portal/me` med `staleTime: 0` for fersk data etter handlinger. Dato-input begrenset til mellom i morgen og 6 mnd fram. Cancel-flyt har 5-trinns wizard: Velg når (umiddelbart vs neste fakturadato) → grunn → bekreftelse.
- `client/src/App.tsx` — `/min-side/*` registrert som `lazy(() => import("./pages/min-side/MinSideApp"))`.
- `client/src/pages/bestill.tsx` — «Gå til Min side»-knapp på success-trinnet etter fullført bestilling.

**Drift-merknader:**
- Eksisterende `subscriptions`-tabell manglet 14 kolonner som `shared/schema/orders.ts` deklarerte (`engine`, `plan_id`, `next_billing_at`, `paused_until`, `cancel_at_period_end`, `cycle_frequency_unit/value`, `quantity_per_delivery`, `current_cycle_number`, `source_order_id`, `phase_id`, `loyalty_tier`, `pause_reason`, `resumed_at`, `next_price_override`); også `subscription_events`-tabellen og `orders.parent_order_id/subscription_id/is_renewal/source_kind`. Disse ble lagt til via direkte SQL (`ALTER TABLE … ADD COLUMN IF NOT EXISTS …`) siden `npm run db:push --force` blokkeres av en interaktiv TUI-prompt om hvorvidt `parent_order_id` er en kolonne-rename. Ingen eksisterende data berørt — alle nye kolonner er nullable eller har defaults.
- Cancel-grunn lagres som `subscription_events`-rad med `kind='cancel_reason'` rett etter `cancel_at_period_end`/`cancelled`-eventet — adminflyten kan dermed vise grunn ved å parse `payload.reason`.
- `firstNameFor()` bruker `customer.firstName` direkte (kunder har `first_name`/`last_name`, ikke `name`); adresse pre-fylles fra siste ordre fordi `customers`-tabellen ikke har adressefelter — adresse-PUT skriver til hver aktive subs `sourceOrderId`-ordre slik at fornyelses-workeren (`recordRenewalOrder` i `server/storage/subscriptions.ts`) plukker opp endringen ved neste fornyelse.

### Schema/DB-sync (Apr 28, 2026 — task #201)
Hele `shared/schema/*` og prod-DB-en ble reconciled i én pass: 17 manglende tabeller (subscription_plans, subscription_plan_phases, subscription_events, subscription_renewal_keys, loyalty_tiers, order_items, customer_login_codes, customer_login_attempts, product_inventory, image_variants, topic_clusters, video_render_jobs, article_blueprints, campaign_article_links, campaign_landing_pages, click_events, ga4_daily_cache) opprettet, ~80 manglende kolonner lagt til på 16 tabeller (orders.parent_order_id/source_kind/subscription_id/is_renewal, subscriptions.engine/plan_id/paused_until/cancel_at_period_end/next_billing_at/cycle_frequency_*/quantity_per_delivery/current_cycle_number/source_order_id/next_price_override, pipeline_settings.use_visual_engine_v2/*, schedule_runs.mode/*, articles.pillar_article_id/cluster_role, content_plan_items.*, image_log.embedding/*, ad_*-tabeller, m.fl.). 24 foreldreløse kolonner (verifisert ubrukt via `rg`) droppet (orders.review_token/review_token_expires, autopilot_config.mode/daily_budget/auto_publish/etc., admarket_sync_log eldre kolonner, product_reviews norske felt). 3 fortsatt-aktive legacy-kolonner (`brand_gallery_assets.is_canonical_reference/reference_angle/reference_type` — brukt av `server/routes/creative-intelligence.ts`) tatt inn i schemaet med kommentar.

**Verifisert sluttilstand:** `npm run db:push -- --force` kjører til ferdig uten interaktive prompter og uten endringer (ingen diff). Ingen "column X does not exist"/"relation Y does not exist" i app-loggene. Et lite hjelpe-skript `scripts/db-push-noninteractive.sh` driver `db:push --force` uten reell tty hvis fremtidig schema-drift skulle gjøre at TUI-en igjen ber om rename-bekreftelse — det velger alltid "+ create column" (default highlighted) for rename-prompter og "No, add the constraint without truncating" for unique-constraint-prompter, så det er trygt å bruke i automatisering. Hvis du faktisk vil rename en kolonne (ikke bare add+drop), bruk `npm run db:push` interaktivt direkte. Task #571 byttet implementasjonen til en Python-pty-wrapper (`scripts/db-push-pty.py`) — den gamle `script(1)`-baserte versjonen leverte aldri tastetrykk inn i drizzle-kit sin raw-mode-stdin og lot derfor TUI-en blokkere; den nye sender Enter når "❯"-cursoren er stabil og lar `db:push --force` faktisk fullføre uten manuell intervensjon.

### Site-switcher + Network-admin (Apr 30, 2026 — task #480)
Multi-front platform-admin: en bruker kan ha forskjellig rolle per front, super-admin får network-oversikt.

**Ny tabell (`shared/schema/fronts.ts`):** `front_users` (`userId`, `frontId`, `role` enum owner/editor/viewer/custom, `customLabel`, `grantedAt`, `grantedBy` + unik `(user_id, front_id)`-index). Backfill ved oppstart (`backfillFrontUsersForExistingAdmins` i `server/storage/fronts.ts`) gir alle aktive admin-brukere `owner`-rolle på alle eksisterende fronter — idempotent via `ON CONFLICT DO NOTHING`.

**Endret tabell:** `user_invites.front_roles` (jsonb, nullable) lagrer `[{frontId, role, customLabel?}]` så invitasjoner kan konfigureres med per-front-tilganger som påføres ved aksept.

**Backend (`server/routes/admin-me.ts`):**
- `GET /api/admin/me/fronts` — fronter brukeren har tilgang til (alle aktive for super-admin), m/ rolle og `activeFrontId` fra sesjonen.
- `POST /api/admin/me/active-front` — bytter aktiv front i sesjonen etter tilgangs-sjekk via `userCanAccessFront`.
- `GET /api/admin/network/fronts` (super-admin) — KPIer (ordre/omsetning siste 30d via `orders.orderValue`, totalt antall kunder, antall admins), helse-status (computeFrontHealth: `down` hvis inaktiv, `warn` uten admin eller uten innlogging siste 14 dager, ellers `ok`), sist-innlogget per front.
- `GET/POST/DELETE /api/admin/network/fronts/:frontId/users` — front_users-administrasjon (super-admin).
- `getAdminMe` i `server/auth.ts` returnerer nå `req.session.frontId` (tidligere hardkodet null).

**Invite-utvidelse (`server/routes/admin-invites.ts`):** `POST /api/admin/invites` aksepterer valgfritt `frontRoles: [{frontId, role, customLabel?}]`. Ved aksept (`POST /api/auth/invites/:token/accept`) påføres rollene via `grantFrontAccess`.

**Frontend:**
- `client/src/pages/admin/_shell/_shell.tsx` — site-switcher i top-bar henter ekte fronter fra `/api/admin/me/fronts` (mock fallback hvis tom). `switchActiveFront()` POSTer til `/api/admin/me/active-front` og invaliderer queries. Footer "Ny front"/"Administrer" lenker til `/admin/matrixcore/fronts` og `/admin/matrixcore/network`. Ny nav-item `network` under `MULTI-FRONT`-gruppen.
- `client/src/pages/admin/_shell/NetworkAdmin.tsx` (ny) — super-admin-side med KPI-kort + tabell (Front | Helse | Ordre 30d | Omsetning 30d | Kunder | Admins | Sist innlogget). Viser "Kun for super-admin" for andre roller.
- `client/src/pages/admin/_shell/InviterMedlemModal.tsx` — ny seksjon "Front-tilgang (valgfritt)" med dropdown per front (Eier/Redaktør/Lese/Tilpasset eller "Ingen tilgang").

**Tester (`server/routes/admin-me.test.ts`):** 7 unit-tester for `computeFrontHealth` som dekker hele regel-matrisen (down/warn/ok), inkludert grenseverdier.

**Drift:** `front_users` og `user_invites.front_roles` opprettet via direkte SQL (`ALTER TABLE … ADD COLUMN IF NOT EXISTS`) siden `npm run db:push` blokkerer på interaktiv prompt for urelaterte tabeller (cross_channel_sends rename). Schema-filen er kanonisk.

### Multi-front-fundament + Setup-wizard (Apr 29, 2026 — task #222)
T1 av ordre-arkitekturen: bygget grunnlaget for at matrixcore-hub kan drive flere kunde-vendte fronter (vita-pura, royal-tan, winter-glow, …) fra én admin med én kunde-graf. Se `docs/architecture/00-overview.md` og `01-multi-front.md` for fullt bilde, `02-data-model.md` for skjema-detaljene, `08-fraud-cross-front.md` for *hvorfor* `customers` ikke får `front_id`.

**Nye tabeller (`shared/schema/fronts.ts`):** `fronts`, `system_settings`, `company_profiles`, `tracking_profiles`, `email_sender_profiles`, `terms_versions`, `customer_consents`, `payment_methods`, `payment_events`, `invoices`, `email_outbox`. Alle bruker `varchar("id").primaryKey().default(sql\`gen_random_uuid()\`)` matchende eksisterende konvensjon — ingen ID-typeendringer noe sted.

**Endringer på eksisterende tabeller (kun nullable tilegg):** `orders.front_id`, `orders.payment_method`, `orders.payment_status`; `subscriptions.front_id`. Indekser på alle nye `front_id`-kolonner. *Ikke* lagt til på `customers` — global kunde-graf for cross-front fraud-deteksjon, RFM, CLV.

**Backend-filer:**
- `server/storage/fronts.ts` — CRUD for fronts/profiles/system-settings + `ensureDefaultFront()` idempotent backfill (oppretter default firma + sender + tracking + front, backfiller `front_id = NULL` rader på orders/subs/invoices/email_outbox, lagrer `default_front_id` i system_settings).
- `server/services/front-resolver.ts` — per-request resolver med 60s in-memory cache. Prioritet: `x-front-id` header → `x-front-slug` → host-match mot `fronts.domain` → subdomene → default. Returnerer `FrontContext { front, company, tracking, emailSender, allowedPaymentMethods, platformMode }` med arv fra default-profiler når front-spesifikke er null. `invalidateFrontCache()` kalles fra mutasjons-ruter.
- `server/middleware/front.ts` — fester `req.front` på alle requests; aldri throw (default-front fallback hvis resolve feiler).
- `server/routes/setup.ts` — `GET /api/setup/health` (offentlig, brukes av SetupBanner; auto-detekterer ferdig-status: company_profiles>0, email_sender_profiles>0, fronts>0, platform_mode satt), `GET/PATCH /api/admin/system-settings`, `POST /api/admin/setup/step/:id`.
- `server/routes/fronts.ts` — full CRUD på `/api/admin/fronts`.
- `server/storage/orders.ts` — `getOrderStats` hardenet med per-query try/catch + `EMPTY_ORDER_STATS` fallback (500-bug skyldtes at en av de 6 sub-queries kunne kaste på partielle data; hver kjører nå isolert).
- `server/storage/types.ts` + `server/storage.ts` — `IStorage` utvidet med fronts-CRUD + system-settings-aksess; `DatabaseStorage` binder gjennom til `server/storage/fronts.ts`.
- `server/routes.ts` — wired: imports + `await ensureDefaultFront()` ved oppstart + `app.use(frontMiddleware)` + `registerSetupRoutes()` + `registerFrontsRoutes()` etter seed-hooks.

**Frontend-filer:**
- `client/src/pages/admin/_shell/Setup.tsx` — 10-stegs wizard (`/admin/matrixcore/setup`) med kort per steg, "marker ferdig"/"hopp over"-knapper, auto-detektert grønn pill når dataene faktisk eksisterer. Norsk UI.
- `client/src/pages/admin/_shell/Fronter.tsx` — CRUD-liste (`/admin/matrixcore/fronts`) med opprett/rediger-modal, default-pill, host/subdomene-felt.
- `client/src/pages/admin/_shell/Innstillinger.tsx` — `<PlatformModeBryter />`-komponent: 3 store kort for `woo_only`/`hybrid`/`standalone` med live PATCH til system-settings.
- `client/src/pages/admin/_shell/_shell.tsx` — `<SetupBanner />` injisert over `<main>`; henter `/api/setup/health` + dismiss per session i `sessionStorage`. Ny `MULTI-FRONT`-gruppe i `matrixcoreNav` med Setup + Fronter.
- `client/src/pages/admin/_routes.ts` — `setup` + `fronts` registrert under matrixcore-namespace.

**Drift-merknader:**
- `npm run db:push --force` ble igjen blokkert på samme parent_order_id-rename-prompt (pre-eksisterende drift fra task #201, ikke fra task #222). Bypassed med direkte SQL `ALTER TABLE … ADD COLUMN IF NOT EXISTS …` for samtlige nye tilegg — funksjonelt ekvivalent med additive db:push, ingen ID-endringer, ingen drops. `scripts/db-push-noninteractive.sh` (fra #201) burde fungere som permanent fiks; ikke endret i denne tasken.
- Backward-compat garantert: alle nye `front_id`-kolonner er nullable; eldre kode som ikke vet om fronter fortsetter å fungere; `ensureDefaultFront` kjører ved hver oppstart og backfiller idempotent.
- Plattform-modus default = `hybrid` for nye installasjoner (Woo + Matrixcore side om side). Bytte via `PATCH /api/admin/system-settings` body `{ platform_mode: { mode: "..." } }` eller via UI-bryteren i Innstillinger.

### Faktura + 3PL + Regnskap (Apr 29, 2026 — task #223)
T2 av ordre-arkitekturen: faktura-kjernen, 3PL-kontrakten og NS 4102-regnskap. Se `docs/architecture/04-invoice-lifecycle.md` (sekvens-bevarende fakturanummer YYYY-NN-NNNNN, KID mod-10, 3-seksjons PDF, void-på-PDF-feil), `05-3pl-integration.md` (X-3PL-Key/Sign/TS HMAC-auth, 4 endepunkter under `/api/3pl/v1/*`, idempotens på `(partnerId, providerRef)`), `06-accounting.md` (NS 4102-kontoplan, doble bokførings-rader, periode-låsing med CSV/SIE/SAF-T-eksport).

**Nye tabeller (`shared/schema/billing.ts` + `accounting.ts`):** `invoice_sequence`, `invoice_ledger`, `invoice_archive`, `shipments`, `accounting_accounts`, `accounting_periods`, `accounting_entries`, `accounting_voucher_seq`, `bank_imports`, `unmatched_payments`. `invoices`-tabellen utvidet med `delivery_method`, `kid`, `vat_breakdown` (jsonb), `free_text_note`, `pdf_hash`, `archived_at`, `voided_at`, `void_reason`, `credit_note_of`. `orders`-tabellen utvidet med `engine` (woo/internal), `delivery_method` (in_package/email/portal_only), `withdrawal_deadline`.

**Backend-tjenester:**
- `server/services/billing/sequence.ts` — atomisk `assignNextInvoiceNumber(year)` med Postgres advisory-lock per år. Format `YYYY-01-NNNNN`.
- `server/services/billing/kid.ts` — mod-10 (Luhn-variant) på fakturanummer, stabil reproduksjon.
- `server/services/billing/pdf.ts` — 3-seksjons PDF (selger/kjøper, varelinjer + MVA-spek, KID/betalingsinfo) via PDFKit.
- `server/services/billing/archive.ts` — SHA-256 + opplasting til `/.private/invoices/{year}/{nummer}.pdf` med 10-års retention.
- `server/services/billing/invoice-service.ts` — `issueInvoice/markPaid/creditInvoice/voidInvoice/writeoff`. Sekvens-bevarende void-path: hvis PDF/arkiv feiler etter nummer-tildeling, skrives en `voided`-faktura med samme nummer + `voidReason='pdf_generation_failed'` (Bokføringsloven §10).
- `server/services/billing/status-cron.ts` — daglig overdue-flagging.
- `server/services/accounting/{chart-of-accounts,entries,periods,bank-import,exports,voucher-seq}.ts` — NS 4102-seed, doble bokføringer (Dr 1500 / Cr 3000+2700 ved issued, m.fl.), periode-låsing med CSV/SIE 4/SAF-T XML-eksport, OCR-flatfil + CAMT.054 XML-parser.
- `server/services/threepl/{api-key-auth,shipment-service,tracking-poller,woo-hook}.ts` — HMAC-SHA-256-validering med 5-min skew + per-partner rate-limit, idempotens på `(partnerId, providerRef)`, carrier-stubs (postnord/bring/helthjem) som returnerer tom liste hvis creds mangler, Woo `order.completed` → samme `markShipped`-flyt.

**Routes:** `server/routes/billing-admin.ts` (8 endepunkter under `/api/admin/billing/*`), `server/routes/accounting-admin.ts` (10 endepunkter under `/api/admin/accounting/*`), `server/routes/threepl.ts` (4 endepunkter under `/api/3pl/v1/*`). Alle wired i `server/routes.ts`.

**Frontend-filer:** `client/src/pages/admin/_shell/Fakturaer.tsx` (KPIer + liste + drawer + restkontroll-tab), `Regnskap.tsx` (perioder med close-knapp + bank-import-opplasting + NS4102-seed). Begge under ny `ØKONOMI`-gruppe i `nettbutikkNav` og registrert i `_routes.ts`.

**Drift-merknader:**
- `npm run db:push --force` blokkert (samme parent_order_id-rename-prompt fra task #201). Brukte direkte `psql`-DDL hentet fra schema-filene for alle nye T2-tabeller + nullable kolonner. `scripts/db-push-noninteractive.sh` (fra #201) er den langsiktige fiksen.
- Smoke-verifisert: alle nye admin-routes returnerer 200; `POST /api/admin/billing/invoices/issue` mot seedet `ord-test-1` produserte fakturanummer `2026-01-00001` med KID `202601000013`. Object-storage-sidecar avviste skriving i dev-containeren ("no allowed resources"), så sekvens-bevarende void-path utløstes — fakturanummeret er forbrukt iht. Bokføringsloven §10. Happy path forventes i produksjon der sidecar har tillatelser.
- 3PL-poller, overdue-cron og Woo-hook registreres ved oppstart i `server/scheduler/index.ts`.

### E-post-spor + angrerett (Apr 29, 2026 — task #224)
T3 av ordre-arkitekturen: full e-post-livssyklus rundt ordre + Forbrukertilsynet-konform angrerett. Se `docs/architecture/03b-email-and-withdrawal.md` for detaljert lov-grunnlag, datamodell, mal-arv og endepunkter.

**Nye tabeller (`shared/schema/billing.ts`):** `customer_documents` (kvitteringer/fakturaer/angrerettskjema med SHA-256 + retention), `withdrawal_requests` (status pending/approved/rejected/refunded + admin-felter), `email_template_overrides` (per-front-overstyringer, fallback til `email_sender_profiles.templates` → defaults). `email_outbox` utvidet med `kind`, `relatedOrderId`, `relatedCustomerId`, `messageId`, `bouncedAt`, `complainedAt`, `deliveredAt`, `attachmentRefs[]` + `UNIQUE (related_order_id, kind)` for idempotens. `npm run db:push --force` synket alt rent.

**Backend-tjenester:**
- `server/services/email/dispatcher.ts` — `sendOrderEmail({ orderId, kind, attachments? })`, `sendCustomerEmail(...)`, `recordWebhookEvent(...)`. Idempotent (UNIQUE constraint), engine-aware (`DEFAULT_ENGINE_POLICIES`: order/shipping/invoice = `if_woo_off`, withdrawal/refund = `always`), mal-arv, vedlegg lagret i `customer_documents`, communicationLog backfill. Resend kalles via `REPLIT_CONNECTORS_HOSTNAME` per integrations-skill.
- `server/services/email/withdrawal-pdf.ts` — Forbrukertilsynets standardiserte angrerettskjema som PDF. Snapshotter aktiv `terms_versions`-rad (`kind='withdrawal'`).
- `server/email-templates-defaults.ts` — 6 nye defaults: `shipping_confirmation`, `invoice_issued`, `withdrawal_received`, `withdrawal_approved`, `withdrawal_rejected`, `refund_receipt` med `SAMPLE_DATA`.
- `server/fraud-engine.ts::recordBounceSignal(orderId)` — kalt fra Resend-webhook ved bounce/complaint, oppretter fraud-signal.
- T2-`shipment-service.ts::markShipped()` utvidet til å kalle dispatcher: `shipping_confirmation` + angrerettskjema som vedlegg + faktura-vedlegg når `deliveryMethod='email'` + separat `invoice_issued`-mail.

**Routes:**
- `server/routes/customer-portal.ts` (utvidet) — `GET /api/customer-portal/orders/:orderId` (detalj med dokumenter + withdrawal-status), `POST /api/customer-portal/orders/:orderId/withdrawal` (påberop angrerett, idempotent), `GET /api/customer-portal/withdrawals/:id`, `GET /api/customer-portal/orders/:orderId/documents`, `GET /api/customer-portal/documents/:docId` (signert lenke).
- `server/routes/withdrawals-admin.ts` — `GET /api/admin/withdrawals` (liste m/ filter status/limit), `GET /api/admin/withdrawals/:id`, `PATCH /api/admin/withdrawals/:id` (action `approve`/`reject`/`mark_refunded` + adminNote + refundAmount). Sender `withdrawal_approved`/`withdrawal_rejected`/`refund_receipt` via dispatcher.
- `server/routes/webhooks-resend.ts` — `POST /api/webhooks/resend` med Svix-signaturverifisering (RESEND_WEBHOOK_SECRET), kaller `recordWebhookEvent()` og `recordBounceSignal()`.
- Alt registrert i `server/routes.ts`.

**Frontend:**
- `client/src/hooks/useAdminApi.ts` — ny `useWithdrawals({ status?, limit? })` + `WithdrawalRow`-type.
- `client/src/pages/admin/_shell/Returbehandling.tsx` — ny "Angrerett-saker"-seksjon (4 KPIer + tabell med Mottatt/Kunde/Front/Ordre/Beløp/Status/Begrunnelse) over den eksisterende avbrutte-ordre-seksjonen, koblet til `/api/admin/withdrawals`.

**Drift-merknader:**
- Resend-webhook krever `RESEND_WEBHOOK_SECRET` (Svix) — ikke satt i dev; webhook returnerer 401 inntil secret er satt i prod.
- Mal-arv: `email_template_overrides` (front_id, kind) → `email_sender_profiles.templates[kind]` → `DEFAULT_TEMPLATES[kind]`. Admin-UI for overstyringer kommer i senere task.
- Refund-utbetaling via PSP er stub'et til `mark_refunded` (manuell admin-handling); PSP-integrasjon kommer i T5/T8.

### Ordre-arkitektur T4 — Sequential checkout pipeline (Apr 29, 2026 — task #225)
Bygd full sekvensiell checkout-pipeline (form_invoice / form_payment / cart) med kunde-vendt standalone-route `/c/:frontSlug/:orderDraftId`, identitets-graf, SMS-verifisering, kreditt-policy-motor, fraud-blokk og tracking-firewall. Se `docs/architecture/03-checkout-pipeline.md`, `07-fraud-and-identity.md`, `08-tracking-firewall.md`, `09-credit-policy.md` for design.

**Pipeline-rekkefølge** (`server/services/checkout-pipeline.ts`): bot-vern (honeypot + min fill-time) → zod-validering → normalize (telefon E.164, e-post lowercase + gmail-tag-strip, adresse, navn) → policy-resolve (per produkt/marked/front) → identity-graph signal-scoring → fraud-score → SMS-policy (om verifisering kreves) → kreditt-evaluering (kun faktura) → fraud-blokk ved score ≥ 91 → atomisk ordre-create med items + fingerprint + consents → identity-graph post-write → tracking-gate decision (auto / pending / discard).

**Score-bånd:** 0–60 = approved (tracking fyrer umiddelbart), 61–90 = pending_review (tracking i kø — `pending_tracking_queue`), 91+ = rejected/discarded (tracking droppes til `discarded_tracking_log`).

**Backend-filer:**
- `server/checkout/normalize.ts` — `normalizePhone` (NO E.164), `normalizeEmail` (gmail tag-strip), `normalizeAddress`, `normalizeName`.
- `server/checkout/policy.ts` — `resolveCheckoutPolicy({ productId, marketCode, frontId })` med arv `system_settings → market_policies → product_checkout_overrides`. Returnerer `{ checkoutType, allowedPaymentMethods, defaultPaymentMethod, currency, vatRate, invoiceDueDays, allowInvoiceFallback, fallbackProviders, source }`.
- `server/services/identity-graph.ts` — recordOrder + evaluateMutationsAgainstGraph (telefon/e-post/adresse-mutasjoner mellom kjente identiteter, geo-avstand, phone_blacklist).
- `server/services/credit-policy.ts` — evaluerer per kunde mot `credit_policies` + live `getInvoiceSummary` fra ledger; logger til `credit_check_log`. Null-guards på `maxSinglePurchase/maxOutstandingCount/maxOutstandingAmount/maxOverdueCount` (alle nullable i schema, default 0).
- `server/services/sms-verification.ts` — bcrypt-hash 6-sifret kode, 10 min TTL, rate-limit 5/time/telefon + 20/time/IP, 5 forsøk per kode.
- `server/services/tracking-dispatcher.ts` — `fire(orderId, eventKind, payload)` gates per `orders.tracking_gate_status`; queues til `pending_tracking_queue` ved pending; discards til `discarded_tracking_log` ved rejected. `flushApprovedTracking(limit)` plukker `status='queued' AND order godkjent` og fyrer.
- `server/services/checkout-pipeline.ts` — `submitCheckout(input)` orkestrerer hele kjeden, returnerer `{ ok, orderId?, requiresSms?, blockReason?, score, fraudFlags }`.
- `server/routes/checkout.ts` — alle endepunkter under `/api/checkout/*` + admin-oversikter `/api/admin/{credit-policies,checkout-attempts,pending-tracking,phone-blacklist}`. Drafts lagres som `system_settings` JSONB-rader med 24t TTL.
- `server/scheduler/index.ts` — `tracking-flush-tick` hvert 60s kaller `flushApprovedTracking(50)`.

**Schema-tilegg (`shared/schema/checkout.ts`):** `market_policies`, `product_checkout_overrides`, `identity_nodes`, `identity_edges`, `identity_mutation_log`, `credit_policies`, `credit_check_log`, `checkout_verifications`, `checkout_attempts`, `order_fingerprints`, `pending_tracking_queue`, `discarded_tracking_log`, `phone_blacklist`. Nye kolonner på `orders`: `identity_mutation_flags`, `verification_required`, `verification_status`, `verified_at`, `tracking_gate_status`, `tracking_fired_at`, `tracking_approved_by`. Nye kolonner på `customers`: `last_verified_at`, `verification_bypass_until`, `credit_status`, `credit_checked_at`.

**Frontend-filer:**
- `client/src/pages/customer-facade/CheckoutFacadePage.tsx` — singel-fil 3-variant facade (form_invoice / form_payment / cart) med SMS-modal. Lazy-route `/c/:frontSlug/:orderDraftId` registrert i `App.tsx`. Etter `/api/checkout/submit` med en ikke-faktura-metode kaller `startPspSession` `/api/checkout/psp-session` med `provider=vipps|klarna|stripe` og `mode=redirect`: Vipps/Stripe gir `window.location.assign(redirectUrl)`, Klarna injiserer returnert `htmlSnippet` (script-tags re-injiseres så de kjører) i en container på siden. `requirePsp`-feil rendres som klikkbare fallback-knapper. `PaymentMethodPicker` viser radio-knapper med Vipps/Klarna/Kort-badges (skjult `<select data-testid="select-payment-method">` beholdes for bakoverkompatibilitet).
- `client/src/lib/trackingGuard.ts` — `fireOrPoll(orderId, status, eventBuilder)` poller `/api/order/:id/tracking-state` ved pending og fyrer kun når approved.
- `client/src/pages/admin/_shell/NettbutikkInnstillinger.tsx` — 3 faner (kreditt / SMS / tracking) under `/admin/nettbutikk/innst`, henter `/api/admin/credit-policies` + `/api/admin/checkout-attempts?kind=sms_request` + `/api/admin/pending-tracking`.
- `client/src/pages/admin/_shell/SvindelSenter.tsx` — utvidet med `<TrackingFirewallSection />` (pending tracking-kø + telefon-svarteliste).
- `client/src/pages/admin/_routes.ts` — `innst` registrert under nettbutikk-namespace.

**Drift-merknader:**
- `npm run db:push --force` blokkeres fortsatt av interaktive rename-prompter (samme drift som task #201/#222). Alle 13 nye tabeller + nye kolonner er opprettet via direkte `executeSql`-SQL — ingen ID-typeendringer, alle additive. Hadde også å pre-droppe `orders.review_token`/`review_token_expires` (orphans fra task #201) og `impression_events.ip_hash` (orphan) før push kunne kjøre uten prompter; disse var allerede døde i kodebasen.
- `system_settings`-tabellen (deklarert i `shared/schema/fronts.ts` task #222) manglet faktisk i prod-DB ved oppstart — opprettet med `CREATE TABLE IF NOT EXISTS system_settings (id varchar PRIMARY KEY DEFAULT gen_random_uuid(), key text NOT NULL UNIQUE, value jsonb NOT NULL DEFAULT '{}'::jsonb, updated_at timestamp DEFAULT now() NOT NULL)` + index. Drafts bruker nå `key = "draft:<id>"` med 24t TTL i `value.expiresAt`.
- `req.front` er `FrontContext | null` der `FrontContext.front: Front` — bruk `req.front?.front?.id` for front-ID (ikke `req.front?.id`).
- `pending_tracking_queue`-kolonnen heter `attempt_count` i DB (ikke `attempts`); admin-endepunktet aliaser `attempt_count AS "attempts"` i SQL.
- `NerveShell` krever `brand`, `productName`, `pageCrumbs`, `pageTitle`, `pageSubtitle`, `nav`, `accent` (ikke `hub`/`title`/`testId`); `Card` har ikke `testId`-prop (bruk wrappende div eller la være).
- Smoke-testet end-to-end: `POST /api/checkout/draft` → `GET /api/checkout/draft/:id` returnerer draft + policy korrekt. Admin-endepunkter `pending-tracking`, `phone-blacklist`, `credit-policies` returnerer tomme tabeller (forventet — ingen data ennå).


### Ordre-arkitektur T5 — Stripe payment-provider (Apr 29, 2026 — task #226)
Bygd PSP-lag etter adapter-mønster med Stripe som første implementasjon. Per-front-credentials i `payment_providers`, idempotent webhook med `provider_event_id` som unique-konstraint, refusjoner via T2-faktura-hooks, alle suksess-events går via T4 `TrackingDispatcher`. Norsk admin-UI under `koblinger/betalinger`.

**Adapter-mønster** (`server/services/payments/payment-provider.ts`): `PaymentProvider`-interface med `createPaymentIntent`, `createCheckoutSession`, `createSubscription`, `createRefund`, `verifyWebhookSignature`, `dispatchWebhookEvent`. `PaymentProviderError` har stabile koder (`provider_not_configured`, `invalid_amount`, `stripe_*`). Nye PSPer (Vipps T8, Klarna) implementerer interfacet og registreres i `registry.ts` uten å røre webhook- eller checkout-koden.

**Backend-filer:**
- `server/services/payments/stripe-adapter.ts` — wrapper rundt Stripe SDK med idempotency-keys på alle write-kall (`pi:<orderId>`, `cust:<orderId>:<email>`, `sub:<subscriptionId>`, `refund:<paymentId>:<amount>`). Støtter både on-session (Elements) og off-session (recurring renewal) PaymentIntents.
- `server/services/payments/registry.ts` — `resolveProvider(frontId, "stripe")` med in-memory-cache; oppslag i `payment_providers`-tabell (per-front rad), så fallback til `sites.psp_*`-kolonner, så env-variabler. `clearProviderCache` ved create/update/delete fra admin-UI.
- `server/services/payments/stripe-webhook-handler.ts` — idempotent dispatcher (`payment_events` UNIQUE på `provider_event_id`). Håndterer `payment_intent.succeeded/failed`, `charge.refunded`, `invoice.paid` (recurring renewal), `customer.subscription.updated`, `checkout.session.completed`. Suksess kaller T2 `markInvoicePaid` på linket faktura, full refusjon kaller `creditInvoice`. Alle suksess-events fyrer både `purchase_pixel` og `purchase_capi` via T4 `TrackingDispatcher.fire` for klient/server-tracking.
- `server/services/payments/stripe-billing-adapter.ts` — implementerer T4-`BillingAdapter`-interfacet for abo-fornyelser. Finner forrige vellykkede betaling for `subscriptionId`, gjenbruker `providerCustomerId` + lagret `paymentMethodId`, og oppretter off-session PaymentIntent. Faller tilbake til faktura-flyt hvis Stripe ikke konfigurert eller ingen lagret betalingsmetode finnes. Aktiveres ved oppstart i `server/index.ts` via `maybeActivateStripeBilling`.
- `server/routes/payments.ts` — `POST /api/webhooks/stripe/:frontId` (rå-body via `req.rawBody` fra eksisterende JSON-middleware-verify-hook), `POST /api/checkout/psp-session` (intent|redirect-modus; støtter `provider=stripe|vipps|klarna`, tvinger `mode=redirect` for vipps/klarna, setter automatisk `metadata.pushUrl` til `/api/webhooks/klarna/<frontId>` og returnerer `htmlSnippet` for klarna-widget), `GET /api/checkout/psp-config`, `POST /api/admin/orders/:id/refund` (full eller delvis), `GET /api/admin/payments[/:id]?provider=&status=&frontId=&limit=`, CRUD `/api/admin/payment-providers` med maskerte secrets (`••••<last4>`).

**Schema-tilegg (`shared/schema/payments.ts`):**
- `payments` — én rad per PaymentIntent. Felter: `orderId`, `subscriptionId`, `frontId`, `provider`, `status`, `amount` (øre), `refundedAmount`, `currency`, `providerPaymentIntentId`, `providerChargeId`, `providerCustomerId`, `providerSubscriptionId`, `failureCode`, `failureMessage`, `metadata`. UNIQUE `(provider, providerPaymentIntentId)`.
- `payment_providers` — per-front PSP-konfig. UNIQUE `(frontId, provider)`. Felter: `mode` (test|live), `accountLabel`, `publishableKey`, `secretKey`, `webhookSecret`, `markets`, `isActive`. Row-type heter `PaymentProviderConfig` (interface-navn `PaymentProvider` reservert til adapter).
- Utvidelse av `payment_events` (`shared/schema/fronts.ts`): `providerEventId` (UNIQUE — idempotency-grunnlag), `paymentId`-fkey.

**Frontend-filer:**
- `client/src/pages/admin/_shell/StripeBetalinger.tsx` — single-file admin-side under `/admin/koblinger/betalinger`. Lister Stripe-konti per front (med fallback-rad), viser maskerte secrets, KPI-kort (aktive/live/fullførte/omsetning), AI-innsikt (advarsel ved kun-test-modus eller mislykkede betalinger), inline-form for opprett/rediger/slett, tabell over siste 50 transaksjoner med status-pill og feilkoder.
- `client/src/pages/admin/_routes.ts` — `betalinger: "StripeBetalinger"` registrert under `koblinger`-namespace.
- `client/src/pages/admin/_shell/_shell.tsx` — `koblingerNav` utvidet med "Betalinger (Stripe)" under INFRASTRUKTUR-seksjonen.

**Drift-merknader:**
- `npm run db:push` (uten `--force`) gikk gjennom for `payment_providers` + `payments`. Eksisterende `payment_events`-tabell utvidet additivt med `provider_event_id` (unique) + `payment_id` — ingen prompter.
- Stripe SDK installert via package-management (`stripe` npm-pakke). Versjon plukkes opp av Stripe-konstruktøren default — ikke pin `apiVersion` i adapteren (Stripe sin `LatestApiVersion` namespace-eksport finnes ikke i v18-typene).
- Stripe-typene har gått over til expanded-only på `Invoice.subscription`/`Invoice.payment_intent`/`Invoice.charge`. Webhook-handleren caster til lett interface for å hente IDs uten å miste type-trygghet andre steder.
- `orders`-tabellen har **ingen** `updatedAt`-kolonne — `db.update(orders).set({ paymentStatus, ... })` skal ikke inkludere `updatedAt`.
- `TrackingEventKind` i `shared/schema/checkout.ts` har ikke generisk `"purchase"` — bruk `purchase_pixel` (klient) + `purchase_capi` (server). Webhook-handleren fyrer begge ved `payment_intent.succeeded`.
- Webhook-URL pattern: `/api/webhooks/stripe/<frontId|"default">`. Bruk samme strenger som `frontId` i `payment_providers` (eller `"default"` for fallback-rad).
- `req.rawBody` settes opp av JSON-middleware-verify-hook i `server/index.ts` (allerede på plass før T5). Webhook-routen bruker det direkte for `stripe.webhooks.constructEvent(rawBody, sig, secret)`.
- Smoke-verifisert: app starter uten feil med `[StripeBilling] Ingen aktiv Stripe-konfig funnet — beholder noop billing-adapter.` (forventet — ingen `payment_providers`-rader ennå). Når en Stripe-konto opprettes via admin-UI, vil neste oppstart aktivere `StripeBillingAdapter` for abo-fornyelser.

## Task #227 (T6) — Customer-360, review-kø, inkasso & bank-matching (apr 2026)

**Hva ble lagt til:**
- 5 nye Kunde-360-faner (Dokumenter, Vilkår, Fingerprint, Sporing, Reskontro) med real-data fra `/api/admin/customers/:id/{documents,consents,fingerprints,shipments,reskontro}`.
- Identitets-graf (SVG) under "Sporing"-fanen — viser identity_nodes + identity_edges sentrert på kunden, klikk-bare noder viser hvem andre som deler noden.
- Saksmappe-eksport-knapp i Kunde-360 footer — laster ned ZIP fra `/api/admin/customers/:id/case-file` (docs/fingerprint/vilkår/sporing/graf/manifest.json).
- 3 nye admin-sider under nettbutikk-hub: ReviewKo (`/admin/nettbutikk/review`), BankImportMatching (`/admin/nettbutikk/regnskap-import`), InkassoOversikt (`/admin/nettbutikk/inkasso`). Registrert i `_routes.ts` + `nettbutikkNav` (ØKONOMI + RISIKO seksjoner).
- Customer-portal Fakturaer-tab (`/api/customer-portal/fakturaer`).

**Backend-filer:**
- `server/services/billing/payment-matching.ts` — auto-match KID + ±100 øre tolerance, `runMatchingForImport(batchId)` + `runMatchingForAllUnmatched()`. Kalles fra bank-import POST og daglig scheduler.
- `server/services/billing/inkasso.ts` — 1d/14d/28d-tick (`runInkassoTick`), gebyr 24500 øre (245 NOK = 0.7 × gebyrsats 2026 350 kr), idempotent `recordReminder` via UNIQUE(invoiceId, kind).
- `server/services/billing/riverty-export.ts` — CSV med `;` separator, `CollectionsPartner`-interface for fremtidige tredjepartsleverandører.
- `server/services/billing/case-file.ts` — `archiver`-basert ZIP med `manifest.json` + alle dokumenter/vilkår/fingerprints/sporing/graf.
- `server/services/billing/identity-graph.ts` — 1-hop traversal via `identityNodes`/`identityEdges` for Kunde-360.
- `server/routes/collections-admin.ts` — 17 endepunkter (auto-match, manual-match, unmatched, match-candidates, overdue, ready-for-handoff, inkasso-tick, handoff, customers/{id}/{identity-graph,documents,consents,fingerprints,shipments,reskontro,case-file}, orders/{id}/case-file, review/queue + approve/reject). Alle bak `requireAdmin`.
- `server/scheduler/index.ts` — daglige tasks `PaymentAutoMatch` + `InkassoTick`.

**Schema-tilegg (`shared/schema/billing.ts`):**
- `invoice_reminders` — UNIQUE(invoice_id, kind), `kind` ∈ påminnelse/inkasso-varsel/handoff, `due_by_law_at`, `fee_amount` (øre), `snapshot` (JSON).
- `payment_matches` — `mode` ∈ auto/manual/reversal, `amount_matched`, `amount_diff` (for delvis-betaling-sporing).

**Frontend-filer:**
- `client/src/pages/admin/_shell/{ReviewKo,BankImportMatching,InkassoOversikt}.tsx` — bruker `NerveShell` med riktige props (`brand`, `productName`, `pageCrumbs`, `pageTitle`, `pageSubtitle`).
- `client/src/pages/admin/_shell/IdentitetsGraf.tsx` — SVG sirkel-layout (cx=200, cy=160, r=110), node-typer (phone/email/address/device/ip) får distinkte farger; klikk-bare for "delt med X andre kunder".
- `client/src/pages/admin/_shell/Kunde360Drawer.tsx` — utvidet `aktivFane`-type til `KundeFane` (7 verdier), lazy-fetch per fane, `eksporterSaksmappe()` bruker blob-download.

**Drift-merknader:**
- Default-import for logger funker ikke; bruk `import { logger } from "../../logger"` (named export). Path er `../../logger` for services, `../logger` for routes.
- `KpiCard`-prop heter `value` (ikke `verdi`), `accent` (ikke `tone`), `testId` (ikke `testid`). Tilgjengelige `ACCENTS`-nøkler: `blue/cyan/emerald/pink/violet` (ikke `rose/amber`).
- `orders`-tabellen har ikke `updatedAt` — fjern fra `.set({})` ved oppdatering.
- `npm run db:push` (uten `--force`) gikk gjennom denne gangen — kun `payment_matches` + `invoice_reminders` lagt til, ingen rename-konflikter.

### Ordre-arkitektur T8 — Vipps + Klarna PSP-konnektorer (Apr 29, 2026 — task #229)
Lagt til Vipps og Klarna som ekstra PaymentProvider-implementasjoner ved siden av T5 Stripe. Begge bygd direkte mot vendorenes REST-APIer (ingen offisielle server-SDKer brukt). Per-front-credentials i `payment_providers` med ny `config` jsonb for vendor-spesifikke felter. Webhooks med signaturverifisering og samme idempotens-mønster som Stripe (`payment_events.providerEventId` UNIQUE). Vipps har full Recurring-støtte; Klarna har ikke recurring og kaster `klarna_recurring_unsupported`. Komposit billing-adapter i `server/index.ts` velger Vipps eller Stripe per subscription. Norske admin-UIer under `koblinger/vipps` og `koblinger/klarna`.

**Backend-filer:**
- `server/services/payments/vipps-adapter.ts` — Vipps ePayment v1 + Recurring v3 + access-token v1. Cachet bearer-token (TTL 1h med 60s margin). HMAC-SHA256 webhook-verify. `chargeAgreement(agreementId, amount)` brukes av billing-adapter for off-session renewal-charges. Test-host `apitest.vipps.no`, live-host `api.vipps.no` velges av `mode`.
- `server/services/payments/vipps-webhook-handler.ts` — idempotent dispatcher for `payment.captured/failed/cancelled/refunded.v1` + `recurring.agreement.activated/stopped.v1` + `recurring.charge.captured/failed.v1`. Kaller T2 `markInvoicePaid`/`creditInvoice` og fyrer `purchase_pixel`/`purchase_capi` via T4 `TrackingDispatcher.fire`.
- `server/services/payments/vipps-billing-adapter.ts` — implementerer T4 `BillingAdapter`-interfacet for abo-fornyelser. Returnerer `noop-skip` hvis subscription ikke har `agreementId` i metadata (composite-adapter faller da tilbake til Stripe).
- `server/services/payments/klarna-adapter.ts` — Klarna Checkout v3 + Order Management. Region-aware base-URL (`api.klarna.com` / `api-na.klarna.com` / `api-oc.klarna.com`, eller `*.playground.klarna.com` for test). Basic-Auth (`username:password` → `publishableKey:secretKey`). `enabledProducts` i config styrer hvilke metoder som tillates (`pay_now`/`pay_later`/`pay_over_time`). `createSubscription` kaster `klarna_recurring_unsupported`.
- `server/services/payments/klarna-webhook-handler.ts` — push → fetchOrder → reconcile. Klarna signerer ikke payloaden; vi bruker shared bearer-token i `Authorization`. `providerEventId` konstrueres som `klarna:<order_id>:<event_type>:<fraud_status?>` siden Klarna ikke gir event.id.
- `server/services/payments/registry.ts` — `ResolvedConfig` utvidet med `config` jsonb. Vipps/Klarna instansieres med credential-mapping (Vipps: `clientSecret=secretKey`, `clientId/subscriptionKey/MSN` i config; Klarna: `username=publishableKey`, `password=secretKey`, `region/enabledProducts` i config). Eksponert `getProviderPublicConfig`.
- `server/routes/payments.ts` — `POST /api/webhooks/vipps/:frontId` og `POST /api/webhooks/klarna/:frontId` (med `?order_id={checkout.order.id}` placeholder-støtte). Admin upsert-schema utvidet med `config` jsonb og per-vendor påkrevde-felter-validering. `mergeConfig`-helper bevarer maskerte/tomme verdier ved oppdatering. `maskedView` masker secret-ish keys i config-felt.
- `server/index.ts` — composite billing-adapter aktiveres når både Stripe og Vipps er konfigurert; ellers brukes den ene som er aktiv direkte. Vipps prøves først (returnerer raskt `noop-skip` hvis subscriptionen ikke er Vipps); deretter Stripe.

**Schema-tilegg (`shared/schema/payments.ts`):**
- `payment_providers.config` jsonb (default `{}`) — vendor-spesifikk konfig (Vipps: `clientId`/`subscriptionKey`/`merchantSerialNumber`; Klarna: `region`/`enabledProducts`). Migrert via `npm run db:push -- --force`.

**Frontend-filer:**
- `client/src/pages/admin/_shell/VippsBetalinger.tsx` — admin-side under `/admin/koblinger/vipps`. Per-front Vipps-konti, KPI-kort (aktive/live/fullførte/omsetning), AI-innsikt, inline-form med MSN/clientId/subscriptionKey/clientSecret/webhookSecret + markeder, transaksjonstabell.
- `client/src/pages/admin/_shell/KlarnaBetalinger.tsx` — admin-side under `/admin/koblinger/klarna`. Per-front Klarna-konti med region-velger (eu/na/oc), product-toggles (pay_now/pay_later/pay_over_time), Basic-Auth username+password, webhook bearer-token. Transaksjonstabell.
- `client/src/pages/admin/_routes.ts` — registrert `vipps`/`klarna`/`stripe` slugs (sistnevnte alias for `betalinger`-slug for bakoverkompatibilitet).
- `client/src/pages/admin/_shell/_shell.tsx` — `koblingerNav` har nå tre PSP-entries (Stripe/Vipps/Klarna) under INFRASTRUKTUR.

**Drift-merknader:**
- Vipps planRef-format: `"<MONTH|WEEK|YEAR>:<count>:<priceOere>:<navn>"` — parses i adapteren ved `createSubscription`. Avrundes til Vipps-tillatte intervals.
- Vipps webhook-signatur godtar både `Authorization: HMAC <base64>` og `vipps-signature: <base64>`-header. HMAC-SHA256 over rå-body med `webhookSecret`.
- Klarna webhook har **ikke** signering — kun shared bearer-token. URL i Klarna Merchant Portal må settes til `https://<host>/api/webhooks/klarna/<frontId>?token=<webhookSecret>` ELLER med `Authorization: Bearer <webhookSecret>`-header. Adapteren sjekker begge.
- Vipps: nye konfigurasjoner krever `clientId`, `subscriptionKey` og `merchantSerialNumber` i config — admin-form valideres serverside.
- Klarna: `publishableKey` (username) er påkrevd ved opprettelse — Basic-Auth mot Klarna API.
- Composite billing-adapter velger Vipps først bare når subscription har `agreementId` i metadata; Stripe er fallback. Når kun én av PSPene er konfigurert, brukes den direkte.

### Adferdsmotor T0 — composite fraud-engine + signaturer (Apr 29, 2026 — task #301)
Aktivert behavioral fraud-engine i checkout-pipeline trinn 7.5. Fronten samler tastatur-/mus-/lim-inn-signaler i checkout-skjemaer, batch-sendes til `POST /api/tracking/behavior` (rate-limited via `trackingLimiter`), aggregeres til sesjonsmetrikker hvert 5. min, scores per visitor med 4-lags composite (regler 0.40 / supervisert 0.35 / anomali 0.10 / signaturer 0.15) og persisteres på `orders.composite_fraud_score` + `orders.signature_match_ids` i samme transaksjon som ordre-insert. Composite-score med vekt 30% går inn i pipeline `totalScore`. Signatur-promote-jobb kjører daglig; analytikere kan også trigge manuelt fra UI. To nye admin-sider lar saksbehandlere bekrefte svindel/trygg på profiler og signaturer — etiketten driver promotering.

**Backend-filer:**
- `shared/schema/behavioral.ts` — `tenantRegistry`, `signalEventBuffer` (rå-events), `behavioralSessionMetrics` (aggregat per session+visitor), `behavioralProfiles` (visitor-rollup med `last_composite_score`/`last_score_breakdown`/`manual_label`), `behavioralSignatures` (candidate/active/retired med `precision`/`fingerprint_hashes`/`ip_prefixes`/`contact_hashes`), `analystLabels` (audit av menneskelige etiketter).
- `server/services/behavior-engine/ensure-tables.ts` — DDL + ALTER for `orders.composite_fraud_score` (numeric 5,2) og `orders.signature_match_ids` (text[]) + seed av `tenant_registry` med `matrixcore`. Kjøres ved oppstart.
- `server/services/behavior-engine/{profileBuilder,ruleEvaluator,signatureMatcher,composite,signaturePromoter}.ts` + `index.ts` — eksponerer `evaluateBehavioralRisk()`. Regelmotor sjekker submit-tid < 3s, mus-linearitet > 85, paste/correction-ratio, honeypot/webdriver. Signature-matcher gjør prefix/hash-match mot aktive signaturer. Promoter-jobben fremmer kandidater med ≥ 5 obs og precision ≥ 80%, pensjonerer aktive med precision < 40%.
- `server/services/checkout-pipeline.ts` — trinn 7.5 mellom fraud-engine og SMS-verify; `CheckoutContext.sessionId` ny (passet fra `req.session?.id` i `routes/checkout.ts`). Composite-score bidrar 30% inn i `totalScore`. `flags`/`signatureMatchIds` skrives til ordre i samme tx via raw SQL UPDATE (kolonnene er ikke i Drizzle-`orders`).
- `server/routes/tracking.ts` — `POST /api/tracking/behavior` (zod-validert batch: `{visitorId, sessionId, tenantId, events[]}`), bak `trackingLimiter`. Skipper /admin på frontend før POST.
- `server/routes/admin-fraud-behavior.ts` — `GET/POST /api/admin/behavioral/{profiles,signatures,profiles/:id/label,signatures/:id/label,signatures/promote}`. Alle bak `requireAdmin`.
- `server/scheduler/behavior-jobs.ts` + `server/scheduler/index.ts` — `processBehavioralSessionAggregation` i `runQuickTasks` (hvert 5. min), `processSignaturePromotion` i `runDailyTasks`.

**Frontend-filer:**
- `client/src/lib/behaviorTracker.ts` — installer-funksjon med pushState-watcher; måler keydown→keyup dwell, key-flight, paste-event-count, korreksjons-ratio (Backspace/Delete), mus-linearitet (rett-linje + ro-faktor), headless-signaler (`navigator.webdriver`, `plugins=0`). Flush via `sendBeacon` ved `visibilitychange`/submit, ellers `fetch keepalive`. Skipper `/admin/*` helt.
- `client/src/hooks/useEnhancedTracking.ts` — kaller `installBehaviorTracker()` og flusher buffer ved unmount.
- `client/src/pages/admin/_shell/{FraudProfiles,FraudSignatures}.tsx` — NerveShell-baserte sider med KPI-rad, filter-pills, detalj-panel med score-breakdown (Regler/Supervisert/Anomali/Signaturer + ruleHits + signature-match-ids), knapper "Bekreft svindel"/"Bekreft trygg"/"Pensjoner", manuell promote-knapp. Eksponert som `/admin/fraud/profiles` + `/admin/fraud/signatures` (alias) og under nettbutikk-hub `/admin/nettbutikk/fraud-{profiles,signatures}` (RISIKO-seksjon).

**Drift-merknader:**
- `composite_fraud_score` og `signature_match_ids` ligger ikke i Drizzle-`orders`-skjemaet — DDL via `ensureBehavioralTables` ved oppstart, oppdateres med raw SQL UPDATE inni insert-tx.
- Default-tenant er `matrixcore` i alle endepunkter og frontend-payload — `tenant_registry` seedes ved første oppstart.
- `db.execute<T>` krever at T extends `Record<string, unknown>` — `SessionMetricsRow` i `ruleEvaluator.ts` har derfor `[key: string]: unknown` index-signatur.
- Composite-vekter: regler 0.40, supervisert 0.35, anomali 0.10, signaturer 0.15. Pipeline-vekt for composite mot total: 0.30. Promotering: ≥5 obs + ≥80% precision → active; <40% precision → retired.
- Behavior-tracker er idempotent — `installBehaviorTracker()` trygt å kalle ved hver `useEffect`-render. PushState-patchen brukes for å avregistrere listeners ved navigasjon inn i /admin.

### Engine-tenants admin-UI (Apr 29, 2026 — task #391)
Admin-side `/admin/koblinger/engine-tenants` (`client/src/pages/admin/_shell/EngineTenants.tsx`) lister alle rader i `tenant_registry` med status, hash-prefix, rate-limit, lookups og siste API-kall. Detalj-drawer per tenant: redigér display-navn/aktiv/rate-limit/allowed-origins, key-value-tabell for `scoring_weights`, knapper for "Generer engang-nøkkel" og "Roter nøkkel" (begge viser rå-nøkkelen i en modal — kun én gang). Audit-historikk vises nederst i drawer. Backend-endepunkter i `server/routes/engine-api.ts`: `GET /api/admin/engine/tenants`, `GET /api/admin/engine/tenants/:id/audit`, `PATCH /api/admin/engine/tenants/:id`, `POST /api/admin/engine/tenants/:id/rotate-key`, `POST /api/admin/engine/tenants/:id/issue-onetime-key`. Endring/rotasjon logges til `audit_logs` med `entity_type='engine_tenant'`, `entity_id=<tenantId>`, `action ∈ {engine_tenant.update, engine_tenant.rotate_key, engine_tenant.issue_onetime_key}`. Den eksisterende `GET /api/admin/engine/onetime-key/:tenantId` returnerer nå **410 Gone** (i stedet for 404) når nøkkelen er hentet eller utløpt — `consumedOneTimeKeys`-buffer husker tenants i 60 min etter consume. Tenant-cache i `engine-auth.ts` invalideres etter hver patch/rotate. `shared` cross-tenant-tenanten er beskyttet mot endring/rotasjon (returnerer 400).

## Tjenester-oversikt i admin (Apr 2026)

Samlet status- og oppsett-side for alle eksterne tjenester appen bruker.
Tilgjengelig på `/admin/koblinger/tjenester` — sidebar-element i Koblinger-hub
under INFRASTRUKTUR.

**Backend** (`server/routes/admin-services.ts`):
- `GET /api/admin/services` — beriket status for 8 tjenester med summary
  (connected/missing/error/total). Statusberegning skjer live ved hvert kall.
- `POST /api/admin/services/:slug/test` — gjør et faktisk kall mot leverandøren
  (Twilio fetch account, Resend list domains, Anthropic /v1/models, OpenAI
  /v1/models, Object Storage bucket.exists, payment_providers count).
- Tre credential-mekanismer som speiles i `credentialKind`-enum:
  - `replit_connector` — Twilio, Resend, OpenAI, Object Storage. Vi prober
    `https://$REPLIT_CONNECTORS_HOSTNAME/api/v2/connection?include_secrets=true`.
  - `env_var` — Anthropic (`ANTHROPIC_API_KEY`). OpenAI faller automatisk
    tilbake til `OPENAI_API_KEY` hvis konnektor mangler — både status og
    live-test gir da samme svar.
  - `db_row` — Stripe/Vipps/Klarna fra `payment_providers`-tabellen
    (multi-tenant, en rad per front).
- Begge endepunkter beskyttet av `requireAdmin` fra `server/auth.ts`.
- Connector-secrets returneres aldri i payload — kun ja/nei + statustekst.

**Frontend** (`client/src/pages/admin/_shell/Tjenester.tsx`):
- KPI-rad med tilkoblet/ikke-koblet/feil-tellere.
- Tjenester gruppert per kategori (kommunikasjon/AI/lagring/betaling).
- Per rad: status-pill + credential-type-tag + setup-instruksjon (kun
  synlig når status≠connected) + "Test tilkobling"-knapp + kontekstuell
  CTA ("Konfigurer →" for db_row, "Connectors-panel"/"Secrets-panel"-hint
  for de andre to).
- Test-mutation invalideringsstrategi: refresh av status etter hvert
  vellykket testkall slik at endringer i Connectors/Secrets reflekteres
  umiddelbart.

**Registrering:**
- `server/routes.ts` — `registerAdminServicesRoutes(app)` (linje ~565).
- `client/src/pages/admin/_routes.ts` — `tjenester: "Tjenester"` i
  koblinger.pages-mapping.
- `client/src/pages/admin/_shell/_shell.tsx` — `koblingerNav()` legger
  til `tjenester` som første element i INFRASTRUKTUR-seksjonen.
- `client/src/pages/admin/navBridge.ts` — `tjenester:
  { kind: "hubPage", hub: "koblinger", page: "tjenester" }` i koblinger-mapping
  så sidebar-klikk faktisk navigerer (ikke noop).

**Drift-merknader:**
- Ved oppstart kjører `engine-api.ts` `ALTER TABLE ADD COLUMN IF NOT
  EXISTS` for `signature_lookups.request_id/api_key_hint` og
  `tenant_registry.api_key_hint` — back-fill etter schema-endringer fra
  fraud-arbeidet, så server starter rent uten manuell `db:push`.
- Live-test for AI-leverandørene treffer modellliste-endepunktene
  (gratis), ikke chat-API (koster). For Stripe/Vipps/Klarna returnerer
  testen kun antall aktive fronts — psp-spesifikke health-checks gjøres
  via webhook-replay-siden.

### Org-profil auto-fyll (Apr 29, 2026)

Org-profil-siden (matrixcore) har nå et auto-fyll-panel som kan hente
selskaps-data uten at admin må fylle ut alt manuelt.

**To kilder:**
- **Brønnøysund (org.nr)** — `POST /api/admin/org-lookup/brreg`
  henter fra `data.brreg.no/enhetsregisteret/api/enheter/{orgnr}` (gratis,
  ingen auth). Mapper navn, forretningsadresse, postnr/sted, hjemmeside +
  meta (org-form, næring, antall ansatte, konkurs/avvikling-flagg).
- **Skann nettside (URL)** — `POST /api/admin/org-lookup/scan-website`
  henter HTML og parser title, og:title/og:description/og:site_name,
  apple-touch-icon/favicon, mailto/tel-lenker, og social-lenker
  (facebook/instagram/tiktok/youtube).

**SSRF-beskyttelse** (`server/routes/admin-org-lookup.ts`):
- DNS-oppslag før hver fetch; sjekker IP mot full liste over private/
  reserverte IPv4-blokker (10/8, 100.64/10 CGNAT, 127/8, 169.254/16,
  172.16/12, 192.168/16, 192.0.2/24 m.fl., 224/4, 240/4) og IPv6
  (::1, fc00::/7 ULA, fe80::/10 link-local, ff00::/8 multicast,
  IPv4-mapped ::ffff:).
- Manuell redirect-håndtering (`redirect: "manual"`) med per-hop
  IP-validering, maks 4 hopp.
- Maks 1.5 MB HTML, 8 sek timeout, content-type må være text/html.

**UI** (`OrgProfil.tsx` → `AutoFillCard`): To faner (brreg/scan).
Etter lookup viser komponenten en sjekkliste med felt-for-felt-forslag
— hvert forslag har checkbox, og felter som ville overskrive eksisterende
verdier vises med strikethrough av gammel verdi. Standard-utvalg er
"bare tomme felt". "Bruk valgte" merger inn i form-state; admin må
fortsatt klikke "Lagre endringer" for å persiste.

**Auth:** Begge endepunktene bruker `requireAdmin + requireSection("system")
+ requireEditPermission` — samme nivå som `PUT /api/admin/site-settings`.

### Drift-konsoll (Apr 30, 2026 — task #454)

Ny seksjon "Drift-konsoll" i matrixCORE-huben med 6 sider for daglig drift:

- **Feature flags** (`/admin/matrixcore/feature-flags`) — globale, front-
  scopede og segment-scopede regler med rollout-prosent. `isEnabled()` på
  serveren bruker FNV-1a hash av `(key|subjectId)` for deterministisk
  splitting og cacher 30 sek. Test-eval-widget validerer en regel mot et
  subject-id direkte fra UI.
- **Status & hendelser** (`/admin/matrixcore/status-incidenter`) — admin
  styrer komponenter (web, ordre, betaling …) og åpner hendelser med
  oppdaterings-tråd. "Marker som løst" setter komponentene tilbake til
  operational og lukker hendelsen.
- **Jobber** (`/admin/matrixcore/jobber`) — manuell trigger av 9
  scheduler-jobber (full pipeline, RFM, lager, regnskap-eksport, leads-
  sync, content-pipe, source-health, driftsko-alerts, customer-intel).
  Live-status med varighet, output og feilmelding. Pollerer hvert 5–15.
  sek mens admin er på siden.
- **Backup** (`/admin/matrixcore/backup`) — CSV-eksport av ordre, kunder
  og regnskap. Lagrer innholdet i `backup_jobs.content` og roterer slik
  at vi beholder de 30 nyeste per type. Advarsel-banner hvis siste
  backup er > 24 t gammel.
- **Innboks-makroer & SLA** (`/admin/matrixcore/innboks-makroer`) —
  svar-templater (med hurtigtast og bruk-teller) + frist-konfig per
  kategori (første-respons + full løsning, eskaler ved brudd).
  Inkluderer CSAT-stats siste 30 dager.
- **Kunnskapsbase** (`/admin/matrixcore/kunnskapsbase`) — markdown-
  artikler agent og AI-assistent slår opp i, med tags, søk og
  bruks-teller.

**Public /status** (`client/src/pages/StatusPage.tsx`) er en stand-alone
side ute av admin-shell som viser samlet status, komponent-status,
aktive hendelser og 14-dagers historikk. Pollerer `/api/status` hvert
30. sek. Endepunktet returnerer kun publiserbare felt.

**Innboks-runtime-integrasjoner** (Apr 30, 2026 — del av #454):
- **SLA-countdown i innboks**: Kundeservice-innboksen viser live
  countdown-pille per sak (`/api/admin/inbox/sla-status`, oppdateres
  hvert 60. sek). Server beregner alder vs `firstResponseMinutes` /
  `resolutionMinutes` for sakens kategori og markerer brudd.
- **Inbox SLA-monitor-jobb** (`server/services/inbox-sla-monitor.ts`)
  registrert i drift-job-registry som `inbox.sla-monitor`. Skanner
  åpne saker mot SLA-konfig og logger brudd; eskalerer ved
  `escalateOnBreach=true` på løsnings-SLA. Synlig under Drift →
  Jobber.
- **Lukk-sak + auto-CSAT** (`POST /api/admin/inbox/cases/:logId/close`):
  "Marker som løst" i SakDetaljDrawer setter
  `communication_logs.status = 'resolved'` og returnerer en
  HMAC-signert CSAT-URL (`/csat/<token>`) som agenten kan kopiere
  til kunden.
- **CSAT-token-sikring**: `/api/csat/submit` krever nå et
  HMAC-signert token (SESSION_SECRET, 14 dagers TTL) bundet til
  `ticketRef`. Idempotent på `ticketRef`. `/api/csat/verify` lar
  CSAT-siden sjekke gyldighet før skjemaet vises. Public CSAT-side:
  `client/src/pages/CsatSubmitPage.tsx` rute `/csat/:token`.
- **AI-assistent + KB**: SakDetaljDrawer henter topp-3 matchende
  artikler fra `/api/admin/kb/search?q=...` basert på siste
  kunde-melding og viser dem under AI-utkast-boksen som
  "Foreslåtte artikler". Server inkrementerer `usageCount` per
  treff slik at drift kan se hvilke artikler som faktisk hjelper.

**Schema** (`shared/schema/drift-konsoll.ts`): 11 tabeller —
`feature_flags`, `status_components`, `incidents`, `incident_updates`,
`drift_jobs`, `drift_job_runs`, `backup_jobs`, `inbox_macros`,
`inbox_sla_configs`, `csat_responses`, `kb_articles`. Alle ny-jobber
registreres i `server/services/drift-job-registry.ts` med lazy
`await import()` slik at scheduler-treet ikke lastes ekstra ganger.

### Marketing-engasjement-data (Apr 30, 2026 — task #448)

Mål: pull engasjement-data fra Resend, Twilio, Google Search Console, GA4
og Meta CAPI inn i admin-modulene.

**Tabeller (shared/schema/system.ts, opprettet via DDL):**
- `email_events` — Resend webhook-events (sent/delivered/opened/clicked/
  bounced/complained), unik på `(provider, eventId)`. Brukes i Utboks for
  å vise åpning/klikk per `kind`.
- `sms_log` — Twilio DLR-spor med queued/sent/delivered/failed-tellere.
  Skrives ved utsending (`sendTwilioMessageWithLog`) og oppdateres av
  `applyTwilioDlr`. Speilet til `communication_logs` ved DLR-status.
- `gsc_metrics` — daglig pull pr. (date, pageUrl, query) med klikk,
  visninger, CTR og posisjon. Joines mot `articles` via slug = siste
  URL-segment.
- `ga4_metrics` — daglig pull pr. (date, dimension, dimensionValue) med
  sesjoner, brukere, sidevisninger, konverteringer, omsetning.
  Default-dimensjon: `sessionDefaultChannelGroup`.

**Webhooks:**
- `POST /api/webhooks/resend` — utvidet til å håndtere alle event-typer
  og skrive til `email_events`.
- `POST /api/webhooks/twilio-dlr` — ny rute med `X-Twilio-Signature`-
  verifisering. Oppdaterer `sms_log` + speiler status til
  `communication_logs` via `metadata->>'providerSid'`.

**Scheduler-jobber (server/scheduler/analytics-jobs.ts):**
- `processGscPageMetricsSync` — daglig GSC-pull, kalt fra hovedplanlegger.
- `processGa4ChannelMetricsSync` — daglig GA4-pull med konfigurerbar
  dimensjon.

**Meta CAPI:** `deterministicEventId(eventName, entityId, ts, bucketSec)`
i `server/facebook.ts` produserer stabil event-id
(`sha256(eventName|entityId|tsBucket|salt)`, salt = `META_PIXEL_ID`,
default bucket 60s) for dedup mot Meta Pixel.

**Eksponering i admin-UI:**
- `EpostOutbox.tsx` — kort med åpnings-/klikkrate per `kind`
  (`/api/admin/email-engagement/by-kind`).
- `SmsFlows.tsx` — DLR-leveringsrate per flow
  (`/api/admin/sms-dlr/by-flow`); også per nummer
  (`/api/admin/sms-dlr/by-number`).
- `SeoRadar.tsx` — topp-sider fra `gsc_metrics` siste 7 dager
  (`/api/admin/gsc-metrics/top-pages`).
- `RapportBygger.tsx` — kanal-fordeling fra `ga4_metrics` siste 7 dager
  (`/api/admin/ga4-metrics/by-channel`).

**Env-konfig:** `TWILIO_STATUS_CALLBACK_URL` (override), ellers
`PUBLIC_BASE_URL`/`BASE_URL` + `/api/webhooks/twilio-dlr`. Resend
webhook bruker eksisterende `RESEND_WEBHOOK_SECRET`.

**Sikkerhet & robusthet (oppdatert):**
- Twilio DLR-ruten er **fail-closed**: hvis verken connector-`auth_token` eller
  `TWILIO_AUTH_TOKEN` er konfigurert returnerer `/api/webhooks/twilio-dlr` 503
  i stedet for å akseptere usignerte requester. Auth-token hentes via
  `getTwilioAuthToken()` i `server/sms.ts` (samme connector som SMS-utsending).
- Resend backup-pull (`processResendBackupPull`) kjøres daglig i hovedplanlegger
  og reconcilier `last_event` fra `resend.emails.get(id)` for siste 48t med
  sendte e-post. `email.ts` lagrer nå `providerMessageId` i
  `communication_logs.metadata` så reconciliation kan finne meldingene.
- Meta CAPI: `trackPurchase` bruker nå alltid deterministisk event_id basert
  på `orderId`. `trackSubscribe` og `trackInitiateCheckout` bruker
  deterministisk id når stabilt entitets-id (subscriptionId/cartId) er
  tilgjengelig. Sikrer dedup mot pixel-side events og trygg retry.

## Task #450 — Lager-utvidelser (Apr 2026)

**Mål:** Utvide lagerfunksjonen utover ren WooCommerce-speiling.
Multi-warehouse, bundles/kit, innkjøps-ordrer (PO), bulk-pris-import via
Excel og audit-logg for lager-justeringer.

**Skjema** (`shared/schema/inventory-ext.ts`):
- `warehouses` + `stock_per_warehouse` (UPSERT-key: SKU+warehouse)
- `stock_transfers` + `stock_transfer_items` (draft → in_transit → received)
- `bundles` + `bundle_components` (bundle-SKU eksperderes til komponenter
  ved decrement/restore)
- `purchase_orders` + `purchase_order_lines` + `po_receipts` (delvis-mottak
  støttes; receipts oppdaterer lager)
- `stock_adjustments` (audit-logg: order/transfer/po_receipt/manual + reason)
- `bulk_price_imports` (preview/applied/cancelled — diff lagres som JSONB)
- Ny kolonne `product_inventory.price_ore` (kilden for bulk-pris-flyten)

**Tabell-bootstrap:** `server/services/inventory-ext-ensure.ts` kjører
CREATE TABLE IF NOT EXISTS + ALTER TABLE ADD COLUMN ved registrering og
seeder default `oslo-3pl` warehouse. Memoiseres som promise.

**Backend** (`server/routes/inventory-v2.ts`):
- Warehouses: CRUD + `/api/admin/inventory/by-warehouse` matrise
- Adjustments: POST/GET (audit-logg)
- Transfers: list/create/PATCH (ship/receive/cancel) — ship trekker fra
  fra-lokasjon, receive øker til-lokasjon, alle bevegelser logges via
  `applyStockMovement` (UPSERT + speil til product_inventory + adjustments)
- Bundles: CRUD med komponent-array
- Purchase orders: list/create/PATCH (send/cancel) + `/pdf` (PDFKit-basert
  innkjøps-PDF) + `/receipts` POST (delvis mottak oppdaterer lager)
- Bulk-pris: `/export` (XLSX med SKU + Pris (kr)), `/preview` (multer
  upload, parser xlsx/csv, beregner diff mot product_inventory.price_ore),
  `/apply` (oppdaterer i transaksjon + audit-rad), `/history`

**Inventory-service** (`server/services/inventory-service.ts`):
- `expandBundlesInAggregate` — pure helper som ekspanderer bundle-SKU-er til
  komponent-SKU-er gitt en bundle-map. Brukes av både decrement og restore.
- `loadBundlesForSkus` — slår opp bundle-tabellene; returnerer tom map hvis
  tabellen ikke eksisterer (try/catch) — så eksisterende ordreflyt forblir
  no-op-safe selv før første schema-bootstrap.
- 4 nye node:test-tester dekker: bundle expand, ingen-match, restore-veien,
  og blanding av bundle + vanlig SKU i én ordre.

**Frontend:**
- Nye sider auto-loaded via `import.meta.glob("./_shell/*.tsx")`:
  - `Innkjopsordrer.tsx` — liste, ny-PO-overlay (multi-line), motta-overlay,
    PDF-link, send/avbryt-handlinger
  - `Bundles.tsx` — liste + opprett/rediger-overlay
  - `PrisImport.tsx` — last-ned-mal, opplasting, diff-tabell (gammel vs ny
    pris med farget delta), aktivér-knapp, historikk
- `Lager.tsx` utvidet med "Lager pr. lokasjon"-matrise og
  "Lager-overføringer"-tabell + Ny overføring-overlay (NyTransferOverlay).
- Sidebar: lagt til "innkjop", "bundles", "pris-import" under
  Nettbutikk → KATALOG (`HUB_ROUTES.nettbutikk.pages` + `nettbutikkNav()`).

**Ikke i scope:** auto-reorder/EDI mot leverandør, bin-locations, og
leverandør-portal-login. Disse kan legges til senere — skjemaet har
allerede slack-felt (notes, status enums) som understøtter utvidelse.

### Ad-orkestrering — Marked-hub (Apr 30, 2026 — Task #452)

Marked-huben har fått en samlet "ad-orkestrerings-pakke" som binder
sammen ekstern kampanje-publisering, drag-and-drop flow-bygger, push
som ny kanal og kryss-kanal-utsendelser.

**Nye DB-tabeller** (`shared/schema/marketing.ts`):
- `marketing_flows` — versjonert flow-definisjon (jsonb), kanaler (text[]),
  trigger-type, isActive, lastRunAt.
- `push_subscriptions` — endpoint + p256dh/auth, valgfri kunde-kobling.
- `marketing_publish_log` — audit av publiseringsforsøk per
  campaignId × platform (meta/google/tiktok) med externalId og budsjett.
- `cross_channel_sends` — push/e-post/SMS-utsendelse mot et segment med
  prioritert kanal-fallback og channelStats jsonb.

**Backend** (`server/routes/marketing-orchestration.ts`, wired etter
`registerAdminModulesRoutes` i `server/routes.ts`):
- `GET/POST/PATCH/DELETE /api/admin/marketing/flows` (+ single GET).
- `POST /api/admin/marketing/flows/:id/run` — kjører e-post/SMS/push-noder
  i flow-definisjonen mot mottakerne (manuell trigger).
- `POST /api/admin/marketing/campaigns/:id/publish` — kaller faktisk
  Meta Marketing API (`graph.facebook.com/v19.0/act_*/campaigns`) og
  TikTok Business API (`/open_api/v1.3/campaign/create/`). Google Ads
  markeres `queued` siden den krever developer-token + OAuth-refresh
  (egen oppgave #471). Hvert utfall logges i `marketing_publish_log`
  med faktisk HTTP-svar i `payload.response`.
- `POST /api/admin/marketing/campaigns/:id/budget` — slår opp siste
  externalId per platform fra publish-loggen og kaller Meta
  (`daily_budget` i øre) eller TikTok (`/campaign/update/`) for å
  endre budsjettet på platformen i sanntid.
- `GET /api/admin/marketing/campaigns/:id/publish-log`.
- `POST /api/admin/marketing/push/subscribe` (kunde, ingen admin-auth).
- `GET /api/admin/marketing/push/status` — VAPID-status + abonnement-tall.
- `POST /api/admin/marketing/push/test` — sender via `web-push`-pakken.
- `POST /api/admin/marketing/cross-channel/preview` — reach per kanal
  basert på valgt segment.
- `GET/POST /api/admin/marketing/cross-channel` — `send` itererer
  over hver mottaker og prøver kanaler i prioritets-rekkefølge
  (push→email→sms eller egendefinert). Første kanal hvor mottakeren
  har kontaktinfo (push-subscription / email / phone) wins; resten
  hoppes over for den mottakeren. `channelStats` teller sent/failed/
  skipped pr kanal og `totalReached` teller unike mottakere.

Generiske send-helpers ble eksportert fra `server/email.ts`
(`sendGenericEmail`) og `server/sms.ts` (`sendGenericSms`) slik at
orkestrering kan sende vilkårlig HTML/tekst uten template-lookup.
Alle utgående meldinger logges i `communication_logs` med
type=`marketing_cross_channel` (eller `marketing_generic`).

**Frontend:**
- `client/public/sw.js` — service worker for `push`/`notificationclick`.
- `client/src/lib/pushClient.ts` — subscribe/unsubscribe-helper, henter
  VAPID public-key fra `VITE_VAPID_PUBLIC_KEY` eller fallback til
  `/api/admin/marketing/push/status`.
- `client/src/hooks/useAdminApi.ts` — nye hooks `useMarketingFlows`,
  `useMarketingFlow`, `useMarketingPushStatus`, `useCrossChannelSends`,
  `useCampaignPublishLog`, samt `adminModulesApi`-metoder.
- `EpostFlowBygger.tsx` — generell drag-and-drop flow-canvas med
  blokker: Trigger, Vent, Betingelse, E-post, SMS, Push, Splitt, Slutt.
- `KampanjeDetaljDrawer.tsx` — Publiser til Meta/Google/TikTok-knapper,
  budsjett-slider med debounced PATCH og publiserings-logg.
- `PushFlows.tsx` — VAPID-status-banner, KPI, flows med kanal=push,
  "Send test-push"-knapp.
- `CrossChannel.tsx` + `CrossChannelWizard.tsx` — fire-trinns wizard
  (segment → meldinger → kanal-prioritet → forhåndsvisning + send).

**Routing & nav:**
- `_routes.ts` marked.pages: `epost-bygger`, `push`, `kryss`.
- `_shell.tsx` markedNav: gruppen "E-POST & SMS" omdøpt til
  "MELDINGER" og utvidet med "Push-flows" og "Kryss-kanal".
- "Send på flere kanaler"-knapp i header på `MarkedsPlassen`.

**Hemmeligheter:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
`VAPID_SUBJECT` (mailto:) brukes server-side for web-push. Frontend
leser `VITE_VAPID_PUBLIC_KEY` ved build, eller faller tilbake til
status-endepunktet ved runtime hvis env-var mangler. Uten konfigurert
VAPID viser PushFlows en gul banner og test-send-knappen er disabled.

**Avgrenset:** Bid-AI, native iOS/Android-push og
Snapchat/Pinterest/LinkedIn er ikke implementert (out-of-scope for #452).

### Visuell workflow-builder — iPaaS-motor (Apr 30, 2026 — task #484)

`MatrixCore → Workflows` er et visuelt iPaaS-motor-bygger-verktøy som lar
admin koble sammen triggere, connector-actions, betingelser, A/B-splitter,
filtre og transformeringer i en node-graf — uten kode.

**Tre nye admin-sider:**
- `client/src/pages/admin/_shell/Workflows.tsx` — liste over alle workflows,
  med versjon, aktiv/pauset-status og «Ny workflow»-knapp.
- `client/src/pages/admin/_shell/WorkflowBygger.tsx` — selve byggeren.
  Tre-kolonne layout: node-bibliotek (venstre) · `@xyflow/react`-canvas
  (midten) · inspektør / test-run-output (høyre). Lagre/Test-kjør/Aktiver-
  knapper i topp-baren. Test-kjør viser per-node input/output og varighet.
- `client/src/pages/admin/_shell/WorkflowKjoringer.tsx` — kjøre-historikk
  (siste 100 på tvers av alle workflows) med drilldown-drawer som viser
  per-node input/output/feilmelding.

**Routing/nav:** Tre nye `matrixcore`-slugs (`workflows`, `workflows-bygger`,
`workflows-kjoringer`) i `_routes.ts`. Sidebar-entry «Workflows» under
VERKTØY i `matrixcoreNav` (`_shell.tsx`).

**Backend:**
- `server/services/workflow-engine/{types,engine}.ts` — graf-walker som
  støtter `trigger`, `action`, `condition`, `split`, `filter`,
  `transform_map`, `transform_enrich`, `transform_aggregate`. Dry-run
  bruker sample-output i stedet for å kalle live `action.run()`. Cycle-
  beskyttelse via visited-set + `MAX_NODES_PER_RUN=200`.
- `server/services/connectors/base-connector.ts` — `ConnectorAction`-
  interface (key/label/inputFields/run/sampleOutput) + valgfri
  `actions: ConnectorAction[]` på `BaseConnector`. Helpers
  `listConnectorActions()` / `getConnectorAction()` i `registry.ts`.
- `server/routes/workflows.ts` — CRUD + `/activate`/`/pause`/`/test-run`/
  `/trigger`/`/runs`/`/workflow-actions`-katalog. Failing real-runs
  oppretter admin-notifikasjon med driftsko-lenke til run-drilldown.

**Persistens (4 nye tabeller i `shared/schema/system.ts`):**
- `workflows` — siste-versjon-aktiv (navn, beskrivelse, graf, versjon,
  isActive, frontId).
- `workflow_versions` — append-only kopi av grafen ved hvert lagre.
- `workflow_runs` — én rad per kjøring (test/manual/webhook/schedule),
  med trigger-payload, status, varighet og feilmelding.
- `workflow_node_runs` — én rad per node-kjøring i en run, med
  input/output/varighet/feil for drilldown.

**Tester:** `server/services/workflow-engine/engine.test.ts` (11 tester:
condition true/false, split-vekting, filter pass-through, transform_map,
transform_aggregate, action error path, cycle-beskyttelse).

**Avhengighet:** `@xyflow/react` (reactflow v12).

---

## Front vs Admin — kontrakt-skille (Apr 30, 2026 — Task #487)

For å skille storefront-fronter (Royal Tan, demo, fremtidige) fra
admin-plattformen er det etablert et formelt kontrakt-lag som fronter
skal snakke gjennom — i stedet for direkte mot interne admin-API-er.

**Kontrakten:**
- `shared/contracts/storefront-v1.ts` — Zod-skjemaer + types for
  produkter, kategorier, artikler, theme/branding, checkout-draft,
  ordre-status, kunde-portal, anmeldelser, samtykker og tracking.
  Eksporterer `STOREFRONT_API_BASE = "/api/storefront/v1"`,
  `STOREFRONT_ROUTES`-katalog og `ROUTE_FEATURE_GATES`.
- `server/routes/storefront-v1.ts` — implementasjonen, montert i
  `server/routes.ts` etter `frontMiddleware`.
- `packages/storefront-sdk/` — internt npm-paket
  `@matrixcore/storefront-sdk` med `createStorefrontClient()`. Re-
  eksporterer alle kontrakt-typer.

**Per-front feature-toggling:**
- `front_feature_flags`-tabellen (front_id, feature_key, is_enabled) i
  `shared/schema/fronts.ts`. Katalog: `STOREFRONT_FEATURE_KEYS` /
  `STOREFRONT_FEATURE_CATALOG` (reviews, articles, customer_portal,
  loyalty, consent, tracking, checkout_submit).
- `server/services/front-features.ts` — `isFrontFeatureEnabled()`,
  `setFrontFeatureFlag()`, `bulkSetFrontFeatureFlags()` med 60s cache.
- `server/middleware/storefront-feature.ts` — `requireFrontFeature(key)`
  returnerer **404** + `{ error: "feature_disabled", feature, front,
  message }` når av (eksplisitt valg, ikke 403/501, slik at fronter ser
  ruten "ikke finnes").
- Admin-side `client/src/pages/admin/_shell/FunksjonerPerFront.tsx`
  («Funksjoner per front» i `MULTI-FRONT`-seksjonen) krysser av/på
  features per front. Backend: `server/routes/front-features-admin.ts`.
- **Audit-strøm (Task #708):** `front_feature_flag_events`-tabellen
  (front_id, feature_key, from_value, to_value, disabled_message,
  actor_id, created_at) skriver én rad per faktiske toggle-endring i
  `setFrontFeaturesBulk`. `listFrontFeatureEvents(frontId, limit=5)`
  + `GET /api/admin/front-features/:frontId/events` eksponerer de
  siste endringene med oppslått `actorLabel` (displayName/username/
  «System»). UI viser dem i et utvidbart panel under «Aktiver-
  veiviser». Tabellen opprettes idempotent via
  `ensureFrontFeatureDisabledMessageColumn` ved oppstart.

**Mal-skjelett + Royal Tan:**
- `artifacts/storefront-template/` — ekte Vite/React-skeleton som
  konsumerer SDK-en. Sider: Home, Product, Category, Checkout, Takk,
  Portal, Vilkar.
- `artifacts/storefront-royal-tan/` — **fysisk separert (Apr 30, 2026 —
  Task #528):** egen Vite-app med eget `package.json`, `vite.config.ts`,
  `tsconfig.json`, `index.html` og `src/` (main, App, lib/sdk, theme,
  pages/). 15 SDK-drevne sider implementert: Home, SlikFungererDet,
  Virkestoffer, Teknologi, Bestill, Takk, Vilkar, Integritetspolicy,
  AngrerettRetur, Blogg, Article, Category, MinSide, Anmeldelse,
  NotFound. Ingen `/api/*`-fetch — kun `sdk.*`. Vite-config aliasser
  `react`/`react-dom`/`wouter`/`zod`/`@shared` mot repo-rotens
  `node_modules` så man slipper egen `npm install` i dev. Bygger til
  `dist/royal-tan/` (~390 KB vs admin-bundlens 6.6 MB).
- **Build-pipeline:** `script/build.ts` bygger nå admin
  (`buildAdmin()` → `dist/public/`) og royal-tan (`buildRoyalTan()` →
  `dist/royal-tan/`) parallelt via `Promise.all([...])` før
  esbuild-server-buildet. Etter Task #539 produserer `npm run build`
  fire artefakter: `dist/public/`, `dist/royal-tan/`,
  `dist/index.cjs` (admin-Express) og `dist/storefront-royal-tan.cjs`
  (frittstående Royal Tan-server, ~860 KB) — bygget fra
  `server/storefront-server-entry.ts` og delt logikk i
  `server/storefront-server.ts`. Royal Tan-deploymenten kjører:
  `NODE_ENV=production STOREFRONT_DIST_DIR=./dist/royal-tan node dist/storefront-royal-tan.cjs`.
  Admin-Express i `server/routes.ts` har en eksplisitt CORS-håndterer
  for `/api/storefront/v1/*` (allow-list via `STOREFRONT_ALLOWED_ORIGINS`,
  speilet Origin, dev speiler alt) og hopper CSRF-vernet for samme sti
  siden kontrakten er stateless og bruker `X-Front-Slug` istedenfor
  cookies. Se `docs/architecture/14-front-vs-admin.md` §8 for full
  drift-historie.
- **Storefront deployment-konfig (Task #575, Mai 2026):** Drift kan endre
  hvilken admin-URL Royal Tan-fronten prater med fra admin-UI-en under
  MatrixCore → MULTI-FRONT → "Storefront-deploy", uten å SSH-e inn i
  deployment-targetet. Verdiene (`adminBaseUrl`, `frontSlug`, valgfri
  `distDir`) lagres i `system_settings.storefront_deploy_config` og audites
  via `audit_logs` (entityType `storefront_deploy_config`). Endepunkter:
  `/api/admin/storefront-deploy` (GET/PUT, requireAdmin),
  `/api/admin/storefront-deploy/test` (server-side ping mot
  `<adminBaseUrl>/api/storefront/v1/capabilities`),
  `/api/admin/storefront-deploy/probe` (henter `/config.json` + `/healthz`
  fra storefront-prosessen via `STOREFRONT_PUBLIC_URL`),
  `/api/admin/storefront-deploy/confirm-restart` (eksplisitt restart-
  bekreftelse — UI-en viser amber banner inntil drift har bekreftet at
  storefront er restartet). Public bootstrap `/api/storefront/deploy-config`
  (ingen auth) returnerer `{baseUrl, frontSlug}` slik at storefront-
  prosessen kan plukke opp ønsket konfig ved oppstart hvis env
  `STOREFRONT_BOOTSTRAP_ADMIN_URL` peker tilbake til admin (eksplisitte
  env-verdier som `STOREFRONT_ADMIN_BASE_URL` vinner alltid). Alle
  server-side fetch-er bak en SSRF-guard (krev https, blokker loopback /
  private IPv4/IPv6 / `.local` / `.internal`), kan løsnes med
  `STOREFRONT_DEPLOY_ALLOW_INSECURE=true` lokalt.
- **Admin-rute-trim:** `client/src/App.tsx` har ingen public-sider
  lenger. Beholdte ruter: `/admin`, `/admin/innlogging`,
  `/admin/p/:component`, `/admin/artikkel/:articleId`,
  `/admin/fraud/*`, `/admin/blueprint/:planItemId`, `/admin/:hub`,
  `/admin/:hub/:page`, pluss staff-/token-ruter (`/status`,
  `/csat/:token`, `/rapport/:token`, `/accept-invite/:token`) og
  partner-portalen (`/portal/*`). Ny `MovedToStorefront`-fallback (410-
  stilt melding) håndterer alle public-baner i dev så ingen lenker
  knekker stille. `VisitorScoreProvider`/`ExitIntentChat` fjernet fra
  admin-shellet siden de bare trengtes på public-fronten.
- **Fysisk slettet fra `client/src/pages/`:** home, blogg, article,
  artikkel, bestill, takk, vilkar, integritetspolicy, angrerett-retur,
  virkestoffer, teknologi, slik-fungerer-det, maksimal-opptak,
  retarget, erfaringer, videoomtale, vilkar-produktomtaler, support,
  anmeldelse, historier, story-lene, case-study, logos, category,
  kategori, hele `customer-facade/`, `min-side/`, `portal/`, samt
  `landing/{FilmPage,FilmPage-overlays,FilmPage-scenes,FilmPage-sections,
  NaturligGlodPage,SolklarPage,TilbudPage,VGArtikelPage,VGVideoPage,
  VitenskapPage}`. Beholdt: `landing/DynamicCampaignPage.tsx` (admin
  Studio sin `CampaignPagePreview` importerer den), `partner/` (egen
  brukergruppe, separat oppgave senere), staff-/token-rutene over.

**Demo-front:**
- `server/seed-storefront-demo.ts` — `ensureStorefrontDemoFront()` som
  kalles fra `server/index.ts` etter `registerRoutes()`. Idempotent.
  Slug: `storefront-demo-merke`.

**Arkitektur-dok:** `docs/architecture/14-front-vs-admin.md` —
ansvarsfordeling, kontrakt-tabell, 5-stegs ny-front-oppskrift,
toggling, test-strategi, audit-tabell over hva som er flyttet vs.
fortsatt drift.

**Drift (med vilje, dokumentert):** Vi har IKKE flyttet 100+ public
sider/endepunkter eller alias-et hele det eksisterende public-API-et.
Følgende kontrakt-ruter returnerer 501 i v1 inntil videre:
`POST /checkout/submit`, `/portal/*`, `POST /reviews`, `POST /consent`.

**Tester:** `server/contracts-storefront-v1.test.ts` (Zod-roundtrip,
katalog-konsistens), `server/routes/storefront-v1.test.ts` (404 ved
av-feature, 200 ved på), `server/services/front-features.test.ts`
(katalog + default-fallback). 21/21 grønne.

**Task #610 (Mai 2026) — V1-stubber erstattet med ekte data:**
`GET /products`, `GET /products/:slug`, `GET /landing/:slug` og
`GET /reviews` leverer nå data fra Postgres via nye lese-helpers i
`server/storage/storefront.ts` (joiner `products` × `productInventory`
× `productEconomics`; bygger landing-hero fra `subscriptionCampaigns`;
aggregerer `productReviews` med snitt). Helperne eksponeres på
`storage.getStorefront*` og kontrakten i `shared/contracts/storefront-v1`
er uendret. Testet i `server/routes/storefront-v1.stubs.test.ts`
(empty + populerte datasett per rute). `POST /checkout/drafts` forblir
stub (ikke en del av #610).

**Task #623 (Mai 2026) — Multi-blokk landings-sider fra ekte CMS-blokker:**
`/landing/:slug` returnerer nå en hel landings-side bygd fra persistente
blokker (hero, features, testimonials, faq, cta, richtext, image, video)
i ny tabell `campaign_landing_blocks` (FK `campaign_id` → `subscriptionCampaigns`,
CASCADE-delete, `position`+`createdAt`-sortering). Når kampanjen ikke
har authored blokker faller backenden tilbake på den auto-bygde hero-
blokken (uendret oppførsel for gamle kampanjer). SEO-respons henter
fra tre nye dedikerte kolonner på `subscription_campaigns`:
`meta_title`, `meta_description`, `og_image` (med fallback til
`heroTitle`/`heroSubtitle`/`description`). Skjema-driften er idempotent
via `server/services/landing-blocks-ensure.ts` (CREATE TABLE/ALTER TABLE
IF NOT EXISTS, memoized som `quiz-starts-ensure`-mønsteret). Admin
authorer via to nye endepunkter (`GET|PUT
/api/admin/subscription-campaigns/:id/blocks`) og JSON-editoren i
`Abokampanjer.tsx` (`LandingBlocksEditor`). Royal Tan-storefronten
rendrer blokkene via `artifacts/storefront-royal-tan/src/pages/Landing.tsx`
+ `components/landing/LandingBlocks.tsx` (per-blokk komponenter;
ukjente kinds hoppes stille over for forward-compat). SDK-helper:
`sdk.getLandingPage(slug)`. Testdekning: nytt multi-blokk + dedikert-SEO-
case i `server/routes/storefront-v1.stubs.test.ts`.

## Tester (Apr 2026 — task #548)
**Én samlet kommando for alle testene.** Both backend (`server/**/*.test.ts`,
node:test via tsx) og storefront-frontens Vitest-suite
(`artifacts/storefront-template/src/**/*.test.{ts,tsx}` + `packages/
storefront-sdk/src/**/*.test.ts`) kjøres nå av `scripts/run-tests.sh`
— altså av `test`-validationen. Det betyr at en vanlig "kjør testene"-
runde fanger regresjoner i fronten uten at man må huske den separate
`test-storefront`-validationen.

**Kjør lokalt:**
- Alt: `bash scripts/run-tests.sh`
- Bare server-tester: `npx tsx --test $(find server -name '*.test.ts' -not -path '*/node_modules/*')`
- Bare storefront-front: `cd artifacts/storefront-template && npx vitest run`
  (eller én fil: `npx vitest run src/pages/Product.test.tsx`)
- Watch-modus i fronten: `cd artifacts/storefront-template && npx vitest`

`test-storefront`-validationen er beholdt som en raskere snarvei som
hopper over server-tester når man kun jobber i fronten.


## Schema-deploy (Mai 2026 — task #603)
**`drizzle-kit push` er grønn igjen.** `tenant_registry.api_key_hash` har
nå en eksplisitt sentinel-default ("64 nuller"-hashen som `seedTenantRegistry`
bruker for tenants uten API-tilgang) i `shared/schema/behavioral.ts`. Det
gjør at push kan ALTER TABLE inn kolonnen idempotent uavhengig av om
DB-en er fersk eller har gamle rader uten verdi. `scripts/db-push-noninteractive.sh`
backfyller fortsatt eksisterende NULL-rader før push for ekstra sikkerhet.

**Boot-runnerne fjernet.** `server/orders-invoicing-migration.ts`,
`server/ore-to-kroner-migration.ts` og tilhørende test ble slettet —
schema-endringer pushes nå via `npm run db:push` i deploy-pipelinen
i stedet for ad-hoc idempotent SQL ved hver server-oppstart. Den manuelle
admin-ruten `POST /api/admin/fix-ore-to-kroner` er beholdt som nødutgang
for éngangs øre/kroner-data-korreksjon.

**Migrasjons-journal komplett.** `migrations/meta/_journal.json` lister
nå alle migrasjoner 0000–0011, inkludert `0011_orders_invoicing_columns`
som tidligere bare lå som SQL-fil uten journal-spor.

**Snapshot-kjede komplett (Task #606).** `migrations/meta/0003_snapshot.json`
til og med `0011_snapshot.json` er nå skrevet med gyldig `id`/`prevId`-kjede
og speiler skjemaet etter hver SQL-migrasjon. `migrations/0000_organic_blob.sql`
ble også gjenskapt fra `0000_snapshot.json` (filen manglet helt fra repoet).
**Verifisert sluttilstand:** `npx drizzle-kit migrate` applyer alle 12
migrasjonene rent på en frisk Postgres (alle radene havner i
`drizzle.__drizzle_migrations`, inkl. `email_templates` og `consent_log`),
og er dermed en fungerende reserve-kanal ved siden av primær-kanalen
`npm run db:push`. `npx drizzle-kit check` er grønn.

To tabeller var historisk skapt via `db:push` og refererte fra senere
SQL-migrasjoner uten å ha en `CREATE TABLE` i kjeden — `email_templates`
(referert av 0004 sin `RENAME CONSTRAINT`) og `consent_log` (referert av
0010 sin `ALTER TABLE`). Begge er nå opprettet idempotent (`IF NOT EXISTS`)
øverst i hhv. `0004_sync_remaining_schema_tables.sql` og
`0010_consent_log_is_current.sql` slik at SQL-kjeden er selvforsynt for
fresh-DB-applisering. På eksisterende DB-er (som bruker `db:push` som
primær-kanal) er disse `CREATE TABLE`-ene no-ops siden tabellene allerede
finnes.

Hjelpe-skriptet `scripts/build_snapshots.mjs` bygger snapshotene fra bunnen
mot en flyktig lokal Postgres: det bruker `generateMigration` for å regenerere
0000-SQL fra eksisterende snapshot, applyer 0000–0011 i rekkefølge, og kaller
`pgPushIntrospect` (auto-patchet inn som offentlig eksport i
`node_modules/drizzle-kit/api.js` ved hver kjøring siden drizzle-kit 0.31.x
skjuler symbolet) for å introspektere mellomtilstandene. Skriptet er
resumable — hopper over allerede skrevne snapshot-filer og gjenbruker
eksisterende `id`-er.

## AI-pulsen / Insights-motor (Task #612)

PulseToppen 1C viser nå en daglig anbefaling generert av
`server/services/insights-engine.ts`. Motoren kjører et katalog av signaler
(stock_out, stock_low, roas_drop, conversion_drop, tracking_failure,
sync_failure, content_gap), scorer dem (0–100), velger toppkandidaten,
laster brandbook-tone, og lar `callAI` formulere én norsk anbefaling.
Resultatet caches per (front, dag) i `ai_pulse_insights` slik at LLM kun
kjøres én gang per dag per front. API-er ligger på
`/api/admin/ai-pulse/today | regenerate | :id/skip | :id/act` — alle
under `requireAdmin`. Klient-hooks (`useAiPulseToday`,
`useSkipAiPulse`, `useActAiPulse`) ligger i
`client/src/hooks/useAdminApi.ts`. Vist/avvist/handlet logges til
`marketing_knowledge_base` (kategori `ai_pulse`) for fremtidig
lærings­sløyfe. Fall-back: hvis LLM feiler, brukes regelmotorens egen
formulering og raden flagges med `llmFallbackUsed=true`.

## Samlet Merkevare-kontekst-flate (Mai 2026 — task #609)
Tre admin-systemer som styrer AI-output er samlet i én ny "MERKEVARE"-
seksjon under MatrixCore-sidemenyen, med tre undersider:

- **Brandbook** (`/admin/matrixcore/brandbook`) — eksisterende
  `BrandbookPage`-komponent flyttet fra ORGANISASJON til den nye seksjonen.
- **AI-stemme** (`/admin/matrixcore/ai-stemme`) — ny side som overstyrer
  Kaptein system-prompten via `system_settings.kaptein_voice_override`.
  Tre felter: `rolePersona`, `brandVoice`, `additionalGuidelines` (Zod-
  validert, maks 2000 tegn pr. felt). `buildSystemPrompt` i
  `server/kaptein-context.ts` smelter overstyringer inn etter base-prompten;
  uten overstyringer er oppførselen identisk med før. GET/PUT-endepunkter
  ligger på `/api/admin/kaptein/voice-config` (krever admin-sesjon).
- **Annonse-DNA** (`/admin/matrixcore/annonse-dna`) — gjenbruker den
  eksisterende `CreativeDnaSection` (eksportert fra `KreativIntelligensTab.tsx`,
  fortsatt nås under Marked-hub-en) for å vise creative-DNA-katalogen i
  Merkevare-konteksten.

Alle tre flater renderer felles forklarings-banner og krysslenker fra
`client/src/pages/admin/_shell/_MerkevareKontekst.tsx`, slik at brukeren
ser hvordan de tre systemene henger sammen og kan hoppe direkte mellom
dem. Datamodellene er ikke slått sammen — flata er rent organisatorisk +
en ny system_settings-nøkkel for AI-stemme-overstyringer.

## Task #637 — Smartere auto-publisering (Mai 2026)
Innholds-pipelinen får et nytt novelty- og widget-lag som beskytter auto-publiserte
artikler mot å gjenta seg selv og styrker layouten uten ekstra LLM-kall.

**Schema (`shared/schema/{content,core}.ts`):**
- Nye felt `articles.novelty_report` (jsonb) og `articles.widget_suggestions` (jsonb).
- `article_blueprints.novelty_report` (jsonb) — beregnes ved upsert av brief.
- `pipeline_settings.prompt_novelty_threshold` (default `0.85`) og
  `article_novelty_threshold` (default `0.82`) — terskler for når status går
  fra grønn → gul → rød.
- Nye tabeller `prompt_embeddings` og `article_embeddings` lagrer
  `text-embedding-3-small`-vektorer pr. brief / artikkel-seksjon
  (`kind ∈ {full,intro,conclusion}`) for cosine-sammenligning.
- Delte typer: `NoveltyReport`, `NoveltyNeighbor`, `WidgetSuggestion`,
  `WIDGET_TYPES`, `WidgetPosition` i `shared/schema/content.ts`.

**Motorer (`server/engines/`):**
- `novelty-engine.ts` — `computePromptNovelty`, `computeArticleNovelty`,
  `persistArticleNovelty`, `getBlueprintNoveltyReport`,
  `buildBlueprintPromptText`. Bygger embeddings via
  `getEmbedding`/`cosineSimilarity` fra `visual-engine-v2` og produserer
  status + topp-3 naboer + Bokmål-forslag.
- `widget-recommender.ts` — heuristisk regelmotor (ingen LLM) som matcher
  artikkel-strukturen mot de 12 eksisterende widget-typene
  (toc, stats, accordion, pros-cons, callout, checklist, cta,
  related-content, testimonial, image-gallery, embed, column-layout).
  `recommendWidgets` returnerer forslag med konfidens, og
  `autoInjectHighConfidence` (terskel `0.8`) injiserer trygt der widgeten
  ikke allerede finnes.

**Pipeline-kroker:**
- `server/routes/blueprints.ts` POST upsert → `computePromptNovelty` lagres
  på blueprintet. Ny `GET /api/admin/blueprints/:id/novelty?refresh=`.
- `server/scheduler/content-generation.ts` — etter bilder, før SEO-scoring:
  beregner novelty + widget-forslag, persisterer embeddings/rapport, og
  hvis status=red kjøres `reviseArticleSection` på første `<p>` (intro) og
  siste `<p>` (konklusjon), embeddinger regnes på nytt og
  `autoRegenAttempted`-flagget settes (én forsøk pr. kjøring).
- `server/routes/article-hub.ts` eksponerer `GET /novelty`,
  `GET /widget-suggestions` og `POST /widget-suggestions/inject`
  (med `aiAuditLogs`-rad for hver injeksjon).

**Wizard-UI:**
- `AutomationWizard.tsx` Step2Brief — viser et fargekodet novelty-banner
  (grønn/gul/rød med likhets-%) når et planpunkt har en blueprint.
- `ProductionWizard-steps.tsx` Step "Innholdsstrategi" — to nye slidere
  for `promptNoveltyThreshold` og `articleNoveltyThreshold` (50–99 %),
  speilet til `pipeline_settings` via `/api/admin/pipeline/wizard/complete`.
- `client/src/components/admin/article-hub/NoveltyPanel.tsx` viser
  novelty-status, naboer og widget-forslag i Tools-sidepanelet.

**Forslagsmotor:**
- `server/services/automation/suggestions.ts` får
  `suggestNoveltyThresholdAdjust` (`type: "config_novelty_threshold"`) +
  `loadNoveltyAggregate` som teller røde rapporter pr. siste schedule-run
  og foreslår å senke artikkel-terskelen 0.03 om gangen ned til `0.7`.

## Task #662 — Daglig kvalitets-varsel for novelty-rapporter (Mai 2026)
Quality-stats-endepunktet eksponerer `novelty.percentages.red` og
`autoRegenSuccess`, men ingenting varslet redaksjonen automatisk når
kvaliteten droppet. Task #662 legger på en daglig overvåker som leser
samme datavindu (siste 7 dager) og varsler Orb + admin (e-post via
Resend) når terskler passeres.

**Schema (`shared/schema/content.ts`, migrasjon `0015_novelty_quality_alerts.sql`):**
- `pipeline_settings.novelty_red_alert_pct` (real, default `0.30`) —
  andel røde rapporter som utløser varsel.
- `pipeline_settings.auto_regen_success_floor` (real, default `0.50`) —
  min suksessrate for auto-regen før varsel utløses.
- `pipeline_settings.novelty_alert_cooldown_hours` (integer, default `24`) —
  cooldown per terskel via `orb_notifications`-tabellen.
- Migrasjonen er additiv og idempotent.

**Jobb (`server/scheduler/novelty-quality-alerts.ts`):**
- `processNoveltyQualityAlerts()` registreres i `runDailyTasks` i
  `server/scheduler/index.ts` og kjører én gang per dag.
- Pure helper `evaluateNoveltyAlerts(stats, thresholds)` evaluerer
  `aggregateQualityStats`-output mot tersklene (gjenbruker funksjonen
  fra `server/routes/article-hub.ts`). Krever et minimum av rapporter
  (5 røde/grønne/gule) og forsøk (3 auto-regen) for å unngå støy fra
  små vinduer.
- Cooldown er tids-basert: spør `orb_notifications` for siste rad av
  samme `type` innenfor vinduet, uavhengig av om den er lest. Dette
  gjør at admin kan kvittere ut et varsel uten å åpne for ny dispatch
  ved neste daglige kjøring.
- DB-vinduet konstrueres med `buildNoveltyWindow(7)` (samme helper
  som quality-stats-endepunktet) slik at scheduler-jobben alltid
  evaluerer på det samme datasettet som UI-en viser.
- Dispatch sender Orb-varsel + admin-notifikasjon (`article_review`-
  type, lenker til `/admin/_shell/article-hub`) + e-post via
  `sendGenericEmail` til `process.env.ADMIN_EMAIL`. E-post hopper over
  hvis env mangler.
- Tester i `server/scheduler/novelty-quality-alerts.test.ts` dekker
  terskel-evalueringen samt at `runDailyTasks` faktisk kaller jobben.

## Task #742 — Wave 0: Schema-cleanup (Mai 2026)

Mål: få `npm run db:push` til å kjøre rent uten interaktive prompts og
redusere kosmetisk schema-drift, mens tester holdes på 600/601 (én kjent
pre-eksisterende feil i `report-definitions-runner` er akseptert).

**Funn:**
- Interaktive prompts er allerede løst av
  `scripts/db-push-noninteractive.sh` + `db-push-pty.py` (Task #571/#599).
- 54 ALTER-statements gikk i en drift-loop ved hver `db:push`.
- To rotårsaker: (1) FK-constraint-navn over PostgreSQL-grensa på 63
  tegn ble trunkert, slik at drizzle-kit aldri matchet dem;
  (2) inkonsistente array-defaulter (`.default([])`,
  `sql\`ARRAY[]::text[]\``, `sql\`'{}'::text[]\``) som drizzle-kit ikke
  alltid sammenligner riktig.

**Endringer (6 schema-fikser):**
- `shared/schema/marketing.ts`: `subscriptionCampaignPages.campaignId`
  bruker nå `foreignKey({...}).onDelete("cascade")` med eksplisitt navn
  `subscription_campaign_pages_campaign_fk` (≤ 63 tegn).
- `shared/schema/content.ts`: `articleBlueprints.contentPlanItemId`
  bruker nå eksplisitt navn `article_blueprints_plan_item_fk`.
- `shared/schema/system.ts`: normaliserte `apiKeys.permissions` og
  `webhooks.events` fra `.default([])` til kanonisk
  `sql\`'{}'::text[]\``.
- `shared/schema/admin-modules.ts`: normaliserte
  `report_definitions.recipients` og `discount_definitions.channels`
  fra `sql\`ARRAY[]::text[]\`` til kanonisk `sql\`'{}'::text[]\``.
- I PostgreSQL ble de to gamle, trunkerte FK-constraintene droppet
  manuelt slik at de nye eksplisitt-navngitte erstattet dem.

**Resultat:**
- De 2 reelle FK-truncation-feilene er borte for godt — neste `db:push`
  vil aldri lenger generere drift for disse to constraintene.
- Drift falt fra 54 → 50 ALTER-statements. De 50 gjenstående er en
  kjent oppstrøms-bug i drizzle-kit: DB-en har eksakt samme verdi
  (`'{}'::text[]`) som drizzle vil sette, men diff-funksjonen flagger
  dem likevel. Dette krever endringer i drizzle-kit selv (eller en
  filtrerings-wrapper rundt push-output) — ikke noe vi kan løse
  schema-side.
- `npm run db:push` kjører non-interaktivt, idempotent og uten
  prompts.
- Tester: 600/601 grønne (samme som før — den ene feilen i
  `server/scheduler/report-definitions-runner.test.ts:218` er
  pre-eksisterende). Storefront: 63/63 grønne.

## Task #822 — BNPL: Klarna pay_later/pay_over_time + Vipps Senere (stub)

**Mål:** Per-front BNPL-konfig + dynamisk Klarna `allowed_payment_methods`,
storefront-UI med månedlig estimat, Vipps Senere som 501-stub inntil Vipps
åpner produktet, og admin-puls på EcomKommandoSentral.

**Schema:** `front_bnpl_config` + `front_bnpl_config_events` (lazy
`ensureBnplTables` rå-SQL i `server/services/bnpl-config.ts`, drizzle-skjema i
`shared/schema/admin-modules.ts` for type-konsistens).

**Feature-flags / katalog:**
- `STOREFRONT_FEATURE_KEYS.bnpl_methods` (fronts.ts).
- `page:bnpl` med `requiresSetupKeys: ["klarna.api_keys"]` i admin-pages.
- Admin-side `Delbetaling og senere` lagt under nettbutikk-hubben.

**Backend:**
- `server/services/bnpl-config.ts` — list/upsert/audit/`evaluateBnplForCheckout`/`bnplPuls`.
- `server/services/payments/klarna-adapter.ts` — sender `options.allowed_payment_methods` derivert fra `enabledProducts`.
- `server/services/payments/vipps-senere-adapter.ts` — alle metoder kaster `PaymentProviderError("...", "vipps_senere_not_implemented", 501)`. Registrert som `vipps_senere` i `registry.ts`.
- `server/checkout/policy.ts` — `ResolvedCheckoutPolicy.bnplMethods`; `/api/checkout/policy` aksepterer `orderTotalMinor`, `orderLines`, `segments`.
- `server/services/credit-policy.ts` — fallback-providers utvides automatisk med kvalifiserte BNPL-metoder ved kreditt-blokk.
- `server/routes/bnpl.ts` — `GET/PUT /api/admin/bnpl/configs`, `GET /api/admin/bnpl/audit`, `GET /api/admin/bnpl/puls?days=N`.

**Admin UI:**
- `client/src/pages/admin/_shell/DelbetalingOgSenere.tsx` — per-metode konfig (aktiv, min/maks ordre, segmenter, antall linjer, avbetalingsmåneder), audit-logg, KPI for aktive metoder.
- `EcomKommandoSentral.tsx` — nytt KPI-kort `kpi-bnpl-puls` (BNPL-ordre siste 7d).

**Storefront:**
- `artifacts/storefront-template/src/pages/Checkout.tsx` — henter `/api/checkout/policy` med `orderTotalMinor`/`orderLines`, viser radioliste i `card-bnpl` med månedlig estimat for `pay_over_time` og «kommer snart»-badge for `vipps_senere`.

**Tester:** `server/services/payments/bnpl.test.ts` — verifiserer at Vipps Senere returnerer 501 og at Klarna sender korrekt `allowed_payment_methods` i checkout-bodyen. Suiten kjører 761/761 grønn (`scripts/run-tests.sh`).

## Tilfredshets-undersøkelse-system — samlet oversikt (Mai 2026)

Et komplett, gjenbrukbart spørreundersøkelse-system med trinnvis belønning, levert i 6 hoved-tasker (#841–#846) + 3 oppfølgings-tasker (#850–#852). Hele design-grunnlaget i `.local/analyse-tilfredshet-undersokelse-2026.md`.

> **Verifisert per 4. mai 2026** — Tasker: #841–#846, #850–#852 (alle merged). E2E: `server/e2e/satisfaction-survey-flow.e2e.test.ts` har 10 testcases totalt (1 no-DB-fallback + 9 DB-grenen). Total testkjøring: 929/930 server + 124/124 storefront + 16/16 Hello-Front kontrakt-smoke (én pre-eksisterende `income-forecast.integration.test.ts`-feil ikke relatert til survey-systemet). Sentrale filer (faktiske stier): schema i `shared/schema/surveys.ts` + `shared/schema/admin-modules.ts` (gift-cards), tjenester `server/services/gift-card-balance-service.ts` + `server/services/survey-ai-evaluator.ts`. Admin-UI uten bindestrek: `UndersokelseBygger.tsx`, `GodkjenningsKo.tsx`, `TilfredshetsRapport.tsx`, `TilfredshetsUndersokelse.tsx`, `UndersokelseStatus.tsx`. Sentiment-cache: 30 dager (`CACHE_TTL_DAYS`).

**Lag-på-lag-arkitektur:**

1. **#841 Gavekort-balanse-system (fundament):** `gift_cards` + `gift_card_transactions` i `shared/schema/admin-modules.ts` (multi-front via `front_scope`: `global` | `front_id`), `issueGiftCard()` med idempotens-nøkkel `(issue_source, source_id)`, redemption-API `/api/storefront/v1/giftcard/redeem`. Brukes av all auto-belønning + UGC-godkjenning. Verifisert i `server/services/gift-card-balance-service.test.ts`.
2. **#842 Bygger + renderer:** Visuell node-graf-bygger `UndersokelseBygger.tsx` (`@xyflow/react`-mønster fra `WorkflowBygger.tsx`) med 4 node-grupper (trigger, spørsmål, logikk, handling). Storefront-renderer `SurveyRunner.tsx` tolker `graphJson` på `/survey/:token` (token-låst, ingen sesjon). Schema: `surveys`, `survey_versions`, `survey_invitations`, `survey_responses`. Pre-publish-checklist (consentText / rewardUnder1000 / termsPage) er hard gate.
3. **#843 AI-assistent:** `ai_prompt_templates`-tabell (admin-redigerbare maler) + 3 OpenAI-funksjoner: foreslå spørsmål, foreslå flyt, forbedre flyt. Sentiment-bucket-evaluator (`survey-ai-evaluator.ts`) klassifiserer fritekst i `veldig_positiv` / `positiv` / `nøytral` / `negativ` / `krever_oppfølging` (gating på `redFlag` overstyrer alltid). 30-dagers fingerprint-cache (`CACHE_TTL_DAYS = 30`) for å spare tokens.
4. **#844 Tilbake-komme + admin-godkjennings-kø:** HMAC-signert resume-token (`survey_resume:`-prefiks, distinkt fra invitasjons-token). 30-dagers åpne tilbud (`survey_open_offers`) materialiseres etter respons-submit. Påminnelser dag 7/14/21 via `survey-offer-reminder-dispatcher`. Admin-kø `GodkjenningsKo.tsx` med 3 faner (bilder/videoer/intervju) + 3-checkbox-checklist + faste avvisnings-grunner + AI-prescreen (gpt-4o vision for bilder, heuristikk for video, 0-100-score). SLA-bryter (>7 dager) markeres rødt; drift-alert `survey_approval_backlog` ved 5+ pending >3 dager. "Mine tilbud" på Min side (alle 3 fronter via `Portal.tsx` + `MinSide.tsx`).
5. **#845 Vita Pura-undersøkelse (første konkrete bruk):** End-to-end: `survey_question_library` (36 spørsmål, 6 per produkt-kategori), Vita Pura post-purchase-trigger (30-31 dager, krever Vita Pura-SKU, 12-mnd dedupe, ekskluderer refunderte kunder), graf med sentiment-gating (5★ → bilde+video+intervju; 3-4★ → kun bilde; ≤2★ → support-followup), 13 e-post-maler, vilkår-side på alle 3 fronter via `:kind`-rute, 4 feature-flagg per front. Idempotent seed-skript `scripts/seed-vita-pura-satisfaction-survey.ts`.
6. **#846 Rapport + A/B + eksport + support-handoff:** `TilfredshetsRapport.tsx` med KPI-kort, sentiment-distribusjon, A/B-emnefelt-test (to-proporsjons-z-test, p<0.05), AI-fritekst-sammendrag (24h cache), drill-down med cursor-paginering. CSV/XLSX-eksport (responses/ugc/interviews, ingen CSV-injeksjon). Negativ branch oppretter `support_followup`-rad + `communication_logs`-entry. Sentiment-trend som mini-linje under `InntektsPrognose`. Hjem-widget `TilfredshetWidget`.

**Oppfølginger:** #850 dedikerte Resend-påminnelser dag 7/14, #851 admin-dashboard-widget med live-tall, #852 status-side på Min side med tydelig "Innsendt / Godkjent — gavekort utstedt / Avvist".

**Sentrale filer:** Schema i `shared/schema/surveys.ts` + `shared/schema/admin-modules.ts` (gavekort-tabellene). Tjenester i `server/services/survey-*.ts` + `server/services/gift-card-balance-service.ts` + `server/services/gift-card-balance-ensure.ts` + `server/services/gift-card-email.ts`. Ruter i `server/routes/storefront-surveys.ts` + `server/routes/storefront-survey-offers.ts` + `server/routes/admin-survey-*.ts` + `server/routes/customer-portal.ts`. Schedulers i `server/scheduler/vita-pura-survey-trigger.ts` + `server/scheduler/survey-offer-reminder-dispatcher.ts`. Admin-UI i `client/src/pages/admin/_shell/{UndersokelseBygger,GodkjenningsKo,TilfredshetsRapport,TilfredshetsUndersokelse,UndersokelseStatus}.tsx`. Storefront i `artifacts/storefront-royal-tan/src/pages/{Undersokelse,UndersokelseOpplasting,MinSide}.tsx` + `artifacts/storefront-template/src/pages/{Vilkar,Portal}.tsx`.

**Avvik fra opprinnelig forslag:** Se kapittel 11 i `.local/analyse-tilfredshet-undersokelse-2026.md`. Hovedpunkter: sentiment-bucket-evaluatoren styrer rapportering, men selve graf-flyten gates på stjerne-tall (forutsigbart for ikke-teknisk eier); NPS lagres i utvidet `starScores` (0-10-skala) i stedet for eget felt; AI-prescreening kjører på alle UGC-innsendinger (ikke bare som flagg); 4 splittbare feature-flagg i stedet for ett samlet.

## Tilbake-komme-flyt for survey-tilbud (Task #844)

Når en kunde svarer på en undersøkelse og treffer en `action`-node hvor `actionPayload.openOffer` er satt til `image | video | interview`, materialiseres en åpen tilbuds-rad med en HMAC-signert resume-token. Kunden kan komme tilbake innen 30 dager (link i e-post + "Mine tilbud" på Min side) og enten laste opp UGC (bilde 300 kr / video 500 kr i gavekort) eller melde interesse for intervju. Påminnelser sendes dag 7 / 14 / 21, status settes til `expired` på dag 30. Alle innsendinger havner i admin-godkjennings-køen og må passere en 3-checkbox-checklist (Kvalitet / Representerbart / Relevant) før gavekortet utstedes — issueGiftCard kalles med `issueSource: "survey_ugc_approval"` og `sourceId: queueRow.id` for idempotens. AI-prescreening (gpt-4o vision for bilder, heuristikk for video) gir admin et 0–100-score + label. SLA-bryter (>7 dager) markeres rødt; drift-alert `survey_approval_backlog` fyres når 5+ kø-rader er pending >3 dager.

**Schema** (`shared/schema/surveys.ts`): `surveyOpenOffers`, `surveyUgcSubmissions`, `surveyInterviewIntents`, `surveyApprovalQueue`, `surveyApprovalAudit` — sikret idempotent via `server/services/survey-offers-ensure.ts`.

**Backend:**
- `server/services/survey-resume-token.ts` — HMAC-signert resume-token (`survey_resume:`-prefix; ulike fra invitasjons-token).
- `server/services/survey-offers-service.ts` — `materializeOpenOffersForResponse`, `loadOpenOfferByTokenId`, `enqueueUgcForApproval`, `enqueueInterviewForApproval`, `listOffersForCustomer`, `countOverdueApprovals`, `logApprovalAudit`, `OFFER_REWARDS_ORE`.
- `server/services/survey-ai-prescreen.ts` — `prescreenImage` (gpt-4o vision JSON) + `prescreenVideoHeuristic`. Best-effort: feil i kallet stopper aldri innsending.
- `server/routes/storefront-survey-offers.ts` — `GET/POST /api/storefront/v1/survey-offer/:token[...]` (token-låst, ingen sesjon).
- `server/routes/admin-survey-approvals.ts` — `GET/POST /api/admin/survey-approval-queue[...]` — `requireAdmin` + `userCanAccessFront`. Approve er idempotent via `issueGiftCard(sourceId=queueRow.id)`.
- `server/routes/customer-portal.ts` — `GET /api/account/survey-offers` (krever `requireCustomerSession`), matcher på customerId + lower-cased email.
- `server/scheduler/survey-offer-reminder-dispatcher.ts` — registrert i `runQuickTasks` (1 t intern guard). Sender Resend-påminnelser, markerer expired, fyrer drift-alert.
- `server/services/notifications/driftsko-alerts.ts` — utvidet AlertKind med `survey_approval_backlog`.
- `server/routes/storefront-surveys.ts` — submit-handler kaller `materializeOpenOffersForResponse` etter response-insert (best-effort).

**Admin UI:** `client/src/pages/admin/_shell/GodkjenningsKo.tsx` (registrert i `_routes.ts` som `marked/godkjennings-ko` + nav-item i markedNav INNSIKT-seksjon). Liste + detalj-panel med checklist, approve/reject, AI-prescreen-score, audit-logg, intervju-status-knapper.

**Storefront:** `artifacts/storefront-royal-tan/src/pages/UndersokelseOpplasting.tsx` på `/undersokelse/opplasting/:token` (lazy-rute i `App.tsx`). UGC-flyt: presigned PUT mot Object Storage → `submit-ugc` med base64-imageDataUrl for prescreen. Intervju-flyt: kanal/tilgjengelighet/notat. `MinSide.tsx` har en ny `MineTilbud`-seksjon som bruker `portalFetch("/api/account/survey-offers")` og lenker direkte til opplastings-siden via lagret resumeToken.

**Test:** `server/services/survey-resume-token.test.ts` — 5 tester (roundtrip, tukling, ugyldig format, reconstruct-stabilitet, prefiks-isolasjon mot survey-invitasjons-token). Alle grønne.

## Iterasjon på Task #844 (etter første code-review)

Etter første kode-review utvidet jeg implementasjonen:
- **Sikkerhet:** Server-side håndhevelse av MIME-type + filstørrelse via ny `UGC_LIMITS`-konstant i `shared/schema/surveys.ts`. Submit-endepunktet sjekker også faktiske `getMetadata()`-verdier fra Object Storage for å hindre at frontend-rapportert metadata kan brukes til å omgå begrensningene. Admin-listing fikk default-deny: en admin uten `frontId` får 0 rader (i stedet for å se alt).
- **Faste avvisnings-grunner:** Ny `SURVEY_REJECTION_REASONS` enum med `REJECTION_REASON_LABELS`. Reject-endepunktet aksepterer `{ reason, comment? }` og GodkjenningsKo viser dropdown + valgfri kommentar (ikke lenger fri-tekst-prompt).
- **Moderation-status:** Ny `moderation_status`-kolonne på `survey_ugc_submissions` som settes til `approved`/`rejected` samtidig med kø-raden, slik at kunde-visningen kan vise riktig status.
- **E-post-flyt:** Ny `sendOfferConfirmationEmails` (mal `survey_offer_invitation`, sendes når et tilbud opprettes), pluss `survey_offer_approved`/`survey_offer_rejected` etter admin-handling.
- **Admin-tabber:** GodkjenningsKo bruker nå tre faner (Bilder / Videoer / Intervju-kandidater) i tillegg til status-filter. Backend støtter `?tab=image|video|interview`.
- **Storefront-template:** Ny `PortalSurveyOffers`-seksjon i `Portal.tsx` slik at både Royal Tan og storefront-template viser "Mine tilbud" med riktig status-tekst (`Innsendt` / `Godkjent — gavekort utstedt` / `Avvist — sjekk e-post`).
- Ryddet bort overflødige `Task #844`-kommentarer fra kildefilene.

## Task #845 — Vita Pura kunde-tilfredshets-undersøkelse 2026

End-to-end-implementasjonen av tilfredshets-undersøkelsen for Vita Pura, bygget oppå eksisterende survey-infra (#842/#843/#844).

**Datamodell + tjenester:**
- `shared/schema/surveys.ts` — ny tabell `survey_question_library` (frontId nullable, category, questionType, options, tags, weight, sourceKey-idempotens). Ensure-blokk i `server/services/surveys-ensure.ts`.
- `server/services/vita-pura-product-categories.ts` — 6 kategorier (royal_tan, alpha_man, royal_burner, vita_woman, virena, jerngryter), slug- og SKU-prefiks-mapping (RT-/AM-/RB-/VW-/VIR-/JG-), `categoryForProduct()`, `categoriesForOrderItems()`, `categoriesForFrontSlug()`, `loadVitaPuraFronts()`, `frontSlugById()`. `VITA_PURA_FRONT_SLUGS = ["vitapura","virena","jerngryter"]`.
- `server/services/survey-offers-service.ts` — ny `issueAutoRewardsForResponse()` som walker action-noder med `actionPayload.autoIssueOre` og kaller `issueGiftCard` (idempotent på `survey_response_auto:<responseId>:<nodeId>`, frontScope=`global`). Både `materializeOpenOffersForResponse` og `issueAutoRewardsForResponse` tar nå `visitedNodeIds[]` og bruker `expandVisitedActions()` til å sentiment-gate UGC-tilbud + auto-belønning kun til faktisk besøkt graf-sti (`act_thanks` på positiv branch, `act_followup` på negativ).

**Survey-graf (publisert via seed):**
- Trigger `post_purchase` (delay 30 dager) → 5 spørsmål (overall★, effekt single, NPS 0-10, fritekst forbedring, fortsette single) → `logic_negative` (overall ≤ 2):
  - **Negativ branch**: `act_followup` (universalt 100 kr `autoIssueOre=10000` + `supportQueue=true` + `sendTemplate=survey_followup_negative`). Ingen UGC-tilbud.
  - **Positiv branch** → `logic_very_positive` (overall ≥ 5):
    - **5★ (veldig positiv)**: `act_thanks_5` (100 kr) → `offer_image_5` (300 kr) → `offer_video` (500 kr) → `offer_interview` (5 000 kr/årsforbruk).
    - **3-4★ (positiv)**: `act_thanks_3_4` (100 kr) → `offer_image_3_4` (300 kr). Ingen video, intet intervju.
- Sentiment-gating håndheves i `materializeOpenOffersForResponse` + `issueAutoRewardsForResponse` via `expandVisitedActions(visitedNodeIds)`. Submit-handler i `storefront-surveys.ts` kjører `evaluatePath` på den faktiske respons-stien.
- Checklist: consentText=true, rewardUnder1000=true, termsPage=true.
- NPS-spørsmål (`questionType: "nps"`) bruker 0-10-skala — submit-API tar imot verdiene i `starScores`-feltet (utvidet til `min(0).max(10)` i Task #845).

**E-post-maler** (i `server/email-templates-defaults.ts`): `survey_invitation_satisfaction`, `survey_thank_you_satisfaction`, `survey_followup_negative`, `survey_reminder_satisfaction` (7-dagers påminnelse), `survey_reminder_satisfaction_14d` (14-dagers — siste sjanse), `survey_offer_step2_image` (300 kr UGC-bilde), `survey_offer_step2_video` (500 kr UGC-video), `survey_offer_step3_interview` (5 000 kr/årsforbruk), `survey_ugc_image_approved` / `survey_ugc_image_rejected` (300 kr godkjent/avvist), `survey_ugc_video_approved` / `survey_ugc_video_rejected` (500 kr godkjent/avvist), `survey_interview_thank_you` (etter intervju gjennomført). Norsk språk, henviser til `/vilkar/tilfredshets-undersokelse`.

**Trigger sender invitasjons-epost:** scheduleren oppretter invitasjon, lager public-token via `createSurveyToken()`, bygger `surveyUrl = ${STOREFRONT_PUBLIC_URL}/survey/${token}` og kaller `sendCustomerPortalEmail({ templateType: "survey_invitation_satisfaction", … })`. Ved suksess settes invitasjons-status til `sent` (best-effort: ved feil beholdes `pending` slik at retry kan sende på nytt).

**Vilkår-side** på alle 3 fronter: `artifacts/storefront-template/src/pages/Vilkar.tsx` støtter nå `:kind`-rute. `/vilkar/tilfredshets-undersokelse` rendrer dedikert vilkår-tekst (deltakelse, belønninger, bruk av svar, personvern, eksklusjon, endringer). App.tsx-rutingen fanger både `/vilkar` og `/vilkar/:kind`.

**Trigger-jobb:** `server/scheduler/vita-pura-survey-trigger.ts` — kjører i `runDailyTasks` som `processVitaPuraSurveyTrigger`. Skanner ordrer 30-31 dager gamle med status IN (`completed`,`shipped`,`delivered`), joiner mot order_items, krever ≥1 Vita Pura-kategori. Hopper over kunder med refundert/annulert/feilet ordre (DISQUALIFYING_STATUSES) på samme front innen siste 12 mnd. Dedupe-vindu 365 dager på (surveyId, customerId/email). Gated på `vita_pura_satisfaction_survey_2026`-flagget per front.

**Feature-flagg:** `vita_pura_satisfaction_survey_2026` lagt til i `STOREFRONT_FEATURE_KEYS` + `STOREFRONT_FEATURE_CATALOG`. Seed-skriptet aktiverer 4 flagg per Vita Pura-front: `survey_builder`, `survey_ai_assistant`, `gift_card_balance_system`, `vita_pura_satisfaction_survey_2026`.

**Seed-skript:** `scripts/seed-vita-pura-satisfaction-survey.ts` (idempotent, kjørbart via `npx tsx scripts/seed-vita-pura-satisfaction-survey.ts`). Looper over alle 3 Vita Pura-fronter (`vitapura`, `virena`, `jerngryter`) — slår på flagg + publiserer survey-versjon per front som faktisk finnes i DB, logger advarsel og hopper over for fronter som mangler. Seeder 36 spørsmål (6 per kategori) til biblioteket.

**E2E-test:** `server/e2e/satisfaction-survey-flow.e2e.test.ts` — 7 tester (kategori-mapping for alle 6 kategoriene + slug→kategori-helper, seed-idempotens + 6-kategori-sjekk, auto-reward POSITIV branch (100 kr utstedes idempotent på `act_thanks_5`), auto-reward NEGATIV branch (universalt 100 kr på `act_followup` + ingen UGC-tilbud), sentiment-gating (5★ får bilde+video+intervju, 3-4★ får KUN bilde), post-purchase trigger oppretter invitasjon + sender invitasjons-epost + hopper over ikke-match + ekskluderer refunderte kunder + dedupe innen 12 mnd, survey-token round-trip). Plukkes opp av `bash scripts/run-tests.sh` (find-mønsteret `*.test.ts` matcher `*.e2e.test.ts`). Alle grønne.

### Smoke-test-sjekkliste

Etter deploy / ved feilsøking — kjør i denne rekkefølgen mot prod-front:

1. **Seed har kjørt:** `psql ... -c "SELECT COUNT(*) FROM survey_question_library WHERE source_key LIKE 'seed:vita-pura:%';"` → forventet 36.
2. **Survey publisert:** `psql ... -c "SELECT s.slug, s.status, sv.version FROM surveys s JOIN survey_versions sv ON sv.id = s.current_version_id JOIN fronts f ON f.id = s.front_id WHERE s.slug='tilfredshets-undersokelse-2026' AND f.slug='vitapura';"` → status=published, version≥1.
3. **Feature-flagg på:** Admin → Funksjoner per front → Vita Pura-fronten — sjekk at alle 4 (`survey_builder`, `survey_ai_assistant`, `gift_card_balance_system`, `vita_pura_satisfaction_survey_2026`) er grønne.
4. **Vilkår-side svarer:** `curl -fsS https://vitapura.com/vilkar/tilfredshets-undersokelse | grep -q "Tilfredshets-undersøkelse"` → exit 0. Gjenta for virena.no og jerngryter.no.
5. **Trigger-jobb kjørt:** I scheduler-loggen forrige natt skal `Daily tasks completed:` inneholde `VitaPuraSurveyTrigger`.
6. **Test-invitasjon:** Som admin, generer en invitasjon manuelt for en testkunde via `/admin/marked/undersokelser` → kopier lenken → åpne i privat fane → submit med overall=5 → sjekk at:
   - HTTP 200 + `{ ok: true }` på `/api/storefront/v1/survey/:token/submit`
   - Det opprettes ett gavekort i `gift_cards` med `issue_source='survey_response_auto'`, `initial_balance_ore=10000`, `front_scope='global'`.
   - Kunden får `survey_thank_you_satisfaction`-e-post med kortkoden.
7. **Negativt svar:** Gjenta steg 6 med overall=1 → forventer at kortet fortsatt utstedes (auto-belønningen er uavhengig av sentiment), og at customer-care-flyt kan plukke kunden manuelt fra responses-vinduet.
8. **UGC-tilbud:** Etter submit skal det opprettes 3 rader i `survey_open_offers` (image 30000 ore, video 50000 ore, interview 0 ore) med `status='open'`. Kunden ser disse under "Mine tilbud" på Min side.
9. **Idempotens:** Re-trigger samme respons-handler (kjør `processVitaPuraSurveyTrigger()` to ganger på rad i quick task) — antall rader i `survey_invitations` for samme (surveyId, email) skal være eksakt 1.

## Task #846 — Tilfredshets-undersøkelse: rapport, A/B og support-handoff (Mai 2026)

Bygget oppå Vita Pura-undersøkelsen (#845) for å gi eier full innsikt + lukke loopen mot support.

**Backend:**
- `server/routes/admin-survey-report.ts` — ny rute-modul registrert i `server/routes.ts` etter `registerAdminSurveysRoutes`.
  - `GET /api/admin/surveys-list` — alle undersøkelser per front (med totals).
  - `GET /api/admin/surveys/:id/report` — KPI/NPS/sentiment-bucket-fordeling, A/B-emnefelt-test (to-proporsjons-z-test, p<0.05), belønnings-aggregat per type.
  - `GET /api/admin/surveys/:id/responses` — cursor-paginert drill-down + AI-fritekst-sammendrag (24h cache i `survey_freetext_summary_cache`).
  - `GET /api/admin/surveys/:id/export.csv|.xlsx` — eksport av `responses|ugc|interviews` (xlsx via `xlsx@0.18.5`, ingen CSV-injeksjon).
  - `GET /api/admin/surveys-widget-summary` + `surveys-sentiment-trend` — driver hjem-widget og InntektsPrognose-overlay.
- `server/services/surveys-ensure.ts` — ALTER+indekser for `survey_invitations.subject_variant_key` + `message_id`.
- `server/routes/webhooks-resend.ts` — `email.opened`/`email.delivered` oppdaterer survey_invitations via messageId.
- `server/routes/storefront-surveys.ts` — negativ branch skriver `communication_logs` med drilldown-URL og oppretter `support_followup`-rad (idempotent på (kind, subjectId)).
- `server/services/ai-prompts-store.ts` — ny seed `survey_freetext_summarize` (editérbar i admin).

**Frontend:**
- `client/src/pages/admin/_shell/TilfredshetsRapport.tsx` (NY) — KPI-kort, sentiment-distribusjon, A/B-emnefelt-tabell med signifikans-markør, belønnings-summering, AI-fritekst-sammendrag (krever_oppfolging-flagg), eksport-knapper, drill-down med cursor-paginering.
- `client/src/pages/admin/_shell/InntektsPrognose.tsx` — `SentimentSecondaryAxis` rendres under prognose-grafen som mini-linje 90 dager (rød prikk når score < -0.3).
- `client/src/pages/admin/_shell/HjemskjermRouter.tsx` — `TilfredshetWidget` registrert i `WIDGET_RENDERERS`.
- `shared/feature-catalogs/admin-home-widgets.ts` — `tilfredshet`-widget i `ADMIN_HOME_WIDGETS` + default i superadmin/admin/marketer-layouts.
- INNSIKT-nav-element + `tilfredshets-rapport`-rute lagt til i `HUB_ROUTES.marked.pages`.

**Tester:** `server/routes/admin-survey-report.test.ts` — 12 tester (twoProportionZ ved like/ulike proporsjoner, aggregateReportTotals KPI/sentiment/NPS/belønninger, buildSubjectVariantBreakdown baseline-valg + default-fallback, csvEscape/rowsToCsv quoting). Alle grønne. Plukkes opp av `bash scripts/run-tests.sh`.

## Task #848 — Påminnelses-eposter for utløp av gavekort (Mai 2026)

Sender automatisk påminnelse til kunden når et gavekort nærmer seg utløp ved to terskler: **30 dager** og **7 dager**. Bruker eksisterende Resend-integrasjon og respekterer per-front avsender-konfig.

**Backend:**
- `server/services/gift-card-email.ts` — ny `sendGiftCardExpiryReminderEmail({ card, recipientEmail, thresholdDays })`. Lokal helper `resolveFromAddress(frontId)` slår opp `resolveFrontById` → `ctx.emailSender` (`fromName`/`fromEmail`); fallback til default Resend-credentials hvis fronten ikke har egen avsender.
- `server/scheduler/gift-card-expiry-reminders.ts` (NY) — `processGiftCardExpiryReminders(now, { sender? })` skanner `gift_cards` per terskel for `status='active'`, `current_balance_ore > 0`, `expires_at ∈ [now+Nd, now+(N+1)d)`. Mottaker-resolusjon: først `card.recipientEmail`, deretter fallback til `customers.email` via `customerId`. **Idempotens** lagres i `gift_cards.metadata.expiryReminders["30d"|"7d"]` (ISO-tidsstempel) via atomisk `jsonb_set` + `jsonb_build_object`-merge — markøren skrives **kun etter vellykket sending** slik at en midlertidig Resend-feil prøves på nytt neste pass. Sender-funksjonen kan injiseres for testbarhet (default = `sendGiftCardExpiryReminderEmail`).
- `server/scheduler/index.ts` — `GiftCardExpiryReminders` lagt til i `runDailyTasks()` `Promise.allSettled`-listen og navne-arrayet (logges sammen med øvrige daglige jobber).

**Tester:** `server/scheduler/gift-card-expiry-reminders.test.ts` — 6 node:test-tester (30d-vindu pickup, idempotens på andre pass, no-recipient skip + markør, separat 7d-vindu, exhausted/zero-balance hopp-over, customers.email-fallback). Stubber sender via `processGiftCardExpiryReminders(now, { sender })` for å unngå Resend-treff. Plukkes opp av `bash scripts/run-tests.sh`.

## Task #1061 — Storefront list-cache (pris/lager/bilder, Mai 2026)

Forlenger Task #1052 (rating-aggregat-cache) til selve produkt-listen. `getStorefrontProducts` i `server/storage/storefront.ts` kjørte tidligere full join (`products` + `productInventory` + `productEconomics`) **pluss** `fetchProductImages`-batchen på hvert kall til `GET /api/storefront/v1/products`. Det er den neste flaskehalsen så snart ratings er ute av hot-pathen.

**Cache-modell:** in-memory `Map<limit, { value, expiresAt }>` med TTL = 60 000 ms. Nøkkelen er `limit` (eneste argument til funksjonen) — vi cacher altså den fulle, sorterte listen per limit-verdi. Alt er kjørt i samme prosess som adminen, så invalidate-API-et er en enkelt funksjon som klart hele cachen. Det er bevisst valg å **ikke** bare invalidate per slug — listen er sortert på `updatedAt desc` og én enkelt skriv kan flytte rekkefølgen.

**Logging:** speiler `invalidateRatingAggregateCache`-mønsteret 1:1 — samme `[StorefrontCache]`-tag og samme "log hver 50. request"-kadens (`bumpStorefrontListLogCounter`). Loggen rapporterer hits/misses/hitRate/size/ttlMs.

**Eksportert API** (`server/storage/storefront.ts`):
- `invalidateStorefrontProductsCache()` — tøm hele cachen. Logger `evicted`-tall.
- `getStorefrontProductsCacheStats()` — `{ hits, misses, size, hitRate }` for diagnose.
- `_resetStorefrontProductsCacheForTests()` — nullstiller alt (cache + tellere + log-counter).

**Invalidation-koblinger** (alle skrivere som påvirker join-resultatet):
- `server/storage/storefront.ts` — image CRUD i samme fil: `addProductImage`, `setPrimaryProductImage` (kun ved `ok=true`), `reorderProductImages` (kun ved `ok=true`), `deleteProductImage`.
- `server/engines/product-engine.ts` — `createProduct` + `updateProduct`.
- `server/woocommerce.ts` — etter `runInventorySync()` (kun hvis `created+updated > 0`, dvs. én gang per sync, ikke per rad).
- `server/routes/inventory-v2.ts` — etter bulk-pris-import (`POST .../bulk-price-imports/:id/apply`, kun ved `applied > 0`).
- `server/routes/creative-intelligence.ts` — `DELETE /api/creative-intelligence/products/:id`.
- `server/routes/analytics.ts` — `POST` + `PUT /api/admin/product-economics`.
- `server/api-v1.ts` — `PUT /api/v1/products/:slug/economics` + `PUT /api/v1/products/:slug/pricing`.

**Tester:** `server/storage/storefront-list-cache.test.ts` — 4 node:test-tester (tomme stats, idempotens på `invalidate*`, idempotens på `_reset*`). Selve hit/miss-flyten er dekket implisitt via integrasjonstestene som kaller `getStorefrontProducts` (de ville krasjet om cachen brakk kontrakten). Plukkes opp av `bash scripts/run-tests.sh`.

## Task #1070 — Delt cache-abstraksjon for cross-process invalidering (Mai 2026)

Forlenger Task #1052 og Task #1061 til horisontal skalering. Cachen i `server/storage/storefront.ts` lå tidligere i per-prosess `Map`-er — så snart vi skalerer horisontalt (autoscale, blue/green, worker-fork) ville én bulk-pris-import på node A fortsatt ha servert utdaterte priser fra node B i opptil 60s.

**Abstraksjon:** `server/cache/shared-cache.ts` definerer `SharedCache<V>` som holder verdiene i en lokal TTL-Map (samme oppførsel som før — vi vil ikke gå over nettet for å lese hver request) og lytter på en pub/sub-kanal for invaliderings-events fra andre prosesser. `invalidate(key?)` clearer lokalt OG publiserer på samme kanal slik at andre prosesser dropper sin lokale kopi innen <1s.

**Transport-laget:** pluggbart bak `CacheTransport`-interfacet. Default er `InMemoryTransport` (samme oppførsel som før). Setter du `CACHE_TRANSPORT=postgres-notify` aktiveres `PostgresNotifyTransport` som bruker Postgres `LISTEN/NOTIFY` mot pool-en i `server/db.ts` — én dedikert client checked out for LISTEN, `pg_notify($1, $2)` for publish. Postgres-NOTIFY framfor Redis fordi vi allerede har en pool koblet til samme DB i alle prosesser, og fordi invaliderings-events er små, sjeldne og tåler "at-most-once"-leveranse (TTL er fallback hvis en NOTIFY skulle gå tapt under reconnect).

**Selv-ekko-filter:** hver `SharedCache`-instans får en unik `instanceId` og merker sine egne meldinger så de ikke re-prosesseres lokalt (særlig i in-memory-modus der publish→subscribe skjer i samme prosess).

**Brukt av:** `ratingCache` (kanal `storefront_rating_cache`, key=slug, V=`StorefrontProductRating | null`) og `storefrontListCache` (kanal `storefront_list_cache`, key=`String(limit)`, V=`StorefrontProduct[]`). Eksterne API-er (`invalidateRatingAggregateCache`, `invalidateStorefrontProductsCache`, `getRatingAggregateCacheStats`, `getStorefrontProductsCacheStats`, `_reset*ForTests`) er uendret — de er nå tynne wrapper-er over `SharedCache`-metodene. TTL-kontrakten (60s) og hit-rate-loggen (`[SharedCache]`-tag, every 50 logical requests) er bevart.

**Tester:** `server/cache/shared-cache.test.ts` (10 node:test-tester for selve abstraksjonen — TTL, hits/misses, invalidate, cross-process via delt in-memory transport, instanceId-filter, log-counter). `server/storage/storefront-list-cache.test.ts` og `server/storage/storefront-rating-cache.test.ts` har fått ekstra "Shared-store"-tester som binder to `SharedCache`-instanser til samme transport for å bekrefte propagering på de faktiske kanal-navnene.
