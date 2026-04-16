# Royal Tan Command Center

## Overview
Royal Tan (betakaroten.plus) is a luxury e-commerce platform based in Norway, specializing in subscription-based sales of the "Royal Tan" beta-carotene supplement. The platform is designed to maximize conversion and streamline business operations across four key interfaces: a public-facing website, an administrative dashboard (MatrixCORE Admin), an external ad partner portal (Vita Pura Ads Portal), and a simplified mobile admin interface. The project's vision is to leverage advanced AI for content generation, multi-platform ad tracking, customer intelligence, fraud detection, and an interactive voice-enabled AI assistant to drive sales and market dominance in the luxury supplement sector.

## User Preferences
- Preferred communication style: Simple, everyday language (Norwegian)

## System Architecture

### Frontend
- **Framework**: React 19 with TypeScript and Vite 7.
- **Styling**: Tailwind CSS v4, integrated with shadcn/ui (Radix-based). Public-facing pages feature a dark/gold luxury aesthetic, while the admin interface uses a white/stone palette with strict design guidelines (no rounded corners, no shadows, stone colors only, no blue accents).
- **State Management**: TanStack React Query.
- **Routing**: wouter.
- **Rich Text Editor**: Tiptap with over 15 extensions.
- **Data Visualization**: Recharts for charting.
- **Animations**: Framer Motion.
- **Drag & Drop**: @dnd-kit.
- **Video Processing**: Remotion.

### Backend
- **Runtime**: Node.js with Express and TypeScript (using tsx runner).
- **AI Integration**: Utilizes Anthropic Claude for content and ad generation, and OpenAI GPT-4o for the Orb AI assistant and advanced analytics. All AI calls are routed through a central `server/ai-provider.ts` module that provides automatic OpenAI GPT-4o fallback when Anthropic fails (credit exhaustion, rate limits, downtime). The system tracks the active provider, sends admin notifications on failures, and auto-recovers when Anthropic becomes available again. Norwegian error messages are used for all user-facing AI errors. The admin sidebar shows a live AI provider status indicator (`AIProviderStatus` component). For tool-use calls (reports), `safeAnthropicCall()` is used instead of `callAI()` since OpenAI fallback is not available for Anthropic-specific tool schemas.
- **Machine Learning**: TensorFlow.js for conversion prediction and ml-kmeans for visitor clustering.
- **Modular Structure**: Features 46 modular route files, 9 business logic services, 4 specialized engine files (analysis, playbook, strategy, orchestrator), and 5 job modules for scheduling.

### Data Storage
- **ORM**: Drizzle ORM integrated with PostgreSQL.
- **Schema**: Organized into 6 domain-specific files (`core`, `orders`, `content`, `marketing`, `system`, `intelligence`).
- **TypeScript Aliases**: `@/` maps to `client/src/` and `@shared/` maps to `shared/`.

