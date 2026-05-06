# Royal Tan Command Center

Royal Tan (betakaroten.plus) is a luxury e-commerce platform in Norway for subscription-based beta-carotene supplements, aiming to maximize conversion and streamline operations.

## Run & Operate

- **Run Dev**: `npm run dev`
- **Build**: `npm run build`
- **Typecheck**: `npm run typecheck`
- **Codegen**: `npm run codegen`
- **DB Push**: `npm run db:push -- --force` (non-interactive via `scripts/db-push-pty.py` / `scripts/db-push-noninteractive.sh`)
- **Seed Data**: `npx tsx scripts/seed-vita-pura-satisfaction-survey.ts`
- **Tests**: `bash scripts/run-tests.sh`
- **Required Env Vars**: `DATABASE_URL`, `POSTNORD_API_KEY`, `BRING_API_UID`, `BRING_API_KEY`, `BRING_CUSTOMER_NUMBER`, `WOOCOMMERCE_URL`, `WOOCOMMERCE_CONSUMER_KEY`, `WOOCOMMERCE_CONSUMER_SECRET`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `TWILIO_STATUS_CALLBACK_URL`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `SESSION_SECRET`, `REPLIT_CONNECTORS_HOSTNAME`, `PUBLIC_BASE_URL`, `ADMIN_USERNAME`, `ADMIN_EMAIL`, `FRONT_ID`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `VIPPS_CLIENT_ID`, `VIPPS_CLIENT_SECRET`, `VIPPS_SUBSCRIPTION_KEY`, `VIPPS_MERCHANT_SERIAL_NUMBER`, `VIPPS_WEBHOOK_SECRET`, `KLARNA_USERNAME`, `KLARNA_PASSWORD`, `KLARNA_WEBHOOK_SECRET`, `SHIPPING_FROM_NAME`, `SHIPPING_DEFAULT_CARRIER`, `STOREFRONT_PUBLIC_URL`, `STOREFRONT_BOOTSTRAP_ADMIN_URL`, `STOREFRONT_DEPLOY_ALLOW_INSECURE`, `META_PIXEL_ID`, `GOOGLE_ADS_CUSTOMER_ID`, `GOOGLE_ADS_DEVELOPER_TOKEN`, `WEBHOOK_INBOX_RETENTION_DAYS` (default 30).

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
- **ORM**: Drizzle ORM with PostgreSQL.
- **Validation**: Zod.
- **Build Tool**: Vite.
- **AI/ML**: Anthropic Claude (content/ads), OpenAI GPT-4o (Orb AI, analytics), TensorFlow.js (conversion prediction), ml-kmeans (visitor clustering).
- **Image/Video**: Sharp, Remotion (server-side only), fluent-ffmpeg.
- **Rich Text Editor**: Tiptap.
- **Data Visualization**: Recharts, D3.
- **Animations**: Framer Motion.
- **Drag & Drop**: @dnd-kit.

## Where things live

- **Client Source:** `client/` (admin, customer portal, public status page)
  - `client/src/pages/admin/`: Admin panel pages.
  - `client/src/pages/min-side/`: Customer portal pages.
  - `client/src/App.tsx`: Main application routing.
- **Server Source:** `server/` (backend logic, routes, services, scheduler)
  - `server/routes/`: API routes.
  - `server/services/`: Business logic and external integrations.
  - `server/scheduler/`: Scheduled jobs.
- **Shared Code:** `shared/` (shared types, Zod schemas, Drizzle ORM schemas)
- **Database Schemas (Source of Truth):** `shared/schema/`
- **API Contracts (Storefront):** `shared/contracts/storefront-v1.ts`
- **UI Theme Files:** `client/src/index.css` (global luxury theme), admin uses scoped CSS (`.admin-nerve-scope`).
- **External Mockups:** `artifacts/mockup-sandbox/`
- **Storefront Template:** `artifacts/storefront-template/`
- **Storefront Implementations:** `artifacts/storefront-royal-tan/`
- **Architecture Decisions:** `docs/architecture/`
- **Internal Storefront SDK:** `packages/storefront-sdk/`
- **Database Migrations:** `migrations/`
- **Email Templates:** `server/email-templates-defaults.ts`
- **SMS Templates:** `server/sms-templates-defaults.ts`
- **AI Prompts:** `server/services/ai-prompts-store.ts`

