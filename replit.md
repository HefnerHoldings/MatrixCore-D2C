# Betakaroten.plus — Royal Tan Command Center

## Overview

Royal Tan (betakaroten.plus) is a Norwegian luxury e-commerce platform selling the "Royal Tan" beta-carotene supplement via subscription. It consists of four surfaces:

1. **Public Website** (`/`) — Conversion-focused product pages with dark/gold luxury aesthetic
2. **MatrixCORE Admin** (`/admin`) — Full business operations dashboard
3. **Vita Pura Ads Portal** (`/partner`) — External ad partner portal with Vita Pura branding
4. **Mobile Portal** (`/app/`) — Simplified admin interface

The platform integrates AI-driven content production, multi-platform ad tracking, customer intelligence, fraud detection, and a voice-enabled AI assistant (Orb).

## User Preferences
- Preferred communication style: Simple, everyday language (Norwegian)

## System Architecture

### Frontend
- **Framework**: React 19 with TypeScript, Vite 7
- **Styling**: Tailwind CSS v4 with shadcn/ui (Radix-based). Public pages use dark/gold luxury theme. Admin uses white/stone palette with strict design rules (no rounded-xl/lg/2xl/full, no shadows, stone palette only, no blue accents).
- **State Management**: TanStack React Query
- **Routing**: wouter
- **Rich Text**: Tiptap with 15+ extensions
- **Charts**: Recharts
- **Animations**: Framer Motion
- **Drag & Drop**: @dnd-kit
- **Video**: Remotion

### Backend
- **Runtime**: Node.js with Express, TypeScript (tsx runner)
- **AI**: Anthropic Claude (content/ads), OpenAI GPT-4o (Orb assistant, analysis)
- **ML**: TensorFlow.js (conversion prediction), ml-kmeans (visitor clustering)
- **Routes**: 46 modular route files in `server/routes/`
- **Services**: 9 business logic services in `server/services/`
- **Engines**: 4 engine files in `server/engines/` (analysis, playbook, strategy, orchestrator)
- **Scheduler**: 5 job modules in `server/scheduler/` (content, analytics, ecommerce, marketing)

### Data Storage
- **ORM**: Drizzle ORM with PostgreSQL
- **Schema**: 6 domain files in `shared/schema/` — core, orders, content, marketing, system, intelligence
- **TypeScript aliases**: `@/` → `client/src/`, `@shared/` → `shared/`

### Scripts
```bash
npm run dev          # Development server (tsx server/index.ts)
npm run build        # Production build
npm run start        # Production (node dist/index.cjs)
npm run db:push      # Sync Drizzle schema to PostgreSQL
npm run check        # TypeScript typecheck
```

## Core Features

### E-Commerce
- Single-product subscription model (Royal Tan supplement)
- Order creation → fraud engine scoring → WooCommerce sync → conversion signals
- Customer Lifetime Value (CLV) and RFM analysis (Recency, Frequency, Monetary)
- Fraud detection engine with automatic conversion signal blocking
- WooCommerce REST API integration for fulfillment
- Abandoned cart recovery via SMS (Twilio)
- Norwegian phone/address lookup (InTouch, NROP)

### Tracking & Attribution (Dual-Layer)
- **Visitor ID**: Fingerprint-based `rt_visitor_id` (localStorage) + session-based `rt_session_id`
- **Facebook**: Meta Pixel (`1455176852611917`) + Conversions API v22.0 with event deduplication
  - Events: PageView, ViewContent, InitiateCheckout, AddPaymentInfo, Purchase, Subscribe, Lead
  - SHA-256 hashed PII for Event Match Quality
  - Ad-blocker detection → server-side only fallback
- **Google Ads**: gtag (`AW-798362272`) + GA4 (`G-D0N8CSE2CC`) + Enhanced Conversions API v23
  - Events: view_item, begin_checkout, add_payment_info, conversion, generate_lead
  - Dynamic conversion label from `/api/config/tracking`
