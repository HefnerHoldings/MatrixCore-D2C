# Royal Tan Command Center

Royal Tan is a luxury e-commerce platform offering subscription-based beta-carotene supplements, enhancing conversion and streamlining operations through various portals and advanced AI.

## Run & Operate

- **Run Dev Server:** `npm run dev`
- **Build:** `npm run build`
- **Typecheck:** `npm run typecheck`
- **DB Push (migrate schema):** `npm run db:push` (use `npm run db:push -- --force` for non-interactive schema sync or `scripts/db-push-noninteractive.sh`)
- **Required Env Vars:** `DATABASE_URL`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `RESEND_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `WOOCOMMERCE_URL`, `WOOCOMMERCE_CONSUMER_KEY`, `WOOCOMMERCE_CONSUMER_SECRET`, `REPLIT_CONNECTORS_HOSTNAME`, `ADMIN_USERNAME`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `STRIPE_SECRET_KEY`, `VIPPS_CLIENT_SECRET`, `KLARNA_API_SECRET`
- **Scheduler:** `server/scheduler/index.ts` (runs daily, hourly, and quick tasks)
- **Email/SMS Templates:** `server/email-templates-defaults.ts`, `server/sms-templates-defaults.ts`
- **Shipping Adapters:** `server/services/shipping/{postnord-adapter,bring-adapter}.ts` (configure with `POSTNORD_API_KEY` / `BRING_API_KEY` etc.)

## Stack

- **Frontend:** React 19, TypeScript, Vite 7, Tailwind CSS v4, shadcn/ui, TanStack React Query, wouter
- **Backend:** Node.js, Express, TypeScript
- **Database:** PostgreSQL, Drizzle ORM
- **AI/ML:** Anthropic Claude, OpenAI GPT-4o, TensorFlow.js, ml-kmeans
- **Image/Video:** Sharp, Remotion, FFmpeg
- **Build Tool:** Vite

## Where things live

- **DB Schema:** `shared/schema/` (split into `core.ts`, `orders.ts`, `content.ts`, `marketing.ts`, `system.ts`, `intelligence.ts`, `admin-modules.ts`, `billing.ts`, `accounting.ts`, `checkout.ts`, `payments.ts`, `behavioral.ts`, `inventory-ext.ts`, `drift-konsoll.ts`, `surveys.ts`)
- **API Contracts (Storefront):** `shared/contracts/storefront-v1.ts`
- **Frontend Source:** `client/src/`
- **Admin Panel Source:** `client/src/pages/admin/_shell/`
- **Storefront Source:** `artifacts/storefront-royal-tan/src/`
- **Backend Services:** `server/services/`
- **API Routes:** `server/routes/`
- **AI Engines:** `server/engines/`
- **Migrations:** `migrations/`
- **Architecture Docs:** `docs/architecture/`
- **User Preferences:** `_Populate as you build_`

## Architecture decisions

- **Modular Backend:** Backend is structured into modular route, service, engine, and job files for maintainability and scalability.
- **Dedicated Admin/Storefront Separation:** A formal contract layer (`shared/contracts/storefront-v1.ts`) and separate build/deployment for the storefront ensure strict separation from the admin platform, improving security and performance.
- **AI-First Approach:** Deep integration of AI across content generation, ad creation, customer support (Orb AI), and analytics, with a fallback mechanism (Claude to GPT-4o).
- **Idempotent Operations:** Many critical operations (email dispatch, payment webhooks, gift card issuance, campaign triggers) are designed with idempotency using unique constraints or metadata to prevent duplicate processing.
- **Transparent Disclaimers:** UI components for features lacking full backend implementation (e.g., specific inventory or payment methods) include clear disclaimers, indicating proxy data or missing integrations.

## Product

- **E-commerce:** Subscription management, automated order processing, fraud detection, WooCommerce integration, CLV/RFM analysis, abandoned cart recovery.
- **AI Content & Ads:** AI-powered SEO article generation, Creative Studio for ad production (images/videos), brandbook generation, AI Visibility Dashboard.
- **Admin (MatrixCORE):** Customizable dashboard with modules for sales, content automation, marketing, creative intelligence, and ads partner management. Features a 5-hub navigation (MatrixCore, Nettbutikk, Innhold & SEO, Markedsføring, Koblinger).
- **Customer Hub:** 360° customer profiles with order history, tracking timelines, communication logs, and AI recommendations.
- **Automation & Workflows:** Visual workflow builder (iPaaS engine) for connecting triggers, actions, conditions, and transformations. Automated content pipelines and intelligent targeting.
- **Customer Portal (Min side):** Self-service portal for subscribers to manage subscriptions, view order history, update details, and claim survey rewards.
- **Payments & Billing:** Multi-PSP support (Stripe, Vipps, Klarna), invoice generation (PDF, KID), 3PL integration, NS 4102 accounting.
- **Behavioral Fraud Engine:** Collects behavioral signals during checkout for composite fraud scoring and identity graph analysis.
- **Satisfaction Surveys:** Comprehensive system with visual builder, AI assistance, approval queue for user-generated content (UGC), and robust reporting/analytics.

## User preferences

- Preferred communication style: Simple, everyday language (Norwegian)

## Gotchas

- **Vite HMR:** Disabled for WebSocket stability; manual refresh might be needed for some frontend changes.
- **Drizzle DB Sync:** `npm run db:push` can be interactive; use `npm run db:push -- --force` or `scripts/db-push-noninteractive.sh` to bypass prompts in CI/CD.
- **WooCommerce Connection:** Requires `https://` URLs and blocks private IPs for SSRF protection; `WOO_ALLOW_INSECURE_URL=true` bypasses this in dev.
- **Stripe/Vipps/Klarna Webhooks:** Require specific webhook secrets and might need `req.rawBody` handling for signature verification.
- **Behavioral Engine:** `composite_fraud_score` and `signature_match_ids` columns on `orders` are managed via raw SQL, not directly by Drizzle schema.
- **Storefront Asset Building:** `npm run build` now creates multiple artifacts for admin and storefront; ensure correct deployment targets.
- **Timezones:** AI Pulse pre-warm cron specifically uses `Europe/Oslo` for its 05:00 AM trigger.

