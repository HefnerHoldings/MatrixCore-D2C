# MatrixCORE — Full System Architecture

> Royal Tan / betakaroten.plus  
> Norwegian supplement e-commerce platform with AI-powered admin panel

---

## 1. Technology Stack

| Layer | Technology | Version / Detail |
|-------|-----------|-----------------|
| Runtime | Node.js | ESM, TypeScript |
| Server | Express.js | HTTP + WebSocket (via `http.createServer`) |
| Frontend | React 18 | Vite bundler, SPA |
| Routing (client) | wouter | Lightweight client-side routing |
| Database | PostgreSQL | Connection via `pg` Pool |
| ORM | Drizzle ORM | `drizzle-orm/node-postgres`, 85 tables |
| Validation | Zod + drizzle-zod | `createInsertSchema` per model |
| AI — Language | Anthropic Claude | `claude-sonnet-4-20250514` via `@anthropic-ai/sdk` |
| AI — ML | TensorFlow.js | `@tensorflow/tfjs-node` — neural net + k-means |
| State / Cache | TanStack Query | Client-side, `useQuery` / `useMutation` |
| Object Storage | Replit Object Storage | Image assets, media renditions |
| Auth | Session-based | Express sessions, `connect-pg-simple` |

---

## 2. High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        BROWSER                                  │
│  ┌───────────────────────┐   ┌────────────────────────────────┐ │
│  │  Public Site (React)  │   │  Admin Panel — MatrixCORE      │ │
│  │  Dark/Gold theme      │   │  Stone palette, flat KPI grid  │ │
│  │  DM Sans + Playfair   │   │  45 tab components             │ │
│  │  Funnel: / → /bestill │   │  KapteinChat AI assistant      │ │
│  └──────────┬────────────┘   └──────────────┬─────────────────┘ │
│             │  useAnalytics                  │  apiRequest       │
│             │  useEnhancedTracking           │                   │
│             │  fbTracking / gadsTracking     │                   │
└─────────────┼────────────────────────────────┼───────────────────┘
              │              HTTPS              │