### Core Features
- **E-commerce**: Single-product subscription model, automated order processing with fraud detection, WooCommerce integration for fulfillment, CLV and RFM analysis, abandoned cart recovery via SMS, and Norwegian phone/address lookup.
- **Tracking & Attribution**: Dual-layer system with visitor ID (fingerprint-based) and session ID. Integrates Meta Pixel and Conversions API (server-side fallback for ad-blockers), Google Ads and GA4 with Enhanced Conversions, and internal tracking for GeoIP, device, VPN detection, and multi-touch attribution. Includes partner tracking with impression pixels and click redirects.
- **AI Systems**:
    - **Orb AI Assistant**: GPT-4o powered admin copilot with 18+ tools, voice support, memory, and proactive notifications.
    - **Content Production**: Claude-based generation of Norwegian SEO articles, GEO-optimized with strategic CTAs and dual SEO+LLM scoring.
    - **Kreativt Verksted (Creative Studio)**: A 5-step AI-driven ad production wizard (Brief → Angles → Content → Production → Review) that composites real product photos onto AI-generated scenes.
    - **Annonsestudio Video Integration**: The 4-step Annonsestudio wizard (Vinklinger → Kopi → Grafikk → Preview) supports both image and video creation. Step 3 (Grafikk) has a Bilde/Video toggle. Video mode allows selecting template (Ken Burns, Story Ad, Product Hero), format (9:16, 1:1, 16:9), and duration (6s, 10s, 15s). Videos are rendered in the background using FFmpeg Ken Burns effect with text overlays (hook, headline, CTA from Step 2). Step 4 (Preview) shows video in platform mockups (VG, Facebook, Instagram, TikTok). Video variants are saved to campaigns with `adFormat: "video"` marking. Key files: `AdCreativeStudioTab.tsx`, `AdCreativeStudioTab-steps.tsx`, `AdCreativeStudioTab-preview.tsx`, `AdCreativeStudioTab-types.ts`.
    - **Creative Intelligence Engines**: A structured AI pipeline (`model-router`, `angle-engine`, `copy-engine`, `visual-engine`, `compliance-engine`, `critic-engine`, `orchestrator`) for sophisticated ad creative generation and optimization, ensuring EFSA compliance and brand consistency. Full system documentation at `docs/CREATIVE-INTELLIGENCE-SYSTEM.md`.
    - **Brand Gallery v2**: Intelligent media library with hierarchical categorization (8 categories with sub-categories), AI auto-analysis via `gallery-ai-engine.ts` (color extraction, quality scoring, object detection, tag suggestions), canonical reference system per angle, advanced gallery UI with grid/list views and bulk operations, and partner portal asset access.
    - **Multi-Motor Generation & Quality Gate**: Registry-pattern engine system supporting 4 image engines (gpt-image-1, flux-pro, ideogram-3, sd-3.5) and 2 video engines (kling, runway-gen4). Features GPT-4o vision-based quality evaluation on 6 axes (composition, brand match, product accuracy, technical quality, audience relevance, message match) with configurable threshold (default 70), auto-regeneration loop (max 3 attempts per engine, then switch), canonical product references, and admin UI for engine management and quality gate dashboard. Key files: `server/engines/generation-router.ts`, `server/engines/quality-gate-engine.ts`. DB tables: `generation_engines`, `quality_gate_evaluations`, `generation_attempts`.
    - **AI Visibility Dashboard**: Comprehensive monitoring of brand presence across AI search engines (GPT-4o, Claude) and traditional SERP. Tracks AI Visibility Score (0-100), Share of Voice, citation rates, brand mentions, competitor rankings, and SERP positions. Features multi-model LLM checking with neutral prompts, Brave SERP/image search, weekly automated checks via scheduler, AI-generated weekly summaries, and a dedicated admin dashboard under Analyse → AI-synlighet. Key files: `server/ai-visibility-engine.ts`, `server/routes/ai-visibility.ts`, `client/src/components/admin/AiVisibilityDashboard.tsx`. DB tables: `ai_visibility_snapshots`, `brand_mentions` (plus extended columns on `ai_citation_checks`).
    - **Ads Analysis**: GPT-4o-mini for campaign scoring and recommendations.
    - **Performance Analytics**: Demographic performance tracking (age, gender, region, device, placement), creative × audience performance matrix, creative fatigue detection, landing page attribution, AI-powered targeting suggestions, and automated weekly campaign reports with GPT-4o-mini analysis. Daily demographic sync scheduler with idempotency. Admin tab ("Ytelsesanalyse") and partner portal section.
    - **Rapportverkstedet**: Natural language to visual report generation via specialized tools.
    - **Prediction Engine**: Real-time conversion probability and visitor clustering using TensorFlow.js and K-Means.
