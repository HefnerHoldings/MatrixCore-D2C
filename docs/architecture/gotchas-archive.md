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

---

# Flyttet fra replit.md mai 2026

Følgende seksjoner ble flyttet ut av `replit.md` for å holde rot-README under konteksttak. Tekst er bevart 1:1 fra opphavet.

## Destruktiv-drift-guard (Task #2381)

`db-push-filter.py` returnerer exit-kode `3` når drizzle-kit har applisert `DROP TABLE`/`DROP COLUMN`/`DROP INDEX`/`DROP CONSTRAINT`. `--force` auto-aksepterer alle data-loss-prompter, så uten guarden kunne ensure-only-tabeller (`driftsko_alert_*`, `survey_reply_idempotency`) eller ensure-only-kolonner (`source_platform/source_id/source_front_id`, `search_analytics_events`-utvidelser) bli droppet stille og recreated først ved neste server-boot. **Fix**: legg objektet til i `shared/schema/`-skjemaet. **Bevisst drop**: `ALLOW_DESTRUCTIVE_DB_PUSH=1 npm run db:push -- --force`. CI-bruk: `npm run db:check-drift` (samme wrapper, propagerer exit 3).

**Ensure-only-objekter MÅ ligge i Drizzle**: Hvis et `CREATE TABLE IF NOT EXISTS`/`ADD COLUMN IF NOT EXISTS` i en `ensure*`-funksjon mangler tilsvarende Drizzle-definisjon, vil `db:push` droppe det hver gang. Ensure-tabeller som nå ER i skjemaet: `driftsko_alert_dispatches`/`_snoozes`/`_snooze_history` (`shared/schema/drift-konsoll.ts`), `survey_reply_idempotency` (`shared/schema/surveys.ts`). Source-import-kolonner (`source_platform`, `source_id`, `source_front_id` + per-front unique-indeks) ligger nå på `customers`, `orders`, `products`. `search_analytics_events` har fått `query_id`, `took_ms`, `had_typo_correction`, `device_class`, `from_query`, `session_id`, `visitor_id` + sine indekser.

