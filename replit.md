# Betakaroten.plus - Royal Tan Landing Page

## Overview

This is a high-converting e-commerce landing page for Royal Tan, a premium beta-carotene dietary supplement sold in Norway. The application is built as a single-product funnel with a luxury dark/gold aesthetic, targeting the Norwegian market. The site promotes a subscription-based supplement that supports skin health and natural skin tone, with careful attention to regulatory compliance for health claims.

**NEW: AI Content Management System** - The site now includes a secure admin panel with Anthropic Claude integration for automated Norwegian article generation to drive organic traffic through SEO-optimized content.

## User Preferences

Preferred communication style: Simple, everyday language.

## Recent Changes

- **2026-02-15**: UTM attribution fix: fbclid → facebook/paid and gclid → google/cpc auto-detection in frontend (useUtmCapture.ts) and backend (order create route). Backfilled existing DB orders.
- **2026-02-15**: Funnel tracking fix: getFunnelStats counts 'purchase' events, optimized with GROUP BY. Added 3 new form events (form_phone_entered, form_details_shown, form_submitted) in OrderSection.tsx.
- **2026-02-15**: Duration tracking: sendBeacon-based page duration tracking on route change + beforeunload. New /api/analytics/duration endpoint with updatePageViewDuration storage method.
- **2026-02-15**: Auto newsletter signup: Orders automatically subscribe customer email to newsletter (source: 'ordre'). Handles duplicates and re-subscribes unsubscribed users.
- **2026-02-15**: Dashboard funnel: Updated FunnelVisual to 7 steps (landing → product → checkout page → phone entered → form shown → form submitted → purchase).
- **2026-02-15**: Admin pagination: Reusable PaginationControls component (20 items/page) added to OrdersTab, CustomersTab, FraudTab, WooCommerceTab, TrackingTab.
- **2026-02-15**: TrackingTab improvements: UTM parameter legend, clickable expandable rows with full detail view (all UTM fields, device, conversion status).
- **2026-02-15**: Customer conversion details: "Konvertering" column in CustomersTab showing green/gray badge with revenue.
- **2026-02-15**: AI Generator ↔ Keywords: Saved keywords shown as clickable chips grouped by status (lagret/brukt) in AI Generator tab.
- **2026-02-15**: Security audit: Removed hardcoded passwords from auth.ts/woocommerce.ts, moved to env vars. FB access_token moved from URL param to Authorization header. All dangerouslySetInnerHTML wrapped with DOMPurify sanitizeHtml(). Added 8 security headers (HSTS, CSP, Referrer-Policy, etc). Input validation with clampInt() on all query params (days/limit capped). UUID validation for route params.
- **2026-02-15**: Database optimization: Added 4 missing indexes (sessions.visitor_id, conversions.created_at, funnel_events.visitor_id/created_at). Added daily data retention cleanup (90 days) for page_views, fb_event_log, touchpoints, sessions. Graceful shutdown for all setInterval timers (SIGTERM/SIGINT).
- **2026-02-15**: Security hardening: Rate limiting on all 12 public POST endpoints (trackingLimiter 60/min, publicLimiter 30/min), Zod validation schemas for 9 endpoint types with string length limits
- **2026-02-15**: Performance: SQL COUNT/GROUP BY for analytics overview (was loading all rows into JS), batched RFM updates (Promise.allSettled in groups of 50)
- **2026-02-15**: Reliability: Facebook CAPI retry with exponential backoff (3 attempts, 500ms→2s), scheduler overlap prevention (isRunning locks), try/catch on delayed conversion storage, localStorage/sessionStorage safety wrappers for private browsing
- **2026-02-15**: Type safety: Zero 'as any' casts remaining, zero TypeScript errors, fixed review/video-review schema-to-storage type mapping
- **2026-02-15**: Code optimization pass: sendBeacon for tracking reliability, consolidated visitor.ts with canvas fingerprinting, scroll depth memory leak fix (O(1)), 3 new DB indexes (orders.phone/wooOrderId/visitorId), PageView eventId deduplication between analytics and FB CAPI, API log trimming (200 char cap), fixed fraud-insights endpoint type errors
- **2026-02-15**: Built E-Commerce Intelligence Module: fraud engine (weighted scoring 0-100), delayed FB conversions (Purchase fires only on WooCommerce approval), WooCommerce webhook (HMAC-SHA256 verified), customer intelligence (CLV, RFM), enhanced behavioral tracking (scroll depth, CTA clicks, exit intent)
- **2026-02-15**: Upgraded Facebook CAPI to v22.0 with EMQ event logging, sendAndLogFacebookEvent wrapper, parameter counting
- **2026-02-15**: Created 7 new database tables: customers, customer_addresses, touchpoints, fb_event_log, pending_conversions, fraud_profiles, woo_sync_log
- **2026-02-15**: Built 4 new admin tabs: Kunder (customer profiles), Svindel (fraud dashboard), WooCommerce (sync status), UTM & Sporing (behavioral analytics)
- **2026-02-15**: Fixed external_id double-hashing (raw visitorId stored, buildUserData hashes once)
- **2026-02-15**: Enforced HMAC signature presence when webhook secret is configured
- **2026-02-15**: Added 50+ storage methods for customers, fraud profiles, touchpoints, FB event log, pending conversions
- **2026-02-13**: Fixed PageContentSection path mappings to match actual routes (/virkestoffer, /support instead of /fordeler, /kundeservice)
- **2026-02-13**: Fixed PagesTab STATIC_PAGES to use correct route paths for all pages
- **2026-02-12**: Built enhanced Dashboard with KPI cards, trend charts (SVG), conversion funnel, pages/sources by conversion rate
- **2026-02-12**: Added customer journey tracking per order: page visit timeline, funnel events, time-to-convert calculation
- **2026-02-12**: Built A/B testing system: create content variants, automatic traffic split, conversion tracking per variant, winner selection
- **2026-02-12**: Added daily trends API, pages-by-conversion API, sources-by-conversion API
- **2026-02-12**: Created ab_tests and ab_test_impressions database tables
- **2026-02-12**: Upgraded Sider-fane with Open Graph editing, Google preview, SEO checklist analysis
- **2026-02-12**: Built unified Content Pipeline replacing fragmented AI Generator/Planning/Calendar/Keywords tabs
- **2026-02-12**: Implemented 5-stage approval workflow: Suggested → Approved → Structured → Written → Published
- **2026-02-12**: Added AI topic proposal generation with topic clustering strategy
- **2026-02-12**: Added AI article outline generation with internal/external link suggestions and FAQ
- **2026-02-12**: Added AI full article generation from approved outlines with structured data
- **2026-02-12**: Built pipeline calendar view with color-coded statuses per day
- **2026-02-12**: Added pipeline settings panel (focus keywords, tone, audience, article length)
- **2026-02-12**: Created content_proposals and pipeline_settings database tables
- **2026-01-19**: Implemented hierarchical categories with parent/child relationships and nested navigation
- **2026-01-19**: Added category validation (cycle detection, uniqueness checks, self-parenting prevention)
- **2026-01-19**: Added scheduled content production system with automatic article generation
- **2026-01-19**: Built admin "Planlegging" tab for managing content schedules (daily/weekly/monthly)
- **2026-01-19**: Implemented background scheduler service running every minute
- **2026-01-19**: Added content_schedules and schedule_runs database tables
- **2026-01-19**: Fixed TypeScript errors in server routes (session and conversion tracking)
- **2026-01-19**: Updated useAnalytics hook to capture UTM parameters and use correct API format
- **2026-01-19**: Verified complete order flow: phone lookup → WooCommerce creation → local DB persistence
- **2026-01-19**: Implemented site-wide max-w-7xl (1280px) width constraint for consistent layout
- **2026-01-18**: Added Content Studio with Media Library and Rich Text Editor
- **2026-01-18**: Implemented Object Storage integration for media file uploads (images/videos)
- **2026-01-18**: Created media assets database table with metadata storage
- **2026-01-18**: Added structured data (JSON-LD) support for SEO/LLM optimization
- **2026-01-18**: Built TipTap-based WYSIWYG editor with formatting toolbar
- **2026-01-18**: Added complete analytics system with page views, sessions, and conversion tracking
- **2026-01-18**: Built analytics admin tab with traffic sources, top pages, and conversion metrics
- **2026-01-18**: Created blog platform at /historier with article and category pages
- **2026-01-18**: Added client-side analytics hook (useAnalytics) for automatic page tracking
- **2026-01-14**: Added complete keyword suggestion system with AI-powered keyword generation
- **2026-01-14**: Implemented admin authentication with session-based security
- **2026-01-14**: Protected all mutation endpoints (articles, categories, AI generation, keywords)
- **2026-01-14**: Added breadcrumb navigation to article pages
- **2026-01-14**: Built article and category pages with dynamic routing