- **Campaign Page Engine (Kampanjeside-motor)**: AI-powered generation of 3 template types (Conversion LP, Native Advertorial, Editorial Review) with dynamic `/lp/:slug` routing, section-based JSON rendering, message-match validation against ad copy, A/B variant duplication, UTM tracking, SEO metadata, and conversion element checks. Admin wizard at Markedsføring → Kampanjesider; partner portal integration at Partner → Kampanjesider. Engine at `server/engines/campaign-page-engine.ts`, routes at `server/routes/campaign-pages.ts`, renderer at `client/src/pages/landing/DynamicCampaignPage.tsx`.
- **Article → Campaign Automation**: When an article is published (manually or via autopilot), automatically generates a campaign draft with 2–3 AI-generated ad angles and copy text for Facebook and VG Native platforms. Creates campaign with `source="auto_article"` linked to the article. Admin receives a `campaign_draft_ready` notification. Drafts appear in KampanjerDashboard with a "Foreslått" badge and approve/reject actions. Configurable via Innstillinger → Kampanjeautomatikk (toggle + default platforms). Service: `server/services/campaign-draft-service.ts`. API: `GET /api/ads/suggested-campaigns`, `POST /api/ads/campaigns/:id/approve`, `POST /api/ads/campaigns/:id/reject`.
- **Admin Panel (MatrixCORE)**: Customizable dashboard, comprehensive modules for sales, articles, content automation (Autopilot), marketing (campaigns, A/B testing, Creative Studio, Kampanjesider), Creative Intelligence, ads partner management, and analytics.
- **Ads Partners System**: Admin-side partner and campaign management, with a dedicated external partner portal (`/partner`) branded for Vita Pura, offering campaign tracking, reports, and read-only access to approved brand gallery assets. URL Builder (`AdminUrlBuilder` component) is wired into three admin sections: Markedsføring, Kreativ Intelligens, and Ads Partners — all backed by live data from `/api/admin/url-builder/variants`. All AdsPartnersSeksjon sub-sections (Oversikt, Partnere & Kampanjer, Sporingsrapporter, AI Analyse) now fetch live data from `/api/admin/ads-partners/overview` — no mock data remains.
- **Content Pipeline (Autopilot)**: Automated content generation workflow from keyword research to publication, SEO scoring, and internal linking, with an AI memory system for continuous learning. Redesigned with 4-tab structure: Oversikt (Kanban board + calendar toggle + week summary), Søkeord & Planer, Innstillinger & AI-minne (combined settings and AI memory), and Resultater (performance table, AI suggestions, content experiments). Features unified pipeline status aggregating both ContentProposals and ContentPlanItems, Kanban board with 5 columns (Planlagt/Klar/Under arbeid/Til godkjenning/Publisert), AI experiment system for A/B testing content strategies (article length, tone, CTA, image style, frequency) with baseline capture, settings application, time-windowed metrics comparison, and automatic rollback, and proactive AI improvement suggestions. Image preview panel shows planned motif, composition, lighting, and source before generation; image regeneration available post-generation. New DB table: `content_experiments`. New endpoints: `/api/admin/pipeline/unified-status`, `/api/admin/pipeline/article-performance`, `/api/admin/pipeline/ai-suggestions`, CRUD for `/api/admin/content-experiments`. Routes: `server/routes/content-experiments.ts`. Frontend: `PipelineResultsTab.tsx`, experiment banner in `AutopilotSeksjon.tsx`, image preview in `ContentPipeline.tsx`.
- **Weekly Autopilot & Intelligent Targeting**: Configurable weekly scheduler that orchestrates full production flow (analysis → brief → asset generation → quality gate → review queue). Features intelligent targeting engine (demographic cross-referencing with creative DNA), segment-informed brief generation (RFM + visitor cluster data), production log (`autopilot_runs` table), admin review queue UI with bulk approve/reject, partner portal weekly report, and admin dashboard widget. Key files: `server/engines/autopilot-engine.ts`, `server/engines/targeting-engine.ts`, `server/routes/autopilot.ts`. DB tables: `autopilot_config`, `autopilot_runs`, `autopilot_review_items`.
- **Review System**: Product reviews (`/erfaringer`) with 3-step wizard (emoji recommendation using 3-value system, star rating for "Generell Opplevelse", interview interest), and video reviews (`/videoomtale`) with submission form (personal details, social media link, terms acceptance, age confirmation). Features 100kr reward for text reviews, 500kr gift card for approved video reviews, `.mov` support with 100MB upload limit, server-side validation, review terms page (`/vilkar-produktomtaler`), email integration (order confirmation review CTA, review request with video link, video approval email), and admin review management. Schema: `productReviews` and `videoReviews` tables with interview fields (`interviewInterest`, `interviewPhone`, `interviewPreferredTime`).
- **Real-Time Capabilities**: WebSocket server for broadcasting real-time events (new orders, visitors, content, fraud alerts, Orb notifications) and OpenAI Realtime API for Orb's voice capabilities.

## External Dependencies

### Third-Party Services
- **PostgreSQL**: Primary database.
- **Anthropic Claude**: AI for content and ad generation.
- **OpenAI GPT-4o**: AI for Orb assistant and advanced analytics.
- **WooCommerce**: E-commerce fulfillment and order synchronization.
- **Facebook CAPI**: Conversion tracking and ad performance.
- **Google Ads API**: Enhanced conversions and performance data.
- **Google Analytics 4**: Web traffic analytics.
- **Google Search Console**: SEO ranking and performance.
- **DataForSEO**: Keyword research.
- **Resend**: Transactional email services.
- **Twilio**: SMS for abandoned cart recovery.
- **Brave Search**: Web search functionality for Orb AI.
- **Pexels**: Stock images for content generation.
- **Object Storage**: Media asset management.

### Key NPM Packages
- **UI Components**: `@radix-ui/*`, `lucide-react`, `recharts`, `react-filerobot-image-editor`, `framer-motion`, `@dnd-kit/*`, `cmdk`.
- **Editor**: `@tiptap/*`.
- **Database**: `drizzle-orm`, `drizzle-zod`, `pg`, `connect-pg-simple`.
- **Image/Video Processing**: `sharp`, `remotion`, `@remotion/renderer`, `fluent-ffmpeg`.
- **AI/ML**: `@anthropic-ai/sdk`, `openai`, `@tensorflow/tfjs`, `ml-kmeans`.
- **Security**: `bcryptjs`, `express-rate-limit`, `dompurify`.
- **PDF Generation**: `pdfkit`.
- **Web Scraping**: `puppeteer`.
- **Geo/Device Detection**: `geoip-lite`, `ua-parser-js`.
- **File Uploads**: `@uppy/core`, `@uppy/aws-s3`, `multer`.
- **Data Export**: `archiver`, `xlsx`.