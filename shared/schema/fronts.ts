// Multi-front fundament — Task #222.
//
// "Front" = en kunde-vendt forretningsenhet (nettbutikk, landingside,
// partner-merke). Én bakside (Matrixcore) kan tjene mange fronter samtidig
// med ulik branding, firma, tracking-IDer, e-postavsendere og betalings-
// metoder. All per-front-konfigurasjon ligger i databasen — ingen branching
// i UI-koden. Se `docs/architecture/01-multi-front.md`.
import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, index, jsonb, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// system_settings — global (per-bakside) konfigurasjon. JSONB key/value
// så nye felt kan legges til uten migrasjon. setupProgress, platformMode,
// defaultFrontId, default-firma-data osv. ligger her.
// =====================================================================
export const systemSettings = pgTable("system_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  key: text("key").notNull().unique(),
  value: jsonb("value").notNull().default(sql`'{}'::jsonb`),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("system_settings_key_idx").on(table.key),
]);

export const insertSystemSettingSchema = createInsertSchema(systemSettings).omit({
  id: true,
  updatedAt: true,
});
export type InsertSystemSetting = z.infer<typeof insertSystemSettingSchema>;
export type SystemSetting = typeof systemSettings.$inferSelect;

// Stable nøkler for system_settings — alle lesere/skrivere skal bruke disse
// konstantene istedenfor strenger så feilstaving fanges av TS.
export const SYSTEM_SETTING_KEYS = {
  PLATFORM_MODE: "platform_mode",          // "woo_only" | "hybrid" | "standalone"
  DEFAULT_FRONT_ID: "default_front_id",    // uuid
  SETUP_PROGRESS: "setup_progress",        // { stepId: { done: bool, skipped: bool, completedAt: iso } }
  COMPANY_DEFAULT: "company_default",      // default firma-info som fronter arver
  EMAIL_SENDER_DEFAULT: "email_sender_default",
  TRACKING_DEFAULT: "tracking_default",
  CREDIT_RULES: "credit_rules",
  FRAUD_POLICY: "fraud_policy",
  // Task #1758 — Konfigurerbare terskler for fraud-score-bånd. Skjema:
  // { reviewBandMin: number (default 61), finalBlockScore: number (default 91),
  //   updatedAt: iso, updatedBy: string }. Leses av server/services/fraud-policy.ts
  // og fungerer som single source of truth for `gateStatusForScoreAsync()` og
  // for FINAL_BLOCK_SCORE-grensen i checkout-pipeline.
  FRAUD_THRESHOLDS: "fraud_thresholds",
  // Task #2380 — Konfigurerbar single-score-terskel for `shouldHold` i
  // `runFraudCheck`. Skjema: { value: number (0..100), updatedAt, updatedBy }.
  // Default 31 (matcher tidligere hardkodet konstant). Endring tar effekt
  // uten restart via 30s-cache i `server/services/auto-tuning-config.ts`.
  FRAUD_SCORE_THRESHOLD: "fraud_score_threshold",
  // Task #2380 — Default pakke-vekt (gram) når produkt mangler vekt. Brukes
  // av frakt-aggregatoren. Fallback-rekkefølge: system_settings →
  // env SHIPPING_DEFAULT_WEIGHT_GRAMS → 500.
  SHIPPING_DEFAULT_WEIGHT_GRAMS: "shipping_default_weight_grams",
  // Task #1758 — Admin-styrte regel-toggles vist i Svindel-senter. Skjema:
  // { rules: Array<{ id: string, label: string, sub: string, enabled: boolean,
  //   category: 'core' | 'vipps' | 'klarna' }>, updatedAt: iso, updatedBy: string }.
  // Bemerk: faktisk pipeline-logikk per regel kommer i payment-adapter-arbeid;
  // her lagrer vi admins valg så de ikke nullstilles mellom deploys.
  FRAUD_RULES: "fraud_rules",
  // Task #1758 — Per-front liste over hvilke tracking-kanaler som er underlagt
  // firewall. Default = alle kanaler er gated. Skjema:
  // { channels: { meta_capi: boolean, google_ec: boolean, tiktok_capi: boolean, ga4: boolean },
  //   autoDiscardAfterDays: number (default 14), updatedAt, updatedBy }.
  TRACKING_FIREWALL_CHANNELS: "tracking_firewall_channels",
  ACCOUNTING_DEFAULT: "accounting_default",
  THREEPL_DEFAULT: "threepl_default",
  // Task #437 — varslings-konfig for driftskø-alarmer (e-post / SMS, mottakere,
  // terskler og dedup-vindu). Lagres som JSONB i system_settings.
  DRIFTSKO_ALERTS: "driftsko_alerts",
  // Task #3039 — Push-mottakere for CDP-destinasjon-watchdog (silent /
  // delivery_rate_critical / drift). Per-tenant e-post-liste og valgfri
  // Slack-webhook, med globalt fallback. Cooldown gjenbrukes fra
  // orb_notifications-dedup (DEFAULT_COOLDOWN_HOURS). Skjema:
  // cdpDestinationAlertRecipientsSchema (server/scheduler/
  // cdp-destination-drift-alert.ts).
  CDP_DESTINATION_ALERT_RECIPIENTS: "cdp_destination_alert_recipients",
  // Task #2260 — Retention (dager) for `driftsko_alert_snooze_history`.
  // Default 90 d, konsistent med øvrige drifts-telemetri-tabeller.
  // Skjema: { retentionDays: number, updatedAt?: iso, updatedBy?: string }.
  DRIFTSKO_SNOOZE_HISTORY_RETENTION: "driftsko_snooze_history_retention",
  // Task #3043 — Konfig for holdback-kø-watchdog. Skjema:
  // { enabled: boolean, absoluteThreshold: number | null, percentThreshold: number | null }
  // absoluteThreshold: max antall åpne rader per tenant (default 50, null = skip).
  // percentThreshold: max andel av siste times kjøp (default 0.20 = 20%, null = skip).
  // Leses av server/scheduler/holdback-queue-alert.ts hvert 15. min.
  HOLDBACK_QUEUE_ALERT_CONFIG: "holdback_queue_alert_config",
  // Task #2210 — Mottakere som skal få push-varsel (e-post via Resend / SMS via
  // Twilio) når p95 for AI-forslag bryter SLO. Skjema:
  // { enabled: boolean, email: string[], sms: string[] }. Cooldown gjenbrukes
  // fra `admin_notifications`-raden (samme 30 min) — `maybeNotifyOnBreach`
  // sender push-en kun når den faktisk oppretter en ny admin-feed-rad.
  AI_SUGGESTION_LATENCY_ALERTS: "ai_suggestion_latency_alerts",
  // Task #890 — Persisterer siste kjøring av consent-duplikat-vakten
  // (Task #593) slik at admin-konsollen kan vise "sist kjørt" og current-
  // count uten å grave i loggene, og slik at status overlever
  // prosess-restart (modul-globalen `lastConsentDuplicateScanAt` i
  // driftsko-alerts.ts gjør det ikke).
  CONSENT_DUPLICATE_GUARD_STATUS: "consent_duplicate_guard_status",
  // Task #3205 — Varslings-kanaler for agent-godkjennings-varsler.
  // Skjema: { channels: "email" | "sms" | "both", adminPhone?: string }.
  // Default "email" (bevarer eksisterende atferd). adminPhone overstyrer
  // ADMIN_PHONE env-var dersom angitt.
  AGENT_APPROVAL_NOTIFY: "agent_approval_notify",
  // Task #609 — Overstyringer for Kaptein-AI sin system-prompt. Lagres som
  // JSONB med { rolePersona, brandVoice, additionalGuidelines, updatedAt,
  // updatedBy }. `buildSystemPrompt` i server/kaptein-context.ts smelter
  // disse inn i den hardkodede malen før forespørsler sendes til OpenAI.
  KAPTEIN_VOICE_OVERRIDE: "kaptein_voice_override",
  // Task #625 — Versjons-historikk for KAPTEIN_VOICE_OVERRIDE. Lagres som
  // JSONB-array med inntil 10 entries, slik at admin kan rulle tilbake til
  // tidligere fungerende AI-stemme-konfig hvis et eksperiment forringer
  // chat-kvaliteten. Hver entry: { id, value, updatedAt, updatedBy }.
  KAPTEIN_VOICE_OVERRIDE_HISTORY: "kaptein_voice_override_history",
  // Task #575 — Storefront deployment-konfig. Lar drift bytte hvilken admin-URL
  // (og front-slug + dist-dir) Royal-Tan-fronten "tror" den prater med, fra
  // admin-UI-en uten å SSH-e inn i deployment-targetet. Storefront-prosessen
  // (`server/storefront-server.ts`) kan bootstrap-le verdien fra
  // `GET /api/storefront/deploy-config` ved oppstart hvis
  // `STOREFRONT_BOOTSTRAP_ADMIN_URL` er satt — env-variabelen
  // `STOREFRONT_ADMIN_BASE_URL` vinner fortsatt om den er satt direkte.
  // Skjema: storefrontDeployConfigSchema (under).
  STOREFRONT_DEPLOY_CONFIG: "storefront_deploy_config",
  // Task #713 — Snapshot fra hourly tracking-health-watch-jobben.
  // Skjema: { integrations: { [slug]: { status, message, since, lastAlertAt } }, lastRunAt }
  // Brukes av scheduleren til å sammenligne forrige kjøring med
  // gjeldende slik at vi kun varsler ved ekte status-overganger.
  TRACKING_HEALTH_WATCH: "tracking_health_watch",
  // Task #1862 — Konfig for automatisk tracking-poller (scheduler).
  // Skjema: trackingAutoPollSettingsSchema
  // (`server/scheduler/tracking-auto-poll.ts`). Lagres som JSONB med
  // { enabled, intervalMs, lookbackDays, perShipmentCooldownMs,
  //   manualCooldownMs, maxPerRun, updatedAt, updatedBy }. Brukes av
  // `processTrackingAutoPoll` (10-min batch) og av manuell refresh-
  // rute i `server/routes/orders.ts`. Endringer trer i kraft uten
  // restart — leses pr. tikk via `getSystemSetting`.
  TRACKING_AUTO_POLL: "tracking_auto_poll",
  // Task #1014 — Konfig for ukentlig "topp gjentakende mappinger"-rapport.
  // Skjema: connectorWeeklyReportSettingsSchema
  // (`server/scheduler/connector-weekly-report.ts`).
  CONNECTOR_WEEKLY_REPORT: "connector_weekly_report",
  // Task #1536 — Tuning av auto-pause-prompten i CrossFrontSyncIndicator.
  // Skjema: crossFrontAutoPauseTuningSchema
  // (`server/services/cross-front-auto-pause-tuning.ts`). Lagres som
  // JSONB med { saveBurstThreshold, saveBurstWindowMs, autoPauseExpiryMs,
  // updatedAt, updatedBy }. Klienten henter konfigen ved behov og bruker
  // verdiene i stedet for hardkodede konstanter slik at vi kan tune
  // terskel og varighet uten ny deploy.
  CROSS_FRONT_AUTO_PAUSE_TUNING: "cross_front_auto_pause_tuning",
  // Task #2000 (S-4) — CPM-estimater (NOK pr. 1000 medlemmer) brukt for å
  // vise kostnadsforventning før manuell sync til hver kanal. Skjema:
  // audienceSyncCpmSchema (`server/services/audience-sync-cpm.ts`).
  AUDIENCE_SYNC_CPM: "audience_sync_cpm",
  // Task #2000 (S-4) — Tuning av anomaly-detection på audience_segment_size_snapshots.
  // Skjema: audienceAnomalyTuningSchema (`server/services/segment-anomaly.ts`).
  AUDIENCE_ANOMALY_TUNING: "audience_anomaly_tuning",
  // Task #1861 — Tuning av per-admin rate limits på Ordre-API-et
  // (`adminOrdersListLimiter`, `adminOrdersDetailLimiter`,
  // `adminOrdersExportLimiter`). Skjema: adminOrdersLimitsSchema
  // (`server/services/admin-orders-limits.ts`). Lar drift heve eller
  // senke terskler uten ny deploy hvis admin-flåten vokser eller en
  // ondsinnet bot finner en ekte admin-token.
  ADMIN_ORDERS_LIMITS: "admin_orders_limits",
  // Task #1547 — Justerbar terskel for "for lite data" i signifikans-
  // beregningen for landingssider. Skjema: landingPageSignificanceSchema
  // (`server/services/landing-page-significance.ts`). Lagres som JSONB med
  // { globalMinViews, perFront: { [frontId]: number }, updatedAt, updatedBy }.
  // Klient (LandingsBygger) henter resolved verdi via
  // `GET /api/admin/landing-page-significance` slik at terskelen kan tunes
  // pr front (eller globalt) uten ny deploy.
  LANDING_PAGE_SIGNIFICANCE: "landing_page_significance",
  // Task #1445 — Estimert kostnad pr utsendt gavekort-påminnelse (Resend).
  // Brukes av `/api/admin/gift-cards/reminders/report` til å beregne
  // kostnad, inntekt-vunnet og ROI pr terskel slik at eier kan dropp
  // en terskel som taper penger. Skjema:
  //   { costPerEmailOre: number, updatedAt?: string, updatedBy?: string }
  // Default = ~Resend Pro-pris ($0.0004 ≈ 0.44 øre pr e-post).
  GIFT_CARD_REMINDER_ECONOMICS: "gift_card_reminder_economics",
  // Task #1541 — Retention-konfig for `campaign_page_segment_views_daily`.
  // En lett scheduler-jobb (`processLpDailyPrune` under
  // `server/scheduler/lp-daily-prune.ts`) sletter dag-rader eldre enn
  // `retentionDays` (default 365) hver natt. UI-en viser bare 30 dager,
  // så eldre rader er bare arkiv-data og kan trygt prunes for å hindre
  // ubegrenset vekst når mange varianter får trafikk fra alle segmenter.
  // Skjema: lpDailyRetentionSchema (`server/scheduler/lp-daily-prune.ts`).
  LP_DAILY_RETENTION: "lp_daily_retention",
  // Task #1422 — Retention-konfig for `storefront_product_events`. En lett
  // scheduler-jobb (`processStorefrontProductEventsPrune` under
  // `server/scheduler/storefront-product-events-prune.ts`) sletter rader
  // eldre enn `retentionDays` (default 365) hver natt. Tabellen får én rad
  // pr visning/handlekurv-event fra storefronten, og uten prune vil den
  // vokse ubegrenset og sakte ned trakt-spørringer.
  // Skjema: storefrontProductEventsRetentionSchema
  // (`server/scheduler/storefront-product-events-prune.ts`).
  STOREFRONT_PRODUCT_EVENTS_RETENTION: "storefront_product_events_retention",
  // Task #2211 — Retention-konfig for `ai_suggestion_latency_samples`.
  // En lett scheduler-jobb (`processAiSuggestionLatencyPrune` under
  // `server/scheduler/ai-suggestion-latency-prune.ts`) sletter samples
  // eldre enn `retentionDays` (default 30) hver natt. Tabellen får én rad
  // per AI-forslag-kall; uten prune vokser den ubegrenset og gjør
  // p50/p95-aggregering treg. Skjema: aiSuggestionLatencyRetentionSchema
  // (`server/scheduler/ai-suggestion-latency-prune.ts`).
  AI_SUGGESTION_LATENCY_RETENTION: "ai_suggestion_latency_retention",
  // Task #2267 — Retention-konfig for `storefront_legacy_forward_buckets`.
  // En lett scheduler-jobb (`processStorefrontLegacyForwardsPrune` under
  // `server/scheduler/storefront-legacy-forwards-prune.ts`) sletter rader
  // eldre enn `retentionDays` (default 30) hver natt. Tabellen får én rad
  // pr (kind, time-bøtte) for v1-endepunkter som fortsatt round-tripper
  // gjennom `callLegacy`. Skjema:
  //   { retentionDays: number, updatedAt?: iso, updatedBy?: string }
  // Konfigurerbar via env `STOREFRONT_LEGACY_FORWARDS_RETENTION_DAYS`
  // (range 7–365).
  STOREFRONT_LEGACY_FORWARDS_RETENTION: "storefront_legacy_forwards_retention",
  // Task #2280 — Retention-konfig for samlet aktivitetslogg.
  // En nattlig prune-jobb (`processActivityLogPrune` under
  // `server/scheduler/activity-log-prune.ts`) sletter rader i `audit_logs`
  // eldre enn `retentionDays` (default 365). Konfigurerbar via env
  // `ACTIVITY_LOG_RETENTION_DAYS` (range 30–1825). Skjema:
  //   { retentionDays: number, updatedAt?: iso, updatedBy?: string }
  ACTIVITY_LOG_RETENTION: "activity_log_retention",
  // Task #2361 — Retention-konfig for `cdp_model_accuracy_history`.
  // En lett scheduler-jobb (`processCdpAccuracyHistoryPrune` under
  // `server/scheduler/cdp-accuracy-history-prune.ts`) sletter rader
  // eldre enn `retentionDays` (default 365) hver natt. Tabellen får én
  // rad pr. (tenant, modell) hver gang nattlig CDP-modell-trening
  // kjører drift-evaluering; uten prune vokser den ubegrenset.
  // Konfigurerbar via env `CDP_ACCURACY_HISTORY_RETENTION_DAYS`
  // (range 30–730). Skjema:
  //   { retentionDays: number, updatedAt?: iso, updatedBy?: string }
  CDP_ACCURACY_HISTORY_RETENTION: "cdp_accuracy_history_retention",
  // Task #2980 (DB T-E) — Retention-konfig for `system_events`.
  // En nattlig prune-jobb (`processSystemEventsPrune` under
  // `server/scheduler/system-events-prune.ts`) sletter rader eldre enn
  // `retentionDays` (default 30) batchet i 10k rader pr. iterasjon.
  // Konfigurerbar via env `SYSTEM_EVENTS_RETENTION_DAYS` (range 7–365).
  // Skjema: { retentionDays: number, updatedAt?: iso, updatedBy?: string }
  SYSTEM_EVENTS_RETENTION: "system_events_retention",
  // Task #2980 (DB T-E) — Retention-konfig for `referral_tracking_events`.
  // Den raskest-voksende tracking-tabellen i MatrixCORE (én rad pr.
  // referral-link-klikk/-deling). En nattlig prune-jobb
  // (`processReferralTrackingEventsPrune` under
  // `server/scheduler/referral-tracking-events-prune.ts`) sletter rader
  // eldre enn `retentionDays` (default 90) batchet i 10k rader pr.
  // iterasjon. Konfigurerbar via env
  // `REFERRAL_TRACKING_EVENTS_RETENTION_DAYS` (range 30–730).
  REFERRAL_TRACKING_EVENTS_RETENTION: "referral_tracking_events_retention",
  // Task #3120 — Retention-konfig for `push_delivery_log` (Task #3107).
  // En nattlig prune-jobb (`processPushDeliveryLogPrune` under
  // `server/scheduler/push-delivery-log-prune.ts`) sletter rader eldre
  // enn `retentionDays` (default 30) batchet i 10k rader pr. iterasjon.
  // Konfigurerbar via env `PUSH_DELIVERY_LOG_RETENTION_DAYS` (range 7–365).
  // Skjema: { retentionDays: number, updatedAt?: iso, updatedBy?: string }
  PUSH_DELIVERY_LOG_RETENTION: "push_delivery_log_retention",
  // Task #2991 — Retention-konfig for `wc_inbound_events` og `payment_events`.
  // Nattlig prune-jobb (`processWcInboundEventsPrune` under
  // `server/scheduler/wc-inbound-events-prune.ts`) sletter rader eldre enn
  // `retentionDays` (default 30) fra begge tabellene, batchet 10k rader/iter.
  // Konfigurerbar via env `WC_INBOUND_EVENTS_RETENTION_DAYS` (range 7–365).
  // Skjema: { retentionDays: number, updatedAt?: iso, updatedBy?: string }
  WC_INBOUND_EVENTS_RETENTION: "wc_inbound_events_retention",
  // Task #3032 — Retention-konfig for `cdp_customer_activation_log`.
  // En nattlig prune-jobb (`processCdpCustomerActivationLogPrune` under
  // `server/scheduler/cdp-customer-activation-log-prune.ts`) sletter rader
  // eldre enn `retentionDays` (default 90) pr. natt. Tabellen får én rad
  // pr. event pr. destinasjon — på travle tenants millioner av rader/mnd.
  // Konfigurerbar via env `CDP_CUSTOMER_ACTIVATION_LOG_RETENTION_DAYS`
  // (range 30–730). Skjema:
  //   { retentionDays: number, updatedAt?: iso, updatedBy?: string }
  CDP_CUSTOMER_ACTIVATION_LOG_RETENTION: "cdp_customer_activation_log_retention",
  // Task #1983 — Vekter for kunde-health-score (RFM / churn / NPS / support).
  // Default 0.40/0.30/0.20/0.10. Skjema: customerHealthWeightsSchema
  // (`shared/schema/customer-extras.ts`). Leses av
  // `server/services/customer-health-service.ts`.
  CUSTOMER_HEALTH_WEIGHTS: "customer_health_weights",
  // Task #2010 — Konfig for hourly auto-rerute-jobben
  // (`processRerouteStaleWarehouseAssignments`). Skjema:
  // warehouseRerouteSettingsSchema (`server/services/warehouse-reroute-settings.ts`).
  // { enabled, batchSize, perFrontEnabled: { [frontId]: bool },
  //   lastRunAt, lastTriggerSource, lastResult: { evaluated, rerouted,
  //   unchanged, alerted, failed }, updatedAt, updatedBy }. Lar admin
  // skru av jobben for én front (Black Week, manuell håndtering) eller
  // heve batchgrensen midlertidig uten ny deploy.
  WAREHOUSE_REROUTE_SETTINGS: "warehouse_reroute_settings",
  // Task #2003 (RR-1) — Selvbetjent retur-policy. Konfig styrer
  // angrefrist (dager), reklamasjons-vindu, om bilde er obligatorisk
  // for reklamasjon, og fraud-terskel (≥ N returer på 90 dager flagger
  // saken for review). Skjema: returnPolicySchema i
  // `server/services/return-policy.ts`.
  RETURN_POLICY: "return_policy",
  // Task #1986 — Kunder K-4: konfig for prediktiv churn-alert
  // (`server/scheduler/customer-churn-alert.ts`). Skjema:
  // `customerChurnAlertConfigSchema` i `shared/schema/customer-extras.ts`.
  CUSTOMER_CHURN_ALERT_CONFIG: "customer_churn_alert_config",
  // Task #2015 (SS-5) — Konfig for nattlig autopilot-loop som forvandler
  // hot no-results-queries (volum > terskel siste 7 dg) til
  // `search_no_results_tasks`. Skjema:
  // `autopilotNoResultsSettingsSchema` i
  // `server/scheduler/autopilot-no-results.ts`.
  AUTOPILOT_NO_RESULTS_LOOP: "autopilot_no_results_loop",
  // Task #2081 — Konfig for nattlig overvåkning av søke-kilders
  // konvertering. Når kjøps-rate (orders/searches) for en kilde
  // (`trending`, `suggest`, `direct`, …) faller mer enn `dropPct`
  // mellom siste `windowDays` og forrige periode på samme lengde,
  // og volumet i ett av vinduene er ≥ `minSearches`, opprettes en
  // `inbox_signals`-rad (type=`search_source_conversion_drop`).
  // Skjema: `searchSourceDropAlertConfigSchema` i
  // `shared/schema/admin-modules.ts`.
  SEARCH_SOURCE_DROP_ALERT_CONFIG: "search_source_drop_alert_config",
  // Task #2198 — Admin-overstyring av baseline for inntekts-estimat per søkeord
  // i Keyword Tracker. Default er butikkens reelle siste-90-dagers
  // konverterings-rate (fra /api/analytics/conversion-rate) og snittordre
  // (fra /api/orders/stats). Når admin har satt override brukes den i stedet.
  // Skjema: keywordRevenueBaselineOverrideSchema (under).
  KEYWORD_REVENUE_BASELINE_OVERRIDE: "keyword_revenue_baseline_override",
  // Task #2365 — Polling-konfig for Mailchimp batch-statussjekk. Brukes som
  // global fallback når en CDP-destinasjon ikke selv har satt
  // `settings.polling`. Skjema: cdpMailchimpPollingSchema i
  // `shared/schema/cdp.ts` ({ initialDelayMs, maxDelayMs, timeoutMs }).
  // Lar drift heve timeout for store lister (50k+) uten ny deploy.
  CDP_MAILCHIMP_POLLING: "cdp_mailchimp_polling",
  // Task #3164 — E-postadresser som skal motta varsel når en kunde leverer
  // kansellerings-survey-svar. Lagres som JSONB-array med strenger.
  // Fallback: SUPPORT_EMAIL → ADMIN_EMAIL env-var hvis listen er tom.
  // Skjema: string[] (validert med Zod på PATCH-ruten).
  CANCELLATION_SURVEY_NOTIFY_RECIPIENTS: "cancellation_survey_notify_recipients",
} as const;

