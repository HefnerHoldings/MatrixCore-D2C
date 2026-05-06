# Royal Tan Command Center

Royal Tan is a luxury e-commerce platform for subscription-based beta-carotene supplements, enhancing conversion and operations through web, admin, and partner portals, powered by AI.

## Run & Operate

- **Run Dev Server:** `npm run dev`
- **Build:** `npm run build`
- **Typecheck:** `npm run typecheck`
- **Codegen:** `npm run codegen`
- **DB Push:** `npm run db:push` (use `--force` for non-interactive)
- **Tests:** `bash scripts/run-tests.sh`
- **Required Env Vars:** `DATABASE_URL`, `ADMIN_USERNAME`, `WOOCOMMERCE_URL` (fallback), `WOOCOMMERCE_CONSUMER_KEY` (fallback), `WOOCOMMERCE_CONSUMER_SECRET` (fallback), `RESEND_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `POSTNORD_API_KEY`, `BRING_API_UID`, `BRING_API_KEY`, `BRING_CUSTOMER_NUMBER`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `SESSION_SECRET`, `REPLIT_CONNECTORS_HOSTNAME`, `META_PIXEL_ID`, `GOOGLE_ADS_CUSTOMER_ID`, `GOOGLE_ADS_DEVELOPER_TOKEN`, `STRIPE_SECRET_KEY`, `VIPPS_CLIENT_ID`, `VIPPS_CLIENT_SECRET`, `VIPPS_SUBSCRIPTION_KEY`, `VIPPS_MSN`, `KLARNA_USERNAME`, `KLARNA_PASSWORD`, `KLARNA_WEBHOOK_SECRET`, `ADMIN_EMAIL`.

## Stack

- **Frontend:** React 19, TypeScript, Vite 7, Tailwind CSS v4, shadcn/ui, TanStack React Query, wouter.
- **Backend:** Node.js, Express, TypeScript.
- **AI:** Anthropic Claude (content/ads), OpenAI GPT-4o (Orb AI, analytics).
- **ML:** TensorFlow.js (conversion prediction), ml-kmeans (visitor clustering).
- **ORM:** Drizzle ORM, PostgreSQL.
- **Validation:** Zod.
- **Build Tool:** Vite.

## Where things live

- **Client Source:** `client/src/`
- **Server Source:** `server/`
- **Shared Code:** `shared/` (includes Drizzle schemas)
- **Database Schemas (Source of Truth):** `shared/schema/`
- **API Contracts (Storefront):** `shared/contracts/storefront-v1.ts`
- **UI Theme Files:** `client/src/index.css` (global luxury theme), admin uses scoped CSS.
- **External Mockups:** `artifacts/mockup-sandbox/` (design-only, not part of main app)
- **Storefront Template:** `artifacts/storefront-template/`
- **Royal Tan Storefront Implementation:** `artifacts/storefront-royal-tan/`

## Architecture decisions

- **Multi-Front Platform:** Supports multiple customer-facing storefronts from a single admin backend, managed by `front_id`s on most domain tables (except `customers` for cross-front fraud detection).
- **AI-First Content Generation:** Extensive use of AI (Claude, GPT-4o) for SEO articles, ad creatives, brandbook generation, and internal AI assistant (Orb).
- **Sequential Checkout Pipeline:** Implements a robust, multi-stage checkout process including bot prevention, validation, identity graph scoring, fraud detection, SMS verification, credit policy evaluation, and tracking gate.
- **Pluggable Payment Gateway:** Uses an adapter pattern for Payment Service Providers (PSP), allowing easy integration of Stripe, Vipps, and Klarna without modifying core checkout logic.
- **Shared Caching with Pub/Sub Invalidation:** Storefront caches (product listings, ratings) utilize a `SharedCache` abstraction with Postgres `LISTEN/NOTIFY` for cross-process invalidation, ensuring consistency in horizontally scaled environments.

## Product

- **E-commerce:** Subscription-based, automated order processing, fraud detection, WooCommerce integration, CLV/RFM analysis, abandoned cart recovery.
- **AI-Powered Marketing & Content:** AI-driven ad production (Creative Studio), SEO-optimized article generation (Autopilot), comprehensive brandbook system, AI visibility dashboard, campaign page engine.
- **Customer Management:** 360° customer profiles, review system, customer portal for self-service.
- **Admin Dashboard (MatrixCORE):** Customizable, central hub for sales, content, marketing, analytics, ads partner management, and AI tools.
- **Integrated Shipping:** PostNord and Bring API integrations for label generation and tracking.
- **Replenishment Predictions:** Proactive "running out soon" alerts with pre-filled shopping carts.
- **Workflow Automation:** Visual workflow builder (iPaaS engine) for connecting triggers, actions, conditions, and transformations without code.
- **Behavioral Fraud Engine:** Collects and scores user behavior signals (keyboard, mouse, paste) to detect and prevent fraud, integrated into the checkout pipeline.
- **Satisfaction Survey System:** Configurable multi-step surveys with AI assistance, tiered rewards (gift cards), admin approval queues for user-generated content (UGC), and comprehensive reporting.

## User preferences

- Preferred communication style: Simple, everyday language (Norwegian)

## Gotchas

- **DB Schema Drift:** `npm run db:push -- --force` is often required after schema changes to avoid interactive prompts. `scripts/db-push-noninteractive.sh` handles this for automation.
- **FFmpeg Concurrency:** FFmpeg render jobs are limited to 2 parallel executions to prevent server overload.
- **Vite HMR Conflicts:** Vite HMR is disabled (`hmr: false`) to prevent conflicts with WebSocket servers (`/ws`, `/ws/orb-realtime`).
- **SSRF Guards:** External URL lookups (WooCommerce, Brønnøysund, website scanner, storefront deploy probes) include robust SSRF protection; `WOO_ALLOW_INSECURE_URL=true` or `STOREFRONT_DEPLOY_ALLOW_INSECURE=true` can bypass locally.
- **Twilio DLR:** Twilio DLR route is fail-closed; requires `TWILIO_AUTH_TOKEN` or connector config to accept signed requests.
- **Drizzle DDL Limitations:** Column renames and complex schema changes can block `db:push`, sometimes requiring direct SQL `ALTER TABLE` statements.
- **Frontend vs. Admin Context:** Be aware of global CSS rules in `client/src/index.css` which apply luxury styling; admin-specific styling is scoped via `.admin-nerve-scope` to prevent leakage.

## Pointers

- **Drizzle ORM Documentation:** [https://orm.drizzle.team/docs/overview](https://orm.drizzle.team/docs/overview)
- **Tailwind CSS Documentation:** [https://tailwindcss.com/docs](https://tailwindcss.com/docs)
- **Vite Documentation:** [https://vitejs.dev/guide/](https://vitejs.dev/guide/)
- **React Query Documentation:** [https://tanstack.com/query/latest](https://tanstack.com/query/latest)
- **Wouter Documentation:** [https://www.npmjs.com/package/wouter](https://www.npmjs.com/package/wouter)
- **WooCommerce REST API Documentation:** [https://woocommerce.github.io/woocommerce-rest-api-docs/](https://woocommerce.github.io/woocommerce-rest-api-docs/)
- **Anthropic API Documentation:** [https://docs.anthropic.com/claude/reference/getting-started](https://docs.anthropic.com/claude/reference/getting-started)
- **OpenAI API Documentation:** [https://platform.openai.com/docs/overview](https://platform.openai.com/docs/overview)
- **Stripe API Documentation:** [https://stripe.com/docs/api](https://stripe.com/docs/api)
- **Vipps ePayment API:** [https://developer.vipps.no/docs/epayment](https://developer.vipps.no/docs/epayment)
- **Klarna API Documentation:** [https://docs.klarna.com/api/](https://docs.klarna.com/api/)
- **NS 4102 Accounting Standard:** _(External Norwegian accounting standard document)_
- **Replit Connectors Documentation:** [https://docs.replit.com/misc/connectors](https://docs.replit.com/misc/connectors)
- **Project Architecture Documentation:** `docs/architecture/`