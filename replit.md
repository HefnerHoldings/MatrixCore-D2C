# Royal Tan Command Center

Royal Tan is a luxury e-commerce platform for subscription-based beta-carotene supplements, aiming to maximize conversion and streamline operations through various integrated portals and AI-driven features.

## Run & Operate

- **Run development server:** `npm run dev`
- **Build for production:** `npm run build`
- **Typecheck:** `npm run typecheck`
- **Push DB schema:** `npm run db:push` (use `-- --force` for non-interactive)
- **Seed Vita Pura survey data:** `npx tsx scripts/seed-vita-pura-satisfaction-survey.ts`
- **Run all tests:** `bash scripts/run-tests.sh`
- **Required ENV vars:** `DATABASE_URL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `RESEND_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `META_ACCESS_TOKEN`, `META_APP_SECRET`, `META_PIXEL_ID`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_ADS_CUSTOMER_ID`, `GOOGLE_ANALYTICS_PROPERTY_ID`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `VIPPS_CLIENT_ID`, `VIPPS_CLIENT_SECRET`, `VIPPS_SUBSCRIPTION_KEY`, `VIPPS_MSN`, `KLARNA_USERNAME`, `KLARNA_PASSWORD`, `KLARNA_WEBHOOK_SECRET`, `POSTNORD_API_KEY`, `BRING_API_KEY`, `BRING_API_UID`, `BRING_CUSTOMER_NUMBER`, `WOOCOMMERCE_URL`, `WOOCOMMERCE_CONSUMER_KEY`, `WOOCOMMERCE_CONSUMER_SECRET`, `SHIPPING_FROM_NAME`, `SHIPPING_FROM_STREET`, `SHIPPING_FROM_ZIP`, `SHIPPING_FROM_CITY`, `SHIPPING_FROM_COUNTRY`, `SHIPPING_FROM_EMAIL`, `SHIPPING_FROM_PHONE`, `SHIPPING_DEFAULT_CARRIER`, `SHIPPING_DEFAULT_WEIGHT_GRAMS`, `ADMIN_EMAIL`, `RESEND_WEBHOOK_SECRET`, `TWILIO_STATUS_CALLBACK_URL`, `STOREFRONT_BOOTSTRAP_ADMIN_URL`, `STOREFRONT_DEPLOY_ALLOW_INSECURE`, `REPLIT_CONNECTORS_HOSTNAME`, `STOREFRONT_PUBLIC_URL`, `STOREFRONT_ADMIN_BASE_URL`, `POSTNORD_API_BASE_URL`, `POSTNORD_SERVICE_CODE`, `POSTNORD_SANDBOX`, `BRING_API_BASE_URL`, `BRING_PRODUCT_CODE`, `BRING_SANDBOX`.

## Stack

- **Frontend:** React 19, TypeScript, Vite 7, Tailwind CSS v4, shadcn/ui, TanStack React Query, wouter
- **Backend:** Node.js, Express, TypeScript
- **Database:** PostgreSQL
- **ORM:** Drizzle ORM
- **AI/ML:** Anthropic Claude, OpenAI GPT-4o, TensorFlow.js, ml-kmeans
- **Validation:** Zod
- **Build Tool:** Vite

## Where things live

- `client/`: Frontend application code (Admin panel, customer portal, public pages).
- `server/`: Backend application code (API routes, services, scheduler).
- `shared/`: Shared types, Zod schemas, and Drizzle ORM schemas.
  - `shared/schema/`: Database schemas (source of truth for DB).
  - `shared/contracts/storefront-v1.ts`: Storefront API contracts (source of truth for API).
- `artifacts/mockup-sandbox/`: Isolated Vite preview for visual iterations.
- `artifacts/storefront-royal-tan/`: Royal Tan storefront implementation.
- `docs/architecture/`: Architecture decision records.
- `migrations/`: Drizzle ORM database migrations.
- `public/`: Static assets.
- `packages/storefront-sdk/`: Internal SDK for storefront interactions.
- `server/services/ai-prompts-store.ts`: AI Prompts.
- `server/email-templates-defaults.ts`: Email Templates.
- `server/sms-templates-defaults.ts`: SMS Templates.

## Architecture decisions

- **Multi-Front Architecture:** Supports multiple customer-facing storefronts from a single admin platform. `front_id` isolates most data, but the `customers` table is global for cross-front fraud detection and CRM.
- **AI Provider Abstraction:** A central `ai-provider.ts` manages AI calls, abstracting Anthropic Claude and OpenAI GPT-4o, with automatic fallback for resilience.
- **Payment Provider Adapter Pattern:** A PSP layer following an adapter pattern allows easy integration of new payment providers (Stripe, Vipps, Klarna currently) by implementing a common interface.
- **Checkout Pipeline:** A sequential, pluggable, highly configurable pipeline handles bot protection, data normalization/validation, identity graph scoring, fraud detection, SMS verification, credit evaluation, and tracking dispatch.
- **Behavioral Fraud Engine:** Detects and scores behavioral signals during checkout to prevent fraud, utilizing composite scoring and signature matching.
- **Separated Storefront and Admin:** Storefronts communicate via a formal `storefront-v1` API contract, enforcing clear separation and independent deployments, using `X-Front-Slug` header for stateless communication.
- **Shared Cache Abstraction:** Utilizes a shared cache mechanism (`SharedCache`) for storefront data, employing Postgres `LISTEN/NOTIFY` for cross-process invalidation to enable horizontal scaling.

## Product

- **E-commerce & Subscription:** Single-product subscription model with automated order processing, fraud detection, WooCommerce integration, CLV/RFM analysis, and abandoned cart recovery.
- **AI-Powered Content & Marketing:** Orb AI Assistant (voice-enabled admin copilot), Claude-based Norwegian SEO article generation, AI-driven ad creation (Creative Studio), and predictive analytics (conversion probability, creative fatigue detection).
- **Admin Panel (MatrixCORE):** Customizable dashboard with modules for sales, content, marketing, creative intelligence, and multi-front management.
- **Customer Portal (`Min side`):** Self-service portal for subscribers to manage subscriptions, view order history, and update details, with secure SMS/email login.
- **Financial & Logistics Integrations:** Full invoice lifecycle, 3PL integrations (PostNord, Bring), NS 4102 accounting plan, and automated payment matching.
- **Visual Workflow Builder:** iPaaS-style engine (`Workflows`) allowing admins to visually connect triggers, actions, conditions, and transformations.
- **Customer Satisfaction Survey System:** Comprehensive survey creation, AI-powered sentiment analysis, automated rewards, and admin approval queue for user-generated content.

## User preferences

- Preferred communication style: Simple, everyday language (Norwegian)

## Gotchas

- **DB Schema Drift:** `npm run db:push -- --force` is for schema changes; review migration output. Raw SQL is sometimes preferred for additive changes.
- **Vite HMR:** Disabled for WebSocket compatibility; manual refresh might be needed for some client-side changes.
- **AI Fallbacks:** AI integrations have automatic fallbacks (e.g., Anthropic to OpenAI); monitor these for critical functions.
- **Stripe API Versioning:** Avoid pinning `apiVersion` in the Stripe adapter; let the SDK pick up the default.
- **Drizzle ORM `updatedAt`:** The `orders` table does not have an `updatedAt` column; do not include it in update operations.
- **Tracking Event Kinds:** Use specific event kinds like `purchase_pixel` and `purchase_capi` for tracking, not generic `"purchase"`.
- **SSRF Guards:** Backend lookups have strict SSRF protections; allow insecure URLs with environment flags only in development.
- **Klarna Webhooks:** Do not have signing; rely on a shared bearer token.
- **Vipps Recurring:** `agreementId` must be present in subscription metadata for renewals.
- **Admin CSS Isolation**: Global luxury theme CSS needs to be overridden within `.admin-nerve-scope` for correct admin UI display.
- **Tracking Firewall:** Checkout pipeline includes a tracking firewall that queues or discards tracking events based on fraud scores.
- **Feature Flags:** Storefront features are controlled by per-front feature flags (`front_feature_flags` table).
- **Fraud Engine Column Update:** `composite_fraud_score` and `signature_match_ids` on `orders` are updated via raw SQL due to not being in Drizzle schema.

## Pointers

- **Drizzle ORM:** [https://orm.drizzle.team/](https://orm.drizzle.team/)
- **React Query:** [https://tanstack.com/query/latest](https://tanstack.com/query/latest)
- **Tailwind CSS:** [https://tailwindcss.com/](https://tailwindcss.com/)
- **Vite:** [https://vitejs.dev/](https://vitejs.dev/)
- **Anthropic Claude:** [https://www.anthropic.com/product/claude](https://www.anthropic.com/product/claude)
- **OpenAI GPT-4o:** [https://openai.com/gpt-4o](https://openai.com/gpt-4o)
- **WooCommerce API:** [https://woocommerce.github.io/woocommerce-rest-api-docs/](https://woocommerce.github.io/woocommerce-rest-api-docs/)
- **PostNord API:** [https://developer.postnord.com/](https://developer.postnord.com/)
- **Bring API:** [https://developer.bring.com/](https://developer.bring.com/)
- **Resend API:** [https://resend.com/docs](https://resend.com/docs)
- **Twilio API:** [https://www.twilio.com/docs](https://www.twilio.com/docs)
- **Stripe API:** [https://stripe.com/docs/api](https://stripe.com/docs/api)
- **Vipps ePayment API:** [https://developer.vipps.no/documentation/epayment](https://developer.vipps.no/documentation/epayment)
- **Klarna Checkout API:** [https://docs.klarna.com/](https://docs.klarna.com/)
- **TensorFlow.js:** [https://www.tensorflow.org/js](https://www.tensorflow.org/js)
- **Xyflow (ReactFlow):** [https://xyflow.com/](https://xyflow.com/)
- **shadcn/ui:** [https://ui.shadcn.com/](https://ui.shadcn.com/)
- **React Hook Form:** [https://react-hook-form.com/](https://react-hook-form.com/)
- **Zod:** [https://zod.dev/](https://zod.dev/)
- **Remotion:** [https://www.remotion.dev/docs](https://www.remotion.dev/docs)
- **Tiptap:** [https://tiptap.dev/](https://tiptap.dev/)
- **@dnd-kit:** [https://dndkit.com/](https://dndkit.com/)
- **Node:test:** [https://nodejs.org/api/test.html](https://nodejs.org/api/test.html)
- **Vitest:** [https://vitest.dev/guide/](https://vitest.dev/guide/)
- **Internal Architecture Docs:** `docs/architecture/`
- **Royal Tan Architecture Docs:** `docs/architecture/`
- **Partner-portal deploy/CORS-runbook:** `docs/partner-portal.md`
- **Survey System Analysis:** `.local/analyse-tilfredshet-undersokelse-2026.md`