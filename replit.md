# Royal Tan Command Center

Royal Tan is a luxury e-commerce platform in Norway for subscription-based beta-carotene supplements, aiming to maximize conversion and streamline operations.

## Run & Operate

- **Run Dev Server**: `npm run dev`
- **Build**: `npm run build`
- **Typecheck**: `npm run typecheck`
- **Database Push**: `npm run db:push -- --force` (use `--force` to bypass interactive prompts; `scripts/db-push-noninteractive.sh` handles this for automation)
- **Environment Variables**:
    - `POSTGRES_URL`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`
    - `WOOCOMMERCE_URL`, `WOOCOMMERCE_CONSUMER_KEY`, `WOOCOMMERCE_CONSUMER_SECRET` (fallback)
    - `RESEND_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`
    - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
    - `REPLIT_CONNECTORS_HOSTNAME`
    - `ADMIN_USERNAME` (for dev auto-login)
    - `STOREFRONT_PUBLIC_URL`, `STOREFRONT_ADMIN_BASE_URL` (for decoupled storefront)

**Environment Variables:**
- `WOOCOMMERCE_URL`, `WOOCOMMERCE_CONSUMER_KEY`, `WOOCOMMERCE_CONSUMER_SECRET`
- `POSTNORD_API_KEY`, `POSTNORD_API_BASE_URL`, `POSTNORD_SERVICE_CODE`, `POSTNORD_SANDBOX`
- `BRING_API_UID`, `BRING_API_KEY`, `BRING_CUSTOMER_NUMBER`, `BRING_API_BASE_URL`, `BRING_PRODUCT_CODE`, `BRING_SANDBOX`
- `SHIPPING_FROM_NAME`, `SHIPPING_FROM_STREET`, `SHIPPING_FROM_ZIP`, `SHIPPING_FROM_CITY`, `SHIPPING_FROM_COUNTRY`, `SHIPPING_FROM_EMAIL`, `SHIPPING_FROM_PHONE`, `SHIPPING_DEFAULT_CARRIER`, `SHIPPING_DEFAULT_WEIGHT_GRAMS`
- `ADMIN_USERNAME`, `RESEND_WEBHOOK_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `TWILIO_STATUS_CALLBACK_URL`
- `STOREFRONT_BOOTSTRAP_ADMIN_URL`, `STOREFRONT_DEPLOY_ALLOW_INSECURE`, `ADMIN_EMAIL`

## Stack

- **Frontend**: React 19, TypeScript, Vite 7, Tailwind CSS v4, shadcn/ui, TanStack React Query, wouter.
- **Backend**: Node.js, Express, TypeScript.
- **Database**: PostgreSQL, Drizzle ORM.
- **AI/ML**: Anthropic Claude, OpenAI GPT-4o, TensorFlow.js, ml-kmeans.
- **Image/Video**: Sharp, Remotion, fluent-ffmpeg.
- **Other**: Puppeteer (web scraping), geoip-lite, ua-parser-js.

## Where things live

- **Client Source:** `client/` (admin, customer portal, public status page)
- **Server Source:** `server/` (backend logic, routes, services, scheduler)
- **Shared Code:** `shared/` (shared types, Zod schemas, Drizzle ORM schemas)
- **Database Schemas (Source of Truth):** `shared/schema/` (e.g., `shared/schema/orders.ts`, `shared/schema/content.ts`)
- **API Contracts (Storefront):** `shared/contracts/storefront-v1.ts`
- **UI Theme Files:** `client/src/index.css` (global luxury theme), admin uses scoped CSS (`.admin-nerve-scope`).
- **Admin UI Components (NerveShell):** `client/src/pages/admin/_shell/`
- **External Mockups:** `artifacts/mockup-sandbox/`
- **Storefront Template:** `artifacts/storefront-template/`
- **Storefront Implementations:** `artifacts/storefront-royal-tan/`
- **Architecture Decisions:** `docs/architecture/`
- **Internal Storefront SDK:** `packages/storefront-sdk/`
- **Database Migrations:** `migrations/`
- **Scheduler Jobs:** `server/scheduler/`
- **Email Templates:** `server/email-templates-defaults.ts`
- **SMS Templates:** `server/sms-templates-defaults.ts`
- **AI Prompts:** `server/services/ai-prompts-store.ts`

