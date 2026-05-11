# Gotchas — arkiv

Detaljerte, task-spesifikke notater flyttet ut av `replit.md` for å holde README-en lett å lese. Disse er fortsatt korrekte i koden — bare skjøvet hit for å redusere støy. Søk etter Task-nummeret (`#1234`) for å finne opphavet.

---

## Abo-maler + multi-rabatt (M-1..M-5)

Plan-maler i `subscription_plan_templates` (delt `phases`/`loyaltyTiers`-JSON pr. front). `subscriptions.template_id` peker valgfritt til mal; scheduler bruker `getEffective{Phases,LoyaltyTiers}ForPlan(plan)` (`server/storage/subscriptions.ts`) som faller tilbake til instans-felter hvis ingen mal.

**Lojalitet:** `subscriptions.loyalty_streak_days_active` oppdateres ved hver fornyelse via `computePauseAdjustedStreakDays(subscriptionId, startDate, now, maxPauseDaysForLoyalty)` — pause ≤ `maxPauseDaysForLoyalty` (default 180 dager fra mal) bevarer streak (vinduet trekkes fra), pause > maks resetter til resume-tidspunkt. Leser `subscription_events.kind in ('paused','resumed')` med `created_at` (ikke `occurred_at` — schema har kun `created_at`).

**Multi-abo-rabatt:** `multi_subscription_discount_rules` (PK + `front_id` + `min_active_subs` + `discount_mode in ('percent_off','fixed_off_ore')` + `value`). Pricing-engine teller via `countActiveSubscriptionsForCustomerOnFront(customerId, frontId, excludeSubscriptionId)` (inkluderer 'active' + 'paused' for symmetri med M-4) og finner høyest matchende `min_active_subs`; rabatten stackes ETTER lojalitet med `kind: "multi_sub"` i `PricingSubscription.appliedDiscounts`.

**Admin-UI:** `/admin/nettbutikk/abo-maler` (`client/src/pages/admin/_shell/Abomaler.tsx`) med faner Maler/Multi-rabatt — fanen er sentralt i `ABO_HUB_TABS` (`HubTabs.tsx`). Routes: `/api/admin/subscription-plan-templates` + `/api/admin/multi-subscription-discount-rules` (CRUD, `requireAdmin` + `mutationLimit`). GET multi-rules: front-scopet admin (sessionFrontId satt og role !== "superadmin") MÅ sende `frontId`-query, ellers 400. PATCH validerer mot resulterende state (`effectiveMode`/`effectiveValue`, ikke bare patch-feltet) — endring av kun `discountMode` til `percent_off` validerer eksisterende `value` mot 0..100. UNIQUE-violation (23505) på (front_id, min_active_subs) returnerer 409 fra create/update.

## Connector Weekly Report

Mandag 07:xx Europe/Oslo via `runHourlyTasks`; idempotent pr. ISO-uke i `automation_runs` (kind=`connector_weekly_report`). Konfig under `system_settings.CONNECTOR_WEEKLY_REPORT`. CSV-vedlegg sendes via `getResendClient()` (eksportert fra `server/email.ts`).

## Cross-front auto-pause-tuning

Tersklene for burst-detekteringen i `CrossFrontSyncIndicator` (`client/src/components/admin/CrossFrontPublishDialog.tsx`) er ikke hardkodet — de hentes fra `system_settings.cross_front_auto_pause_tuning` (skjema i `server/services/cross-front-auto-pause-tuning.ts`). Telemetri lagres i `cross_front_auto_pause_events` og vises på `/admin/koblinger/auto-pause-innsikt` der superadmin også justerer terskler.

## Autopilot-styring i InnholdsAutomatikk (Task #1755)

Toggle, manuell trigg-knapp og kjørings-historikk er i `client/src/pages/admin/_shell/InnholdsAutomatikk.tsx` (NerveShell-siden, ikke den døde `InnholdSeksjon.tsx`-monolitten). Bruker hookene `useAutopilotConfig`/`useUpdateAutopilotConfig`/`useTriggerAutopilot` i `useAdminApi.ts`.

