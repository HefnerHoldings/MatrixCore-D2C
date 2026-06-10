import { storage } from "../storage";
import { logger } from "../logger";
import { processAutoPipeline, processContentPlanAutoGeneration, recoverStuckItems } from "./content-pipeline";
import { processContentRefresh, processPerformanceMemory, processSchedule, processScheduledPublishing } from "./content-generation";
import { processRankTracking, processAutoTuning, processGSCSync, processAiCitationCheck, processCannibalizationAnalysis, processGA4Sync, processGscPageMetricsSync, processGa4ChannelMetricsSync, processResendBackupPull } from "./analytics-jobs";
import { processAdSync, processWeeklyAdOptimization, processMarketingAiScheduledJobs, processAdmarketSync, processPortalAlerts, processAdDataReminders, processBudgetPacingAlerts } from "./marketing-jobs";
import { processAbandonedCartsJob, processDropoutAnalysis, processAutomatedAudienceSync, processCustomerMatchJobPolling, processHypothesisLoopClosing, processModelRetraining, processConversionRetry, processReviewRequests, processInventorySync, processExpiredCheckouts, processTryOnCleanup, processWooOutboundSync } from "./ecommerce-jobs";
import { processScheduledRuns } from "./scheduled-runs";

export { processAutoPipeline } from "./content-pipeline";
export { processRankTracking, processAutoTuning, processGSCSync, processAiCitationCheck, processCannibalizationAnalysis, processGA4Sync, processGscPageMetricsSync, processGa4ChannelMetricsSync } from "./analytics-jobs";
export { processAdSync, processAdmarketSync } from "./marketing-jobs";
export { processContentRefresh, processPerformanceMemory, runScheduleNow } from "./content-generation";

let lastKeywordSync = 0;
let lastExperimentCheck = 0;

async function processExperimentCheck(): Promise<void> {
  try {
    const now = Date.now();
    const ONE_HOUR = 60 * 60 * 1000;
    if (now - lastExperimentCheck < ONE_HOUR) return;
    lastExperimentCheck = now;

    const { checkExpiredExperiments } = await import("../routes/content-experiments");
    await checkExpiredExperiments();
  } catch (error: unknown) {
    logger.error("Experiments", "Check error", { error: String(error) });
  }
}

async function processTrackedKeywordSync(): Promise<void> {
  try {
    const now = Date.now();
    const ONE_DAY = 24 * 60 * 60 * 1000;
    if (now - lastKeywordSync < ONE_DAY) return;

    const { syncTrackedKeywords } = await import("../routes/seo-tools");
    const result = await syncTrackedKeywords();
    lastKeywordSync = now;
    logger.info("TrackedKeywords", `Sync: ${result.collected} nye, ${result.updated} oppdatert${result.errors.length > 0 ? `, ${result.errors.length} feil` : ""}`);
  } catch (error: unknown) {
    logger.error("TrackedKeywords", "Sync error", { error: String(error) });
  }
}

interface WatcherJobRow { failed: number; stuck: number }
interface WatcherPipelineRow { last_activity: Date | null }
interface WatcherFraudRow { new_fraud: number }
interface WatcherAdSyncRow { platform: string; consecutive_errors: number; sync_error: string | null }

async function runOrbProactiveWatcher(): Promise<void> {
  try {
    const { db } = await import("../db");
    const { sql } = await import("drizzle-orm");
    const { createOrbNotification, ensureOrbTables } = await import("../orb-memory");
    await ensureOrbTables();

    let jobStats: WatcherJobRow = { failed: 0, stuck: 0 };
    try {
      const [row] = (await db.execute(sql`
        SELECT
          COUNT(*) FILTER (WHERE status = 'failed')::int as failed,
          COUNT(*) FILTER (WHERE status = 'processing' AND updated_at < NOW() - INTERVAL '2 hours')::int as stuck
        FROM job_queue
      `)).rows as unknown as WatcherJobRow[];
      if (row) jobStats = row;
    } catch (e: unknown) { logger.warn("Scheduler", "Optional operation failed", { error: String(e) }); }

    if ((jobStats.failed || 0) > 5) {
      const existing = (await db.execute(sql`
        SELECT id FROM orb_notifications WHERE type = 'job_failures' AND read = false AND created_at > NOW() - INTERVAL '1 hour'
      `)).rows;
      if (!existing.length) {
        await createOrbNotification("job_failures", "Mange mislykkede jobber", `${jobStats.failed} jobber har feilet i jobbkøen`, "error");
      }
    }

    if ((jobStats.stuck || 0) > 0) {
      const existing = (await db.execute(sql`
        SELECT id FROM orb_notifications WHERE type = 'stuck_jobs' AND read = false AND created_at > NOW() - INTERVAL '1 hour'
      `)).rows;
      if (!existing.length) {
        await createOrbNotification("stuck_jobs", "Stranded jobber oppdaget", `${jobStats.stuck} jobb(er) har vært under prosessering i over 2 timer`, "warning");
      }
    }

    let pipelineRow: WatcherPipelineRow | null = null;
    try {
      const [row] = (await db.execute(sql`
        SELECT MAX(updated_at) as last_activity
        FROM content_plan_items
        WHERE status IN ('completed', 'published', 'generating', 'approved')
      `)).rows as unknown as WatcherPipelineRow[];
      if (row) pipelineRow = row;
    } catch (e: unknown) { logger.warn("Scheduler", "Optional operation failed", { error: String(e) }); }

    if (pipelineRow?.last_activity) {
      const hoursSince = Math.round((Date.now() - new Date(pipelineRow.last_activity).getTime()) / 3600000);
      if (hoursSince > 12) {
        const existing = (await db.execute(sql`
          SELECT id FROM orb_notifications WHERE type = 'pipeline_stall' AND read = false AND created_at > NOW() - INTERVAL '4 hours'
        `)).rows;
        if (!existing.length) {
          await createOrbNotification("pipeline_stall", "Innholdspipeline stoppet", `Pipeline har vært inaktiv i ${hoursSince} timer — siste aktivitet: ${new Date(pipelineRow.last_activity).toLocaleString("nb-NO")}`, "warning");
          try {
            const { createAdminNotification } = await import("../notifications");
            await createAdminNotification(
              'pipeline_stop',
              'Innholdspipeline stoppet',
              `Pipeline har vært inaktiv i ${hoursSince} timer.`,
              '/admin/autopilot',
            );
          } catch (err: unknown) {
            logger.error("Scheduler", "Failed to create pipeline_stop notification", { error: String(err) });
          }
        }
      }
    }

    let fraudRow: WatcherFraudRow = { new_fraud: 0 };
    try {
      const [row] = (await db.execute(sql`
        SELECT COUNT(*)::int as new_fraud
        FROM orders
        WHERE fraud_score > 60
          AND created_at > NOW() - INTERVAL '1 hour'
      `)).rows as unknown as WatcherFraudRow[];
      if (row) fraudRow = row;
    } catch (e: unknown) { logger.warn("Scheduler", "Optional operation failed", { error: String(e) }); }

    if ((fraudRow.new_fraud || 0) >= 3) {
      const existing = (await db.execute(sql`
        SELECT id FROM orb_notifications WHERE type = 'fraud_spike' AND read = false AND created_at > NOW() - INTERVAL '2 hours'
      `)).rows;
      if (!existing.length) {
        await createOrbNotification("fraud_spike", "Svindelspike oppdaget", `${fraudRow.new_fraud} nye ordrer med høy svindelrisiko siste time`, "error");
      }
    }

    let adSyncFailures: WatcherAdSyncRow[] = [];
    try {
      adSyncFailures = (await db.execute(sql`
        SELECT platform, consecutive_errors, sync_error
        FROM ad_platform_connections
        WHERE consecutive_errors >= 3
          AND status != 'disabled'
      `)).rows as unknown as WatcherAdSyncRow[];
    } catch (e: unknown) { logger.warn("Scheduler", "Optional operation failed", { error: String(e) }); }

    for (const conn of adSyncFailures) {
      const notifType = `ad_sync_failure_${conn.platform}`;
      const existing = (await db.execute(sql`
        SELECT id FROM orb_notifications WHERE type = ${notifType} AND read = false AND created_at > NOW() - INTERVAL '4 hours'
      `)).rows;
      if (!existing.length) {
        await createOrbNotification(
          notifType,
          `Ad-synk feilet: ${conn.platform}`,
          `${conn.consecutive_errors} påfølgende feil for ${conn.platform}-tilkobling. Siste feil: ${conn.sync_error || "ukjent"}`,
          "error"
        );
      }
    }
  } catch (error: unknown) {
    logger.error("OrbWatcher", "Error", { error: String(error) });
  }
}

