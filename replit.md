# Betakaroten.plus - Royal Tan Command Center

## Overview

Betakaroten.plus is a full-stack web application for managing the Royal Tan betakaroten subscription service. It provides a luxury dark/gold aesthetic with a comprehensive admin panel, "MatrixCORE," which serves as the central hub for content production, analytics, marketing, and e-commerce. The project's core purpose is to be the single source of truth for all business operations, integrating advanced AI and data-driven strategies to maximize market potential and growth. Key capabilities include an AI Content Production Pipeline with cold start and auto-tuning, self-learning analytics, a Content Intelligence Engine, and intent-based article templates.

## User Preferences

Preferred communication style: Simple, everyday language.

## System Architecture

### Frontend
- **Framework**: React 18 with TypeScript, Vite
- **Routing**: Wouter
- **Styling**: Tailwind CSS v4, custom dark/gold luxury theme for public pages. Admin panel utilizes a white/stone palette with `shadcn/ui` (Radix UI-based), adhering to strict design rules (e.g., no rounded corners, no shadows, stone palette only).
- **State Management**: TanStack React Query
- **Animations**: Framer Motion

### Backend
- **Runtime**: Node.js with Express, RESTful API
- **AI Integration**: Anthropic Claude for content generation, OpenAI GPT-4o for "Orb AI" (unified AI assistant with ~55 tools covering campaigns, creative studio, orders, partners, newsletters, analytics, media library, content pipeline, fraud, SEO, and system management — brand-aware prompts with web research and confirm-action pattern for destructive operations).
- **Modular Routes**: Organized into 15 distinct modules (e.g., content, orders, analytics).

### Data Storage
- **ORM**: Drizzle ORM with PostgreSQL
- **Schema**: Modularized under `shared/schema/` into 5 domain files (core, orders, content, marketing, system), barrel-exported from `shared/schema.ts`.
- **Storage**: Modularized under `server/storage/` into 5 domain files (core, orders, content, marketing, system) + types.ts for IStorage interface. Barrel composition in `server/storage.ts` delegates to standalone functions via class property assignment.

### Mobile Portal (PWA)
- Mobile-optimized, module-based access for external users with separate session management. Features KPI threshold-based alerts via email.

