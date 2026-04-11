# Betakaroten.plus - Royal Tan Command Center

## Overview

Betakaroten.plus is a full-stack web application for managing Royal Tan betakaroten subscriptions. It features a luxury dark/gold aesthetic and a comprehensive admin panel, "MatrixCORE," which integrates content production, analytics, marketing, and e-commerce functionalities. The platform includes an AI Content Production Pipeline with cold start strategies, self-learning analytics with daily rank tracking and auto-tuning, a Content Intelligence Engine, and intent-based article templates. The project aims to be the single source of truth for the business, driving sales and optimizing marketing efforts through advanced AI and data-driven strategies.

## User Preferences

Preferred communication style: Simple, everyday language.

## System Architecture

### Frontend
- **Framework**: React 18 with TypeScript
- **Routing**: Wouter
- **Styling**: Tailwind CSS v4 with a custom dark/gold luxury theme for public pages, and a white/stone palette with flat design for the admin panel. Strict design rules apply to the admin panel (no rounded corners, no shadows, stone palette only, no blue accents).
- **UI Components**: shadcn/ui (New York style) based on Radix UI primitives
- **Animations**: Framer Motion
- **State Management**: TanStack React Query
- **Build Tool**: Vite
- **Mobile Portal (PWA)**: `/app/` route for a mobile-optimized PWA with module-based access, separate authentication, and alerts.

### Backend
- **Runtime**: Node.js with Express
- **API Pattern**: RESTful, modular architecture
- **AI Integration**: Anthropic Claude for content generation, OpenAI GPT-4o for the AI Kommandosentral (chat assistant).
- **Core Modules**: Content management, order processing, tracking, analytics, marketing, e-commerce intelligence, and AI-powered tools.
- **Data Storage**: PostgreSQL with Drizzle ORM.
- **Key Features**:
    - **AI Content Production System**: Automated article generation, outlining, and topic proposals using AI, with a monthly publishing plan, review workflow, and budget/ROI tracking. Includes an AI memory system for continuous improvement.
    - **E-commerce Intelligence**: Fraud engine, CLV/RFM analysis, behavioral tracking, and WooCommerce integration with webhook-based synchronization and delayed conversion blocking for high-risk orders.
    - **Google Ads & GA4 Tracking**: Client-side and server-side tracking for enhanced conversions and detailed analytics.
    - **Scheduled Content Production**: Automated content calendar generation, keyword research, article auto-generation with writing style, length, and image variations, SEO scoring, and auto-improvement loops.
    - **A/B Testing System**: Framework for A/B testing components with admin UI for management.
    - **Facebook Ads Manager**: Split-screen builder for managing ad campaigns with AI assistance, copy frameworks, and performance tracking.
    - **Customer Intelligence System**: Syncs WooCommerce history, provides risk scoring, and integrates with the fraud engine.
    - **Retargeting System**: Hypothesis-driven cross-platform retargeting using Google Enhanced Conversions, Google Customer Match, Meta Custom Audiences, Dropout Analyzer, and a Prediction Engine. Includes exit-intent AI chat and deficit-based retargeting landing pages.
    - **SEO Audit Engine**: Comprehensive site-wide SEO audit with 25+ checks, auto-fix capabilities, and Google Search Console integration.
    - **Dual-Track Content Strategy**: Utilizes different article templates and CTA strategies based on content phase and intent.
    - **In-Memory Job Queue**: Robust background job system for image generation, AI writing, and other tasks with retries and concurrency limits.
    - **Admin Audit Log**: Tracks critical admin actions.
    - **Site Settings System**: Centralized brand configuration with admin-editable overrides.
    - **Sitemap & Robots.txt**: Dynamic sitemap index and robots.txt generation with IndexNow integration for content change notifications.
    - **Keyword Research Engine**: AI-powered keyword research and opportunity scoring.
    - **Image Pipeline**: AI-powered image generation (gpt-image-1) with Pexels API fallback, photorealistic prompting, and a learning system for image prompts.
    - **Calendar & Full Pipeline Automation**: Interactive content calendar with auto-publish toggle and a "Run Full Pipeline" feature for end-to-end content generation and publishing.
    - **MarkedsføringsSenter**: A permanent marketing laboratory with tools for experiments, AI strategy, knowledge base, and product economics.
    - **MatrixCORE Integration**: Hub-and-spoke model where betakaroten.plus pushes data to MatrixCORE and receives instructions.
    - **Dashboard Command Center**: KPI stripe, system health, event stream, and AI-powered goals & progress system.
    - **Admin Navigation Restructure**: Consolidated tabs into logical sections with sub-navigation for improved UX.
    - **Driftsleder AI Chat**: Floating AI assistant with real-time context and tool-calling capabilities.
    - **PDF Report Export**: Server-side PDF generation (pdfkit) for dashboard, orders, and campaign reports with branded formatting.
    - **Tooltip Documentation System**: Central tooltip definitions (`client/src/lib/admin-tooltips.ts`) with ⓘ info icons at section headings.
    - **Welcome Modal**: First-visit onboarding modal with overview of main admin features.
    - **Changelog System**: "Hva er nytt" button in sidebar with badge, modal showing versioned changelog entries from `client/src/data/changelog.json`, with localStorage-based read tracking.
    - **Global Search (Cmd+K)**: Admin-wide search overlay for quick navigation, order/article/customer lookup with debounced API search and recent search history.

### Design System
- **Theme**: Dark background with gold accents for public pages; white/stone palette for admin panel.
- **Typography**: DM Sans (sans-serif) and Playfair Display (serif).
- **Component Library**: Radix UI components.

## External Dependencies

### Third-Party Services
- **Database**: PostgreSQL
- **AI Service**: Anthropic Claude, OpenAI GPT-4o
- **Email**: Resend
- **SMS**: Twilio
- **Search API**: Brave Search API
- **Stock Photos**: Pexels API
- **SEO Data**: DataForSEO (for keyword volume, difficulty, SERP tracking)
- **Object Storage**: For storing generated images and other media assets.

### Key NPM Packages
- **UI**: `@radix-ui/*`, `lucide-react`, `embla-carousel-react`
- **Editor**: `@tiptap/react` and various `@tiptap/extension-*` packages
- **Forms**: `react-hook-form`, `@hookform/resolvers`, `zod`
- **Dates**: `date-fns`
- **Database**: `drizzle-orm`, `drizzle-zod`
- **Session Management**: `connect-pg-simple`
- **Analytics Utilities**: `geoip-lite`, `ua-parser-js`
- **Security**: `dompurify`, `bcryptjs`, `express-rate-limit`
- **PDF Generation**: `pdfkit`
- **ML**: `ml-kmeans`, `@tensorflow/tfjs`

### Replit Integration
- **Plugins**: `@replit/vite-plugin-runtime-error-modal`, `@replit/vite-plugin-cartographer`, `@replit/vite-plugin-dev-banner`, `vite-plugin-meta-images`.