- **Internal**: GeoIP enrichment, device detection, VPN detection, traffic classification (paid/organic/social/direct/ai_search/referral), first-touch + last-touch attribution
- **Partner tracking**: Impression pixel (`/api/t/px/:variantId`) + click redirect (`/api/t/c/:clickId`) with UTM hydration
- **Fraud protection**: Conversion events auto-blocked for `fraud_held` orders

### AI Systems
- **Orb AI Assistant** (GPT-4o): Admin copilot with 18+ tools, voice support (WebSocket/WebRTC), memory system, proactive notifications, UI highlighting
- **Content Production** (Claude): Norwegian SEO articles, GEO-optimized (Answer-First), auto-widgets, strategic CTAs, SEO+LLM dual scoring
- **Kreativt Verksted** (Claude): 5-step ad production wizard — Brief → Vinkler → Innhold → Produksjon → Review. AI never generates the product; real photos composited on AI scenes. Now uses Creative Intelligence engine pipeline.
- **Creative Intelligence Engines** (`server/engines/`): Structured AI pipeline with 5 engines + orchestrator:
  - **Model Router** (`model-router.ts`): Routes AI calls to reasoning (large) or fast (cheap) models
  - **Angle Engine** (`angle-engine.ts`): Generates strategic angles with hook classification, trigger mapping, scoring
  - **Copy Engine** (`copy-engine.ts`): Platform-specific text with character limits (Meta, VG, Google, TikTok, Snapchat)
  - **Visual Engine** (`visual-engine.ts`): Hero asset selection, scene plans, layout plans, enforces `product_top` rule
  - **Compliance Engine** (`compliance-engine.ts`): EFSA claims check, platform policy check, safe rewrites
  - **Critic Engine** (`critic-engine.ts`): Hook strength, genericity, clarity, funnel fit scoring
  - **Orchestrator** (`orchestrator.ts`): Runs full pipeline and builds Creative DNA tags per variant
  - **Routes**: `/api/admin/creative-intelligence/*` (angles, copy, visual, compliance, critic, rewrite, compress, pipeline)
- **Ads Analysis** (GPT-4o-mini): Campaign/variant scoring 0-100, Norwegian recommendations, 15-min cache
- **Rapportverkstedet** (Claude): Natural language → visual reports via 10 specialized tools, SSE streaming
- **Prediction Engine** (TensorFlow.js + K-Means): Real-time conversion probability, visitor clustering (14 features), optimal treatment selection

### Admin Panel (MatrixCORE)
- **Dashboard**: Customizable drag-and-drop widget grid with persistence
- **Salg**: Orders, customers, UTM attribution, fraud review
- **Artikler**: Article library, content calendar, SEO tools, page management
- **Autopilot**: Content pipeline, queue management, keyword research, settings
- **Markedsføring**: Campaign manager, Creative Studio, A/B testing, audiences, newsletter, Creative Intelligence (analysis/playbook learning loop)
- **Kreativ Intelligens**: Product Profiles, Brandbook, Creative DNA, Playbook, Strategy Briefs — AI brain layer with model router and orchestrator (`server/engines/`)
- **Ads Partners**: Partner dashboard, campaign management, URL builder, tracking reports, AI analysis
- **Analyse**: Traffic analytics, content performance, visitor profiles, tracking health, reviews, AI report builder
- **System**: Operations, settings, portal user management

### Ads Partners System
- Admin side: Partner management, campaign hierarchy (Campaign → AdSet → Variant), URL builder, reports + AI analysis
- Partner portal (`/partner`): Vita Pura branding, dark `#0C0C0C` bg, gold accents, sidebar nav, 6 sections
- Access control: read vs write per campaign via `campaignAccess` JSONB field
- Tracking: 1x1 pixel (impressions), 302 redirect (clicks), UTM attribution back to variant

### Content Pipeline (Autopilot)
- Automated: Settings → Keyword Research (DataForSEO) → Monthly Plan → Article Generation (Claude) → Review Email (Resend) → Review Page → Publication → SEO Scoring → Internal Linking → Sitemap → IndexNow
- AI Memory System for continuous learning from feedback

### Real-Time
- WebSocket server broadcasting: `order:new`, `visitor:new`, `content:published`, `fraud:alert`, `orb:notification`
- Orb voice: OpenAI Realtime API via WebSocket/WebRTC with VAD