## System Architecture

### Frontend Architecture
- **Framework**: React 18 with TypeScript
- **Routing**: Wouter (lightweight React router)
- **Styling**: Tailwind CSS v4 with custom dark/gold luxury theme
- **UI Components**: shadcn/ui (New York style) with Radix UI primitives
- **Animations**: Framer Motion for scroll animations and transitions
- **State Management**: TanStack React Query for server state
- **Build Tool**: Vite with custom plugins for Replit integration

### Backend Architecture
- **Runtime**: Node.js with Express
- **API Pattern**: RESTful with `/api` prefix
- **Development**: tsx for TypeScript execution
- **Production Build**: esbuild bundling to CommonJS
- **AI Integration**: Anthropic Claude (claude-sonnet-4-20250514) for content generation

### Data Storage
- **ORM**: Drizzle ORM with PostgreSQL dialect
- **Schema Location**: `shared/schema.ts`
- **Migrations**: Drizzle Kit with `db:push` command
- **Tables**: users, articles (with full SEO fields), categories, keyword_suggestions, sessions, page_views, conversions, page_seo, orders, keyword_rankings, funnel_events, ai_recommendations, article_seo_analysis, media_assets, structured_data, content_schedules, schedule_runs
- **Session Storage**: memorystore for development

### Design System
- **Theme**: Dark background with gold (#D4AF37) accents
- **Typography**: DM Sans (sans-serif) + Playfair Display (serif)
- **Component Library**: Extensive Radix UI components configured via `components.json`
- **Path Aliases**: `@/` for client/src, `@shared/` for shared, `@assets/` for attached_assets

### Page Structure

#### Marketing Pages
- **Home** (`/`): Full landing page with hero, trust bar, comparison, how-it-works, reviews, FAQ
- **Benefits** (`/fordeler`): Detailed ingredient breakdown with EFSA health claims
- **How It Works** (`/slik-fungerer-det`): Step-by-step usage guide with science breakdown
- **Stories** (`/historier`): Customer testimonials and case studies
- **Support** (`/kundeservice`): FAQ and customer service information

#### Content Management System
- **Admin Dashboard** (`/admin`): Protected admin panel with login
- **Articles** (`/:slug`): Dynamic article pages with SEO metadata
- **Categories** (`/:kategorinavn`): Category listing pages

### Admin Panel Features
- **Dashboard**: Article statistics and overview with AI recommendations
- **Analytics**: Traffic sources, page views, conversion tracking
- **Orders**: Order pipeline with WooCommerce integration
- **Articles**: Full CRUD with publish/schedule functionality
- **Media Library**: Image/video upload with Object Storage, alt-text editing
- **Pages**: SEO management for static pages
- **AI Generator**: Claude-powered article generation (short/medium/long)
- **Planlegging**: Scheduled content production with automatic article generation (daily/weekly/monthly)
- **Keywords**: AI keyword suggestions with save/use tracking
- **Categories**: Category management for content organization

### Scheduled Content Production
The scheduler system allows automatic article generation on a schedule:
- **Frequencies**: Daily, weekly, or monthly article generation
- **Keywords**: Comma-separated list of target keywords (random selection per run)
- **Settings**: Target audience, tone, article length, publish immediately or as draft
- **Background Service**: Runs every minute to check for due schedules (server/scheduler.ts)
- **Manual Trigger**: "Kjør nå" button to generate articles on demand

### Authentication & Security
- **Session-based auth**: Express-session with memorystore
- **Environment variables**: ADMIN_USERNAME, ADMIN_PASSWORD, SESSION_SECRET
- **Protected endpoints**: All mutation routes (POST/PUT/DELETE) require admin session

### Compliance Considerations
The site sells dietary supplements in Norway and must avoid medical claims. The `productConfig.ts` contains compliance flags and approved language patterns. Health claims follow EFSA guidelines (e.g., "bidrar til normal hudpigmentering").

## External Dependencies

### Third-Party Services
- **Database**: PostgreSQL (configured via DATABASE_URL environment variable)
- **Session Storage**: connect-pg-simple for Express sessions

### Key NPM Packages
- **UI**: @radix-ui/* components, lucide-react icons, embla-carousel-react
- **Forms**: react-hook-form with @hookform/resolvers, zod validation
- **Dates**: date-fns
- **Database**: drizzle-orm, drizzle-zod for schema validation

### Replit Integration
- **Plugins**: @replit/vite-plugin-runtime-error-modal, @replit/vite-plugin-cartographer, @replit/vite-plugin-dev-banner
- **Custom Plugin**: vite-plugin-meta-images for OpenGraph image handling with Replit domains

### Assets
- Product images and generated AI images stored in `attached_assets/` and `client/src/assets/`
- Norwegian legal documents (privacy policy, terms, returns) in attached_assets as reference