NB: Pga global `staleTime: Infinity` MÅ `useTriggerAutopilot.onSuccess` invalidere ALLE `/api/autopilot/runs?limit=N`-varianter via `predicate` — IKKE bare en hardkodet `limit=20`-key, ellers refetcher ikke kortet sin `useAutopilotRuns(5)`-liste etter manuell trigg.

## i18n `t`-scope i admin (Task #1752)

Når du legger til `t("ns:key")`-kall i en admin-komponent: husk både `import { useTranslation } from "react-i18next"` og `const { t } = useTranslation()` — IKKE i `describe`/`it`-callbacks i tester (bruk literal-strenger der). Etter Task #1732 manglet 145 admin-komponenter `useTranslation()` i scope, og en seinere automasjon hadde injisert hooks på `describe(...)`-callbacks — begge er reparert.

## Scroll-engasjement (produkt)

Produkt-side scroll-dybde (`touchpoints.scroll_depth_max` der `page ~* '/produkt/<slug>'`) brukes som retargeting-signal (`reached_product_scroll_50/90` i `segment-service.ts`) og som re-rank-vekt i same-order-anbefalinger. Tjeneste: `server/services/scroll-engagement-service.ts`. Doks: `docs/architecture/scroll-engagement-signal.md`.

## Artikkel-scroll-engasjement (Task #1514)

Speiler produkt-scroll-mønsteret for blogg-/artikkel-sider. Storefront fyrer `view_article` (én gang per mount) og `view_article_scroll` (50 % / 90 %, én gang per terskel per mount) fra både `artifacts/storefront-template/src/pages/Article.tsx` (via `useTracking`) og `artifacts/storefront-royal-tan/src/pages/Article.tsx` (via `sdk.trackEvent` direkte). Server gater på `STOREFRONT_ARTICLE_EVENT_NAMES` i `server/routes/storefront-v1.ts` og persisterer til `storefront_article_events`. Threshold serialiseres inn i `event_name` som `view_article_scroll_50`/`_90`. Aggregat: `getArticleScrollEngagement(days, opts)` i `storefront-analytics.ts`, eksponert via `/api/analytics/article-scroll-engagement`. Bouncer-flagg: `views ≥ 20 && scroll50Rate < 0.3`.

## Lager-fundament multi-warehouse/3PL/suppliers (Task #1969)

Datamodellen er utvidet for L-2..L-5 (forecast, routing, transport/toll). Nye tabeller: `suppliers`, `threepl_partners` (migrert fra `system_settings.threepl_partners`, har FK `default_warehouse_id`), `inventory_settings_per_sku_warehouse`. `warehouses` har fått `is_3pl`, `threepl_partner_id` (FK), `serves_countries TEXT[]`, `priority`, og `ship_from_*`-felter som overstyrer `SHIPPING_FROM_*`-env per lager. `purchase_orders` har fått `supplier_id`, `transport_mode` (`air_express|air_freight|sea_freight|truck_eu`), `etd`/`eta`, `incoterm`, `customs_value_ore`, `customs_currency`. Sirkulær FK warehouses↔threepl_partners løst med begge nullable + idempotent ALTER i `server/services/inventory-ext-ensure.ts`. Backfill: `npx tsx scripts/backfill-inventory-fundament.ts`. `server/services/threepl/api-key-auth.ts` leser fortsatt fra `system_settings.threepl_partners`; bytte til ny tabell skjer i en senere task.

## Storefront-søk FTS (Task #2011, SS-1)

Server-side full-text-søk på `/api/storefront/v1/search` + `/search/suggest` (kontrakter i `shared/contracts/storefront-v1.ts`). `products` har `search_terms text` + `search_vector tsvector GENERATED ALWAYS AS STORED` (DB-only via `server/services/storefront-search-ensure.ts`) med vekter A=name/B=description/C=search_terms og `'norwegian'`-stemmer. GIN på vector + GIN trgm på `name`. Pipeline: `plainto_tsquery` først, `word_similarity()`-trigram-fall-back ved 0 treff (terskel 0.2). Genererte tsvector-kolonner kan ikke referere andre tabeller, så kategori-navn må denormaliseres til `search_terms` i SS-3. Suggest-spørringer fra `search_analytics_events` ER front-scopet. `search_performed`-eventer på `/tracking/event` rate-limites til 30/min per (visitorHash + IP) — 429 ved overskridelse.