## Database Schema

### Key Tables
| Schema File | Tables |
|---|---|
| `core.ts` | users, sessions, page_views, conversions, funnel_events, keyword_suggestions, ga4_daily_cache |
| `orders.ts` | orders, customers, visitor_profiles, abandoned_carts |
| `content.ts` | articles, categories, content_plans, content_plan_items |
| `marketing.ts` | ad_campaigns, ad_sets, ad_creatives, ad_creative_variants, creative_projects, creative_assets |
| `system.ts` | partners, product_reviews, video_reviews, fb_event_logs, audit_logs |

### Schema Conventions
- All monetary values: integers in NOK (whole kroner). `formatCurrency` does NOT divide by 100. DB column is `orderValue`.
- Insert schemas: `createInsertSchema` from `drizzle-zod` with `.omit` for auto-generated fields
- Array columns: `text().array()` method syntax (not `array(text())`)

## External Dependencies

### Third-Party Services
| Service | Env Variables | Purpose |
|---|---|---|
| PostgreSQL | `DATABASE_URL` | Primary database |
| Anthropic Claude | `ANTHROPIC_API_KEY` | Content generation, ad copy |
| OpenAI GPT-4o | `OPENAI_API_KEY` | Orb AI, ads analysis, prediction |
| WooCommerce | `WOOCOMMERCE_URL`, `WOOCOMMERCE_CONSUMER_KEY`, `WOOCOMMERCE_CONSUMER_SECRET`, `WOOCOMMERCE_PRODUCT_ID` | Order fulfillment |
| Facebook CAPI | `FB_PIXEL_ID`, `FB_CONVERSIONS_API_TOKEN` | Conversion tracking |
| Google Ads API | `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_DEVELOPER_TOKEN`, `GOOGLE_ADS_REFRESH_TOKEN`, `GOOGLE_ADS_CUSTOMER_ID` | Enhanced Conversions, performance data |
| Google Analytics 4 | `GA4_PROPERTY_ID` | Traffic analytics |
| Google Search Console | `GOOGLE_CREDENTIALS`, `GSC_PROPERTY_URL` | SEO ranking |
| DataForSEO | `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` | Keyword research |
| Resend | Replit Connector | Transactional email |
| Twilio | Replit Connector | SMS (abandoned cart) |
| Brave Search | `BRAVE_SEARCH_API_KEY` | Web search for Orb |
| Pexels | `PEXELS_API_KEY` | Stock images (fallback) |
| Object Storage | `PUBLIC_OBJECT_SEARCH_PATHS`, `PRIVATE_OBJECT_DIR` | Media assets |

### Key NPM Packages
- **UI**: `@radix-ui/*`, `lucide-react`, `recharts`, `react-filerobot-image-editor`, `framer-motion`, `@dnd-kit/*`, `cmdk`
- **Editor**: `@tiptap/*` (15+ extensions)
- **Database**: `drizzle-orm`, `drizzle-zod`, `pg`, `connect-pg-simple`
- **Image/Video**: `sharp`, `remotion`, `@remotion/renderer`, `fluent-ffmpeg`
- **AI/ML**: `@anthropic-ai/sdk`, `openai`, `@tensorflow/tfjs`, `ml-kmeans`
- **Security**: `bcryptjs`, `express-rate-limit`, `dompurify`
- **PDF**: `pdfkit`
- **Scraping**: `puppeteer`
- **Geo/Device**: `geoip-lite`, `ua-parser-js`
- **Upload**: `@uppy/core`, `@uppy/aws-s3`, `multer`
- **Export**: `archiver`, `xlsx`

## Important Conventions