async function runQuickTasks(): Promise<void> {
  try {
    const { recordRunSuccess, recordRunError } = await import("./run-status");
    try {
      const publishedCount = await storage.publishScheduledArticles();
      if (publishedCount > 0) {
        logger.info("Scheduler", `Published ${publishedCount} scheduled article(s)`);
      }
      recordRunSuccess("auto_publish", `Publiserte ${publishedCount} planlagte artikler.`);
    } catch (e) {
      recordRunError("auto_publish", String(e));
      throw e;
    }

    try {
      const unpublishedCount = await storage.unpublishScheduledArticles();
      if (unpublishedCount > 0) {
        logger.info("Scheduler", `Unpublished ${unpublishedCount} article(s)`);
      }
      recordRunSuccess("auto_unpublish", `Avpubliserte ${unpublishedCount} artikler.`);
    } catch (e) {
      recordRunError("auto_unpublish", String(e));
      throw e;
    }

    const { processSubscriptionRenewals } = await import("./subscription-renewals");
    const { processBehavioralSessionAggregation } = await import("./behavior-jobs");
    const { processSourceHealthChecks } = await import("../jobs/source-health-check");
    const { processDriftskoAlerts } = await import("../services/notifications/driftsko-alerts");
    const { processSslIssuanceQueue } = await import("../services/ssl-issuance-worker");
    // Task #636 — runtime-motorer for SmsFlows / InnholdsAutomatikk /
    // RapportBygger / AutomatiseringsBygger. Disse plukker opp config-
    // radene fra admin-modulene og loggfører hver kjøring i automation_runs.
    const { processSmsFlowsJob } = await import("./sms-flows-runner");
    const { processContentPipelinesJob } = await import("./content-pipelines-runner");
    // Task #1138 — Auto-fyll AI-kø fra SEO-radar og cluster-gap.
    const { processContentAutoFillJob } = await import("./content-autofill-runner");
    const { processReportDefinitionsJob } = await import("./report-definitions-runner");
    const { processAutomationFlowsJob, processPendingAutomationStepsJob } = await import("./automation-flows-runner");
    // Task #784 — Smart inbox-AI signal-generator. Kjøres maks hvert
    // 15. min via en intern guard slik at vi ikke spammer (runQuickTasks
    // ticker hvert 5. min).
    const { runInboxSignalsTick } = await import("./inbox-signals-tick");
    // Task #824 — Quiz-konverterings-trakt: 2-timers påminnelse-jobb.
    // Idempotent via `reminder_sent_at`; plukker maks 50 om gangen.
    const { processQuizOfferReminders } = await import("../services/quiz-funnel");
    // Task #2298 — Booking-reminders + auto-cancel + no-show-deteksjon.
    const { processBookingTick } = await import("./booking-jobs");
    // Task #2799 — Periodisk pull (default hver 10. min) av ansattes
    // eksterne kalendere så de ikke trenger trykke "Synkroniser nå".
    // Har egen intern guard, så å kalle hver quick-tikk er trygt.
    const { processBookingCalendarPull } = await import("./booking-calendar-pull");
    // Daglig invitasjons-dispatcher for undersøkelser.
    const { processSurveyInvitationDispatch } = await import("./survey-invitation-dispatcher");
    // Reminder + utløp + drift-alert for åpne survey-tilbud.
    const { processSurveyOfferReminders } = await import("./survey-offer-reminder-dispatcher");
    // Task #876 — AI-sentiment + tema-bucketing av nye fritekst-svar.
    const { processSurveySentimentBucketing } = await import("./survey-sentiment-bucketing");
    // Task #900 — Live-statussjekk av storefront. Pinger /healthz hvert
    // X. min (default 5) og varsler drift når terskelen for mislykkede
    // sjekker passeres. Egen intern guard, så å kalle hvert quick-tick
    // er trygt.
    const { processStorefrontHealthCheck } = await import("./storefront-health-check");
    // Task #1862 — Hyppigere (default 10 min) tracking-poller for ferske
    // shipments (shippedAt < 14d). Pusher `order:tracking_updated` over
    // WebSocket cross-instans slik at admin-drawer + Ordre-listen
    // refetcher i sanntid uten manuell reload. Egen intern guard mot
    // intervalMs så å kalle hvert quick-tikk er trygt.
    const { processTrackingAutoPoll } = await import("./tracking-auto-poll");
    // Task #2124 — periodisk poll av Meta/Google for å se om publiserte
    // annonser har blitt avvist, godkjent, pauset eller fjernet etter
    // review. Egen 20-min intern guard gir reell kadens 15–30 min selv
    // om quick-tikken kjører hvert 5. min.
    const { processAdPublishStatusSync } = await import("./ad-publish-status-sync");
    // Task #1867 — dunning state-machine retry-tikk (1d/3d/7d eskalering).
    const { runDunningTick } = await import("../services/subscription-dunning");
    // Task #2295 — BaaS webhook-leveranser: dispatch + retry-tick. Egen
    // intern paginering (50 om gangen) holder hver tikk lett.
    const { processPendingWebhookDeliveries } = await import("../services/webhook-dispatcher");
    // Task #2302 — Multi-channel salg: 5-min lager-/ordre-sync.
    const { processChannelQuickSync } = await import("./channel-sync");
    // Task #2442 — Membership lifecycle-tick: renew, expire, grace-downgrade.
    const { processLifecycleTick: processMembershipLifecycle } = await import("../services/membership/tier-engine");
    // Task #2501 — Helpdesk-eskaleringer (SLA-brudd, negativ CSAT, høy CLV).
    // Engine-en bruker `helpdesk_escalation_events` for cooldown og
    // idempotens, så å kalle hver quick-tikk (5 min) er trygt.
    const { processHelpdeskEscalations } = await import("./helpdesk-escalation-runner");
    // Task #2986 — Idempotent retry-jobb for utsatte fulfillment-splittinger.
    // Plukker `automation_runs`-rader (kind='fulfillment_split_retry',
    // status='pending') skrevet av checkout-pipelinen når vendor var
    // midlertidig deaktivert / KYC pending under checkout.
    const { processFulfillmentSplitRetry } = await import("./fulfillment-split-retry");
    // Task #3018 — Drift-watcher for CDP-aktiverings-destinasjoner. Leser
    // cdp_destination_metrics (60-min vindu) og varsler drift når
    // drop-rate / success-rate / p95-latens bryter tersklene fra
    // docs/architecture/25-cdp-activation.md. Cooldown via
    // orb_notifications.dedupKey; snooze pr. destinasjon via
    // system_settings.cdp_activation_alert_snoozes.
    const { processCdpDestinationDriftAlerts } = await import("./cdp-destination-drift-alert");
    // Task #2993 — Recovery-jobb for fakturaer som mangler PDF/e-post
    // etter krasj mellom Fase A (tx-commit) og Fase B (post-commit).
    // Idempotent via unik constraint på email_outbox + pdf-regen.
    const { processInvoiceFinalizeRecovery } = await import("./invoice-finalize-recovery");
    // Task #3118 — Watcher for plutselig økning av push-leveringsfeil
    // pr. (tenant, provider). Leser push_delivery_log (siste 30 min) og
    // varsler drift-konsollen + support-e-post når feil-rate eller
    // absolutt feil-antall overstiger terskel. Dedup pr. (tenant,
    // provider) i 60 min via orb_notifications.dedupKey.
    const { processPushProviderFailureAlerts } = await import("./push-provider-failure-alert");
    // Task #3043 — Drift-varsel når hold-back-køen vokser unaturlig. Har
    // intern 15-min-guard så det er trygt å kalle fra quick-tikken (5 min).
    const { processHoldbackQueueAlert } = await import("./holdback-queue-alert");
    // Task #3153 — Watcher for uprosesserte PSP-webhook-events. Teller rader
    // med processedAt IS NULL og createdAt < now() - 15 min og varsler drift
    // hvis det finnes. Dedup via dedupKey (6t cooldown) hindrer spam.
    const { processPspUnprocessedAlert } = await import("./psp-unprocessed-alert");
    // Task #2969 — Resume-state for tunge jobber. `withHeavyJobClaim`
    // claimer en `automation_runs`-rad per tikk og slipper den når
    // jobben er ferdig. En annen tikk eller en krasj-restart innenfor
    // `HEAVY_JOB_RESUME_WINDOW_MIN` (default 10 min) som ser en
    // uferdig rad, hopper over. PID-OR-clausen sørger for at en run
    // i samme prosess også blokkerer (forrige tikk er fortsatt i
    // gang); etter en graceful restart vil forrige PID alltid ha satt
    // `finished_at`, så normal-restart blokkerer ikke første kjøring.
    const { withHeavyJobClaim } = await import("./run-claim");
    const results = await Promise.allSettled([
      runOrbProactiveWatcher(),
      processScheduledPublishing(),
      withHeavyJobClaim("abandoned_cart", () => processAbandonedCartsJob()),
      processExpiredCheckouts(),
      processTryOnCleanup(),
      processConversionRetry(),
      processReviewRequests(),
      (await import("./ecommerce-jobs")).processWinbackQueue(),
      processScheduledRuns(),
      withHeavyJobClaim("subscription_renewal", () =>
        processSubscriptionRenewals(new Date(), { triggerSource: "scheduler" }),
      ),
      processBehavioralSessionAggregation(),
      processSourceHealthChecks(),
      processDriftskoAlerts(),
      // Task #515 — plukker opp ssl_issuance_queue og kjører ACME-utstedelse.
      // Bevisst lav batchSize her — store batcher tar tid og blokkerer ikke
      // resten av schedule-passet (Promise.allSettled), men holder allikevel
      // CPU/nettverk lett.
      processSslIssuanceQueue(),
      processSmsFlowsJob(),
      processContentPipelinesJob(),
      processContentAutoFillJob(),
      processReportDefinitionsJob(),
      processAutomationFlowsJob(),
      processPendingAutomationStepsJob(),
      runInboxSignalsTick(),
      processQuizOfferReminders(),
      processBookingTick(),
      processBookingCalendarPull(),
      processSurveyInvitationDispatch(),
      processSurveyOfferReminders(),
      processSurveySentimentBucketing(),
      processStorefrontHealthCheck(),
      processTrackingAutoPoll(),
      processAdPublishStatusSync(),
      runDunningTick(),
      // Task #1965 — Schedulert auto-aktivering / auto-pause av
      // rabatt-koder basert på startsAt/expiresAt.
      (await import("./discount-auto-activation")).processDiscountAutoActivation(),
      // Task #1976 — Sesong-scheduler for bundles (auto-flip status
      // basert på valid_from/valid_to). Logges i automation_runs.
      (await import("./bundle-season-flipper")).processBundleSeasonFlipper(),
      // Task #2968 — Vipps express-hydration kjøres ut av webhook-stien
      // og inn i scheduler. Plukker pending markører fra orders.metadata
      // og kaller Vipps userInfo + sender bekreftelses-e-post/SMS med
      // backoff. Idempotent på markør-state (completed/failed).
      (await import("./vipps-express-hydration")).processVippsExpressHydration(),
      withHeavyJobClaim("webhook_deliveries", () => processPendingWebhookDeliveries(50)),
      processChannelQuickSync(),
      processMembershipLifecycle(),
      processHelpdeskEscalations(),
      processFulfillmentSplitRetry(),
      processCdpDestinationDriftAlerts(),
      processPushProviderFailureAlerts(),
      // Task #2993 — Recovery for fakturaer uten PDF/e-post etter krasj.
      processInvoiceFinalizeRecovery(),
      processHoldbackQueueAlert(),
      processPspUnprocessedAlert(),
    ]);

    const executed = ["OrbWatcher", "ScheduledPublishing", "AbandonedCarts", "ExpiredCheckouts", "TryOnCleanup", "ConversionRetry", "ReviewRequests", "WinbackQueue", "ScheduledRuns", "SubscriptionRenewals", "BehavioralAggregation", "SourceHealthChecks", "DriftskoAlerts", "SslIssuance", "SmsFlows", "ContentPipelines", "ContentAutoFill", "ReportDefinitions", "AutomationFlows", "AutomationPendingSteps", "InboxSignals", "QuizOfferReminders", "BookingTick", "BookingCalendarPull", "SurveyDispatch", "SurveyOfferReminders", "SurveySentimentBucketing", "StorefrontHealthCheck", "TrackingAutoPoll", "AdPublishStatusSync", "DunningTick", "DiscountAutoActivation", "BundleSeasonFlipper", "VippsExpressHydration", "BaasWebhookDeliveries", "ChannelQuickSync", "MembershipLifecycle", "HelpdeskEscalations", "FulfillmentSplitRetry", "CdpDestinationDrift", "PushProviderFailureAlert", "InvoiceFinalizeRecovery", "HoldbackQueueAlert", "PspUnprocessedAlert"];
    const failed = results
      .map((r, i) => r.status === "rejected" ? executed[i] : null)
      .filter(Boolean);
    if (failed.length > 0) {
      logger.warn("Scheduler", `Quick tasks failures: ${failed.join(", ")}`);
    }
  } catch (error: unknown) {
    logger.error("Scheduler", "Quick tasks error", { error: String(error) });
  }
}

let lastHourlyRun = 0;
let lastEcbRateRefresh = 0;

// Task #883 — frisker opp ECB-kurser flere ganger per dag (~hver 4. time)
// så fronten ikke viser opptil 24t gamle kurser. Egen intern guard slik at
// hourly-tick'en kan kalle dette uten å hammer ECB-feeden hver time, og
// `ensureFreshEcbRates` har sin egen pull-on-demand-logikk som er trygg å
// kalle samtidig fra request-handlere.
async function processEcbRateRefresh(): Promise<void> {
  const now = Date.now();
  const FOUR_HOURS = 4 * 60 * 60 * 1000;
  if (now - lastEcbRateRefresh < FOUR_HOURS) return;
  try {
    const { ensureFreshEcbRates } = await import("../services/currency-service");
    // wait=true her slik at vi får en faktisk sync per ~4t-tick selv om
    // /locales-endepunktet allerede har trigget en bakgrunns-sync. Hvis
    // kursene allerede er ferske returnerer funksjonen "fresh" raskt.
    const status = await ensureFreshEcbRates(FOUR_HOURS, { wait: true });
    lastEcbRateRefresh = now;
    logger.info("EcbRateRefresh", `Hourly tick: ${status}`);
  } catch (err: unknown) {
    logger.warn("EcbRateRefresh", "Refresh feilet", { error: err instanceof Error ? err.message : String(err) });
  }
}

// Task #618 — pre-warm AI-pulse ~05:00 Europe/Oslo per aktiv front.
// Selve jobben ligger i `./ai-pulse-prewarm` med egne tester.

