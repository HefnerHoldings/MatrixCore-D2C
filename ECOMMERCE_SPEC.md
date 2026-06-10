# ECommerce Analytics & Fraud Detection — Technical Specification

**Project**: Betakaroten.plus (Ditt Produkt™)
**Version**: 2.0 — ECommerce Intelligence Module
**Date**: 2026-02-15
**Status**: Pre-build specification

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [System Architecture Overview](#2-system-architecture-overview)
3. [Current State Analysis](#3-current-state-analysis)
4. [Database Schema — New Tables](#4-database-schema--new-tables)
5. [Database Schema — Modified Tables](#5-database-schema--modified-tables)
6. [Facebook Conversions API v22.0 Upgrade](#6-facebook-conversions-api-v220-upgrade)
7. [Delayed Conversion Tracking](#7-delayed-conversion-tracking)
8. [WooCommerce Webhook Receiver](#8-woocommerce-webhook-receiver)
9. [Fraud Detection Engine](#9-fraud-detection-engine)
10. [WooCommerce Data Sync](#10-woocommerce-data-sync)
11. [WooCommerce Attribution Keys](#11-woocommerce-attribution-keys)
12. [Enhanced Client-Side Tracking](#12-enhanced-client-side-tracking)
13. [Admin UI — Screen Layouts](#13-admin-ui--screen-layouts)
14. [AI Analytics Engine](#14-ai-analytics-engine)
15. [API Endpoints — Complete Reference](#15-api-endpoints--complete-reference)
16. [Data Flow Diagrams](#16-data-flow-diagrams)
17. [Environment Variables & Secrets](#17-environment-variables--secrets)
18. [Dependencies](#18-dependencies)
19. [File Map — What Changes Where](#19-file-map--what-changes-where)
20. [Build Order & Dependencies](#20-build-order--dependencies)

---

## 1. Executive Summary

This module transforms the existing order/analytics system into a full ECommerce intelligence platform with:

- **Facebook CAPI v22.0** with 10/10 EMQ score (Event Match Quality)
- **Delayed conversion tracking** — Purchase events only fire after WooCommerce order approval
- **Fraud detection engine** — 0-100 scoring for invoice-based payment risk
- **WooCommerce webhook integration** — Real-time order status sync
- **Customer intelligence** — CLV calculation, RFM segmentation, journey analysis
- **Enhanced tracking** — Scroll depth, CTA interactions, exit intent, time-on-page
- **Admin dashboard** — 6 dedicated ECommerce tabs with full data visibility

### Business Context

Ditt Produkt sells beta-carotene subscriptions via invoice (faktura) in Norway. This payment model creates fraud risk because products ship before payment. The system must:

1. Score fraud risk BEFORE creating WooCommerce orders
2. Auto-hold high-risk orders for manual review
3. Only send Facebook Purchase events after WooCommerce confirms order approval
4. Never attribute revenue to Facebook for cancelled/fraudulent orders
5. Build historical fraud profiles from WooCommerce cancellation data

---

## 2. System Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                        CLIENT (Browser)                             │
│                                                                     │
│  ┌──────────────┐  ┌──────────────┐  ┌───────────────────────────┐ │
│  │ useAnalytics  │  │ fbTracking   │  │ useEnhancedTracking       │ │
│  │ (pageview,    │  │ (pixel +     │  │ (scroll, clicks, time,    │ │
│  │  funnel,      │  │  CAPI proxy) │  │  exit intent, screen)     │ │
│  │  conversion)  │  │              │  │                           │ │
│  └──────┬───────┘  └──────┬───────┘  └────────────┬──────────────┘ │
│         │                 │                        │                │
│         ▼                 ▼                        ▼                │
│  ┌─────────────────────────────────────────────────────────────────┐│
│  │                    /api/* endpoints                             ││
│  └─────────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────────────────┐
│                        SERVER (Express)                             │
│                                                                     │
│  ┌───────────────┐  ┌──────────────┐  ┌──────────────────────────┐ │
│  │  routes.ts     │  │  facebook.ts  │  │  woocommerce.ts         │ │
│  │  (API layer)   │  │  (CAPI v22)   │  │  (orders, sync)         │ │
│  └───────┬───────┘  └──────┬───────┘  └──────────┬───────────────┘ │
│          │                 │                      │                 │
│  ┌───────┴───────┐  ┌─────┴────────┐  ┌─────────┴───────────────┐ │
│  │  storage.ts    │  │  fb-events.ts │  │  fraud-engine.ts        │ │
│  │  (DB queries)  │  │  (event log)  │  │  (scoring, profiles)    │ │
│  └───────┬───────┘  └──────────────┘  └──────────────────────────┘ │
│          │                                                          │
│  ┌───────┴───────────────────────────────────────────────────────┐  │
│  │               woo-webhook-receiver.ts                         │  │
│  │  (HMAC-verified endpoint for WooCommerce order updates)       │  │
│  └───────────────────────────────────────┬───────────────────────┘  │
│          │                               │                          │
│  ┌───────┴───────┐               ┌──────┴──────────────────────┐   │
│  │  woo-sync.ts   │               │  delayed-conversion.ts      │   │
│  │  (periodic     │               │  (pending→approved→fire FB) │   │
│  │   import)      │               │                             │   │
│  └───────────────┘               └──────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────────────────┐
│                        EXTERNAL SERVICES                            │
│                                                                     │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────────┐  │
│  │ Facebook      │  │ WooCommerce  │  │ InTouch / NROP           │  │
│  │ Graph API     │  │ REST API     │  │ (Phone lookup)           │  │
│  │ v22.0         │  │ + Webhooks   │  │                          │  │
│  └──────────────┘  └──────────────┘  └──────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────────────────┐
│                        DATABASE (PostgreSQL)                        │
│                                                                     │
│  Existing:   orders, sessions, page_views, conversions,             │
│              funnel_events, ab_tests, ab_test_impressions           │
│                                                                     │
│  NEW:        customers, touchpoints, fb_event_log,                  │
│              fraud_profiles, pending_conversions,                    │
│              woo_sync_log, customer_addresses                       │
│                                                                     │
│  MODIFIED:   orders (+ fraud columns, + woo status columns)         │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 3. Current State Analysis

### What Exists Today

| Component | File | Lines | Status | Issues |
|-----------|------|-------|--------|--------|
| FB CAPI | `server/facebook.ts` | 290 | Working | v21.0 (deprecated), no `contents[]`, no `external_id` on most events, no dedup on ViewContent/AddPaymentInfo/Lead |
| FB Client Tracking | `client/src/lib/fbTracking.ts` | 152 | Working | No `_fbc` cookie generation from fbclid, no `external_id`, missing dedup on 3 events |
| WooCommerce | `server/woocommerce.ts` | 384 | Working | Custom `_utm_*` keys (not official), no order notes, no webhook receiver |
| Orders Table | `shared/schema.ts:225` | 30 cols | Working | No fraud score, no WooCommerce sync status, no IP address, no device type |
| Analytics Hook | `client/src/hooks/useAnalytics.ts` | 200 | Working | No scroll depth, no CTA clicks, no time-on-page, no exit intent |
| UTM Capture | `client/src/hooks/useUtmCapture.ts` | 80 | Working | Missing session page count, screen size, device type in order data |
| Webhook Service | `server/webhook-service.ts` | 108 | Working | Outbound only — no inbound receiver for WooCommerce webhooks |
| Order Route | `server/routes.ts:935` | 70 | Working | No fraud check before WooCommerce, sends FB Purchase immediately, no order notes |
| Admin Dashboard | `client/src/pages/admin/index.tsx` | 3571 | Working | No Kunder/Svindel/WooCommerce/UTM tabs, orders tab basic |

### Critical Gaps

1. **Facebook EMQ Score**: Currently ~4/10. Missing: `external_id` (always), `contents[]` array, `_fbc` cookie generation, dedup on 3 events
2. **Purchase Timing**: FB Purchase fires immediately at order creation — should wait for WooCommerce approval
3. **Fraud Detection**: Zero fraud scoring — all orders go through regardless of risk
4. **Customer Database**: No persistent customer records — each order is isolated
5. **WooCommerce Sync**: One-way only (create orders) — no status updates, no cancellation tracking
6. **Behavioral Data**: Only pageviews tracked — no scroll, clicks, time, or exit intent

---

## 4. Database Schema — New Tables

### 4.1 `customers` — Customer Intelligence

```typescript
export const customers = pgTable("customers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  phone: text("phone").notNull().unique(),            // Norwegian phone (8 digits), primary identifier
  email: text("email"),                                // May be empty (InTouch doesn't provide)
  firstName: text("first_name"),
  lastName: text("last_name"),
  
  // Lifetime metrics
  totalOrders: integer("total_orders").default(0),
  totalRevenue: integer("total_revenue").default(0),   // In NOK øre (cents)
  cancelledOrders: integer("cancelled_orders").default(0),
  clv: integer("clv").default(0),                      // Customer Lifetime Value in NOK
  
  // Fraud scoring
  fraudScore: integer("fraud_score").default(0),       // 0-100
  fraudFlags: text("fraud_flags"),                     // JSON array of triggered rules
  isBlocked: boolean("is_blocked").default(false),     // Manually blocked
  
  // Attribution (first touch)
  firstUtmSource: text("first_utm_source"),
  firstUtmMedium: text("first_utm_medium"),
  firstUtmCampaign: text("first_utm_campaign"),
  firstLandingPage: text("first_landing_page"),
  firstReferrer: text("first_referrer"),
  
  // Attribution (last touch)
  lastUtmSource: text("last_utm_source"),
  lastUtmMedium: text("last_utm_medium"),
  lastUtmCampaign: text("last_utm_campaign"),
  
  // RFM Segmentation
  rfmRecency: integer("rfm_recency"),                 // Days since last order
  rfmFrequency: integer("rfm_frequency"),             // Order count
  rfmMonetary: integer("rfm_monetary"),               // Total spend
  rfmSegment: text("rfm_segment"),                    // "champion", "loyal", "at_risk", etc.
  
  // Timestamps
  firstOrderAt: timestamp("first_order_at"),
  lastOrderAt: timestamp("last_order_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("customers_phone_idx").on(table.phone),
  index("customers_email_idx").on(table.email),
  index("customers_fraud_score_idx").on(table.fraudScore),
  index("customers_rfm_segment_idx").on(table.rfmSegment),
]);
```

**Purpose**: Central customer record. Phone is the primary identifier (Norwegian market — phone lookup is step 1 of checkout). Links all orders, fraud history, and attribution data.

**Why phone is unique**: The checkout flow starts with phone number → auto-fills name/address from InTouch. This is the only guaranteed identifier. Email is often empty or fake for invoice fraud.

### 4.2 `customer_addresses` — Address History for Fraud Detection

```typescript
export const customerAddresses = pgTable("customer_addresses", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id").references(() => customers.id),
  phone: text("phone").notNull(),                      // Denormalized for fast lookup
  
  address: text("address").notNull(),
  zipCode: text("zip_code").notNull(),
  city: text("city").notNull(),
  
  // Fraud matching
  normalizedAddress: text("normalized_address"),        // Lowercase, stripped, for fuzzy match
  addressHash: text("address_hash"),                    // SHA256 for exact match
  
  timesUsed: integer("times_used").default(1),
  lastUsedAt: timestamp("last_used_at").defaultNow(),
  
  // Linked names (for "same address, different name" detection)
  names: text("names"),                                 // JSON array: ["Ola Nordmann", "Kari Nordmann"]
  
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("customer_addresses_phone_idx").on(table.phone),
  index("customer_addresses_hash_idx").on(table.addressHash),
  index("customer_addresses_zip_idx").on(table.zipCode),
]);
```

**Purpose**: Tracks every address used per customer. Detects:
- Same address, different names (40 fraud points)
- Address reuse across different phones (25 fraud points)
- Known fraud addresses from cancelled orders

### 4.3 `touchpoints` — Behavioral Tracking

```typescript
export const touchpoints = pgTable("touchpoints", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id"),
  visitorId: text("visitor_id").notNull(),
  page: text("page").notNull(),
  
  // Engagement metrics
  scrollDepthMax: integer("scroll_depth_max"),          // 0-100 percentage
  scrollDepthAvg: integer("scroll_depth_avg"),
  timeOnPageMs: integer("time_on_page_ms"),             // Milliseconds
  
  // Interaction tracking
  ctaClicks: text("cta_clicks"),                        // JSON array: ["bestill-hero", "bestill-sticky"]
  ctaClickCount: integer("cta_click_count").default(0),
  formInteractions: integer("form_interactions").default(0), // Number of form field focuses
  
  // Exit behavior
  exitIntent: boolean("exit_intent").default(false),    // Mouse moved to top of viewport
  exitIntentCount: integer("exit_intent_count").default(0),
  bounced: boolean("bounced").default(false),           // Left within 10 seconds
  
  // Device context
  screenWidth: integer("screen_width"),
  screenHeight: integer("screen_height"),
  deviceType: text("device_type"),                      // mobile, tablet, desktop
  
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("touchpoints_visitor_idx").on(table.visitorId),
  index("touchpoints_session_idx").on(table.sessionId),
  index("touchpoints_page_idx").on(table.page),
]);
```

**Purpose**: Rich behavioral data per page visit. Used for:
- Identifying high-intent visitors (deep scroll + multiple CTA clicks)
- A/B test analysis (which variant has better engagement?)
- Fraud correlation (fraud orders often have < 10 seconds on page)
- Conversion path optimization (which pages drive most engagement?)

### 4.4 `fb_event_log` — Facebook CAPI Audit Trail

```typescript
export const fbEventLog = pgTable("fb_event_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  eventName: text("event_name").notNull(),              // PageView, ViewContent, Purchase, etc.
  eventId: text("event_id").notNull(),                  // Deduplication ID
  eventTime: integer("event_time").notNull(),           // Unix timestamp
  
  // Request data
  eventSourceUrl: text("event_source_url"),
  actionSource: text("action_source").default("website"),
  
  // User data params sent (for EMQ scoring)
  hasEmail: boolean("has_email").default(false),
  hasPhone: boolean("has_phone").default(false),
  hasFirstName: boolean("has_fn").default(false),
  hasLastName: boolean("has_ln").default(false),
  hasExternalId: boolean("has_external_id").default(false),
  hasFbp: boolean("has_fbp").default(false),
  hasFbc: boolean("has_fbc").default(false),
  hasIp: boolean("has_ip").default(false),
  hasUserAgent: boolean("has_ua").default(false),
  hasCity: boolean("has_city").default(false),
  hasZip: boolean("has_zip").default(false),
  hasCountry: boolean("has_country").default(false),
  
  // Contents array (new for v22)
  hasContents: boolean("has_contents").default(false),
  
  // Param count for EMQ calculation
  paramCount: integer("param_count").default(0),        // How many of the above are true
  
  // Result
  success: boolean("success").default(false),
  errorMessage: text("error_message"),
  fbResponseId: text("fb_response_id"),                 // Facebook's response events_received ID
  
  // Context
  orderId: text("order_id"),                            // Local order ID if applicable
  wooOrderId: text("woo_order_id"),                     // WooCommerce order ID
  visitorId: text("visitor_id"),
  isDelayed: boolean("is_delayed").default(false),      // Was this a delayed conversion?
  
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("fb_event_log_event_name_idx").on(table.eventName),
  index("fb_event_log_created_idx").on(table.createdAt),
  index("fb_event_log_order_idx").on(table.orderId),
  index("fb_event_log_success_idx").on(table.success),
]);
```

**Purpose**: Complete audit trail for every Facebook CAPI call. Enables:
- EMQ score tracking over time (param coverage per event type)
- Debugging failed events
- Confirming delayed Purchase events fired correctly
- Admin diagnostics panel showing event health

### 4.5 `pending_conversions` — Delayed Purchase Event Queue

```typescript
export const pendingConversions = pgTable("pending_conversions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").references(() => orders.id),
  wooOrderId: text("woo_order_id"),
  
  // Stored event data (everything needed to fire FB Purchase later)
  eventId: text("event_id").notNull(),                  // Pre-generated for dedup
  eventSourceUrl: text("event_source_url").notNull(),
  
  // User data snapshot at order time
  email: text("email"),
  phone: text("phone"),
  firstName: text("first_name"),
  lastName: text("last_name"),
  city: text("city"),
  zipCode: text("zip_code"),
  externalId: text("external_id"),                      // visitor_id or customer_id
  clientIpAddress: text("client_ip_address"),
  clientUserAgent: text("client_user_agent"),
  fbc: text("fbc"),
  fbp: text("fbp"),
  
  // Order data
  orderValue: integer("order_value").notNull(),         // In NOK
  currency: text("currency").default("NOK"),
  
  // UTM data snapshot
  utmSource: text("utm_source"),
  utmMedium: text("utm_medium"),
  utmCampaign: text("utm_campaign"),
  utmTerm: text("utm_term"),
  utmContent: text("utm_content"),
  
  // Status tracking
  status: text("status").default("pending"),            // pending, fired, cancelled, fraud_blocked
  firedAt: timestamp("fired_at"),                       // When the FB event was actually sent
  cancelledAt: timestamp("cancelled_at"),
  cancelReason: text("cancel_reason"),                  // "woo_cancelled", "fraud_detected", etc.
  
  // Fraud context
  fraudScore: integer("fraud_score").default(0),
  fraudBlocked: boolean("fraud_blocked").default(false),
  
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("pending_conv_status_idx").on(table.status),
  index("pending_conv_woo_idx").on(table.wooOrderId),
  index("pending_conv_order_idx").on(table.orderId),
]);
```

**Purpose**: Queue for delayed Facebook Purchase events. Lifecycle:

1. Order created → `pending_conversions` row with `status: "pending"`
2. WooCommerce webhook says `status: processing/completed` → fire FB event → `status: "fired"`
3. WooCommerce webhook says `status: cancelled/refunded` → `status: "cancelled"`
4. Fraud score > 60 at order time → `status: "fraud_blocked"` (never fires)

### 4.6 `fraud_profiles` — Historical Fraud Data

```typescript
export const fraudProfiles = pgTable("fraud_profiles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  
  // Identifiers (at least one required)
  phone: text("phone"),
  email: text("email"),
  ipAddress: text("ip_address"),
  addressHash: text("address_hash"),
  
  // Source
  source: text("source").notNull(),                     // "woo_cancelled", "manual", "auto_detected"
  wooOrderId: text("woo_order_id"),
  
  // Risk data
  riskType: text("risk_type").notNull(),                // "cancellation", "chargeback", "velocity", "address_abuse"
  severity: text("severity").default("medium"),         // "low", "medium", "high", "critical"
  
  // Context
  details: text("details"),                             // JSON with additional context
  isActive: boolean("is_active").default(true),
  
  createdAt: timestamp("created_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at"),                   // Some profiles expire (e.g., velocity after 30 days)
}, (table) => [
  index("fraud_profiles_phone_idx").on(table.phone),
  index("fraud_profiles_email_idx").on(table.email),
  index("fraud_profiles_ip_idx").on(table.ipAddress),
  index("fraud_profiles_hash_idx").on(table.addressHash),
  index("fraud_profiles_active_idx").on(table.isActive),
]);
```

**Purpose**: Known-bad identifiers from historical fraud. Built from:
- WooCommerce cancelled orders (periodic sync)
- Manual admin blocks
- Auto-detected patterns (velocity abuse, address manipulation)

### 4.7 `woo_sync_log` — WooCommerce Sync Audit

```typescript
export const wooSyncLog = pgTable("woo_sync_log", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  syncType: text("sync_type").notNull(),                // "orders", "customers", "cancellations"
  status: text("status").notNull(),                     // "running", "completed", "failed"
  
  recordsProcessed: integer("records_processed").default(0),
  recordsCreated: integer("records_created").default(0),
  recordsUpdated: integer("records_updated").default(0),
  errors: text("errors"),                               // JSON array of error messages
  
  startedAt: timestamp("started_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
  duration: integer("duration"),                         // Milliseconds
});
```

**Purpose**: Track every WooCommerce sync operation. Admin can see sync health, last run time, any errors.

---

## 5. Database Schema — Modified Tables

### 5.1 `orders` — Additional Columns

```typescript
// ADD to existing orders table:
ipAddress: text("ip_address"),                          // Client IP at order time
userAgent: text("user_agent"),                          // Browser user agent
deviceType: text("device_type"),                        // mobile, tablet, desktop

// Fraud
fraudScore: integer("fraud_score").default(0),          // 0-100 at order time
fraudFlags: text("fraud_flags"),                        // JSON array of triggered rules
fraudReviewed: boolean("fraud_reviewed").default(false), // Admin has reviewed
fraudReviewedBy: text("fraud_reviewed_by"),             // Admin username
fraudReviewedAt: timestamp("fraud_reviewed_at"),

// WooCommerce sync
wooStatus: text("woo_status"),                          // Latest WooCommerce status
wooSyncedAt: timestamp("woo_synced_at"),                // Last sync timestamp
wooNotes: text("woo_notes"),                            // JSON array of order notes sent

// Session data
sessionPages: integer("session_pages"),                 // Pages viewed this session
sessionEntry: text("session_entry"),                    // First page of session
sessionDuration: integer("session_duration"),            // Seconds from first page to order
screenWidth: integer("screen_width"),
scrollDepthOnCheckout: integer("scroll_depth_checkout"), // How far they scrolled on /bestill

// Facebook tracking
fbEventId: text("fb_event_id"),                         // Pre-generated Purchase event ID
fbPurchaseFired: boolean("fb_purchase_fired").default(false),
fbPurchaseFiredAt: timestamp("fb_purchase_fired_at"),

// Customer link
customerId: varchar("customer_id"),                     // Link to customers table
```

---

## 6. Facebook Conversions API v22.0 Upgrade

### 6.1 Changes Required

| Area | Current (v21.0) | Target (v22.0) |
|------|-----------------|-----------------|
| API Version | `v21.0` (deprecated) | `v22.0` |
| `contents[]` array | Missing | Required on ViewContent, InitiateCheckout, Purchase |
| `external_id` | Only on some events | ALL events (hashed visitor_id) |
| `_fbc` cookie | Read only (often missing) | Generate from `fbclid` URL param |
| Deduplication | Only on PageView, InitiateCheckout, Subscribe, Purchase | ALL events (ViewContent, AddPaymentInfo, Lead added) |
| `contents[].delivery_category` | Missing | `"home_delivery"` for Purchase |
| Event test code | Not used | Support `test_event_code` in dev |

### 6.2 `contents[]` Array Format

```typescript
// Required for ViewContent, InitiateCheckout, AddToCart, Purchase
contents: [
  {
    id: "royal-tan-betakaroten",          // Product SKU
    quantity: 1,
    item_price: 179,                      // Price in NOK
    title: "Ditt Produkt Betakaroten",
    description: "Beta-karoten kosttilskudd",
    brand: "Ditt Produkt",
    category: "Kosttilskudd",
    delivery_category: "home_delivery",   // Only on Purchase
  }
]
```

### 6.3 `_fbc` Cookie Generation

Currently the `_fbc` cookie is only READ. Many visitors arrive with `fbclid` in URL but no `_fbc` cookie (because the Meta Pixel hasn't set it yet, or is blocked).

**Fix**: Generate `_fbc` client-side from `fbclid`:

```typescript
// In client/src/lib/fbTracking.ts
function generateFbcFromFbclid(): string | undefined {
  const params = new URLSearchParams(window.location.search);
  const fbclid = params.get('fbclid');
  if (!fbclid) return undefined;
  
  // Official format: fb.{subdomain_index}.{creation_time}.{fbclid}
  const fbc = `fb.1.${Date.now()}.${fbclid}`;
  
  // Set cookie with 90 day expiry
  const expires = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toUTCString();
  document.cookie = `_fbc=${fbc}; expires=${expires}; path=/; SameSite=Lax`;
  
  return fbc;
}
```

### 6.4 `external_id` Strategy

Use `visitor_id` (from localStorage) as `external_id` on ALL events. This ensures:
- Pre-checkout events (PageView, ViewContent) can be matched to post-checkout events (Purchase)
- Facebook can build a profile across multiple sessions
- Deduplication works even without email/phone

```typescript
// In every FB event call:
external_id: hashValue(visitorId)  // SHA256 hash of rt_visitor_id
```

### 6.5 EMQ Parameter Checklist (Target: 10/10)

| # | Parameter | When Available | Source |
|---|-----------|----------------|--------|
| 1 | `em` (email) | After checkout | Order form |
| 2 | `ph` (phone) | After checkout | Order form |
| 3 | `fn` (first name) | After checkout | Phone lookup / form |
| 4 | `ln` (last name) | After checkout | Phone lookup / form |
| 5 | `external_id` | Always | visitor_id from localStorage |
| 6 | `fbp` | Usually | Meta Pixel cookie |
| 7 | `fbc` | When from FB ad | Generated from fbclid |
| 8 | `client_ip_address` | Always | req.headers['x-forwarded-for'] |
| 9 | `client_user_agent` | Always | req.headers['user-agent'] |
| 10 | `ct` (city) | After checkout | Phone lookup / form |
| 11 | `zp` (zip code) | After checkout | Phone lookup / form |
| 12 | `country` | Always | Hardcoded "no" |

**Progressive enrichment**: Early events (PageView, ViewContent) send params 5-9, 12. Checkout events send all 12.

---

## 7. Delayed Conversion Tracking

### 7.1 Flow Diagram

```
ORDER CREATED                   WOOCOMMERCE WEBHOOK               FACEBOOK
─────────────                   ───────────────────               ────────

Customer submits                                                   
     │                                                             
     ▼                                                             
Fraud check                                                        
     │                                                             
     ├── Score > 60 ──────────────────────────────────────► BLOCKED
     │   (auto-hold)                                      (never fires)
     │                                                             
     ├── Score ≤ 60                                                
     │                                                             
     ▼                                                             
Create WooCommerce order                                           
     │                                                             
     ▼                                                             
Save pending_conversion                                            
(status: "pending")                                                
     │                                                             
     │                           Webhook: order.updated             
     │                           status: "processing"               
     │                                │                             
     │                                ▼                             
     │                           Find pending_conversion             
     │                                │                             
     │                                ▼                             
     │                           Fire FB Purchase ──────────► SENT  
     │                           (status: "fired")         (Revenue attributed)
     │                                                             
     │                           Webhook: order.updated             
     │                           status: "cancelled"                
     │                                │                             
     │                                ▼                             
     │                           Find pending_conversion             
     │                                │                             
     │                                ▼                             
     │                           Cancel ──────────────────► CANCELLED
     │                           (status: "cancelled")     (No revenue)
```

### 7.2 Key Rules

1. **NEVER** fire FB Purchase at order creation time
2. **ALWAYS** pre-generate `eventId` at order time and store it in `pending_conversions`
3. Client-side pixel (`fbq('track', 'Purchase')`) fires immediately for faster signal — but with the SAME `eventId` so Facebook deduplicates
4. Server-side CAPI Purchase only fires after WooCommerce confirms (processing/completed)
5. If WooCommerce says cancelled/refunded/failed → set `pending_conversions.status = "cancelled"`
6. If fraud score > 60 → set `pending_conversions.status = "fraud_blocked"` immediately

### 7.3 Client-Side Pixel vs Server-Side CAPI

The client pixel fires immediately (for speed), but the server event is what Facebook uses for optimization. By using the same `eventId`:
- If WooCommerce approves: CAPI fires → Facebook deduplicates with pixel → counts as 1 event ✓
- If WooCommerce cancels: CAPI never fires → pixel event expires from attribution window → no revenue ✓

---

## 8. WooCommerce Webhook Receiver

### 8.1 Endpoint

```
POST /api/woo/webhook
```

### 8.2 Security: HMAC-SHA256 Verification

WooCommerce sends webhooks with `X-WC-Webhook-Signature` header containing HMAC-SHA256 of the body.

```typescript
function verifyWooWebhook(body: string, signature: string, secret: string): boolean {
  const computed = createHmac('sha256', secret)
    .update(body, 'utf8')
    .digest('base64');
  return timingSafeEqual(
    Buffer.from(signature),
    Buffer.from(computed)
  );
}
```

### 8.3 Handled Topics

| Topic | Action |
|-------|--------|
| `order.updated` (status → processing) | Find pending_conversion, fire FB Purchase, update order.wooStatus |
| `order.updated` (status → completed) | Same as processing (fire if not already fired) |
| `order.updated` (status → cancelled) | Cancel pending_conversion, create fraud_profile, update customer.cancelledOrders |
| `order.updated` (status → refunded) | Same as cancelled |
| `order.updated` (status → failed) | Same as cancelled |
| `order.updated` (status → on-hold) | Update order.wooStatus only (no FB action) |

### 8.4 WooCommerce Webhook Setup

In WooCommerce admin → Settings → Advanced → Webhooks:
- **Name**: Betakaroten.plus Order Sync
- **Status**: Active
- **Topic**: Order updated
- **Delivery URL**: `https://betakaroten.plus/api/woo/webhook`
- **Secret**: Generated and stored as `WOOCOMMERCE_WEBHOOK_SECRET`
- **API Version**: WP REST API v3

### 8.5 Environment Variable Required

```
WOOCOMMERCE_WEBHOOK_SECRET=<generated-secret>
```

---

## 9. Fraud Detection Engine

### 9.1 Scoring Rules (0-100 scale)

| Rule | Points | Description | Detection Method |
|------|--------|-------------|------------------|
| **Same address, different name** | 40 | Address hash matches existing customer_addresses row with different name | `customer_addresses.addressHash` match + name comparison |
| **Velocity abuse** | 30 | >3 orders from same phone in 24 hours | Count orders by phone in last 24h |
| **Repeated cancellations** | 35 | Customer has ≥2 cancelled orders | `customers.cancelledOrders >= 2` |
| **Address fuzzy match to known fraud** | 25 | Address is similar (Levenshtein ≤ 3) to a fraud_profile address | `fraud_profiles.addressHash` fuzzy match |
| **Known fraud phone** | 50 | Phone exists in `fraud_profiles` with source "woo_cancelled" | `fraud_profiles.phone` match |
| **Known fraud email** | 35 | Email exists in `fraud_profiles` | `fraud_profiles.email` match |
| **Known fraud IP** | 20 | IP exists in `fraud_profiles` | `fraud_profiles.ipAddress` match |
| **Suspicious timing** | 15 | Order placed < 30 seconds after first page view | `touchpoints.timeOnPageMs` or session age |
| **Missing email** | 10 | No email provided (or obviously fake pattern) | Regex check: `.+@.+\..+` |
| **Night order** | 5 | Order placed 02:00-05:00 local time (Norway CET) | Time check |

### 9.2 Score Thresholds

| Score Range | Action | WooCommerce Status | FB Purchase |
|-------------|--------|--------------------|-------------|
| 0-30 | ✅ Normal processing | `processing` | Wait for webhook |
| 31-59 | ⚠️ Flag for review | `processing` + admin notification | Wait for webhook |
| 60-100 | 🛑 Auto-hold | `on-hold` + admin notification | `fraud_blocked` (never fires) |

### 9.3 Scoring Function

```typescript
// server/fraud-engine.ts
export async function calculateFraudScore(orderData: {
  phone: string;
  email: string;
  firstName: string;
  lastName: string;
  address: string;
  zipCode: string;
  city: string;
  ipAddress: string;
  sessionDuration?: number;
}): Promise<{
  score: number;
  flags: string[];
  shouldHold: boolean;
  details: Record<string, unknown>;
}>
```

### 9.4 WooCommerce Auto-Hold

When score ≥ 60, the order is created in WooCommerce with `status: "on-hold"` instead of `"processing"`. Additionally, an order note is added:

```
⚠️ Automatisk svindelsjekk: Score {score}/100
Flagg: {flags.join(', ')}
Ordre holdt tilbake for manuell gjennomgang.
```

---

## 10. WooCommerce Data Sync

### 10.1 Sync Operations

| Operation | Frequency | Source | Target |
|-----------|-----------|--------|--------|
| Import cancelled orders | Every 6 hours | WooCommerce `GET /orders?status=cancelled` | `fraud_profiles`, `customers.cancelledOrders` |
| Import customer data | Every 12 hours | WooCommerce `GET /customers` | `customers` table |
| Sync order statuses | Every 1 hour | WooCommerce `GET /orders?modified_after=` | `orders.wooStatus` |
| Import refunded orders | Every 6 hours | WooCommerce `GET /orders?status=refunded` | `fraud_profiles`, `customers` |

### 10.2 Cancellation Import Logic

```
For each cancelled WooCommerce order:
  1. Extract phone, email, IP, billing address
  2. Create/update fraud_profile for each identifier
  3. Update customer.cancelledOrders += 1
  4. Recalculate customer.fraudScore
  5. Log in woo_sync_log
```

### 10.3 Conflict Resolution

- WooCommerce is source of truth for order status
- Local `orders` table is source of truth for UTM/session data (not stored in Woo)
- If WooCommerce has a customer that doesn't exist locally → create
- If local customer has different data than WooCommerce → keep both (WooCommerce data in separate fields)

---

## 11. WooCommerce Attribution Keys

### 11.1 Current (Wrong) → Target (Official)

| Current Key | Official WooCommerce Key | Description |
|-------------|--------------------------|-------------|
| `_utm_source` | `_wc_order_attribution_utm_source` | Campaign source |
| `_utm_medium` | `_wc_order_attribution_utm_medium` | Campaign medium |
| `_utm_campaign` | `_wc_order_attribution_utm_campaign` | Campaign name |
| `_utm_term` | `_wc_order_attribution_utm_term` | Campaign term |
| `_utm_content` | `_wc_order_attribution_utm_content` | Campaign content |
| `_referrer` | `_wc_order_attribution_referrer` | Referrer URL |
| `_landing_page` | `_wc_order_attribution_session_entry` | Entry page |
| (missing) | `_wc_order_attribution_source_type` | "organic", "referral", "utm", "typein" |
| (missing) | `_wc_order_attribution_session_pages` | Pages viewed in session |
| (missing) | `_wc_order_attribution_session_count` | Total sessions for this visitor |
| (missing) | `_wc_order_attribution_device_type` | mobile/tablet/desktop |
| (missing) | `_wc_order_attribution_user_agent` | Full UA string |

### 11.2 Source Type Detection

```typescript
function detectSourceType(utmSource?: string, referrer?: string): string {
  if (utmSource) return "utm";
  if (!referrer) return "typein";
  const referrerHost = new URL(referrer).hostname;
  const searchEngines = ["google", "bing", "yahoo", "duckduckgo"];
  if (searchEngines.some(se => referrerHost.includes(se))) return "organic";
  return "referral";
}
```

### 11.3 Post-Order Notes

After order creation, send an order note via WooCommerce API:

```
POST /wp-json/wc/v3/orders/{id}/notes

{
  "note": "📊 Sporingsinformasjon fra betakaroten.plus:\n
  Kilde: {utmSource} / {utmMedium}\n
  Kampanje: {utmCampaign}\n
  Landingsside: {landingPage}\n
  Sider i økt: {sessionPages}\n
  Tid til konvertering: {timeToConvert}\n
  Enhet: {deviceType}\n
  Svindelscore: {fraudScore}/100\n
  Besøkende siste 24t: {visitors24h}\n
  Konverteringsrate: {conversionRate}%",
  "customer_note": false
}
```

---

## 12. Enhanced Client-Side Tracking

### 12.1 New Hook: `useEnhancedTracking`

```typescript
// client/src/hooks/useEnhancedTracking.ts
export function useEnhancedTracking() {
  // Returns tracking functions and auto-tracks on mount:
  
  // AUTO-TRACKED:
  // - Scroll depth (max and average, throttled to 500ms)
  // - Time on page (tracked via visibility API, paused when tab hidden)
  // - Exit intent (mouseleave on document, mobile: rapid scroll up)
  // - Screen dimensions
  // - Device type
  
  // MANUAL:
  // trackCTAClick(ctaId: string) → logs click on specific CTA button
  // trackFormInteraction() → increments form interaction counter
  // trackScrollMilestone(depth: number) → fires at 25%, 50%, 75%, 100%
  // flush() → sends accumulated data to /api/analytics/touchpoint
}
```

### 12.2 Data Collection Strategy

Data is accumulated client-side and sent in batches:
- On page unload (`beforeunload` + `visibilitychange`)
- Every 30 seconds if there's new data
- On CTA click (immediate)

### 12.3 Session Enrichment

The `useAnalytics` hook is enhanced to track:
- `sessionPages`: Counter incremented on each page view
- `sessionEntry`: First page URL (from sessionStorage)
- `sessionDuration`: Calculated from first pageview timestamp

These values are included in the order creation request.

---

## 13. Admin UI — Screen Layouts

### 13.1 Sidebar Restructure

```
┌────────────────────────────────┐
│  ECOMMERCE                     │ ← NEW section at top
│  ├─ 🛒 Ordre                  │   Enhanced order list with fraud badges
│  ├─ 👤 Kunder                 │   Customer profiles, CLV, RFM
│  ├─ 🛡️ Svindel                │   Fraud dashboard, profiles, rules
│  ├─ 📊 Analytikk             │   Conversion analytics, funnels
│  ├─ 🔄 WooCommerce           │   Sync status, webhook log
│  └─ 🏷️ UTM & Sporing         │   FB events, attribution, tracking health
│                                │
│  INNHOLD                       │ ← Existing (unchanged)
│  ├─ Dashboard                  │
│  ├─ Artikler                   │
│  ├─ Sider                      │
│  ├─ Kategorier                 │
│  └─ Media                      │
│                                │
│  PRODUKSJON                    │ ← Existing (unchanged)
│  ├─ Innholdspipeline           │
│  ├─ AI Generator               │
│  └─ Søkeord                    │
│                                │
│  INNSTILLINGER                 │ ← Existing (unchanged)
│  ├─ Redirects                  │
│  ├─ Maler                      │
│  ├─ Nyhetsbrev                 │
│  ├─ Anmeldelser                │
│  ├─ A/B-testing                │
│  ├─ Integrasjoner              │
│  └─ Brukere                    │
└────────────────────────────────┘
```

### 13.2 Ordre Tab (Enhanced)

```
┌─────────────────────────────────────────────────────────────────────┐
│  ORDRE                                                 Siste 90 dager ▼ │
├─────────────────────────────────────────────────────────────────────┤
│                                                                     │
│  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐     │
│  │ Venter  │ │Behandles│ │  Sendt  │ │Fullført │ │ Feilet  │     │
│  │   12    │ │    8    │ │    3    │ │   245   │ │    5    │     │
│  └─────────┘ └─────────┘ └─────────┘ └─────────┘ └─────────┘     │
│                                                                     │
│  Filter: [Status ▼] [Kilde ▼] [Svindelscore ▼] [Søk...]           │
│                                                                     │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │ #  │ Dato       │ Kunde          │ Verdi │ Kilde    │ Fraud │   │
│  │────┼────────────┼────────────────┼───────┼──────────┼───────│   │
│  │ 1  │ 15.02.2026 │ Ola Nordmann   │ 179kr │ fb/cpc   │ 🟢 5  │   │
│  │ 2  │ 15.02.2026 │ Kari Hansen    │ 179kr │ google   │ 🟡 35 │   │
│  │ 3  │ 14.02.2026 │ Per Olsen      │ 179kr │ direkte  │ 🔴 72 │   │
│  │    │            │                │       │          │ HOLDT │   │
│  └──────────────────────────────────────────────────────────────┘   │
│                                                                     │
│  Klikk på rad → Ekspandert visning:                                │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │ ORDREDETALJER            │ KUNDEREISE                       │   │
│  │ WooCommerce: #4521       │ 14:32 → Landingsside /           │   │
│  │ Status: Processing       │ 14:33 → /virkestoffer            │   │
│  │ Fraud: 5/100 🟢          │ 14:35 → /slik-fungerer-det       │   │
│  │ FB Purchase: ✅ Sendt     │ 14:38 → /bestill (konvertering)  │   │
│  │                          │                                   │   │
│  │ UTM                      │ ENGASJEMENT                       │   │
│  │ Source: facebook          │ Scroll: 87%                       │   │
│  │ Medium: cpc               │ Tid på side: 4m 23s               │   │
│  │ Campaign: vinter2026      │ CTA-klikk: 3                     │   │
│  │ Landing: /                │ Exit intent: 1                    │   │
│  └──────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────┘
```

### 13.3 Kunder Tab (New)

```
┌─────────────────────────────────────────────────────────────────────┐
│  KUNDER                                                             │
├─────────────────────────────────────────────────────────────────────┤
│                                                                     │
│  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐                  │
│  │ Totalt  │ │Champions│ │ Lojale  │ │ Risiko  │                  │
│  │  1,234  │ │    89   │ │   342   │ │    56   │                  │
│  └─────────┘ └─────────┘ └─────────┘ └─────────┘                  │
│                                                                     │
│  Segment: [Alle ▼] [RFM ▼] [Fraud score ▼] [Søk telefon/email]    │
│                                                                     │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │ Kunde          │ Telefon  │ Ordrer │ CLV    │ RFM     │Fraud│   │
│  │────────────────┼──────────┼────────┼────────┼─────────┼─────│   │
│  │ Ola Nordmann   │ 98765432 │ 12     │ 2148kr │Champion │ 🟢 0│   │
│  │ Kari Hansen    │ 91234567 │ 3      │  537kr │ Loyal   │ 🟡25│   │
│  │ Per Olsen      │ 99887766 │ 1      │  179kr │ New     │ 🔴72│   │
│  └──────────────────────────────────────────────────────────────┘   │
│                                                                     │
│  Klikk på rad → Kundeprofil:                                       │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │ PROFIL                  │ ORDREHISTORIKK                     │   │
│  │ Ola Nordmann            │ #4521 - 15.02 - 179kr ✅           │   │
│  │ 98765432                │ #4398 - 01.02 - 179kr ✅           │   │
│  │ ola@example.no          │ #4201 - 15.01 - 179kr ✅           │   │
│  │                         │ ...8 mer                           │   │
│  │ ADRESSER                │                                    │   │
│  │ Storgata 15, 0182 Oslo  │ ATTRIBUSJON                       │   │
│  │ (brukt 12 ganger)       │ Første: facebook/cpc               │   │
│  │                         │ Siste: google/organic               │   │
│  │ RFM: Champion           │                                    │   │
│  │ CLV: 2,148 kr           │ SVINDELHISTORIKK                   │   │
│  │ Fraud: 0/100            │ Ingen flagg ✅                     │   │
│  └──────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────┘
```

### 13.4 Svindel Tab (New)

```
┌─────────────────────────────────────────────────────────────────────┐
│  SVINDELOVERSIKT                                                    │
├─────────────────────────────────────────────────────────────────────┤
│                                                                     │
│  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐                  │
│  │ Holdt   │ │Blokkert │ │Profiler │ │ Score>60│                  │
│  │ tilbake │ │ i dag   │ │ aktive  │ │ siste 7d│                  │
│  │    3    │ │    1    │ │   45    │ │    8    │                  │
│  └─────────┘ └─────────┘ └─────────┘ └─────────┘                  │
│                                                                     │
│  ── ORDRER MED HØY RISIKO ──                                       │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │ Ordre │ Kunde       │ Score │ Flagg                   │Aksjon│   │
│  │───────┼─────────────┼───────┼─────────────────────────┼──────│   │
│  │ #4523 │ Per Olsen   │ 🔴 72 │ Same addr/diff name,   │[Godkj│   │
│  │       │             │       │ 2 cancellations         │ enn] │   │
│  │       │             │       │                         │[Avsl]│   │
│  │ #4519 │ Lisa Berg   │ 🔴 65 │ Velocity >3/24h,       │[Godkj│   │
│  │       │             │       │ Known fraud IP          │ enn] │   │
│  └──────────────────────────────────────────────────────────────┘   │
│                                                                     │
│  ── SVINDELPROFILER ──                                              │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │ Type     │ Identifikator │ Kilde         │ Opprettet │Status│   │
│  │──────────┼───────────────┼───────────────┼───────────┼──────│   │
│  │ Telefon  │ 99887766      │ WooCommerce   │ 10.02     │Aktiv │   │
│  │ E-post   │ fake@test.no  │ Auto-detektert│ 08.02     │Aktiv │   │
│  │ IP       │ 82.134.xx.xx  │ WooCommerce   │ 05.02     │Aktiv │   │
│  │ Adresse  │ Falsegt 1...  │ Manuell       │ 01.02     │Aktiv │   │
│  └──────────────────────────────────────────────────────────────┘   │
│                                                                     │
│  ── REGLER & VEKTING ──                                             │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │ Regel                         │ Poeng │ Treff siste 30d     │   │
│  │───────────────────────────────┼───────┼─────────────────────│   │
│  │ Samme adresse, annet navn     │  40   │ 12                  │   │
│  │ Hastighet >3 ordrer/24t       │  30   │ 3                   │   │
│  │ Gjentatte kanselleringer      │  35   │ 8                   │   │
│  │ Adresse-match svindelprofil   │  25   │ 5                   │   │
│  │ Kjent svindeltelefon          │  50   │ 2                   │   │
│  │ Kjent svindel-epost           │  35   │ 4                   │   │
│  │ Kjent svindel-IP              │  20   │ 6                   │   │
│  │ Mistenkelig timing (<30s)     │  15   │ 1                   │   │
│  │ Manglende e-post              │  10   │ 15                  │   │
│  │ Nattordre (02-05)             │   5   │ 7                   │   │
│  └──────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────┘
```

### 13.5 WooCommerce Tab (New)

```
┌─────────────────────────────────────────────────────────────────────┐
│  WOOCOMMERCE STATUS                                                 │
├─────────────────────────────────────────────────────────────────────┤
│                                                                     │
│  ── TILKOBLINGSSTATUS ──                                            │
│  API: ✅ Tilkoblet (royaltan.no)                                    │
│  Webhook: ✅ Aktiv (sist mottatt: 2 min siden)                      │
│  Siste sync: 14:32 (1t 15min siden)                                 │
│                                                                     │
│  ── SYNC OVERSIKT ──                                                │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐                   │
│  │ Ordre-sync  │ │ Kunde-sync  │ │Kansellering │                   │
│  │ Hver 1t     │ │ Hver 12t    │ │ Hver 6t     │                   │
│  │ ✅ 14:32    │ │ ✅ 08:00    │ │ ✅ 12:00    │                   │
│  │ 23 oppdatert│ │ 5 nye       │ │ 2 nye prof. │                   │
│  │ [Kjør nå]   │ │ [Kjør nå]   │ │ [Kjør nå]   │                   │
│  └─────────────┘ └─────────────┘ └─────────────┘                   │
│                                                                     │
│  ── WEBHOOK LOGG ──                                                 │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │ Tidspunkt   │ Event          │ Ordre │ Status  │ Resultat   │   │
│  │─────────────┼────────────────┼───────┼─────────┼────────────│   │
│  │ 15:47:23    │ order.updated  │ #4521 │ process │ ✅ FB fired│   │
│  │ 15:45:01    │ order.updated  │ #4520 │ cancel  │ ✅ Blocked │   │
│  │ 14:32:15    │ order.updated  │ #4519 │ on-hold │ ℹ️ No action│   │
│  └──────────────────────────────────────────────────────────────┘   │
│                                                                     │
│  ── SYNC HISTORIKK ──                                               │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │ Tidspunkt   │ Type           │ Status │ Prosessert │ Varigh.│   │
│  │─────────────┼────────────────┼────────┼────────────┼────────│   │
│  │ 14:32:00    │ Ordresync      │ ✅     │ 23 ordrer  │ 4.2s   │   │
│  │ 12:00:00    │ Kanselleringer │ ✅     │ 2 profiler │ 8.1s   │   │
│  │ 08:00:00    │ Kundesync      │ ✅     │ 5 kunder   │ 12.3s  │   │
│  └──────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────┘
```

### 13.6 UTM & Sporing Tab (New)

```
┌─────────────────────────────────────────────────────────────────────┐
│  UTM & SPORING                                                      │
├─────────────────────────────────────────────────────────────────────┤
│                                                                     │
│  ── FACEBOOK CAPI HELSE ──                                          │
│  EMQ Score: 8.5/10 (⬆️ +2.1 fra forrige uke)                       │
│  Events siste 24t: 1,247                                            │
│  Suksessrate: 99.2%                                                 │
│  Ventende konverteringer: 3                                         │
│                                                                     │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │ Event           │ Sendt │ OK  │ Feil │ Avg params │ EMQ    │   │
│  │─────────────────┼───────┼─────┼──────┼────────────┼────────│   │
│  │ PageView        │  842  │ 840 │  2   │ 5.2        │ 5/10   │   │
│  │ ViewContent     │  234  │ 234 │  0   │ 6.1        │ 6/10   │   │
│  │ InitiateCheckout│   45  │  45 │  0   │ 10.8       │ 10/10  │   │
│  │ AddPaymentInfo  │   38  │  38 │  0   │ 10.5       │ 10/10  │   │
│  │ Purchase        │   32  │  32 │  0   │ 11.2       │ 10/10  │   │
│  │ Lead            │   56  │  55 │  1   │ 7.3        │ 7/10   │   │
│  └──────────────────────────────────────────────────────────────┘   │
│                                                                     │
│  ── VENTENDE KONVERTERINGER ──                                      │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │ Ordre │ Opprettet  │ Verdi │ Status  │ Venter i │ Fraud    │   │
│  │───────┼────────────┼───────┼─────────┼──────────┼──────────│   │
│  │ #4523 │ 15.02 14:30│ 179kr │ Venter  │ 1t 17min │ 🔴 72   │   │
│  │ #4522 │ 15.02 13:15│ 179kr │ Venter  │ 2t 32min │ 🟢 5    │   │
│  │ #4521 │ 15.02 12:00│ 179kr │ ✅ Sendt │ -        │ 🟢 0    │   │
│  └──────────────────────────────────────────────────────────────┘   │
│                                                                     │
│  ── ATTRIBUSJONSRAPPORT ──                                          │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │ Kilde/Medium     │ Besøk │Ordrer│ Omsetning │ Konv.rate     │   │
│  │──────────────────┼───────┼──────┼───────────┼───────────────│   │
│  │ facebook/cpc     │  1234 │  45  │ 8,055kr   │ 3.65%         │   │
│  │ google/organic   │   876 │  23  │ 4,117kr   │ 2.63%         │   │
│  │ (direct)         │   432 │  12  │ 2,148kr   │ 2.78%         │   │
│  │ instagram/cpc    │   234 │   8  │ 1,432kr   │ 3.42%         │   │
│  └──────────────────────────────────────────────────────────────┘   │
│                                                                     │
│  ── SPORINGSPARAMETRE KVALITET ──                                   │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │ Parameter   │ Dekning (siste 7d)                             │   │
│  │─────────────┼───────────────────────────────────────────────│   │
│  │ external_id │ ████████████████████████████████████████ 100%  │   │
│  │ fbp         │ ██████████████████████████████████░░░░░░  82%  │   │
│  │ fbc         │ ██████████████████████░░░░░░░░░░░░░░░░░░  45%  │   │
│  │ email       │ ██████████████████░░░░░░░░░░░░░░░░░░░░░░  38%  │   │
│  │ phone       │ ██████████████████░░░░░░░░░░░░░░░░░░░░░░  38%  │   │
│  │ ip_address  │ ████████████████████████████████████████ 100%  │   │
│  │ user_agent  │ ████████████████████████████████████████ 100%  │   │
│  │ country     │ ████████████████████████████████████████ 100%  │   │
│  └──────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────┘
```

### 13.7 Analytikk Tab (Enhanced)

The existing analytics/dashboard view is enhanced with:
- ECommerce-specific KPIs (revenue, AOV, CLV, orders/day)
- Conversion funnel with drop-off analysis
- Customer journey replay
- Source/medium attribution with revenue
- All data visible on one screen (no sub-navigation needed)

---

## 14. AI Analytics Engine

### 14.1 Capabilities

| Feature | Trigger | Output |
|---------|---------|--------|
| RFM Segmentation | Nightly batch | Updates `customers.rfmSegment` |
| Fraud Pattern Analysis | On cancellation sync | New fraud_profiles, updated rules |
| Channel Attribution Narrative | Weekly / on-demand | Text summary: "Facebook CPC drove 45% of revenue..." |
| Conversion Prediction | On order creation | Risk score refinement using ML-like heuristics |
| Weekly Insights | Sunday 08:00 | AI-generated summary of key metrics and recommendations |

### 14.2 RFM Segmentation Logic

```
R (Recency): Days since last order
  5 = 0-7 days, 4 = 8-30, 3 = 31-60, 2 = 61-120, 1 = 121+

F (Frequency): Total orders
  5 = 10+, 4 = 6-9, 3 = 3-5, 2 = 2, 1 = 1

M (Monetary): Total revenue (NOK)
  5 = 2000+, 4 = 1000-1999, 3 = 500-999, 2 = 250-499, 1 = 0-249

Segments:
  R5 F5 M5 = "Champion"
  R4+ F3+ = "Loyal"
  R5 F1 = "New Customer"  
  R1-2 F3+ = "At Risk"
  R1 F1 = "Lost"
```

---

## 15. API Endpoints — Complete Reference

### 15.1 New Endpoints

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/woo/webhook` | HMAC | WooCommerce webhook receiver |
| GET | `/api/admin/customers` | Admin | List customers with filters |
| GET | `/api/admin/customers/:id` | Admin | Customer profile with history |
| GET | `/api/admin/customers/:id/orders` | Admin | Customer's order history |
| GET | `/api/admin/customers/:id/journey` | Admin | Customer journey timeline |
| POST | `/api/admin/customers/:id/block` | Admin | Block customer (fraud) |
| GET | `/api/admin/fraud/dashboard` | Admin | Fraud overview stats |
| GET | `/api/admin/fraud/high-risk-orders` | Admin | Orders with score > 30 |
| POST | `/api/admin/fraud/review/:orderId` | Admin | Mark order as reviewed |
| POST | `/api/admin/fraud/approve/:orderId` | Admin | Approve held order |
| POST | `/api/admin/fraud/reject/:orderId` | Admin | Reject held order |
| GET | `/api/admin/fraud/profiles` | Admin | List fraud profiles |
| POST | `/api/admin/fraud/profiles` | Admin | Create fraud profile |
| DELETE | `/api/admin/fraud/profiles/:id` | Admin | Deactivate fraud profile |
| GET | `/api/admin/woo/status` | Admin | WooCommerce connection status |
| GET | `/api/admin/woo/sync-log` | Admin | Sync history |
| POST | `/api/admin/woo/sync/:type` | Admin | Trigger manual sync |
| GET | `/api/admin/woo/webhook-log` | Admin | Inbound webhook history |
| GET | `/api/admin/fb/events` | Admin | FB event log with filters |
| GET | `/api/admin/fb/emq` | Admin | EMQ score per event type |
| GET | `/api/admin/fb/pending` | Admin | Pending conversions |
| GET | `/api/admin/tracking/attribution` | Admin | Attribution report |
| GET | `/api/admin/tracking/param-coverage` | Admin | Parameter coverage stats |
| POST | `/api/analytics/touchpoint` | Public | Save behavioral data |

### 15.2 Modified Endpoints

| Method | Path | Change |
|--------|------|--------|
| POST | `/api/order/create` | Add fraud check, delayed conversion, WooCommerce attribution keys, order notes |
| POST | `/api/fb/track` | Add external_id, contents[], v22.0, event logging |
| POST | `/api/analytics/pageview` | Add session page counter |

---

## 16. Data Flow Diagrams

### 16.1 Order Creation Flow (Complete)

```
Customer enters phone
        │
        ▼
POST /api/order/lookup
        │
        ├── InTouch API → Name + Address
        ├── NROP API → Name + Address (fallback)
        └── WooCommerce API → Name + Address (final fallback)
        │
        ▼
Customer fills remaining fields (email)
        │
        ▼
Client: fbq('track', 'Purchase', {eventID: preGenId})  ← Client pixel fires IMMEDIATELY
        │
        ▼
POST /api/order/create
        │
        ▼
┌─── FRAUD CHECK ───┐
│                    │
│  1. Check fraud_profiles (phone, email, IP, address)
│  2. Check customer_addresses (same addr/diff name)
│  3. Check velocity (orders/24h by phone)
│  4. Check customers.cancelledOrders
│  5. Check timing (session age < 30s)
│  6. Check email quality
│  7. Check time of day
│                    │
│  Calculate score   │
└────────┬───────────┘
         │
         ├── Score > 60: WooCommerce status = "on-hold"
         │                pending_conversion.status = "fraud_blocked"
         │                ❌ FB Purchase will NEVER fire server-side
         │
         ├── Score 31-59: WooCommerce status = "processing"
         │                pending_conversion.status = "pending"
         │                ⚠️ Flagged for admin review
         │
         └── Score 0-30:  WooCommerce status = "processing"
                          pending_conversion.status = "pending"
                          ✅ Normal flow
         │
         ▼
POST WooCommerce /orders
  - Official _wc_order_attribution_* keys
  - Full billing/shipping data
         │
         ▼
POST WooCommerce /orders/{id}/notes
  - UTM, landing page, session data
  - Fraud score, visitor count, conversion rate
         │
         ▼
Save to local DB:
  - orders (with fraud score, IP, device, session data)
  - customers (upsert by phone)
  - customer_addresses (upsert by hash)
  - pending_conversions (with all FB data)
  - fb_event_log (PageView, ViewContent events already logged)
         │
         ▼
Return response to client
```

### 16.2 Webhook → Delayed Conversion Flow

```
WooCommerce fires webhook
        │
        ▼
POST /api/woo/webhook
        │
        ▼
Verify HMAC-SHA256 signature
        │
        ▼
Parse order status change
        │
        ├── status: "processing" or "completed"
        │         │
        │         ▼
        │   Find pending_conversion by wooOrderId
        │         │
        │         ├── status = "pending" → Fire FB Purchase CAPI
        │         │                        Set status = "fired"
        │         │                        Log in fb_event_log
        │         │
        │         ├── status = "fraud_blocked" → Do nothing
        │         │
        │         └── status = "fired" → Already sent, skip
        │
        ├── status: "cancelled" or "refunded" or "failed"
        │         │
        │         ▼
        │   Find pending_conversion
        │         │
        │         ▼
        │   Set status = "cancelled"
        │   Create fraud_profile (phone, email, IP)
        │   Update customer.cancelledOrders += 1
        │   Recalculate customer.fraudScore
        │
        └── status: "on-hold"
                  │
                  ▼
            Update orders.wooStatus only
            No FB action
```

---

## 17. Environment Variables & Secrets

### 17.1 Existing (No Change)

| Variable | Purpose |
|----------|---------|
| `FB_PIXEL_ID` | Facebook Pixel ID |
| `FB_CONVERSIONS_API_TOKEN` | Facebook CAPI access token |
| `WOOCOMMERCE_CONSUMER_KEY` | WooCommerce API key |
| `WOOCOMMERCE_CONSUMER_SECRET` | WooCommerce API secret |
| `ADMIN_PASSWORD` | Admin login password |
| `SESSION_SECRET` | Express session secret |
| `DATABASE_URL` | PostgreSQL connection string |

### 17.2 New Required

| Variable | Purpose | How to Get |
|----------|---------|------------|
| `WOOCOMMERCE_WEBHOOK_SECRET` | HMAC verification for inbound webhooks | Generate random string, set in WooCommerce webhook settings |
| `WOOCOMMERCE_URL` | WooCommerce store URL (currently hardcoded) | Already defaults to `https://royaltan.no` |

### 17.3 Optional

| Variable | Purpose |
|----------|---------|
| `FB_TEST_EVENT_CODE` | Facebook test event code for development |
| `FRAUD_AUTO_HOLD_THRESHOLD` | Override default 60 score threshold |
| `WOO_SYNC_INTERVAL_HOURS` | Override default sync intervals |

---

## 18. Dependencies

### 18.1 NPM Packages (No New Additions Required)

All functionality uses existing packages:
- `drizzle-orm` — Database queries
- `crypto` — HMAC-SHA256 (built-in Node.js)
- `@tanstack/react-query` — Admin data fetching
- `lucide-react` — Icons
- `framer-motion` — Animations (if needed)

No new NPM packages are required. The fraud engine, webhook receiver, and sync service are all pure TypeScript with built-in Node.js modules.

### 18.2 External Service Dependencies

| Service | Dependency Type | Failure Impact |
|---------|----------------|----------------|
| Facebook Graph API v22.0 | Outbound API call | Events queued, retried |
| WooCommerce REST API v3 | Outbound API call | Orders still saved locally |
| WooCommerce Webhooks | Inbound HTTP | Delayed conversions pile up, periodic sync catches up |
| InTouch API | Outbound API call | Falls back to NROP/WooCommerce |
| PostgreSQL | Database | Application down |

### 18.3 Internal Dependencies (Build Order)

```
                    schema.ts (tables)
                         │
              ┌──────────┼──────────┐
              ▼          ▼          ▼
         storage.ts   facebook.ts  fraud-engine.ts
              │          │          │
              ▼          ▼          ▼
         routes.ts ◄────┘◄─────────┘
              │
    ┌─────────┼─────────────┐
    ▼         ▼             ▼
woo-webhook  woo-sync    delayed-conversion
    │         │             │
    └─────────┼─────────────┘
              ▼
      Admin UI Components
```

---

## 19. File Map — What Changes Where

### 19.1 New Files

| File | Purpose | ~Lines |
|------|---------|--------|
| `server/fraud-engine.ts` | Fraud scoring logic, profile matching | ~300 |
| `server/woo-webhook-receiver.ts` | Inbound WooCommerce webhook handler | ~200 |
| `server/woo-sync.ts` | Periodic WooCommerce data sync | ~250 |
| `server/delayed-conversion.ts` | Pending conversion queue management | ~150 |
| `client/src/hooks/useEnhancedTracking.ts` | Scroll, clicks, time, exit intent | ~200 |
| `client/src/components/admin/CustomersTab.tsx` | Customer list and profiles | ~400 |
| `client/src/components/admin/FraudTab.tsx` | Fraud dashboard | ~500 |
| `client/src/components/admin/WooCommerceTab.tsx` | WooCommerce status and sync | ~350 |
| `client/src/components/admin/TrackingTab.tsx` | UTM & FB event diagnostics | ~450 |

### 19.2 Modified Files

| File | Changes |
|------|---------|
| `shared/schema.ts` | Add 7 new tables, modify orders table |
| `server/storage.ts` | Add IStorage methods for new tables, implement queries |
| `server/facebook.ts` | Upgrade to v22.0, add contents[], external_id, event logging |
| `server/woocommerce.ts` | Add official attribution keys, order notes, webhook secret |
| `server/routes.ts` | Add ~15 new endpoints, modify order/create, modify fb/track |
| `server/index.ts` | Register webhook route, start sync scheduler |
| `client/src/lib/fbTracking.ts` | Add _fbc generation, external_id, dedup on all events |
| `client/src/hooks/useAnalytics.ts` | Add session page counter, enhanced tracking |
| `client/src/pages/admin/index.tsx` | Add sidebar section, register new tabs |

---

## 20. Build Order & Dependencies

### Phase 1: Foundation (Database + Schema)
1. Add new tables to `shared/schema.ts`
2. Add new columns to `orders` table
3. Run `db:push` 
4. Add IStorage interface methods
5. Implement storage queries

### Phase 2: Facebook CAPI Upgrade
6. Upgrade `server/facebook.ts` to v22.0 with contents[], external_id
7. Add `fb_event_log` writing to every event
8. Update `client/src/lib/fbTracking.ts` (_fbc generation, dedup, external_id)
9. Update `server/routes.ts` POST `/api/fb/track` (logging, external_id pass-through)

### Phase 3: Fraud Detection
10. Create `server/fraud-engine.ts`
11. Integrate fraud check into POST `/api/order/create`
12. Add customer upsert logic
13. Add customer_addresses tracking

### Phase 4: Delayed Conversions
14. Create `server/delayed-conversion.ts`
15. Modify order creation to save pending_conversion instead of firing FB Purchase
16. Create WooCommerce webhook receiver (`server/woo-webhook-receiver.ts`)
17. Handle webhook → fire delayed FB event

### Phase 5: WooCommerce Enhancements
18. Replace UTM keys with official `_wc_order_attribution_*`
19. Add post-order notes API call
20. Create `server/woo-sync.ts` (periodic imports)
21. Add sync scheduler to `server/index.ts`

### Phase 6: Enhanced Client Tracking
22. Create `client/src/hooks/useEnhancedTracking.ts`
23. Integrate into page components
24. Add POST `/api/analytics/touchpoint` endpoint
25. Add session enrichment to order creation

### Phase 7: Admin UI
26. Restructure admin sidebar
27. Build CustomersTab
28. Build FraudTab
29. Build WooCommerceTab
30. Build TrackingTab (UTM & Sporing)
31. Enhance OrdersTab with fraud badges and expanded details

### Phase 8: AI Analytics
32. RFM segmentation batch job
33. Fraud pattern analysis
34. Attribution narrative generation
35. Weekly insights summary

---

## 21. Addendum: Critical Design Clarifications

### 21.1 Entity Relationships & Foreign Keys

```
customers ──────< orders (customerId FK)
customers ──────< customer_addresses (customerId FK)
orders ─────────< pending_conversions (orderId FK, UNIQUE on wooOrderId)
orders ─────────< fb_event_log (orderId FK, nullable)
fraud_profiles ── standalone (matched by phone/email/IP/addressHash, no FK)
touchpoints ──── standalone (matched by visitorId/sessionId, no FK)
woo_sync_log ─── standalone
```

**Key constraints**:
- `pending_conversions.wooOrderId` must be UNIQUE — only one pending conversion per WooCommerce order
- `customers.phone` is UNIQUE — primary identifier for customer dedup
- `customer_addresses.addressHash` + `customer_addresses.phone` compound index for fast fraud lookups
- `orders.customerId` is a nullable FK to `customers.id` — set during order creation after customer upsert

### 21.2 Missing Indexes (Added)

```typescript
// pending_conversions
index("pending_conv_woo_unique").on(table.wooOrderId).unique(),
index("pending_conv_status_created").on(table.status, table.createdAt),

// customer_addresses
index("cust_addr_hash_phone").on(table.addressHash, table.phone),

// orders (additional)
index("orders_customer_idx").on(table.customerId),
index("orders_woo_status_idx").on(table.wooStatus),
index("orders_fraud_score_idx").on(table.fraudScore),

// fb_event_log (additional)
index("fb_log_event_created").on(table.eventName, table.createdAt),
```

### 21.3 Order Lifecycle State Machine

```
LOCAL ORDER STATUS:

  "pending" ─── Order data received, fraud check running
       │
       ├── Fraud score ≤ 60 ──► "woo_created" ─── WooCommerce order created
       │                              │
       │                              ├── Webhook: processing ──► "processing"
       │                              ├── Webhook: completed ───► "completed"
       │                              ├── Webhook: cancelled ───► "cancelled"
       │                              ├── Webhook: refunded ────► "refunded"
       │                              └── Webhook: on-hold ─────► "on_hold"
       │
       └── Fraud score > 60 ──► "fraud_held" ─── WooCommerce on-hold
                                      │
                                      ├── Admin approves ──► "woo_created" → normal flow
                                      └── Admin rejects ───► "fraud_rejected"

PENDING CONVERSION STATUS:

  "pending" ─── Created at order time, waiting for WooCommerce
       │
       ├── Webhook: processing/completed ──► "fired" (FB Purchase sent)
       ├── Webhook: cancelled/refunded ────► "cancelled" (no FB event)
       ├── Fraud score > 60 ───────────────► "fraud_blocked" (immediate)
       └── 7 days without update ──────────► "expired" (cleanup)
```

### 21.4 Webhook Status Mapping (Complete)

| WooCommerce Status | Local Order Status | Pending Conversion Action | FB Purchase |
|--------------------|--------------------|---------------------------|-------------|
| `processing` | `processing` | Fire if `pending` | ✅ SEND |
| `completed` | `completed` | Fire if `pending` (not yet fired) | ✅ SEND |
| `on-hold` | `on_hold` | No action | ⏳ WAIT |
| `cancelled` | `cancelled` | Set `cancelled` | ❌ NEVER |
| `refunded` | `refunded` | Set `cancelled` | ❌ NEVER |
| `failed` | `failed` | Set `cancelled` | ❌ NEVER |
| `pending` | No change | No action | ⏳ WAIT |

**Edge cases**:
- **Multiple status updates**: Idempotent — if pending_conversion already `fired`, ignore subsequent processing/completed webhooks
- **Partial refund**: Still counts as active — don't cancel conversion (WooCommerce sends `processing` not `refunded` for partial)
- **Retry after failure**: If FB CAPI call fails, keep pending_conversion as `pending`, retry on next webhook or via scheduled retry (every 15 min)
- **Order updated multiple times quickly**: Each webhook processes independently, state transitions are atomic (DB transaction)

### 21.5 `external_id` Strategy (Concrete)

**Source**: `visitor_id` from localStorage (`rt_visitor_id` key)

**Flow**:
1. Client generates `visitor_id` on first visit (already exists in `useAnalytics.ts`)
2. Client sends `visitor_id` with every `/api/fb/track` call (new field added to request)
3. Server receives `visitor_id`, hashes it with SHA256, sets as `external_id` on all FB events
4. At order time, `visitor_id` is stored in `orders.visitorId` (already exists) AND `pending_conversions.externalId`
5. When delayed Purchase fires, it uses the stored `externalId` from `pending_conversions`

**Why this works**:
- `visitor_id` is persistent across sessions (localStorage)
- Same `visitor_id` appears on all pre-checkout events (PageView, ViewContent) and post-checkout (Purchase)
- Facebook can match the entire journey via hashed `external_id`
- No dependency on email/phone which are only available after checkout

**Progressive enrichment timeline**:
```
PageView:      external_id + fbp + fbc + ip + ua + country = 6-7 params
ViewContent:   same as PageView = 6-7 params
InitiateCheckout: + email + phone + fn + ln + city + zip = 12 params
AddPaymentInfo:   same as InitiateCheckout = 12 params
Purchase:         same as InitiateCheckout + contents[] = 12+ params
```

### 21.6 Raw Body Parsing for HMAC Verification

WooCommerce webhook HMAC must be verified against the RAW request body, not parsed JSON. The webhook route must use `express.raw()` middleware:

```typescript
// Register BEFORE express.json() for this specific route
app.post("/api/woo/webhook", 
  express.raw({ type: 'application/json' }),
  wooWebhookHandler
);
```

The handler must:
1. Read `req.body` as Buffer (raw bytes)
2. Compute HMAC-SHA256 with `WOOCOMMERCE_WEBHOOK_SECRET`
3. Compare with `X-WC-Webhook-Signature` header using `crypto.timingSafeEqual()`
4. Only then parse the body as JSON

### 21.7 Integration with Existing Webhook Service

The existing `server/webhook-service.ts` handles OUTBOUND webhooks (our system → external consumers). The new WooCommerce webhook receiver handles INBOUND webhooks (WooCommerce → our system). These are completely separate:

- **Outbound** (`webhook-service.ts`): Signs payloads with our secrets, delivers to subscriber URLs
- **Inbound** (`woo-webhook-receiver.ts`): Verifies signatures from WooCommerce, processes order updates

No conflict — they use different routes, different secrets, different flow direction.

### 21.8 Revised Build Order

The architect review identified that the build order should prioritize data model and order flow changes before CAPI upgrades. Revised:

```
Phase 1: Schema & Storage (Foundation)
  1. New tables in schema.ts (customers, customer_addresses, touchpoints,
     fb_event_log, pending_conversions, fraud_profiles, woo_sync_log)
  2. Modified orders table (fraud + woo + session + fb columns)
  3. db:push
  4. IStorage interface additions
  5. Storage implementation

Phase 2: Order Flow Changes (Core Business Logic)
  6. Fraud engine (server/fraud-engine.ts)
  7. Modify POST /api/order/create:
     - Fraud pre-check
     - Customer upsert
     - Customer address tracking
     - Save pending_conversion (instead of firing FB Purchase)
     - WooCommerce attribution keys replacement
     - Post-order notes
  8. WooCommerce webhook receiver (server/woo-webhook-receiver.ts)
     - Raw body parsing
     - HMAC verification
     - Status mapping → pending_conversion state transitions

Phase 3: Delayed Conversion Pipeline
  9. Delayed conversion service (server/delayed-conversion.ts)
     - Fire FB Purchase from pending_conversion data
     - Retry logic for failed CAPI calls
     - Cleanup expired entries
  10. Integrate webhook receiver with delayed conversion service

Phase 4: Facebook CAPI v22.0 Upgrade
  11. Upgrade server/facebook.ts
      - v22.0 URL
      - contents[] array
      - external_id on all events
      - Event logging to fb_event_log
  12. Upgrade client/src/lib/fbTracking.ts
      - _fbc cookie generation
      - external_id (visitor_id) pass-through
      - Dedup IDs on ViewContent, AddPaymentInfo, Lead
  13. Update POST /api/fb/track route

Phase 5: WooCommerce Data Sync
  14. Create server/woo-sync.ts
  15. Cancellation import → fraud_profiles
  16. Customer import → customers table
  17. Order status sync
  18. Schedule in server/index.ts

Phase 6: Enhanced Client Tracking
  19. Create useEnhancedTracking hook
  20. POST /api/analytics/touchpoint endpoint
  21. Session enrichment for orders

Phase 7: Admin UI
  22. Restructure sidebar (ECommerce section at top)
  23. Build CustomersTab
  24. Build FraudTab
  25. Build WooCommerceTab
  26. Build TrackingTab (UTM & Sporing)
  27. Enhance OrdersTab

Phase 8: AI Analytics
  28. RFM segmentation
  29. Fraud pattern analysis
  30. Attribution narratives
  31. Weekly insights
```

---

*This document is the single source of truth for the ECommerce Intelligence Module. All development should reference this specification. Update this document when requirements change.*
