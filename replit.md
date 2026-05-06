# Royal Tan Command Center

Royal Tan is a luxury e-commerce platform for subscription-based beta-carotene supplements, aiming to maximize conversion and streamline operations through various integrated portals and AI-driven features.

## Run & Operate

- `npm run dev`: Starts the development server.
- `npm run build`: Builds the application for production.
- `npm run typecheck`: Runs TypeScript type checking.
- `npm run db:push`: Pushes Drizzle ORM schema changes to the database.
- `npx tsx scripts/seed-vita-pura-satisfaction-survey.ts`: Seeds Vita Pura survey data.
- `bash scripts/run-tests.sh`: Runs all backend and storefront tests.
- **Env Vars:** `WOOCOMMERCE_URL`, `POSTNORD_API_KEY`, `BRING_API_UID`, `SHIPPING_FROM_NAME`, `ADMIN_USERNAME`, `RESEND_WEBHOOK_SECRET`, `VAPID_PUBLIC_KEY`, `TWILIO_STATUS_CALLBACK_URL`, `STOREFRONT_BOOTSTRAP_ADMIN_URL`, `ADMIN_EMAIL`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `REPLIT_CONNECTORS_HOSTNAME`.

## Stack

- **Frontend:** React 19, TypeScript, Vite 7, Tailwind CSS v4, shadcn/ui, TanStack React Query, wouter.
- **Backend:** Node.js, Express, TypeScript.
- **Database:** PostgreSQL, Drizzle ORM.
- **AI/ML:** Anthropic Claude, OpenAI GPT-4o, TensorFlow.js, ml-kmeans.
- **Build Tool:** Vite.
- **Validation:** Zod.

## Where things live

- `client/`: Frontend application code.
- `server/`: Backend application code (routes, services, scheduler).
- `shared/`: Shared types, schemas, and contracts.
    - `shared/schema/`: Database schemas (source of truth).
    - `shared/contracts/storefront-v1.ts`: Storefront API contracts (source of truth).
- `artifacts/mockup-sandbox/`: Isolated Vite preview for visual iterations.
- `artifacts/storefront-royal-tan/`: Royal Tan storefront implementation.
- `docs/architecture/`: Architecture decision records.
- `migrations/`: Drizzle ORM database migrations.
- `server/services/ai-prompts-store.ts`: AI Prompts.
- `server/email-templates-defaults.ts`: Email Templates.
- `server/sms-templates-defaults.ts`: SMS Templates.

## Architecture decisions

- **Multi-front Platform:** Designed to host multiple customer-facing storefronts from a single admin backend, sharing a global customer graph for cross-front fraud detection and analytics.
- **AI Provider Abstraction:** A central `ai-provider.ts` manages AI calls, abstracting Anthropic Claude and OpenAI GPT-4o, with automatic fallback for resilience.
- **Payment Provider Adapter Pattern:** A PSP layer following an adapter pattern allows easy integration of new payment providers (Stripe, Vipps, Klarna currently) by implementing a common interface.
- **Checkout Pipeline:** Implemented a sequential, highly configurable checkout pipeline integrating bot protection, validation, identity graph scoring, fraud detection, SMS verification, credit policy, and tracking gate decisions.
- **Behavioral Fraud Engine:** Detects and scores behavioral signals during checkout to prevent fraud, utilizing composite scoring and signature matching.

## Product

- **E-commerce & Subscription:** Single-product subscription model with automated order processing, fraud detection, WooCommerce integration, CLV/RFM analysis, and abandoned cart recovery.
- **AI-Powered Content & Marketing:** Orb AI Assistant, Claude-based Norwegian SEO article generation, AI-driven ad creation, predictive analytics.
- **Admin Panel (MatrixCORE):** Customizable dashboard with modules for sales, content, marketing, creative intelligence, and multi-front management.
- **Customer Portal (`Min side`):** Self-service portal for subscribers to manage subscriptions, view order history, and update details.
- **Financial & Logistics Integrations:** Full invoice lifecycle, 3PL integrations (PostNord, Bring), NS 4102 accounting plan, and automated payment matching.
- **Visual Workflow Builder:** An iPaaS-style engine (`Workflows`) allowing admins to visually connect triggers, actions, conditions, and transformations.
- **Customer Satisfaction Survey System:** Comprehensive survey creation, AI-powered sentiment analysis, automated rewards, and admin approval queue for user-generated content.

## User preferences

- Preferred communication style: Simple, everyday language (Norwegian)

## Gotchas

- **Vite HMR:** Disabled for WebSocket compatibility; manual refresh might be needed for some client-side changes.
- **DB Migrations:** Complex schema changes might require manual `psql` commands or `scripts/db-push-noninteractive.sh` to bypass interactive prompts.
- **Stripe API Versioning:** Avoid pinning `apiVersion` in the Stripe adapter; let the SDK pick up the default.
- **Drizzle ORM `updatedAt`:** The `orders` table does not have an `updatedAt` column.
- **Tracking Event Kinds:** Use specific event kinds like `purchase_pixel` and `purchase_capi` for tracking.
- **SSRF Guards:** Backend lookups have strict SSRF protections; allow insecure URLs with environment flags only in development.
- **Klarna Webhooks:** Do not have signing; rely on a shared bearer token.
- **Vipps Recurring:** `agreementId` must be present in subscription metadata for renewals.
- **Admin CSS Isolation**: Global luxury theme CSS needs to be overridden within `.admin-nerve-scope` for correct admin UI display.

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
- **Internal Architecture Docs:** `docs/architecture/`
- **Survey System Analysis:** `.local/analyse-tilfredshet-undersokelse-2026.md`