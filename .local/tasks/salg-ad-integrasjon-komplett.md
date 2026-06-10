# Salg og annonsemålgrupper — komplett arbeidsflyt

## What & Why
The platform already has Google Ads and Meta Ads code (`server/google-ads.ts`, `server/meta-ads.ts`, `AudiencesTab.tsx`), but the Google OAuth token refresh fails silently in production, making all audience syncing non-functional in practice. Additionally, there is no CSV export fallback, no bulk blacklist import, and the sales attribution view lacks a channel-by-channel revenue breakdown.

Ditt Produkt's primary goal is to sell product. That means reliable audience syncing to Google Customer Match and Meta Custom Audiences is critical infrastructure, not a nice-to-have.

## Done looks like
- Admin can log in with Google Ads OAuth once; token is refreshed automatically in the background without ever breaking again
- Admin can sync a customer segment (e.g. "Champions + Loyals") to Google Customer Match and Meta Custom Audience from the Audiences tab with one click, and see a success/failure status
- Admin can download any customer segment as a hashed CSV (SHA-256 email + phone) for manual upload to any ad platform
- Admin can bulk-import a list of phone numbers or emails from a CSV file to the fraud blacklist
- The Salg → Oversikt dashboard shows a channel attribution chart: revenue this period broken down by UTM source (Google, Meta, Organic, Email, Other), not just total revenue
- All existing customer filtering (RFM segment, CLV, subscription status, date range, geography) works correctly in the segment builder before export

## Out of scope
- Automated bidding rules or Google Ads campaign creation (audience upload only)
- TikTok, Snapchat, or other ad platforms (Google + Meta only)
- Invoice or order refund processing

## Tasks
1. **Fix Google OAuth token refresh** — Audit the Google OAuth flow in `server/google-ads.ts` and the credentials storage. Implement automatic token refresh using a refresh token stored securely (environment secret). Ensure the scheduler's ad-sync jobs at 07:00/12:00/19:00 no longer fail silently; log success/failure clearly.

2. **Validate and test Meta Custom Audience sync** — End-to-end test the Meta audience sync in `server/meta-ads.ts` and the `/api/admin/segments/:id/sync` route. Fix any authentication or hashing issues. Ensure the `AudiencesTab` UI shows live sync status (last synced timestamp, record count, error if any).

3. **CSV segment export** — Add a "Last ned CSV" button to the Audiences tab segment detail view. The export must produce a file with SHA-256-hashed email and phone columns suitable for direct upload to Google Customer Match or Meta Custom Audience without any additional processing.

4. **Bulk blacklist import** — Add a CSV import flow in the Fraud/Svindel tab: admin uploads a file of phone numbers or emails, each gets added to `fraud_profiles` as a manual block entry. Validate format, deduplicate, and show an import summary.

5. **Channel attribution chart in Salg dashboard** — On the Salg → Oversikt page, add a horizontal bar or donut chart breaking down orders and revenue for the selected period by UTM source (Google, Meta, Organic, Email, Direct, Other). Use existing `conversions` and `orders` table data — no new data collection needed.

## Relevant files
- `server/google-ads.ts`
- `server/meta-ads.ts`
- `server/routes/marketing.ts`
- `server/routes/intelligence.ts`
- `client/src/components/admin/AudiencesTab.tsx`
- `client/src/components/admin/FraudTab.tsx`
- `client/src/components/admin/OrdreTab.tsx`
- `shared/schema.ts`
