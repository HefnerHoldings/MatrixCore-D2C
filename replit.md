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
- **Bundle Splitting**: Vite `manualChunks` isolates heavy libraries into named vendor chunks (`vendor-recharts`, `vendor-tiptap`, `vendor-framer-motion`) for better caching and build visibility. @dnd-kit is not used client-side. Remotion is not imported client-side. TensorFlow.js is server-only.
- **Rich Text Editor**: Tiptap (isolated in `vendor-tiptap` chunk).
- **Data Visualization**: Recharts + D3 (isolated in `vendor-recharts` chunk).
- **Animations**: Framer Motion (isolated in `vendor-framer-motion` chunk).
- **Drag & Drop**: @dnd-kit (in package.json but not imported in client code).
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
- **WooCommerce**: E-commerce fulfillment.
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

## Database Schema Sync — Blueprints (Apr 2026)
`shared/schema/content.ts` is the source of truth for `topic_clusters` and `article_blueprints`. These tables were previously created ad-hoc with psql because `npm run db:push` blocked on a rename prompt. The canonical structure is now captured in `migrations/0003_blueprints_and_visual_engine.sql` (idempotent — uses `IF NOT EXISTS` and `DO $$ BEGIN ... EXCEPTION WHEN duplicate_object`). The same migration: (1) creates `topic_clusters` and `article_blueprints` with all FKs and indexes, (2) adds the `pipeline_settings.use_visual_engine_v2` / `visual_engine_v2_variants` / `visual_engine_v2_similarity_threshold` columns referenced by the scheduler, and (3) adds the per-item override columns to `content_plan_items` that drive blueprint generation (`tone_override`, `target_audience_override`, `article_length_override`, `image_count_override`, `internal_link_count_override`, `widget_set_override`, `external_sources_override`, `variants_count`, `pillar_article_id`, `cluster_role`) plus the matching FK and `content_plan_items_pillar_idx`. After this, `npm run db:push -- --force` no longer prompts for the blueprint tables and the scheduled publishing job stops failing with `column "use_visual_engine_v2"/"tone_override" does not exist`. Note: other unrelated tables in `shared/schema/content.ts` (e.g. `image_variants`) are still missing in the DB and continue to trigger Drizzle rename prompts; sync those in dedicated tasks.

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

**Fortsatt utenfor scope:** WooCommerce-stocksynk, sub-sider/drawere som bruker mock-records, og endelig flytting fra sandkassen inn i `client/src/pages/admin/` (egen oppfølger).