1. **Revenue rule**: Count ALL orders except `cancelled`, `refunded`, `fraud_held`, `failed`, `woo_failed`, `woo_failed_permanent`. CLV = totalRevenue.
2. **Currency**: Always NOK, whole kroner. `formatCurrency` must NOT divide by 100.
3. **Logger signature**: `logger.warn/info/error(tag, message, context?)` — THREE separate arguments.
4. **Product images**: AI NEVER generates the product. Real product photos overlaid on AI-generated scenes.
5. **Admin design**: No `rounded-xl/lg/2xl/full`, no shadows, stone palette only, no blue accents, flat KPI cards, light bg (stone-100). Dark `#1C1C1C` only for Orb and notifications.
6. **Partner portal**: Vita Pura branding (NOT Royal Tan). Dark `#0C0C0C` bg with gold accents.
7. **Royal Tan brand**: `#1C1C1C`/`#0C0C0C` bg, gold `#D4AF37`/`#E5C76B`/`#C9A432`, Playfair Display serif.
8. **EFSA compliance**: Ad generation follows European Food Safety Authority rules (no illegal health claims).
9. **Language**: All user-facing content in Norwegian (Bokmål).
10. **TypeScript aliases**: `@/` = `client/src/`, `@shared/` = `shared/`.

## Documentation

| File | Content |
|---|---|
| `SYSTEM_ARCHITECTURE.md` | Complete system architecture: project structure, all DB tables with columns, full API endpoint reference, tracking data flows, AI systems, scheduler, integrations, security |
| `CONTENT_SYSTEM.md` | AI content production pipeline, review workflow, memory system |
| `ECOMMERCE_SPEC.md` | E-commerce analytics, fraud detection, WooCommerce integration, tracking specification |
| `README.md` | Project overview, quick start, tech stack, conventions |

## Background Jobs (Scheduler)

| Frequency | Jobs |
|---|---|
| Every 5 min | Article publishing, abandoned cart, ad sync, fraud analysis |
| Every 3 hours | AI content generation, SEO rank tracking, GA4/GSC sync, model retraining |
| 3x daily (07/12/19) | Google Ads performance sync |
| Daily | WooCommerce order sync, RFM update, AI citation monitoring |

Managed by `server/scheduler/index.ts` with 5 sub-modules: `analytics-jobs.ts`, `content-generation.ts`, `content-pipeline.ts`, `ecommerce-jobs.ts`, `marketing-jobs.ts`.

## Key File Reference

### Tracking & Analytics
- `client/src/lib/visitor.ts` — Visitor ID, fingerprinting, UTM capture
- `client/src/lib/fbTracking.ts` — Facebook Pixel + CAPI client
- `client/src/lib/gadsTracking.ts` — Google Ads + GA4 + Enhanced Conversions
- `client/src/hooks/useAnalytics.ts` — Page view, conversion, funnel hooks
- `server/routes/tracking.ts` — All tracking endpoints
- `server/routes/ad-tracking.ts` — Partner pixel + click redirect
- `server/facebook.ts` — Meta CAPI integration
- `server/google-ads.ts` — Google Ads API
- `server/traffic-classifier.ts` — Traffic classification

### Admin Panel
- `client/src/pages/admin/index.tsx` — Admin frame, navigation, SECTION_SUB_ITEMS
- `client/src/components/admin/DashboardTab.tsx` — Main dashboard
- `client/src/components/admin/MarkedsforingSeksjon.tsx` — Marketing section
- `client/src/components/admin/AdsPartnersSeksjon.tsx` — Ads Partners
- `client/src/components/admin/KreativtVerkstedTab.tsx` — Creative Studio

### AI
- `server/routes/orb.ts` — Orb AI chat endpoint
- `server/orb-tools.ts` — Orb tools (18+)
- `server/orb-memory.ts` — AI memory
- `server/anthropic/article-generation.ts` — Article generation
- `server/anthropic/ad-generation.ts` — Ad generation
- `server/prediction-engine.ts` — ML prediction engine
- `server/routes/reports.ts` — Report builder (Rapportverkstedet)

### E-Commerce
- `server/routes/orders.ts` — Order processing
- `server/woocommerce.ts` — WooCommerce API
- `server/fraud-engine.ts` — Fraud detection
- `server/rfm-engine.ts` — RFM analysis
- `server/customer-intelligence.ts` — Customer intelligence

### Content
- `server/routes/content-articles.ts` — Article CRUD
- `server/anthropic/article-generation.ts` — AI article generation
- `server/scheduler/content-pipeline.ts` — Autopilot pipeline
- `server/seo-audit.ts` — SEO audit engine