### Core Features and Design Decisions
- **E-commerce Funnel**: Single-product, conversion-focused.
- **AI Content Management System**: Automated article generation, outlining, topic proposals, and auto-improvement via Claude. Includes scheduled production with variations, auto-linking, and SEO/LLM scoring.
- **Comprehensive Analytics**: Tracks page views, sessions, conversions, UTMs, visitor profiles, funnel visualization, customer journey, cohort analysis, and multi-touch attribution.
- **E-Commerce Intelligence**: Fraud engine (risk scoring, IP velocity, address alias detection), CLV/RFM analysis, behavioral tracking. WooCommerce integration with webhook-based sync.
- **Article Management**: Supports soft-delete with `deletedAt` for content, with restore and permanent delete options.
- **Tracking**: Client-side (purchase, checkout) and server-side (Enhanced Conversions) Google Ads & GA4 tracking. Admin activity is excluded from analytics.
- **Admin Panel**: Secure, role-based access control (RBAC), dashboards, content/order management, customer intelligence, fraud review, marketing tools, and a notification center.
- **Scheduled Content Production**: Full-auto pipeline with monthly planning, keyword research, auto-generation, AI feedback, and budget/ROI tracking.
- **AI Memory System**: Continuous learning from feedback rules.
- **A/B Testing**: System for headline/CTA variants with impression and conversion tracking.
- **Facebook Ads Manager Integration**: Admin tool for campaign creation with AI assistance.
- **Fraud Engine v2**: Enhanced fraud detection with lowered thresholds, customer blocking, subscription velocity checks, and detailed investigation views.
- **MarkedsføringsSenter**: Marketing hub for experiments, AI strategy, knowledge base, and product economics.
- **SEO & Search Integration**: Dynamic sitemap index and `robots.txt`, JSON-LD structured data, SEO tools (keyword tracking, Core Web Vitals, audit engine with auto-fix), Google Search Console integration, IndexNow, and `llms.txt` for AI search.
- **Content Autopilot Pipeline**: Dual-track system (pillar and research) for automated content generation with an approval workflow.
- **Layer 3 Performance Memory**: AI analyzes top-performing articles to generate feedback rules.
- **Rank Tracking**: Daily keyword position tracking via DataForSEO.
- **Keyword → Revenue Attribution**: Links keyword rankings to article performance and order revenue.
- **Auto Article Refresh**: Weekly scheduler identifies weak articles, generates refreshed content, and sends for review.
- **Production Wizard**: 6-step AI setup for automatic article production, leveraging analytics data for recommendations.
- **Keyword Research Engine**: AI-driven keyword discovery with opportunity scoring and deduplication.
- **InnholdTab Redesign**: Enhanced article cards with SEO scores, revenue attribution, and visual cues.
- **Image Pipeline**: AI-first image generation via Claude-prompted gpt-image-1, with Pexels API fallback. Includes prompt learning from user feedback.
- **Pexels Media Panel**: Admin panel for searching and selecting Pexels stock photos/videos.
- **Calendar & Full Pipeline Automation**: Interactive content calendar, auto-publish toggle, and "Kjør hele løpet" button for full automation of article stages.
- **Abandoned Cart Recovery**: Email and SMS recovery for partial form submissions.
- **Dashboard Command Center**: 5-KPI stripe, system health, event stream, and AI-powered goals & progress system.
- **Real-Time Dashboard**: WebSocket server (`/ws`) broadcasting `order:new`, `order:status_changed`, `visitor:new`, `fraud:alert`, `system:event`, and `content:published` events. Client `useWebSocket` hook with exponential backoff reconnect, ping/pong keepalive, and React Query invalidation. Live pulse indicator and widget highlight animations on incoming events.
- **Orb AI Real-Time Voice-to-Voice**: OpenAI Realtime API integration via WebSocket relay (`/ws/orb-realtime`). Server-side relay (`server/orb-realtime.ts`) connects browser ↔ server ↔ OpenAI Realtime API with session authentication, VAD (Voice Activity Detection), and all 18+ tools registered as Realtime function calls. Frontend (`OrbWidget.tsx`) streams PCM16 audio via AudioContext/ScriptProcessor, plays response audio in real-time, supports interruption (user can speak while Orb speaks), and toggles between "Live" (realtime) and "Tekst" (sequential fallback) modes. Fallback to existing sequential flow if Realtime API fails.
- **Orb AI UI Highlighting**: Visual guidance system where Orb can highlight UI elements with pulsating gold borders. Uses `data-orb-id` attributes on KPI cards (orb-kpi-revenue, orb-kpi-organic, orb-kpi-conversion, orb-kpi-cancellation, orb-kpi-subscriptions), navigation (orb-nav-*), panels (orb-panel-system-health, orb-panel-orders), charts (orb-chart-trend), and tables (orb-table-orders, orb-table-articles, orb-table-attribution). Backend `highlight_ui` tool allows AI to trigger sequential highlights. OrbHighlightOverlay component renders fixed overlay with CSS pulse animation. Orb moves toward highlighted elements via spring animation.
- **Customizable Dashboard Layout**: Drag-and-drop widget reordering (native HTML5 DnD), show/hide toggle per widget, layout persisted to `dashboard_settings` via admin settings API, and reset-to-default button. 10 widget sections: KPI, system-health, action-items, order-status, goals, traffic-sources, trends-funnel, journeys, quick-actions, ai-recommendations.
- **Admin Navigation Restructure**: Consolidated tabs into 12 logical sections with SubNavs.
- **AdvancedAnalyticsTab Visualizations**: Recharts visualizations for traffic, demographics, and behavioral data.
- **Hypothesis-Driven Cross-Platform Retargeting System**: Closed-loop system for identifying drop-off reasons and optimizing retargeting. Includes Google Enhanced Conversions & Customer Match, Meta Custom Audiences, Dropout Analyzer, Prediction Engine (ML clustering & conversion probability), Exit-Intent AI Chat, and deficit-based retargeting landing pages.
- **Kampanjeanalyseverktøy og Annonsestudio**: Campaign management wizard, impression pixel, public shareable reports, platform-specific UTM templates, and a 4-step ad studio with AI-generated angles, platform-specific copy, and graphics.
- **Kreativt Verksted (Creative Studio)**: Full 5-step wizard replacing the old Annonsestudio in the admin panel's Markedsføring section. Frontend component: `KreativtVerkstedTab.tsx`. Steps: (1) Brief — campaign name, target audience, message, multi-platform selection (Meta/VG/Google/Snapchat/TikTok), media type, variant count slider (1-4), tone selector; (2) Vinkler — AI-generated angle cards with emoji, hook, description, platform recommendations, multi-select up to variant count; (3) Innhold — per-variant tabs with per-platform text editing, real-time character count indicators (green/red), visual direction (image style, scene description, product angle); (4) Produksjon — progress bars per asset, 3-stage image pipeline visualization (scene → composite → final), edit/regenerate buttons; (5) Review — side-by-side variant comparison grid, platform mockups (reuses AdPreviewMockup), approve/reject/regenerate per variant, save-to-campaign dialog, ZIP export. Backend: Database tables: `creative_projects` (briefs, status), `creative_assets` (per-platform images/videos), `product_reference_images` (uploaded product photos with auto background removal). Image pipeline: AI scene generation via gpt-image-1, sharp-based product overlay with gaussian shadow, AI harmonization via OpenAI images.edit. Supports 3 platform formats: Meta Feed (1080×1080), Stories/TikTok (1080×1920), VG Native/Google Display (1200×627). Routes under `/api/admin/studio/`. Campaign integration via `studioProjectId` on `adCreatives`, save-to-campaign with auto UTM tracking, ZIP export of approved assets per platform, project overview with campaign links, and "Kreativt Verksted" badge on studio-created variants in ads manager.
- **Kreativt Verksted — Bilderedigering**: Integrated image editor (Filerobot Image Editor) in the Annonsestudio with Royal Tan dark theme. Features: crop presets for ad platforms (1:1, 9:16, 16:9, 1200×627, 1200×628), adjustments (brightness, contrast, saturation, warmth, blur), filters, text overlay (Playfair Display, Inter fonts), annotation tools (arrows, rectangles, ellipses). AI-powered actions: background removal, quality enhancement, and brand harmonization via gpt-image-1. Save to Object Storage with export to all platform formats (sharp). Component: `ImageEditorModal.tsx`, endpoints: `/api/admin/studio/{remove-background,upscale,harmonize,save-edited-image,export-all-formats}`.
- **Admarket.no VG Native Data Agent**: Scraper module to pull VG Native campaign data.
- **Changelog System**: "Hva er nytt" button in sidebar with badge, modal showing versioned changelog entries from `client/src/data/changelog.json`, with localStorage-based read tracking.
- **Global Search (Cmd+K)**: Admin-wide search overlay for quick navigation, order/article/customer lookup with debounced API search and recent search history.
- **PDF Report Export**: Server-side PDF generation (pdfkit) for dashboard, orders, and campaign reports with branded formatting.
- **Tooltip Documentation System**: Central tooltip definitions (`client/src/lib/admin-tooltips.ts`) with ⓘ info icons at section headings.
- **Welcome Modal**: First-visit onboarding modal with overview of main admin features.
- **Partner KPI Dashboard**: External partner dashboard at `/partner` for collaboration partners (e.g., VG Native, influencers, agencies). Partners log in with email/password and see KPI metrics filtered by their assigned UTM sources: visitors, page views, conversions, conversion rate, revenue, pages/session, time on page, bounce rate. Includes daily trend chart, conversion funnel, top landing/content pages, and campaign overview. Admin manages partners in Markedsføring → Partnere with UTM source assignment. Dark/gold Royal Tan theme, responsive design.
- **Kreativt Verksted — Video Studio**: Video generation and editing capabilities for ad creatives. Includes 3 Remotion video templates (ProductHero, StoryAd, SplitScreen), Ken Burns effect rendering via FFmpeg, video trimming and merging with fade/slide transitions, and support for all platform formats (9:16 TikTok/Stories/Reels, 16:9 YouTube/VG, 1:1 Meta Feed). Async job processing with status tracking. API routes under `/api/admin/studio/*`.