┌─────────────▼────────────────────────────────▼───────────────────┐
│                     EXPRESS SERVER                                │
│  ┌──────────┐  ┌──────────┐  ┌───────────┐  ┌────────────────┐  │
│  │ 25 Route │  │ Storage  │  │ Scheduler │  │ Engine Modules │  │
│  │ Modules  │  │ 2780 LOC │  │ 4 sub-    │  │ anthropic.ts   │  │
│  │ /api/*   │  │ IStorage │  │ modules   │  │ prediction.ts  │  │
│  │          │  │ Drizzle  │  │ cron-like │  │ dropout.ts     │  │
│  └──────┬───┘  └────┬─────┘  └─────┬─────┘  │ fraud.ts       │  │
│         │           │              │         │ image-pipe.ts  │  │
│         ▼           ▼              │         │ seo-scorer.ts  │  │
│  ┌──────────────────────────┐      │         │ traffic-cls.ts │  │
│  │       PostgreSQL         │◄─────┘         └────────────────┘  │
│  │       85 tables          │                                    │
│  │       Drizzle ORM        │                                    │
│  └──────────────────────────┘                                    │
│                                                                  │
│  ┌──────────────────┐  ┌───────────────┐  ┌───────────────────┐  │
│  │ Facebook CAPI    │  │ Google Ads v23│  │ Pexels Image API  │  │
│  │ server/facebook  │  │ server/gads   │  │ server/image-pipe │  │
│  └──────────────────┘  └───────────────┘  └───────────────────┘  │
└──────────────────────────────────────────────────────────────────┘
```

---

## 3. Database Schema (85 tables)

### 3.1 Table Inventory

Organized by domain:

**Content (13 tables)**
`articles`, `article_versions`, `article_templates`, `article_seo_analysis`, `categories`, `content_plans`, `content_plan_items`, `content_proposals`, `content_schedules`, `content_costs`, `content_tuning_log`, `keyword_rankings`, `keyword_suggestions`

**E-commerce (10 tables)**
`orders`, `subscriptions`, `customers`, `customer_addresses`, `abandoned_carts`, `product_economics`, `product_reviews`, `video_reviews`, `review_comments`, `review_helpful_votes`

**Analytics & Tracking (10 tables)**
`page_views`, `sessions`, `touchpoints`, `funnel_events`, `conversions`, `pending_conversions`, `visitor_profiles`, `visitor_clusters`, `dropout_profiles`, `hypothesis_performance`

**Marketing & Ads (15 tables)**
`ad_campaigns`, `ad_creatives`, `ad_creative_variants`, `ad_level_performance`, `ad_optimization_reports`, `ad_performance_snapshots`, `ad_platform_connections`, `ad_search_terms`, `ad_spend`, `audience_segments`, `audience_platform_connections`, `audience_sync_runs`, `marketing_experiments`, `experiment_results`, `experiment_insights`

**AI System (7 tables)**
`ai_audit_logs`, `ai_context_snapshots`, `ai_conversations`, `ai_feedback_rules`, `ai_recommendations`, `ai_reminders`, `ai_strategy_proposals`

**Facebook / Google Tracking (2 tables)**
`fb_event_log`, `ml_model_versions`

**Operations & System (10 tables)**
`users`, `api_keys`, `magic_links`, `webhooks`, `webhook_deliveries`, `webhook_sync_log`, `woo_sync_log`, `schedule_runs`, `system_events`, `pipeline_settings`

**SEO & Media (6 tables)**
`media_assets`, `media_renditions`, `media_usage`, `page_seo`, `structured_data`, `redirects`

**Marketing Intelligence (5 tables)**
`marketing_knowledge_base`, `marketing_research_log`, `marketing_webhook_keys`, `ab_tests`, `ab_test_impressions`

**Other (7 tables)**
`sites`, `dashboard_goals`, `dashboard_settings`, `fraud_profiles`, `exit_intent_chats`, `newsletter_subscribers`, `ab_tests`

### 3.2 Monetary Convention

All monetary values are stored as **hele kroner (NOK, integer)** — no øre/cents. Google Ads micros are converted with `microsToKroner()` (divide by 1,000,000 and round).

### 3.3 Schema Location

All table definitions, insert schemas (`createInsertSchema` + `.omit`), insert types (`z.infer`), and select types (`$inferSelect`) live in a single file:

```
shared/schema.ts  — 2,406 lines
```

---

## 4. Server Architecture

### 4.1 Entry Point

`server/routes.ts` — Registers all route modules, sets up auth (session-based), WooCommerce webhook handler, and Object Storage routes.

### 4.2 Route Modules (25 files in `server/routes/`)

| File | Prefix | Purpose |
|------|--------|---------|
| `admin.ts` | `/api/admin/*` | Session, login/logout, badge counts, dashboard settings, goals |
| `ads.ts` | `/api/ads/*` | Google Ads data (campaigns, ad groups, ads, keywords, search terms), ad platform connections |
| `analytics.ts` | `/api/analytics/*` | Pageview ingestion, funnel events, conversion tracking, duration, visitor data |
| `chat.ts` | `/api/chat/*` | Kaptein AI assistant, copilot, ad builder chat |
| `content.ts` | `/api/articles/*`, `/api/categories/*` | Article CRUD, categories, bulk operations, content generation |
| `content-analytics.ts` | `/api/content-analytics/*` | Content performance metrics, article ROI, top performers |
| `content-budget.ts` | `/api/content-budget/*` | Content cost tracking, budget vs. actual, ROI per article |
| `content-intelligence.ts` | `/api/content-intelligence/*` | AI topic proposals, outlines, internal/external link enhancement |
| `content-plans.ts` | `/api/content-plans/*` | Editorial calendar, content plan CRUD, auto-generation |
| `content-review.ts` | `/api/content-review/*` | Article review workflow, AI section revision, copilot review |
| `driftsleder.ts` | `/api/driftsleder/*` | Operations manager AI chat with full system context |
| `experiments.ts` | `/api/experiments/*` | Marketing A/B experiments, results tracking |
| `hypothesis.ts` | `/api/hypothesis/*` | Dropout hypothesis engine, visitor analysis |
| `intelligence.ts` | `/api/intelligence/*` | AI recommendations, strategy proposals, performance insights |
| `kaptein.ts` | `/api/kaptein/*` | Main AI assistant with navigation-aware context, reminders |
| `marketing.ts` | `/api/marketing/*` | Marketing overview, knowledge base, research log |
| `marketing-ai.ts` | `/api/marketing-ai/*` | AI ad copy generation, targeting suggestions, ad performance analysis |
| `marketing-center.ts` | `/api/marketing-center/*` | Campaign builder, audience segments, audience sync |
| `media-seo.ts` | `/api/media/*`, `/api/seo/*` | Media library (upload/renditions), SEO management, redirects, structured data |
| `orders.ts` | `/api/orders/*`, `/api/customers/*` | Order CRUD, WooCommerce sync, customer management, fraud detection |
| `prediction.ts` | `/api/prediction/*` | ML model status, visitor clusters, conversion predictions |
| `reviews-pipeline.ts` | `/api/reviews/*` | Product reviews pipeline, helpful votes, video reviews |
| `shared.ts` | — | Shared middleware: `requireAdmin`, `loginLimiter` |
| `support.ts` | `/api/support/*` | Support ticket / exit-intent chat |
| `tracking.ts` | `/api/fb/*`, `/api/touchpoint` | Facebook CAPI event forwarding, touchpoint data ingestion, tracking config |

### 4.3 Storage Layer

```
server/storage.ts  — 2,780 lines
```

Implements the `IStorage` interface with Drizzle queries against PostgreSQL. All route handlers use `storage.*` methods — routes remain thin. The storage layer handles:

- Full CRUD for all 85 tables
- Complex aggregation queries (analytics dashboards, cohort analysis)
- Transactional operations (order creation + fraud check)
- Scheduled publish/unpublish of articles

### 4.4 Authentication

- Session-based via `express-session` + `connect-pg-simple`
- Admin login at `/api/admin/login` with rate-limiting (`loginLimiter`)
- Session check at `/api/admin/session` → returns `{ isAdmin, role }`
- Roles: `admin`, `superadmin`
- `requireAdmin` middleware on all admin-only routes
- Dual-layer admin exclusion from analytics: client-side `isAdminPath()` + server-side `req.session?.isAdmin`

---

## 5. Engine Modules

### 5.1 Anthropic AI Engine (`server/anthropic.ts` — 1,497 LOC)

**Model:** `claude-sonnet-4-20250514` (Claude Sonnet 4)

**3-Layer AI Memory System:**

1. **Style Guide (Layer 1):** 7 writing styles defined as constants — `scientific`, `personal`, `energetic`, `journalistic`, `storytelling`, `practical`, `conversational`. Each has tone instructions and opening-style guidance. All content is Norwegian (bokmål).

2. **Episodic Feedback Rules (Layer 2):** `ai_feedback_rules` table stores admin feedback rules (e.g., "never use the word 'fantastisk'", "always include CTA after second H2"). Rules are loaded and injected into every generation prompt.

3. **Performance Memory (Layer 3):** `pipeline_settings` stores aggregated performance data. The scheduler periodically computes which article styles, topics, and lengths produce the best conversion/engagement metrics and feeds this back into generation prompts.

**Capabilities:**
- `generateArticle()` — Full article generation with SEO metadata, image suggestions
- `generateArticleCTA()` — Custom CTA blocks for articles
- `generateTopicProposals()` — AI-suggested topics based on performance data
- `generateArticleOutline()` — Structured outline with H2/H3 hierarchy
- `generateFullArticleFromOutline()` — Outline → full article
- `copilotChat()` — Interactive AI assistant for content editing
- `reviseArticleSection()` — Targeted section revision
- `generateAdCopy()` — Facebook/Google ad copy generation
- `generateTargetingSuggestions()` — Audience targeting ideas
- `chatWithAdBuilder()` — Interactive ad creation assistant
- `analyzeAdPerformance()` — AI analysis of ad metrics
- `generateArticleRefresh()` — Update existing content for freshness
- `generatePerformanceInsights()` — Cross-system performance analysis
- `generateAdOptimization()` — Top/bottom ad comparison with recommendations
- `enhanceWithInternalLinks()` — Auto-link to related articles
- `enhanceWithExternalLinks()` — Authority external link suggestions

**Image Styles:** `livsstil`, `vitenskap`, `natur`, `mat`, `trening`

### 5.2 Prediction Engine (`server/prediction-engine.ts` — 599 LOC)

**TensorFlow.js Neural Network for Conversion Prediction**

14-dimensional feature vector per visitor:
```
total_pages, total_time_s, max_scroll_depth, avg_scroll_depth,
cta_click_count, exit_intent_count, form_interactions,
pages_before_checkout, content_depth, device_mobile,
traffic_source_paid, visit_count, time_of_day, funnel_depth
```

- Min-max normalization with persisted scalers
- Model architecture: Dense layers with sigmoid output
- Trained on historical visitor sessions → conversion outcome
- K-means clustering for visitor segmentation
- Clusters are named and described (e.g., "High-intent researchers", "Bouncing mobile visitors")
- Model versions tracked in `ml_model_versions` table
- Automatic retraining triggered by scheduler when data threshold is met

### 5.3 Dropout Analyzer (`server/dropout-analyzer.ts` — 608 LOC)

Analyzes visitors who did NOT convert to generate actionable hypotheses.

**Process:**
1. Builds a "converting profile" from successful conversions (avg pages, time, scroll depth, common pages)
2. For each dropout visitor, compares behavior against converting profile
3. Classifies dropout into hypothesis categories:
   - `pris_usikkerhet` — Reached checkout but left (price doubt)
   - `resultat_tvil` — Read ingredients but not reviews (results doubt)
   - `informasjon_mangel` — Low content depth, didn't explore
   - `checkout_friksjon` — Started checkout form but abandoned
   - `logistikk_bekymring` — Didn't view practical info pages
   - `generell_avhopp` — Default category
4. Stores in `dropout_profiles` with hypothesis, confidence score, and recommended treatment
5. Links to `hypothesis_performance` for loop-closing (did retargeting work?)

**Content Categories Mapped:**
- `ingredienser` → /virkestoffer, /teknologi, /maksimal-opptak
- `kundehistorier` → /historier
- `checkout` → /bestill
- `praktisk_info` → /support, /vilkar, /angrerett-retur, /faq, /levering

### 5.4 Fraud Engine (`server/fraud-engine.ts` — 209 LOC)

Scoring-based fraud detection for orders.

**Checks:**
- Customer blocked status (instant 100 score)
- Address hash matching against known fraud profiles
- Phone/email velocity (multiple orders in short period)
- VPN detection flag
- Order value anomalies

**Threshold:** Score ≥ 31 → order held for manual review.

Output: `FraudCheckResult { score, flags[], shouldHold, details{} }`

### 5.5 Image Pipeline (`server/image-pipeline.ts` — 278 LOC)

- Fetches images from **Pexels API** based on article topic/keywords
- Downloads, processes, and uploads to **Replit Object Storage**
- Stores metadata in `media_assets` table
- Generates multiple renditions (via `media_renditions`)
- Auto-assigns featured images to articles

### 5.6 SEO Scorer (`server/seo-scorer.ts` — 454 LOC)

Comprehensive on-page SEO scoring for articles.

**Scoring dimensions:**
- Title tag length and keyword presence
- Meta description quality
- Heading hierarchy (H2–H6 structure)
- Word count (target ranges)
- Internal/external link count
- Image alt text coverage
- Featured image presence
- Keyword density in content
- URL/slug optimization

Output: `ScoringResult { score: 0-100, details: ScoreDetail[] }`  
Each detail includes: `name, score, maxScore, status ('good'|'warning'|'bad'), suggestion?`

### 5.7 Traffic Classifier (`server/traffic-classifier.ts` — 107 LOC)

Classifies incoming traffic into 6 types:

| Type | Detection Method |
|------|-----------------|
| `paid` | UTM medium = cpc/ppc/paid, or UTM source = google_ads/facebook_ads |
| `ai_search` | Referrer matches 15 AI domains (ChatGPT, Claude, Perplexity, Gemini, Copilot, etc.) |
| `organic` | Referrer matches search engines (Google, Bing, Yahoo, DuckDuckGo, etc.) |
| `social` | Referrer matches social platforms (Facebook, Instagram, TikTok, LinkedIn, etc.) |
| `direct` | No referrer |
| `referral` | Everything else |

AI platform identification: ChatGPT, Perplexity, Claude, Gemini, Copilot, Meta AI, You.com, Brave Search, Mistral, DeepSeek, Poe, HuggingFace.

---

## 6. Ad Platform Integrations

### 6.1 Facebook Conversions API (`server/facebook.ts` — 373 LOC)

**API:** Graph API `v22.0`, Conversions API endpoint  
**Auth:** Pixel ID + Conversions API access token (env vars)

**Server-side events tracked:**
- `PageView` — Every public page load
- `ViewContent` — Product/content pages
- `InitiateCheckout` — Checkout page visit
- `AddPaymentInfo` — Payment form interaction
- `Subscribe` — Subscription created
- `Purchase` — Order completed
- `Lead` — Lead form submission

**Key features:**
- SHA-256 hashing of all PII (email, phone, name, city, zip) per Meta spec
- Exponential backoff retry (2 attempts, 500ms base)
- Event deduplication via `event_id` (shared between client pixel and server CAPI)
- Full event logging to `fb_event_log` table with parameter coverage tracking
- UTM passthrough on Purchase events
- Default country: `no` (Norway)
- Default content: `royal-tan-betakaroten`, category `kosttilskudd`

**Client-side deduplication:**  
`client/src/lib/fbTracking.ts` fires the Meta Pixel (`window.fbq`) with the same `eventID` that the server CAPI sends, enabling Meta to deduplicate.

### 6.2 Google Ads (`server/google-ads.ts` — 1,280 LOC)

**API:** Google Ads API `v23`, GAQL (Google Ads Query Language)  
**Auth:** OAuth2 refresh token flow, credentials from DB (`ad_platform_connections`) or env vars

**Data fetching (GAQL queries):**
- `fetchGoogleCampaigns()` — Campaign-level metrics by date
- `fetchGoogleAdGroups()` — Ad group breakdown
- `fetchGoogleAds()` — Individual ad performance (RSA + ETA support)
- `fetchGoogleSearchTerms()` — Search term report (limit 10k)
- `fetchGoogleKeywords()` — Keyword view with quality scores
- `testGoogleAdsConnection()` — Validate credentials

**Conversion upload:**
- Server-side offline conversion upload via Google Ads API
- Enhanced conversions with hashed PII (email, phone)

**Monetary conversion:**
- `microsToKroner()` — Micros → integer NOK (hele kroner)
- `microsToKronerDecimal()` — Micros → 2-decimal NOK

**Features:**
- Automatic OAuth2 token refresh with in-memory cache
- Token expiry tracking in `ad_platform_connections` table
- Retry with exponential backoff (3 retries for 429/500/503)
- Customer ID normalization (strip dashes)

### 6.3 Client-side Google Ads Tracking (`client/src/lib/gadsTracking.ts`)

- Google Ads tag: `AW-798362272`
- GA4 property: `G-D0N8CSE2CC`
- Events: `conversion`, `begin_checkout`, `view_item`, `add_payment_info`, `generate_lead`, `scroll`, `cta_click`
- Enhanced Conversions: `gadsSetUserData()` sets user_data for matching
- Conversion label fetched dynamically from `/api/config/tracking`

---

## 7. Client-Side Analytics Architecture

### 7.1 useAnalytics Hook (`client/src/hooks/useAnalytics.ts`)

Main analytics hook composing three sub-hooks:

1. **`usePageTracking()`** — Fires on every route change:
   - Sends pageview to `/api/analytics/pageview` with visitor ID, session ID, UTM params, device, browser
   - Sends funnel event to `/api/analytics/funnel` (maps pages to funnel steps)
   - Fires FB PageView (server CAPI + client pixel with shared event ID)
   - Fires Google Ads `view_item` on product pages
   - Tracks page duration via `sendBeacon` on navigation/unload
   - Ad blocker detection on first session
   - Creates new session if none exists (server returns `sessionId`)

2. **`useFunnelTracking()`** — Manual funnel step tracking

3. **`useConversionTracking()`** — Conversion events: `cta_click`, `order_started`, `order_completed`, `subscription`

**Funnel steps:** `landing` → `product_view` → `checkout_start` → `purchase`

**Admin exclusion:** `isAdminPath()` checks `window.location.pathname.startsWith("/admin")` — skips all tracking for admin pages.

### 7.2 useEnhancedTracking Hook (`client/src/hooks/useEnhancedTracking.ts`)

Collects rich behavioral data per page visit:

| Signal | Method |
|--------|--------|
| Scroll depth (max + avg) | Throttled scroll listener (200ms) |
| Time on page | `Date.now()` delta |
| CTA clicks | Manual `trackCTAClick()` + global `trackCTA()` |
| Form interactions | Manual `trackFormInteraction()` |
| Exit intent | `mouseleave` when `clientY <= 5` |
| Bounce detection | `timeOnPage < 10s && scrollDepth < 25%` |

Data sent to `/api/touchpoint` via `sendBeacon` on page change or `beforeunload`/`visibilitychange`.

Also triggers `gadsTrackEngagement()` for Google Ads if engagement thresholds met (>10s or >25% scroll).

---

## 8. Scheduler System

### 8.1 Architecture (`server/scheduler/index.ts`)

Two execution tiers:

| Tier | Interval | Tasks |
|------|----------|-------|
| **Quick tasks** | Every 5 minutes | Publish/unpublish scheduled articles, abandoned cart detection, ad sync, dropout analysis, audience sync, customer match polling, hypothesis loop-closing, model retraining |
| **Full pipeline** | Every 180 minutes | Auto content pipeline, content plan generation, content refresh, performance memory update, rank tracking, auto-tuning, weekly ad optimization, marketing AI jobs, subscription sync, stuck item recovery |

### 8.2 Sub-Modules

**`content-jobs.ts`** — Content automation:
- `processAutoPipeline()` — AI article generation pipeline
- `processContentPlanAutoGeneration()` — Auto-generate content plans
- `processContentRefresh()` — Refresh stale articles
- `processPerformanceMemory()` — Update AI memory with performance data
- `processSchedule()` — Execute scheduled content actions
- `recoverStuckItems()` — Reset stuck pipeline items

**`analytics-jobs.ts`** — Analytics automation:
- `processRankTracking()` — Track keyword position changes
- `processAutoTuning()` — Auto-tune content based on performance

**`marketing-jobs.ts`** — Marketing automation:
- `processAdSync()` — Sync ad platform data (Google Ads)
- `processWeeklyAdOptimization()` — AI-generated ad optimization reports
- `processMarketingAiScheduledJobs()` — Scheduled marketing AI tasks

**`ecommerce-jobs.ts`** — E-commerce automation:
- `processAbandonedCartsJob()` — Detect and flag abandoned carts
- `processDropoutAnalysis()` — Run dropout analyzer on recent visitors
- `processAutomatedAudienceSync()` — Sync audience segments to ad platforms
- `processCustomerMatchJobPolling()` — Poll Google Customer Match status
- `processHypothesisLoopClosing()` — Close hypothesis → conversion loops
- `processModelRetraining()` — Retrain ML prediction model
- `processSubscriptionSync()` — Sync subscription statuses

---

## 9. Admin Panel (MatrixCORE)

### 9.1 Structure

Entry point: `client/src/pages/admin/index.tsx`

**Navigation groups and tabs:**

| Group | Tabs |
|-------|------|
| **DAGLIG** (Daily) | Dashboard, Ordre (Orders), Innhold (Content), Produksjon (Production) |
| **VEKST** (Growth) | Markedsføring (Marketing), Kampanjer (Campaigns), Nyhetsbrev (Newsletter) |
| **INNSIKT** (Insight) | Ytelse (Performance), Analyse (Analytics), Anmeldelser (Reviews) |
| **SYSTEM** | Drift (Operations), Innstillinger (Settings) |

**Sub-sections** (accessible via tab navigation or KapteinChat):

| Parent Tab | Sub-sections |
|------------|-------------|
| Ordre | Kunder (Customers), Svindel (Fraud), UTM/Attribution |
| Kampanjer | Kampanjebygger (Campaign Builder), Senter (Marketing Center), A/B Testing, Målgrupper (Audiences) |
| Ytelse | Content Analytics, Budget |
| Analyse | Besøkere (Visitors), Sporing (Tracking) |

### 9.2 Admin Components (45 files in `client/src/components/admin/`)

Key components:
- `DashboardTab.tsx` — KPI grid, charts, quick actions
- `OrdreTab.tsx` / `OrdersTab.tsx` — Order management, WooCommerce sync status
- `InnholdTab.tsx` — Article list, bulk operations, calendar view
- `ContentWorkspace.tsx` — AI content pipeline (Produksjon)
- `MarketingTab.tsx` — Marketing overview dashboard
- `KampanjerTab.tsx` — Campaign management, ad builder
- `AdsManagerTab.tsx` — Google Ads campaign viewer
- `AnalyseTab.tsx` — Analytics dashboard with visitor data
- `AdvancedAnalyticsTab.tsx` — Deep analytics (cohorts, funnels)
- `TrackingTab.tsx` — Facebook/Google tracking event viewer
- `FraudTab.tsx` — Fraud detection dashboard
- `CustomersTab.tsx` — Customer management
- `VisitorsTab.tsx` — Individual visitor journey viewer
- `ContentReviewPage.tsx` — AI-assisted article review
- `ABTestingTab.tsx` — A/B test management
- `AudiencesTab.tsx` — Audience segment builder and sync
- `KapteinChat.tsx` — Floating AI assistant (context-aware)
- `DriftslederChat.tsx` — Operations manager AI
- `WooCommerceTab.tsx` — WooCommerce integration status
- `InnstillingerTab.tsx` — System settings

### 9.3 Design System (Admin)

**Strict rules:**
- Stone palette (stone-100 background, stone-200 borders, stone-500/700 text)
- No `rounded-xl`, `rounded-lg`, or `rounded-2xl` — use `rounded-md` or `rounded`
- No box shadows on cards
- No blue accents — gold `#D4AF37` for active/accent states
- Flat KPI grid: `gap-px bg-stone-200` with white cells
- Badges without `rounded-full`
- Sidebar: dark `#1C1C1C` background with gold active state + left border

### 9.4 KapteinChat AI Assistant

Floating chat component on all admin pages. Features:
- Navigation-aware context (knows which tab/section user is viewing)
- Can navigate user to any admin tab via `onNavigate` callback
- Persistent conversation via `ai_conversations` table
- Reminders system via `ai_reminders` table
- Full system context injection (orders, articles, analytics, marketing data)

---

## 10. Public Site

### 10.1 Pages

| Path | Page | Purpose |
|------|------|---------|
| `/` | `home.tsx` | Landing page — hero, benefits, CTA |
| `/bestill` | `bestill.tsx` | Checkout / order form |
| `/takk` | — | Thank you / confirmation |
| `/teknologi` | — | Technology explanation |
| `/virkestoffer` | — | Active ingredients |
| `/ingredienser` | — | Ingredients detail |
| `/fordeler` | — | Benefits |
| `/slik-fungerer-det` | `slik-fungerer-det.tsx` | How it works |
| `/maksimal-opptak` | `maksimal-opptak.tsx` | Maximum absorption |
| `/historier` | `historier.tsx` | Customer stories |
| `/blogg` | `blogg.tsx` | Blog listing |
| `/artikkel/:slug` | `artikkel.tsx` | Individual article |
| `/angrerett-retur` | `angrerett-retur.tsx` | Return policy |
| `/integritetspolicy` | `integritetspolicy.tsx` | Privacy policy |

### 10.2 Design System (Public)

- Background: `#1C1C1C` (dark)
- Gold accent: `#D4AF37`
- Fonts: DM Sans (body), Playfair Display (headings)
- Product: "Royal Tan Betakaroten+" — single-product subscription
- Price: 228 NOK/month (hele kroner)
- Language: Norwegian (bokmål)

---

## 11. External Integrations

| Integration | Protocol | Purpose |
|------------|----------|---------|
| **WooCommerce** | Webhook (incoming) | Order sync, subscription sync |
| **Facebook CAPI** | REST (outgoing) | Server-side conversion events |
| **Facebook Pixel** | Client JS | Browser-side event tracking (dedup with CAPI) |
| **Google Ads API v23** | REST + OAuth2 | Campaign data fetch, offline conversion upload |
| **Google Ads Tag** | Client JS (`gtag`) | Browser-side conversion + engagement tracking |
| **GA4** | Client JS (`gtag`) | Page view, scroll, CTA click events |
| **Anthropic Claude** | REST (SDK) | Content generation, AI assistant, ad copy |
| **Pexels** | REST | Stock image sourcing for articles |
| **Replit Object Storage** | SDK | Image/media file storage |

---

## 12. Data Flow Diagrams

### 12.1 Order Flow

```
Visitor fills checkout → POST /api/orders
  → runFraudCheck() → score < 31? → Create order in DB
                                    → sendAndLogFacebookEvent('Purchase')
                                    → trackGoogleAdsConversion()
                                    → WooCommerce webhook (if configured)
                     → score ≥ 31? → Hold order, flag for review
```

### 12.2 Content Generation Flow

```
Admin triggers generation (or scheduler auto-pipeline)
  → Load AI memory (style guide + feedback rules + performance data)
  → generateArticle() via Anthropic Claude
  → calculateSEOScore() on generated content
  → fetchAndAssignImage() via Pexels pipeline
  → Store article with status 'draft' or 'review'
  → Admin reviews in ContentReviewPage
  → copilotChat() / reviseArticleSection() for revisions
  → Publish (immediate or scheduled)
```

### 12.3 Analytics Ingestion Flow

```
Page load → usePageTracking()
  ├─ POST /api/analytics/pageview → page_views table + session creation
  ├─ POST /api/analytics/funnel → funnel_events table
  ├─ fbTrackPageView() → POST /api/fb/track → Facebook CAPI
  └─ gtag('event', 'page_view') → Google Ads/GA4

Page interaction → useEnhancedTracking()
  └─ On page exit: POST /api/touchpoint → touchpoints table
     (scroll depth, time, CTA clicks, exit intent, bounce flag)

Duration tracking → sendBeacon /api/analytics/duration
  └─ Updates session duration data
```

### 12.4 ML Prediction Flow

```
Scheduler triggers processModelRetraining()
  → Extract features from page_views + touchpoints + sessions
  → Build 14-dim feature vectors for each visitor
  → Label: did visitor have a matching order?
  → Train TensorFlow neural net (Dense layers, sigmoid output)
  → Run k-means clustering on feature vectors
  → Name and describe each cluster
  → Store model version in ml_model_versions
  → Store cluster results in visitor_clusters

Real-time: GET /api/prediction/score?visitorId=X
  → Load latest model → predict conversion probability
```

---

## 13. Environment Variables

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | PostgreSQL connection string |
| `ANTHROPIC_API_KEY` | Claude API key |
| `FB_PIXEL_ID` | Facebook Pixel ID |
| `FB_CONVERSIONS_API_TOKEN` | Facebook CAPI access token |
| `GOOGLE_ADS_CLIENT_ID` | Google Ads OAuth2 client ID |
| `GOOGLE_ADS_CLIENT_SECRET` | Google Ads OAuth2 client secret |
| `GOOGLE_ADS_DEVELOPER_TOKEN` | Google Ads developer token |
| `GOOGLE_ADS_REFRESH_TOKEN` | Google Ads OAuth2 refresh token |
| `GOOGLE_ADS_CUSTOMER_ID` | Google Ads customer ID |
| `PEXELS_API_KEY` | Pexels API key for image sourcing |
| `PUBLIC_OBJECT_SEARCH_PATHS` | Replit Object Storage paths |
| `SESSION_SECRET` | Express session secret |

---

## 14. File Structure Summary

```
├── client/
│   ├── src/
│   │   ├── pages/
│   │   │   ├── admin/          # Admin panel entry + ArticleStudio + login
│   │   │   ├── home.tsx        # Landing page
│   │   │   ├── bestill.tsx     # Checkout
│   │   │   ├── blogg.tsx       # Blog listing
│   │   │   ├── artikkel.tsx    # Article view
│   │   │   └── ...             # 15+ public pages
│   │   ├── components/
│   │   │   ├── admin/          # 45 admin tab components
│   │   │   └── ...             # Shared UI components
│   │   ├── hooks/
│   │   │   ├── useAnalytics.ts
│   │   │   ├── useEnhancedTracking.ts
│   │   │   └── useUtmCapture.ts
│   │   ├── lib/
│   │   │   ├── fbTracking.ts
│   │   │   ├── gadsTracking.ts
│   │   │   ├── visitor.ts
│   │   │   └── queryClient.ts
│   │   └── App.tsx
│   └── index.html
├── server/
│   ├── routes.ts               # Route registration entry point
│   ├── routes/                  # 25 route modules
│   ├── storage.ts              # IStorage implementation (2,780 LOC)
│   ├── db.ts                   # PostgreSQL pool + Drizzle instance
│   ├── auth.ts                 # Session auth, admin login
│   ├── anthropic.ts            # Claude AI engine (1,497 LOC)
│   ├── prediction-engine.ts    # TensorFlow ML (599 LOC)
│   ├── dropout-analyzer.ts     # Visitor dropout analysis (608 LOC)
│   ├── fraud-engine.ts         # Fraud scoring (209 LOC)
│   ├── facebook.ts             # Facebook CAPI (373 LOC)
│   ├── google-ads.ts           # Google Ads API v23 (1,280 LOC)
│   ├── image-pipeline.ts       # Pexels image pipeline (278 LOC)
│   ├── seo-scorer.ts           # SEO scoring engine (454 LOC)
│   ├── traffic-classifier.ts   # Traffic source classification (107 LOC)
│   ├── scheduler/
│   │   ├── index.ts            # Scheduler orchestrator
│   │   ├── content-jobs.ts     # Content automation jobs
│   │   ├── analytics-jobs.ts   # Analytics automation
│   │   ├── marketing-jobs.ts   # Marketing automation
│   │   └── ecommerce-jobs.ts   # E-commerce automation
│   └── woo-webhook.ts          # WooCommerce webhook handler
├── shared/
│   └── schema.ts               # Drizzle schema, 85 tables (2,406 LOC)
└── docs/
    └── matrixcore-package/      # Documentation package
```

---

## 15. Key Design Decisions

1. **Single-product focus:** The entire system is optimized for one subscription product (Royal Tan Betakaroten+, 228 NOK/month). No cart, no multi-product catalog.

2. **Hele kroner (integer NOK):** All monetary values stored as integers — no floating point, no øre. Simplifies accounting and prevents rounding errors.

3. **Server-side tracking priority:** Facebook CAPI and Google Ads conversions are sent server-side first, with client-side pixels as deduplication partners (not primary).

4. **AI memory persistence:** Claude doesn't just generate — it learns. Feedback rules accumulate over time, and performance data feeds back into generation prompts, creating a continuous improvement loop.

5. **Dropout hypothesis engine:** Instead of generic retargeting, the system classifies WHY each visitor left and suggests specific treatments (e.g., "show price justification content" vs. "show customer reviews").

6. **Dual admin exclusion:** Analytics are excluded for admin users on both client (path check) and server (session check) to prevent data pollution.

7. **Norwegian-first:** All admin UI labels, content generation, and customer-facing text is in Norwegian (bokmål). The system is NOT internationalized — it's purpose-built for the Norwegian market.

8. **Flat admin design:** The admin panel deliberately avoids rounded corners, shadows, and decorative elements. The stone palette keeps focus on data density and reduces visual noise.
