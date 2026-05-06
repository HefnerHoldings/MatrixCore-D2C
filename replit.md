# Royal Tan Command Center

Royal Tan is a luxury e-commerce platform for subscription-based beta-carotene supplements, enhancing conversion and operations through web, admin, and partner portals, powered by AI.

## Run & Operate

- **Run Dev Server:** `npm run dev`
- **Build:** `npm run build`
- **Typecheck:** `npm run typecheck`
- **Codegen:** `npm run codegen`
- **DB Push:** `npm run db:push` (use `--force` for non-interactive or `scripts/db-push-noninteractive.sh` for guided automation)
- **Seed Vita Pura Survey:** `npx tsx scripts/seed-vita-pura-satisfaction-survey.ts`
- **Tests:** `bash scripts/run-tests.sh`
- **Required Env Vars:** `DATABASE_URL`, `ADMIN_USERNAME`, `WOOCOMMERCE_URL` (fallback), `WOOCOMMERCE_CONSUMER_KEY` (fallback), `WOOCOMMERCE_CONSUMER_SECRET` (fallback), `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_STATUS_CALLBACK_URL`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `POSTNORD_API_KEY`, `BRING_API_UID`, `BRING_API_KEY`, `BRING_CUSTOMER_NUMBER`, `SHIPPING_FROM_NAME`, `SHIPPING_DEFAULT_CARRIER`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `SESSION_SECRET`, `REPLIT_CONNECTORS_HOSTNAME`, `META_PIXEL_ID`, `GOOGLE_ADS_CUSTOMER_ID`, `GOOGLE_ADS_DEVELOPER_TOKEN`, `STRIPE_SECRET_KEY`, `VIPPS_CLIENT_ID`, `VIPPS_CLIENT_SECRET`, `VIPPS_SUBSCRIPTION_KEY`, `VIPPS_MSN`, `KLARNA_USERNAME`, `KLARNA_PASSWORD`, `KLARNA_WEBHOOK_SECRET`, `ADMIN_EMAIL`, `STOREFRONT_PUBLIC_URL`, `STOREFRONT_BOOTSTRAP_ADMIN_URL`, `STOREFRONT_DEPLOY_ALLOW_INSECURE`, `WEBHOOK_INBOX_RETENTION_DAYS` (default 30).