// Task #2198 — Admin-overstyring av baseline for inntekts-estimat per søkeord.
// Begge feltene er valgfrie: hvis kun ett er satt brukes overstyring for det
// feltet og den ekte analytics-verdien for det andre. `conversionRate` er
// desimaltall (0..1), `aovNok` er heltall kroner.
export const keywordRevenueBaselineOverrideSchema = z.object({
  conversionRate: z.number().min(0).max(1).nullable().optional(),
  aovNok: z.number().int().nonnegative().nullable().optional(),
  updatedAt: z.string().optional(),
  updatedBy: z.string().optional(),
});
export type KeywordRevenueBaselineOverride = z.infer<typeof keywordRevenueBaselineOverrideSchema>;

// Task #1445 — Skjema for GIFT_CARD_REMINDER_ECONOMICS-nøkkelen.
export const giftCardReminderEconomicsSchema = z.object({
  costPerEmailOre: z.number().nonnegative().default(0.44),
  updatedAt: z.string().optional(),
  updatedBy: z.string().optional(),
});
export type GiftCardReminderEconomics = z.infer<typeof giftCardReminderEconomicsSchema>;
export const DEFAULT_GIFT_CARD_REMINDER_ECONOMICS: GiftCardReminderEconomics = {
  costPerEmailOre: 0.44,
};

