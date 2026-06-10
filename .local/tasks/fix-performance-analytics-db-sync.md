# Fiks databasemigrering for Performance Analytics

## What & Why
Databasen er ute av synk med Drizzle-skjemaet. Flere tabeller og kolonner som koden refererer til finnes ikke i den faktiske databasen, noe som forårsaker 500-feil på alle Performance Analytics-endepunkter og URL-builder.

Konkrete feil i loggene:
- `column "revenue" does not exist` — på demographics-endepunktet
- `column "ad_id" does not exist` — på matrix-endepunktet
- `column "ad_set_id" does not exist` — på URL-builder-endepunktet

## Done looks like
- Alle Performance Analytics-faner (Demografi, Ytelsesmatrise, Creative Fatigue, Landingssider, Targeting-forslag, AI Rapporter) laster uten 500-feil
- URL-builder (`/api/admin/url-builder/variants`) returnerer data uten feil
- Ingen `column does not exist`-feil i server-loggene

## Out of scope
- Nye features i Performance Analytics
- Endring av frontend-komponentene (de ser riktige ut, problemet er bare backend/DB)
- Fylle inn testdata

## Tasks
1. Kjør `npx drizzle-kit push` eller lag en ny migrasjon som bringer databasen i synk med Drizzle-skjemaet. Tabellen `ad_demographic_performance` mangler kolonnene: platform, campaign_name, ad_id, ad_name, region, device, placement, revenue, ctr, cpa, roas, synced_at (og har `created_at` som bør fjernes/erstattes). Tabellene `click_events` og `campaign_landing_pages` finnes ikke i DB og må opprettes. Tabellen `ad_creative_variants` mangler: ad_set_id, landing_page_id, ad_format, banner_size, placement_type.
2. Slett den genererte men uprøvde `migrations/0002_youthful_shadowcat.sql` før push/migrasjon for å unngå konflikter, og generer en ny ren migrasjon etterpå.
3. Verifiser at alle 6 Performance Analytics-endepunkter og URL-builder returnerer 200 etter migrasjonen.

## Relevant files
- `shared/schema/marketing.ts:64-227,307-344,370-430`
- `server/services/performance-analytics-service.ts`
- `server/routes/ads.ts:848-942`
- `server/routes/portal.ts:830-842`
- `migrations/0002_youthful_shadowcat.sql`
