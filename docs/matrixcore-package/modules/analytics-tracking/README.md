# Analytics & Tracking

Visitor tracking, traffic classification (6 types including AI search), UTM parameter capture, visitor scoring, advanced analytics dashboards, and enhanced behavioral tracking hooks.

## Depends On

- Core (database, storage, auth, scheduler)

## Files Included

### Server

- `server/traffic-classifier.ts` — Classifies traffic into 6 types: `paid`, `ai_search`, `organic`, `social`, `direct`, `referral`. Identifies 12+ AI platforms (ChatGPT, Perplexity, Claude, Gemini, Copilot, etc.)
- `server/routes/analytics.ts` — Pageview ingestion, funnel events, conversion tracking, duration tracking, visitor data
- `server/routes/intelligence.ts` — AI recommendations, strategy proposals, performance insights
- `server/routes/tracking.ts` — Facebook CAPI event forwarding, touchpoint data ingestion, tracking configuration
- `server/scheduler/analytics-jobs.ts` — Rank tracking, auto-tuning based on performance

### Client

- `client/src/components/admin/AdvancedAnalyticsTab.tsx` — Advanced analytics dashboard
- `client/src/components/admin/AnalyseDashboard.tsx` — Analysis dashboard with visualizations
- `client/src/components/admin/AnalyseTab.tsx` — Analysis overview tab
- `client/src/components/admin/TrackingTab.tsx` — Tracking configuration tab
- `client/src/components/admin/VisitorsTab.tsx` — Visitor listing and details
- `client/src/contexts/VisitorScoreContext.tsx` — Visitor score context provider
- `client/src/hooks/useAnalytics.ts` — Main analytics hook composing page tracking, funnel tracking, and conversion tracking. Fires pageviews, funnel events, FB CAPI + Pixel, Google Ads events. Admin path exclusion.
- `client/src/hooks/useEnhancedTracking.ts` — Collects rich behavioral signals: scroll depth, time on page, CTA clicks, form interactions, exit intent, bounce detection. Sends via `sendBeacon`.
- `client/src/hooks/useUtmCapture.ts` — Captures and persists UTM parameters from URL
- `client/src/hooks/useVisitorScore.ts` — Real-time visitor engagement scoring
- `client/src/lib/productConfig.ts` — Product configuration for tracking
- `client/src/lib/visitor.ts` — Visitor ID generation and management

## Environment Variables

| Variable | Description |
|----------|-------------|
| — | No additional environment variables required. Uses Core database configuration. |

## Setup

1. Ensure the Core module is installed and configured.
2. Copy the server files into `server/` and client files into `client/src/`.
3. Register the analytics and tracking route modules in `server/routes.ts`.
4. Register the analytics scheduler jobs in `server/scheduler/index.ts`.
5. Add the `useAnalytics()` and `useEnhancedTracking()` hooks to your main App component.
6. Add the `useUtmCapture()` hook to capture UTM parameters on page load.
7. Wrap relevant components with `VisitorScoreContext` for real-time scoring.

### Cookie Consent

The tracking hooks respect cookie consent. Ensure your public site includes a cookie consent banner before initializing tracking.

### Tracking Pixel

The system supports dual tracking:
- Server-side events via API endpoints (`/api/analytics/pageview`, `/api/analytics/funnel`, `/api/touchpoint`)
- Client-side pixels (Facebook Pixel, Google Ads tag) with shared `event_id` for deduplication

## Features

- Traffic classification into 6 types including AI search detection (ChatGPT, Perplexity, Claude, Gemini, etc.)
- Pageview tracking with session management
- Funnel event tracking: `landing` → `product_view` → `checkout_start` → `purchase`
- UTM parameter capture and persistence
- Enhanced behavioral tracking:
  - Scroll depth (max + average) with throttled listener
  - Time on page measurement
  - CTA click tracking
  - Form interaction tracking
  - Exit intent detection (mouse leave at top of viewport)
  - Bounce detection (< 10s and < 25% scroll)
- Visitor scoring for real-time engagement measurement
- Advanced analytics dashboards with visualizations
- AI-powered performance insights and strategy proposals
- Admin path exclusion (dual-layer: client-side path check + server-side session check)
- Data sent via `sendBeacon` for reliable delivery on page exit
- Automated rank tracking and auto-tuning via scheduler
