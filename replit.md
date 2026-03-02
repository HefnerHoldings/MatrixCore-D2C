# Betakaroten.plus - Royal Tan Landing Page

## Overview

This project is a high-converting e-commerce landing page for Royal Tan, a premium beta-carotene dietary supplement targeting the Norwegian market. It operates as a single-product funnel with a luxury dark/gold aesthetic, focusing on subscription-based sales. The site emphasizes skin health benefits while adhering to strict regulatory compliance for health claims. A key feature is the integrated AI Content Management System, which uses Anthropic Claude for automated, SEO-optimized Norwegian article generation to enhance organic traffic. The project aims for high market penetration in Norway for dietary supplements.

## User Preferences

Preferred communication style: Simple, everyday language.

## System Architecture

### Frontend Architecture
- **Framework**: React 18 with TypeScript
- **Routing**: Wouter
- **Styling**: Tailwind CSS v4 with a custom dark/gold luxury theme
- **UI Components**: shadcn/ui (New York style) based on Radix UI primitives
- **Animations**: Framer Motion
- **State Management**: TanStack React Query
- **Build Tool**: Vite

### Backend Architecture
- **Runtime**: Node.js with Express
- **API Pattern**: RESTful, modular route architecture
- **AI Integration**: Anthropic Claude (claude-sonnet-4-20250514) for content generation
- **Routes**: Split into 11 modules under `server/routes/`: content, orders, tracking, analytics, intelligence, admin, media-seo, reviews-pipeline, content-plans, content-review, content-budget. Shared utilities in `server/routes/shared.ts`. Main `server/routes.ts` is a slim coordinator.
- **Frontend Fetch**: Public pages use default queryFn from `client/src/lib/queryClient.ts`; admin pages use `apiRequest()` from `client/src/lib/admin-utils.ts`.

### Data Storage
- **ORM**: Drizzle ORM with PostgreSQL dialect
- **Schema**: Defined in `shared/schema.ts`
- **Tables**: Includes users, articles, categories, keyword_suggestions, sessions, page_views, conversions, orders, funnel_events, media_assets, dashboard_settings, audience_segments, audience_sync_runs, audience_platform_connections, content_plans, content_plan_items, review_comments, ai_feedback_rules, magic_links, content_costs, and more for comprehensive tracking, content management, AI memory, and audience sync.