// Task #609 — JSONB-skjema for KAPTEIN_VOICE_OVERRIDE-nøkkelen. Brukes både
// av server (validering på PUT) og klient (typesikkert form-skjema).
export const kapteinVoiceOverrideSchema = z.object({
  rolePersona: z.string().max(2000).optional().default(""),
  brandVoice: z.string().max(2000).optional().default(""),
  additionalGuidelines: z.string().max(2000).optional().default(""),
});
export type KapteinVoiceOverride = z.infer<typeof kapteinVoiceOverrideSchema>;
export const EMPTY_KAPTEIN_VOICE_OVERRIDE: KapteinVoiceOverride = {
  rolePersona: "",
  brandVoice: "",
  additionalGuidelines: "",
};

// Task #575 — JSONB-skjema for STOREFRONT_DEPLOY_CONFIG-nøkkelen.
//
// `adminBaseUrl`   — hvilken admin storefront-prosessen skal prate med
//                    (f.eks. "https://admin.matrixcore.no"). Tom = ikke satt
//                    (storefront må falle tilbake til env eller feile).
// `frontSlug`      — hvilken front denne instansen serverer
//                    (sendes som X-Front-Slug fra SDK).
// `distDir`        — valgfri override av STOREFRONT_DIST_DIR.
// `restartPending` — true når noen har lagret ny verdi men ikke bekreftet
//                    at storefront-deploymenten er restartet ennå.
// `updatedAt/By`   — sist endret-stempel for revisjon (vises i UI-en).
// `lastRestartAt/By` — sist bekreftet-restart-stempel.
//
// Task #900 — Live-statussjekk-felter (health.*). En bakgrunnsjobb
// (`server/scheduler/storefront-health-check.ts`) pinger
// `STOREFRONT_PUBLIC_URL/healthz` med konfigurerbart intervall
// (`health.intervalMinutes`, default 5 min) og oppdaterer disse feltene.
// Når `health.consecutiveFailures` >= `health.failureThreshold`
// (default 3) opprettes et `storefront_down`-varsel i drift-innboksen
// (admin_notifications) og en rød pil i venstre rail. `health.lastAlertAt`
// brukes som dedup-markør slik at vi ikke spam-er nye varsler hver tikk.
//
// Task #909 — `escalationContacts` lar drift sette en mottakerliste som
// får SMS (Twilio) + e-post (Resend) når terskelen krysses og når storefronten
// kommer tilbake igjen, slik at utfall som skjer i helger/natt blir vekket
// noen om uten at en admin må være logget inn. Hver kontakt har valgfritt
// e-post OG/eller telefon — minst én må være satt for at raden skal brukes.
export const storefrontEscalationContactSchema = z.object({
  id: z.string().min(1),
  name: z.string().max(100).default(""),
  email: z.string().trim().max(200).default(""),
  phone: z.string().trim().max(30).default(""),
});
export type StorefrontEscalationContact = z.infer<typeof storefrontEscalationContactSchema>;

export const storefrontHealthConfigSchema = z.object({
  enabled: z.boolean().default(true),
  intervalMinutes: z.number().int().min(1).max(1440).default(5),
  failureThreshold: z.number().int().min(1).max(20).default(3),
  lastProbeAt: z.string().nullable().default(null),
  lastProbeOk: z.boolean().nullable().default(null),
  lastProbeStatus: z.number().int().nullable().default(null),
  lastProbeError: z.string().nullable().default(null),
  lastProbeUrl: z.string().nullable().default(null),
  lastSuccessAt: z.string().nullable().default(null),
  lastFailureAt: z.string().nullable().default(null),
  consecutiveFailures: z.number().int().min(0).default(0),
  lastAlertAt: z.string().nullable().default(null),
  escalationContacts: z.array(storefrontEscalationContactSchema).default([]),
});
export type StorefrontHealthConfig = z.infer<typeof storefrontHealthConfigSchema>;
export const EMPTY_STOREFRONT_HEALTH_CONFIG: StorefrontHealthConfig = {
  enabled: true,
  intervalMinutes: 5,
  failureThreshold: 3,
  lastProbeAt: null,
  lastProbeOk: null,
  lastProbeStatus: null,
  lastProbeError: null,
  lastProbeUrl: null,
  lastSuccessAt: null,
  lastFailureAt: null,
  consecutiveFailures: 0,
  lastAlertAt: null,
  escalationContacts: [],
};

export const storefrontDeployConfigSchema = z.object({
  adminBaseUrl: z.string().max(500).default(""),
  frontSlug: z.string().min(1).max(100).default("royal-tan"),
  distDir: z.string().max(500).default(""),
  restartPending: z.boolean().default(false),
  updatedAt: z.string().nullable().default(null),
  updatedBy: z.string().nullable().default(null),
  lastRestartAt: z.string().nullable().default(null),
  lastRestartBy: z.string().nullable().default(null),
  // Task #900 — Lever live-statussjekk inn i samme JSONB-blob slik at vi
  // unngår en ny migrasjon. `health` er optional på lese-siden for
  // bakoverkompatibilitet med eksisterende rader; loaders fyller med
  // defaults via `EMPTY_STOREFRONT_HEALTH_CONFIG`.
  health: storefrontHealthConfigSchema.optional().default(EMPTY_STOREFRONT_HEALTH_CONFIG),
});
export type StorefrontDeployConfig = z.infer<typeof storefrontDeployConfigSchema>;
export const EMPTY_STOREFRONT_DEPLOY_CONFIG: StorefrontDeployConfig = {
  adminBaseUrl: "",
  frontSlug: "royal-tan",
  distDir: "",
  restartPending: false,
  updatedAt: null,
  updatedBy: null,
  lastRestartAt: null,
  lastRestartBy: null,
  health: EMPTY_STOREFRONT_HEALTH_CONFIG,
};

// =====================================================================
// storefront_health_probes — Task #910.
//
// Hver kjøring av `processStorefrontHealthCheck` skriver én rad her,
// slik at drift kan se utfalls-historikk over tid (mønster: hver natt?
// akutt?). `health.lastProbe*`-feltene over viser bare siste tikk —
// denne tabellen gir tidslinjen og uptime-prosent.
//
// Trimming: scheduleren sletter rader eldre enn 30 dager etter hver
// skriv slik at tabellen ikke vokser ut av kontroll. Indeks på
// `probedAt DESC` så både list-spørringen og trimmingen er rask.
// =====================================================================
export const storefrontHealthProbes = pgTable("storefront_health_probes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  probedAt: timestamp("probed_at").defaultNow().notNull(),
  ok: boolean("ok").notNull(),
  status: integer("status"),
  error: text("error"),
  durationMs: integer("duration_ms"),
  url: text("url"),
}, (table) => [
  index("storefront_health_probes_probed_at_idx").on(table.probedAt),
]);

export const insertStorefrontHealthProbeSchema = createInsertSchema(storefrontHealthProbes).omit({
  id: true,
  probedAt: true,
});
export type InsertStorefrontHealthProbe = z.infer<typeof insertStorefrontHealthProbeSchema>;
export type StorefrontHealthProbe = typeof storefrontHealthProbes.$inferSelect;

export const PLATFORM_MODES = ["woo_only", "hybrid", "standalone"] as const;
export type PlatformMode = typeof PLATFORM_MODES[number];

