# Royal Tan Command Center

Royal Tan is a luxury e-commerce platform for subscription-based beta-carotene supplements, aiming to maximize conversion and streamline operations.

## Run & Operate
- **Run Dev Server**: `npm run dev`
- **Build**: `npm run build` (builds admin, Royal Tan storefront, and server-side components)
- **Typecheck**: `npm run typecheck`
- **DB Push**: `npm run db:push` (use `-- --force` for non-interactive, `-- --dry-run` to preview)
- **Codegen**: `npm run codegen` (for Drizzle ORM)

**Required Environment Variables**:
- `DATABASE_URL`: PostgreSQL connection string.
- `SESSION_SECRET`: For Express sessions.
- `VITE_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`: For web push notifications.
- `OPENAI_API_KEY` / `ANTHROPIC_API_KEY`: For AI services.
- `RESEND_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`: For email and SMS.
- `POSTNORD_API_KEY`, `BRING_API_KEY`, `BRING_API_UID`, `BRING_CUSTOMER_NUMBER`: For shipping.
- `WOOCOMMERCE_URL`, `WOOCOMMERCE_CONSUMER_KEY`, `WOOCOMMERCE_CONSUMER_SECRET`: For WooCommerce integration (can be managed via DB for multi-site).
- `REPLIT_CONNECTORS_HOSTNAME`: For Replit-managed external services.

## Stack
- **Frontend**: React 19, TypeScript, Vite 7, Tailwind CSS v4, shadcn/ui, TanStack React Query, wouter.
- **Backend**: Node.js, Express, TypeScript, Drizzle ORM, PostgreSQL.
- **AI/ML**: Anthropic Claude, OpenAI GPT-4o, TensorFlow.js, ml-kmeans.
- **Image/Video**: Sharp, Remotion, fluent-ffmpeg.
- **Validation**: Zod.
- **Build Tool**: Vite.

## Where things live
- `client/`: Frontend (React) application.
- `server/`: Backend (Node.js/Express) application.
- `shared/`: Shared types, Zod schemas, and Drizzle ORM schema definitions.
  - `shared/schema/`: Database schema definitions (source of truth).
  - `shared/contracts/storefront-v1.ts`: Storefront API contracts.
- `artifacts/mockup-sandbox/`: Admin UI mockup sandbox (design only, not deployed).
- `artifacts/storefront-royal-tan/`: Royal Tan storefront application (deployed separately).
- `packages/storefront-sdk/`: Storefront SDK for interacting with the storefront API.
- `docs/architecture/`: Architectural decision records.
- `migrations/`: Drizzle ORM database migrations.

## Architecture decisions
- **Multi-Front Architecture**: Supports multiple customer-facing storefronts (e.g., Royal Tan, Vita Pura) from a single admin backend, allowing for shared customer graphs for fraud detection and analytics.
- **Storefront/Admin Contract Separation**: A formal API contract (`shared/contracts/storefront-v1.ts`) governs communication between independent storefront applications and the admin backend, ensuring clear boundaries and enabling independent deployments.
- **Sequential Checkout Pipeline**: A robust, multi-stage checkout process handles bot protection, validation, identity resolution, fraud scoring, SMS verification, credit checks, and atomic order creation before dispatching to tracking and fulfillment.
- **Composite Payment Provider Layer**: An adapter pattern for payment service providers (PSP) allows integration with multiple providers (Stripe, Vipps, Klarna) via a common interface, abstracting vendor-specific logic and webhook handling.
- **Behavioral Fraud Engine**: Integrates real-time behavioral signals (keyboard, mouse, paste events) from the checkout process to calculate a composite fraud score, influencing order approval and tracking decisions.

## Product
- **Subscription E-commerce**: Core business model around beta-carotene supplement subscriptions.
- **AI-Powered Content & Marketing**: Advanced AI for SEO article generation, ad creative production, brandbook creation, and performance analytics.
- **Admin Dashboard (MatrixCORE)**: Comprehensive admin panel with modules for sales, content, marketing, customer management, and system configuration.
- **Customer Portal**: Self-service portal for subscribers to manage subscriptions, view order history, and access documents.
- **Omni-channel Communication**: Integrated email (Resend) and SMS (Twilio) for transactional and marketing communications.
- **Workflow Automation (iPaaS)**: Visual, no-code workflow builder for automating business processes based on triggers and actions.
- **Satisfaction Survey System**: Customizable survey builder with AI assistance, tiered rewards (gift cards), and admin moderation queues for user-generated content.
- **Advanced Inventory Management**: Multi-warehouse support, bundles, purchase orders, bulk price imports, and audit logs.
- **Accounting & Billing Integration**: Invoice generation (PDF), KID numbers, NS 4102 accounting principles, bank import matching, and dunning processes.

## User preferences
- Preferred communication style: Simple, everyday language (Norwegian)

## Gotchas
- **DB Schema Drift**: `npm run db:push` can sometimes block on interactive prompts. Use `scripts/db-push-noninteractive.sh` for automation or `-- --force` for non-interactive application of changes.
- **WooCommerce Connection**: Requires careful configuration of credentials, primarily via the `sites` table in the DB, with env vars as fallback. Includes SSRF protection.
- **Vite HMR/WebSocket Conflicts**: Vite HMR is disabled in `server/vite.ts` to prevent conflicts with custom WebSocket servers.
- **Stripe Webhook Secret**: `RESEND_WEBHOOK_SECRET` and `TWILIO_AUTH_TOKEN` are crucial for webhook verification; ensure they are set in production.
- **Storefront Deployment**: The Royal Tan storefront is a physically separate Vite app; any client-side changes for the storefront must be built and deployed independently.
- **NerveShell CSS Scoping**: Global luxury theme CSS in `client/src/index.css` can bleed into admin UI; ensure `.admin-nerve-scope` class and scoped overrides are correctly applied.
- **React Deduplication**: When integrating components from the mockup sandbox, ensure React and other shared libraries are deduped in `vite.config.ts` to prevent `useContext` errors.

## Pointers
- **Drizzle ORM Documentation**: [https://orm.drizzle.team/docs/overview](https://orm.drizzle.team/docs/overview)
- **Tailwind CSS Documentation**: [https://tailwindcss.com/docs](https://tailwindcss.com/docs)
- **TanStack Query Documentation**: [https://tanstack.com/query/latest](https://tanstack.com/query/latest)
- **wouter Documentation**: [https://www.npmjs.com/package/wouter](https://www.npmjs.com/package/wouter)
- **Vite Documentation**: [https://vitejs.dev/guide/](https://vitejs.dev/guide/)
- **Anthropic Claude Documentation**: [https://docs.anthropic.com/](https://docs.anthropic.com/)
- **OpenAI API Documentation**: [https://platform.openai.com/docs/overview](https://platform.openai.com/docs/overview)
- **Drizzle Kit Migrations**: [https://orm.drizzle.team/kit-docs/overview](https://orm.drizzle.team/kit-docs/overview)
- **Architectural Decision Records**: `docs/architecture/`
- **Testing**: Run `bash scripts/run-tests.sh` for all backend and storefront tests.