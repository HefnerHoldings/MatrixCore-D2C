# Betakaroten.plus - Royal Tan Command Center

## Overview

Betakaroten.plus is a full-stack web application for managing the Royal Tan betakaroten subscription service. It features a luxury dark/gold aesthetic with a comprehensive admin panel, "MatrixCORE," designed for content production, analytics, marketing, and e-commerce. Key capabilities include an AI Content Production Pipeline with cold start and auto-tuning, self-learning analytics with daily rank tracking, a Content Intelligence Engine, and intent-based article templates. The project aims to be the single source of truth for all business operations, integrating advanced AI and data-driven strategies for market potential and growth.

## User Preferences

Preferred communication style: Simple, everyday language.

## System Architecture

### Frontend
- **Framework**: React 18 with TypeScript, Vite
- **Routing**: Wouter
- **Styling**: Tailwind CSS v4, custom dark/gold luxury theme for public pages, white/stone palette for admin panel (`shadcn/ui` based on Radix UI). Strict design rules for admin: no rounded corners (except default 4px), no shadows, stone palette only, no blue accents (except platform brand colors), flat KPI cards and badges.
- **State Management**: TanStack React Query
- **Animations**: Framer Motion

### Backend
- **Runtime**: Node.js with Express, RESTful API
- **AI Integration**: Anthropic Claude for content generation and various AI features; OpenAI GPT-4o with tool-calling for the unified AI chat "AI Kommandosentral."
- **Modular Routes**: 15 modules for distinct functionalities like content, orders, analytics, and admin.
- **AI Kommandosentral**: Unified AI chat with 26 tools, brand-aware system prompt, web research via Brave Search API.

### Data Storage
- **ORM**: Drizzle ORM with PostgreSQL
- **Schema**: Comprehensive for tracking, content management, AI memory, audience sync, and Kaptein AI assistant.

### Mobile Portal (PWA)
- **Features**: Mobile-optimized, module-based access for external users.
- **Authentication**: Separate session management for portal users.
- **Alerts**: KPI threshold-based alerts via scheduler, email notifications.