## Architecture decisions

- **Multi-Front Platform**: Core MatrixCORE Admin drives multiple customer-facing storefronts (e.g., Royal Tan, Vita Pura) from a single admin interface and customer graph for cross-front fraud detection and unified analytics. Storefronts interact via a formal `/api/storefront/v1` contract using `X-Front-Slug` header for stateless communication. `front_id` is used across most domain tables, but `customers` remains global.
- **Modular Backend**: Organized into route files, business logic services, specialized engines, and job modules for clear separation of concerns.
- **AI-First Design**: Deep integration of AI (Anthropic Claude, OpenAI GPT-4o, TensorFlow.js) across content generation, marketing, customer intelligence, and an interactive AI assistant (Orb). AI provider abstraction (`ai-provider.ts`) handles fallbacks.
- **Sequential Checkout Pipeline**: A robust checkout process (`checkout-pipeline.ts`) orchestrates bot protection, validation, identity graph analysis, fraud scoring, SMS verification, credit policy evaluation, and tracking gate decisions.
- **PSP Adapter Pattern**: Payment Service Providers (Stripe, Vipps, Klarna) are integrated via an adapter pattern, allowing flexible addition of new providers. Each provider has per-front configurations.
- **Shared Caching with Pub/Sub Invalidation**: Storefront caches (product listings, ratings) use a `SharedCache` abstraction with Postgres `LISTEN/NOTIFY` for cross-process invalidation in horizontally scaled environments.
- **Behavioral Fraud Engine**: Collects and scores user behavior signals (keyboard, mouse, paste) during checkout to prevent fraud.

## Product

- **E-commerce**: Single-product subscription, automated order processing, fraud detection, WooCommerce integration, CLV/RFM analysis, abandoned cart recovery, replenishment predictions, Norwegian phone/address lookup.
- **Tracking & Attribution**: Dual-layer visitor/session ID tracking, Meta Pixel/CAPI, Google Ads/GA4 Enhanced Conversions, internal tracking, partner tracking.
- **AI Systems**: Orb AI Assistant (GPT-4o powered admin copilot), AI-driven content generation (Claude), AI creative studio for ads, intelligent media library, multi-motor image/video generation with AI quality gates, comprehensive brandbook system, AI visibility dashboard, performance analytics, natural language report generation, conversion prediction.
- **Campaign Page Engine**: AI-powered generation of various campaign page templates with dynamic routing, A/B testing, and SEO.
- **Admin Panel (MatrixCORE)**: Customizable dashboard with modules for sales, articles, content automation (Autopilot), marketing, creative intelligence, ads partner management, and analytics.
- **Customer Hub**: 360° customer profiles with order history, tracking timelines, communication logs, and AI recommendations.
- **Ads Partners System**: Admin-side management and external portal for ad partners.
- **Content Pipeline (Autopilot)**: Automated content generation from keyword research to publication, SEO scoring, and internal linking.
- **Review System**: Product and video reviews with admin management.
- **Customer Self-Service Portal (`/min-side`)**: Subscribers can view/manage subscriptions, order history, and update personal info.
- **Inventory Management**: Multi-warehouse, bundles, purchase orders, bulk price import, audit logs.
- **Billing & Accounting**: Sequential invoice numbering, KID generation, PDF invoices, 3PL integration (PostNord, Bring), NS 4102 accounting, automated payment matching.
- **Marketing Orchestration**: Drag-and-drop flow builder, push notifications, cross-channel sending, campaign publishing to Meta/Google/TikTok.
- **Visual Workflow Builder (iPaaS)**: No-code visual workflow builder for triggers, actions, conditions, splits, and transformations.
- **Satisfaction Survey System**: Visual builder, AI assistance, approval queue for user-generated content (UGC) with gift card rewards, reporting, A/B testing.

## User preferences

- Preferred communication style: Simple, everyday language (Norwegian)

## Gotchas

