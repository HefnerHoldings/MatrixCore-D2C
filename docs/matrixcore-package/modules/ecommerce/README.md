# E-commerce

WooCommerce integration with order sync, webhook handler, fraud detection engine (scoring system), abandoned cart recovery, and delayed conversion tracking.

## Depends On

- Core (database, storage, auth, scheduler)

## Files Included

### Server

- `server/woocommerce.ts` — WooCommerce REST API client for order sync and product management
- `server/woo-webhook.ts` — WooCommerce webhook handler for real-time event processing
- `server/woo-retry.ts` — Retry logic for failed WooCommerce API calls with exponential backoff
- `server/fraud-engine.ts` — Scoring-based fraud detection: customer block status, address hash matching, phone/email velocity checks, VPN detection, order value anomalies. Threshold: score >= 31 triggers manual review.
- `server/abandoned-cart-scheduler.ts` — Detects and flags abandoned shopping carts for recovery
- `server/delayed-conversion.ts` — Tracks conversions that occur after the initial session
- `server/routes/orders.ts` — Order CRUD, WooCommerce sync, customer management, fraud detection endpoints
- `server/scheduler/ecommerce-jobs.ts` — Automated jobs: abandoned cart detection, dropout analysis, audience sync, customer match polling, hypothesis loop-closing, model retraining, subscription sync

### Client

- `client/src/pages/bestill.tsx` — Order/checkout page
- `client/src/pages/takk.tsx` — Thank you / order confirmation page
- `client/src/components/admin/CustomersTab.tsx` — Customer management tab
- `client/src/components/admin/DriftDashboard.tsx` — Operations dashboard
- `client/src/components/admin/DriftTab.tsx` — Operations tab
- `client/src/components/admin/FraudTab.tsx` — Fraud detection and review tab
- `client/src/components/admin/OrdersTab.tsx` — Order management tab
- `client/src/components/admin/OrdreTab.tsx` — Order overview tab
- `client/src/components/admin/WooCommerceTab.tsx` — WooCommerce sync status and settings
- `client/src/components/landing/BuyModal.tsx` — Purchase modal component
- `client/src/components/landing/OrderSection.tsx` — Order section on landing pages

## Environment Variables

| Variable | Description |
|----------|-------------|
| `WOOCOMMERCE_URL` | WooCommerce store URL (e.g., `https://your-store.com`) |
| `WOOCOMMERCE_KEY` | WooCommerce REST API consumer key |
| `WOOCOMMERCE_SECRET` | WooCommerce REST API consumer secret |
| `WOOCOMMERCE_WEBHOOK_SECRET` | Secret for verifying incoming WooCommerce webhook signatures |

## Setup

1. Ensure the Core module is installed and configured.
2. Set the WooCommerce environment variables.
3. Copy the server files into `server/` and client files into `client/src/`.
4. Register the order route module in `server/routes.ts`.
5. Register the ecommerce scheduler jobs in `server/scheduler/index.ts`.
6. Configure 4 WooCommerce webhooks in your WooCommerce admin panel:

### Webhook Setup

Create the following webhooks in WooCommerce > Settings > Advanced > Webhooks, all pointing to your server's webhook endpoint:

| Webhook | Topic | Delivery URL |
|---------|-------|-------------|
| Order Created | `order.created` | `https://your-domain.com/api/woo-webhook` |
| Order Updated | `order.updated` | `https://your-domain.com/api/woo-webhook` |
| Order Deleted | `order.deleted` | `https://your-domain.com/api/woo-webhook` |
| Subscription Updated | `subscription.updated` | `https://your-domain.com/api/woo-webhook` |

Set the webhook secret to match your `WOOCOMMERCE_WEBHOOK_SECRET` environment variable.

## Features

- WooCommerce REST API integration for order and product sync
- Real-time webhook processing for order lifecycle events
- Retry logic with exponential backoff for failed API calls
- Fraud detection engine with multi-factor scoring:
  - Customer block status check (instant 100 score)
  - Address hash matching against known fraud profiles
  - Phone/email velocity detection (multiple orders in short period)
  - VPN detection flag
  - Order value anomaly detection
  - Configurable threshold (score >= 31 holds order for review)
- Abandoned cart detection and recovery scheduling
- Delayed conversion tracking for cross-session attribution
- Customer management with address tracking
- Operations dashboard with order KPIs
- Subscription sync and status management
- Order confirmation page with thank-you flow
