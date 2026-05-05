# Royal Tan Command Center

Royal Tan is a luxury e-commerce platform for subscription-based beta-carotene supplements, aiming to maximize conversion and streamline operations through various integrated portals and AI-driven features.

## Run & Operate

**Environment Variables:**
- `WOOCOMMERCE_URL`, `WOOCOMMERCE_CONSUMER_KEY`, `WOOCOMMERCE_CONSUMER_SECRET` (fallback for WooCommerce)
- `POSTNORD_API_KEY`, `POSTNORD_API_BASE_URL`, `POSTNORD_SERVICE_CODE`, `POSTNORD_SANDBOX`
- `BRING_API_UID`, `BRING_API_KEY`, `BRING_CUSTOMER_NUMBER`, `BRING_API_BASE_URL`, `BRING_PRODUCT_CODE`, `BRING_SANDBOX`
- `SHIPPING_FROM_NAME`, `SHIPPING_FROM_STREET`, `SHIPPING_FROM_ZIP`, `SHIPPING_FROM_CITY`, `SHIPPING_FROM_COUNTRY`, `SHIPPING_FROM_EMAIL`, `SHIPPING_FROM_PHONE`, `SHIPPING_DEFAULT_CARRIER`, `SHIPPING_DEFAULT_WEIGHT_GRAMS`
- `ADMIN_USERNAME` (for dev auto-login)
- `RESEND_WEBHOOK_SECRET`
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
- `TWILIO_STATUS_CALLBACK_URL`
- `STOREFRONT_BOOTSTRAP_ADMIN_URL`, `STOREFRONT_DEPLOY_ALLOW_INSECURE`
- `ADMIN_EMAIL` (for quality alerts)

**Commands:**
- `npm run dev`: Starts the development server.
- `npm run build`: Builds the application for production.
- `npm run typecheck`: Runs TypeScript type checking.
- `npm run db:push`: Pushes Drizzle ORM schema changes to the database.
- `npx tsx scripts/seed-vita-pura-satisfaction-survey.ts`: Seeds Vita Pura survey data (idempotent).
- `bash scripts/run-tests.sh`: Runs all backend and storefront tests.

## Stack

- **Frontend:** React 19, TypeScript, Vite 7, Tailwind CSS v4, shadcn/ui, TanStack React Query, wouter.
- **Backend:** Node.js, Express, TypeScript.
- **Database:** PostgreSQL, Drizzle ORM.
- **AI/ML:** Anthropic Claude, OpenAI GPT-4o, TensorFlow.js, ml-kmeans.
- **Build Tool:** Vite.
- **Validation:** Zod.

## Where things live

- `client/`: Frontend application code.
  - `client/src/pages/admin/`: Admin panel pages and components.
  - `client/src/pages/min-side/`: Customer portal pages.
  - `client/src/pages/StatusPage.tsx`: Public status page.
  - `client/src/App.tsx`: Main application routing.
- `server/`: Backend application code.
  - `server/routes/`: API routes.
  - `server/services/`: Business logic and external service integrations.
  - `server/scheduler/`: Scheduled jobs.
- `shared/`: Shared types, schemas, and contracts.
  - `shared/schema/`: Database schemas (source of truth for DB).
  - `shared/contracts/storefront-v1.ts`: Storefront API contracts (source of truth for API).
- `artifacts/mockup-sandbox/`: Isolated Vite preview for visual iterations.
- `artifacts/storefront-template/`: Skeleton for new storefronts.
- `artifacts/storefront-royal-tan/`: Royal Tan storefront implementation.
- `docs/architecture/`: Architecture decision records.
- `migrations/`: Drizzle ORM database migrations.

## Architecture decisions

- **Modular Backend:** Organized into distinct route, service, engine, and job modules for clear separation of concerns.
- **AI Provider Abstraction:** A central `ai-provider.ts` manages AI calls, abstracting Anthropic Claude and OpenAI GPT-4o, with automatic fallback for resilience.
- **Frontend Admin Module Loading:** Eager import for admin modules due to complex dependency graphs, while other public pages use lazy loading for performance.
- **Customer Identity Graph:** A global customer graph (`customers` table without `front_id`) is maintained across all fronts for advanced cross-front fraud detection, RFM, and CLV analysis.
- **Payment Provider Adapter Pattern:** A PSP layer following an adapter pattern allows easy integration of new payment providers (Stripe, Vipps, Klarna currently) by implementing a common interface.

## Product

