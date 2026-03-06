# Core

Foundation module providing database, storage layer, authentication, schema definitions, and shared UI components. Required by ALL other modules.

## Depends On

- None (this is the base module)

## Files Included

### Server

- `server/index.ts` — Express server entry point
- `server/routes.ts` — Route registration and middleware setup
- `server/routes/admin.ts` — Admin session, login/logout, dashboard settings, goals
- `server/routes/shared.ts` — Shared middleware: `requireAdmin`, `loginLimiter`
- `server/db.ts` — PostgreSQL connection via `pg` Pool + Drizzle ORM
- `server/storage.ts` — `IStorage` interface implementation with Drizzle queries (2,780 LOC)
- `server/auth.ts` — Session-based authentication with `connect-pg-simple`
- `server/api-v1.ts` — Public API v1 endpoints
- `server/compression.ts` — Response compression middleware
- `server/export.ts` — Data export utilities
- `server/logger.ts` — Structured logging
- `server/static.ts` — Static file serving
- `server/vite.ts` — Vite dev server integration
- `server/ore-to-kroner-migration.ts` — Monetary value migration utility
- `server/scheduler/index.ts` — Scheduler framework (quick tasks every 5 min, full pipeline every 180 min)
- `server/replit_integrations/object_storage/index.ts` — Object Storage entry
- `server/replit_integrations/object_storage/objectStorage.ts` — Replit Object Storage wrapper
- `server/replit_integrations/object_storage/objectAcl.ts` — Object ACL management
- `server/replit_integrations/object_storage/routes.ts` — Object Storage API routes

### Shared

- `shared/schema.ts` — Drizzle ORM schema for all 85 tables, insert schemas, types (2,406 LOC)
- `shared/faq-data.ts` — FAQ content data

### Client

- `client/index.html` — HTML entry point
- `client/src/main.tsx` — React entry point
- `client/src/App.tsx` — Root application component with routing
- `client/src/index.css` — Global styles
- `client/src/pages/admin/index.tsx` — Admin panel main page
- `client/src/pages/admin/login.tsx` — Admin login page
- `client/src/contexts/AdminDataContext.tsx` — Admin data provider
- `client/src/contexts/VisitorScoreContext.tsx` — Visitor score context
- `client/src/hooks/use-mobile.tsx` — Mobile detection hook
- `client/src/hooks/use-toast.ts` — Toast notification hook
- `client/src/lib/admin-utils.ts` — Admin utility functions
- `client/src/lib/queryClient.ts` — TanStack Query client configuration
- `client/src/lib/sanitize.ts` — HTML sanitization
- `client/src/lib/utils.ts` — Shared utility functions
- `client/src/components/admin/DashboardTab.tsx` — Main admin dashboard
- `client/src/components/admin/dashboard-charts.tsx` — Dashboard chart components
- `client/src/components/admin/shared/` — Shared admin UI components:
  - `DashboardSection.tsx`, `formatters.ts`, `FullScreenHeader.tsx`, `index.ts`, `KPICard.tsx`, `MiniKPIStripe.tsx`, `PeriodSelector.tsx`, `SectionHeader.tsx`, `StatusBadge.tsx`, `SubNav.tsx`
- `client/src/components/ui/` — 60+ shadcn/ui components (accordion, button, card, dialog, table, tabs, toast, etc.)

### Config

- `package.json` — Dependencies and scripts
- `drizzle.config.ts` — Drizzle ORM configuration
- `tsconfig.json` — TypeScript configuration
- `vite.config.ts` — Vite bundler configuration
- `postcss.config.js` — PostCSS configuration
- `components.json` — shadcn/ui component configuration

## Environment Variables

| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | PostgreSQL connection string |
| `SESSION_SECRET` | Secret key for Express session encryption |
| `ADMIN_USERNAME` | Admin login username |
| `ADMIN_PASSWORD` | Admin login password |

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Set required environment variables (`DATABASE_URL`, `SESSION_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`).
3. Push the database schema:
   ```bash
   npx drizzle-kit push
   ```
4. Seed the database with initial data:
   ```bash
   npm run seed
   ```
5. Start the development server:
   ```bash
   npm run dev
   ```

## Features

- PostgreSQL database with Drizzle ORM (85 tables)
- Session-based authentication with rate-limited login
- Role-based access control (`admin`, `superadmin`)
- Full CRUD storage layer for all entities
- Replit Object Storage integration for media assets
- Scheduler framework with two execution tiers (5 min / 180 min)
- Public API v1 endpoints
- 60+ reusable shadcn/ui components
- Shared admin UI primitives (KPI cards, period selector, status badges, sub-navigation)
- Response compression and structured logging
- Admin data context for centralized state management