async function runHourlyTasks(): Promise<void> {
  const now = Date.now();
  const ONE_HOUR = 60 * 60 * 1000;
  if (now - lastHourlyRun < ONE_HOUR) return;

  // Task #1966 — LTV-aggregat for rabatt-koder (R-4). Best-effort,
  // egen try/catch internt slik at en feil ikke blokkerer resten av
  // hourly-tasks.
  try {
    const { processDiscountLtvAggregation } = await import("./discount-ltv-aggregator");
    await processDiscountLtvAggregation();
  } catch (err) {
    logger.warn("DiscountLtv", "Hourly aggregat feilet", {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  try {
    const { processPayoutSync } = await import("../services/payments/payouts-service");
    // Task #615 — tracking-poller flyttes til hourly slik at vi ikke
    // hamrer PostNord/Bring hvert 5. minutt. Kravspec: 30–60 min.
    const { pollAllShipmentTracking } = await import("../services/threepl/tracking-poller");
    // Task #706 — daglig natt-rapport per front kjører i 06:00-vinduet
    // (Europe/Oslo). Selve funksjonen no-op'er utenfor 06:xx, så å kalle
    // den hver time er trygt og garanterer at vi treffer vinduet uten å
    // være avhengig av når runDailyTasks (UTC-basert) faktisk kjører.
    // Task #2498 — årlig batch for norske skattefradrag-kvitteringer.
    // No-op'er utenfor januar (Europe/Oslo) og utenfor første kjøring
    // pr. dag. Trygt å kalle hver time.
    const { processAnnualTaxReceiptsJob } = await import("./membership-tax-receipts");
    const { processDailyNightReport } = await import("./daily-night-report");
    // Task #735 — egen lavt-lager-rapport pr. front, splittet ut fra
    // natt-rapporten slik at hver partner-front får sine egne SKU-er
    // (med fallback til default-fronten for warehouses uten front_id).
    // No-op'er utenfor 06:xx Oslo, samme vindu som natt-rapporten.
    const { processLowStockReport } = await import("./low-stock-report");
    // Task #1882 — daglig PO-vektet-snitt-rebuild av `products.cost_price_ore`.
    // Idempotent pr. UTC-dag (egen `automation_runs`-rad), så å kalle den
    // hver time er trygt.
    const { processProductCostRecalc } = await import("./product-cost-recalc");
    // Task #1940 — markerer sendte/sette salgs-tilbud som utløpt når
    // `expires_at < NOW()`. Idempotent.
    const { processExpireSalesOffers } = await import("./expire-sales-offers");
    // Task #1988 — re-evaluerer åpne ordrer (status pending/processing) som
    // står med warehouse_id pekende på et inaktivt eller utsolgt lager,
    // og ruter dem til et gyldig lager via `pickWarehouseForOrder`. Når
    // ingen gyldig erstatning finnes opprettes et `automation_failed`-
    // admin-varsel. Idempotent: ingen mutasjon hvis nåværende rute er OK.
    const { processRerouteStaleWarehouseAssignments } = await import("./reroute-stale-warehouse-assignments");
    // Task #1997 (S-1) — segment-recompute. Kjøres pr. time for 'hourly'+
    // 'realtime'-segmenter; idempotent pr. UTC-time i automation_runs.
    const { processSegmentRecomputeHourly } = await import("./segment-recompute");
    // Task #1014 — ukentlig "topp gjentakende mappinger"-rapport på e-post
    // mandag 07:xx Europe/Oslo. Egen idempotens-sjekk pr. ISO-uke i
    // automation_runs, så å kalle den hver time er trygt.
    const { processConnectorWeeklyReport } = await import("./connector-weekly-report");
    // Task #1758-fix — auto-discard av stale pending tracking-events
    // (per-front + global konfig). Idempotent pr. rad.
    const { processFraudAutoDiscard } = await import("./fraud-auto-discard");
    // Task #3068 — Nattlig live-LLM eval mot helpdesk-agent-cases for å
    // fange modell-drift. Plasseres i hourly (ikke daily) fordi daily-
    // runner gates på UTC-dato, og vi må kunne treffe Oslo-time 03:xx
    // pålitelig hver natt uavhengig av når prosessen ble startet. Selve
    // jobben er gated på `HELPDESK_EVAL_NIGHTLY_ENABLED` (default off),
    // Oslo-time 03:xx, OG per-Oslo-dato idempotens via automation_runs.
    const { processHelpdeskEvalNightly } = await import("./helpdesk-eval-nightly");
    // Task #1127 — flusher AI-copilot-køede subscription_winback-rader
    // (communication_logs) og inkasso_notice-rader (invoice_reminders)
    // som mangler faktisk e-postutsending. Begge er idempotente.
    const { processCommunicationOutboxFlush } = await import("../jobs/outbox-flush");
    const { processInvoiceRemindersFlush } = await import("../jobs/invoice-reminders");
    // Task #1136 — auto-tildeling av review for utkast uten editor.
    const { processAutoAssignReview } = await import("./content-auto-assign");
    // Task #713 — hourly health-check av tracking-integrasjoner
    // (Meta CAPI / GA4 / VAPID / PostNord / Bring) som varsler drift når
    // en integrasjon plutselig går over til feilstatus. Egen intern
    // guard så vi ikke spammer ved hyppige tikk.
    const { processTrackingHealthWatch } = await import("./tracking-health-watch");
    // Task #987 — varsler drift hvis legacy-endepunktene (`/api/order/create`,
    // `/api/reviews`, `/api/consent`) fortsatt blir truffet etter at de ble
    // hard 410 Gone. Throttlet til ett alert per sti per 24t.
    const { processLegacySunsetWatch } = await import("./legacy-sunset-watch");
    // Task #1866 — varsler grandfatherede abonnenter 30 dager før et plan-
    // prisbump treffer dem. Idempotent pr. (subscription, planVersion).
    const { processSubscriptionPriceChangeNotice } = await import("./subscription-price-change-notice");
    // Task #941 — varsler drift når nyeste ECB-kurs er > 24t gammel
    // (eller helt mangler). Egen modul-state for throttling så vi ikke
    // spammer ved langvarige ECB-utfall. Kjøres sekvensielt ETTER
    // ECB-refresh slik at en vellykket recovery i denne tikken ikke
    // utløser et falsk stale-varsel pga. parallell race.
    const { processEcbRateStaleWatch } = await import("./ecb-rate-stale-watch");
    const ecbRateRefreshAndStaleCheck = (async () => {
      await processEcbRateRefresh();
      await processEcbRateStaleWatch();
    })();
    // Task #2231 — varsler drift når `video_review_uploads_cleanup`
    // (#2222) ikke har fullført vellykket på over et døgn. Egen
    // modul-state for throttling så lange utfall får én påminnelse
    // pr. dag i stedet for ett varsel pr. hourly-tikk.
    const { processVideoReviewUploadsCleanupStaleWatch } = await import(
      "./video-review-uploads-cleanup-stale-watch"
    );
    // Task #2610 — varsler drift når `studio_legacy_videos_cleanup`
    // (#2609) ikke har fullført vellykket på over et døgn. Følger
    // samme throttle-mønster som søsterjobben for video-review-uploads.
    const { processStudioLegacyVideosCleanupStaleWatch } = await import(
      "./studio-legacy-videos-cleanup-stale-watch"
    );
    // Task #2620 — nattlig opplasting av Parquet-eksporter (audit_logs +
    // ai_cost_events per tenant) til DWH-bøtte. Default-disabled via
    // `DWH_PARQUET_EXPORT_ENABLED`; idempotent pr. (scope, UTC-dato) i
    // automation_runs så hourly cadence er trygt.
    const { runDwhParquetUpload } = await import("../services/observability/dwh-uploader");
    // Task #2004 (RR-2) — snooze-jobb for retur-saker hvor tracking
    // mangler 'delivered'-event. Hver kjøring filtrerer på rader hvor
    // auto_decision_next_attempt_at <= NOW(), så å kalle hver time uten
    // at policy-intervallet (default 6 t) er nådd er trygt — den er en no-op.
    const { processReturnAutoDecisionSnoozed } = await import("../services/return-auto-decision");
    // Task #2006 (RR-4) — auto-utløp av returer (21d approved → expired,
    // 30d in_transit → admin-alert).
    const { processReturnAutoExpiry } = await import("./return-expiry");
    // Task #2074 — auto-stopp av AB-eksperimenter ved klar signifikant
    // vinner. Idempotent: når status flippes til 'ended' plukkes
    // eksperimentet ikke opp i neste tikk.
    const { processSearchAbAutoStop } = await import("./search-ab-autostop");
    // Task #2207 — sletter utløpte rader fra `ai_suggestion_cache`
    // (TTL 30 min). Idempotent — andre kjøring i samme time finner
    // ingen kandidater og er en no-op.
    const { processAiSuggestionCachePrune } = await import("./ai-suggestion-cache-prune");
    // Task #2866 — nattlig roll-up av tenant_cost_events → tenant_cost_rollups
    // og evaluering av tenant-budsjetter (80/100 % varsler).
    try {
      const { processTenantCostRollup } = await import("./tenant-cost-rollup");
      // Hourly: KUN roll-up + budget-evaluering. DB-storage-snapshot
      // ligger i runDailyTasks for å unngå dobbel-billing.
      const r = await processTenantCostRollup({ daysBack: 1, includeDbSnapshot: false });
      logger.info("Scheduler", `TenantCostRollup: ${r.rowsUpserted} rader, ${r.budgetAlertsSent} varsler`);
    } catch (err: unknown) {
      logger.warn("Scheduler", "TenantCostRollup feilet", { err: String(err) });
    }
    // Task #2213 — Hourly snapshot av AI-cache-tellerne for sparkline.
    const { processAiSuggestionCacheSnapshot } = await import("./ai-suggestion-cache-snapshot");
    // Task #2254 — varsler drift når en aktiv front mangler egen email-sender
    // og dermed faller stille tilbake til Ditt Produkt-avsender. Dispatcher-en
    // dedup'er per (kind, entityKey=frontId) innen `dedupWindowMinutes`, så
    // hourly cadence gir én varsling per front per ~time uten spam.
    const { processFrontBrandFallbackWatch } = await import("./front-brand-fallback-watch");
    // Task #2296 — bygger product_feeds som er eldre enn 60 min eller
    // aldri bygget. Holder Google Merchant / Meta Catalog ferske uten
    // manuell "Re-bygg".
    const { processFeedRebuild } = await import("./feed-rebuild");
    // Task #2302 — Multi-channel salg: hourly produkt-/pris-sync.
    const { processChannelHourlySync } = await import("./channel-sync");
    // Task #2469 — Hourly poll av Google Merchant productstatuses for å
    // fange avvisninger som skjer etter at feeden er pollet (brutt
    // landingsside, policy-brudd, prismismatch, …).
    const { processGoogleMerchantStatusPoll } = await import("./google-merchant-status-poll");
    // Task #2672 — daglig sammendrag av avviste produkter på tvers av
    // kanaler. Jobben gates internt til Oslo-time === 7 og lager én rad
    // pr. (tenant, Oslo-dato) i automation_runs, så hourly cadence er trygt.
    const { processChannelRejectionsDailySummary } = await import("./channel-rejections-daily-summary");
    // Task #2501 — Ukentlig kundeservice-rapport. Ligger i hourly slik
    // at vi treffer mandag-07-vinduet uavhengig av når runDailyTasks
    // (UTC-basert) faktisk fyrer. Funksjonen no-op'er utenfor vinduet.
    const { runHelpdeskWeeklyReport } = await import("./helpdesk-weekly-report");
    // Task #2488 — DSR SLA-overvåkning: sender mottak-bekreftelse for
    // forespørsler som ikke har fått ack innen 72 t (GDPR art. 12) og
    // varsler admin om saker som nærmer seg 30-dagers deadline.
    const { processDsrSlaReminders } = await import("./dsr-sla-reminder");
    // Task #2726 — bakgrunns-retry av B2B-invitasjons-e-poster der
    // Resend feilet transient. Plukker pending+failed-rader med
    // `email_attempts < 5` og eksponentiell backoff fra siste forsøk.
    // Dismisser åpne platform-admin-varsler hvis et senere forsøk lykkes.
    const { processB2bInvitationEmailRetries } = await import("./b2b-invitation-email-retry");
    // Task #3104 — Drift-varsel når et lansering-krav blir rødt. Diff'er
    // buildLaunchChecklist() mot forrige snapshot og dispatcher crit-varsler
    // via sentral dispatch(). Auto-resolver varsler når raden går grønn igjen.
    const { processLaunchChecklistWatch } = await import("./launch-checklist-watch");

    const results = await Promise.allSettled([
      processCustomerMatchJobPolling(),
      processAdSync(),
      processCustomerHistorySync(false),
      processInventorySync(),
      processWooOutboundSync(),
      processPayoutSync(),
      pollAllShipmentTracking(),
      (await import("./ai-pulse-prewarm")).runAiPulsePrewarm(),
      processDailyNightReport(),
      ecbRateRefreshAndStaleCheck,
      processLowStockReport(),
      processCommunicationOutboxFlush(),
      processInvoiceRemindersFlush(),
      processAutoAssignReview(),
      processTrackingHealthWatch(),
      processConnectorWeeklyReport(),
      processFraudAutoDiscard(),
      processHelpdeskEvalNightly(),
      processLegacySunsetWatch(),
      processSubscriptionPriceChangeNotice(),
      processProductCostRecalc(),
      processExpireSalesOffers(),
      processRerouteStaleWarehouseAssignments(),
      processSegmentRecomputeHourly(),
      processReturnAutoDecisionSnoozed(),
      processReturnAutoExpiry(),
      processSearchAbAutoStop(),
      processAiSuggestionCachePrune(),
      processAiSuggestionCacheSnapshot(),
      processFrontBrandFallbackWatch(),
      processFeedRebuild(),
      // Task #2305 — CDP V2 hourly reverse-ETL (frequency='hourly').
      (await import("../services/cdp/reverse-etl")).runAllScheduledSyncs("hourly"),
      processChannelHourlySync(),
      processGoogleMerchantStatusPoll(),
      processChannelRejectionsDailySummary(),
      // Task #2496 — DAM rights-management: 30-dagers varsel + auto-hide.
      (await import("./dam-license-expiry")).processDamLicenseExpiryJob(),
      runHelpdeskWeeklyReport({ trigger: "scheduler" }),
      processAnnualTaxReceiptsJob(),
      processDsrSlaReminders(),
      processVideoReviewUploadsCleanupStaleWatch(),
      processStudioLegacyVideosCleanupStaleWatch(),
      runDwhParquetUpload(),
      processB2bInvitationEmailRetries(),
      // Task #2800 — forny Google/Graph push-kanaler før de utløper
      // (Google maks 30d, Graph maks ~3d for /me/events). Egen modul
      // henter selv ut hvilke rader som ligger innenfor renew-vinduet.
      (await import("../services/booking/calendar-sync")).renewExpiringWebhooks(),
      processLaunchChecklistWatch(),
    ]);

    const executed = ["CustomerMatchPolling", "AdSync", "IncrementalHistorySync", "InventorySync", "PayoutSync", "TrackingPoller", "AiPulsePrewarm", "DailyNightReport", "EcbRateRefreshAndStaleWatch", "LowStockReport", "CommunicationOutboxFlush", "InvoiceRemindersFlush", "AutoAssignReview", "TrackingHealthWatch", "ConnectorWeeklyReport", "FraudAutoDiscard", "HelpdeskEvalNightly", "LegacySunsetWatch", "SubscriptionPriceChangeNotice", "ProductCostRecalc", "ExpireSalesOffers", "RerouteStaleWarehouseAssignments", "SegmentRecomputeHourly", "ReturnAutoDecisionSnoozed", "ReturnAutoExpiry", "SearchAbAutoStop", "AiSuggestionCachePrune", "AiSuggestionCacheSnapshot", "FrontBrandFallbackWatch", "FeedRebuild", "CdpReverseEtlHourly", "ChannelHourlySync", "GoogleMerchantStatusPoll", "ChannelRejectionsDailySummary", "DamLicenseExpiry", "HelpdeskWeeklyReport", "MembershipAnnualTaxReceipts", "DsrSlaReminders", "VideoReviewUploadsCleanupStaleWatch", "StudioLegacyVideosCleanupStaleWatch", "DwhParquetUpload", "B2bInvitationEmailRetry", "CalendarWebhookRenew", "LaunchChecklistWatch"];
    const ran: string[] = [];
    const failed: string[] = [];
    results.forEach((r, i) => {
      if (r.status === "rejected") {
        failed.push(executed[i]);
      } else {
        ran.push(executed[i]);
      }
    });

    lastHourlyRun = now;
    logger.info("Scheduler", `Hourly tasks completed: ${ran.join(", ")}${failed.length > 0 ? ` | failed: ${failed.join(", ")}` : ""}`);
  } catch (error: unknown) {
    logger.error("Scheduler", "Hourly tasks error", { error: String(error) });
  }
}

let lastDailyRunDate: string | null = null;

async function runDailyTasks(): Promise<void> {
  const today = new Date().toISOString().split("T")[0];
  if (lastDailyRunDate === today) return;

  try {
    logger.info("Scheduler", `Running daily tasks for ${today}`);

    // Task #2441 — Norges Bank-valutakurs-sync (best-effort, fail-soft).
    try {
      const { processNorgesBankDailySync } = await import("./norges-bank-rate-sync");
      await processNorgesBankDailySync();
    } catch (err: unknown) {
      logger.warn("Scheduler", "NorgesBankSync feilet", { err: String(err) });
    }

    // Task #2866 — daglig DB-storage-snapshot for tenant-kost-attribusjon.
    // Idempotent pr. (tenant, table, UTC-dag): hopper over hvis en
    // snapshot allerede er skrevet i dag.
    try {
      const { snapshotTenantDatabaseStorage } = await import("./tenant-cost-rollup");
      await snapshotTenantDatabaseStorage(new Date());
    } catch (err: unknown) {
      logger.warn("Scheduler", "TenantCostDbSnapshot feilet", { err: String(err) });
    }

    // Task #2248 — månedlig plattform-fakturering (gated til 1.–3. mot forrige periode).
    try {
      const { processPlatformBillingMonthly } = await import("./platform-billing-monthly");
      const r = await processPlatformBillingMonthly();
      const created = r.tenants.filter((t) => t.created);
      if (created.length > 0) {
        for (const t of created) {
          logger.info(
            "Scheduler",
            `PlatformBilling[${t.tenantId}]: opprettet ${t.invoiceNumber ?? "?"} (${t.totalOre ?? 0} øre)`,
          );
        }
      }
    } catch (err: unknown) {
      logger.warn("Scheduler", "PlatformBillingMonthly feilet", { err: String(err) });
    }

    const { flagOverdueInvoices } = await import("../services/billing/invoice-service");
    const { runInkassoTick } = await import("../services/billing/inkasso");
    const { runMatchingForAllUnmatched } = await import("../services/billing/payment-matching");
    const { processSignaturePromotion, processSupervisedTraining } = await import("./behavior-jobs");
    const { processAccountingConnectorSync } = await import("./accounting-sync");
    // Task #2493 — kvartalsvis EU OSS-rapport (idempotent på (tenant, year, quarter)).
    const { processTaxOssQuarterly } = await import("./tax-oss-quarterly");
    const { processDisputeSync } = await import("../services/payments/disputes-service");
    // Task #486 — daglig kvote-sjekk + månedlig plattform-fakturering
    // (gated til 1.–3. i måneden mot forrige periode for tidlig-i-måned vindu).
    const { runQuotaAlertCheck } = await import("../services/tenant-billing/quota-alerts");
    const { generateMonthlyInvoices } = await import("../services/tenant-billing/invoice-generator");
    // Task #662 — daglig sjekk av novelty-rød andel + auto-regen-suksessrate.
    const { processNoveltyQualityAlerts } = await import("./novelty-quality-alerts");
    const { expireInactivePoints } = await import("../services/loyalty-service");
    // Task #786 — daglig generering av re-bestillingsinvitasjoner.
    const { generateReorderInvitations } = await import("../services/reorder-service");
    // Task #845 — Ditt Selskap tilfredshets-undersøkelse 2026: trigger-jobb
    // som plukker opp ordrer ~30 dager gamle og oppretter invitasjoner.
    const { processVitaPuraSurveyTrigger } = await import("./vita-pura-survey-trigger");
    // Task #850 — påminnelses-jobb 7 dager etter invitasjon ble sendt
    // hvis kunden ikke har svart. Egen jobb med egen idempotens-markør
    // (`reminder_sent_at`).
    const { processVitaPuraSurveyReminders } = await import("./vita-pura-survey-reminder");
    // Task #885 — varsler support proaktivt når en negativ-svar-sak
    // (support_followup) går over 7-dagers-SLA. Idempotent per kø-rad.
    const { processSupportFollowupSlaAlerts, processSupportFollowupSlaEscalations } = await import("./support-followup-sla-alerts");
    // Task #848 — påminnelser 30 og 7 dager før gavekort utløper.
    // Idempotent per (kort, terskel) via metadata.expiryReminders-markør.
    const { processGiftCardExpiryReminders } = await import("./gift-card-expiry-reminders");
    // Task #821/#883 — ECB-kursoppdatering. Hovedkadensen ligger nå i
    // `runHourlyTasks` (`processEcbRateRefresh`) som fyrer hver ~4. time
    // — dette daglige kallet er kun en safety-net som dekker tilfeller
    // der hourly har vært nede en hel dag. Idempotent via UNIQUE
    // (base, quote, effective_date), så det er trygt å kjøre i tillegg.
    const { syncEcbRates } = await import("../services/currency-service");
    // Task #847 — nattlig auto-utløp av gavekort. `markExpiredGiftCards`
    // kjøres ellers først når liability-rapporten åpnes; denne nattlige
    // jobben sørger for at saldoer og kundens "Mine gavekort"-status er
    // korrekte uavhengig av om en admin åpner rapporten.
    const { markExpiredGiftCards } = await import("../services/gift-card-balance-service");
    const expireGiftCardsTask = (async () => {
      const count = await markExpiredGiftCards(new Date(), "scheduler");
      logger.info("Scheduler", `GiftCardExpiry: markerte ${count} kort som utløpt`);
      return count;
    })();
    // Task #823 — nattlig inntekts-prognose 30/60/90 dager. Gated på admin_module
    // toggle `income_forecast` (default off — krever superadmin-aktivering).
    const { processIncomeForecastTick } = await import("../services/income-forecast");
    const { evaluateToggle } = await import("../services/feature-toggles");
    const incomeForecastToggle = await evaluateToggle("admin_module", null, "income_forecast", { isSuperAdmin: false });
    const incomeForecastTask = incomeForecastToggle.enabled
      ? processIncomeForecastTick()
      : Promise.resolve({ fronts: 0, snapshots: 0, failed: 0, skipped: "feature_disabled" as const });
    // Gated per-front på `replenishment_prediction`-featuren via
    // isFrontFeatureEnabled-callback'en.
    const { generateReplenishmentPredictions } = await import("../services/replenishment-service");
    const { isFrontFeatureEnabled } = await import("../services/front-features");
    // Task #1142 — daglig varsel om flush-rader (subscription_winback +
    // inkasso_notice) som har gitt opp etter MAX_ATTEMPTS retries.
    const { processFlushFailureAlerts } = await import("./flush-failure-alerts");
    // Task #1365 — nattlig reconcile av Vipps Senere-rader mot Vipps'
    // ePayment v1. Vanlig Vipps har sin egen reconcile (CLI-only); denne
    // jobben dekker tilsvarende drift for Senere-flyten slik at en
    // tapt webhook ikke etterlater raden i `pending` på ubestemt tid.
    const { reconcileVippsSenerePayments } = await import("../services/payments/vipps-senere-reconcile");
    // Task #1541 — nattlig prune av `campaign_page_segment_views_daily` så
    // tabellen ikke vokser ubegrenset (UI viser bare 30 dager). Retention
    // er konfigurerbar via system_settings (`LP_DAILY_RETENTION`,
    // default 365 dager) og hver kjøring loggføres i `automation_runs`.
    const { processLpDailyPrune } = await import("./lp-daily-prune");
    // Task #1422 — nattlig prune av `storefront_product_events` så
    // tabellen ikke vokser ubegrenset. Retention er konfigurerbar via
    // system_settings (`STOREFRONT_PRODUCT_EVENTS_RETENTION`,
    // default 365 dager) og hver kjøring loggføres i `automation_runs`.
    const { processStorefrontProductEventsPrune } = await import("./storefront-product-events-prune");
    // Task #2373 — nattlig backfill av snapshot for terminal-status ordre
    // som mangler rad i `orders_actual_economics` (eller hvor snapshot er
    // > 7 dager gammelt og uten recompute). Loggføres i `automation_runs`
    // (kind='order_economics_backfill').
    const { processOrderEconomicsBackfill } = await import("../services/profit-engine/order-economics");
    // Task #2374 — Fase 3: nattlig recompute av LTV-segmenter pr. tenant.
    const { recomputeLtvSegments } = await import("../services/profit-engine/ltv");
    // Task #2211 — nattlig prune av `ai_suggestion_latency_samples` så
    // tabellen ikke vokser ubegrenset (default retention 30 dager,
    // konfigurerbar via system_settings `ai_suggestion_latency_retention`
    // eller env `AI_SUGGESTION_LATENCY_RETENTION_DAYS`). Loggføres i
    // `automation_runs` (kind='ai_suggestion_latency_prune').
    const { processAiSuggestionLatencyPrune } = await import("./ai-suggestion-latency-prune");
    // Task #2260 — nattlig prune av `driftsko_alert_snooze_history` så
    // append-only-loggen for snooze-handlinger ikke vokser ubegrenset.
    // Default retention 90 dager, konsistent med øvrige drifts-telemetri-
    // tabeller. Konfigurerbar via system_settings
    // (`driftsko_snooze_history_retention`) eller env
    // (`DRIFTSKO_SNOOZE_HISTORY_RETENTION_DAYS`).
    const { processDriftskoSnoozeHistoryPrune } = await import("../services/notifications/driftsko-alerts");
    // Task #2267 — nattlig prune av `storefront_legacy_forward_buckets` så
    // historikken for v1-endepunkter som fortsatt round-tripper gjennom
    // legacy-koden ikke vokser ubegrenset. Default retention 30 dager,
    // konfigurerbar via system_settings (`storefront_legacy_forwards_retention`)
    // eller env (`STOREFRONT_LEGACY_FORWARDS_RETENTION_DAYS`, range 7–365).
    const { processStorefrontLegacyForwardsPrune } = await import("./storefront-legacy-forwards-prune");
    // Task #2280 — nattlig prune av `audit_logs` så den samlede aktivitets-
    // loggen ikke vokser ubegrenset. Default 365 d, konfigurerbar via
    // system_settings (`activity_log_retention`) eller env
    // (`ACTIVITY_LOG_RETENTION_DAYS`, range 30-1825).
    const { processActivityLogPrune } = await import("./activity-log-prune");
    // Task #2980 (DB T-E) — nattlig prune av `system_events` og
    // `referral_tracking_events` (de raskest-voksende telemetri-
    // tabellene). Defaults: 30 d for system_events, 90 d for
    // referral_tracking_events. Batched DELETE (10k rader pr.
    // iterasjon). Konfig: system_settings + env-overrides. Detaljer:
    // docs/architecture/23-telemetry-retention.md.
    const { processSystemEventsPrune } = await import("./system-events-prune");
    const { processReferralTrackingEventsPrune } = await import("./referral-tracking-events-prune");
    // Task #3120 — nattlig prune av `push_delivery_log` (Task #3107). Default
    // 30 d, batchet 10k rader/iter. Konfig: system_settings
    // (`push_delivery_log_retention`) eller env
    // `PUSH_DELIVERY_LOG_RETENTION_DAYS` (range 7–365).
    const { processPushDeliveryLogPrune } = await import("./push-delivery-log-prune");
    // Task #2991 — nattlig prune av `wc_inbound_events` og `payment_events`.
    // Default 30 d, batchet 10k rader/iter. Konfig: system_settings
    // (`wc_inbound_events_retention`) eller env
    // `WC_INBOUND_EVENTS_RETENTION_DAYS` / `PAYMENT_EVENTS_RETENTION_DAYS`
    // (range 7–365).
    const { processWcInboundEventsPrune } = await import("./wc-inbound-events-prune");
    // Task #3032 — nattlig prune av `cdp_customer_activation_log`. Default
    // 90 d; én rad pr. event pr. destinasjon vokser raskt på travle tenants.
    // Konfig: system_settings (`cdp_customer_activation_log_retention`) eller
    // env `CDP_CUSTOMER_ACTIVATION_LOG_RETENTION_DAYS` (range 30–730).
    const { processCdpCustomerActivationLogPrune } = await import("./cdp-customer-activation-log-prune");
    // Task #2222 — nattlig opprydding av orphan video-objekter under
    // `${PRIVATE_OBJECT_DIR}/uploads/`. Slipper å betale for video-blobs
    // som ble lastet opp men aldri innsendt via `POST /reviews/video`.
    // Sletter kun objekter med Content-Type `video/*` eldre enn 24 t
    // (env-overstyrbart via `VIDEO_REVIEW_UPLOADS_CLEANUP_AGE_HOURS`)
    // som ingen `video_reviews`-rad refererer. Loggføres i
    // `automation_runs` (kind=`video_review_uploads_cleanup`).
    const { processVideoReviewUploadsCleanup } = await import("./video-review-uploads-cleanup");
    // Task #2609 — tail-cleaner for gamle Studio-renders som ble lagret
    // under `${PRIVATE_OBJECT_DIR}/videos/<uuid>/<filename>` før Task
    // #2605 la om alle nye renders til `uploads/<source>/<uuid>`.
    // Sletter video-objekter under `videos/` eldre enn N timer (default
    // 24, env: `STUDIO_LEGACY_VIDEOS_CLEANUP_AGE_HOURS`) som ingen
    // `media_assets.object_path` eller `video_render_jobs.output_path`/
    // `output_url` refererer. Loggføres i `automation_runs`
    // (kind=`studio_legacy_videos_cleanup`).
    const { processStudioLegacyVideosCleanup } = await import("./studio-legacy-videos-cleanup");
    // Task #2228 — søsterjobb til ovennevnte: rydder orphan bilde-objekter
    // (Content-Type `image/*`) under `${PRIVATE_OBJECT_DIR}/uploads/`
    // som ingen `withdrawal_requests.customer_photo_path` eller
    // `survey_ugc_submissions.object_path` refererer. Loggføres i
    // `automation_runs` (kind=`upload_image_orphans_cleanup`).
    const { processUploadImageOrphansCleanup } = await import("./upload-image-orphans-cleanup");
    // Task #1867 — proaktive abo-varsler.
    const { runCardExpiryWatch, runPauseEndingWatch } = await import("../services/subscription-dunning");
    // Task #1970 — daglig stykk-forecast (Holt-Winters) per SKU per lager.
    // Idempotent på (sku, warehouse_id, horizon) via UPSERT i tjenesten.
    const { runDailyDemandForecastJob } = await import("../services/demand-forecast");
    // Task #1972 — daglig auto-generering av draft-PO basert på forecast.
    // Idempotent pr. UTC-dato via automation_runs.kind='auto_po_from_forecast'.
    const { runAutoPoFromForecast } = await import("./auto-po-from-forecast");
    // Task #1997 (S-1) — daglig segment-recompute for 'daily'-segmenter.
    const { processSegmentRecomputeDaily } = await import("./segment-recompute");
    // Task #1983 — Daglig health-score, predicted-next-order og 12m-CLV
    // beregning + NPS-denormalisering. Idempotent pr. UTC-dag via
    // automation_runs (kind='customer_health_daily').
    const { processCustomerHealthDaily } = await import("./customer-health-daily");
    // Task #2014 (SS-4) — nattlig søke-attribusjon: tildeler
    // `attribution_source='site_search'` til ordre der kunden klikket et
    // produkt fra et søkeresultat innen 30 dager før kjøp. Idempotent
    // via WHERE attribution_source IS NULL.
    const { processSearchAttribution } = await import("./search-attribution");
    // Task #2015 (SS-5) — Nattlig autopilot-loop: hot no-results-queries
    // (volum > terskel siste N dg) blir til `search_no_results_tasks`.
    // Idempotent pr ISO-uke via automation_runs.
    const { processAutopilotNoResultsLoop } = await import("./autopilot-no-results");
    // Task #1986 — Kunder K-4: prediktiv churn-alert. Sjekker fall i
    // health-score over konfig-vindu og oppretter inbox_signals
    // (kind='customer_churn_drop'). Idempotent pr. UTC-dag og pr. ISO-uke
    // pr. kunde via context_key.
    const { processCustomerChurnAlert } = await import("./customer-churn-alert");
    // Task #2081 — daglig overvåkning av kjøps-rate pr. søke-kilde.
    // Sammenligner siste vindu mot forrige like lange vindu og
    // oppretter `inbox_signals` (kind=`search_source_conversion_drop`)
    // når en kilde mister konvertering. Idempotent pr. UTC-dag.
    const { processSearchSourceDropAlert } = await import("./search-source-drop-alert");
    // Task #2000 (S-4) — daglig anomaly-detection på segment-størrelse.
    const { processAudienceAnomalyDaily } = await import("./segment-anomaly");
    // Task #2114 — daglig snapshot/diff-trigger for "Segment-medlemskap endret"-workflows.
    const { processSegmentMembershipWorkflows } = await import("./segment-membership-workflows");
    // Task #2305 — CDP V2: daglig prediksjons-scoring + reverse-ETL.
    const { scoreAllModels } = await import("../services/cdp/predictions");
    const { runAllScheduledSyncs } = await import("../services/cdp/reverse-etl");
    // Task #2303 — søk + anbefalinger: nattlig rebuild av co-purchase-matrise,
    // refresh av produkt-embeddings (kun nye/endrede SKU-er) og AI-forslag
    // til synonymer fra no-results-queries. Idempotente pr. UTC-dag.
    const { processCoPurchaseRebuild } = await import("./co-purchase-rebuild");
    const { processProductEmbeddingsRefresh } = await import("./product-embeddings-refresh");
    const { processSynonymAiSuggestionLoop } = await import("./synonym-ai-suggestion");
    // Task #2326 — Nattlig CDP ML-modell-trening + drift-eval.
    const { processCdpModelTraining } = await import("./cdp-model-training");
    // Task #2361 — nattlig prune av `cdp_model_accuracy_history` så
    // drift-evaluerings-historikken ikke vokser ubegrenset. Default
    // retention 365 dager, konfigurerbar via system_settings
    // (`cdp_accuracy_history_retention`) eller env
    // (`CDP_ACCURACY_HISTORY_RETENTION_DAYS`, range 30–730).
    const { processCdpAccuracyHistoryPrune } = await import("./cdp-accuracy-history-prune");
    // Task #2500 — nattlig probabilistisk identity-matcher: foreslår
    // merge mellom anonyme og kjente profiler basert på delt IP/UA/
    // fingerprint. Skriver til `cdp_identity_match_candidates` for
    // admin-godkjenning.
    const { runProbabilisticIdentityMatch } = await import("../services/cdp/probabilistic-matcher");
    // Task #2471 — påminnelse 3–13 dager etter første CSAT-invitasjon
    // hvis kunden ikke har svart. Idempotent via remindedAt IS NULL.
    const { processHelpdeskCsatReminders } = await import("./helpdesk-csat-reminder");
    // Task #2501: Ukentlig helpdesk-rapport flyttet til runHourlyTasks
    // for å treffe mandag-07-vinduet uavhengig av når daily-runs fyrer.
    // Task #2497 — B2B utvidelse:
    //  - `recomputeContractVolumes` ruller årlig kontrakts-volum fremover
    //    så pris-resolveren får riktig trinn ved neste ordre.
    //  - `processB2bDunningTick` sender purring 1/2/3 (e-post + SMS) og
    //    flagger ordrer for inkasso ved 30 dgr. Idempotens via
    //    `orders.metadata.b2b_dunning_steps_sent` så vi ikke spammer.
    const { recomputeContractVolumes } = await import("../services/b2b/volume-tracking");
    const { processB2bDunningTick } = await import("./b2b-dunning-tick");
    // Task #2699 — sender påminnelses-mail til mottakere av B2B-invitasjoner
    // som utløper innen 48 timer. Markerer i tillegg pending-rader hvor
    // expiresAt < now som status='expired'. Idempotent via reminder_sent_at.
    const { processB2bInvitationReminders } = await import("./b2b-invitation-reminders");
    // Task #2966 — Recurring project-task materialiser.
    const { processProjectTaskRecurring } = await import("./project-task-recurring");
    const dayOfMonth = new Date().getDate();
    const tenantInvoiceTask = dayOfMonth <= 3
      ? generateMonthlyInvoices()
      : Promise.resolve({ generated: 0, skipped: 0, failed: 0, invoiceIds: [] });
    const results = await Promise.allSettled([
      processDropoutAnalysis(),
      processAutomatedAudienceSync(),
      processAdDataReminders(),
      processExperimentCheck(),
      flagOverdueInvoices(),
      runMatchingForAllUnmatched(),
      runInkassoTick(),
      processSignaturePromotion(),
      processSupervisedTraining(),
      processAccountingConnectorSync(),
      processTaxOssQuarterly(),
      processDisputeSync(),
      runQuotaAlertCheck(),
      tenantInvoiceTask,
      processNoveltyQualityAlerts(),
      expireInactivePoints(),
      generateReorderInvitations(),
      processVitaPuraSurveyTrigger(),
      processVitaPuraSurveyReminders(),
      processSupportFollowupSlaAlerts(),
      // Task #1388 — eskaler SLA-mailer som ingen har klikket innen X t.
      processSupportFollowupSlaEscalations(),
      processGiftCardExpiryReminders(),
      syncEcbRates(),
      expireGiftCardsTask,
      incomeForecastTask,
      generateReplenishmentPredictions({
        isFrontEnabled: async (frontId) => {
          if (!frontId) return false;
          return isFrontFeatureEnabled(frontId, "replenishment_prediction");
        },
      }),
      processFlushFailureAlerts(),
      reconcileVippsSenerePayments(),
      processLpDailyPrune(),
      processStorefrontProductEventsPrune(),
      processOrderEconomicsBackfill().catch((err: unknown) => {
        logger.warn("OrderEconomics", "Backfill feilet", { error: err instanceof Error ? err.message : String(err) });
        return { processed: 0, failed: 0 };
      }),
      recomputeLtvSegments(null).catch((err: unknown) => {
        logger.warn("LtvSegments", "Recompute feilet", { error: err instanceof Error ? err.message : String(err) });
        return { tenantId: null, segments: [], upserted: 0 };
      }),
      processAiSuggestionLatencyPrune(),
      processDriftskoSnoozeHistoryPrune(),
      processStorefrontLegacyForwardsPrune(),
      processActivityLogPrune(),
      processSystemEventsPrune(),
      processReferralTrackingEventsPrune(),
      processPushDeliveryLogPrune(),
      processWcInboundEventsPrune(),
      processCdpCustomerActivationLogPrune(),
      processVideoReviewUploadsCleanup(),
      processStudioLegacyVideosCleanup(),
      processUploadImageOrphansCleanup(),
      runCardExpiryWatch(),
      runPauseEndingWatch(),
      runDailyDemandForecastJob(),
      runAutoPoFromForecast(),
      processSegmentRecomputeDaily(),
      processCustomerHealthDaily(),
      processSearchAttribution(),
      processAutopilotNoResultsLoop(),
      processCustomerChurnAlert(),
      processSearchSourceDropAlert(),
      processAudienceAnomalyDaily(),
      processSegmentMembershipWorkflows(),
      scoreAllModels(null, { limit: 5000 }),
      runAllScheduledSyncs("daily"),
      processCoPurchaseRebuild(),
      processProductEmbeddingsRefresh(),
      processSynonymAiSuggestionLoop(),
      processCdpModelTraining(),
      processCdpAccuracyHistoryPrune(),
      runProbabilisticIdentityMatch(null),
      processHelpdeskCsatReminders(),
      recomputeContractVolumes().catch((err: unknown) => {
        logger.warn("B2bContractVolumes", "Recompute feilet", { error: err instanceof Error ? err.message : String(err) });
        return { updated: 0 };
      }),
      processB2bDunningTick(),
      processB2bInvitationReminders(),
      processProjectTaskRecurring(),
      // Task #2755 — Modul J: nattlig WCAG 2.2-skann av aktive fronter.
      (async () => {
        const { processWcagNightlyScan } = await import("./wcag-nightly");
        return processWcagNightlyScan();
      })(),
      // Task #2873 — Modul M/N: daglig payout-runner. Gate'r selv
      // daily/weekly/monthly basert på dagens dato; aggregerer + trigger
      // pending Stripe Connect-transfers for vendors og app-utviklere.
      (async () => {
        const { runMarketplacePayoutsDaily } = await import("./marketplace-payouts");
        return runMarketplacePayoutsDaily();
      })(),
      // Task #3015 — Lønnsomhets-konsoll: nattlige jobber. Kjør i orden
      // implisitt via Promise.allSettled (alle starter samtidig — insights
      // og alarm-regler leser profit_facts som ble skrevet i går eller
      // tidligere, så de er ikke avhengig av samme-natt-snapshot).
      (async () => {
        const { processProfitFactsSnapshotDaily } = await import("../services/profit-engine/profit-facts-snapshot");
        return processProfitFactsSnapshotDaily();
      })(),
      (async () => {
        const { processProfitInsightsDaily } = await import("../services/profit-engine/profit-insights-ai");
        return processProfitInsightsDaily();
      })(),
      (async () => {
        const { evaluateProfitAlertRules } = await import("../services/profit-engine/profit-alert-rules");
        return evaluateProfitAlertRules();
      })(),
      // Task #3116 — Daglig pg_dump av prod-DB til en trygt-lagret
      // snapshot som RLS-dry-run-jobben (#3111) restorer inn i shadow-
      // DB-en. Default OFF (PROD_SNAPSHOT_ENABLED). Idempotent pr.
      // UTC-døgn så processRlsNightlyDryRun trygt kan kalle den inline
      // for å garantere ordering. Dispatcher prod_snapshot_failed-
      // alarm når pg_dump har feilet to dager på rad.
      (async () => {
        const { processProdSnapshotRefresh } = await import("./prod-snapshot-refresh");
        return processProdSnapshotRefresh();
      })(),
      // Task #3111 — Nattlig automatisert RLS-dry-run mot shadow-DB.
      // Default OFF (gated på RLS_NIGHTLY_DRY_RUN_ENABLED + krever
      // RLS_NIGHTLY_DRY_RUN_DB_URL). Når på: refresh-er shadow-DB-en
      // (valgfri RLS_NIGHTLY_DRY_RUN_REFRESH_CMD), kjører
      // scripts/rls-dry-run.sh, og dispatcher driftsko-alert
      // (kind=rls_dry_run_failed, dedup pr. døgn) ved exit != 0.
      // Rapportfiler eldre enn 7 dager pruning-es i .local/rls-dry-run/.
      (async () => {
        const { processRlsNightlyDryRun } = await import("./rls-nightly-dry-run");
        return processRlsNightlyDryRun();
      })(),
      // Task #3142 — daglig MRR-bevegelse-snapshot for abonnements-dashboard.
      // Idempotent (slett+skriv for today), trygt å kjøre daglig.
      (async () => {
        const { processSubscriptionMrrSnapshot } = await import("./subscription-mrr-snapshot");
        return processSubscriptionMrrSnapshot();
      })(),
      // Task #3144 — daglig revenue health scoring + action queue.
      // Beregner health scores per kunde og oppretter revenue actions.
      // Best-effort — feil her blokkerer ikke resten av daily tasks.
      (async () => {
        const { processRevenueHealthScoring } = await import("./revenue-health-scoring");
        return processRevenueHealthScoring();
      })(),
      // Task #3145 — daglig trial-konverterings-agent.
      // Overvåker aktive trials (≤14 dager igjen), klassifiserer engasjement
      // og oppretter revenue_actions for de med lav/passivt engasjement.
      (async () => {
        const { runTrialConversionAgent } = await import("../services/agents/trial-conversion-agent");
        return runTrialConversionAgent();
      })(),
      // Task #3145 — ukentlig agent eval (idempotent per mandag).
      (async () => {
        const { processAgentEvalJob } = await import("./agent-eval-job");
        return processAgentEvalJob();
      })(),
    ]);

    const tasks = [
      "DropoutAnalysis",
      "AudienceSync",
      "AdDataReminders",
      "ExperimentCheck",
      "OverdueInvoiceFlag",
      "PaymentAutoMatch",
      "InkassoTick",
      "BehaviorSignaturePromotion",
      "BehaviorSupervisedTraining",
      "AccountingConnectorSync",
      "DisputeSync",
      "TenantQuotaAlertCheck",
      "TenantMonthlyInvoices",
      "NoveltyQualityAlerts",
      "LoyaltyExpireInactive",
      "ReorderInvitations",
      "VitaPuraSurveyTrigger",
      "VitaPuraSurveyReminder",
      "SupportFollowupSlaAlerts",
      "SupportFollowupSlaEscalations",
      "GiftCardExpiryReminders",
      "EcbRateSync",
      "GiftCardExpiry",
      "IncomeForecast",
      "ReplenishmentPredictions",
      "FlushFailureAlerts",
      "VippsSenereReconcile",
      "LpDailyPrune",
      "StorefrontProductEventsPrune",
      "AiSuggestionLatencyPrune",
      "DriftskoSnoozeHistoryPrune",
      "StorefrontLegacyForwardsPrune",
      "ActivityLogPrune",
      "SystemEventsPrune",
      "ReferralTrackingEventsPrune",
      "WcInboundEventsPrune",
      "CdpCustomerActivationLogPrune",
      "VideoReviewUploadsCleanup",
      "StudioLegacyVideosCleanup",
      "UploadImageOrphansCleanup",
      "DunningCardExpiryWatch",
      "DunningPauseEndingWatch",
      "DemandForecast",
      "AutoPoFromForecast",
      "SegmentRecomputeDaily",
      "CustomerHealthDaily",
      "SearchAttribution",
      "AutopilotNoResultsLoop",
      "CustomerChurnAlert",
      "SearchSourceDropAlert",
      "AudienceAnomalyDetection",
      "SegmentMembershipWorkflows",
      "CdpPredictionScoring",
      "CdpReverseEtlDaily",
      "CoPurchaseRebuild",
      "ProductEmbeddingsRefresh",
      "SynonymAiSuggestionLoop",
      "CdpModelTraining",
      "CdpAccuracyHistoryPrune",
      "CdpProbabilisticIdentityMatch",
      "HelpdeskCsatReminder",
      "B2bContractVolumes",
      "B2bDunningTick",
      "B2bInvitationReminders",
      "WcagNightlyScan",
      "MarketplacePayoutsDaily",
      "ProfitFactsSnapshot",
      "ProfitInsightsAi",
      "ProfitAlertRules",
      "ProdSnapshotRefresh",
      "RlsNightlyDryRun",
      "SubscriptionMrrSnapshot",
      "RevenueHealthScoring",
      "TrialConversionAgent",
      "AgentEvalJob",
    ];
    const ran: string[] = [];
    const failed: string[] = [];
    results.forEach((r, i) => {
      if (r.status === "rejected") {
        failed.push(tasks[i]);
      } else {
        ran.push(tasks[i]);
      }
    });

    if (failed.length === 0) {
      lastDailyRunDate = today;
    }
    logger.info("Scheduler", `Daily tasks completed: ${ran.join(", ")}${failed.length > 0 ? ` | failed (will retry): ${failed.join(", ")}` : ""}`);
  } catch (error: unknown) {
    logger.error("Scheduler", "Daily tasks error", { error: String(error) });
  }
}

let lastWeeklyRunWeek: string | null = null;

function getCurrentWeekKey(): string {
  const now = new Date();
  const startOfYear = new Date(now.getFullYear(), 0, 1);
  const weekNum = Math.ceil(((now.getTime() - startOfYear.getTime()) / 86400000 + startOfYear.getDay() + 1) / 7);
  return `${now.getFullYear()}-W${weekNum}`;
}

async function runWeeklyTasks(): Promise<void> {
  const weekKey = getCurrentWeekKey();
  if (lastWeeklyRunWeek === weekKey) return;

  try {
    logger.info("Scheduler", `Running weekly tasks for ${weekKey}`);

    // Task #1970 — ukentlig ABC/XYZ-klassifisering (skrives på product_inventory).
    const { runWeeklyAbcXyzClassification } = await import("../services/demand-forecast");
    // Task #2492 — Marketplace MVP-1: ukentlig payout-aggregering + Stripe
    // Connect-trigger pr aktiv vendor pr tenant.
    const { runWeeklyMarketplacePayouts } = await import("./marketplace-payouts");
    // Task #3141 — ukentlig Claude-oppsummering av kansellerings-survey fritekst-svar.
    const { runCancellationSurveySummary } = await import("./cancellation-survey-summary");
    const results = await Promise.allSettled([
      processModelRetraining(),
      processHypothesisLoopClosing(),
      runWeeklyAbcXyzClassification(),
      runWeeklyMarketplacePayouts(),
      runCancellationSurveySummary(),
    ]);

    const tasks = ["ModelRetraining", "HypothesisLoopClosing", "AbcXyzClassification", "MarketplacePayouts", "CancellationSurveySummary"];
    const ran: string[] = [];
    const failed: string[] = [];
    results.forEach((r, i) => {
      if (r.status === "rejected") {
        failed.push(tasks[i]);
      } else {
        ran.push(tasks[i]);
      }
    });

    if (failed.length === 0) {
      lastWeeklyRunWeek = weekKey;
    }
    logger.info("Scheduler", `Weekly tasks completed: ${ran.join(", ")}${failed.length > 0 ? ` | failed (will retry): ${failed.join(", ")}` : ""}`);
  } catch (error: unknown) {
    logger.error("Scheduler", "Weekly tasks error", { error: String(error) });
  }
}

let lastFullHistorySync = 0;

async function processCustomerHistorySync(isFull: boolean): Promise<void> {
  // Skip stille hvis Woo ikke er koblet til — kunde-historikk-synken henter
  // ordrer fra Woo. Uten kobling vil den bare logge feil hver runde.
  const { getActiveWooCredentials } = await import(
    "../services/woocommerce/credentials"
  );
  const creds = await getActiveWooCredentials();
  if (!creds) return;

  try {
    const { syncCustomerHistory } = await import("../customer-intelligence");
    const result = await syncCustomerHistory(!isFull);
    logger.info(
      "Scheduler",
      `Kundehistorikk ${isFull ? "full" : "inkrementell"} synk: ${result.total} kunder, ${result.newCustomers} nye, ${result.highRisk} høyrisiko, ${result.criticalRisk} kritisk`,
    );
  } catch (error: unknown) {
    logger.error("Scheduler", "Customer history sync error", { error: String(error) });
  }
}

async function cleanupStuckCampaignPacks(): Promise<void> {
  try {
    const count = await storage.cleanupStuckCampaignPacks();
    if (count > 0) {
      logger.info("Scheduler", `Ryddet opp ${count} fastlåste kampanjepakke-jobber`);
    }
  } catch (error: unknown) {
    logger.error("Scheduler", "Cleanup stuck campaign packs error", { error: String(error) });
  }
}

export async function runScheduler(): Promise<void> {
  try {
    await recoverStuckItems();
    await cleanupStuckCampaignPacks();
    await runQuickTasks();
    await runHourlyTasks();
    await runDailyTasks();
    await runWeeklyTasks();
    await processAutoPipeline();
    await processContentPlanAutoGeneration();
    await processRankTracking();
    await processGSCSync();
    await processGA4Sync();
    // Task #448 — engagement-data: side-/kanal-pull til gsc_metrics + ga4_metrics
    // og daglig backup-pull av Resend-events for å fange opp tapte webhooks.
    await processGscPageMetricsSync();
    await processGa4ChannelMetricsSync();
    await processResendBackupPull();
    await processTrackedKeywordSync();
    await processAutoTuning();
    await processPerformanceMemory();
    await processContentRefresh();
    await processWeeklyAdOptimization();
    await processAdmarketSync();
    await processMarketingAiScheduledJobs();
    await processPortalAlerts();
    await processBudgetPacingAlerts();
    await processAiCitationCheck();
    await processCannibalizationAnalysis();

    // Task #2967 — PM-agent: daglig sammendrag (kjøres via runDailyTasks-vinduet
    // litt ovenfor; vi pinger her best-effort så orb-puls + e-post går ut én
    // gang per døgn selv om vi ikke har fullstendig kalender-cron).
    try {
      const { runDailySummary } = await import("../services/pm-agent");
      const r = await runDailySummary();
      if (r.tenantsSummarized > 0) {
        logger.info("Scheduler", "PMAgent.dailySummary", r);
      }
    } catch (e) {
      logger.warn("Scheduler", "PMAgent.dailySummary feilet", { error: String(e) });
    }

    const now = Date.now();
    const SIX_HOURS = 6 * 60 * 60 * 1000;
    if (now - lastFullHistorySync > SIX_HOURS) {
      await processCustomerHistorySync(true);
      lastFullHistorySync = now;
    }

    const dueSchedules = await storage.getDueSchedules();
    
    if (dueSchedules.length === 0) {
      return;
    }

    logger.info("Scheduler", `Found ${dueSchedules.length} due schedule(s)`);

    for (const schedule of dueSchedules) {
      const articlesToGenerate = schedule.maxArticlesPerRun || 1;
      
      for (let i = 0; i < articlesToGenerate; i++) {
        await processSchedule(schedule);
      }
    }
  } catch (error: unknown) {
    logger.error("Scheduler", "Error running scheduler", { error: String(error) });
  }
}

let fullSchedulerInterval: NodeJS.Timeout | null = null;
let quickTasksInterval: NodeJS.Timeout | null = null;
let hourlyTasksInterval: NodeJS.Timeout | null = null;
let communityBridgeRetryInterval: NodeJS.Timeout | null = null;
let isCommunityBridgeRetryRunning = false;
let trackingFlushInterval: NodeJS.Timeout | null = null;
let emailOutboxInterval: NodeJS.Timeout | null = null;
let isEmailOutboxRunning = false;
// Task #2844 — Auto-retry av helpdesk e-post-svar. Egen tick hver
// 5. min slik at 5-min backoff faktisk respekteres (hourly ville gitt
// minst 60 min ventetid før første retry).
let helpdeskEmailReplyRetryInterval: NodeJS.Timeout | null = null;
let isHelpdeskEmailReplyRetryRunning = false;
// Task #2848 — Auto-retry av helpdesk DM-svar (Instagram/Facebook/TikTok).
// Egen 5-min tick av samme grunn som e-post-jobben.
let helpdeskDmReplyRetryInterval: NodeJS.Timeout | null = null;
let isHelpdeskDmReplyRetryRunning = false;
// Task #2855 — Admin-e-post når DM-token feiler permanent. Hver time
// holder sjekken seg billig (gruppert aggregat) men sender maks ett
// varsel per provider per døgn via site_settings-dedupe.
let helpdeskDmTokenAlertInterval: NodeJS.Timeout | null = null;
let isHelpdeskDmTokenAlertRunning = false;
// Task #774 — Designer-Oversikt: skanner hello-front + alle aktive
// fronter daglig for `data-design-slot`-oppmerking. Cron + manuell
// trigger fra admin-knapp.
let designProgressScanInterval: NodeJS.Timeout | null = null;
let isDesignProgressScanRunning = false;
// Task #2967 — PM-agent signal-skann hver 15. min.
let pmAgentSignalsInterval: NodeJS.Timeout | null = null;
let isPmAgentSignalsRunning = false;
let isTrackingFlushRunning = false;
let isSchedulerRunning = false;
let isQuickTasksRunning = false;
let mrrStartupBackfillRan = false;
let isHourlyTasksRunning = false;

export function startScheduler(intervalMinutes: number = 180): void {
  if (fullSchedulerInterval) {
    logger.info("Scheduler", "Already running");
    return;
  }

  logger.info("Scheduler", `Starting — full pipeline every ${intervalMinutes}min, hourly tasks every 60min, quick tasks every 5min`);

  import("../fraud-engine").then(({ backfillNormalizedAddressHashes }) => {
    backfillNormalizedAddressHashes().catch((e: unknown) => logger.warn("Scheduler", "Address backfill failed", { error: String(e) }));
  }).catch((e: unknown) => logger.warn("Scheduler", "Fraud engine import failed", { error: String(e) }));

  // One-shot backfill of cost_actual_nok / quality metrics for any historical
  // schedule_runs rows that were never aggregated. Fire-and-forget so server
  // startup is not blocked.
  storage
    .backfillScheduleRunAggregates({ limit: 500 })
    .then((result) => {
      if (result.scanned > 0) {
        logger.info(
          "Scheduler",
          `Schedule run backfill: ${result.updated}/${result.scanned} historical runs aggregated`,
        );
      }
    })
    .catch((e: unknown) => logger.warn("Scheduler", "Schedule run backfill failed", { error: String(e) }));

  // Task #3177 — Kjør MRR-backfill automatisk ved server-oppstart hvis
  // snapshot-tabellen er tom. Fire-and-forget (non-blocking) slik at server
  // ikke blokkeres under oppstart. Dekker siste 12 måneder bakover.
  // Task #3188 — In-process boolean-guard: selv ved rask restart-loop kan
  // backfill kun starte én gang per prosess-levetid.
  if (!mrrStartupBackfillRan) {
    mrrStartupBackfillRan = true;
  (async () => {
    try {
      const { db } = await import("../db");
      const { sql } = await import("drizzle-orm");
      const [countRow] = (await db.execute<{ cnt: string }>(sql`
        SELECT COUNT(*)::text AS cnt FROM subscription_mrr_snapshots LIMIT 1
      `)).rows;
      const isEmpty = !countRow || Number(countRow.cnt) === 0;
      if (!isEmpty) return;

      logger.info("MrrBackfill", "subscription_mrr_snapshots er tom — starter bakgrunns-backfill for siste 12 måneder");
      const { processSubscriptionMrrSnapshot } = await import("./subscription-mrr-snapshot");
      const today = new Date();
      let ok = 0;
      let fail = 0;
      for (let i = 11; i >= 0; i--) {
        const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
        try {
          const result = await processSubscriptionMrrSnapshot(d);
          logger.info("MrrBackfill", `Backfill ${result.date}: ${result.planCount} plan(er), activation=${result.totalActivation} churn=${result.totalChurn}`);
          ok++;
        } catch (e: unknown) {
          logger.warn("MrrBackfill", `Backfill feilet for måned -${i}`, { error: String(e) });
          fail++;
        }
      }
      logger.info("MrrBackfill", `Ferdig — ${ok} måneder OK, ${fail} feilet`);
    } catch (e: unknown) {
      logger.warn("MrrBackfill", "Oppstarts-backfill feilet", { error: String(e) });
    }
  })();
  } // end if (!mrrStartupBackfillRan)

  runScheduler();

  quickTasksInterval = setInterval(async () => {
    if (isQuickTasksRunning) return;
    isQuickTasksRunning = true;
    try {
      await runQuickTasks();
    } finally {
      isQuickTasksRunning = false;
    }
  }, 5 * 60 * 1000);

  hourlyTasksInterval = setInterval(async () => {
    if (isHourlyTasksRunning) return;
    isHourlyTasksRunning = true;
    try {
      await runHourlyTasks();
    } finally {
      isHourlyTasksRunning = false;
    }
  }, 60 * 60 * 1000);

  // Task #2498 — community-bridge retry-pipeline. Hver 60. sekund
  // re-synker community_links der memberships endret tier etter
  // siste sync, slik at rolle-konvergens skjer innen ett minutt.
  communityBridgeRetryInterval = setInterval(async () => {
    if (isCommunityBridgeRetryRunning) return;
    isCommunityBridgeRetryRunning = true;
    try {
      const { runCommunityBridgeRetry } = await import("./community-bridge-retry");
      const res = await runCommunityBridgeRetry();
      if (res.retried > 0) {
        logger.info("Scheduler", "CommunityBridgeRetry", res);
      }
    } catch (err) {
      logger.warn("Scheduler", "CommunityBridgeRetry feilet", { error: String(err) });
    } finally {
      isCommunityBridgeRetryRunning = false;
    }
  }, 60 * 1000);
  
  fullSchedulerInterval = setInterval(async () => {
    if (isSchedulerRunning) return;
    isSchedulerRunning = true;
    try {
      await runScheduler();
    } finally {
      isSchedulerRunning = false;
    }
  }, intervalMinutes * 60 * 1000);

  // Task #2387 — Email outbox queue worker. Hver 60s plukker vi
  // queued/failed-rader fra email_outbox og prosesserer dem med
  // eksponentiell backoff og dead-letter etter MAX_OUTBOX_ATTEMPTS forsøk.
  emailOutboxInterval = setInterval(async () => {
    if (isEmailOutboxRunning) return;
    isEmailOutboxRunning = true;
    try {
      const { processEmailOutbox } = await import("./email-outbox-processor");
      await processEmailOutbox(25);
    } catch (e: unknown) {
      logger.warn("Scheduler", "Email outbox worker failed", { error: String(e) });
    } finally {
      isEmailOutboxRunning = false;
    }
  }, 60 * 1000);

  // Task #2844 — Auto-retry av helpdesk e-post-svar når Resend kommer
  // tilbake. Egen 5-min tick slik at backoff-trappa (5/10/20/40/80/120
  // min) faktisk respekteres — hvis dette lå i hourly ville første
  // retry alltid ventet minst 60 min uansett hva backoffForAttempts sa.
  // Task #3016 — Utløp HITL-handlinger som ikke ble behandlet innen
  // 24 t. Setter status='expired' så de slipper å hope seg opp.
  setInterval(async () => {
    try {
      const { expirePendingActions } = await import("../services/helpdesk/agent-runner");
      const n = await expirePendingActions();
      if (n > 0) logger.info("Scheduler", "HelpdeskAgentHitlExpire", { expired: n });
    } catch (err) {
      logger.warn("Scheduler", "HelpdeskAgentHitlExpire feilet", { error: String(err) });
    }
  }, 30 * 60 * 1000);

  helpdeskEmailReplyRetryInterval = setInterval(async () => {
    if (isHelpdeskEmailReplyRetryRunning) return;
    isHelpdeskEmailReplyRetryRunning = true;
    try {
      const { processHelpdeskEmailReplyRetries } = await import("./helpdesk-email-reply-retry");
      const res = await processHelpdeskEmailReplyRetries();
      if (res.attempted > 0 || res.exhausted > 0) {
        logger.info("Scheduler", "HelpdeskEmailReplyRetry", res);
      }
    } catch (err) {
      logger.warn("Scheduler", "HelpdeskEmailReplyRetry feilet", { error: String(err) });
    } finally {
      isHelpdeskEmailReplyRetryRunning = false;
    }
  }, 5 * 60 * 1000);

  // Task #2848 — Auto-retry av helpdesk DM-svar (Instagram/Facebook/TikTok)
  // når Meta/TikTok-API kommer tilbake. Egen 5-min tick av samme grunn
  // som e-post-jobben (#2844).
  helpdeskDmReplyRetryInterval = setInterval(async () => {
    if (isHelpdeskDmReplyRetryRunning) return;
    isHelpdeskDmReplyRetryRunning = true;
    try {
      const { processHelpdeskDmReplyRetries } = await import("./helpdesk-dm-reply-retry");
      const res = await processHelpdeskDmReplyRetries();
      if (res.attempted > 0 || res.exhausted > 0) {
        logger.info("Scheduler", "HelpdeskDmReplyRetry", res);
      }
    } catch (err) {
      logger.warn("Scheduler", "HelpdeskDmReplyRetry feilet", { error: String(err) });
    } finally {
      isHelpdeskDmReplyRetryRunning = false;
    }
  }, 5 * 60 * 1000);

  // Task #2855 — Admin-e-post når DM-token feiler permanent. Egen
  // hourly tick siden retry-jobben (#2848) er den som faktisk markerer
  // `manualFollowupRequired=true` — vi vil ikke kalle alert-jobben fra
  // samme tick, ellers risikerer vi å sende før retry-en har lagret
  // flagget. Dedupe per provider per døgn ligger i selve jobben.
  helpdeskDmTokenAlertInterval = setInterval(async () => {
    if (isHelpdeskDmTokenAlertRunning) return;
    isHelpdeskDmTokenAlertRunning = true;
    try {
      const { processHelpdeskDmTokenFailureAlerts } = await import("./helpdesk-dm-token-failure-alerts");
      const res = await processHelpdeskDmTokenFailureAlerts();
      if (res.alertsSent > 0) {
        logger.info("Scheduler", "HelpdeskDmTokenFailureAlerts", res);
      }
    } catch (err) {
      logger.warn("Scheduler", "HelpdeskDmTokenFailureAlerts feilet", { error: String(err) });
    } finally {
      isHelpdeskDmTokenAlertRunning = false;
    }
  }, 60 * 60 * 1000);

  // Task #225 — tracking-firewall flush-tick. Hver 60s ser vi gjennom
  // pending_tracking_queue og fyrer av kø-rader hvis ordren er flagget
  // som approved (auto via fraud-engine eller manuelt av admin).
  trackingFlushInterval = setInterval(async () => {
    if (isTrackingFlushRunning) return;
    isTrackingFlushRunning = true;
    try {
      const { flushApprovedTracking } = await import("../services/tracking-dispatcher");
      const result = await flushApprovedTracking(50);
      if (result.fired > 0 || result.failed > 0) {
        logger.info("Scheduler", `Tracking flush: fired ${result.fired}, failed ${result.failed}`);
      }
    } catch (e: unknown) {
      logger.warn("Scheduler", "Tracking flush failed", { error: String(e) });
    } finally {
      isTrackingFlushRunning = false;
    }
  }, 60 * 1000);

  // Task #774 — Designer-Oversikt-skann. Kjøres ved oppstart (deploy)
  // og deretter hver 24. time. Defensivt: scanDesignProgress() kaster
  // ikke når hello-front er nede; den returnerer bare 0 rader.
  void (async () => {
    try {
      const { scanDesignProgress } = await import("../services/design-progress-scanner");
      const results = await scanDesignProgress({ updatedBy: null, quiet: true });
      const totalScanned = results.reduce((s, r) => s + r.scanned, 0);
      if (totalScanned > 0) {
        logger.info("DesignProgressScanner", `Startup scan: ${results.length} fronter, ${totalScanned} slots`);
      }
    } catch (e: unknown) {
      logger.warn("DesignProgressScanner", "Startup scan failed", { error: String(e) });
    }
  })();

  // Task #2967 — PM-agent signal-skann. Hvert 15. min sjekkes alle
  // signal-adaptere (helpdesk SLA, e-post, lager, connectors, marked,
  // svindel) og det opprettes inbox-tasks. Idempotens og kjøre-historikk
  // ligger i automation_runs (kind='pm_signal_*').
  pmAgentSignalsInterval = setInterval(async () => {
    if (isPmAgentSignalsRunning) return;
    isPmAgentSignalsRunning = true;
    try {
      const { runAllSignals } = await import("../services/pm-agent");
      const r = await runAllSignals();
      if (r.totalCreated > 0 || r.errors > 0) {
        logger.info("Scheduler", "PMAgent.signals", r);
      }
    } catch (e) {
      logger.warn("Scheduler", "PMAgent.signals feilet", { error: String(e) });
    } finally {
      isPmAgentSignalsRunning = false;
    }
  }, 15 * 60 * 1000);

  // Seed agent-registry én gang ved oppstart (idempotent).
  void (async () => {
    try {
      const { seedAgentCapabilities } = await import("../services/pm-agent");
      const r = await seedAgentCapabilities();
      logger.info("Scheduler", "PMAgent.bootstrap", r);
    } catch (e) {
      logger.warn("Scheduler", "PMAgent.bootstrap feilet", { error: String(e) });
    }
  })();

  designProgressScanInterval = setInterval(async () => {
    if (isDesignProgressScanRunning) return;
    isDesignProgressScanRunning = true;
    try {
      const { scanDesignProgress } = await import("../services/design-progress-scanner");
      const results = await scanDesignProgress({ updatedBy: null, quiet: true });
      const totalScanned = results.reduce((s, r) => s + r.scanned, 0);
      if (totalScanned > 0) {
        logger.info("DesignProgressScanner", `Daily scan: ${results.length} fronter, ${totalScanned} slots`);
      }
    } catch (e: unknown) {
      logger.warn("DesignProgressScanner", "Daily scan failed", { error: String(e) });
    } finally {
      isDesignProgressScanRunning = false;
    }
  }, 24 * 60 * 60 * 1000);
}

export function stopScheduler(): void {
  if (fullSchedulerInterval) {
    clearInterval(fullSchedulerInterval);
    fullSchedulerInterval = null;
  }
  if (quickTasksInterval) {
    clearInterval(quickTasksInterval);
    quickTasksInterval = null;
  }
  if (hourlyTasksInterval) {
    clearInterval(hourlyTasksInterval);
    hourlyTasksInterval = null;
  }
  if (communityBridgeRetryInterval) {
    clearInterval(communityBridgeRetryInterval);
    communityBridgeRetryInterval = null;
  }
  if (trackingFlushInterval) {
    clearInterval(trackingFlushInterval);
    trackingFlushInterval = null;
  }
  if (emailOutboxInterval) {
    clearInterval(emailOutboxInterval);
    emailOutboxInterval = null;
  }
  if (helpdeskEmailReplyRetryInterval) {
    clearInterval(helpdeskEmailReplyRetryInterval);
    helpdeskEmailReplyRetryInterval = null;
  }
  if (helpdeskDmReplyRetryInterval) {
    clearInterval(helpdeskDmReplyRetryInterval);
    helpdeskDmReplyRetryInterval = null;
  }
  if (helpdeskDmTokenAlertInterval) {
    clearInterval(helpdeskDmTokenAlertInterval);
    helpdeskDmTokenAlertInterval = null;
  }
  if (designProgressScanInterval) {
    clearInterval(designProgressScanInterval);
    designProgressScanInterval = null;
  }
  if (pmAgentSignalsInterval) {
    clearInterval(pmAgentSignalsInterval);
    pmAgentSignalsInterval = null;
  }
  logger.info("Scheduler", "Stopped");
}
