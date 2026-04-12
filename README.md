# Royal Tan — betakaroten.plus

> Norwegian luxury e-commerce platform for the Royal Tan beta-carotene supplement, with a full-suite AI-powered admin panel (MatrixCORE), partner portal, and automated content/marketing pipeline.

---

## Quick Start

```bash
# Install dependencies
npm install

# Push database schema
npm run db:push

# Start development server
npm run dev

# Production build
npm run build && npm run start
```

**Requirements**: Node.js 20+, PostgreSQL. See [Environment Variables](#environment-variables) for required secrets.

---

## What This Is

Royal Tan is a single-product subscription e-commerce platform selling a beta-carotene supplement in Norway. The platform has four main surfaces:

| Surface | URL | Purpose |
|---|---|---|
| **Public Website** | `/` | Conversion-focused product pages, blog, landing pages |
| **MatrixCORE (Admin)** | `/admin` | Full business operations dashboard |
| **Vita Pura Ads Portal** | `/partner` | External ad partner management portal |
| **Mobile Portal** | `/app/` | Simplified mobile admin interface |

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 19, TypeScript, Vite 7, Tailwind CSS v4, shadcn/ui (Radix), TanStack Query, wouter, Framer Motion, Recharts, Tiptap |
| **Backend** | Node.js, Express, TypeScript (tsx) |
| **Database** | PostgreSQL, Drizzle ORM |
| **AI** | Anthropic Claude (content/ads), OpenAI GPT-4o (Orb assistant, analysis), TensorFlow.js + ml-kmeans (prediction) |
| **Tracking** | Facebook CAPI + Pixel, Google Ads Enhanced Conversions + gtag, custom analytics engine |
| **Communication** | Resend (email), Twilio (SMS) |
| **Media** | Sharp (images), Remotion + FFmpeg (video), Pexels (stock) |
| **SEO** | DataForSEO, Google Search Console, Google Indexing API, IndexNow |
| **E-commerce** | WooCommerce REST API (backend order processing) |

---

## Project Structure

```
├── client/                     # React frontend
│   ├── index.html              # HTML shell (Meta Pixel + gtag init)
│   └── src/
│       ├── App.tsx             # All routes
│       ├── pages/
│       │   ├── admin/          # MatrixCORE admin panel
│       │   ├── landing/        # 7 landing page variants
│       │   ├── partner/        # Vita Pura partner portal
│       │   ├── portal/         # Mobile admin portal
│       │   ├── home.tsx        # Main product page
│       │   ├── bestill.tsx     # Checkout
│       │   ├── blogg.tsx       # Blog
│       │   └── ...             # 20+ public pages
│       ├── components/
│       │   ├── admin/          # 120+ admin components
│       │   ├── landing/        # Landing page components
│       │   ├── ui/             # shadcn/ui base components
│       │   └── editor-widgets/ # Tiptap editor extensions
│       ├── hooks/              # useAnalytics, useABTest, useVisitorScore, etc.
│       ├── lib/                # visitor.ts, fbTracking.ts, gadsTracking.ts
│       └── contexts/           # AdminDataContext, VisitorScoreContext
│
├── server/                     # Express backend
│   ├── index.ts                # Server entry + middleware
│   ├── routes.ts               # Route registration
│   ├── routes/                 # 45 route modules
│   ├── services/               # 9 business logic services
│   ├── scheduler/              # Background jobs (5 modules)
│   ├── anthropic/              # Claude AI integration (6 modules)
│   ├── storage/                # Database operations by domain
│   ├── video/                  # Remotion video rendering
│   ├── facebook.ts             # Meta Conversions API
│   ├── google-ads.ts           # Google Ads API
│   ├── woocommerce.ts          # WooCommerce sync
│   ├── prediction-engine.ts    # ML visitor scoring
│   ├── fraud-engine.ts         # Fraud detection
│   ├── rfm-engine.ts           # RFM customer analysis
│   └── ...                     # 40+ server modules
│
├── shared/                     # Shared between frontend & backend
│   ├── schema.ts               # Barrel export
│   ├── schema/
│   │   ├── core.ts             # Users, sessions, page_views, conversions, funnel_events
│   │   ├── orders.ts           # Orders, customers, visitor_profiles
│   │   ├── content.ts          # Articles, categories, content_plans
│   │   ├── marketing.ts        # Campaigns, ad_sets, ad_creative_variants
│   │   └── system.ts           # Partners, reviews, logging
│   └── permissions.ts          # RBAC definitions
│
├── migrations/                 # Drizzle database migrations
├── docs/                       # API documentation
├── SYSTEM_ARCHITECTURE.md      # Complete system architecture (1400 lines)
├── CONTENT_SYSTEM.md           # AI content pipeline documentation
├── ECOMMERCE_SPEC.md           # E-commerce & fraud spec (1700 lines)
├── drizzle.config.ts           # Drizzle ORM config
├── vite.config.ts              # Vite bundler config
└── package.json                # 144 dependencies
```

---

## Core Systems

### 1. E-Commerce & Orders

Single-product subscription model. Orders are created via `/api/order/create`, validated through a fraud engine, then synced to WooCommerce for fulfillment.

**Revenue Rule**: Count ALL orders except: `cancelled`, `refunded`, `fraud_held`, `failed`, `woo_failed`, `woo_failed_permanent`.

**Order Flow**:
```
Customer submits order
  → Fraud engine scores (0-100)
  → If safe: create in WooCommerce + fire FB/Google conversions
  → If suspicious: hold as fraud_held (block conversion signals)
  → Admin reviews flagged orders
```

Key files: `server/routes/orders.ts`, `server/woocommerce.ts`, `server/fraud-engine.ts`

### 2. Tracking & Attribution

Dual-layer tracking system sending data to both Facebook and Google, with deduplication:

**Visitor identification**: Fingerprint-based `rt_visitor_id` (localStorage) + session-based `rt_session_id` (sessionStorage).

**Facebook** (Pixel ID `1455176852611917`):
- Browser: `fbq('track', ...)` with eventID
- Server: CAPI via `graph.facebook.com/v22.0` with same eventID (dedup)
- Events: PageView, ViewContent, InitiateCheckout, AddPaymentInfo, Purchase, Subscribe, Lead
- User data hashed SHA-256: email, phone, name, city, zip, gender

**Google Ads** (ID `AW-798362272`, GA4 `G-D0N8CSE2CC`):
- Browser: `gtag('event', ...)` with Enhanced Conversions user data
- Server: Enhanced Conversions API via `googleads.googleapis.com/v23`
- Events: view_item, begin_checkout, add_payment_info, conversion, generate_lead

**Internal analytics**: Page views enriched with GeoIP, device detection, VPN detection, traffic classification (paid/organic/social/direct/ai_search/referral). First-touch + last-touch attribution.

Key files: `client/src/lib/fbTracking.ts`, `client/src/lib/gadsTracking.ts`, `server/routes/tracking.ts`, `server/facebook.ts`, `server/google-ads.ts`

### 3. AI Systems

| System | Model | Purpose |
|---|---|---|
| **Orb AI Assistant** | GPT-4o | Admin copilot with 18+ tools, voice support, memory |
| **Content Production** | Claude | Norwegian SEO articles, GEO-optimized |
| **Ad Creative** | Claude | Multi-platform ad copy + angle generation |
| **Ads Analysis** | GPT-4o-mini | Campaign scoring (0-100), recommendations |
| **Report Builder** | Claude | Natural language → visual reports (SSE streaming) |
| **Prediction Engine** | TensorFlow.js | Real-time conversion probability |
| **Clustering** | K-Means | Visitor segmentation (14 features) |
| **RFM Engine** | Custom | Customer lifetime value segmentation |

### 4. Content Pipeline (Autopilot)

Fully automated content production:
```
Pipeline Settings → Keyword Research (DataForSEO)
  → Monthly Plan (admin approval) → Article Generation (Claude)
  → Review Email (Resend) → Review Page → Publication
  → SEO Scoring → Internal Linking → Sitemap Update → IndexNow
```

Key files: `server/anthropic/article-generation.ts`, `server/scheduler/content-pipeline.ts`

### 5. Kreativt Verksted (Creative Studio)

5-step AI-powered ad production wizard:
1. **Brief** — Campaign name, audience, platforms, tone
2. **Vinkler** — AI generates marketing angles/hooks
3. **Innhold** — Platform-specific copy (Meta, Google, TikTok, VG)
4. **Produksjon** — Visual asset generation (AI scenes + real product overlay)
5. **Review** — Cross-platform preview, export ZIP or save to campaign

**Important**: AI never generates the product itself. Real product photos are composited onto AI-generated scenes.

Key files: `client/src/components/admin/KreativtVerkstedTab.tsx`, `server/anthropic/ad-generation.ts`

### 6. Ads Partners

Complete partner advertising ecosystem:

**Admin side** (MatrixCORE → Ads Partners):
- Dashboard with KPIs, partner management, campaign hierarchy (Campaign → AdSet → Variant)
- URL Builder for tracking links and pixel snippets
- Reports with AI analysis

**Partner portal** (`/partner`, Vita Pura branding):
- Login with email/password, sees only assigned campaigns
- Read/write access per campaign via `campaignAccess` JSONB
- 6 sections: Overview, Campaigns, Ads Builder, URL Builder, Reports, AI Analysis

**Tracking infrastructure**:
- Impression pixel: `GET /api/t/px/:variantId` (1x1 GIF)
- Click redirect: `GET /api/t/c/:clickId` (302 redirect with UTM hydration)
- Attribution via `utm_content` back to variant → campaign → partner

Key files: `client/src/components/admin/AdsPartnersSeksjon.tsx`, `client/src/pages/partner/PartnerPortal.tsx`, `server/routes/ad-tracking.ts`

---

## Admin Panel — MatrixCORE

Navigation structure at `/admin`:

| Section | Sub-sections |
|---|---|
| **Dashboard** | Customizable widget grid (drag & drop) |
| **Salg** (Sales) | Overview, Orders, Customers, UTM & Attribution, Fraud |
| **Artikler** (Content) | Library, Calendar, SEO, Pages |
| **Autopilot** | Pipeline, Queue & Status, Keywords & Plans, Settings |
| **Markedsføring** (Marketing) | Overview, Campaigns, Creative Studio, A/B Testing, Audiences, Newsletter |
| **Ads Partners** | Overview, Partners & Campaigns, URL Builder, Reports, AI Analysis |
| **Analyse** (Analytics) | Traffic, Content Performance, Visitors, Tracking, Reviews, Reports |
| **System** | Operations, Settings, Portal Users |

---

## Database Schema

5 schema files in `shared/schema/`:

| File | Tables |
|---|---|
| `core.ts` | users, sessions, page_views, conversions, funnel_events, keyword_suggestions, ga4_daily_cache |
| `orders.ts` | orders, customers, visitor_profiles, abandoned_carts |
| `content.ts` | articles, categories, content_plans, content_plan_items |
| `marketing.ts` | ad_campaigns, ad_sets, ad_creatives, ad_creative_variants, creative_projects, creative_assets |
| `system.ts` | partners, product_reviews, video_reviews, fb_event_logs, audit_logs, changelog_entries |

All monetary values are stored as integers in NOK (whole kroner). `formatCurrency` does NOT divide by 100.

---

## API Endpoints

### Public (no auth)
- `POST /api/analytics/pageview` — Track page view
- `POST /api/analytics/funnel` — Track funnel step
- `POST /api/fb/track` — Facebook CAPI proxy
- `POST /api/order/create` — Create order
- `POST /api/visitor/score` — Real-time conversion prediction
- `GET /api/t/px/:variantId` — Ad impression pixel
- `GET /api/t/c/:clickId` — Ad click redirect
- `GET /api/articles`, `/api/reviews` — Public content

### Admin (`/api/admin/*`, requires auth)
- Campaign CRUD, ad creative generation, audience sync
- Article management, content plans, SEO tools
- Order management, fraud review, customer intelligence
- Orb AI chat, report generation
- Partner management, tracking reports

### Partner (`/api/partner/*`, requires partner auth)
- Dashboard, campaigns, reports, AI analysis
- Variant creation (write-access only)

See [SYSTEM_ARCHITECTURE.md](./SYSTEM_ARCHITECTURE.md) for the complete endpoint reference.

---

## Background Jobs

| Frequency | Jobs |
|---|---|
| **Every 5 min** | Article publishing, abandoned cart recovery, ad sync, fraud analysis |
| **Every 3 hours** | AI content generation, SEO rank tracking, GA4/GSC sync, model retraining |
| **3x daily** (07/12/19) | Google Ads performance sync |
| **Daily** | WooCommerce order sync, RFM update, AI citation monitoring |

Managed by `server/scheduler/index.ts`.

---

## Environment Variables

### Required
| Variable | Service |
|---|---|
| `DATABASE_URL` | PostgreSQL connection |
| `SESSION_SECRET` | Express session encryption |
| `ADMIN_PASSWORD` | Admin login |
| `ANTHROPIC_API_KEY` | Claude AI (content, ads) |
| `OPENAI_API_KEY` | GPT-4o (Orb, analysis) |
| `WOOCOMMERCE_URL` | WooCommerce store URL |
| `WOOCOMMERCE_CONSUMER_KEY` | WooCommerce API key |
| `WOOCOMMERCE_CONSUMER_SECRET` | WooCommerce API secret |

### Marketing
| Variable | Service |
|---|---|
| `FB_PIXEL_ID` | Meta Pixel ID |
| `FB_CONVERSIONS_API_TOKEN` | Meta CAPI access token |
| `GOOGLE_ADS_CLIENT_ID` | Google Ads OAuth |
| `GOOGLE_ADS_CLIENT_SECRET` | Google Ads OAuth |
| `GOOGLE_ADS_DEVELOPER_TOKEN` | Google Ads API |
| `GOOGLE_ADS_REFRESH_TOKEN` | Google Ads API |
| `GOOGLE_ADS_CUSTOMER_ID` | Google Ads account |

### Optional
| Variable | Service |
|---|---|
| `GA4_PROPERTY_ID` | Google Analytics 4 |
| `GOOGLE_CREDENTIALS` | GSC/GA4 service account (JSON) |
| `GSC_PROPERTY_URL` | Google Search Console |
| `DATAFORSEO_LOGIN/PASSWORD` | Keyword research |
| `BRAVE_SEARCH_API_KEY` | Web search |
| `PEXELS_API_KEY` | Stock images |
| `INTOUCH_USERNAME/PASSWORD` | Phone lookup |
| `NROP_API_KEY/PASSWORD` | Norwegian registry |

Resend and Twilio use Replit Connectors.

---

## Design System

### Public Pages (Royal Tan brand)
- Background: `#1C1C1C` / `#0C0C0C`
- Gold accents: `#D4AF37` / `#E5C76B` / `#C9A432`
- Font: Playfair Display (serif)

### Admin Panel (MatrixCORE)
- Background: `stone-100` (light)
- Palette: stone only (no blue accents)
- No `rounded-xl/lg/2xl/full`, no shadows
- Flat KPI cards
- Dark `#1C1C1C` only for Orb widget and notifications

### Partner Portal (Vita Pura)
- Background: `#0C0C0C`
- Gold accents (same palette)
- Vita Pura logo (NOT Royal Tan branding)

---

## Documentation

| File | Content | Lines |
|---|---|---|
| [SYSTEM_ARCHITECTURE.md](./SYSTEM_ARCHITECTURE.md) | Complete system architecture, database schema, API reference, data flows, AI systems | 1,375 |
| [CONTENT_SYSTEM.md](./CONTENT_SYSTEM.md) | AI content production pipeline, review workflow, memory system | 287 |
| [ECOMMERCE_SPEC.md](./ECOMMERCE_SPEC.md) | E-commerce analytics, fraud detection, WooCommerce integration, tracking spec | 1,764 |
| [replit.md](./replit.md) | Development context and conventions for AI assistants | 73 |

---

## Key Conventions

1. **Currency**: All values in NOK, whole kroner (no division by 100)
2. **Logger**: `logger.warn/info/error(tag, message, context?)` — three separate arguments
3. **Revenue**: Exclude `cancelled`, `refunded`, `fraud_held`, `failed`, `woo_failed`, `woo_failed_permanent`
4. **Images**: AI never generates the product — real photos composited on AI scenes
5. **EFSA compliance**: Ad generation follows European Food Safety Authority rules
6. **Language**: All user-facing content in Norwegian (Bokmål)
7. **TypeScript aliases**: `@/` = `client/src/`, `@shared/` = `shared/`

---

## License

Proprietary. All rights reserved.
