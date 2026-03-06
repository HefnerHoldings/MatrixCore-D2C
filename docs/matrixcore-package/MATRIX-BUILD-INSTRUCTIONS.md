# MatrixCORE — Complete Build & Setup Instructions

Complete guide for setting up and running the betakaroten.plus platform (MatrixCORE admin + Royal Tan landing page).

---

## 1. Architecture Overview

```
┌──────────────────────────────────────────────────────────┐
│                   betakaroten.plus                        │
│                                                          │
│  ┌────────────┐  ┌──────────────┐  ┌──────────────────┐ │
│  │ React/Vite │  │ Express API  │  │ PostgreSQL + ORM │ │
│  │ Frontend   │  │ (26+ route   │  │ (Drizzle, 85+    │ │
│  │ (Wouter)   │  │  modules)    │  │  tables)         │ │
│  └─────┬──────┘  └──────┬───────┘  └────────┬─────────┘ │
│        │                │                    │           │
│        └────────────────┼────────────────────┘           │
│                         │                                │
│   ┌─────────────────────┼─────────────────────┐         │
│   │           External Services               │         │
│   │  Claude · Pexels · Resend · Twilio        │         │
│   │  WooCommerce · Facebook CAPI              │         │
│   │  Google Ads · DataForSEO · InTouch/NROP   │         │
│   └───────────────────────────────────────────┘         │
│                                                          │
│   ┌─────────────────────────────────────────────┐       │
│   │              Scheduler                       │       │
│   │  Full pipeline: 3h · Quick tasks: 5min       │       │
│   │  Content generation · Rank tracking          │       │
│   │  Ad sync · Subscription sync · Auto-tuning   │       │
│   │  Abandoned cart recovery · ML retraining      │       │
│   └─────────────────────────────────────────────┘       │
└──────────────────────────────────────────────────────────┘
```

### Tech Stack
- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS v4, shadcn/ui, Framer Motion, Wouter
- **Backend**: Node.js, Express, TypeScript
- **Database**: PostgreSQL with Drizzle ORM
- **AI**: Anthropic Claude (content generation, AI assistant), OpenAI GPT (admin AI features)
- **ML**: TensorFlow.js (conversion prediction, visitor clustering)
- **Hosting**: Replit (with Object Storage for media)

---

## 2. Environment Variables

### Required — Core

| Variable | Description | Where to get it |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string | Replit PostgreSQL module (auto-provisioned) |
| `SESSION_SECRET` | Session encryption key (32+ chars) | Generate with `openssl rand -hex 32` |
| `ADMIN_USERNAME` | Superadmin email | Your admin email |
| `ADMIN_PASSWORD` | Superadmin password | Your chosen password |

### Required — WooCommerce

| Variable | Description | Where to get it |
|---|---|---|
| `WOOCOMMERCE_URL` | WooCommerce store URL | e.g. `https://royaltan.no` |
| `WOOCOMMERCE_CONSUMER_KEY` | WooCommerce REST API key | WooCommerce → Settings → REST API |
| `WOOCOMMERCE_CONSUMER_SECRET` | WooCommerce REST API secret | Same as above |
| `WOOCOMMERCE_PRODUCT_ID` | Subscription product ID | WooCommerce product editor URL |
| `WOOCOMMERCE_WEBHOOK_SECRET` | Webhook HMAC secret | WooCommerce → Settings → Webhooks |

### Required — AI Content Production

| Variable | Description | Where to get it |
|---|---|---|
| `ANTHROPIC_API_KEY` | Claude API key | console.anthropic.com |
| `OPENAI_API_KEY` | OpenAI API key (admin AI features) | platform.openai.com |

### Optional — Facebook CAPI

| Variable | Description | Where to get it |
|---|---|---|
| `FB_PIXEL_ID` | Facebook Pixel ID | Meta Events Manager |
| `FB_CONVERSIONS_API_TOKEN` | CAPI access token | Meta Events Manager → Settings → Generate Token |