// 10-stegs setup-wizard. ID-er er stabile kontrakter — `setupProgress`-jsonb
// indekseres på dem.
export const SETUP_STEPS = [
  { id: "company",   label: "Firma-default",        required: true },
  { id: "invoice",   label: "Faktura-default",      required: true },
  { id: "accounting",label: "Regnskaps-default",    required: false },
  { id: "email",     label: "E-post-avsender",      required: true },
  { id: "sms",       label: "SMS-avsender",         required: false },
  { id: "credit",    label: "Kreditt-regler",       required: false },
  { id: "fraud",     label: "Svindel-policy",       required: false },
  { id: "tracking",  label: "Tracking-IDer",        required: false },
  { id: "platform",  label: "Plattform-modus",      required: true },
  { id: "front",     label: "Første front",         required: true },
] as const;
export type SetupStepId = typeof SETUP_STEPS[number]["id"];

// =====================================================================
// fronts — kunde-vendte enheter (nettbutikk, landings-merker, partnere).
// =====================================================================
export const fronts = pgTable("fronts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  domain: text("domain"),
  // Subdomener / aliaser middleware kan matche mot host-headeren.
  hostAliases: text("host_aliases").array().default(sql`'{}'::text[]`),
  // Branding (overstyringer over default). Flate felt for de mest brukte;
  // fritt tilleggs-data i `brandingExtra`.
  primaryColor: text("primary_color"),
  logoUrl: text("logo_url"),
  brandingExtra: jsonb("branding_extra").default(sql`'{}'::jsonb`),
  // Kobling til firma-, tracking-, og e-postprofiler. Når null: arver default
  // fra system_settings. front-resolver merger.
  companyProfileId: varchar("company_profile_id"),
  trackingProfileId: varchar("tracking_profile_id"),
  emailSenderProfileId: varchar("email_sender_profile_id"),
  smsSenderProfileId: varchar("sms_sender_profile_id"),
  // Tilatte betalingsmetoder for denne fronten. Tom array = arver default.
  allowedPaymentMethods: text("allowed_payment_methods").array().default(sql`'{}'::text[]`),
  defaultCheckoutType: text("default_checkout_type").default("standard"),
  isDefault: boolean("is_default").default(false),
  isActive: boolean("is_active").default(true),
  // Task #2175 — Eksplisitt «catch-all»-merking for default-fronten.
  // Når en front er default uten eget `domain`/`hostAliases`, fungerer den
  // som fall-back for alle ikke-matchede host-headere. Det er trygt så
  // lenge det er bevisst valgt — feltet dokumenterer at admin har sett
  // og bekreftet det. Validering i POST/PATCH /api/admin/fronts krever
  // enten `domain`/`hostAliases` ELLER `isCatchAll=true` for default.
  isCatchAll: boolean("is_catch_all").default(false),
  // Task #483 — Front-provisjonering.
  // Eget admin-domene (admin.kunde.no) for hvit-merket admin.
  customAdminDomain: text("custom_admin_domain"),
  // SSL-status: "pending" | "verifying" | "active" | "failed".
  sslStatus: text("ssl_status").default("pending"),
  // Når sertifikatet utløper (Let's Encrypt = 90 dager).
  sslCertExpiresAt: timestamp("ssl_cert_expires_at"),
  // Steg-status fra setup-wizard. Form: { stepId: { done, skipped, completedAt, data? } }
  provisioningProgress: jsonb("provisioning_progress").default(sql`'{}'::jsonb`),
  // Hvit-merket admin-konfigurasjon: { adminLogoUrl, adminPrimaryColor, adminFaviconUrl, ... }
  whiteLabelConfig: jsonb("white_label_config").default(sql`'{}'::jsonb`),
  // Task #638 — Persistert kontrakt-status fra siste smoke-kjøring så
  // Temaer-flaten kan vise "sist sjekket"-tidspunkt og status uten å
  // re-kjøre smoke. Settes av POST /api/admin/temaer/contract-check.
  contractCheckedAt: timestamp("contract_checked_at"),
  contractStatus: text("contract_status"), // "ok" | "failed" | null
  contractDetail: text("contract_detail"),
  // Task #1024 — Per-front varslings-konfig (lavt-lager etc). JSONB slik at
  // nye varslingsknapper kan legges til uten ny migrasjon. Skjema:
  // `frontAlertSettingsSchema`. Default `{}` betyr "arv standard"
  // (daglig 06:00 Oslo, ingen treshold-overstyring).
  alertSettings: jsonb("alert_settings").default(sql`'{}'::jsonb`),
  // Task #753 — Vipps Checkout → Kustom-migrasjon (tvunget Q2-Q4 2026).
  // `checkoutProvider` styrer hvilken checkout-leverandør front bruker:
  //   "vipps_checkout" (legacy, default) | "kustom" (ny etter migrasjon).
  // Settes per front så vi kan migrere én front av gangen og rulle tilbake
  // ved feil uten kode-endring. NB: dette er KUN Vipps Checkout-laget —
  // Vipps ePayment / Recurring (server/services/payments/vipps-adapter.ts)
  // er uberørt og fortsetter via samme kode-sti.
  checkoutProvider: text("checkout_provider").default("vipps_checkout"),
  // Tidspunkt + provider for siste vellykkede checkout-transaksjon. Brukes
  // av admin-helsesjekken (`GET /api/admin/checkout-migration/health`) så
  // operatør ser at migrasjonen "lever" på en gitt front.
  checkoutLastSuccessAt: timestamp("checkout_last_success_at"),
  checkoutLastSuccessProvider: text("checkout_last_success_provider"),
  // Task #3033 — Single-pixel-modell: kunden installerer kun ett MatrixCORE-
  // script-tag og all event-utfanning skjer server-side via activation-relayet.
  //   "dual"        — klient-pixel + server-relay (dagens default, dobbelt-telling)
  //   "server_only" — kun MatrixCORE-pixel + server-relay (anbefalt)
  //   "legacy"      — kun klient-pixels (rollback / før migrering)
  // Per-front bryter slik at vi kan rulle ut én front av gangen.
  trackingMode: text("tracking_mode").default("dual"),
  // Task #2294 — Multi-tenant fundament. Front eies av en organization
  // (selskap). `primaryBrandId` peker på det visuelle hoved-brandet for
  // fronten (kan være null for konsern-/portfolio-sider). Sortimentet styres
  // separat via `front_brand_assortment`. Begge er NULL inntil multi-tenant
  // bootstrap har kjørt — backfill skjer i `ensureMultiTenantBootstrap()`.
  organizationId: varchar("organization_id"),
  primaryBrandId: varchar("primary_brand_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("fronts_slug_idx").on(table.slug),
  index("fronts_domain_idx").on(table.domain),
  index("fronts_active_idx").on(table.isActive),
  index("fronts_admin_domain_idx").on(table.customAdminDomain),
  index("fronts_organization_idx").on(table.organizationId),
  index("fronts_primary_brand_idx").on(table.primaryBrandId),
]);

// Task #483 — SSL-status enum (lese-side; kolonnen er en text-kolonne for
// fleksibilitet, men kode må bruke disse konstantene).
export const FRONT_SSL_STATUSES = ["pending", "verifying", "active", "failed"] as const;
export type FrontSslStatus = typeof FRONT_SSL_STATUSES[number];

// Task #3033 — Single-pixel-modus per front. Se kommentar på
// `fronts.trackingMode`. Brukes som union-type alle steder vi leser/
// skriver kolonnen — ingen string-literaler i kode.
export const FRONT_TRACKING_MODES = ["dual", "server_only", "legacy"] as const;
export type FrontTrackingMode = typeof FRONT_TRACKING_MODES[number];
export const FRONT_TRACKING_MODE_LABELS: Record<FrontTrackingMode, string> = {
  dual: "Dual (klient + server) — default",
  server_only: "Server-only (kun MatrixCORE-pixel)",
  legacy: "Legacy (kun klient-pixels)",
};

// Task #753 — Vipps Checkout → Kustom-migrasjon. Stabile koder for
// `fronts.checkoutProvider`. Lesere/skrivere bruker disse konstantene
// så feilstaving fanges av TS.
export const CHECKOUT_PROVIDERS = ["vipps_checkout", "kustom"] as const;
export type CheckoutProvider = typeof CHECKOUT_PROVIDERS[number];
export const CHECKOUT_PROVIDER_LABELS: Record<CheckoutProvider, string> = {
  vipps_checkout: "Vipps Checkout (legacy)",
  kustom: "Kustom Checkout",
};

// Task #483 — Provisjonerings-stegene. ID-er er stabile kontrakter —
// `provisioningProgress`-jsonb indekseres på dem.
export const FRONT_PROVISIONING_STEPS = [
  { id: "company",    label: "Firma",                required: true },
  { id: "domain",     label: "Domene",               required: false },
  { id: "design",     label: "Design",               required: false },
  { id: "payments",   label: "Betalinger",           required: false },
  { id: "mail",       label: "Mail / SMS",           required: false },
  { id: "accounting", label: "Kobling til regnskap", required: false },
] as const;
export type FrontProvisioningStepId = typeof FRONT_PROVISIONING_STEPS[number]["id"];

// Hvert steg lagrer { done, skipped, completedAt, data } i jsonb.
export interface FrontProvisioningStepEntry {
  done: boolean;
  skipped: boolean;
  completedAt?: string;
  data?: Record<string, unknown>;
}
export type FrontProvisioningProgress = Partial<Record<FrontProvisioningStepId, FrontProvisioningStepEntry>>;

// Task #710 — Per-tenant portal-shell-farger.
//
// Etter Task #703 hentes `--portal-accent` fra theme-API-et, men shell-
// fargene (`--portal-bg`, `--portal-card`, `--portal-card-deep`) var
// hardkodet i portal-bundlen. Disse feltene lar admin overstyre dem
// pr. front via `brandingExtra` uten ny build. Alle tre er valgfrie —
// hvis de ikke er satt bruker portalen sin default-mørke shell.
//
// Task #1032 — Utvider med tekst-/muted-/border-farger så lys-shell ikke
// blir lavkontrast (lys bakgrunn med default-hvit tekst). Alle tre nye
// felt er også valgfrie hex-strenger; portalen faller tilbake til
// default-mørk når de ikke er satt.
//
// Vi typer dem som hex (#RRGGBB) — admin-UI gjør validering før save,
// og portal-koden faller tilbake til default ved ugyldige verdier slik
// at en feilkonfigurasjon aldri tar ned portalen.
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Forventer hex-farge på formen #RRGGBB");

export const portalShellColorsSchema = z.object({
  portalBg:        hexColor.optional(),
  portalCard:      hexColor.optional(),
  portalCardDeep:  hexColor.optional(),
  portalText:      hexColor.optional(),
  portalTextMuted: hexColor.optional(),
  portalBorder:    hexColor.optional(),
});
export type PortalShellColors = z.infer<typeof portalShellColorsSchema>;

// Default-mørk (det som har vært hardkodet i portalen).
export const DEFAULT_PORTAL_SHELL_DARK: Required<PortalShellColors> = {
  portalBg:        "#0C0C0C",
  portalCard:      "#242424",
  portalCardDeep:  "#1A1A1A",
  portalText:      "#FFFFFF",
  portalTextMuted: "#A8A29E",
  portalBorder:    "#292524",
};