## Kunde360 K-2 utvidelser (Task #1984)

`Kunde360Drawer.tsx` har tre faner — `helse` (HelsePanel), `notater` (NotaterPanel) og `anbefalinger` (AnbefalingerPanel). Inline send-epost/SMS-knapper i Aktivitet-fanen. Tag-chip editor PATCH-er `/api/admin/customers/:id/tags`. REST-endepunkter ligger i `server/routes/customer-extras.ts`: notes/tasks CRUD, health-current/history, loyalty-snapshot, subscription-summary, recent-cases, tags PATCH, send-sms POST. Hooks i `client/src/hooks/useAdminApi.ts` (`useCustomerNotes`, `useCustomerTasks`, `useCustomerHealth*`, `useCustomerLoyaltySnapshot`, `useCustomerSubscriptionSummary`, `useCustomerRecentCases`, `useCustomerRecommendations`, `useUpdateCustomerTags`, `useSendCustomerSms/Email`, `useMergeCustomers`). Merge-knapp i Sporing åpner `MergeDialog` som POSTer til `/api/admin/customers/merge`. K-1-fundamentet (`customer_notes`, `customer_tasks`, `customer_health_history`) ligger i `shared/schema/customer-extras.ts`.

## Søk SS-6 personalisering/AB/bot (Task #2016)

`searchAnalyticsEvents` har `language` (nb/en/other), `abVariant` (`<expId>::<variantKey>`) og `botFlagged` (bool). Tabeller: `search_ab_experiments` (varianter som JSONB med valgfrie `weights`-tall, `traffic_split` 0..100, status `draft|active|paused|archived`, Zod krever minst én `control`-variant) og `search_bot_flags` (UNIQUE per (front_id, visitor_hash)). Re-rank: `server/services/search-personalization.ts` bygger kontekst fra siste-30d kategori-views + RFM-segment, klamper score-multiplikator til 0.85..1.15 og applies kun når personalized-vekten i variant-konfig er > 1. AB-tildeling deterministisk (SHA1 av `experimentId|visitorHash` mod 100). Bot-deteksjon: `recordSearchAndCheckBot()` holder 5-min sliding window per visitor (in-mem + SharedCache), flagger ved >50 unike normaliserte spørringer. Bot-flaggede events ekskluderes fra alle aggregater. Språk: `franc-min` + æøå-heuristikk for korte spørringer. Trending: `getTrendingSearchQueries(frontId, n=5)` cacher topp-N siste 24t i SharedCache med 5-min TTL. Endpoints under `/api/admin/search-ab-experiments`, `/api/admin/reports/search-ab`, `/api/admin/search-bot-flags`. `by-front`-aggregatet er superadmin-only.

## Innholds-studio: ekte data + utvidede forslag (Task #2083–#2088)

`Sider.tsx` migrert fra mock til ekte data via `GET /api/admin/pages` (`campaign_pages` + `campaign_page_segment_views_daily`). Hooks: `useAdminPages`, `usePageTemplates`. AbTest-modal er kontrollert form med Zod + `useCreateExperiment` (POST `/api/admin/experiments`). `marketing_experiments` har 6 nye nullable kolonner for modal-felter. `InnholdsStudio.tsx` splittet til 14 sub-filer under `client/src/pages/admin/_shell/innholds-studio/`. `ArtikkelEditorFullskjerm` leser kvalitets-data fra `GET /api/admin/articles/:id/quality` via `useArticleQuality`. Backend: `content/stats` er én aggregert spørring (COUNT FILTER + scalar subquery), `topic-gaps` bruker LATERAL-join (ingen N+1), `CONTENT_SUGGESTION_TYPES` utvidet med `low_quality_articles`, `missing_alt_text`, `dead_internal_links`, `low_scroll_articles`, `/nl-command` returnerer `invalidate: string[]`. ⌘K-palette og ConfirmDialog (`client/src/components/admin/ConfirmDialog.tsx` + `useConfirm()`) erstatter native `confirm()`.