- **E-commerce & Subscription:** Single-product subscription model with automated order processing, fraud detection, WooCommerce integration, CLV/RFM analysis, and abandoned cart recovery.
- **AI-Powered Content & Marketing:**
    - **Orb AI Assistant:** Voice-enabled admin copilot with tools and proactive notifications.
    - **Content Production:** Claude-based Norwegian SEO article generation with GEO-optimization and dual scoring.
    - **Creative Studio:** AI-driven wizard for ad creation (images, videos) with quality gates and brandbook compliance.
    - **Predictive Analytics:** Real-time conversion probability and visitor clustering, creative fatigue detection, AI-powered targeting.
- **Admin Panel (MatrixCORE):** Customizable dashboard with modules for sales, content, marketing, creative intelligence, and multi-front management.
- **Customer Portal (`Min side`):** Self-service portal for subscribers to manage subscriptions, view order history, and update details, with secure SMS/email login.
- **Multi-Front Platform:** Supports multiple customer-facing storefronts (e.g., Vita Pura, Royal Tan) managed from a single admin interface, each with configurable features and settings.
- **Financial & Logistics Integrations:** Full invoice lifecycle, 3PL integrations (PostNord, Bring), NS 4102 accounting plan, and automated payment matching.
- **Behavioral Fraud Engine:** Detects and scores behavioral signals during checkout to prevent fraud, utilizing composite scoring and signature matching.
- **Visual Workflow Builder:** An iPaaS-style engine (`Workflows`) allowing admins to visually connect triggers, actions, conditions, and transformations.
- **Customer Satisfaction Survey System:** Comprehensive survey creation, AI-powered sentiment analysis, automated rewards (gift cards), and admin approval queue for user-generated content.

## User preferences

- Preferred communication style: Simple, everyday language (Norwegian)

## Gotchas

- **Vite HMR:** Disabled for WebSocket compatibility; manual refresh might be needed for some client-side changes.
- **DB Migrations:** While `npm run db:push -- --force` attempts to be idempotent, complex schema changes or specific Drizzle ORM quirks might still require manual `psql` commands or the `scripts/db-push-noninteractive.sh` helper to bypass interactive prompts.
- **Stripe API Versioning:** Avoid pinning `apiVersion` in the Stripe adapter; let the SDK pick up the default.
- **Drizzle ORM `updatedAt`:** The `orders` table does not have an `updatedAt` column; do not include it in update operations.
- **Tracking Event Kinds:** Use specific event kinds like `purchase_pixel` and `purchase_capi` for tracking, not generic `"purchase"`.
- **SSRF Guards:** Backend lookups (e.g., website scanning, storefront deployment probes) have strict SSRF protections; allow insecure URLs with environment flags only in development.
- **Testing:** `test-storefront` validation is a faster shortcut; `bash scripts/run-tests.sh` runs all tests.

## Pointers

- **Drizzle ORM:** [https://orm.drizzle.team/](https://orm.drizzle.team/)
- **React Query:** [https://tanstack.com/query/latest](https://tanstack.com/query/latest)
- **Tailwind CSS:** [https://tailwindcss.com/](https://tailwindcss.com/)
- **Vite:** [https://vitejs.dev/](https://vitejs.dev/)
- **Anthropic Claude:** [https://www.anthropic.com/product/claude](https://www.anthropic.com/product/claude)
- **OpenAI GPT-4o:** [https://openai.com/gpt-4o](https://openai.com/gpt-4o)
- **WooCommerce API:** [https://woocommerce.github.io/woocommerce-rest-api-docs/](https://woocommerce.github.io/woocommerce-rest-api-docs/)
- **PostNord API:** _Populate as you build_
- **Bring API:** _Populate as you build_
- **Resend API:** [https://resend.com/docs](https://resend.com/docs)
- **Twilio API:** [https://www.twilio.com/docs](https://www.twilio.com/docs)
- **Stripe API:** [https://stripe.com/docs/api](https://stripe.com/docs/api)
- **Vipps ePayment API:** [https://developer.vipps.no/](https://developer.vipps.no/)
- **Klarna Checkout API:** [https://docs.klarna.com/klarna-checkout/](https://docs.klarna.com/klarna-checkout/)
- **TensorFlow.js:** [https://www.tensorflow.org/js](https://www.tensorflow.org/js)
- **Xyflow (ReactFlow):** [https://xyflow.com/](https://xyflow.com/)
- **Royal Tan Architecture Docs:** `docs/architecture/`
- **Partner-portal deploy/CORS-runbook:** `docs/partner-portal.md`
- **Survey Analysis:** `.local/analyse-tilfredshet-undersokelse-2026.md`