// Lys-preset som admin kan velge med ett klikk.
export const DEFAULT_PORTAL_SHELL_LIGHT: Required<PortalShellColors> = {
  portalBg:        "#F7F6F2",
  portalCard:      "#FFFFFF",
  portalCardDeep:  "#EFEDE7",
  portalText:      "#1F2937",
  portalTextMuted: "#64748B",
  portalBorder:    "#E5E7EB",
};

// Hvit-merket admin-config (alle felt valgfri).
export interface FrontWhiteLabelConfig {
  adminLogoUrl?: string | null;
  adminPrimaryColor?: string | null;
  adminFaviconUrl?: string | null;
  // Eventuell egen tagline som vises i admin-shell.
  adminTagline?: string | null;
}

// Task #1024 — Per-front lavt-lager-varslings-konfig.
//
// `frequency` styrer om varselet sendes hver Oslo-dato ("daily"), kun på
// `weeklyDay` (0=søn..6=lør, default 1=mandag) i Oslo, eller helt av.
// `osloHour` overstyrer 06-vinduet — tillater at f.eks. en partner får
// varsel kl. 09 lokal tid. `minThresholdOverride` brukes som golv:
// effektiv terskel pr SKU = MAX(per-sku-threshold, override). Dette
// betyr at en partner som setter "10" får varsel ved ≤10 selv om
// product_inventory har ≤5 — altså tidligere enn standard, slik
// brifet i Task #1024 ber om.
export const FRONT_ALERT_FREQUENCIES = ["daily", "weekly", "off"] as const;
export type FrontAlertFrequency = typeof FRONT_ALERT_FREQUENCIES[number];

// Task #1475 — `excludedSkus` lar admin ekskludere spesifikke SKU-er som
// bevisst kjøres tomme (kampanje-SKU, utgående variant) fra lavt-lager-
// varselet pr. front. Schedulerens `loadLowStockForFront` filtrerer
// disse SKU-ene ut av aggregatet før e-posten bygges, slik at en partner
// kan kjøre f.eks. en utfasings-SKU ned til 0 uten støy — uten å skru
// av varslene for hele fronten. Normaliseres til trim() + dedup.
export const frontLowStockAlertSchema = z.object({
  frequency: z.enum(FRONT_ALERT_FREQUENCIES).default("daily"),
  osloHour: z.number().int().min(0).max(23).default(6),
  weeklyDay: z.number().int().min(0).max(6).default(1),
  minThresholdOverride: z.number().int().min(0).max(10000).nullable().default(null),
  excludedSkus: z
    .array(z.string().trim().min(1).max(120))
    .max(500)
    .default([])
    .transform((skus) => Array.from(new Set(skus.map((s) => s.trim()).filter(Boolean)))),
});
export type FrontLowStockAlert = z.infer<typeof frontLowStockAlertSchema>;

// Task #2798 — Per-front WCAG-varslings-konfig.
//
// Default-policy (når feltet er null/manglende): varsel utløses ved score < 70
// ELLER kritiske avvik > 0, og sendes til alle eier-brukere (`front_users.role
// = "owner"`). Større fronter vil ofte heve terskelen eller dirigere varselet
// til et delt team-postkasse i stedet for personlige eier-adresser. Disse
// feltene lar front-eier styre begge deler uten kode-endring.
//
// `enabled = false` slår varselet helt av for fronten.
// `scoreThreshold` (0..100, default 70) — varsel utløses når score < terskel.
// `criticalAlwaysTriggers` — når true (default) utløser ≥1 kritisk avvik
//   varsel uansett score; admin kan slå det av hvis bare score teller.
// `extraRecipients` — ekstra e-poster (team@, support@, ...) som mottar
//   varselet i tillegg til front-eierne. Dedupert mot eier-listen.
// `replaceOwnerRecipients` — når true sendes varselet KUN til
//   `extraRecipients` (eier-listen droppes). Brukes når delt postkasse
//   skal eie WCAG-oppfølging.
export const frontWcagAlertSchema = z.object({
  enabled: z.boolean().default(true),
  scoreThreshold: z.number().int().min(0).max(100).default(70),
  criticalAlwaysTriggers: z.boolean().default(true),
  extraRecipients: z
    .array(z.string().trim().email().max(200))
    .max(20)
    .default([])
    .transform((emails) =>
      Array.from(new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))),
    ),
  replaceOwnerRecipients: z.boolean().default(false),
});
export type FrontWcagAlert = z.infer<typeof frontWcagAlertSchema>;

export const DEFAULT_FRONT_WCAG_ALERT: FrontWcagAlert = {
  enabled: true,
  scoreThreshold: 70,
  criticalAlwaysTriggers: true,
  extraRecipients: [],
  replaceOwnerRecipients: false,
};

export const frontAlertSettingsSchema = z.object({
  lowStock: frontLowStockAlertSchema.optional().default({
    frequency: "daily",
    osloHour: 6,
    weeklyDay: 1,
    minThresholdOverride: null,
    excludedSkus: [],
  }),
  wcag: frontWcagAlertSchema.optional().default({
    enabled: true,
    scoreThreshold: 70,
    criticalAlwaysTriggers: true,
    extraRecipients: [],
    replaceOwnerRecipients: false,
  }),
});
export type FrontAlertSettings = z.infer<typeof frontAlertSettingsSchema>;

export const DEFAULT_FRONT_LOW_STOCK_ALERT: FrontLowStockAlert = {
  frequency: "daily",
  osloHour: 6,
  weeklyDay: 1,
  minThresholdOverride: null,
  excludedSkus: [],
};

// Task #284 — Facade-spesifikk takkesides-konfig.
//
// Lagres i `fronts.brandingExtra.confirmationContent` (JSONB), slik at
// hver facade kan overstyre takkesidens ramme-innhold (hero-bilde, FAQ,
// kryss-salgs-produkter og frakt-/betalings-logoer) uten ny migrasjon
// eller ny build. Storefront-takkesiden bruker default-rammen sin når
// dette feltet ikke er satt — slik at Ditt Produkt-flyten er visuelt
// uendret inntil admin legger inn en konfig.
export const frontConfirmationFaqItemSchema = z.object({
  question: z.string().min(1).max(240),
  answer: z.string().min(1).max(2000),
});
export type FrontConfirmationFaqItem = z.infer<typeof frontConfirmationFaqItemSchema>;

export const frontConfirmationLogoSchema = z.object({
  url: z.string().min(1).max(2048),
  alt: z.string().max(160).default(""),
});
export type FrontConfirmationLogo = z.infer<typeof frontConfirmationLogoSchema>;

export const frontConfirmationCrossSellSchema = z.object({
  productSlug: z.string().min(1).max(160),
  name: z.string().min(1).max(200),
  imageUrl: z.string().min(1).max(2048).nullable().default(null),
  href: z.string().min(1).max(2048).nullable().default(null),
});
export type FrontConfirmationCrossSell = z.infer<typeof frontConfirmationCrossSellSchema>;

export const frontConfirmationContentSchema = z.object({
  hero: z
    .object({
      imageUrl: z.string().min(1).max(2048).nullable().default(null),
      title: z.string().max(200).nullable().default(null),
      subtitle: z.string().max(400).nullable().default(null),
    })
    .nullable()
    .default(null),
  faq: z.array(frontConfirmationFaqItemSchema).max(20).default([]),
  crossSell: z.array(frontConfirmationCrossSellSchema).max(12).default([]),
  paymentLogos: z.array(frontConfirmationLogoSchema).max(20).default([]),
  shippingLogos: z.array(frontConfirmationLogoSchema).max(20).default([]),
});
export type FrontConfirmationContent = z.infer<typeof frontConfirmationContentSchema>;

export const EMPTY_FRONT_CONFIRMATION_CONTENT: FrontConfirmationContent = {
  hero: null,
  faq: [],
  crossSell: [],
  paymentLogos: [],
  shippingLogos: [],
};