- **DB Schema Drift:** `npm run db:push -- --force` is the canonical way to apply schema changes. `scripts/db-push-noninteractive.sh` handles this for automation. Avoid manual `psql` unless absolutely necessary; ensure changes are reflected in Drizzle schema files.
- **Drizzle DDL Limitations:** Column renames and complex schema changes can block `db:push`, sometimes requiring direct SQL `ALTER TABLE` statements. The `orders` table does not have an `updatedAt` column; do not include it in update operations.
- **Vite HMR Conflicts:** Vite HMR is disabled (`hmr: false`) to prevent conflicts with WebSocket servers (`/ws`, `/ws/orb-realtime`); manual refresh may be needed for some client-side changes.
- **SSRF Guards:** External URL lookups include robust SSRF protection; `WOO_ALLOW_INSECURE_URL=true` or `STOREFRONT_DEPLOY_ALLOW_INSECURE=true` can bypass locally.
- **Webhook Secrets:** `RESEND_WEBHOOK_SECRET`, `STRIPE_WEBHOOK_SECRET`, and `KLARNA_WEBHOOK_SECRET` are crucial for webhook verification in production.
- **Klarna Webhooks:** Do not have signing; rely on a shared bearer token.
- **Twilio DLR:** Twilio DLR route is fail-closed; if `TWILIO_AUTH_TOKEN` is not configured, it returns 503 for unsigned requests.
- **Vipps Recurring:** `agreementId` must be present in subscription metadata for renewals.
- **Stripe API Versioning:** Avoid pinning `apiVersion` in the Stripe adapter; let the SDK pick up the default.
- **Tracking Event Kinds:** Use specific event kinds like `purchase_pixel` and `purchase_capi` for tracking, not generic `"purchase"`.
- **Rate Limiting:** Be aware of API rate limits for Twilio, Resend, Anthropic, and OpenAI.
- **Feature Flags:** Storefront features are controlled by per-front feature flags (`front_feature_flags` table).
- **Cache Invalidation:** Changes to products, product images, economics, or inventory require invalidating the `storefront-list-cache` for immediate reflection on the storefront.
- **AI Model Costs:** OpenAI GPT-4o usage can incur significant costs; monitor AI-powered features.
- **Admin CSS Isolation:** Global CSS in `client/src/index.css` applies luxury styling; admin-specific styling is scoped via `.admin-nerve-scope` to prevent leakage.
- **FFmpeg Concurrency:** FFmpeg render jobs are limited to 2 parallel executions to prevent server overload.
- **WooCommerce Config:** Environment variables are fallback; primary config is in the `sites` table.
- **Connector Weekly Report:** Mandag 07:xx Europe/Oslo via `runHourlyTasks`; idempotent pr. ISO-uke i `automation_runs` (kind=`connector_weekly_report`). Konfig under `system_settings.CONNECTOR_WEEKLY_REPORT`. CSV-vedlegg sendes via `getResendClient()` (eksportert fra `server/email.ts`).

## Pointers

- **Project Architecture Documentation:** `docs/architecture/`
  - **Architecture Overview:** `docs/architecture/00-overview.md`
  - **Multi-Front Architecture:** `docs/architecture/01-multi-front.md`
  - **Data Model:** `docs/architecture/02-data-model.md`
  - **Checkout Pipeline:** `docs/architecture/03-checkout-pipeline.md`
  - **Invoice Lifecycle:** `docs/architecture/04-invoice-lifecycle.md`
  - **3PL Integration:** `docs/architecture/05-3pl-integration.md`
  - **Accounting:** `docs/architecture/06-accounting.md`
  - **Fraud & Identity:** `docs/architecture/07-fraud-and-identity.md`
  - **Tracking Firewall:** `docs/architecture/08-tracking-firewall.md`
  - **Credit Policy:** `docs/architecture/09-credit-policy.md`
  - **Front vs Admin Separation:** `docs/architecture/14-front-vs-admin.md`
- **Partner Portal Deploy/CORS Runbook:** `docs/partner-portal.md`
- **Satisfaction Survey Design:** `.local/analyse-tilfredshet-undersokelse-2026.md`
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
- **Resend API:** [https://resend.com/docs](https://resend.com/docs)
- **Twilio API:** [https://www.twilio.com/docs](https://www.twilio.com/docs)
- **Replit Connectors Documentation:** [https://docs.replit.com/misc/connectors](https://docs.replit.com/misc/connectors)
- **TensorFlow.js Docs:** [https://www.tensorflow.org/js](https://www.tensorflow.org/js)
- **Remotion Docs:** [https://www.remotion.dev/](https://www.remotion.dev/)
- **Zod Docs:** [https://zod.dev/](https://zod.dev/)
- **Xyflow (ReactFlow):** [https://xyflow.com/](https://xyflow.com/)