## External Dependencies

### Third-Party Services
- **Database**: PostgreSQL
- **AI Services**: Anthropic Claude, OpenAI GPT-4o
- **Email**: Resend
- **SMS**: Twilio
- **Search API**: Brave Search API
- **SEO Data**: DataForSEO
- **Stock Media**: Pexels API
- **Marketing Automation**: Make.com/Zapier/n8n
- **Google Services**: Google Ads API, Google Search Console API
- **Object Storage**: For generated media assets.

### Key NPM Packages
- **UI**: `@radix-ui/*`, `lucide-react`, `embla-carousel-react`, `recharts`, `react-filerobot-image-editor`
- **Editor**: `@tiptap/*`
- **Forms**: `react-hook-form`, `@hookform/resolvers`, `zod`
- **Database**: `drizzle-orm`, `drizzle-zod`, `connect-pg-simple`
- **Image Processing**: `sharp`
- **Analytics Utilities**: `geoip-lite`, `ua-parser-js`
- **Security**: `dompurify`, `bcryptjs`, `express-rate-limit`
- **PDF Generation**: `pdfkit`
- **Machine Learning**: `ml-kmeans`, `@tensorflow/tfjs`
- **Web Scraping**: `puppeteer`
- **Video**: `remotion`, `@remotion/renderer`, `@remotion/cli`, `fluent-ffmpeg`

### Replit Integration
- **Plugins**: `@replit/vite-plugin-runtime-error-modal`, `@replit/vite-plugin-cartographer`, `@replit/vite-plugin-dev-banner`, `vite-plugin-meta-images`.