### Optional — Google Ads

| Variable | Description | Where to get it |
|---|---|---|
| `GOOGLE_ADS_CLIENT_ID` | OAuth2 Client ID | Google Cloud Console |
| `GOOGLE_ADS_CLIENT_SECRET` | OAuth2 Client Secret | Google Cloud Console |
| `GOOGLE_ADS_DEVELOPER_TOKEN` | Developer Token | Google Ads API Center |
| `GOOGLE_ADS_REFRESH_TOKEN` | OAuth2 Refresh Token | OAuth2 flow |
| `GOOGLE_ADS_CUSTOMER_ID` | Google Ads Account ID | Google Ads dashboard |
| `GOOGLE_ADS_CONVERSION_ACTION` | Conversion action ID | Google Ads → Conversions |
| `GOOGLE_ADS_CONVERSION_LABEL` | Conversion label | Google Ads → Conversions |

### Optional — Meta Ads Manager

| Variable | Description | Where to get it |
|---|---|---|
| `META_ADS_ACCESS_TOKEN` | Long-lived Meta access token | Meta Business Suite |
| `META_ADS_ACCOUNT_ID` | Ad account ID (act_XXXXX) | Meta Business Suite |
| `META_ADS_APP_ID` | Meta App ID | Meta Developers |
| `META_ADS_APP_SECRET` | Meta App Secret | Meta Developers |

### Optional — SEO & Keyword Research

| Variable | Description | Where to get it |
|---|---|---|
| `DATAFORSEO_LOGIN` | DataForSEO API login | app.dataforseo.com |
| `DATAFORSEO_PASSWORD` | DataForSEO API password | app.dataforseo.com |

### Optional — Image Pipeline

| Variable | Description | Where to get it |
|---|---|---|
| `PEXELS_API_KEY` | Pexels stock photo API key | pexels.com/api |

### Optional — Phone Lookup

| Variable | Description | Where to get it |
|---|---|---|
| `INTOUCH_USERNAME` | InTouch (Norwegian directory) username | live.intouch.no |
| `INTOUCH_PASSWORD` | InTouch password | live.intouch.no |
| `NROP_API_KEY` | NROP phone lookup API key | api.nrop.no |
| `NROP_PASSWORD` | NROP password | api.nrop.no |

### Optional — E-mail & SMS (Replit Connectors)

| Variable | Description | Where to get it |
|---|---|---|
| `RESEND_API_KEY` | Resend email API key (fallback) | Replit Connector auto-provisioned |
| (Twilio) | SMS via Replit Twilio Connector | Replit Connector auto-provisioned |

These are fetched automatically via Replit Connectors API (`REPLIT_CONNECTORS_HOSTNAME` + `REPL_IDENTITY`).

### Optional — Configuration

| Variable | Description | Default |
|---|---|---|
| `ORDER_TOTAL_KR` | Order total in NOK (integer) | `228` |
| `BASE_URL` / `SITE_URL` | Public URL | `https://betakaroten.plus` |
| `SITE_DOMAIN` | Domain name | `betakaroten.plus` |
| `ADMIN_EMAIL` | Admin notification email | `andre@hefnerholdings.com` |
| `PORT` | HTTP port | `5000` |
| `LOG_LEVEL` | Logging level | `info` |
| `PUBLIC_OBJECT_SEARCH_PATHS` | Object storage paths | Replit Object Storage |
| `PRIVATE_OBJECT_DIR` | Private object storage dir | Replit Object Storage |

---

## 3. Database Setup

### 3.1 PostgreSQL

On Replit, PostgreSQL is auto-provisioned. `DATABASE_URL` is set automatically.

For external deployment:
```bash
createdb betakaroten_plus
export DATABASE_URL="postgresql://user:pass@localhost:5432/betakaroten_plus"
```

### 3.2 Drizzle Migrations

Schema is defined in `shared/schema.ts`. Drizzle pushes the schema directly:

```bash
npx drizzle-kit push
```

Configuration is in `drizzle.config.ts`.

### 3.3 Startup Migrations

The server runs automatic migrations at startup (`server/ore-to-kroner-migration.ts`):
1. Øre→kroner fix (divides order values >1000 by 100)
2. WooStatus→local status sync
3. Customer totalRevenue/totalOrders recalculation

All idempotent and safe to re-run.

### 3.4 Performance Indexes

Created idempotently at startup:
- `page_views(visitor_id, created_at)`
- `page_views(session_id, created_at)`
- `funnel_events(step, created_at)`
- `conversions(visitor_id, created_at)`
- `orders(phone, created_at)`

### 3.5 Seed Data

See `docs/matrixcore-package/seed-data.sql` for baseline data including:
- Superadmin user
- Categories
- Pipeline settings
- Product economics
- Dashboard goals

---

## 4. Replit-Specific Configuration

### 4.1 Object Storage

Used for media uploads (article images, user uploads). Configure via Replit Object Storage module.

- `PUBLIC_OBJECT_SEARCH_PATHS` — comma-separated paths for public objects
- `PRIVATE_OBJECT_DIR` — directory for private objects

Files are served via `/public/` prefix from the object storage bucket.

### 4.2 Resend (Email)

Connected via Replit Connectors. The server auto-discovers credentials from:
```
https://<REPLIT_CONNECTORS_HOSTNAME>/api/v2/connection?connector_names=resend
```

Used for:
- Fraud alert emails
- Order pending emails
- Article review magic link emails
- Content plan ready notifications
- Abandoned cart recovery emails
- Ad sync error alerts

### 4.3 Twilio (SMS)

Connected via Replit Connectors. Auto-discovered from:
```
https://<REPLIT_CONNECTORS_HOSTNAME>/api/v2/connection?connector_names=twilio
```

Used for:
- Abandoned cart SMS recovery (2 hours after abandonment)

---

## 5. WooCommerce Webhook Setup

### 5.1 Order Webhooks

In WooCommerce → Settings → Advanced → Webhooks, create:

| Name | Topic | Delivery URL | Secret |
|---|---|---|---|
| Order Created | Order created | `https://betakaroten.plus/api/woo/webhook` | Your `WOOCOMMERCE_WEBHOOK_SECRET` |
| Order Updated | Order updated | `https://betakaroten.plus/api/woo/webhook` | Same secret |
| Subscription Updated | Subscription updated | `https://betakaroten.plus/api/woo/webhook` | Same secret |
| Subscription Created | Subscription created | `https://betakaroten.plus/api/woo/webhook` | Same secret |

### 5.2 Webhook Handler