export function readFrontConfirmationContent(
  brandingExtra: unknown,
): FrontConfirmationContent | null {
  if (!brandingExtra || typeof brandingExtra !== "object") return null;
  const raw = (brandingExtra as Record<string, unknown>).confirmationContent;
  if (!raw) return null;
  const parsed = frontConfirmationContentSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export const insertFrontSchema = createInsertSchema(fronts).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertFront = z.infer<typeof insertFrontSchema>;
export type Front = typeof fronts.$inferSelect;

// =====================================================================
// company_profiles — firma-info (org.nr, navn, adresse, MVA-status).
// Brukes som default i faktura, vilkår, kvittering. Per-front overstyring.
// =====================================================================
export const companyProfiles = pgTable("company_profiles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  legalName: text("legal_name"),
  orgNumber: text("org_number"),
  vatNumber: text("vat_number"),
  vatRegistered: boolean("vat_registered").default(true),
  address: text("address"),
  postalCode: text("postal_code"),
  city: text("city"),
  country: text("country").default("NO"),
  phone: text("phone"),
  email: text("email"),
  bankAccount: text("bank_account"),
  iban: text("iban"),
  bic: text("bic"),
  isDefault: boolean("is_default").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertCompanyProfileSchema = createInsertSchema(companyProfiles).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertCompanyProfile = z.infer<typeof insertCompanyProfileSchema>;
export type CompanyProfile = typeof companyProfiles.$inferSelect;

// =====================================================================
// tracking_profiles — Meta/Google/TikTok pixel-IDs per front.
// =====================================================================
export const trackingProfiles = pgTable("tracking_profiles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  metaPixelId: text("meta_pixel_id"),
  metaAccessToken: text("meta_access_token"),
  metaTestEventCode: text("meta_test_event_code"),
  googleAdsId: text("google_ads_id"),
  googleAdsConversionLabel: text("google_ads_conversion_label"),
  ga4MeasurementId: text("ga4_measurement_id"),
  ga4ApiSecret: text("ga4_api_secret"),
  tiktokPixelId: text("tiktok_pixel_id"),
  tiktokAccessToken: text("tiktok_access_token"),
  gtmContainerId: text("gtm_container_id"),
  isDefault: boolean("is_default").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertTrackingProfileSchema = createInsertSchema(trackingProfiles).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertTrackingProfile = z.infer<typeof insertTrackingProfileSchema>;
export type TrackingProfile = typeof trackingProfiles.$inferSelect;

// =====================================================================
// email_sender_profiles — From-name/from-email/Resend-domene per front.
// =====================================================================
export const emailSenderProfiles = pgTable("email_sender_profiles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  fromName: text("from_name").notNull(),
  fromEmail: text("from_email").notNull(),
  replyToEmail: text("reply_to_email"),
  // Provider/connection-handle. T3 vil koble dette mot `Resend`/`Postmark`-
  // konnektorer. For nå bare en strengindikator.
  provider: text("provider").default("resend"),
  domainVerified: boolean("domain_verified").default(false),
  // Foot-tekst med firma-info som legges på hver e-post.
  footerText: text("footer_text"),
  isDefault: boolean("is_default").default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertEmailSenderProfileSchema = createInsertSchema(emailSenderProfiles).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertEmailSenderProfile = z.infer<typeof insertEmailSenderProfileSchema>;
export type EmailSenderProfile = typeof emailSenderProfiles.$inferSelect;

// =====================================================================
// terms_versions — versjonerte vilkår/personvern. consents peker på en
// versjon så vi alltid vet hvilke ord kunden faktisk godtok.
// =====================================================================
export const termsVersions = pgTable("terms_versions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // 'terms' | 'privacy' | 'marketing' | 'subscription_terms' | …
  kind: text("kind").notNull(),
  // Front-spesifikke vilkår. Null = global.
  frontId: varchar("front_id"),
  version: text("version").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  effectiveAt: timestamp("effective_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("terms_versions_kind_idx").on(table.kind),
  index("terms_versions_front_idx").on(table.frontId),
]);

export const insertTermsVersionSchema = createInsertSchema(termsVersions).omit({
  id: true,
  createdAt: true,
  effectiveAt: true,
});
export type InsertTermsVersion = z.infer<typeof insertTermsVersionSchema>;
export type TermsVersion = typeof termsVersions.$inferSelect;

// =====================================================================
// customer_consents — koble customerId/orderId til en termsVersion.
// frontId så samtykke-historikken er sporbar per front (kunde-tabellen
// får IKKE frontId — fraud-grafen krysser fronter, men samtykke er
// per-front kontrakt).
// =====================================================================
export const customerConsents = pgTable("customer_consents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  customerId: varchar("customer_id"),
  orderId: varchar("order_id"),
  frontId: varchar("front_id"),
  termsVersionId: varchar("terms_version_id"),
  kind: text("kind").notNull(),
  granted: boolean("granted").default(true),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("customer_consents_customer_idx").on(table.customerId),
  index("customer_consents_order_idx").on(table.orderId),
  index("customer_consents_front_idx").on(table.frontId),
  index("customer_consents_kind_idx").on(table.kind),
]);

export const insertCustomerConsentSchema = createInsertSchema(customerConsents).omit({
  id: true,
  createdAt: true,
});
export type InsertCustomerConsent = z.infer<typeof insertCustomerConsentSchema>;
export type CustomerConsent = typeof customerConsents.$inferSelect;

// =====================================================================
// payments — betalingsmetode-katalog (per front i tilatte-listen).
// Konkrete PSP-konnektorer kommer i T5/T8.
// =====================================================================
export const paymentMethods = pgTable("payment_methods", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  code: text("code").notNull().unique(),       // 'vipps', 'card', 'invoice', 'klarna', …
  label: text("label").notNull(),
  provider: text("provider"),                  // PSP/leverandør-navn
  config: jsonb("config").default(sql`'{}'::jsonb`),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertPaymentMethodSchema = createInsertSchema(paymentMethods).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertPaymentMethod = z.infer<typeof insertPaymentMethodSchema>;
export type PaymentMethod = typeof paymentMethods.$inferSelect;

// payment_events — betalings-livssyklus per ordre. Skriv-en-gang-logg.
export const paymentEvents = pgTable("payment_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id"),
  invoiceId: varchar("invoice_id"),
  frontId: varchar("front_id"),
  paymentMethodCode: text("payment_method_code"),
  // 'authorized' | 'captured' | 'refunded' | 'failed' | 'cancelled' | …
  eventType: text("event_type").notNull(),
  amount: integer("amount"),
  currency: text("currency").default("NOK"),
  reference: text("reference"),                 // PSP-referanse
  // Task #226: idempotency-nøkkel for webhook-events. Stripe `event.id`
  // (evt_…) lagres her med UNIQUE-constraint så samme event aldri
  // håndteres to ganger.
  providerEventId: text("provider_event_id"),
  paymentId: varchar("payment_id"),              // -> payments.id (T5+)
  rawPayload: jsonb("raw_payload"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("payment_events_order_idx").on(table.orderId),
  index("payment_events_invoice_idx").on(table.invoiceId),
  index("payment_events_front_idx").on(table.frontId),
  index("payment_events_type_idx").on(table.eventType),
  index("payment_events_payment_idx").on(table.paymentId),
  uniqueIndex("payment_events_provider_event_uq").on(table.providerEventId),
]);

export const insertPaymentEventSchema = createInsertSchema(paymentEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertPaymentEvent = z.infer<typeof insertPaymentEventSchema>;
export type PaymentEvent = typeof paymentEvents.$inferSelect;

// =====================================================================
// invoices — fakturaer. T2 fyller ut utstedelses-flyten; her bare
// tabellstrukturen så frontId og koblingene finnes.
// =====================================================================
export const invoices = pgTable("invoices", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  invoiceNumber: text("invoice_number").unique(),
  orderId: varchar("order_id"),
  customerId: varchar("customer_id"),
  frontId: varchar("front_id"),
  companyProfileId: varchar("company_profile_id"),
  status: text("status").default("draft"),     // draft|issued|paid|overdue|cancelled
  amount: integer("amount").notNull().default(0),
  vatAmount: integer("vat_amount").default(0),
  currency: text("currency").default("NOK"),
  dueAt: timestamp("due_at"),
  issuedAt: timestamp("issued_at"),
  paidAt: timestamp("paid_at"),
  pdfUrl: text("pdf_url"),
  ehfReference: text("ehf_reference"),
  notes: text("notes"),
  // Task #451 — salgsmotor / B2B / OSS.
  // Snapshot av land (ISO-2). Brukes i regnskaps-rapporter pr. land.
  countryCode: text("country_code").default("NO"),
  // Snapshot av MVA-sats brukt på fakturaen (i hele tall %). Null = blandet
  // (se invoice_extra.vat_breakdown for detaljer).
  vatRate: integer("vat_rate"),
  // Snapshot OSS/IOSS-skjema ('oss', 'ioss', null). Brukes for kvartalsvis
  // EU-rapportering (mva-melding for OSS/IOSS).
  ossScheme: text("oss_scheme"),
  // Org.nr-snapshot (B2B-fakturering). Vises på PDF.
  customerOrgNumber: text("customer_org_number"),
  // Snapshot av antall dager til forfall (14/30/60). Brukes av
  // inkasso-pipeline for korrekt påminnelses-skjema.
  dueDays: integer("due_days"),
  // 'b2c' (default) | 'b2b' — speilet fra customerType.
  customerType: text("customer_type").default("b2c"),
  // 'standard' | 'oss' | 'ioss' | 'reverse_charge' | 'exempt'
  vatTreatment: text("vat_treatment").default("standard"),
  // Manuell faktura (admin opprettet) eller fra ordre.
  kind: text("kind").default("standard"), // 'standard' | 'manual' | 'credit'
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("invoices_order_idx").on(table.orderId),
  index("invoices_customer_idx").on(table.customerId),
  index("invoices_front_idx").on(table.frontId),
  index("invoices_status_idx").on(table.status),
  index("invoices_due_idx").on(table.dueAt),
  index("invoices_country_idx").on(table.countryCode),
  index("invoices_oss_idx").on(table.ossScheme),
  index("invoices_orgnr_idx").on(table.customerOrgNumber),
  index("invoices_customer_type_idx").on(table.customerType),
]);

export const insertInvoiceSchema = createInsertSchema(invoices).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertInvoice = z.infer<typeof insertInvoiceSchema>;
export type Invoice = typeof invoices.$inferSelect;

// =====================================================================
// email_outbox — utgående e-post-kø. T3 fyller send-flyten; her bare
// tabellstrukturen så frontId og avsender-profil-ref finnes fra start.
// =====================================================================
export const emailOutbox = pgTable("email_outbox", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  emailSenderProfileId: varchar("email_sender_profile_id"),
  toEmail: text("to_email").notNull(),
  toName: text("to_name"),
  fromEmail: text("from_email"),
  fromName: text("from_name"),
  subject: text("subject").notNull(),
  bodyHtml: text("body_html"),
  bodyText: text("body_text"),
  // 'queued' | 'sending' | 'sent' | 'failed' | 'bounced'
  status: text("status").default("queued"),
  templateKey: text("template_key"),
  // T3: alias for templateKey som dispatcher-API bruker. Begge populeres
  // ved utsending så eldre lesere fortsatt finner template_key.
  kind: text("kind"),
  // T3: kobling tilbake til ordre/kunde — driver idempotens og Kunde-360.
  relatedOrderId: varchar("related_order_id"),
  relatedCustomerId: varchar("related_customer_id"),
  // T3: Resend-side message-id + webhook-statusfelt.
  messageId: text("message_id"),
  bouncedAt: timestamp("bounced_at"),
  complainedAt: timestamp("complained_at"),
  deliveredAt: timestamp("delivered_at"),
  // T3: vedlegg-IDer i customer_documents-tabellen.
  attachmentRefs: text("attachment_refs").array().default(sql`'{}'::text[]`),
  metadata: jsonb("metadata").default(sql`'{}'::jsonb`),
  attemptCount: integer("attempt_count").default(0),
  lastError: text("last_error"),
  scheduledFor: timestamp("scheduled_for").defaultNow(),
  sentAt: timestamp("sent_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("email_outbox_status_idx").on(table.status),
  index("email_outbox_front_idx").on(table.frontId),
  index("email_outbox_scheduled_idx").on(table.scheduledFor),
  index("email_outbox_to_idx").on(table.toEmail),
  index("email_outbox_message_idx").on(table.messageId),
  index("email_outbox_related_order_idx").on(table.relatedOrderId),
  // T3: idempotens — én ordre + ett kind = maks én rad. Brukes av
  // EmailDispatcher.send() til å forhindre dupliserte utsendinger.
  uniqueIndex("email_outbox_order_kind_uq")
    .on(table.relatedOrderId, table.kind)
    .where(sql`${table.relatedOrderId} IS NOT NULL AND ${table.kind} IS NOT NULL`),
]);

export const insertEmailOutboxSchema = createInsertSchema(emailOutbox).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  attemptCount: true,
  sentAt: true,
});
export type InsertEmailOutbox = z.infer<typeof insertEmailOutboxSchema>;
export type EmailOutbox = typeof emailOutbox.$inferSelect;

// =====================================================================
// front_users — Task #480: Per-front rolle-tilordning. Én rad = én
// (bruker, front)-tilgang med rolle. Superadmin (users.role === "superadmin")
// trenger ingen rad — har implisitt tilgang til alle fronter.
// Roller: "owner" (Eier), "editor" (Redaktør), "viewer" (Leser),
// "custom" (Tilpasset — fri-tekst i `customLabel`).
// =====================================================================
export const FRONT_USER_ROLES = ["owner", "editor", "viewer", "custom"] as const;
export type FrontUserRole = typeof FRONT_USER_ROLES[number];

export const frontUsers = pgTable("front_users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  frontId: varchar("front_id").notNull(),
  role: text("role").notNull().default("owner"),
  // Fri-tekst rolle-etikett når role === "custom" (vises i UI istedenfor
  // den faste rollen). Null for standard-roller.
  customLabel: text("custom_label"),
  grantedAt: timestamp("granted_at").defaultNow().notNull(),
  grantedBy: varchar("granted_by"),
}, (table) => [
  uniqueIndex("front_users_user_front_uq").on(table.userId, table.frontId),
  index("front_users_user_idx").on(table.userId),
  index("front_users_front_idx").on(table.frontId),
]);

export const insertFrontUserSchema = createInsertSchema(frontUsers).omit({
  id: true,
  grantedAt: true,
});
export type InsertFrontUser = z.infer<typeof insertFrontUserSchema>;
export type FrontUser = typeof frontUsers.$inferSelect;

