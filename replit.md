# Betakaroten.plus - Royal Tan Command Center

## Overview

Betakaroten.plus is a full-stack web application designed to manage the Royal Tan betakaroten subscription service. It features a luxury dark/gold aesthetic for public pages and a comprehensive admin panel, "MatrixCORE," serving as the central hub for all business operations. The project integrates advanced AI and data-driven strategies for content production, analytics, marketing, and e-commerce, aiming to be the single source of truth for maximizing market potential and growth. Key capabilities include an AI Content Production Pipeline, self-learning analytics, a Content Intelligence Engine, and intent-based article templates.

## User Preferences
Preferred communication style: Simple, everyday language.

## System Architecture
### Frontend
- **Framework**: React 18 with TypeScript, Vite
- **Styling**: Tailwind CSS v4 with a custom dark/gold luxury theme for public pages. The admin panel uses a white/stone palette with `shadcn/ui`, adhering to strict design rules.
- **State Management**: TanStack React Query

### Backend
- **Runtime**: Node.js with Express, RESTful API
- **AI Integration**: Anthropic Claude for content generation, OpenAI GPT-4o for "Orb AI" (a unified AI assistant with extensive tools covering campaigns, creative studio, orders, analytics, and more).
- **Modular Routes**: Organized into 15 distinct modules.

### Data Storage
- **ORM**: Drizzle ORM with PostgreSQL
- **Schema**: Modularized into 5 domain files (core, orders, content, marketing, system).

### Core Features and Design Decisions
- **E-commerce Funnel**: Single-product, conversion-focused.
- **AI Content Management System**: Automates article generation, outlining, topic proposals, and auto-improvement. Includes scheduled production, auto-linking, and SEO/LLM scoring.
- **Comprehensive Analytics**: Tracks page views, conversions, visitor profiles, funnel visualization, cohort analysis, and multi-touch attribution. Includes GA4 (Google Analytics 4) integration for cross-referencing internal tracking with GA4 metrics (sessions, bounce rate, avg session duration, pages/session). GA4 data is synced daily via `server/scheduler/analytics-jobs.ts` and cached in `ga4_daily_cache` table. The GSC OAuth flow (`/api/auth/gsc/authorize`) requests both `webmasters.readonly` and `analytics.readonly` scopes.
- **E-Commerce Intelligence**: Features a fraud engine, CLV/RFM analysis, behavioral tracking, and WooCommerce integration.
- **Admin Panel**: Secure, role-based access control (RBAC), with dashboards, content/order management, customer intelligence, fraud review, and marketing tools.
- **Orb AI Real-Time Voice-to-Voice**: Integrates OpenAI Realtime API via WebSocket for real-time voice interaction, supporting VAD and function calls across 18+ tools.
- **Orb AI UI Highlighting**: Visual guidance system allowing Orb to highlight UI elements with pulsating gold borders for user guidance.
- **Customizable Dashboard Layout**: Drag-and-drop widget reordering and visibility toggles, with layout persistence and a reset-to-default option.
- **Kreativt Verksted (Creative Studio)**: A 5-step AI-powered wizard for ad creative production, handling multi-platform selection, angle generation, content production, image generation, and review. Includes an integrated image editor with AI actions like background removal and brand harmonization.
- **Vita Pura Ads Portal**: Full partner portal at `/partner` with sidebar navigation, Vita Pura branding, and 6 sections: Oversikt (KPI dashboard), Kampanjer (drill-down from campaign to adset to variant), Ads Builder (write-only variant creation), URL Builder (tracking URLs and pixel snippets), Rapporter (detailed reporting with filters), and AI Analyse (automated scoring 0-100 with recommendations). Access control: read-only vs read/write per campaign via `campaignAccess` JSONB field. Frontend: `client/src/pages/partner/`. API: `/api/partner/portal/*` endpoints in `server/routes/partner.ts`.
- **Ads Partners Tracking Infrastructure**: Full ad tracking system with ad_sets (native/display/content formats), campaign landing pages for LP testing, click tracking (click_events), and impression tracking with deduplication. Includes tracking URL builder, 1x1 pixel endpoint (`/api/t/px/:variantId`), and click redirect endpoint (`/api/t/c/:clickId`). Routes in `server/routes/ad-tracking.ts`.
- **Real-Time Dashboard**: Utilizes a WebSocket server for broadcasting live events like `order:new`, `visitor:new`, and `content:published`, with client-side real-time updates and animations.
- **Changelog System**: In-app changelog with versioned entries and read tracking.
- **Global Search**: Admin-wide search overlay for quick navigation and data lookup.
- **PDF Report Export**: Server-side PDF generation for various reports with branded formatting.
- **Video Studio**: Video generation and editing capabilities for ad creatives, including Remotion templates, Ken Burns effect, trimming, and merging for various platform formats.
- **Scheduled Content Production**: A full-auto pipeline managing monthly planning, keyword research, auto-generation, AI feedback, and budget/ROI tracking.
- **AI Memory System**: Enables continuous learning from feedback rules.
- **A/B Testing**: Supports headline/CTA variants with impression and conversion tracking.
- **SEO & Search Integration**: Includes dynamic sitemap index and `robots.txt`, JSON-LD structured data, SEO tools (keyword tracking, Core Web Vitals, audit engine with auto-fix), Google Search Console integration, IndexNow, and `llms.txt`.
- **Image Pipeline**: AI-first image generation via Claude-prompted gpt-image-1, with Pexels API fallback.
- **Hypothesis-Driven Cross-Platform Retargeting System**: A closed-loop system for optimizing retargeting based on drop-off reasons, including Google Enhanced Conversions, Meta Custom Audiences, and an Exit-Intent AI Chat.
- **Rapportverkstedet (AI Report Builder)**: Admin writes a natural language request and a Claude-powered agent autonomously collects data using 10 specialized tools, then generates a visual report with KPI cards, charts (line/bar/pie via Recharts), tables, callouts, and written analysis. Reports are saved, can be refreshed, and streamed progressively via SSE. Located in Analyse → Rapporter. Backend: `server/routes/reports.ts`, Frontend: `client/src/components/admin/ReportBuilder.tsx`.
- **Ads Partner Reports & AI Analysis**: Aggregated tracking reports for ad campaigns filtered by partner/campaign/adset/variant/landing page/period. Admin endpoints at `/api/ads-reports/*` and partner-restricted endpoints at `/api/partner/ads-reports/*`. Includes AI-powered analysis (OpenAI gpt-4o-mini) with scoring (0-100), ranking, and actionable recommendations. 15-minute cache. Backend: `server/routes/ads-partner-reports.ts`, `server/services/ads-partner-report-service.ts`, `server/services/ads-ai-analysis-service.ts`.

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
- **Google Services**: Google Ads API (full OAuth flow with account selector, 3x daily sync at 07/12/19), Google Search Console API (OAuth flow)
- **Object Storage**: For media assets.

### Key NPM Packages
- **UI**: `@radix-ui/*`, `lucide-react`, `recharts`, `react-filerobot-image-editor`
- **Database**: `drizzle-orm`, `drizzle-zod`
- **Image Processing**: `sharp`
- **Security**: `bcryptjs`, `express-rate-limit`
- **PDF Generation**: `pdfkit`
- **Machine Learning**: `ml-kmeans`, `@tensorflow/tfjs`
- **Web Scraping**: `puppeteer`
- **Video**: `remotion`, `@remotion/renderer`, `@remotion/cli`, `fluent-ffmpeg`