### Design System
- **Theme**: Dark background with gold (#D4AF37) accents.
- **Typography**: DM Sans (sans-serif) and Playfair Display (serif).
- **Component Library**: Extensive Radix UI components.

### Core Features and Design Decisions
- **E-commerce Funnel**: Designed as a single-product funnel with a focus on conversion.
- **AI Content Management System**: Admin panel with Claude integration for automated article generation, outlining, and topic proposals.
- **Comprehensive Analytics**: Tracking of page views, sessions, conversions, UTM parameters, and detailed visitor profiles (device, browser, OS, IP geolocation). Includes funnel tracking and customer journey visualization.
- **E-Commerce Intelligence**: Implements a fraud engine, CLV/RFM analysis, and enhanced behavioral tracking (scroll depth, CTA clicks, exit intent).
- **WooCommerce Integration**: Webhook-based synchronization for orders and delayed Facebook conversions.
- **Admin Panel**: Secure, feature-rich panel with dashboards, content management (articles, media, pages), analytics, order management, and dedicated tabs for customers, fraud, and WooCommerce sync.
- **Scheduled Content Production**: System for automating article generation daily, weekly, or monthly based on target keywords and settings. Content plan auto-generation creates articles 3 days before publish date with outline + full article + CTA.
- **AI Content Production System v2**: Monthly publishing plan approval workflow, email-based review with magic links, section-level editorial feedback, three-layer AI memory (permanent style guide + episodic feedback rules + performance memory), and budget/ROI tracking per article. Documented in CONTENT_SYSTEM.md.
- **AI Memory System**: Feedback rules stored in ai_feedback_rules table (style/content/tone types). All Claude generation functions inject learned rules into prompts for continuous improvement.
- **Magic Link Review**: Secure email-based article review with magic links (crypto.randomBytes(32), SHA256 hashing, 72hr expiry, single-use, rate-limited). Routes in content-review.ts.
- **Content Budget/ROI**: Track API costs + image costs per article via content_costs table. ROI per category/period matching orders.landing_page to article slugs. Admin UI in ContentBudgetTab.
- **A/B Testing System**: Active useABTest hook wired to Hero component for headline/CTA variants, localStorage-sticky variant assignment, impression tracking, and conversion tracking on order submit. Full admin UI for creating/managing tests.
- **Facebook Ads Manager (Split-Screen Builder)**: Admin "Annonser" tab with split-screen layout — left: editable forms (campaign info, budget, targeting with tag inputs, ad copy variants with char counters); right: AI chat assistant. User can work via chat only, forms only, or mix freely. AI chat (`POST /api/admin/ads/chat`) returns text replies + structured `updates` that auto-populate form fields with highlight animation. Chat powered by `chatWithAdBuilder()` in anthropic.ts with Royal Tan product knowledge, EFSA compliance, Facebook text limits, and knowledge base context. DB tables: `ad_campaigns`, `ad_creatives`, `ad_creative_variants`, `ad_performance_snapshots`. Copy frameworks: PAS/AIDA/before_after/social_proof/ugc/benefit_focused. Each variant gets unique `utm_content` slug + auto-generated tracking URL. Builder save (`POST /api/admin/ads/builder/save`) handles create + update with variant replacement. Dedicated ad set detail page per campaign with copy-paste-ready text, tracking URLs, and performance metrics. Knowledge base with framework performance + AI analysis. Performance sync matches `orders.utmContent` to variant UTM codes for CPA/ROAS. Routes: `server/routes/ads.ts`. Component: `client/src/components/admin/AdsManagerTab.tsx`.
- **Admin Panel Contrast Fix**: Global `.admin-panel` CSS scope overrides the dark theme's off-white text for the light admin backgrounds. All inputs/selects/textareas forced to dark text. Sidebar preserved with light text. Radix portal dialogs also patched. All `text-stone-300/400` upgraded to `text-stone-500` across every admin component. Gold buttons use `text-[#1C1C1C]` instead of `text-white` for proper contrast ratio.
- **InfoTooltip Component**: `client/src/components/ui/info-tooltip.tsx` — Info icon with hover tooltip (Radix). Added to all KPIs in DashboardTab, OrdersTab, FraudTab, CustomersTab, and AdvancedAnalyticsTab with Norwegian explanations.
- **Customer Detail Dialog Redesign**: Light/stylish design with gold left border header, rounded-xl KPI cards with soft colored backgrounds, alternating row order table, pill badges, hover effects on address cards.
- **WooCommerce Product Attribution**: Orders include `created_via: "betakaroten.plus"`, product name `"Royal Tan Betakaroten+"`, and customer note with UTM attribution summary.
- **Content Cost Auto-Tracking**: Claude API usage (input/output tokens) recorded after every article generation. Cost estimated at Sonnet pricing ($3/$15 per MTK), converted to NOK. Budget & ROI tab now populates automatically.
- **Backend Bug Fixes**: Removed non-existent `country`/`subscriptionType` from segment builder ALLOWED_FIELDS. Fixed behavioral analytics queries to use actual touchpoints columns. Fraud approve returns 400 if phone missing.
- **Fraud Engine v2**: Threshold lowered to 31 (from 60). Customer blocking enforcement (+100pts for blocked customers). Subscription velocity checks (30d/60d/90d, non-stacking highest-only). FB Purchase events blocked for fraud-held orders (both client-side and server-side CAPI). Fraud-held orders receive customer-friendly "processing" email (no mention of fraud). Admin FraudTab shows per-rule point breakdown, blocking badges, and updated threshold UI.
- **WooCommerce Retry System**: Failed WooCommerce orders saved as `woo_failed` status instead of returning 500. Auto-retry every 2 minutes (max 3 attempts). After 3 fails → `woo_failed_permanent`. Manual retry via admin endpoint `POST /api/admin/orders/:id/retry-woo`. Admin OrdersTab shows `woo_failed`/`woo_failed_permanent` badges with "Prøv igjen" retry button. Stranded order warning banner for orders stuck >5 minutes.
- **Configurable Order Total**: `ORDER_TOTAL_KR` reads from env var (default 228 kr). Backward compat: reads `ORDER_TOTAL_ORE` ÷ 100 if `ORDER_TOTAL_KR` not set.
- **Monetary Convention**: All monetary values in database stored as **hele kroner (NOK, integer)**. No øre/cents. Use `Math.floor()` for rounding. Frontend `formatCurrency()` formats directly without ÷100. Facebook/WooCommerce already use kroner — no conversion needed.
- **Revenue Lifecycle**: Customer `totalRevenue` only incremented when order status changes to "completed", decremented on "refunded"/"cancelled". Revenue attributed to `orders.createdAt` date (not completion date). `adjustRevenueOnStatusChange()` in storage.ts handles this automatically.
- **Order Status Dashboard**: KPI breakdown shows Godkjent/Venter/Avvist counts with revenue and explanatory tooltips (mouseover). Tooltips explain business logic: avvist = rejected at import due to active subscription, credit block, or unwanted customer.
- **Health Endpoint**: `GET /api/health` (no auth) returns `{status, uptime, dbConnected, timestamp}`. Returns 503 if DB unreachable.
- **Graceful Shutdown**: SIGTERM/SIGINT handlers stop scheduler, close HTTP server, close DB pool with 10s force timeout.
- **Database Performance Indexes**: Composite indexes on `page_views(visitor_id, created_at)`, `page_views(session_id, created_at)`, `funnel_events(step, created_at)`, `conversions(visitor_id, created_at)`, `orders(phone, created_at)`. Created idempotently at startup.
- **N+1 Fix**: Purchase journeys endpoint batch-fetches page views and sessions using `inArray` queries instead of per-conversion loops (3 queries total regardless of conversion count).
- **Content Autopilot Pipeline (Dual-Track)**: Full automatic content production with two parallel tracks. **Pillar track**: Continuously works the strongest configured keywords (round-robin with DB-persisted index). **Research track**: Auto-discovers high-opportunity keywords via Claude + DataForSEO enrichment (volume, difficulty, CPC). `processAutoPipeline()` in `server/scheduler.ts` creates `planned` (not approved) `content_plan_items` with `track: "pillar"` or `"research"` in `draft` plans. Schema fields: `pillarFrequency`, `researchFrequency`, `researchEnabled`, `lastResearchRunAt`, `lastKeywordIndex` in `pipeline_settings`; `track` in `content_plan_items`. Features: category distribution (weighted random), stuck-item recovery (30min timeout), DB-persisted run state (survives restarts). Scheduler: 3-hour full pipeline + 5-minute quick tasks. Autopilot status/toggle/run-now endpoints + research discovery/latest endpoints. UI banner with dual-track stats and research controls in `ContentSettingsTab.tsx`.
- **Content Approval Workflow (T001)**: Autopilot creates items as `planned` in `draft` plans → Resend email notification to admin → Admin approves plan (batch) → Items become `approved` → Generation starts. Research keywords need `approved: true` before autopilot can use them. Approve/reject/bulk-approve endpoints for search terms. KeywordsTab shows pending, approved, and used keywords with approval UI.
- **Layer 3 Performance Memory (T002)**: `generatePerformanceInsights()` in `server/anthropic.ts` analyzes top-performing articles (by conversions, views, AI-search traffic). Claude extracts patterns and stores compressed rules in `ai_feedback_rules` with `ruleType: "performance"`. Weekly scheduler job. Rules injected into article generation prompts via `getAiMemoryContext()`.
- **Rank Tracking (T003)**: `processRankTracking()` in scheduler uses DataForSEO SERP API to check keyword positions weekly. Stores in `keyword_rankings` table with position, previous position, search volume, URL. KeywordsTab shows SERP rankings view with position table, trend indicators (up/down/stable), color-coded positions (green top 10, yellow 11-30, red 30+), and manual "Sjekk nå" button.
- **Keyword → Revenue Attribution (T005)**: `GET /api/content-analytics/keyword-revenue` endpoint joins keyword rankings → articles → orders to show which keywords drive revenue. ContentAnalyticsTab displays "Søkeord → Inntekt" table with position, volume, traffic, conversions, revenue, and conversion rate.
- **Auto Article Refresh (T006)**: `processContentRefresh()` weekly scheduler job. Identifies weak articles (improvement score > 60), generates AI-refreshed content via Claude, sets status to `draft`/`pending_review`, sends review email. `refreshedAt`/`refreshCount` fields on articles. RefreshedArticlesSection in ContentAnalyticsTab.
- **Data-Driven Prioritization (T007)**: `scoreKeywordsByRevenuePotential()` in `server/keyword-research.ts` scores keywords by historical conversion data. Deprioritizes keywords already ranking top 3. `estimatedValue` field on `content_plan_items`. ContentPlanTab shows estimated value with color-coded badges.
- **Content Health Dashboard (T008)**: ContentHealthSection in ContentAnalyticsTab with 6 KPIs (SEO score avg, strong SEO %, organic traffic %, converting keywords %, AI search visibility %, published articles), weighted health score (0-100), and AI search traffic indicator.
- **Keyword Research Engine**: `server/keyword-research.ts` — Claude generates 15-20 Norwegian search queries (questions, long-tail, comparisons) from pillar keywords. DataForSEO enrichment for real volume/difficulty when configured, AI-estimated fallback otherwise. Opportunity scoring: `(volume * relevance) / (difficulty + 1)`. Deduplication against existing keywords and articles. Saves to `keyword_suggestions` with `source: "auto_research"`. Endpoints: `POST /api/admin/pipeline/research/discover`, `GET /api/admin/pipeline/research/latest`.
- **Image Pipeline**: `server/image-pipeline.ts` with Pexels API integration. Searches for relevant stock photos based on article title/excerpt/keywords. Downloads, uploads to GCS object storage (`public/article-images/`), creates `media_asset` record, updates article `featuredImageUrl`/`featuredImageAlt`. Integrated into both auto and manual article generation. Manual trigger: `POST /api/media/generate-image` with `articleId`. Requires `PEXELS_API_KEY` secret.
- **Content Scheduler Catch-up**: Past-due content plan items are processed on startup. Verbose logging of auto-generation window and item counts.
- **Article Preview**: `prose-lg` for readability in ContentPipeline. "Forhåndsvis på nettside" button for published (opens slug) and written (preview modal) articles.
- **Abandoned Cart Recovery**: Tracks partial form submissions, sends email after 30 min and SMS after 2 hrs via scheduler. Unique recovery token URL pre-fills form. Cart marked recovered on order completion.
- **Dashboard Export**: CSV export for orders and analytics, HTML report with KPIs. Export dropdown in dashboard header.
- **Security**: Session-based authentication, environment variable usage for sensitive data, input validation, HMAC signature enforcement for webhooks, rate limiting, and security headers.
- **Compliance**: Adherence to Norwegian dietary supplement regulations, avoiding medical claims, and using EFSA-approved health claims.
- **VPN Detection**: Timezone mismatch comparison (browser vs IP) and IP country check. Integrated with fraud engine (+15 points). Displayed in VisitorsTab.
- **Ad Blocker KPI**: Dashboard shows percentage of visitors using ad blockers. CAPI events fire server-side regardless of ad blocker status.
- **Visitor Profiling**: 38+ field visitor_profiles table with device, browser, OS, screen, hardware, network, IP geolocation, VPN detection, and ad blocker status.
- **CTA Click Tracking**: Global trackCTA function wired to 6 landing page components (Hero, StickyCTA, OrderSection, LifestyleCTA, DailyRoutineCTA, ImageCTA). Behavioral data flows via touchpoints.
- **Dashboard Privacy KPI**: Combined adblocker + VPN stats card showing ad blocker percentage and VPN-suspected visitor count.
- **Advanced Analytics**: Cohort analysis (weekly by source), geographic distribution (visitors/orders by region/city), multi-touch attribution (first/last touch), time-to-convert by channel, return rate analysis, behavioral analytics (time on page, scroll depth, CTA clicks), retention/repurchase analysis (monthly retention, seasonal patterns, top customers), RFM segmentation, predictive LTV, and lookalike profiles.
- **Configurable Conversion Definitions**: Dashboard settings for defining which funnel steps count as conversions. JSONB storage in dashboard_settings table. Settings modal in DashboardTab. Conversion breakdown tooltip on source-attribution table.
- **Audience Segment Builder**: Rule-based segment creation with AND/OR matching across 12 customer fields. Parameterized queries (no SQL injection). Segment preview with SHA256-hashed PII. Export to Meta, Google Ads, TikTok, Snapchat platforms. Sync history tracking. Admin UI with full CRUD.
- **SEO/LIX/LLM Scoring Engine**: 10-element SEO scoring (100p), Norwegian LIX readability formula (target 30-40), 7-element LLM/GEO optimization scoring. Stored per article with detailed breakdowns. Server-side: `server/seo-scorer.ts`.
- **AI Traffic Classification**: Identifies 12+ AI platforms (ChatGPT, Perplexity, Claude, Gemini, Copilot, Meta AI, DeepSeek, etc.) from referrers and user agents. Classifies traffic as ai_search, organic, social, paid, direct, or referral. Server-side: `server/traffic-classifier.ts`.
- **Smart Internal Linking**: Relevance scoring (category match, keyword overlap, topic clustering). Suggests 3-7 internal links per article. Server-side: `server/internal-linker.ts`.
- **Content Analytics Dashboard**: Admin tab "Innholdsanalyse" with overview cards, traffic charts (AI vs organic), platform breakdowns, top articles table, category performance, score-all button. Component: `client/src/components/admin/ContentAnalyticsTab.tsx`.
- **Live SEO Score Panel**: Real-time SEO/LIX/LLM scoring in ArticleStudio sidebar (Score tab). Debounced preview scoring, SERP preview, internal link suggestions. Component: `client/src/components/admin/SEOScorePanel.tsx`.
- **AI Improvement Engine**: Identifies articles with declining traffic/low scores. Claude generates 5-8 prioritized improvement suggestions per article. Endpoints: `/api/content-analytics/improvement-candidates`, `/api/content-analytics/ai-improve`.
- **Monthly Content Report**: Period reports with traffic trends, AI traffic share, score averages, top articles. AI-generated summary with positives, improvements, and goals. Endpoints: `/api/content-analytics/monthly-report`, `/api/content-analytics/monthly-report/ai-summary`.
- **Blog Magazine Page**: `/blogg` with light editorial magazine-style layout (white background, serif typography, sharp corners). Hero featured article, text-based category navigation, 3-column responsive grid, stone/gold color palette. Component: `client/src/pages/blogg.tsx`.
- **Article Page**: Light editorial layout (white background, stone tones). Reading progress bar, TOC sidebar, breadcrumbs, share buttons, shortAnswer box, definitions, FAQ accordion, citations, related articles grid, JSON-LD structured data. Admin inline edit button (Pencil icon, appears when admin is logged in). CSS for tables, columns, and embeds in published view. Component: `client/src/pages/article.tsx`.
- **ArticleStudio Editor Upgrade**: World-class TipTap editor inspired by Notion/Medium/Gutenberg. Features: 21 slash commands in 6 categories, table blocks (insertable, editable with header rows), embed blocks (YouTube/Vimeo via URL), 2/3 column layouts (responsive), 8 block patterns (hero, fordeler, produkt-sammenligning, testimonial, FAQ, CTA, statistikk, feature-liste), distraction-free focus mode (Ctrl+Shift+F), keyboard shortcuts dialog, drag handles with dropcursor, improved BubbleMenu with "Turn into" dropdown and AI quick actions, left panel with Blocks/Patterns tabs (3-column grid), inline edit buttons on article.tsx and blogg.tsx (admin only). Components: `client/src/pages/admin/ArticleStudio.tsx`, `client/src/components/RichTextEditor.tsx`, `client/src/components/editor-widgets/` (SlashCommand.tsx, EmbedWidget.tsx, ColumnsWidget.tsx, BlockPatterns.ts).
- **Public Object Storage Route**: `/public/:filePath(*)` serves files from object storage public directory with 24h cache. Used for article featured images stored in `public/article-images/`.
- **Enhanced SEOHead**: JSON-LD Article/FAQ/HowTo structured data, hreflang nb-NO, article OpenGraph tags, Twitter cards. Component: `client/src/components/SEOHead.tsx`.
- **Sitemap & Robots.txt**: Dynamic sitemap with /blogg, articles, categories. Robots.txt allows AI crawlers (GPTBot, ChatGPT-User, PerplexityBot, Google-Extended, Anthropic-ai, ClaudeBot). Server-side: `server/sitemap.ts`.
- **Webhook Ad Spend Import**: Secure webhook endpoint (`POST /api/webhooks/ad-spend`) for receiving ad spend data from Make.com/Zapier/n8n. Bearer token authentication via `marketing_webhook_keys` table (SHA256 hashed, timing-safe comparison). Supports single and batch (up to 100) entries with upsert deduplication (platform + campaignId + date). Auto-creates/updates `ad_platform_connections` with sync status. Sync history in `webhook_sync_log` table. Rate limited (100/min). CSRF-exempt. Platforms: meta, google, tiktok, snapchat, pinterest, linkedin, twitter. Admin UI in MarketingTab with API key management, platform status cards, per-platform Make.com setup guides (Norwegian), test webhook button, and sync log viewer. Server-side: `server/routes/marketing.ts`.
- **Direct Google Ads API Integration**: `server/google-ads.ts` — OAuth2 token refresh, Google Ads API v18 via REST with GAQL queries. Fetches campaigns, ad groups, individual ads (headlines/descriptions), search terms (match type, conversions), and keywords (Quality Score). Spend mapped from `cost_micros` to whole NOK kroner. Rate limiting with retry (429/500/503, exponential backoff). Sync function `syncGoogleAdsData()` upserts to `ad_spend`, `ad_level_performance`, `ad_search_terms` tables. Environment: `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_DEVELOPER_TOKEN`, `GOOGLE_ADS_REFRESH_TOKEN`, `GOOGLE_ADS_CUSTOMER_ID`.
- **Direct Meta Ads API Integration**: `server/meta-ads.ts` — Meta Graph API v21.0. Fetches campaigns, adsets (with targeting), ads (with creative details), and creatives (object_story_spec/asset_feed_spec). Token refresh for long-lived tokens. Rate limiting (200 calls/hour). Pagination support. Sync function `syncMetaAdsData()` upserts to `ad_spend`, `ad_level_performance` tables. Environment: `META_ADS_ACCESS_TOKEN`, `META_ADS_ACCOUNT_ID`.
- **3x Daily Ad Sync Scheduler**: `processAdSync()` in `server/scheduler.ts`. Checks Norwegian time (Europe/Oslo) in `runQuickTasks()` (every 5 min). Triggers at hours 7, 12, 19. Syncs yesterday+today data from connected platforms. Updates connection status, tracks consecutive errors, sends admin email after 3 failures. Manual sync via `POST /api/marketing/sync-now`. Force mode bypasses hour check.
- **Admin Platform Connections UI**: `client/src/components/admin/AdPlatformSection.tsx` — PlatformConnectionsSection with Google OAuth flow (redirect) and Meta token input. Connection status, last sync time, error display. Sync-now button. SearchTermsSection with wasted keyword alerts (>500kr, 0 conversions), match type filter, opportunity flagging. AdPerformanceSection with top 3 / bottom 3 highlights, sortable table, platform badges, expandable ad details.
- **AI Ad Optimization**: `generateAdOptimization()` in `server/anthropic.ts`. Claude analyzes top/bottom ads, identifies winner/loser patterns, generates 3 new ad suggestions. Weekly scheduler job (Monday 08:00 Norwegian time). Reports stored in `ad_optimization_reports` table. Admin UI shows report inline.
- **A/B Test External Data Integration**: Endpoints in `server/routes/ads.ts`: `POST /api/admin/ads/ab-test/match-external` (matches ad_creative_variants to ad_level_performance via UTM), `POST /api/admin/ads/ab-test/check-significance` (>1000 impressions + >7 days + >10% ROAS improvement), `POST /api/admin/ads/ab-test/next-iteration` (Claude generates 3 new variants from winner).
- **Ad Platform Tables**: `ad_search_terms` (search term performance from Google), `ad_level_performance` (individual ad metrics from Google/Meta), `ad_optimization_reports` (AI reports). Unique indexes for upsert deduplication. `ad_platform_connections` extended with `lastSuccessfulSync`, `consecutiveErrors`, `syncFrequency`.
- **Hypothesis-Driven Cross-Platform Retargeting System**: Complete closed-loop system for identifying why visitors drop off and learning what converts them. Components:
  - **Google Enhanced Conversions** (`server/google-ads.ts`): `uploadEnhancedConversion()` sends hashed user data (SHA256 email/phone/name) + GCLID to Google Ads API v23. Fallback from `uploadConversionAdjustments` to `uploadClickConversions`. Gmail normalization (remove dots, strip +aliases for @gmail.com/@googlemail.com). E.164 phone normalization (+47 prefix for 8-digit Norwegian numbers).
  - **Google Customer Match** (`server/google-ads.ts`): `createCustomerMatchAudience()` + `uploadCustomerMatchList()` via OfflineUserDataJobService. Batches of 10,000 users. `hashUserDataForCustomerMatch()` utility. `checkCustomerMatchJobStatus()` polls async job completion. Gmail/E.164 normalization applied before hashing.
  - **Meta Custom Audiences** (`server/meta-ads.ts`): `createCustomAudience()` + `uploadCustomAudienceUsers()` via Marketing API. SHA256 hashing, batch uploads.
  - **Dropout Analyzer** (`server/dropout-analyzer.ts`): `buildConvertingUserProfile()` creates reference from last 100 converts. `analyzeDropout()` performs gap analysis (pages missing, categories viewed, funnel stage). Classifies into 6 hypothesis categories: sosial_bevis, pris_usikkerhet, troverdighet, resultat_tvil, praktisk_info, generell. `batchAnalyzeDropouts()` processes qualified visitors (visited /bestill OR exit_intent OR scroll>50%+time>60s). `closeHypothesisLoop()` marks profiles as converted when order arrives. `recomputeHypothesisPerformance()` aggregates results per category + cluster.
  - **Prediction Engine** (`server/prediction-engine.ts`): 3-layer ML system. Layer 1: K-means clustering (ml-kmeans) auto-discovers visitor types from 14 behavioral features. Layer 2: TensorFlow.js binary classification predicts conversion probability (Sequential: 64→32→1 sigmoid). Layer 3: Treatment optimization uses historical hypothesis performance to recommend best treatment per cluster × category. `discoverVisitorClusters()`, `trainConversionModel()`, `predictConversion()`, `scoreVisitorRealtime()`, `getOptimalTreatment()`.
  - **Real-time Scoring API** (`server/routes/prediction.ts`): `POST /api/visitor/score` returns conversion probability + cluster + recommended action in <50ms. Admin endpoints for clusters, model status, feature importance, manual retrain.
  - **Hypothesis Routes** (`server/routes/hypothesis.ts`): Performance overview, trigger analysis, timeline trends, per-cluster breakdown, cluster×category matrix.
  - **Exit-Intent AI Chat** (`client/src/components/ExitIntentChat.tsx` + `server/routes/chat.ts`): Triggers on exit intent + purchase interest + >45s. Anthropic Claude with product knowledge + visitor context. Max 10 messages per session. Tracking in `exit_intent_chats` table.
  - **Retargeting Landing Pages** (`client/src/pages/retarget.tsx`): 6 deficit-based variants (?mangel=sosial_bevis|pris_usikkerhet|etc). Recovery token support. Per-variant conversion tracking.
  - **Audience Segments**: 10 predefined segments (6 hypothesis-based + 4 behavioral). `POST /api/admin/segments/seed-defaults`. Real API sync to Google Customer Match + Meta Custom Audiences. Remote audience ID reuse (`remoteMetaAudienceId`, `remoteGoogleAudienceId` on segments) — subsequent syncs update existing audiences instead of creating duplicates.
  - **Scheduler**: Daily 01:00 dropout analysis, 02:00 audience sync, 03:00 hypothesis loop closing. Weekly Sunday 04:00 model retraining + re-clustering. Every 5 min: polls pending Customer Match jobs for completion status.
  - **Model Persistence**: Trained model saved to `/tmp/conversion-model/` (model.json + meta.json with min/max scalers). `warmPredictionEngine()` called at server startup to pre-load model and clusters into memory for fast first scoring.
  - **Dual-Platform Conversion**: Purchase events sent to both Meta CAPI + Google Enhanced Conversions. Hypothesis loop closed on every conversion.
  - **Admin Dashboard** (`AudiencesTab.tsx`): 6 sections — model status, cluster overview, hypothesis results matrix, trigger analysis, audience segments+sync, chat+landing page stats.
  - **DB Tables**: `dropout_profiles`, `hypothesis_performance`, `visitor_clusters`, `ml_model_versions`, `exit_intent_chats`.
  - **ML Packages**: `ml-kmeans`, `@tensorflow/tfjs`.
  - **Frontend Hook**: `useVisitorScore` in `client/src/hooks/useVisitorScore.ts` scores visitors after 30s on page.
  - **VisitorScoreContext**: `client/src/contexts/VisitorScoreContext.tsx` wraps the app with React Context for global access to visitor scoring.
- **MarkedsføringsSenter**: Permanent marketing laboratory with 8 dashboard sections (Oversikt, Landingssider, Eksperimenter, Annonsetest, Artikler, Budsjett & Skalering, AI-strateg, Kunnskapsbase). New admin tab "MarkedsføringsSenter" (`client/src/components/admin/MarketingCenterTab.tsx`). All sections read-only — actions controlled from MatrixCORE.
  - **Eksperiment-system**: Full lifecycle (planned→active→completed→archived). Schema: `marketing_experiments`, `experiment_results`, `experiment_insights`. CRUD: `server/routes/experiments.ts`. UTM auto-generation, AI-generated insights on completion.
  - **AI-strateg**: Claude-powered marketing strategist with 4 roles (Analytiker, Strateg, Forsker, Teoribygger). Weekly analysis (Sunday) and market research (Monday) via scheduler. Chat interface for strategy discussions. Routes: `server/routes/marketing-ai.ts`, logic: `server/marketing-strategist.ts`.
  - **Kunnskapsbase**: Permanent knowledge base (`marketing_knowledge_base` table) with categories, confidence scores, hypothesis status, supersession chains, related entries. Searchable, editable, exportable.
  - **Produktøkonomi**: `product_economics` table with computed LTV/CPA. Seed: Royal Tan intro 179, mnd 299, frakt 49/0, COGS 45, retention 5. Routes: `server/routes/analytics.ts`.
  - **Marketing Center Backend**: `server/routes/marketing-center.ts` — 10 endpoints for overview, landing pages, ad creatives, cross-matrix, articles, time periods, CPA scaling, target suggestions, budget recommendation, hypotheses.
- **4 Marketing Landing Pages**: `/lp/solklar` (sommerklar), `/lp/naturlig-glod` (sammenligning), `/lp/tilbud` (prisankring), `/lp/vitenskap` (ingredienser). All with Royal Tan design system, UTM capture, OrderSection.
- **MatrixCORE Integration (hub-and-spoke)**: betakaroten.plus is ONE SOURCE OF TRUTH, pushes all data to MatrixCORE. Matrix decides and sends instructions back. 23 webhook events (9 existing + 14 new). 30+ new API v1 endpoints for marketing, data, control. Spec: `docs/MATRIXCORE-MARKETING-CENTER-SPEC.md`. Package: `docs/matrixcore-package/`.
  - **Data endpoints**: 10 data endpoints (customers, sessions, ml-predictions, ads, reviews, abandoned-carts, ab-tests, content-plans, fraud-profiles, product-economics)
  - **Control endpoints**: 11 control endpoints (content-plan, ai-article, audience-sync, ab-test, pipeline-settings, seo-analyze, keyword-check, product-economics, pricing, matrix-instructions)
  - **Pages endpoints**: Matrix can update static pages (vilkår, integritetspolicy, angrerett-retur, etc.)
  - **MatrixCORE Package**: `docs/matrixcore-package/` — complete downloadable package with spec, build instructions, 6 code examples, OpenAPI v2, webhook events, data catalog, seed data, changelog.

## External Dependencies

### Third-Party Services
- **Database**: PostgreSQL
- **AI Service**: Anthropic Claude
- **Email**: Resend (via Replit connector)
- **SMS**: Twilio (via Replit connector)

### Key NPM Packages
- **UI**: `@radix-ui/*` components, `lucide-react`, `embla-carousel-react`
- **Editor**: `@tiptap/react`, `@tiptap/starter-kit`, `@tiptap/extension-table`, `@tiptap/extension-table-row`, `@tiptap/extension-table-header`, `@tiptap/extension-table-cell`, `@tiptap/extension-dropcursor`, `@tiptap/extension-superscript`, `@tiptap/extension-subscript`, `@tiptap/extension-highlight`, `@tiptap/extension-underline`, `@tiptap/extension-text-align`, `@tiptap/extension-placeholder`, `@tiptap/extension-image`, `@tiptap/extension-link`
- **Forms**: `react-hook-form`, `@hookform/resolvers`, `zod`
- **Dates**: `date-fns`
- **Database**: `drizzle-orm`, `drizzle-zod`
- **Session Management**: `connect-pg-simple`
- **Analytics Utilities**: `geoip-lite`, `ua-parser-js`
- **Security**: `dompurify`, `bcryptjs`, `express-rate-limit`

### Security Measures (Deep Audit - Feb 2025, Updated Feb 2026)
- **Authentication**: Session-based admin auth, bcrypt password hashing with timing-safe comparison (runtime-generated dummy hash for timing protection), session regeneration on login, `__Host-` cookie prefix in production.
- **CSRF Protection**: Origin-based CSRF middleware for all mutating requests; exempts webhooks and API v1 (Bearer token auth).
- **Rate Limiting**: Login (5/15min), orders (1/2min), tracking (60/min), public endpoints (30/min), API v1 (100/min per key).
- **Input Validation**: Zod schemas on all public-facing endpoints, abandoned cart schema with email/phone format checks.
- **Error Handling**: Generic error messages returned to clients (no `error.message` leak), full details logged server-side only.
- **Upload Security**: Object storage uploads require admin authentication; path traversal prevention on object serving.
- **Email/SMS Safety**: HTML escaping on all user-supplied data in email templates; SMS body sanitization (Norwegian character-safe regex).
- **Webhook Security**: HMAC SHA256 signature verification mandatory for WooCommerce webhooks. Bearer token auth (SHA256 hashed, timing-safe) for ad spend webhooks.
- **Headers**: CSP, HSTS, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy.
- **PII Protection**: Logging filter suppresses response bodies for order/cart/newsletter/customer endpoints.
- **Recovery Tokens**: 64-char hex format validation, rate-limited, no-referrer policy.
- **Credentials**: All sensitive credentials stored in Replit Secrets (not in source code). No hardcoded hashes or API keys in codebase.
- **Note**: `.replit` [userenv.shared] still contains some duplicated credentials (ADMIN_PASSWORD, INTOUCH_USERNAME, INTOUCH_PASSWORD) that should be manually removed by the user — agent cannot edit `.replit` directly.

### Replit Integration
- **Plugins**: `@replit/vite-plugin-runtime-error-modal`, `@replit/vite-plugin-cartographer`, `@replit/vite-plugin-dev-banner`, `vite-plugin-meta-images`.