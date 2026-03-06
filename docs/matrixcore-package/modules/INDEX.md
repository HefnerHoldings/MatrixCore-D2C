# MatrixCORE — Module Index

> Royal Tan / betakaroten.plus
> Modular architecture — install only what you need

---

## Quick Start

1. Always install **Core** first — it is required by every other module
2. Pick the modules you need from the table below
3. Follow each module's `README.md` for setup instructions
4. Register the module's routes and scheduler jobs in `server/routes.ts` and `server/scheduler/index.ts`

---

## Module Overview

| # | Module | Folder | Description | Extra Env Vars |
|---|--------|--------|-------------|---------------|
| 1 | **Core** | `core/` | Database, storage, auth, schema, shared UI, admin shell, scheduler framework | `DATABASE_URL`, `SESSION_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD` |
| 2 | **Content Engine** | `content-engine/` | AI article generation (Claude), image pipeline, SEO scoring, internal linking, content plans, editor | `ANTHROPIC_API_KEY`, `PEXELS_API_KEY`, `OPENAI_API_KEY` |
| 3 | **Marketing & Ads** | `marketing-ads/` | Facebook CAPI, Google Ads, Meta Ads, keyword research, AI strategist, A/B testing, campaigns | `FB_ACCESS_TOKEN`, `FB_PIXEL_ID`, `GOOGLE_ADS_*` (4), `META_ADS_*` (2), `DATAFORSEO_*` (2) |
| 4 | **E-commerce** | `ecommerce/` | WooCommerce sync, order management, fraud engine, abandoned cart, delayed conversions | `WOOCOMMERCE_URL`, `WOOCOMMERCE_KEY`, `WOOCOMMERCE_SECRET`, `WOOCOMMERCE_WEBHOOK_SECRET` |
| 5 | **Analytics & Tracking** | `analytics-tracking/` | Visitor tracking, traffic classification, UTM capture, visitor scoring, analytics dashboards | None |
| 6 | **Prediction & ML** | `prediction-ml/` | TensorFlow.js neural net, dropout analyzer, auto-tuning, cold-start, RFM segmentation | None (requires `@tensorflow/tfjs-node`) |
| 7 | **Communication** | `communication/` | Email (Resend), SMS (Twilio), webhooks, newsletter management, support | None (uses Replit connectors) |
| 8 | **Kaptein AI** | `kaptein-ai/` | AI admin assistant with context-awareness, proactive suggestions, tool-calling | `OPENAI_API_KEY` |
| 9 | **Reviews** | `reviews/` | Product review pipeline, moderation, display components | None |
| 10 | **Public Site** | `public-site/` | All public-facing pages, landing pages, design system, media assets | None |

---

## Dependency Matrix

```
Module              │ Depends On
────────────────────┼──────────────────────────────
Core                │ (none — foundation)
Content Engine      │ Core
Marketing & Ads     │ Core
E-commerce          │ Core
Analytics & Tracking│ Core
Prediction & ML     │ Core
Communication       │ Core
Kaptein AI          │ Core
Reviews             │ Core
Public Site         │ Core
```

Each module includes copies of any cross-module files it needs (e.g. `fbTracking.ts`, `AiMarkdown.tsx`), so every module is fully self-contained when combined with Core. No module requires installing another optional module.

### Visual Dependency Graph

```
                    ┌──────────┐
                    │   CORE   │
                    └────┬─────┘
                         │
   ┌────────┬────────┬───┼───┬────────┬──────────┐
   │        │        │   │   │        │          │
┌──▼───┐ ┌──▼───┐ ┌─▼─┐ │ ┌─▼────┐ ┌─▼──────┐ ┌▼────────┐
│Cont. │ │Market│ │E- │ │ │Pred. │ │Communi-│ │Public   │
│Engine│ │& Ads │ │com│ │ │& ML  │ │cation  │ │Site     │
└──────┘ └──────┘ └───┘ │ └──────┘ └────────┘ └─────────┘
                        │
              ┌─────────┼─────────┐
              │         │         │
         ┌────▼───┐ ┌───▼──┐ ┌───▼───┐
         │Analyti-│ │Kapt. │ │Reviews│
         │cs &    │ │AI    │ │       │
         │Tracking│ └──────┘ └───────┘
         └────────┘
```

All modules depend only on Core. Each module bundles any shared
utility files it needs, so they are independently installable.

---

## File Counts Per Module

| Module | Server Files | Client Files | Total Files |
|--------|-------------|-------------|-------------|
| Core | 17 | 90+ | 115 |
| Content Engine | 13 | 38 | 51 |
| Marketing & Ads | 14 | 20 | 34 |
| E-commerce | 8 | 11 | 19 |
| Analytics & Tracking | 5 | 12 | 17 |
| Prediction & ML | 7 | 2 | 9 |
| Communication | 4 | 7 | 11 |
| Kaptein AI | 5 | 2 | 7 |
| Reviews | 1 | 2 | 3 |
| Public Site | 0 | 69 | 69 |

---

## Recommended Configurations

### Minimal (Content-only blog)
- Core + Content Engine + Public Site

### Standard (E-commerce with content)
- Core + Content Engine + E-commerce + Analytics & Tracking + Public Site

### Full (Everything)
- All 10 modules

### Marketing-focused
- Core + Marketing & Ads + Analytics & Tracking + Communication + Public Site

---

## Integration Steps

For each module you want to add:

1. Copy the module's `server/` files into your project's `server/` directory
2. Copy the module's `client/` files into your project's `client/src/` directory
3. Register routes in `server/routes.ts` by importing and calling the module's register function
4. Register scheduler jobs in `server/scheduler/index.ts` if the module includes scheduler files
5. Add required environment variables
6. Run `npx drizzle-kit push` to update database schema (tables are defined in Core's `shared/schema.ts`)
7. Restart the application

See each module's `README.md` for specific setup instructions.