## Pointers

- **Replicon Connectors:** [https://www.replit.com/docs/replit-deployments/connectors](https://www.replit.com/docs/replit-deployments/connectors)
- **Drizzle ORM:** [https://orm.drizzle.team/docs/overview](https://orm.drizzle.team/docs/overview)
- **Tailwind CSS:** [https://tailwindcss.com/docs](https://tailwindcss.com/docs)
- **React Query:** [https://tanstack.com/query/latest](https://tanstack.com/query/latest)
- **Wouter:** [https://docs.wouter.com/](https://docs.wouter.com/)
- **Anthropic Claude:** [https://docs.anthropic.com/claude/](https://docs.anthropic.com/claude/)
- **OpenAI GPT-4o:** [https://platform.openai.com/docs/models/gpt-4o](https://platform.openai.com/docs/models/gpt-4o)
- **Stripe API:** [https://stripe.com/docs/api](https://stripe.com/docs/api)
- **Vipps API:** [https://developer.vipps.no/](https://developer.vipps.no/)
- **Klarna API:** [https://docs.klarna.com/](https://docs.klarna.com/)
- **WooCommerce API:** [https://woocommerce.github.io/woocommerce-rest-api-docs/](https://woocommerce.github.io/woocommerce-rest-api-docs/)
- **Remotion:** [https://www.remotion.dev/docs](https://www.remotion.dev/docs)
- **TensorFlow.js:** [https://www.tensorflow.org/js](https://www.tensorflow.org/js)
- **ReactFlow (for workflow builder):** [https://reactflow.dev/docs](https://reactflow.dev/docs)
- **NS 4102 (Norwegian Accounting Standard):** [https://www.regnskapnorge.no/faglig/lover-og-regler/regnskapsloven/ns-4102/](https://www.regnskapnorge.no/faglig/lover-og-regler/regnskapsloven/ns-4102/)