// =====================================================================
// THEME- OG BLOKK-SYSTEM PER FRONT — Task #482
//
// `themes` lagrer gjenbrukbare tema-templater (built_in eller custom). Hver
// front kan velge ett aktivt tema og overstyre enkeltverdier per front via
// `front_theme_overrides`. Block-biblioteket er flyttet ut av React-koden
// til `block_definitions` så nye blokk-typer kan legges til uten release;
// admin kan lage egne `block_variants` med justerte standardverdier.
// =====================================================================

export const THEME_KINDS = ["built_in", "custom"] as const;
export type ThemeKind = typeof THEME_KINDS[number];

// Strukturert form av et tema. JSONB i DB, men typed for TS-konsumenter.
export interface ThemeDefinition {
  fonts: {
    heading: string;     // CSS font-family stack
    body: string;
    scale: number;       // 0.875 - 1.25, multiplier på base-font
  };
  colors: {
    primary: string;     // Hex
    secondary: string;
    accent: string;
    background: string;
    surface: string;
    text: string;
    muted: string;
    border: string;
  };
  radius: {
    sm: number;          // px
    md: number;
    lg: number;
  };
  shadows: {
    card: string;        // CSS box-shadow value
    button: string;
  };
  buttons: {
    style: "rounded" | "pill" | "square";
    weight: "regular" | "medium" | "bold";
  };
  hero: {
    style: "fullbleed" | "split" | "minimal" | "magazine";
    overlay: number;     // 0-100, % bg overlay opacity
  };
}

export const themes = pgTable("themes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  kind: text("kind").notNull().default("custom"),  // ThemeKind
  // Strukturert ThemeDefinition-objekt (se interface over).
  definition: jsonb("definition").notNull().default(sql`'{}'::jsonb`),
  previewImageUrl: text("preview_image_url"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("themes_kind_idx").on(table.kind),
  index("themes_slug_idx").on(table.slug),
]);

export const insertThemeSchema = createInsertSchema(themes).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertTheme = z.infer<typeof insertThemeSchema>;
export type Theme = typeof themes.$inferSelect;

// front_theme_overrides — kobling front ↔ tema + per-front overstyringer.
// `overrides` har samme form som ThemeDefinition men alle felt er valgfrie
// (deep-merge på frontend). `blockOverrides` er et map { blockKind →
// { defaultProps?, defaultStyling? } } så samme blokk kan se annerledes ut
// per front uten å lage en hel ny variant.
export const frontThemeOverrides = pgTable("front_theme_overrides", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  themeId: varchar("theme_id").notNull(),
  overrides: jsonb("overrides").notNull().default(sql`'{}'::jsonb`),
  blockOverrides: jsonb("block_overrides").notNull().default(sql`'{}'::jsonb`),
  customBlocks: jsonb("custom_blocks").notNull().default(sql`'{}'::jsonb`),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("front_theme_overrides_front_uq").on(table.frontId),
  index("front_theme_overrides_theme_idx").on(table.themeId),
]);

export const insertFrontThemeOverrideSchema = createInsertSchema(frontThemeOverrides).omit({
  id: true,
  updatedAt: true,
});
export type InsertFrontThemeOverride = z.infer<typeof insertFrontThemeOverrideSchema>;
export type FrontThemeOverride = typeof frontThemeOverrides.$inferSelect;

// block_definitions — katalog over blokk-typer. Tilsvarer Gutenberg sitt
// register_block_type. Hardkodet bibliotek i LandingsBygger er seedet
// herfra ved oppstart.
export interface BlockFieldSpec {
  key: string;
  label: string;
  type: "text" | "textarea" | "url" | "color" | "image" | "select" | "number" | "boolean";
  options?: string[];      // for "select"
  default?: unknown;
}

export interface BlockDefaultStyling {
  background?: string;
  textColor?: string;
  paddingY?: number;
  paddingX?: number;
  align?: "left" | "center" | "right";
}

export const blockDefinitions = pgTable("block_definitions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  // Stabil kind-nøkkel ("hero", "split", "carou", …). LandingsBygger og
  // resten av kodebasen refererer til denne — IKKE id.
  kind: text("kind").notNull(),
  version: integer("version").notNull().default(1),
  label: text("label").notNull(),
  icon: text("icon").notNull().default("◧"),
  description: text("description").notNull().default(""),
  // BlockFieldSpec[] — hvilke felter blokken eksponerer i editor-panelet.
  schema: jsonb("schema").notNull().default(sql`'[]'::jsonb`),
  // BlockDefaultStyling — default farge/padding/etc.
  defaultStyling: jsonb("default_styling").notNull().default(sql`'{}'::jsonb`),
  // Default-verdier for hver field-key (key → value).
  defaultProps: jsonb("default_props").notNull().default(sql`'{}'::jsonb`),
  // Core-blokker leveres med koden og kan ikke slettes (kun deaktiveres).
  isCore: boolean("is_core").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("block_definitions_kind_version_uq").on(table.kind, table.version),
  index("block_definitions_kind_idx").on(table.kind),
  index("block_definitions_active_idx").on(table.isActive),
]);

export const insertBlockDefinitionSchema = createInsertSchema(blockDefinitions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertBlockDefinition = z.infer<typeof insertBlockDefinitionSchema>;
export type BlockDefinition = typeof blockDefinitions.$inferSelect;

// block_variants — kopi av en eksisterende blokk-definisjon med justerte
// standardverdier. Vises i bygge-biblioteket sammen med base-blokken.
export const blockVariants = pgTable("block_variants", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  baseBlockId: varchar("base_block_id").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  // Partial<{ defaultProps, defaultStyling }>.
  overrides: jsonb("overrides").notNull().default(sql`'{}'::jsonb`),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  index("block_variants_base_idx").on(table.baseBlockId),
  index("block_variants_active_idx").on(table.isActive),
]);

export const insertBlockVariantSchema = createInsertSchema(blockVariants).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertBlockVariant = z.infer<typeof insertBlockVariantSchema>;
export type BlockVariant = typeof blockVariants.$inferSelect;

// =====================================================================
// FRONT_FEATURE_FLAGS — Task #487
//
// Per-front av/på-toggling av admin-funksjoner som er eksponert via
// storefront-kontrakten (`/api/storefront/v1/*`). Forskjellig fra
// `feature_flags`-tabellen i drift-konsollen som gjør gradvis utrulling
// med segment + rollout-prosent: dette er et enkelt "skru på/av per front"
// som kontrollerer hva en ny butikk-front faktisk får servert fra
// kjernen. Når et flagg er av, returnerer kontrakt-API-et 404 med
// `feature_disabled` i stedet for 500/200.
//
// `featureKey` er en av STOREFRONT_FEATURE_KEYS-konstantene. `isEnabled`
// med null-rad = arve default (alle features på som default).
// =====================================================================

export const STOREFRONT_FEATURE_KEYS = [
  "checkout",             // hele checkout-flyten (handlekurv → ordre)
  "subscriptions",        // abonnementer + auto-fornyelse
  "loyalty",              // poeng/rabatt-stiger
  "reviews",              // produktanmeldelser (les + skriv)
  "customer_portal",      // /min-side
  "partner_portal",       // /partner
  "self_service_refunds", // selvbetjent refusjon i portal
  "ai_recommendations",   // AI-anbefalinger på produkt-/kategori-sider
  "exit_intent_chat",     // exit-intent chat-bot på checkout
  "csat",                 // post-purchase CSAT-skjema
  "return_portal",        // selvbetjent retur (RMA) i portal
  "cookie_banner",        // CMP/cookie-banner-API
  "tracking_pixels",      // server-side tracking + pixel-relay
  "bundles",              // "Kjøpes ofte sammen" på produktside og kasse
  "exit_intent",          // exit-intent overlay/popup (rabatt eller AI)
  "segment_personalization", // segment-aware hero-varianter
  "quiz",                 // produktquiz med svar-persist mot kunde
  "try_on",               // AR-lett "se på meg"-overlay (Task #785)
  "bnpl_methods",         // BNPL: Klarna pay_later/pay_over_time + Vipps Senere (Task #822)
  "live_shopping",        // Live-shopping med ett-klikks-kjøp (Task #820)
  "replenishment_prediction", // Proaktive ~7-dagers-før-tomt varsler m/ ferdig handlekurv
  "quiz_conversion_funnel", // Quiz-konverterings-trakt: rabatt-kode + e-post (Task #824)
  "survey_builder",       // Undersøkelse-bygger med storefront-renderer
  "gift_card_balance_system", // Multi-front gavekort-saldo
  "survey_ai_assistant",  // AI-assistent + sentiment-evaluator i undersøkelse-byggeren (Task #843)
  "vita_pura_satisfaction_survey_2026", // Aktiverer Ditt Selskap kunde-tilfredshets-undersøkelse 2026 (Task #845)
  "invoice_verification", // Krev SMS-kode + nummer-oppslag før fakturakjøp slipper gjennom (Task #225 utvidelse)
  "min_side_gift_cards",  // Vis kundens gavekort med saldo + utløp på Min side (Task #945)
] as const;

export type StorefrontFeatureKey = typeof STOREFRONT_FEATURE_KEYS[number];

// Task #723 — Severity-merking på storefront-features.
//
// Drift trenger å skille kritiske utrullings-gap fra valgfrie. `required`
// = forretnings- eller juridisk kritisk (cookie_banner og tracking_pixels
// er compliance/lov-pålagt; subscriptions/customer_portal driver inntekts-
// flyt og selvbetjening). `recommended` = sterkt ønsket men ikke i veien
// for go-live (anmeldelser, retur-portal, BNPL). `optional` = nice-to-
// have eller eksperimenter (chat-bot, AI-overlays, undersøkelser).
//
// Stabile koder slik at både UI (rollout-gap-kort, FunksjonerPerFront-
// filteret) og evt. fremtidig API-eksponering kan referere samme verdier.
export const STOREFRONT_FEATURE_SEVERITIES = ["required", "recommended", "optional"] as const;
export type StorefrontFeatureSeverity = typeof STOREFRONT_FEATURE_SEVERITIES[number];

export interface StorefrontFeatureMeta {
  key: StorefrontFeatureKey;
  label: string;
  description: string;
  defaultEnabled: boolean;
  // Task #723 — kritisk vs valgfri-merking. Brukes av utrullings-gap-
  // kortet på MatrixCore-startsiden (sortering + farge) og av drawer-/
  // tabell-filteret i FunksjonerPerFront slik at drift kan jobbe ned
  // listen i prioritert rekkefølge.
  severity: StorefrontFeatureSeverity;
}

