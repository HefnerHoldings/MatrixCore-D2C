# Betakaroten.pro - Royal Tan Landing Page

## Overview

This is a high-converting e-commerce landing page for Royal Tan, a premium beta-carotene dietary supplement sold in Norway. The application is built as a single-product funnel with a luxury dark/gold aesthetic, targeting the Norwegian market. The site promotes a subscription-based supplement that supports skin health and natural skin tone, with careful attention to regulatory compliance for health claims.

## User Preferences

Preferred communication style: Simple, everyday language.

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

### Data Storage
- **ORM**: Drizzle ORM with PostgreSQL dialect
- **Schema Location**: `shared/schema.ts`
- **Migrations**: Drizzle Kit with `db:push` command
- **Current Schema**: Basic users table (extensible for orders/subscriptions)
- **Development Storage**: In-memory storage class for rapid prototyping

### Design System
- **Theme**: Dark background with gold (#D4AF37) accents
- **Typography**: DM Sans (sans-serif) + Playfair Display (serif)
- **Component Library**: Extensive Radix UI components configured via `components.json`
- **Path Aliases**: `@/` for client/src, `@shared/` for shared, `@assets/` for attached_assets

### Page Structure
- **Home**: Full landing page with hero, trust bar, comparison, how-it-works, reviews, FAQ
- **Benefits**: Detailed ingredient breakdown with EFSA health claims
- **How It Works**: Step-by-step usage guide with science breakdown
- **Stories**: Customer testimonials and case studies
- **Support**: FAQ and customer service information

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