### Core Features and Design Decisions
- **E-commerce Funnel**: Single-product, conversion-focused funnel.
- **AI Content Management System**: Automated article generation, outlining, topic proposals, and auto-improvement loops via Claude integration. Includes scheduled production with style/length/image variations, auto internal/external linking, and SEO/LLM scoring.
- **Comprehensive Analytics**: Tracking of page views, sessions, conversions, UTM parameters, visitor profiles (device, browser, OS, IP geolocation). Includes funnel tracking, customer journey visualization, cohort analysis, geographic distribution, and multi-touch attribution.
- **E-Commerce Intelligence**: Fraud engine (risk scoring, IP velocity, address alias detection), CLV/RFM analysis, behavioral tracking (scroll depth, CTA clicks, exit intent). WooCommerce integration with webhook-based sync and conversion gating for high-risk customers and bulk order actions (approve/reject/retry).
- **Article Soft-Delete**: Articles support soft-delete with `deletedAt` timestamp. Deleted articles are hidden from public and admin views by default, accessible via "Slettet" filter in Innhold tab. Supports undo-toast (8s window), restore, and permanent delete with confirmation dialog.
- **Google Ads & GA4 Tracking**: Client-side (purchase, checkout, view_item) and server-side (Enhanced Conversions) tracking.
- **Admin Panel**: Secure, role-based access control (RBAC) with five predefined roles, dashboards, content management, order management, customer intelligence, fraud review, and marketing tools. Includes a notification center (varslingssentral) in the sidebar header with bell icon, unread badge, and dropdown panel for fraud flags, WooCommerce errors, article reviews, and other system events.
- **Scheduled Content Production**: Full-auto pipeline with monthly planning, keyword research, auto-generation, AI feedback rules, and budget/ROI tracking per article.
- **AI Memory System**: Continuous learning from feedback rules stored in `ai_feedback_rules` table.
- **A/B Testing**: System for headline/CTA variants, impression tracking, and conversion tracking with admin UI.
- **Facebook Ads Manager (Split-Screen Builder)**: Admin tab for campaign creation with AI chat assistance for form auto-population. Supports various copy frameworks and performance tracking.
- **Customer Detail Dialog Redesign**: Enhanced UI for customer information in the admin panel.
- **Content Cost Auto-Tracking**: Records Claude API and image costs per article for budget and ROI analysis.
- **Fraud Engine v2**: Lowered threshold, customer blocking enforcement, subscription velocity checks, and blocked conversion events for fraud-held orders. Includes detailed investigation view with customer order history, diff highlighting, and AI assessment.
- **Action Items**: Dashboard panel for pending reviews and fraud-held orders.
- **Admin Tracking Exclusion**: Client-side and server-side mechanisms to prevent admin activity from polluting analytics.
- **MarkedsføringsSenter**: Marketing hub with sections for experiments, AI strategy, knowledge base, and product economics.
- **Sitemap Index Architecture**: Dynamic sitemap index with sub-sitemaps for pages, blog, categories, images, and video. Dynamic `robots.txt`.
- **Structured Data (JSON-LD)**: Product, WebSite, Organization, Article, HowTo, BreadcrumbList schemas.
- **SEO Tools**: Keyword tracking, Core Web Vitals, internal link overview, SEO Audit Engine with 25+ checks and auto-fix capabilities. Google Search Console integration for performance data and URL inspection.
- **IndexNow Integration**: Auto-pushes content changes to search engines.
- **llms.txt for AI Search**: Curated Markdown file for AI search engines.
- **Dual-Track Content Strategy**: 6 article templates with distinct AI prompts and CTA strategies, balanced across content phases.
- **Conversion Readiness Score**: 8-criteria scoring for commercial articles.
- **Research Breadth**: Keyword research beyond betakaroten, covering related health and beauty topics.
- **In-Memory Job Queue**: Robust background job system for image generation, AI writing, email, and WooCommerce sync with retries and concurrency limits.
- **Admin Audit Log**: Tracks critical admin actions.
- **Site Settings System**: Centralized, admin-editable brand configuration.
- **Database Performance Indexes**: Optimized for common queries.
- **Badge Count Cache**: In-memory cache for badge counts to reduce database load.
- **Pipeline Cannibalization Guard**: Prevents generating content for existing keywords.
- **Content Autopilot Pipeline**: Dual-track system (pillar and research) for automatic content generation.
- **Content Approval Workflow**: Draft/pending review status for auto-generated content with admin approval.
- **Layer 3 Performance Memory**: AI analyzes top-performing articles to extract patterns and generate feedback rules.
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
- **Customizable Dashboard Layout**: Drag-and-drop widget reordering (native HTML5 DnD), show/hide toggle per widget, layout persisted to `dashboard_settings` via admin settings API, and reset-to-default button. 10 widget sections: KPI, system-health, action-items, order-status, goals, traffic-sources, trends-funnel, journeys, quick-actions, ai-recommendations.
- **Admin Navigation Restructure**: Consolidated tabs into 12 logical sections with SubNavs.
- **AdvancedAnalyticsTab Visualizations**: Recharts visualizations for traffic, demographics, and behavioral data.
- **Hypothesis-Driven Cross-Platform Retargeting System**: Closed-loop system for identifying drop-off reasons and optimizing retargeting. Includes Google Enhanced Conversions & Customer Match, Meta Custom Audiences, Dropout Analyzer, Prediction Engine (ML clustering & conversion probability), Exit-Intent AI Chat, and deficit-based retargeting landing pages.
- **Kampanjeanalyseverktøy og Annonsestudio**: Campaign management wizard, impression pixel, public shareable reports, platform-specific UTM templates, and a 4-step ad studio with AI-generated angles, platform-specific copy, and graphics.
- **Kreativt Verksted (Creative Studio)**: Full 5-step wizard replacing the old Annonsestudio in the admin panel's Markedsføring section. Frontend component: `KreativtVerkstedTab.tsx`. Steps: (1) Brief — campaign name, target audience, message, multi-platform selection (Meta/VG/Google/Snapchat/TikTok), media type, variant count slider (1-4), tone selector; (2) Vinkler — AI-generated angle cards with emoji, hook, description, platform recommendations, multi-select up to variant count; (3) Innhold — per-variant tabs with per-platform text editing, real-time character count indicators (green/red), visual direction (image style, scene description, product angle); (4) Produksjon — progress bars per asset, 3-stage image pipeline visualization (scene → composite → final), edit/regenerate buttons; (5) Review — side-by-side variant comparison grid, platform mockups (reuses AdPreviewMockup), approve/reject/regenerate per variant, save-to-campaign dialog, ZIP export. Backend: Database tables: `creative_projects` (briefs, status), `creative_assets` (per-platform images/videos), `product_reference_images` (uploaded product photos with auto background removal). Image pipeline: AI scene generation via gpt-image-1, sharp-based product overlay with gaussian shadow, AI harmonization via OpenAI images.edit. Supports 3 platform formats: Meta Feed (1080×1080), Stories/TikTok (1080×1920), VG Native/Google Display (1200×627). Routes under `/api/admin/studio/`.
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
- **AI Service**: Anthropic Claude, OpenAI GPT-4o
- **Email**: Resend
- **SMS**: Twilio
- **Search API**: Brave Search API
- **SEO Data**: DataForSEO (for rank tracking, keyword research)
- **Stock Media**: Pexels API
- **Marketing Automation**: Make.com/Zapier/n8n (for ad spend webhooks)
- **Google Services**: Google Ads API, Google Search Console API
- **Object Storage**: For storing generated images and other media assets.

### Key NPM Packages
- **UI**: `@radix-ui/*`, `lucide-react`, `embla-carousel-react`, `recharts`, `react-filerobot-image-editor`
- **Editor**: `@tiptap/*` (extensive set of extensions)
- **Forms**: `react-hook-form`, `@hookform/resolvers`, `zod`
- **Dates**: `date-fns`
- **Database**: `drizzle-orm`, `drizzle-zod`, `connect-pg-simple`
- **Image Processing**: `sharp`
- **Analytics Utilities**: `geoip-lite`, `ua-parser-js`
- **Security**: `dompurify`, `bcryptjs`, `express-rate-limit`
- **Image Processing**: `sharp`
- **PDF Generation**: `pdfkit`
- **Machine Learning**: `ml-kmeans`, `@tensorflow/tfjs`
- **Web Scraping**: `puppeteer`
- **Video**: `remotion`, `@remotion/renderer`, `@remotion/cli`, `fluent-ffmpeg`, `ffmpeg` (system)

### Replit Integration
- **Plugins**: `@replit/vite-plugin-runtime-error-modal`, `@replit/vite-plugin-cartographer`, `@replit/vite-plugin-dev-banner`, `vite-plugin-meta-images`.