export const STOREFRONT_FEATURE_CATALOG: ReadonlyArray<StorefrontFeatureMeta> = [
  { key: "checkout",              label: "Kasse",               description: "Aktiverer hele checkout-flyten (handlekurv → ordre). Slå av kun ved katalog-/showroom-fronter uten salg.", defaultEnabled: true,  severity: "required" },
  { key: "subscriptions",         label: "Abonnementer",        description: "Aktiverer abonnement-API: opprette, fornye, pause og avslutte.", defaultEnabled: true,  severity: "required" },
  { key: "loyalty",               label: "Lojalitet",           description: "Poeng, ranger og lojalitets-belønninger.",                       defaultEnabled: false, severity: "optional" },
  { key: "reviews",               label: "Anmeldelser",         description: "Lesing og innsending av produktanmeldelser.",                   defaultEnabled: true,  severity: "recommended" },
  { key: "customer_portal",       label: "Kunde-portal",        description: "/min-side selvbetjening (ordrer, faktura, abonnement).",        defaultEnabled: true,  severity: "required" },
  { key: "partner_portal",        label: "Partner-portal",      description: "Affiliate-/partner-dashbord.",                                  defaultEnabled: false, severity: "optional" },
  { key: "self_service_refunds",  label: "Selvbetjent refusjon",description: "La kunder be om refusjon direkte i portalen.",                  defaultEnabled: false, severity: "recommended" },
  { key: "ai_recommendations",    label: "AI-anbefalinger",     description: "Personaliserte produkt-/innholds-anbefalinger.",                defaultEnabled: false, severity: "optional" },
  { key: "exit_intent_chat",      label: "Exit-intent chat",    description: "Chat-bot som tilbyr hjelp før kunden forlater siden.",          defaultEnabled: false, severity: "optional" },
  { key: "csat",                  label: "CSAT-skjema",         description: "Post-purchase tilfredshets-undersøkelse.",                       defaultEnabled: false, severity: "optional" },
  { key: "return_portal",         label: "Retur-portal",        description: "Selvbetjent RMA / retur-flyt.",                                  defaultEnabled: false, severity: "recommended" },
  { key: "cookie_banner",         label: "Cookie-banner",       description: "CMP-konfigurasjon og samtykke-API.",                            defaultEnabled: true,  severity: "required" },
  { key: "tracking_pixels",       label: "Tracking-pikseler",    description: "Server-side tracking og pixel-relay (Meta CAPI, GA4 osv.).",    defaultEnabled: true,  severity: "required" },
  { key: "bundles",               label: "Bundles",             description: "«Kjøpes ofte sammen»-blokk på produktside og krysssalg i kassen.", defaultEnabled: true, severity: "recommended" },
  { key: "exit_intent",           label: "Exit-intent-tilbud",  description: "Popup ved utgang (mouse-leave / scroll-up / tilbake-knapp) med rabatt eller AI-handler.", defaultEnabled: false, severity: "optional" },
  { key: "segment_personalization", label: "Segment-personalisering", description: "Hero-varianter per segment (anonym / returnerende / abonnent).", defaultEnabled: false, severity: "optional" },
  { key: "quiz",                  label: "Produktquiz",          description: "Quiz-flyt med 3-7 steg som lagrer svar mot kunden.",            defaultEnabled: false, severity: "optional" },
  { key: "try_on",                label: "AR-lett «Se på meg»",  description: "Generativ før-/etter-overlay for fargevalg på Ditt Produkt-produkter.", defaultEnabled: false, severity: "optional" },
  { key: "bnpl_methods",          label: "Delbetaling og senere", description: "Klarna pay_later/pay_over_time og Vipps Senere som betalingsvalg i kassen.", defaultEnabled: false, severity: "recommended" },
  { key: "live_shopping",         label: "Live-shopping",        description: "Live-sendinger med produktoverlay og ett-klikks-kjøp via Vipps/Apple Pay. Krever minst én Vipps- eller Apple Pay-konfigurert PSP.", defaultEnabled: false, severity: "optional" },
  { key: "replenishment_prediction", label: "Tomt-snart-prognose",  description: "Proaktive ~7-dagers-før-tomt varsler (e-post/SMS) med ferdig handlekurv-lenke.", defaultEnabled: false, severity: "optional" },
  { key: "quiz_conversion_funnel", label: "Quiz-konverterings-trakt", description: "Auto-genererer one-shot-rabatt-kode og e-post når quiz-svar gir treff på regel med rabatt-konfig.", defaultEnabled: false, severity: "optional" },
  // Visuell undersøkelse-bygger med storefront-renderer.
  { key: "survey_builder", label: "Undersøkelser", description: "Bygg undersøkelser i node-graf, send signerte engangs-lenker og samle inn svar i storefronten.", defaultEnabled: false, severity: "optional" },
  { key: "gift_card_balance_system", label: "Gavekort-saldo (multi-front)", description: "Saldo-baserte gavekort som kan brukes på tvers av virena.no, vitapura.com og jerngryter.no.", defaultEnabled: false, severity: "optional" },
  // Task #843 — AI-assistent + sentiment-evaluator i undersøkelse-byggeren.
  // Av som default; krever survey_builder for å være meningsfull.
  { key: "survey_ai_assistant", label: "Undersøkelser: AI-assistent", description: "Foreslå spørsmål, generer hele flyter og analyser sentiment i fritekst-svar via AI.", defaultEnabled: false, severity: "optional" },
  // Task #845 — Ditt Selskap tilfredshets-undersøkelse 2026.
  { key: "vita_pura_satisfaction_survey_2026", label: "Ditt Selskap tilfredshets-undersøkelse 2026", description: "Aktiverer den publiserte Ditt Selskap kunde-tilfredshets-undersøkelsen og 30-dagers post-purchase-trigger.", defaultEnabled: false, severity: "optional" },
  // Krev SMS-kode + nummer-oppslag på fakturakjøp for å hindre svindel.
  // Når på: 2-stegs checkout — kunden taster tlf, vi gjør parallell oppslag
  // (1881/Bring/Twilio Lookup) og sender SMS-kode. Side 2 forhåndsutfylles
  // og kunden må taste koden for å fullføre. Brukes til å stoppe ID-tyveri
  // og falske bestillinger der noen oppgir andres navn/adresse.
  { key: "invoice_verification", label: "Faktura-verifisering (SMS + oppslag)", description: "2-stegs faktura-checkout: SMS-kode + automatisk nummer-oppslag (navn/adresse forhåndsfylles). Anbefalt på alle fronter som tilbyr fakturakjøp.", defaultEnabled: false, severity: "recommended" },
  // Task #945 — «Mine gavekort»-seksjon på /min-side. Viser kundens
  // aktive gavekort (maskert kode, saldo, utløpsdato) med «Utløper
  // snart»-merke for kort som utløper innen 30/7 dager. Eier kan slå
  // seksjonen av per front (f.eks. fronter som ikke selger gavekort).
  { key: "min_side_gift_cards", label: "Mine gavekort på Min side", description: "Vis kundens aktive gavekort med saldo, maskert kode og utløpsdato på /min-side. Kort som utløper innen 30 dager får et «Utløper snart»-merke.", defaultEnabled: true, severity: "optional" },
];

export const frontFeatureFlags = pgTable("front_feature_flags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  featureKey: text("feature_key").notNull(),
  isEnabled: boolean("is_enabled").notNull().default(true),
  // Task #537 — Valgfri butikk-spesifikk melding som vises på fronten når
  // featuren er av, i stedet for default-banneret. Null = vis default-tekst.
  disabledMessage: text("disabled_message"),
  // Task #574 — Valgfri butikk-spesifikk under-tekst som vises som en
  // forklaring under hovedteksten i av-banneret (f.eks. "Vi prioriterer
  // dette i Q3"). Null = vis default-fallback ("Butikken har slått av
  // denne funksjonen.").
  disabledDescription: text("disabled_description"),
  // Hvem skrudde det av/på sist (admin-bruker-id). Null ved system-default.
  updatedBy: varchar("updated_by"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("front_feature_flags_front_key_uq").on(table.frontId, table.featureKey),
  index("front_feature_flags_front_idx").on(table.frontId),
  index("front_feature_flags_key_idx").on(table.featureKey),
]);

export const insertFrontFeatureFlagSchema = createInsertSchema(frontFeatureFlags).omit({
  id: true,
  updatedAt: true,
});
export type InsertFrontFeatureFlag = z.infer<typeof insertFrontFeatureFlagSchema>;
export type FrontFeatureFlag = typeof frontFeatureFlags.$inferSelect;

// =====================================================================
// Task #708 — Audit-strøm for feature-flag-toggles.
//
// `front_feature_flags` lagrer bare siste-status (`updatedBy`/`updatedAt`),
// så historikken går tapt. `front_feature_flag_events` skriver én rad per
// endring slik at admin kan svare på «hvem skrudde av lojalitet i forrige
// uke?». Aktiver-veiviseren leser de siste 5 radene per front fra denne
// tabellen og viser dem i et utvidbart panel.
//
// fromValue / toValue er tristate-tekst:
//   - "on"      → eksplisitt overstyring til på
//   - "off"     → eksplisitt overstyring til av
//   - "default" → ingen rad (fronten arver katalog-defaulten)
// =====================================================================
export const FRONT_FEATURE_EVENT_VALUES = ["on", "off", "default"] as const;
export type FrontFeatureEventValue = typeof FRONT_FEATURE_EVENT_VALUES[number];

export const frontFeatureFlagEvents = pgTable("front_feature_flag_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id").notNull(),
  featureKey: text("feature_key").notNull(),
  fromValue: text("from_value").notNull(),
  toValue: text("to_value").notNull(),
  // Snapshot av butikk-spesifikk melding etter endringen (Task #537). Null
  // = bruker default-banner. Tas vare på i loggen så admin kan se hva som
  // sto der den dagen.
  disabledMessage: text("disabled_message"),
  // Task #574 — Snapshot av butikk-spesifikk under-tekst etter endringen.
  // Null = bruker default-fallback. Lagres ved siden av disabledMessage så
  // hele av-banneret kan rekonstrueres fra audit-loggen.
  disabledDescription: text("disabled_description"),
  // Hvem trykket. Null = systemet (seed, CLI, migrasjon).
  actorId: varchar("actor_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("front_feature_flag_events_front_idx").on(table.frontId),
  index("front_feature_flag_events_front_key_idx").on(table.frontId, table.featureKey),
  index("front_feature_flag_events_created_idx").on(table.createdAt),
]);

export const insertFrontFeatureFlagEventSchema = createInsertSchema(frontFeatureFlagEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertFrontFeatureFlagEvent = z.infer<typeof insertFrontFeatureFlagEventSchema>;
export type FrontFeatureFlagEvent = typeof frontFeatureFlagEvents.$inferSelect;

// =====================================================================
// Konverterings-konfig per front (exit-intent, segment-hero).
//
// `front_conversion_config` lagrer JSON-payload per (frontId, configKey).
// frontId = NULL gir global default som arves av alle fronter som ikke
// har egen rad. configKey er en av "exit_intent" | "segment_hero".
// payload er fritt strukturert — kontrakt-typene i
// `shared/contracts/storefront-v1.ts` definerer den faktiske formen.
// =====================================================================
export const FRONT_CONVERSION_CONFIG_KEYS = ["exit_intent", "segment_hero", "quiz"] as const;
export type FrontConversionConfigKey = typeof FRONT_CONVERSION_CONFIG_KEYS[number];

export const frontConversionConfig = pgTable("front_conversion_config", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  frontId: varchar("front_id"),
  configKey: text("config_key").notNull(),
  payload: jsonb("payload").notNull(),
  updatedBy: varchar("updated_by"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("front_conversion_config_uq").on(table.frontId, table.configKey),
  index("front_conversion_config_front_idx").on(table.frontId),
  index("front_conversion_config_key_idx").on(table.configKey),
]);

export const insertFrontConversionConfigSchema = createInsertSchema(frontConversionConfig).omit({
  id: true,
  updatedAt: true,
});
export type InsertFrontConversionConfig = z.infer<typeof insertFrontConversionConfigSchema>;
export type FrontConversionConfig = typeof frontConversionConfig.$inferSelect;
