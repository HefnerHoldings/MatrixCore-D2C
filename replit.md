# Betakaroten.plus - Royal Tan Command Center

## Overview

Betakaroten.plus is a full-stack web application designed to manage the Royal Tan betakaroten subscription service. It provides a luxury dark/gold aesthetic for public pages and a comprehensive admin panel, "MatrixCORE," which acts as the central hub for all business operations, including content production, analytics, marketing, and e-commerce. The project aims to be the single source of truth, leveraging advanced AI and data-driven strategies to maximize market potential and growth. Key capabilities include an AI Content Production Pipeline with cold start and auto-tuning, self-learning analytics, a Content Intelligence Engine, and intent-based article templates.

## User Preferences

Preferred communication style: Simple, everyday language.

## System Architecture

### Frontend
- **Framework**: React 18 with TypeScript and Vite.
- **Styling**: Tailwind CSS v4, custom dark/gold luxury theme for public pages. Admin panel uses a white/stone palette with `shadcn/ui` (Radix UI-based) and strict design rules (no rounded corners, no shadows).
- **State Management**: TanStack React Query.
- **Animations**: Framer Motion.

### Backend
- **Runtime**: Node.js with Express, providing a RESTful API.
- **AI Integration**: Anthropic Claude for content generation, OpenAI GPT-4o for "Orb AI" (unified AI assistant with ~55 tools, brand-aware prompts, web research, and confirm-action pattern for destructive operations).
- **Modular Routes**: Organized into 15 distinct modules.

### Data Storage
- **ORM**: Drizzle ORM with PostgreSQL.
- **Schema**: Designed for tracking, content management, AI memory, audience synchronization, and AI assistant functionalities.

### Core Features and Design Decisions
- **E-commerce Funnel**: Single-product, conversion-focused.
- **AI Content Management System**: Automated article generation, outlining, topic proposals, and auto-improvement via Claude, including scheduled production with SEO/LLM scoring.
- **Comprehensive Analytics**: Tracks page views, sessions, conversions, UTMs, visitor profiles, funnel visualization, customer journey, cohort analysis, and multi-touch attribution. Admin activity is excluded.
- **E-Commerce Intelligence**: Fraud engine (risk scoring, IP velocity, address alias detection), CLV/RFM analysis, behavioral tracking, and WooCommerce integration.
- **Article Management**: Supports soft-delete with `deletedAt`, restore, and permanent delete options.
- **Tracking**: Client-side (purchase, checkout) and server-side (Enhanced Conversions) Google Ads & GA4 tracking.
- **Admin Panel**: Secure, role-based access control (RBAC), dashboards, content/order management, customer intelligence, fraud review, marketing tools, and notification center. Admin nav: Dashboard, Salg, Artikler (manual articles), Autopilot (auto pipeline), Markedsføring, Analyse, System.
- **Scheduled Content Production**: Full-auto pipeline with monthly planning, keyword research, auto-generation, AI feedback, and budget/ROI tracking. Autopilot section with Pipeline, Kø & Status, Søkeord & Planer, Innstillinger sub-tabs.
- **AI Memory System**: Continuous learning from feedback rules.
- **A/B Testing**: System for headline/CTA variants with impression and conversion tracking.
- **SEO & Search Integration**: Dynamic sitemap index and `robots.txt`, JSON-LD structured data, SEO tools (keyword tracking, Core Web Vitals, audit engine with auto-fix), Google Search Console integration, IndexNow, and `llms.txt` for AI search.
- **Content Autopilot Pipeline**: Dual-track system (pillar and research) for automated content generation with an approval workflow.
- **Image Pipeline**: AI-first image generation via Claude-prompted gpt-image-1, with Pexels API fallback.
- **Real-Time Dashboard**: WebSocket server broadcasting `order:new`, `order:status_changed`, `visitor:new`, `fraud:alert`, `system:event`, and `content:published` events.
- **Orb AI Real-Time Voice-to-Voice**: OpenAI Realtime API integration via WebSocket relay, supporting VAD (Voice Activity Detection) and Realtime function calls for ~18 tools.
- **Orb AI UI Highlighting**: Visual guidance system where Orb can highlight UI elements with pulsating gold borders based on `data-orb-id` attributes.
- **Customizable Dashboard Layout**: Drag-and-drop widget reordering, show/hide toggles, and layout persistence for 10 widget sections.
- **Hypothesis-Driven Cross-Platform Retargeting System**: Closed-loop system using Google Enhanced Conversions & Customer Match, Meta Custom Audiences, Dropout Analyzer, Prediction Engine, Exit-Intent AI Chat, and deficit-based retargeting landing pages.
- **Kreativt Verksted (Creative Studio)**: 5-step wizard for ad creative production, including AI-generated angles, platform-specific copy, and graphics. Features an integrated image editor (Filerobot Image Editor) with AI-powered actions (background removal, quality enhancement, brand harmonization) and video generation capabilities (Remotion templates, Ken Burns effect, trimming, merging).
- **Partner KPI Dashboard**: External partner dashboard at `/partner` for collaboration partners, showing KPI metrics filtered by assigned UTM sources.
- **Global Search (Cmd+K)**: Admin-wide search overlay for quick navigation and lookups.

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