The handler (`server/woo-webhook.ts`) does:
1. HMAC-SHA256 signature verification
2. Order status sync (`wooStatus` + local `status`)
3. Revenue adjustment on status changes
4. Fraud-held order protection (won't overwrite fraud holds)
5. Delayed Facebook CAPI + Google Ads conversion tracking

### 5.3 Retry System

Failed WooCommerce order creation:
- Saved as `woo_failed` status
- Auto-retry every 2 minutes (max 3 attempts)
- After 3 fails → `woo_failed_permanent`
- Manual retry: `POST /api/admin/orders/:id/retry-woo`

---

## 6. Facebook CAPI Configuration

### 6.1 Setup

1. Create a Pixel in Meta Events Manager
2. Generate a Conversions API access token
3. Set `FB_PIXEL_ID` and `FB_CONVERSIONS_API_TOKEN`

### 6.2 Events Tracked

| Event | Trigger | Source |
|---|---|---|
| `PageView` | Every page load | Server-side |
| `ViewContent` | Product page view | Server-side |
| `InitiateCheckout` | Checkout page visit | Server-side |
| `AddPaymentInfo` | Form submission | Server-side |
| `Subscribe` | Subscription order | Server-side |
| `Purchase` | Order completed (WooCommerce webhook) | Server-side (delayed) |
| `Lead` | Newsletter signup | Server-side |

### 6.3 Data Quality

All events include:
- Hashed PII (email, phone, first name, last name, city, zip, country)
- External ID (visitor fingerprint)
- Client IP + User Agent
- `fbc` and `fbp` cookies
- UTM parameters in custom data

Fraud-held orders are blocked from firing Purchase events.

---

## 7. Google Ads Configuration

### 7.1 Setup

1. Create OAuth2 credentials in Google Cloud Console
2. Get a developer token from Google Ads API Center
3. Complete OAuth flow to obtain refresh token
4. Set all `GOOGLE_ADS_*` environment variables

### 7.2 Features

- **Enhanced Conversions**: Server-side with GCLID + hashed PII
- **Campaign sync**: Automatic daily sync of campaigns, ad groups, ads, keywords, search terms
- **Performance data**: Stored in `ad_spend`, `ad_search_terms`, `ad_level_performance` tables
- **Connection test**: `GET /api/admin/integration-status`

### 7.3 Google Tag (Client-side)

Installed in `client/index.html`:
- Google Tag: `G-D0N8CSE2CC`
- Google Ads: `AW-798362272`
- Events: `conversion`, `begin_checkout`, `view_item`, `add_payment_info`, `generate_lead`
- Enhanced Conversions for Leads with normalized PII

---

## 8. Scheduler Configuration

### 8.1 Architecture

Two-track scheduler in `server/scheduler/`:

| Track | Interval | Tasks |
|---|---|---|
| **Full Pipeline** | Every 3 hours | Content generation, rank tracking, auto-tuning, performance memory, content refresh, weekly ad optimization, marketing AI jobs |
| **Quick Tasks** | Every 5 minutes | Article publishing, abandoned cart recovery, ad sync, dropout analysis, audience sync, customer match, hypothesis loop closing, ML retraining, subscription sync |

### 8.2 Content Pipeline (Dual-Track)

**Pillar Track**: Round-robin through configured keywords
**Research Track**: Auto-discovers high-opportunity keywords via Claude + DataForSEO

Pipeline flow:
1. Autopilot creates `planned` items in `draft` plans
2. Email notification to admin
3. Admin approves plan (batch)
4. Items become `approved`
5. Articles auto-generate 3 days before publish date
6. Featured image + contextual images fetched
7. SEO/LIX/LLM scoring with auto-improvement loop
8. Review email with magic link
9. Publication on scheduled date if approved

### 8.3 Pipeline Settings

Configurable via admin panel or API (`PUT /api/admin/pipeline-settings`):

| Setting | Default | Description |
|---|---|---|
| `articlesPerWeek` | 3 | Articles per week |
| `publishDays` | `["monday","wednesday","friday"]` | Publishing days |
| `generationHour` | 6 | Hour to generate (UTC) |
| `daysBeforePublish` | 3 | Generate N days before |
| `defaultTone` | `"informativ"` | Default writing tone |
| `defaultLength` | `"medium"` | short/medium/long |
| `categoryDistribution` | JSON percentages | Category weights |
| `reviewerEmail` | Admin email | Who receives reviews |
| `brandMentionLevel` | `"subtle"` | none/subtle/moderate/prominent |
| `imagePreference` | `"stock"` | stock/ai/none |
| `maxRevisionRounds` | 3 | Max revision attempts |
| `pillarFrequency` | `"daily"` | Pillar track frequency |
| `researchFrequency` | `"weekly"` | Research track frequency |
| `researchEnabled` | true | Enable research track |

### 8.4 Other Scheduled Jobs

| Job | Frequency | Description |
|---|---|---|
| Rank tracking | Weekly | DataForSEO SERP position check |
| Auto-tuning | Weekly | Data-driven pipeline adjustments |
| Performance memory | Weekly | Extract patterns from top articles |
| Content refresh | Weekly | AI-refresh weak articles |
| Ad sync | Every 5 min | Sync Meta/Google ad data |
| Subscription sync | Daily (04:00 UTC) | Sync WooCommerce subscriptions |
| Abandoned cart | Every 5 min | Email (30min) + SMS (2hr) recovery |
| Dropout analysis | Every 5 min | Analyze visitor dropout patterns |
| ML retraining | Periodic | Retrain conversion prediction model |
| Audience sync | Every 5 min | Sync segments to ad platforms |
| Hypothesis closing | Every 5 min | Close dropout hypothesis loops |

---

## 9. AI Systems

### 9.1 Claude (Anthropic) — Content Engine

- Article generation with 3-layer memory (style guide + feedback rules + performance insights)
- 8 writing styles rotation (scientific, personal, energetic, journalistic, storytelling, practical, conversational, expert_review)
- Article length variation (short/medium/long)
- SEO optimization with auto-improvement loop
- Keyword research (15-20 Norwegian search queries per topic)
- Content refresh for declining articles
- Section-based feedback compression into rules

### 9.2 OpenAI GPT — Admin AI Features

- Fraud assessment (`POST /api/admin/ai/fraud-assessment`)
- Ad copy generation and chat assistant (`POST /api/admin/ads/chat`)
- Marketing strategist (`POST /api/admin/marketing-ai/analyze`)
- Driftsleder (operations manager) chat
- Kaptein (captain) proactive AI assistant

### 9.3 TensorFlow.js — ML Prediction Engine

- **Conversion prediction**: Neural network (14 features, 64→32→1 architecture)
- **Visitor clustering**: K-means (3-8 clusters, auto-optimized K)
- **Features**: Page count, time on site, scroll depth, CTA clicks, exit intent, form interactions, funnel depth, device, traffic source, visit count, time of day
- **Model persistence**: Saved to `/tmp/conversion-model/`, loaded on startup
- **Warm-up**: Loads saved model + cluster cache on server start

### 9.4 Dropout Analyzer

- Analyzes visitors who didn't convert
- Classifies dropout hypothesis: `sosial_bevis`, `pris_usikkerhet`, `troverdighet`, `resultat_tvil`, `praktisk_info`, `generell`
- Tracks hypothesis confirmation when visitors return and convert
- Per-cluster + per-hypothesis performance metrics

### 9.5 Auto-Tuning Engine

Three phases based on content maturity:
- **Cold start** (<10 articles or <4 weeks): No adjustments
- **Learning** (<30 articles or <12 weeks): Max 5% adjustments, no tone changes
- **Optimizing** (30+ articles, 12+ weeks): Max 10% adjustments, tone changes allowed

Auto-adjusts: article length, category distribution, writing tone.

---

## 10. Design System

### 10.1 Public Pages (Landing)

- Dark background (`#1a1a2e`) with gold (#D4AF37) accents
- Typography: DM Sans (sans-serif) + Playfair Display (serif)
- Luxury, premium aesthetic

### 10.2 Admin Panel (MatrixCORE)

Strict rules:
- **No rounded corners** on containers — only `rounded` (4px) or `rounded-none`
- **No shadows** — use `border border-stone-200` instead
- **Stone palette only** — no `gray-*` classes
- **No blue accents** — use stone or gold. Exception: platform brand colors
- **KPI cards**: Flat `gap-px bg-stone-200 border border-stone-200` grid with `bg-white` cells
- **Badges**: Flat `px-2 py-0.5 text-xs font-medium` without `rounded-full`

---

## 11. First-Run Checklist

1. ☐ Set all Required environment variables (DATABASE_URL, SESSION_SECRET, ADMIN_USERNAME, ADMIN_PASSWORD)
2. ☐ Run `npx drizzle-kit push` to create database tables
3. ☐ Start the server (`npm run dev`)
4. ☐ Log in at `/admin` with ADMIN_USERNAME/ADMIN_PASSWORD
5. ☐ Set WooCommerce credentials if using e-commerce
6. ☐ Set ANTHROPIC_API_KEY if using AI content generation
7. ☐ Configure pipeline settings in admin → Innholdsstyring → Innstillinger
8. ☐ Create categories (Hudpleie, Forskning, Ernæring, Livsstil, etc.)
9. ☐ Set up WooCommerce webhooks (see section 5)
10. ☐ Configure Facebook CAPI if using Meta ads
11. ☐ Configure Google Ads if using Google ads
12. ☐ Run seed data SQL for baseline content (`docs/matrixcore-package/seed-data.sql`)
13. ☐ Verify health endpoint: `GET /api/health`

---

## 12. API Overview

### 12.1 Authentication

Admin endpoints use session-based auth:
```
POST /api/admin/login { username, password }
POST /api/admin/logout
GET  /api/admin/session
```

External API (v1) uses Bearer token auth:
```
Authorization: Bearer btk_xxxxxxxx_yyyyyyyyyyyy
```

### 12.2 Route Modules (26 files)

| File | Prefix | Purpose |
|---|---|---|
| `routes.ts` | Various | Main coordinator, v1 API, auth, WooCommerce webhook |
| `routes/admin.ts` | `/api/admin/` | Users, settings, dashboard, export, fix tools |
| `routes/ads.ts` | `/api/admin/ads/` | Ad campaign builder, creatives, variants, AI chat |
| `routes/analytics.ts` | `/api/admin/` | Advanced analytics, cohorts, attribution, RFM |
| `routes/chat.ts` | `/chat` | Driftsleder AI chat |
| `routes/content.ts` | `/api/` | Articles, categories, keywords, media, SEO |
| `routes/content-analytics.ts` | `/api/content-analytics/` | Content health, keyword revenue, improvements |
| `routes/content-budget.ts` | `/api/admin/content-budget/` | Cost tracking, ROI per article |
| `routes/content-intelligence.ts` | `/api/content/` | SEO scoring, article improvement |
| `routes/content-plans.ts` | `/api/admin/` | Monthly content plans, autopilot |
| `routes/content-review.ts` | `/api/admin/review/` | Magic link review, section feedback |
| `routes/driftsleder.ts` | `/daily-summary` | Daily operations summary |
| `routes/experiments.ts` | `/api/admin/experiments/` | Marketing experiments CRUD |
| `routes/hypothesis.ts` | `/api/admin/hypothesis/` | Dropout hypothesis analysis |
| `routes/intelligence.ts` | `/api/admin/` | Visitor profiles, fraud, conversion pending |
| `routes/kaptein.ts` | Various | Proactive AI assistant |
| `routes/marketing.ts` | `/api/marketing/` | Ad platform connections, sync, spend |
| `routes/marketing-ai.ts` | `/api/admin/marketing-ai/` | AI strategist, proposals, knowledge base |
| `routes/marketing-center.ts` | `/api/v1/marketing/` | External marketing center API |
| `routes/media-seo.ts` | `/api/` | Media management, SEO, structured data |
| `routes/orders.ts` | `/api/` | Order creation, lookup, management |
| `routes/prediction.ts` | `/api/` | ML predictions, visitor scoring |
| `routes/reviews-pipeline.ts` | `/api/` | Product reviews, video reviews |
| `routes/shared.ts` | — | Shared middleware, helpers |
| `routes/support.ts` | `/api/support/` | FAQ matching |
| `routes/tracking.ts` | `/api/` | Pageview, funnel, conversion tracking |

### 12.3 Public API (v1) — for MatrixCORE integration

See `docs/matrixcore-package/MATRIXCORE-MARKETING-CENTER-SPEC.md` for full v1 API documentation including:
- Analytics endpoints
- Order management
- Article CRUD
- Marketing experiments
- Knowledge base
- AI proposals
- Data endpoints
- Control/drift endpoints

---

## 13. Key Server Files

| File | Purpose |
|---|---|
| `server/index.ts` | Express app setup, security headers, graceful shutdown |
| `server/auth.ts` | Session auth, bcrypt, superadmin seeding |
| `server/storage.ts` | IStorage interface + Drizzle implementation |
| `server/db.ts` | Database connection pool |
| `server/anthropic.ts` | Claude integration, article generation, AI memory |
| `server/facebook.ts` | Facebook CAPI event sending |
| `server/google-ads.ts` | Google Ads API (GAQL queries, Enhanced Conversions) |
| `server/meta-ads.ts` | Meta Marketing API integration |
| `server/woocommerce.ts` | WooCommerce REST API, subscription sync |
| `server/woo-webhook.ts` | WooCommerce webhook handler |
| `server/woo-retry.ts` | WooCommerce order retry system |
| `server/fraud-engine.ts` | Fraud scoring (threshold: 31) |
| `server/prediction-engine.ts` | TensorFlow.js ML models |
| `server/dropout-analyzer.ts` | Visitor dropout hypothesis engine |
| `server/auto-tuning.ts` | Data-driven pipeline auto-tuning |
| `server/seo-scorer.ts` | SEO/LIX/LLM scoring engine |
| `server/traffic-classifier.ts` | AI traffic classification (12+ platforms) |
| `server/internal-linker.ts` | Smart internal linking suggestions |
| `server/image-pipeline.ts` | Pexels image search + Object Storage upload |
| `server/keyword-research.ts` | Claude + DataForSEO keyword discovery |
| `server/cold-start-strategy.ts` | Content cold start keyword strategy |
| `server/marketing-strategist.ts` | AI marketing strategist |
| `server/kaptein-context.ts` | Kaptein AI context builder |
| `server/kaptein-proactive.ts` | Proactive AI assistant |
| `server/kaptein-tools.ts` | Kaptein tool definitions |
| `server/email.ts` | Resend email integration |
| `server/sms.ts` | Twilio SMS integration |
| `server/rfm-engine.ts` | RFM segmentation engine |
| `server/delayed-conversion.ts` | Delayed conversion tracking |
| `server/webhook-service.ts` | Outbound webhook delivery |
| `server/export.ts` | CSV/HTML export functions |
| `server/sitemap.ts` | Dynamic sitemap generation |
| `server/compression.ts` | Caching, security headers |
| `server/ore-to-kroner-migration.ts` | Startup data migration |
| `server/logger.ts` | Structured logging |
| `server/dataforseo.ts` | DataForSEO API client |

---

## 14. Monitoring & Health

### Health Endpoint
```
GET /api/health (no auth required)
```
Returns: `{ status, uptime, dbConnected, timestamp }`
Returns 503 if database is unreachable.

### Graceful Shutdown
SIGTERM/SIGINT triggers:
1. Stop scheduler
2. Close HTTP server
3. Close database pool
4. Force exit after 10s timeout

### Uncaught Exception Handler
Logs critical errors and triggers graceful shutdown.

---

## 15. Security

- **Session auth**: bcrypt password hashing (cost 12), secure cookies, session regeneration on login
- **HMAC webhooks**: SHA-256 signature verification for WooCommerce + outbound webhooks
- **Rate limiting**: Per-IP and per-API-key limits
- **Security headers**: X-Content-Type-Options, X-Frame-Options, HSTS, CSP, Referrer-Policy, Permissions-Policy
- **Magic links**: crypto.randomBytes(32), SHA256 hashing, 72hr expiry, single-use
- **API keys**: SHA-256 hashed storage, prefix-only visible
- **Admin tracking exclusion**: Dual-layer (client + server) prevents admin activity pollution
- **Input validation**: Zod schemas on all API inputs
- **PII hashing**: All Facebook/Google CAPI data SHA-256 hashed
- **Timing-safe auth**: Constant-time comparison for password checks

---

## 16. Compliance

- Norwegian dietary supplement regulations
- EFSA-approved health claims only
- No medical claims
- GDPR-compliant data handling
- Customer data encryption for external APIs
