# Royal Tan Command Center

Royal Tan is a luxury e-commerce platform for subscription-based beta-carotene supplements, aiming to maximize conversion and streamline operations through various integrated portals.

## Run & Operate

- **Run Dev Server:** `npm run dev`
- **Build:** `npm run build`
- **Typecheck:** `npm run typecheck`
- **Database Push:** `npm run db:push`
- **Database Migrate:** `npx drizzle-kit migrate`
- **Tests:** `bash scripts/run-tests.sh` (backend & storefront)
- **Environment Variables:** `WOOCOMMERCE_URL`, `WOOCOMMERCE_CONSUMER_KEY`, `WOOCOMMERCE_CONSUMER_SECRET`, `POSTNORD_API_KEY`, `BRING_API_UID`, `BRING_API_KEY`, `BRING_CUSTOMER_NUMBER`, `RESEND_WEBHOOK_SECRET`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID` (valgfri — aktiverer Twilio Verify), `ADMIN_USERNAME`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CACHE_TRANSPORT`, `STOREFRONT_BOOTSTRAP_ADMIN_URL`.

## Stack

- **Frontend:** React 19, TypeScript, Vite 7, Tailwind CSS v4, shadcn/ui, TanStack React Query, wouter.
- **Backend:** Node.js, Express, TypeScript.
- **ORM:** Drizzle ORM (PostgreSQL).
- **Validation:** Zod.
- **AI:** Anthropic Claude, OpenAI GPT-4o, TensorFlow.js, ml-kmeans.
- **Build Tool:** Vite.
- **Video Processing:** Remotion (server-side), fluent-ffmpeg.

## Where things live

- **Client Source:** `client/src/` (aliased as `@/`)
- **Shared Code:** `shared/` (aliased as `@shared/`)
- **Database Schemas:** `shared/schema/` (e.g., `shared/schema/orders.ts`, `shared/schema/content.ts`)
- **API Routes:** `server/routes/`
- **Business Logic Services:** `server/services/`
- **Migrations:** `migrations/`
- **Storefront SDK:** `packages/storefront-sdk/`
- **Royal Tan Storefront:** `artifacts/storefront-royal-tan/`
- **Storefront Contracts:** `shared/contracts/storefront-v1.ts`

## Architecture decisions

- **Multi-Front Architecture:** Designed to support multiple customer-facing storefronts from a single admin platform, ensuring a global customer graph for cross-front fraud detection and analytics.
- **AI-First Approach:** Deep integration of AI (Anthropic Claude, OpenAI GPT-4o) across content generation, ad creation, customer intelligence, and an interactive AI assistant (Orb AI).
- **Modular Monorepo:** Frontend and backend are distinct but coexist in a monorepo, allowing shared types and efficient development while enabling separate deployment.
- **Layered Caching & Idempotency:** Extensive use of caching (in-memory, PostgreSQL NOTIFY for cross-process invalidation) and idempotent operations across payment gateways, email dispatches, and inventory updates for performance and reliability.
- **Strict Data Model for Financials:** Detailed schema for invoicing, accounting, and payment matching (including KID, NS 4102, 3PL integration) ensures legal compliance and financial accuracy.

## Product

- **E-commerce:** Single-product subscription, automated order processing, fraud detection, WooCommerce integration, CLV/RFM analysis, abandoned cart recovery, Norwegian specific lookups.
- **AI Systems:** Orb AI Assistant, AI-powered content generation, Creative Studio for ads, Creative Intelligence Engines, Intelligent Brand Gallery, AI-driven quality gates for visuals, AI Visibility Dashboard.
- **Campaign Management:** AI-powered campaign page engine, article-to-campaign automation, admin panel (MatrixCORE) for sales, content, marketing, and analytics.
- **Customer Hub:** 360° customer profiles, order history, tracking timelines, communication logs, AI recommendations.
- **Partner Portals:** External portals for ad partners with tracking and brand gallery access.
- **Automated Workflows:** Configurable content pipeline (Autopilot), visual workflow builder (iPaaS engine) for triggers, actions, and conditions.
- **Self-Service Customer Portal:** `/min-side` for subscription management, order history, and self-service actions (pause, skip, cancel).
- **Behavioral Fraud Engine:** Collects browser signals, aggregates session metrics, and scores visitors to detect and block fraudulent activities.
- **Faktura-verifisering:** 2-stegs fakturakjøp med SMS-kode (Twilio Verify-støttet, fallback til egen kode-flyt) + nummer-oppslag som auto-fyller navn/adresse via det eksisterende `/api/order/lookup`-systemet (signert engangs-token + rate-limit). Aktiveres per front via `invoice_verification`-feature.
- **Satisfaction Survey System:** Customizable surveys with visual builder, AI assistance, approval queue for UGC, and integrated reward (gift card) system.

## User preferences

- Preferred communication style: Simple, everyday language (Norwegian)

## Gotchas

- **Drizzle DB Sync:** `npm run db:push` can be interactive; use `scripts/db-push-noninteractive.sh` for automation or `npx drizzle-kit migrate` for explicit migrations.
- **Vite HMR:** Disabled for WebSocket compatibility; changes require manual refresh.
- **WooCommerce Fallback:** `WOOCOMMERCE_URL`/`WOOCOMMERCE_CONSUMER_KEY`/`WOOCOMMERCE_CONSUMER_SECRET` are fallback env vars, primary credentials are in the `sites` table.
- **Stripe API Versioning:** Avoid pinning `apiVersion` in Stripe adapters as SDK types may not align with `LatestApiVersion`.
- **`updatedAt` Columns:** `orders` table does not have an `updatedAt` column; do not include it in update statements.
- **Admin CSS Scoping:** Global CSS rules for public pages can leak into the admin interface if not properly scoped with `.admin-nerve-scope`.
- **React Deduplication:** When embedding sandbox components, ensure React instances are deduped to avoid `useContext` errors.

## Pointers

- **AI Provider Integration:** `server/services/ai-provider.ts`
- **WooCommerce Integration:** `server/services/woocommerce.ts`
- **SMS-verifisering (kode + Twilio Verify):** `server/services/sms-verification.ts`, `server/services/twilio-verify-adapter.ts`
- **Nummer-oppslag (InTouch/NROP/Woo + signert token):** `server/woocommerce.ts` (`lookupCustomerByPhone`), `server/routes/orders.ts` (`/api/order/lookup` + `/lookup-token`), `server/security/lookup-token.ts`
- **Shipping Adapters:** `server/services/shipping/index.ts`
- **Email Templates:** `server/email-templates-defaults.ts`
- **SMS Templates:** `server/sms-templates-defaults.ts`
- **Drizzle ORM Documentation:** [https://orm.drizzle.team/docs/overview](https://orm.drizzle.team/docs/overview)
- **Tailwind CSS Documentation:** [https://tailwindcss.com/docs](https://tailwindcss.com/docs)
- **React Query Documentation:** [https://tanstack.com/query/latest/docs/react/overview](https://tanstack.com/query/latest/docs/react/overview)
- **Node.js Express Documentation:** [https://expressjs.com/](https://expressjs.com/)
- **Vite Documentation:** [https://vitejs.dev/](https://vitejs.dev/)
- **Stripe API Documentation:** [https://stripe.com/docs/api](https://stripe.com/docs/api)
- **Vipps Developer Portal:** [https://developer.vipps.no/](https://developer.vipps.no/)
- **Klarna API Reference:** [https://docs.klarna.com/](https://docs.klarna.com/)
- **PostgreSQL Documentation:** [https://www.postgresql.org/docs/](https://www.postgresql.org/docs/)
- **Architecture Documentation:** `docs/architecture/`