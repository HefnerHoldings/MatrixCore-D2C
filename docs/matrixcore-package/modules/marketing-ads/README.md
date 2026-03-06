# Marketing & Ads

Facebook Conversions API (v22), Google Ads API (v23), Meta Ads management, keyword research via DataForSEO, AI marketing strategist, A/B testing, audience segments, and a full marketing center with experiments and knowledge base.

## Depends On

- Core (database, storage, auth, scheduler)

## Files Included

### Server

- `server/facebook.ts` — Facebook Conversions API (Graph API v22.0): server-side event tracking (PageView, ViewContent, InitiateCheckout, Purchase, etc.), SHA-256 PII hashing, exponential backoff retry, event deduplication
- `server/google-ads.ts` — Google Ads API v23 with GAQL queries: campaign/ad group/ad/keyword/search term fetching, offline conversion upload, enhanced conversions, OAuth2 token refresh
- `server/meta-ads.ts` — Meta Ads management: campaign creation, ad set management, creative management
- `server/dataforseo.ts` — DataForSEO integration for keyword research data
- `server/keyword-research.ts` — Keyword research and analysis engine
- `server/marketing-strategist.ts` — AI-powered marketing strategy generation
- `server/routes/ads.ts` — Google Ads data endpoints, ad platform connections
- `server/routes/experiments.ts` — Marketing A/B experiment CRUD and results tracking
- `server/routes/hypothesis.ts` — Dropout hypothesis engine and visitor analysis
- `server/routes/marketing.ts` — Marketing overview, knowledge base, research log
- `server/routes/marketing-ai.ts` — AI ad copy generation, targeting suggestions, performance analysis
- `server/routes/marketing-center.ts` — Campaign builder, audience segments, audience sync
- `server/scheduler/marketing-jobs.ts` — Ad sync, weekly ad optimization, scheduled marketing AI tasks

### Client

- `client/src/components/admin/ABTestingTab.tsx` — A/B test management
- `client/src/components/admin/AdPlatformSection.tsx` — Ad platform connection management
- `client/src/components/admin/AdsManagerTab.tsx` — Ads manager dashboard
- `client/src/components/admin/AudiencesTab.tsx` — Audience segment management
- `client/src/components/admin/KampanjerDashboard.tsx` — Campaign performance dashboard
- `client/src/components/admin/KampanjerTab.tsx` — Campaign listing tab
- `client/src/components/admin/MarketingTab.tsx` — Marketing overview tab
- `client/src/components/admin/marketing-center/` — Marketing center sub-components:
  - `index.tsx` — Marketing center main layout
  - `OverviewSection.tsx` — Marketing overview with KPIs
  - `AIStrategistSection.tsx` — AI marketing strategist interface
  - `AdTestSection.tsx` — Ad creative testing
  - `ArticlesSection.tsx` — Content marketing articles
  - `BudgetSection.tsx` — Marketing budget management
  - `ExperimentsSection.tsx` — A/B experiment management
  - `KnowledgeBaseSection.tsx` — Marketing knowledge base
  - `LandingPagesSection.tsx` — Landing page management
  - `types.ts` — Marketing center type definitions
  - `utils.ts` — Marketing center utility functions
- `client/src/hooks/useABTest.ts` — A/B test hook for client-side experiments
- `client/src/lib/fbTracking.ts` — Client-side Facebook Pixel tracking with event deduplication
- `client/src/lib/gadsTracking.ts` — Client-side Google Ads/GA4 tracking with enhanced conversions

## Environment Variables

| Variable | Description |
|----------|-------------|
| `FB_ACCESS_TOKEN` | Facebook Conversions API access token |
| `FB_PIXEL_ID` | Facebook Pixel ID |
| `FB_TEST_EVENT_CODE` | Facebook test event code (for testing CAPI events) |
| `GOOGLE_ADS_CLIENT_ID` | Google Ads OAuth2 client ID |
| `GOOGLE_ADS_CLIENT_SECRET` | Google Ads OAuth2 client secret |
| `GOOGLE_ADS_CUSTOMER_ID` | Google Ads customer ID |
| `GOOGLE_ADS_DEVELOPER_TOKEN` | Google Ads API developer token |
| `GOOGLE_ADS_REFRESH_TOKEN` | Google Ads OAuth2 refresh token |
| `META_ADS_ACCESS_TOKEN` | Meta Ads API access token |
| `META_ADS_AD_ACCOUNT_ID` | Meta Ads ad account ID |
| `DATAFORSEO_LOGIN` | DataForSEO API login |
| `DATAFORSEO_PASSWORD` | DataForSEO API password |

## Setup

1. Ensure the Core module is installed and configured.
2. Set the required environment variables for each ad platform you intend to use.
3. Copy the server files into `server/` and client files into `client/src/`.
4. Register the marketing route modules in `server/routes.ts`.
5. Register the marketing scheduler jobs in `server/scheduler/index.ts`.
6. Configure ad platform connections via the Admin Panel > Ad Platform Section.
7. For Facebook CAPI: ensure the Pixel ID and access token are configured. Test events will use `FB_TEST_EVENT_CODE` if set.
8. For Google Ads: complete the OAuth2 flow to obtain a refresh token. The system handles automatic token refresh.

## Features

- Facebook Conversions API (v22) with 7 event types and SHA-256 PII hashing
- Client-side Facebook Pixel with server CAPI event deduplication via shared `event_id`
- Google Ads API v23 with GAQL queries for campaigns, ad groups, ads, keywords, and search terms
- Google Ads offline conversion upload with enhanced conversions
- Meta Ads campaign, ad set, and creative management
- DataForSEO keyword research integration
- AI marketing strategist for strategy generation
- AI ad copy generation and targeting suggestions
- A/B testing framework with client-side hook and server-side tracking
- Audience segment management with platform sync
- Marketing center with experiments, knowledge base, and budget tracking
- Automated ad sync and weekly AI optimization reports
- Campaign performance dashboards with KPI tracking
- Monetary conversion: Google Ads micros to NOK (hele kroner)