**Kjent gjenstående drift (utenfor #2381 scope)**: drizzle-kit re-genererer FK-navn fra `<tab>_<col>_<reftab>_id_fkey` (Postgres-default) til `..._id_fk` (Drizzle-default), og re-genererer partial unique-indekser med `COALESCE(...)` i `WHERE` hver push. Disse er kosmetisk DROP+ADD, men blir nå flagget som destruktive — kjør med `ALLOW_DESTRUCTIVE_DB_PUSH=1` inntil egen task håndterer FK-rename / COALESCE-diff-bugen.

## Pris-felter er ØRE i DB (kritisk)

`orders.order_value` og alle aggregater (`totalRevenue`, `pendingRevenue`, `averageOrderValue`, `currency-breakdown.revenue`, `customers.total_revenue`) lagres som **øre**. WooCommerce-import gjør `Math.round(total*100)`. Bruk `formatCurrency(amountInOre, currency)` (i `useAdminApi.ts`) eller `formatOreAsKr()`. **`formatNok()` er deprecated** — bruk kun for kr-felter (faktura.amount, accounting.totalAmount, adCampaigns.spend/budget). Schema-konvensjon: `_ore`-suffiks ⇒ ØRE. **Unntak:** `sales_offers.subtotal_ex_vat`, `vat_total`, `total_inc_vat` er ØRE selv uten `_ore`-suffiks.

## Fraud Engine (raw SQL-felter)

`composite_fraud_score` og `signature_match_ids` på `orders` oppdateres via raw SQL (ikke i Drizzle-schema).

## Unified pricing-resolver (Task #2375)

`unified_price_lists` (+ `_items`, `_assignments`) er én sannhetskilde for B2C/B2B/abo/kampanje/wholesale. Skjema i `shared/schema/unified-pricing.ts`, ensure i `server/services/profit-engine/ensure-unified-pricing.ts` (kjøres etter `ensureProfitEngineTables` — MÅ ligge i Drizzle pga. #2381 destruktiv-drift-guard). Resolver: `resolveUnifiedPrice` i `server/services/profit-engine/price-resolver.ts` — kontrakt > assignment-eligible liste > beste linje (variant-eksakt > generisk, høyeste matchende `min_quantity`, fulfillment + cycle-index-filter) > listens `default_discount_pct` mot `productBasePriceOre`. Pricing-rules (Task #2374) hektes på resultatet. **Feature-flag**: `UNIFIED_PRICING_ENABLED=1` — default OFF i alle miljøer. Når på, prøver `b2b/price-resolver.ts#resolvePrice` unified først og faller tilbake til legacy ved `null`/feil. Migrasjon: `npx tsx scripts/migrate-price-lists-to-unified.ts [--dry-run|--verify]` — idempotent, gjenkjenner rader på (`legacy_source`, `legacy_source_id`). **Defererte steg**: Steg 6 (unified admin-UI som erstatter både `Prislister.tsx`-filene) og Steg 8 (drop gamle `price_lists*` + `b2b_price_lists*` etter ≥1 ukes soak) er separate task-er. Se `docs/architecture/19-profit-engine.md` "Fase 4".

## Profit Engine Fase 2 (Task #2373)

Snapshot av faktisk margin pr. ordre lagres i `orders_actual_economics` (PK: order_id, alle `_ore`-felter). Hooks: `snapshotOrderEconomics(orderId)` ved fulfillment (`shipment-service` når delivered), `recomputeOrderEconomics(orderId)` i `return-auto-decision` (approved/refunded), og `attachMarketingCac(orderId)` mot `ad_spend` (UTM samme dag). Backfill-jobb i `runDailyTasks` (kind `order_economics_backfill`). UI på `/admin/nettbutikk/lonnsomhet-rapport`. **MERK**: `orders` har INGEN `updated_at` — UPDATE-er på de nye kolonnene `marketing_acquisition_cost_ore` / `fulfillment_cost_ore` setter ALDRI en updated-kolonne; snapshot-tilstand (`computed_at`/`recomputed_at`) bor i egen tabell.

## Tripletex-konnektor (Task #2376)

Bruker session-token (consumer + employee → cachet til 60 s før expiry, refresh ved 401). 5xx/429 retries med eksponentiell backoff (200/600/1800 ms), 4xx er permanent feil og logges i `automation_runs` med `kind='tripletex_<op>'`. Idempotens via `accounting_sync_log` (UNIQUE `connector_row_id+kind+ref`) — `pushJournal` splitter periode-rapporten i ett bilag per `voucherNumber` og hopper over allerede pushede rader. Mangler tokens (verken row-config eller env) ⇒ stub-fallback returnerer `tripletex-stub:*`-refs uten å kalle ut. Se `docs/architecture/06-accounting.md`.

## Bambuser Live Shopping (Task #2379)

Adapter ligger i `server/services/channels/bambuser-adapter.ts`. Konfig per kanal: `workspace_id`/`region`/`currency` i `channels.settings`, `api_key` (Bearer) + `webhook_secret` (HMAC `x-bambuser-signature`) i `connector_secrets`. **Ingen globale env-vars**. Mangler `api_key` ⇒ adapter returnerer no-op og markerer kanalen `pending_setup`. Webhook `POST /api/webhooks/marketplace/bambuser/:channelId` parser `purchase.completed`-events, oppretter ekte ordre med `source_kind='bambuser'`, `engine='internal'`, `utm_source='bambuser'`, `utm_campaign=<bambuser_show_id>`, og dekrementerer lager via `decrementStockForOrder`. Live-show kobles via `live_shows.bambuser_show_id` + admin-endepunktet `POST /api/admin/live-shopping/:id/bambuser-sync`. Se `docs/architecture/bambuser-integration.md`.

## Orb-widget — visuelle reaksjoner via orbEventBus (kritisk)

Visuelle reaksjoner på admin-events (puls, halo-flash, alert-flash, ring-in, tempo-up) må publiseres via `orbEventBus.emit({ type, severity?, color?, source?, dedupKey })`. To hooks lytter på busen og driver canvas via stable refs som `OrbWidget` mater ned i `OrbCanvas`:

- `useOrbTelemetry` (`client/src/hooks/useOrbTelemetry.ts`) — `pulseQueue` (alle event-typer), `tempoBpm` (kombinerer mutation-jobber + bus-jobber via `recomputeTempo`; `job.started`/`job.completed` med `source="mutation"` ignoreres for å unngå dobbel-telling), `severityLevel` (fraud-events).
- `useOrbEventVisuals` (`client/src/hooks/useOrbEventVisuals.ts`) — `transientHalo` (per-event halo-boost: `order.failed` 3 s burgunder, `fraud.flagged` 2 s severity-skalert, `notification.new` 1.2 s i event-fargen) + `ringInPulse` (`sms.delivered` 800 ms innover-fallende ring) + `onAlertFlash`-callback som `OrbWidget` bruker til å sette `orbState="alert"` (1500 ms for `order.failed`, 2000 ms for `fraud.flagged` sev≥3) gjennom en tracked `Set<timeout>` som ryddes ved unmount.

Direkte canvas-prop-mutering (eller å snakke direkte til `OrbCanvas`) omgår dedupe, rate-limit og cross-tab-bro og må ikke gjøres. Default-farger (gull = `#d4af37` for `order.created`, burgunder = `#8b1e3f`/`#a01a3a` for `order.failed`/`fraud.flagged`, gul = `#eab308` for `notification.new`, sky = `#0ea5e9` for `sms.delivered`) bor i `client/src/lib/orbEventBus.ts` — bytt der, ikke i komponentene. `useOrbPersona` driver idle-tint, welcome-back-bølge (`Date.now()` skrevet til `welcomeBackRef` ved `persona.welcomeBack=true`) og initialer som vises på hover (`isHoveringRef`). Notification-dot på orb-knappen er fjernet (halo-puls fra `notification.new` erstatter den); bell-knappen i panel-headeren beholder sin egen dot.

## TikTok-publisher (Task #2378)

`server/services/ad-platforms/tiktok-publisher.ts` følger samme `AdPlatformPublisher`-grensesnitt som Meta/Google. Registrert i `index.ts` under nøkkelen `tiktok` (eneste TikTok-key, ingen alias). Bruker TikTok Marketing API v1.3 (`/adgroup/get/`, `/file/{video,image}/ad/upload/`, `/ad/create/`, `/ad/status/update/`, `/ad/get/`). TikTok returnerer HTTP 200 selv ved feil — `code != 0` indikerer feil og må sjekkes i body. Annonser opprettes alltid pauset (umiddelbar `DISABLE` etter `create`). `fetchAdStatus` mapper `secondary_status`/`operation_status` til vår `AdPlatformReviewStatus`-enum; 40002/40105 mappes til `removed`. Pricing-rules-validering kjøres FØR upload (gate-kall til `evaluatePricingRulesForCreative`). Status-poll er lagt til `inArray`-filteret i `ad-publish-status-sync.ts` så TikTok-annonser plukkes opp av nattlig sync. Se `docs/architecture/ad-platforms-tiktok.md`.

## Multi-tenant — utvidede detaljer (Task #2294)

**Bootstrap**: `ensureMultiTenantBootstrap()` kjøres ved oppstart (etter `ensureDefaultFront`). Idempotent — oppretter Hefner Holdings tenant + Ditt Selskap AS org + Ditt Selskap/Ditt Produkt brands, lenker eksisterende fronter, backfiller `products.brand_id`/`tenant_id`, `customers.tenant_id`, `orders.tenant_id` (replacer literal `'matrixcore'`-default). **`ensureMultiTenantColumns()` MÅ kjøre FØR `ensureDefaultFront`** ellers krasjer Drizzle-select på de nye kolonnene.

**Datadeling**: Styres av `tenant_data_sharing_policy` (én rad pr. tenant + domene). `customers` og `fraud_signals` er hardcodet `always-shared` på tenant-nivå (cross-org svindel-graf). Andre domener defaulter til `isolated` inntil tenant_owner åpner dem. `accounting` skal aldri deles.

**Tenant-roller** (`shared/permissions.ts`): `platform_super_admin`, `tenant_owner`, `org_admin`, `brand_admin`, `front_admin`, `operator`, `read_only`. Mappes fra legacy `users.role` i `tenant-scope`-middleware (superadmin→platform_super_admin, admin→tenant_owner). `platform_super_admin` + `tenant_owner` har implisitt cross-org-tilgang; andre må ha `userCrossOrgGrants`-rad.

**Scope-middleware**: `server/middleware/tenant-scope.ts` attacher `req.tenantContext = { userId, tenantId, organizationId, brandId, roles, crossOrgPermissions, hasImplicitCrossOrg }`. Mountes på `/api/admin` av `registerAdminMultiTenantRoutes(app)`. Cache pr. front_id i 60 s — `invalidateFrontOrgCache(frontId)` ved endring av `primary_brand_id`/`organization_id`. Cross-org datalesninger SKAL logges via `recordCrossOrgAccessForRequest()` (`server/services/cross-org-access-log.ts`).

**Aktiv org/brand i sesjonen**: `session.activeOrgId` + `session.activeBrandId`. POST `/api/admin/me/active-org` nullstiller `activeBrandId` (gammelt brand kan tilhøre annen org). Pickere i NerveShell-headeren (`OrgBrandPicker`) — disabled når brukeren har bare én org/brand.

## Multi-front — utvidede detaljer

**Ny front = DB + DNS + storefront-deploy + CORS**: Ingen admin-deploy trengs. Følg `docs/architecture/16-new-front-runbook.md` ende-til-ende. Kort: opprett front i admin → DNS-CNAME → bygg `dist/<slug>/`-Vite-bundle → deploy ved å gjenbruke den slug-agnostiske `dist/storefront-royal-tan.cjs`-binæren med `STOREFRONT_DIST_DIR=./dist/<slug>` + `STOREFRONT_FRONT_SLUG=<slug>` + `STOREFRONT_ADMIN_BASE_URL` + `STOREFRONT_PUBLIC_URL` → legg origin i admin-env `STOREFRONT_ALLOWED_ORIGINS` → restart admin → røyk-test mot `/api/storefront/v1/{capabilities,theme,products}`. (Per-slug server-binær er ikke implementert i `script/build.ts` ennå — se runbookens §5.)

**Runtime-injeksjon**: Storefront-bundlen leser admin-URL fra `window.__MATRIXCORE__` (injisert av `server/storefront-server.ts` ved request) — ikke fra `VITE_*` på build-tid. Bytte av admin-URL = sett env + restart storefront-prosessen, **ingen rebuild**.

## B2B kreditt-sjekk (Task #2377)

- **Aldri lagre API-nøkler i `b2b_credit_provider_config`** — kolonnen `credentials_secret_ref` er kun en peker (env-prefix). Tjenesten leser `${prefix}_CLIENT_ID` osv. fra `process.env`. Default-prefix er provider-navn i UPPER (f.eks. `BISNODE`).
- **Cache-TTL**: `credit_checks.expires_at` styrer gjenbruk. Default 30 d for ekte providere, 1 t for stub, 5 min for `not_configured`/`error` (så vi ikke "låser inn" en feil i 30 d). `forceRefresh: true` på POST `/credit-check` hopper over cache.
- **Provider-valg-rekkefølge**: tenant_config (is_default) → env-hint (`BISNODE_*`/`EXPERIAN_*`/`LINDORFF_*`) → fail-closed til Bisnode-adapter uten credentials (returnerer `not_configured`). Stub-fallback brukes KUN i dev/test (`NODE_ENV !== "production"` eller `B2B_CREDIT_ALLOW_STUB=1`) — i prod får admin **aldri** en fake "ok"/"high_risk"-score fra stub, kun en tydelig `not_configured`-status. Sett alltid eksplisitt tenant-default for SaaS-kunder, ellers kan en SaaS-tenant ende opp med å bruke Hefner Holdings sine env-secrets.
- **Override-policy (kritisk)**: `provider`-felt på `POST /credit-check` aksepterer KUN providere som er kjørbare i miljøet. `manual` er aldri kjørbar (returnerer `not_configured`). `stub` er kun lov i dev/test (samme `B2B_CREDIT_ALLOW_STUB`/`NODE_ENV`-regel). `GET /credit-providers` filtrerer også ut ikke-kjørbare providere — UI viser dem ikke i prod, så admin kan ikke trigge en fabrikkert score via dropdown.
- **Provider-anbefaling strammer inn admin-grensen**: `evaluateCreditForOrder` bruker `min(business_accounts.creditLimitOre, latestCheck.recommendedLimitOre)` som effektiv grense — provider kan stramme inn, men aldri utvide. Risk-band `red` + status `high_risk` blokkerer uavhengig. Admin overstyrer ved å heve `creditLimitOre` eller kjøre ny sjekk.
- **Audit**: alle sjekker (også cache-treff) skriver `audit_logs` med `action=b2b_credit_check` og `entity_type=business_account`. Cache-treff merkes via `details.fromCache=true`. Bruk dette til "hvorfor godkjente vi denne ordren?"-revisjon.
- Se `docs/architecture/b2b-credit.md` for mapping, env-vars og provider-skjeletter.

## Konfigurerbare terskler (Task #2380)

- **Fraud-score-terskel** (`shouldHold` i `runFraudCheck`): Lagres i `system_settings.fraud_score_threshold` som `{value, updatedAt, updatedBy}`. Default 31 (matcher tidligere hardkodet konstant). Range 0–100. Endring tar effekt uten restart via 30 s cache i `server/services/auto-tuning-config.ts`. Admin-UI: Automatiseringer-siden, "Auto-tuning"-kort. API: `GET/PUT /api/admin/auto-tuning`. Fallback ved DB-feil: `FRAUD_THRESHOLD_FALLBACK = 31` i `server/fraud-engine.ts`.
- **Default frakt-vekt** (gram, brukt når produkt mangler vekt): Lagres i `system_settings.shipping_default_weight_grams`. Fallback-rekkefølge: system_settings → env `SHIPPING_DEFAULT_WEIGHT_GRAMS` → 500. `server/services/shipping/parcel.ts` kaller nå `await resolveDefaultParcelWeightGrams()` (async).
- **Klaviyo API revision**: `KLAVIYO_API_VERSION` env-var (default `2024-10-15`). Sett env + restart for å oppgradere uten kode-deploy.
- **Autopilot tekst-generering** (`server/engines/autopilot-engine.ts`): `generateTextVariant` og `scoreTextQuality` bruker nå LLM via prompt-keys `autopilot_text_variant` + `autopilot_text_critique` (gjennom `runTemplate`). Cost-control: timeout 20 s, 1 retry, budsjett 50 000 øre / 500 kr per kjøring. Ved timeout/feil/budsjett-overskridelse: fall-back til regel-basert score, markert med `fallback_score=true` (og `fallback_text=true` for variant) i `qualityGateFeedback` på `autopilot_review_items`. Random-scoring er fjernet.

## Frontend & i18n — utvidede detaljer

**Admin auto-oversetter (LLM-cache)**: For nøkler hvor `en.json` = `nb.json` (ikke ekte oversatt) køer `client/src/i18n/auto-translate.ts` batches til `/api/admin/i18n/auto-translate`. Server (`server/routes/admin-i18n-translate.ts`) sjekker `admin_i18n_translations` (PK: key+locale, kilde: nb), kaller `gpt-4o-mini` for cache-miss, UPSERT og returnerer. Klient injiserer via `i18n.addResource`. Sessionsstorage hindrer retry samme sesjon. Tabellen opprettes idempotent via `ensureTable()`. Endring i nb.json invaliderer cache automatisk via lagret kilde-tekst.

## Retention på telemetri-tabeller

Nattlig prune-jobb (`processAiSuggestionLatencyPrune`) sletter rader i `ai_suggestion_latency_samples` eldre enn 30 dager (default). Konfigurerbar via `system_settings.ai_suggestion_latency_retention` eller env `AI_SUGGESTION_LATENCY_RETENTION_DAYS` (1–365). Tilsvarende: `lp_daily_prune` (default 365 d), `storefront_product_events_prune` (default 365 d), `processDriftskoSnoozeHistoryPrune` på `driftsko_alert_snooze_history` (default 90 d, env `DRIFTSKO_SNOOZE_HISTORY_RETENTION_DAYS`, range 7–365), `processStorefrontLegacyForwardsPrune` på `storefront_legacy_forward_buckets` (default 30 d, env `STOREFRONT_LEGACY_FORWARDS_RETENTION_DAYS`, system_settings `storefront_legacy_forwards_retention`, range 7–365), `processCdpAccuracyHistoryPrune` på `cdp_model_accuracy_history` (default 365 d, env `CDP_ACCURACY_HISTORY_RETENTION_DAYS`, system_settings `cdp_accuracy_history_retention`, range 30–730), `processActivityLogPrune` på `audit_logs` (default 365 d, env `ACTIVITY_LOG_RETENTION_DAYS`, range 30–1825), `processSystemEventsPrune` på `system_events` (Task #2980 — default 30 d, env `SYSTEM_EVENTS_RETENTION_DAYS`, system_settings `system_events_retention`, range 7–365, batched 10k rader/iter), `processReferralTrackingEventsPrune` på `referral_tracking_events` (Task #2980 — default 90 d, env `REFERRAL_TRACKING_EVENTS_RETENTION_DAYS`, system_settings `referral_tracking_events_retention`, range 30–730, batched 10k rader/iter), `processPushDeliveryLogPrune` på `push_delivery_log` (Task #3120 + #3123 — default 30 d for `ok`/`skipped` og 90 d for `failed` (status-splitt for å beholde feilkoder lenger til feilsøking), env `PUSH_DELIVERY_LOG_RETENTION_DAYS` + `PUSH_DELIVERY_LOG_FAILED_RETENTION_DAYS`, system_settings `push_delivery_log_retention` (`{ retentionDays, failedRetentionDays }`), range 7–365 for begge, failed-retention klampes opp til minst ok-retention, to batched pass via `batchedRetentionDelete` med `extraWhereSql` (`status <> 'failed'` / `status = 'failed'`), 10k rader/iter — én rad pr. forsøkt push-device pr. send, vokser raskt på aktive tenants), `processCdpCustomerActivationLogPrune` på `cdp_customer_activation_log` (Task #3032 — default 90 d, env `CDP_CUSTOMER_ACTIVATION_LOG_RETENTION_DAYS`, system_settings `cdp_customer_activation_log_retention`, range 30–730 — én rad pr. event pr. destinasjon, millioner av rader/mnd på travle tenants).

**Batched delete-hjelper** (Task #2980): `batchedRetentionDelete` i `server/services/db-partition-helper.ts` gjør `DELETE ... USING (SELECT ctid LIMIT N)` i loop med konfigurerbar batch-størrelse (default 10k, max 50k), sleep mellom (default 50 ms) og max-iterasjoner (default 100). Forhindrer lang-låsende store DELETE-er på tabeller som ofte har 100k+ rader pr. dag. Brukes av `system_events_prune` og `referral_tracking_events_prune`. Hjelperen har også `ensureMonthlyPartitions`/`dropExpiredMonthlyPartitions` som no-op'er hvis tabellen ikke er `PARTITION BY RANGE`-satt — ment for fremtidig konvertering av høyvolums-tabeller. Selve partisjon-konverteringen krever vedlikeholds-vindu og gjøres manuelt, se `docs/architecture/23-telemetry-retention.md`.

## Studio video-objekt-prefikser (Task #2605 + #2609)

Før Task #2605 skrev `render-video`/`trim-video`/`merge-videos` i `server/routes/studio.ts` rett via `file.save` til `${PRIVATE_OBJECT_DIR}/videos/<uuid>/<filename>`. Det prefikset ligger UTENFOR `uploads/`-orphan-cleanup-jobben (`video-review-uploads-cleanup`). Task #2605 la om alle nye Studio-renders (mal-render, trim, merge) til å gå via signert PUT under `uploads/<studio_*>/<uuid>` slik at de telles og ryddes pr. kilde.

Task #2609 dekker tail-en: `processStudioLegacyVideosCleanup` (`server/scheduler/studio-legacy-videos-cleanup.ts`) kjøres nattlig fra `runDailyTasks` og scanner KUN `videos/`-prefikset for `video/*`-objekter eldre enn N timer (default 24, env `STUDIO_LEGACY_VIDEOS_CLEANUP_AGE_HOURS`, range 1–720) som ingen `media_assets.object_path` eller `video_render_jobs.output_path`/`output_url` refererer, og sletter dem. Loggføres i `automation_runs` (kind=`studio_legacy_videos_cleanup`).

Bevisst valg framfor en path-rewrite-migrering: en kopier-og-oppdater-flytting måtte håndtere både `media_assets` og `video_render_jobs` i én transaksjon med risiko for delvis-flyttet tilstand. Idempotent orphan-rydding er enklere, lar referert legacy-innhold fortsette å streames via eksisterende `/objects/videos/...`-stier, og lar `videos/`-prefikset dø ut av seg selv etter hvert som referansene slettes.

## Env-vars med config-fallback

Disse env-vars er KUN fallback — primær konfigurasjon ligger i database-tabeller:

- **WooCommerce** (`WOOCOMMERCE_URL`, `WOOCOMMERCE_CONSUMER_KEY`, `WOOCOMMERCE_CONSUMER_SECRET`) — primær: `sites`-tabellen
- **Tripletex** (`TRIPLETEX_CONSUMER_TOKEN`, `TRIPLETEX_EMPLOYEE_TOKEN`) — primær: `accounting_connectors.config`
- **TikTok Ads** (`TIKTOK_ACCESS_TOKEN`, `TIKTOK_ADVERTISER_ID`, `TIKTOK_APP_ID`, `TIKTOK_SECRET`) — primær: `ad_platform_connections` (rad med `platform = 'tiktok'`)

Bambuser har ingen globale env-vars i det hele tatt — config bor i `channels.settings` + `connector_secrets` per kanal.