**Environment Variables:**
- `WOOCOMMERCE_URL`, `WOOCOMMERCE_CONSUMER_KEY`, `WOOCOMMERCE_CONSUMER_SECRET`
- `POSTNORD_API_KEY`, `POSTNORD_API_BASE_URL`, `POSTNORD_SERVICE_CODE`, `POSTNORD_SANDBOX`
- `BRING_API_UID`, `BRING_API_KEY`, `BRING_CUSTOMER_NUMBER`, `BRING_API_BASE_URL`, `BRING_PRODUCT_CODE`, `BRING_SANDBOX`
- `SHIPPING_FROM_NAME`, `SHIPPING_FROM_STREET`, `SHIPPING_FROM_ZIP`, `SHIPPING_FROM_CITY`, `SHIPPING_FROM_COUNTRY`, `SHIPPING_FROM_EMAIL`, `SHIPPING_FROM_PHONE`, `SHIPPING_DEFAULT_CARRIER`, `SHIPPING_DEFAULT_WEIGHT_GRAMS`
- `ADMIN_USERNAME`, `RESEND_WEBHOOK_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `TWILIO_STATUS_CALLBACK_URL`
- `STOREFRONT_BOOTSTRAP_ADMIN_URL`, `STOREFRONT_DEPLOY_ALLOW_INSECURE`, `ADMIN_EMAIL`

## Stack

- **Frontend:** React 19, TypeScript, Vite 7, Tailwind CSS v4, shadcn/ui, TanStack React Query, wouter.
- **Backend:** Node.js, Express, TypeScript.
- **AI/ML:** Anthropic Claude (content/ads), OpenAI GPT-4o (Orb AI, analytics), TensorFlow.js (conversion prediction), ml-kmeans (visitor clustering).
- **ORM:** Drizzle ORM, PostgreSQL.
- **Validation:** Zod.
- **Build Tool:** Vite.
- **Image/Video:** Sharp, Remotion, fluent-ffmpeg.

## Where things live

- **Client Source:** `client/` (admin, customer portal, public status page)
- **Server Source:** `server/` (backend logic, routes, services, scheduler)
- **Shared Code:** `shared/` (shared types, Zod schemas, Drizzle ORM schemas)
- **Database Schemas (Source of Truth):** `shared/schema/`
- **API Contracts (Storefront):** `shared/contracts/storefront-v1.ts`
- **UI Theme Files:** `client/src/index.css` (global luxury theme), admin uses scoped CSS (`.admin-nerve-scope`).
- **External Mockups:** `artifacts/mockup-sandbox/`
- **Storefront Implementations:** `artifacts/storefront-royal-tan/`
- **Architecture Decisions:** `docs/architecture/`
- **Internal Storefront SDK:** `packages/storefront-sdk/`
- **Email Templates:** `server/email-templates-defaults.ts`
- **SMS Templates:** `server/sms-templates-defaults.ts`
- **AI Prompts:** `server/services/ai-prompts-store.ts`

## Architecture decisions

- **Multi-Front Platform:** Supports multiple customer-facing storefronts from a single admin backend (`MatrixCORE`), sharing a global customer graph for cross-front fraud detection and analytics. `front_id` is used across most domain tables, but `customers` remains global.
- **AI-First Content Generation:** Extensive use of AI (Claude, GPT-4o) for SEO articles, ad creatives, brandbook generation, and an internal AI assistant (Orb). AI provider abstraction (`ai-provider.ts`) handles fallbacks.
- **Sequential Checkout Pipeline:** Implements a robust, multi-stage checkout process including bot prevention, validation, identity graph scoring, fraud detection, SMS verification, credit policy evaluation, and tracking gate.
- **Pluggable Payment Gateway:** Uses an adapter pattern for Payment Service Providers (PSP), allowing easy integration of Stripe, Vipps, and Klarna without modifying core checkout logic.
- **Shared Caching with Pub/Sub Invalidation:** Storefront caches (product listings, ratings) utilize a `SharedCache` abstraction with Postgres `LISTEN/NOTIFY` for cross-process invalidation, ensuring consistency in horizontally scaled environments.
- **Behavioral Fraud Engine:** Collects and scores user behavior signals (keyboard, mouse, paste) to detect and prevent fraud, integrated into the checkout pipeline.
- **Separated Storefront and Admin:** Storefronts communicate via a formal `storefront-v1` API contract, enforcing clear separation and independent deployments, using `X-Front-Slug` header for stateless communication.

## Product

- **E-commerce & Subscription:** Subscription-based model with automated order processing, fraud detection, WooCommerce integration, CLV/RFM analysis, abandoned cart recovery, and replenishment predictions.
- **AI-Powered Marketing & Content:** AI-driven ad production (Creative Studio), SEO-optimized article generation (Autopilot), comprehensive brandbook system, AI visibility dashboard, campaign page engine, and Orb AI Assistant.
- **Customer Management:** 360° customer profiles, review system, customer portal (`Min side`) for self-service, and satisfaction survey system.
- **Admin Dashboard (MatrixCORE):** Customizable, central hub for sales, content, marketing, analytics, ads partner management, and AI tools, with multi-front management.
- **Integrated Shipping & Finance:** PostNord and Bring API integrations for label generation and tracking, full invoice lifecycle, NS 4102 accounting plan, and automated payment matching.
- **Workflow Automation:** Visual workflow builder (iPaaS engine) for connecting triggers, actions, conditions, and transformations without code.
- **Multi-Warehouse Inventory:** Management of stock across locations, stock transfers, bundles, purchase orders, and bulk price imports.

## User preferences

- Preferred communication style: Simple, everyday language (Norwegian)

## Gotchas

- **DB Schema Drift:** `npm run db:push -- --force` is often required after schema changes. `scripts/db-push-noninteractive.sh` handles this for automation.
- **Vite HMR Conflicts:** Vite HMR is disabled (`hmr: false`) to prevent conflicts with WebSocket servers (`/ws`, `/ws/orb-realtime`).
- **SSRF Guards:** External URL lookups include robust SSRF protection; `WOO_ALLOW_INSECURE_URL=true` or `STOREFRONT_DEPLOY_ALLOW_INSECURE=true` can bypass locally.
- **Drizzle DDL Limitations:** Column renames and complex schema changes can block `db:push`, sometimes requiring direct SQL `ALTER TABLE` statements. `orders` table lacks `updatedAt` column.
- **Admin CSS Isolation:** Global CSS in `client/src/index.css` applies luxury styling; admin-specific styling is scoped via `.admin-nerve-scope` to prevent leakage.
- **FFmpeg Concurrency:** FFmpeg render jobs are limited to 2 parallel executions to prevent server overload.
- **Klarna Webhooks:** Do not have signing; rely on a shared bearer token.
- **Vipps Recurring:** `agreementId` must be present in subscription metadata for renewals.
- **Tracking Event Kinds:** Use specific event kinds like `purchase_pixel` and `purchase_capi` for tracking, not generic `"purchase"`.
- **Feature Flags:** Storefront features are controlled by per-front feature flags (`front_feature_flags` table).
- **WooCommerce Config:** Environment variables are fallback; primary config is in the `sites` table.
- **Connector Weekly Report:** Mandag 07:xx Europe/Oslo via `runHourlyTasks`; idempotent pr. ISO-uke i `automation_runs` (kind=`connector_weekly_report`). Konfig under `system_settings.CONNECTOR_WEEKLY_REPORT`. CSV-vedlegg sendes via `getResendClient()` (eksportert fra `server/email.ts`).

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
- **Replit Connectors Documentation:** [https://docs.replit.com/misc/connectors](https://docs.replit.com/misc/connectors)
- **Project Architecture Documentation:** `docs/architecture/`
- **Partner Portal Deploy/CORS Runbook:** `docs/partner-portal.md`
- **TensorFlow.js Docs:** [https://www.tensorflow.org/js](https://www.tensorflow.org/js)
- **Remotion Docs:** [https://www.remotion.dev/](https://www.remotion.dev/)
- **Zod Docs:** [https://zod.dev/](https://zod.dev/)