## Architecture decisions

- **Multi-Front Architecture**: Supports multiple customer-facing storefronts (e.g., Royal Tan, Vita Pura) managed from a single admin backend, allowing for shared customer graph and cross-front fraud detection.
- **Decoupled Storefront**: The Royal Tan storefront is a physically separated Vite app, built and deployed independently from the admin panel, communicating via a formal API contract (`/api/storefront/v1`).
- **AI-First Approach**: Deep integration of AI (Claude, GPT-4o) across content generation, ad creation, customer support (Orb AI), and analytics, with automatic fallback mechanisms.
- **Sequential Checkout Pipeline**: A robust, multi-stage checkout process incorporating bot protection, Zod validation, identity graph scoring, fraud detection (behavioral engine), SMS verification, credit policy evaluation, and a tracking firewall.
- **Shared Cache Abstraction**: Employs a `SharedCache` abstraction with pluggable transport layers (Postgres LISTEN/NOTIFY) for cross-process cache invalidation, supporting horizontal scaling.

## Product

- **E-commerce**: Single-product subscription, automated order processing, CLV/RFM analysis, abandoned cart recovery.
- **AI-Powered Creative Suite**: AI-driven content generation, ad creation (Kreativt Verksted), brandbook generation, and creative intelligence engines.
- **Admin Panel (MatrixCORE)**: Comprehensive dashboard with modules for sales, marketing, content automation (Autopilot), creative intelligence, and analytics. Features the Orb AI assistant.
- **Customer Hub**: 360° customer profiles with order history, tracking timelines, communication logs, and AI recommendations.
- **Marketing Automation**: Visual workflow builder (iPaaS engine) for triggers, actions, and cross-channel campaigns (email, SMS, push).
- **Payment Gateway Integration**: Adapter pattern for multiple PSPs (Stripe, Vipps, Klarna) with idempotent webhooks and seamless billing integration.
- **Customer Self-Service Portal**: `/min-side` for subscription management, order history, and returns.
- **Satisfaction Survey System**: Customizable survey builder with AI sentiment analysis, UGC approval queues, and gift card rewards.

## User preferences

- Preferred communication style: Simple, everyday language (Norwegian)

## Gotchas

- **DB Schema Drift**: `npm run db:push -- --force` is often required to bypass interactive prompts during schema updates. Direct SQL `ALTER TABLE ... ADD COLUMN IF NOT EXISTS ...` might be necessary for specific cumulative changes.
- **Two React Instances in Sandbox**: `artifacts/mockup-sandbox` might bundle its own React, leading to `useContext` errors if not explicitly aliased/deduplicated to the root `node_modules` React.
- **Vite HMR**: Disabled in `server/vite.ts` to avoid conflicts with WebSocket servers.
- **SSRF Guards**: External API calls (WooCommerce, Brønnøysund, website scanning) have strict SSRF protection; local development might require `_ALLOW_INSECURE_URL=true` flags.
- **Behavioral Fraud Engine Columns**: `composite_fraud_score` and `signature_match_ids` are updated via raw SQL as they are not part of Drizzle's `orders` schema.

## Pointers

- **AI Prompt Templates**: `server/services/ai-prompts-store.ts`
- **Multi-Front Architecture Documentation**: `docs/architecture/00-overview.md`, `01-multi-front.md`, `02-data-model.md`
- **Checkout Pipeline Design**: `docs/architecture/03-checkout-pipeline.md`, `07-fraud-and-identity.md`
- **Email & Withdrawal Architecture**: `docs/architecture/03b-email-and-withdrawal.md`
- **Invoice Lifecycle**: `docs/architecture/04-invoice-lifecycle.md`
- **3PL Integration**: `docs/architecture/05-3pl-integration.md`
- **Accounting Principles**: `docs/architecture/06-accounting.md`
- **Storefront vs. Admin Decoupling**: `docs/architecture/14-front-vs-admin.md`
- **Satisfaction Survey Design**: `.local/analyse-tilfredshet-undersokelse-2026.md`
- **Test Command**: `bash scripts/run-tests.sh` (runs all server and storefront tests)