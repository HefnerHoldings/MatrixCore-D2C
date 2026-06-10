import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { setupAuth, setupCustomerPortalSession, setupPartnerPortalSession, setupStorefrontB2bSession, adminLogin, adminTestLogin, adminLogout, checkAdminSession, getAdminMe, seedSuperAdmin, seedAdminKaisa, requireAdmin } from "./auth";
import { registerObjectStorageRoutes } from "./replit_integrations/object_storage";
import { registerApiV1Routes } from "./api-v1";
import { registerApiPublicV1 } from "./api-public";
import { registerAdminDeveloperRoutes } from "./routes/admin-developer";
import { handleWooWebhook } from "./woo-webhook";
import { loginLimiter, asyncHandler } from "./routes/shared";
import adminStudioRouter from "./routes/admin-studio";
import { db, pool } from "./db";
import { sql } from "drizzle-orm";
import { logger } from "./logger";

import {
  generateSitemapIndex, generatePagesSitemap, generateBlogSitemap,
  generateCategoriesSitemap, generateImagesSitemap,
  generateVideoSitemap, generateLandingSitemap, generateRobotsTxt, generateLlmsTxt,
  getCachedSitemap, setCachedSitemap
} from "./sitemap";
import { getIndexNowKey, pushAllSitemapUrls, getPushHistory } from "./indexnow";
import { getGoogleIndexingHistory, pushAllArticlesToGoogleIndexing } from "./google-indexing-api";
import { runFullAudit, fixCheck } from "./seo-audit";
import { registerContentCategoryRoutes } from "./routes/content-categories";
import { registerContentArticleRoutes } from "./routes/content-articles";
import { registerAdminArticleSuggestionsRoutes } from "./routes/admin-articles-suggestions";
import { registerOrderRoutes } from "./routes/orders";
import { registerSubscriptionAdminRoutes } from "./routes/subscriptions-admin";
import { registerSubscriptionAnalyticsRoutes } from "./routes/subscriptions-analytics";
import { registerRevenueActionRoutes } from "./routes/revenue-actions";
import { registerSalesEngineRoutes } from "./routes/sales-engine";
import { register3PLRoutes } from "./routes/threepl";
import { registerBillingAdminRoutes } from "./routes/billing-admin";
import { registerWithdrawalsAdminRoutes } from "./routes/withdrawals-admin";
import { registerAdminReturnExchangeRoutes } from "./routes/admin-return-exchange";
import { registerAdminReturnBulkRoutes } from "./routes/admin-return-bulk";
import { registerAdminReturnTimelineRoutes } from "./routes/admin-return-timeline";
import { registerAdminReturnRateReportRoutes } from "./routes/admin-return-rate-report";
import { registerAdminCustomerFraudSummaryRoutes } from "./routes/admin-customer-fraud-summary";
import { registerAdminReturnAiRoutes } from "./routes/admin-return-ai";
import { registerRefundsAdminRoutes } from "./routes/admin-refunds";
import { registerReturnInspectionRoutes } from "./routes/admin-return-inspection";
import { registerAdminSavedViewsRoutes } from "./routes/admin-saved-views";
import { registerResendWebhookRoutes } from "./routes/webhooks-resend";
import { registerTwilioWebhookRoutes } from "./routes/webhooks-twilio";
import { registerPaymentRoutes } from "./routes/payments";
import { registerAccountingAdminRoutes } from "./routes/accounting-admin";
import { registerAdminDomeneshopRoutes } from "./routes/admin-domeneshop";
import { registerAdminDomainProvidersRoutes } from "./routes/admin-domain-providers";
import { registerCollectionsAdminRoutes } from "./routes/collections-admin";
import { registerCustomerExtrasRoutes } from "./routes/customer-extras";
import { registerCustomerK4Routes } from "./routes/customer-k4";
import { registerAccountingReportsRoutes } from "./routes/accounting-reports";
import { registerFinanceReconciliationRoutes } from "./routes/finance-reconciliation";
import { registerSubscriptionCampaignRoutes } from "./routes/subscription-campaigns";
import { registerTrackingRoutes } from "./routes/tracking";
import { registerAnalyticsRoutes } from "./routes/analytics";
import { registerIntelligenceRoutes } from "./routes/intelligence";
import { registerInventoryV2Routes } from "./routes/inventory-v2";
import { registerAdminWarehouseRerouteRoutes } from "./routes/admin-warehouse-reroute";
import { registerSidebarCountsRoutes } from "./routes/sidebar-counts";
import { registerAdminUserRoutes } from "./routes/admin-users";
import { registerAdminSettingsRoutes } from "./routes/admin-settings";
import { registerAdminTaxRoutes } from "./routes/admin-tax";
import { registerAdminActivityRoutes } from "./routes/admin-activity";
import { registerWooConnectionRoutes } from "./routes/woo-connection";
import { registerWooPushRoutes } from "./routes/woo-push";
import { registerAdminOrgLookupRoutes } from "./routes/admin-org-lookup";
import { registerAdminInviteRoutes } from "./routes/admin-invites";
import { registerAdminMeRoutes } from "./routes/admin-me";
import { registerAdminEnvFlagsRoutes } from "./routes/admin-env-flags";
import { registerAdminHomeRoutes } from "./routes/admin-home";
import { registerAdminDiscountCodeRoutes } from "./routes/admin-discount-codes";
import { registerAdminReplenishmentRoutes } from "./routes/admin-replenishment";
import { registerAdminReorderInvitationsRoutes } from "./routes/admin-reorder-invitations";
import { registerMediaSeoRoutes } from "./routes/media-seo";
import { registerReviewRoutes } from "./routes/reviews";
import { registerPipelineProposalRoutes } from "./routes/pipeline-proposals";
import { registerPipelineSettingsRoutes } from "./routes/pipeline-settings";
import { registerMarketingAdminRoutes } from "./routes/marketing-admin";
import { registerMarketingPlatformRoutes } from "./routes/marketing-platform";
import { registerContentPlanRoutes } from "./routes/content-plans";
import { registerContentReviewRoutes } from "./routes/content-review";
import { registerArticleHubRoutes } from "./routes/article-hub";
import { registerArticleHubExtrasRoutes } from "./routes/article-hub-extras";
import { registerTopicClusterRoutes } from "./routes/topic-clusters";
import { registerBlueprintRoutes } from "./routes/blueprints";
import { registerContentBudgetRoutes } from "./routes/content-budget";
import { registerContentAnalyticsRoutes } from "./routes/content-analytics";
import { registerAdsRoutes } from "./routes/ads";
import { registerPredictionRoutes } from "./routes/prediction";
import { registerHypothesisRoutes } from "./routes/hypothesis";
import { registerChatRoutes } from "./routes/chat";
import { registerExperimentRoutes } from "./routes/experiments";
import { registerMarketingCenterRoutes } from "./routes/marketing-center";
import { registerCampaignHubRoutes } from "./routes/campaign-hub";
import { registerCrossFrontPublishingRoutes } from "./routes/cross-front-publishing";
import { registerMarketingAiRoutes } from "./routes/marketing-ai";
import { registerSupportRoutes } from "./routes/support";
import { registerContentIntelligenceRoutes } from "./routes/content-intelligence";
import { registerDriftslederRoutes } from "./routes/driftsleder";
import { registerKapteinRoutes } from "./routes/kaptein";
import { registerAiCopilotRoutes } from "./routes/ai-copilot";
import { registerDashboardPulseRoutes } from "./routes/dashboard-pulse";
import { registerContentCopilotRoutes } from "./routes/content-copilot";
import { registerContentAutoFillRoutes } from "./routes/content-autofill";
import { registerContentUpcomingRoutes } from "./routes/content-upcoming";
import { registerInboxAdminRoutes } from "./routes/inbox-admin";
import { registerHelpdeskAdminRoutes } from "./routes/helpdesk-admin";
import { registerHelpdeskExtensionRoutes } from "./routes/helpdesk-extensions";
import { registerHelpdeskAgentRoutes } from "./routes/helpdesk-agent";
import { registerHelpdeskAgentDriftTrendRoutes } from "./routes/helpdesk-agent-drift-trend";
import { registerAdminHelpdeskEvalRoutes } from "./routes/admin-helpdesk-eval";
import { registerHelpdeskWebhookRoutes } from "./routes/webhooks-helpdesk";
import { registerSocialDmWebhookRoutes } from "./routes/webhooks-social-dm";
import { registerStorefrontChatRoutes } from "./routes/storefront-chat";
import { registerStorefrontChatWidgetRoutes } from "./routes/storefront-chat-widget";
import { registerAdminSupportThreadsRoutes } from "./routes/admin-support-threads";
import { registerArticleAuditRoutes } from "./routes/article-audit";
import { registerArticleOptimizeRoutes } from "./routes/article-optimize";
import { registerCommandChatRoutes } from "./routes/command-chat";
import { registerSeoToolsRoutes } from "./routes/seo-tools";
import { registerOrbRoutes } from "./routes/orb";
import { registerAdminBehavioralFraudRoutes } from "./routes/admin-fraud-behavior";
import { registerOrbTtsRoutes } from "./routes/orb-tts";
import { registerReportRoutes } from "./routes/reports";
import { registerOrbTranscribeRoutes } from "./routes/orb-transcribe";
import { registerNotificationRoutes } from "./routes/notifications";
import { registerPortalRoutes } from "./routes/portal";
import { registerPartnerRoutes } from "./routes/partner";
import { registerCustomerPortalRoutes } from "./routes/customer-portal";
import { registerAdminServicesRoutes } from "./routes/admin-services";
import { registerAdminHostingRoutes } from "./routes/admin-hosting";
import { registerAdminWaasRoutes } from "./routes/admin-waas";
import { registerMcpRoutes } from "./routes/mcp-router";
import { registerAdminTrackingConfigRoutes } from "./routes/admin-tracking-config";
import { registerAdminReferralReportRoutes } from "./routes/admin-referral-report";
import { registerAdminSearchAnalyticsRoutes } from "./routes/admin-search-analytics";
import { registerAdminSearchContentRoutes } from "./routes/admin-search-content";
import { registerAdminSearchMerchandisingRoutes } from "./routes/admin-search-merchandising";
import { registerAdminConnectorRoutes } from "./routes/admin-connectors";
import { registerConnectorWebhookRoutes } from "./routes/webhooks-connector";
import { registerMarketplaceWebhookRoutes } from "./routes/marketplace-webhooks";
import { registerAdminModulesRoutes } from "./routes/admin-modules";
import { registerLaunchChecklistRoutes } from "./routes/admin-launch-checklist";
import { registerAdminMatrixcoreModulesHealthRoutes } from "./routes/admin-matrixcore-modules-health";
import { registerDriftKonsollRoutes } from "./routes/drift-konsoll";
import { registerAdminCacheStatsRoutes } from "./routes/admin-cache-stats";
import { registerObservabilityAdminRoutes } from "./routes/observability-admin";
import { registerObservabilityPublicRoutes } from "./routes/observability-public";
import { registerAdminI18nTranslateRoutes } from "./routes/admin-i18n-translate";
import { registerAdminStorefrontV1FailuresRoutes } from "./routes/admin-storefront-v1-failures";
import { registerMarketingOrchestrationRoutes } from "./routes/marketing-orchestration";
import { registerCheckoutRoutes } from "./routes/checkout";
import { registerBnplRoutes } from "./routes/bnpl";
import { registerCheckoutMigrationRoutes } from "./routes/checkout-migration";
import { registerCheckoutMembershipRoutes } from "./routes/checkout-membership";
import { registerEngineApiRoutes } from "./routes/engine-api";
import { registerMcpRoutes } from "./routes/mcp";
import { registerCreativeStudioRoutes } from "./routes/creative-studio";
import { registerStudioRoutes } from "./routes/studio";
import { registerAdTrackingRoutes } from "./routes/ad-tracking";
import { registerAdsPartnerReportRoutes } from "./routes/ads-partner-reports";
import { registerCreativeIntelligenceRoutes } from "./routes/creative-intelligence";
import { registerCampaignPageRoutes } from "./routes/campaign-pages";
import { registerAutopilotRoutes } from "./routes/autopilot";
import { registerAutomationSuggestionRoutes } from "./routes/automation-suggestions";
import { registerAiPulseRoutes } from "./routes/ai-pulse";
import { registerIncomeForecastRoutes } from "./routes/income-forecast";
import { registerWorkflowRoutes } from "./routes/workflows";
import { registerScheduleRunRoutes } from "./routes/schedule-runs";
import { registerDriftskoAlertRoutes } from "./routes/driftsko-alerts";
import { registerContentExperimentRoutes } from "./routes/content-experiments";
import { registerAiVisibilityRoutes } from "./routes/ai-visibility";
import { registerBrandbookRoutes } from "./routes/brandbook";
import { registerCommunicationLogRoutes } from "./routes/communication-log";
import emailTemplateRoutes from "./routes/email-templates";
import emailRecClickRoutes from "./routes/email-rec-click";
import smsTemplateRoutes from "./routes/sms-templates";
import { registerSetupRoutes } from "./routes/setup";
import { registerFrontsRoutes } from "./routes/fronts";
import { registerAdminTemaerRoutes } from "./routes/admin-temaer";
import { registerDesignProgressAdminRoutes } from "./routes/design-progress-admin";
import { registerThemesRoutes } from "./routes/themes";
import { registerTenantBillingRoutes } from "./routes/tenant-billing";
import { registerStorefrontV1Routes } from "./routes/storefront-v1";
import { registerCdpPublicRoutes } from "./routes/cdp";
import { registerAdminCdpRoutes } from "./routes/admin-cdp";
import { registerAdminCdpActivationRoutes } from "./routes/admin-cdp-activation";
import { registerAdminCdpHoldbackRoutes } from "./routes/admin-cdp-holdback";
import { registerAdminEdgeGateRoutes } from "./routes/admin-edge-gate";
import { registerInternalEdgeGateRoutes } from "./routes/internal-edge-gate";
import { ensureEdgeGateTables } from "./services/edge-gate/ensure-tables";
import { registerAdminCdpV2Routes } from "./routes/admin-cdp-v2";
import { registerAdminCdpMvp1Routes } from "./routes/admin-cdp-mvp1";
import { registerAdminCdpIdentityRoutes } from "./routes/admin-cdp-identity";
import { registerAdminLiveShoppingRoutes } from "./routes/admin-live-shopping";
import { registerAffiliatePostbackRoutes } from "./routes/affiliate-postback";
import { ensureLiveShoppingTables } from "./services/live-shopping-ensure";
import { registerConversionConfigRoutes } from "./routes/conversion-config";
import { registerDesignSlotsAdminRoutes } from "./routes/design-slots-admin";
import { registerQuizFunnelReportRoutes } from "./routes/quiz-funnel-report";
import { registerAdminSurveysRoutes } from "./routes/admin-surveys";
import { registerAdminBookingRoutes } from "./routes/admin-booking";
import { registerAdminRestaurantKitchenRoutes } from "./routes/admin-restaurant-kitchen";
import { registerAdminBookingDiningRoutes } from "./routes/admin-booking-dining";
import { registerAdminBookingAutoRefundsRoutes } from "./routes/admin-booking-auto-refunds";
import { registerAdminCalendarSyncRoutes } from "./routes/admin-calendar-sync";
import { registerCalendarSyncWebhookRoutes } from "./routes/calendar-sync-webhook";
import { registerAdminMobileAppRoutes } from "./routes/admin-mobile-app";
import { registerAdminMobileVersionRoutes } from "./routes/admin-mobile-version";
import { registerWellKnownAppLinksRoutes } from "./routes/well-known-app-links";
import { registerAdminEventsRoutes } from "./routes/admin-events";
import { registerStorefrontBookingEventsRoutes } from "./routes/storefront-booking-events";
import { registerAdminUnifiedOrdersRoutes } from "./routes/admin-unified-orders";
import { registerAdminSurveyReportRoutes } from "./routes/admin-survey-report";
import { registerAdminAiPromptsRoutes } from "./routes/admin-ai-prompts";
import { registerStorefrontSurveysRoutes } from "./routes/storefront-surveys";
import { registerStorefrontSurveyOffersRoutes } from "./routes/storefront-survey-offers";
import { registerAdminSurveyApprovalRoutes } from "./routes/admin-survey-approvals";
import { registerAdminSurveyResponseFlagRoutes } from "./routes/admin-survey-response-flags";
import { registerFrontFeaturesAdminRoutes } from "./routes/front-features-admin";
import {
  registerAdminStorefrontDeployRoutes,
  registerStorefrontDeployBootstrapRoute,
} from "./routes/admin-storefront-deploy";
import { registerAdminLegacyForwardsRoutes } from "./routes/admin-legacy-forwards";
import { registerAdminLegacySunsetRoutes } from "./routes/admin-legacy-sunset";
import { registerI18nRoutes } from "./routes/i18n";
import { registerFeatureTogglesAdminRoutes } from "./routes/feature-toggles-admin";
import { registerStoreImportRoutes } from "./routes/store-import";
import { frontMiddleware } from "./middleware/front";
import { tenantRateLimit } from "./middleware/tenant-rate-limit";
import { ensureDefaultFront } from "./storage/fronts";

// Task #539 — Storefront kjører på et eget domene/deployment, så
// `/api/storefront/v1/*` MÅ tåle cross-origin-requests fra fronten.
// Vi bygger en deterministisk allow-list som leses av både preflight-
// håndteringen og den per-request response-CORS-headeren.
//
// Konfig:
//   STOREFRONT_ALLOWED_ORIGINS = "https://royal-tan.no,https://staging.royal-tan.no"
// I dev (NODE_ENV !== "production") tillater vi i tillegg `*` for å
// gjøre lokal utvikling smertefri. Cookies / credentials eksponeres
// IKKE — kontrakten er stateless og bruker `X-Front-Slug` istedenfor
// session, så vi trenger ikke `Access-Control-Allow-Credentials`.
const STOREFRONT_PATH_PREFIX = "/api/storefront/v1/";
const STOREFRONT_PATH_EXACT = "/api/storefront/v1";
// Task #2300 — CDP-public-API kjøres fra storefront-domener og må tåle
// CORS på samme allow-list som storefront-kontrakten.
const CDP_PATH_PREFIX = "/api/v1/cdp/";
const CDP_PATH_EXACT = "/api/v1/cdp";

function parseStorefrontAllowedOrigins(): string[] {
  const raw = process.env.STOREFRONT_ALLOWED_ORIGINS || "";
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

function isStorefrontRequest(req: Request): boolean {
  return (
    req.path === STOREFRONT_PATH_EXACT ||
    req.path.startsWith(STOREFRONT_PATH_PREFIX) ||
    req.path === CDP_PATH_EXACT ||
    req.path.startsWith(CDP_PATH_PREFIX)
  );
}

// Task #558 — Partner-portalen kjører som egen Vite-app som deployes på
// egen subdomene (f.eks. `partner.vitapura.no`). Den må kunne snakke med
// admin-API-et med credentials (cookie-basert sesjon), så vi trenger:
//   - en CORS-allow-list av betrodde partner-origins (env), og
//   - `Access-Control-Allow-Credentials: true` i responsen.
// Cookien er allerede scoped til `Domain=` via `PARTNER_COOKIE_DOMAIN`
// (se `setupPartnerPortalSession`); CORS-en her åpner _hentingen_ av
// den fra et annet origin enn API-vertsnavnet.
const PARTNER_PATH_PREFIX = "/api/partner/";
const PARTNER_PATH_EXACT = "/api/partner";

function parsePartnerAllowedOrigins(): string[] {
  const raw = process.env.PARTNER_ALLOWED_ORIGINS || "";
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

function isPartnerRequest(req: Request): boolean {
  return req.path === PARTNER_PATH_EXACT || req.path.startsWith(PARTNER_PATH_PREFIX);
}

function applyPartnerCorsHeaders(req: Request, res: Response): void {
  const origin = typeof req.headers.origin === "string" ? req.headers.origin : "";
  const allowList = parsePartnerAllowedOrigins();
  const isDev = process.env.NODE_ENV !== "production";

  let allowOrigin: string | null = null;
  if (origin && allowList.includes(origin)) {
    allowOrigin = origin;
  } else if (isDev && origin) {
    // Dev-modus: speil enhver Origin slik at lokal Vite-portal på
    // f.eks. http://localhost:5182 kan kalle admin på :5000.
    allowOrigin = origin;
  }

  if (allowOrigin) {
    res.setHeader("Access-Control-Allow-Origin", allowOrigin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type,X-Front-Slug,X-Front-Id,Authorization",
  );
  res.setHeader("Access-Control-Max-Age", "600");
}

// Eksportert for tester (`server/routes/partner.subdomain-auth.test.ts`).
export function partnerCors(req: Request, res: Response, next: NextFunction) {
  if (!isPartnerRequest(req)) return next();
  applyPartnerCorsHeaders(req, res);
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
}

// Task #954 — Single-source-of-truth for partner-portalens middleware-
// wiring. Brukes både av `registerRoutes` og av integrasjonstesten i
// `server/routes/partner.subdomain-auth.test.ts`. Hvis noen fjerner
// `partnerCors`-linjen her vil testen feile.
export function registerPartnerMiddleware(app: Express): void {
  setupPartnerPortalSession(app);
  app.use(partnerCors);
}

function applyStorefrontCorsHeaders(req: Request, res: Response): void {
  const origin = typeof req.headers.origin === "string" ? req.headers.origin : "";
  const allowList = parseStorefrontAllowedOrigins();
  const isDev = process.env.NODE_ENV !== "production";

  let allowOrigin: string | null = null;
  if (origin && allowList.includes(origin)) {
    allowOrigin = origin;
  } else if (isDev && origin) {
    // Dev-modus: speil enhver Origin slik at lokal Vite-front på
    // f.eks. http://localhost:5181 kan kalle admin på :5000.
    allowOrigin = origin;
  } else if (!origin && allowList.length > 0) {
    // Server-til-server-kall (ingen Origin-header) — la headeren stå
    // tom, dette er ikke et CORS-scenario.
  }

  if (allowOrigin) {
    res.setHeader("Access-Control-Allow-Origin", allowOrigin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type,X-Front-Slug,X-Front-Id,Authorization",
  );
  res.setHeader("Access-Control-Max-Age", "600");
}

function storefrontCors(req: Request, res: Response, next: NextFunction) {
  if (!isStorefrontRequest(req)) return next();
  applyStorefrontCorsHeaders(req, res);
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
}

// Eksportert for tester (`server/routes/partner.subdomain-auth.test.ts`).
export function csrfProtection(req: Request, res: Response, next: NextFunction) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return next();
  }
  // Task #539 — storefront-kontrakten er CORS-eksponert og stateless;
  // CSRF-vernet (som er bygget for samme-opprinnelses session-cookies)
  // er ikke relevant og ville blokkert legitime cross-origin POST-er.
  if (req.path === STOREFRONT_PATH_EXACT || req.path.startsWith(STOREFRONT_PATH_PREFIX)) {
    return next();
  }
  if (req.path.startsWith('/api/woo/webhook') || req.path.startsWith('/api/webhooks/') || req.path.startsWith('/api/v1/') || req.path.startsWith('/api/auth/magic/') || req.path.startsWith('/v1/')) {
    return next();
  }
  // Task #558 — Partner-portalen kjører cross-origin fra egen subdomene
  // (f.eks. `partner.vitapura.no`). Når Origin er på allow-listen for
  // partner-CORS er den eksplisitt betrodd, og credentials beskyttes av
  // den isolerte partner-cookien (ikke admin-cookien). Da hopper vi
  // over den samme-opprinnelses-CSRF-sjekken som ville blokkert legitime
  // POST-er fra partner-domenet.
  if (isPartnerRequest(req)) {
    const origin = req.headers.origin;
    if (typeof origin === "string" && parsePartnerAllowedOrigins().includes(origin)) {
      return next();
    }
  }
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin && host) {
    try {
      const originUrl = new URL(origin);
      const originHostname = originUrl.hostname;
      const hostHostname = host.split(":")[0];
      if (originHostname !== hostHostname) {
        const replitDomains = process.env.REPLIT_DOMAINS || process.env.REPLIT_DEV_DOMAIN || "";
        const isReplitOrigin = replitDomains.split(",").some(d => {
          const domain = d.trim();
          return domain && (originHostname === domain || originHostname.endsWith("." + domain));
        });
        if (!isReplitOrigin) {
          return res.status(403).json({ error: "Forbidden: Cross-origin request" });
        }
      }
    } catch {
      return res.status(403).json({ error: "Forbidden: Invalid origin" });
    }
  }
  return next();
}

async function ensurePerformanceIndexes(): Promise<void> {
  const indexes = [
    sql`CREATE INDEX IF NOT EXISTS idx_page_views_visitor_created ON page_views(visitor_id, created_at)`,
    sql`CREATE INDEX IF NOT EXISTS idx_page_views_session_created ON page_views(session_id, created_at)`,
    sql`CREATE INDEX IF NOT EXISTS idx_page_views_visitor_id ON page_views(visitor_id)`,
    sql`CREATE INDEX IF NOT EXISTS idx_funnel_events_step_created ON funnel_events(step, created_at)`,
    sql`CREATE INDEX IF NOT EXISTS idx_conversions_visitor_created ON conversions(visitor_id, created_at)`,
    sql`CREATE INDEX IF NOT EXISTS idx_orders_phone_created ON orders(phone, created_at)`,
    sql`CREATE INDEX IF NOT EXISTS idx_orders_email ON orders(email)`,
    sql`CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone)`,
    sql`CREATE INDEX IF NOT EXISTS idx_pending_conversions_status ON pending_conversions(status)`,
    sql`CREATE INDEX IF NOT EXISTS idx_sessions_visitor_lastseen ON sessions(visitor_id, last_seen DESC)`,
    sql`CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status)`,
    sql`CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at)`,
    // Multi-front isolasjon: brukere filtreres ofte på front_id i admin-API
    // (faktura/betaling/ordre). Lagt til etter ensureUsersFrontIdColumn.
    sql`CREATE INDEX IF NOT EXISTS idx_users_front_id ON users(front_id)`,
    // Audit-log composite-indekser (speiler shared/schema/system.ts), tegnes
    // her også fordi ensure-stien er den eneste som er garantert kjørt mot
    // prod-DB-en (Drizzle push krever manuell godkjenning ved DDL-endringer).
    sql`CREATE INDEX IF NOT EXISTS audit_logs_entity_lookup_idx ON audit_logs(entity_type, entity_id, created_at DESC)`,
    sql`CREATE INDEX IF NOT EXISTS audit_logs_action_entity_created_idx ON audit_logs(action, entity_type, created_at DESC)`,
  ];

  await Promise.all(indexes.map(async (idx) => {
    try {
      await db.execute(idx);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (!message.includes('already exists')) {
        logger.error("Indexes", "Failed to create index", { error: message });
      }
    }
  }));
  logger.info("Indexes", "Performance indexes verified");
}

async function ensureRetryCountColumn(): Promise<void> {
  try {
    await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS retry_count INTEGER DEFAULT 0`);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (!message.includes('already exists')) {
      logger.error("Schema", "Failed to add retry_count column", { error: message });
    }
  }
}

// Task #332: legg til front_id på users så vi kan binde admin-brukere til
// en spesifikk front og hindre kryss-front-tilgang i faktura/betalings-API.
async function ensureUsersFrontIdColumn(): Promise<void> {
  try {
    await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS front_id VARCHAR`);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (!message.includes('already exists')) {
      logger.error("Schema", "Failed to add users.front_id column", { error: message });
    }
  }
}

// Task #1668 — Per-admin UI-språk-preferanse for admin-grensesnittet.
// Idempotent ALTER så db:push ikke kreves manuelt for å rulle ut feltet.
async function ensureUsersPreferredLocaleColumn(): Promise<void> {
  try {
    await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_locale VARCHAR(8)`);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (!message.includes('already exists')) {
      logger.error("Schema", "Failed to add users.preferred_locale column", { error: message });
    }
  }
}

async function ensureLoyaltySchemaOnce(): Promise<void> {
  try {
    const { ensureLoyaltyProgramColumns } = await import("./services/loyalty-ensure");
    await ensureLoyaltyProgramColumns();
  } catch {
    // ensure-funksjonen logger selv
  }
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  setupAuth(app);
  // Task #558 / #954 — Isolert partner-sesjon + CORS for partner-portalen
  // monteres som én helper slik at testen i
  // `server/routes/partner.subdomain-auth.test.ts` deler nøyaktig samme
  // wiring; en regresjon der noen fjerner `partnerCors` her vil bryte
  // testen.
  registerPartnerMiddleware(app);
  // Task #539 — CORS for storefront-kontrakten må monteres FØR
  // csrfProtection slik at OPTIONS-preflighten avsluttes (204) før den
  // når noen ruter.
  app.use(storefrontCors);
  app.use(csrfProtection);

  await ensureUsersFrontIdColumn();
  await ensureUsersPreferredLocaleColumn();
  await seedSuperAdmin();
  await seedAdminKaisa();
  await ensureRetryCountColumn();
  await ensurePerformanceIndexes();
  await ensureLoyaltySchemaOnce();

  // Task #483 — Sørg for at provisjonerings-kolonner finnes på `fronts` FØR vi
  // kjører ensureDefaultFront / front-resolver, ellers feiler select på rader som
  // refererer kolonnene i shared/schema.
  try {
    const frontsStore = await import("./storage/fronts");
    await frontsStore.ensureFrontProvisioningColumns();
    logger.info("Fronts", "Provisioning columns verified");
  } catch (err: unknown) {
    logger.error("Fronts", "ensureFrontProvisioningColumns failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Task #2003 (RR-1) — sørg for at withdrawal_requests har de nye
  // retur-skjema-kolonnene og at return_fraud_signals-tabellen finnes
  // før routes/scheduler-jobber leser/skriver mot dem.
  try {
    const { ensureReturnFundament } = await import("./services/return-fraud-ensure");
    await ensureReturnFundament();
    logger.info("ReturnFundament", "withdrawal_requests + return_fraud_signals verified");
  } catch (err: unknown) {
    logger.error("ReturnFundament", "ensureReturnFundament failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Task #910 — sørg for at storefront_health_probes-tabellen finnes
  // (live-statussjekken skriver dit hver tikk og admin-panelet leser
  // tidslinje + uptime). Egen try/catch så et tabell-problem ikke
  // forhindrer resten av oppstarten.
  try {
    const frontsStore = await import("./storage/fronts");
    await frontsStore.ensureStorefrontHealthProbesTable();
    logger.info("StorefrontHealth", "storefront_health_probes verified");
  } catch (err: unknown) {
    logger.error("StorefrontHealth", "ensureStorefrontHealthProbesTable failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Task #741 — sørg for at source_platform/source_id-kolonner finnes på
  // products/customers/orders + at store_import_jobs-tabellen finnes.
  try {
    const { ensureStoreImportColumns } = await import("./services/store-import/ensure-columns");
    await ensureStoreImportColumns();
    logger.info("StoreImport", "Source columns + jobs table verified");
  } catch (err: unknown) {
    logger.error("StoreImport", "ensureStoreImportColumns failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Task #2734 — Engangs-backfill av
  // `product_channel_assignments.rejected_first_seen_at` for eksisterende
  // avviste oppføringer som var rejected før kolonnen ble innført (#2724).
  // Idempotent: oppdaterer kun rader hvor kolonnen er NULL.
  try {
    const { ensureRejectedFirstSeenBackfill } = await import("./services/channels/rejected-first-seen-backfill");
    await ensureRejectedFirstSeenBackfill();
  } catch (err: unknown) {
    logger.error("RejectedFirstSeenBackfill", "ensureRejectedFirstSeenBackfill failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Task #1106 — sørg for at orders.reorder_invitation_id finnes (FK til
  // reorder_invitations) før noen kjører select() mot orders-tabellen via
  // schemaet, ellers feiler scheduler-jobber som spør på alle ordre-felt.
  try {
    const { ensureReorderOrdersLink } = await import("./services/reorder-orders-ensure");
    await ensureReorderOrdersLink();
  } catch (err: unknown) {
    logger.error("ReorderOrdersEnsure", "ensureReorderOrdersLink failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Task #537 — Sørg for at `disabled_message`-kolonnen finnes på
  // `front_feature_flags`. Idempotent (ADD COLUMN IF NOT EXISTS).
  try {
    const { ensureFrontFeatureDisabledMessageColumn } = await import("./services/front-features");
    await ensureFrontFeatureDisabledMessageColumn();
    // Task #783 — opprett feature_toggles-tabellene ved oppstart (idempotent).
    const { ensureFeatureTogglesTables, backfillFromLegacyFrontFlags } = await import("./services/feature-toggles");
    await ensureFeatureTogglesTables();
    // Task #783 — engang-migrasjon av front_feature_flags inn i den nye
    // feature_toggles-tabellen. Idempotent (NOT EXISTS-skjerming).
    const bf = await backfillFromLegacyFrontFlags();
    if (bf.migrated > 0) {
      logger.info("FeatureToggles", `Migrert ${bf.migrated} legacy front-flagg til feature_toggles`);
    }
  } catch (err: unknown) {
    logger.error("FrontFeatures", "ensureFrontFeatureDisabledMessageColumn failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Task #2294 — Sørg for at multi-tenant-kolonnene finnes på fronts/products/
  // customers FØR ensureDefaultFront (som selecter via Drizzle-schemaet og
  // ville krasje om kolonnene mangler). Idempotent ALTER ... IF NOT EXISTS.
  try {
    const { ensureMultiTenantColumns } = await import("./services/multi-tenant-columns");
    await ensureMultiTenantColumns();
    logger.info("MultiTenant", "Schema columns verified");
    // Task #2867 — RLS-policy + tenant_id-kolonner på de mest
    // sensitive tabellene. Kjøres ALLTID, men FORCE-flagget styres
    // av RLS_ENFORCED-env (default permissive).
    const { ensureTenantRlsPolicies } = await import("./services/tenant-rls-ensure");
    await ensureTenantRlsPolicies();
    // Task #2488 — sørg for at nye DSR-felter (tenant_id / acked_at /
    // export_object_path / export_expires_at) finnes før Drizzle-select.
    const { ensureDsrColumns } = await import("./services/gdpr/ensure-columns");
    await ensureDsrColumns();
    // Task #2301 — Sørg for capability- og checkout-sesjon-tabellene
    // FØR vi rører front-resolveren / multi-tenant-bootstrap.
    const { ensureFrontCapabilitiesTable } = await import("./services/front-capabilities");
    await ensureFrontCapabilitiesTable();
    const { ensureCheckoutSessionTables } = await import("./services/post-checkout-upsell/service");
    await ensureCheckoutSessionTables();
    // Task #2697 — sørg for at SP-nøkkel-tabellen finnes før første ACS-callback
    // forsøker å hente/generere en SP-nøkkel for å dekryptere EncryptedAssertion.
    const { ensureSsoSpKeysTable } = await import("./services/sso-sp-keys");
    await ensureSsoSpKeysTable();
    // Task #2755 — Modul J: compliance-tabeller + tenants.data_residency_region.
    const { ensureComplianceTables } = await import("./services/compliance/ensure-columns");
    await ensureComplianceTables();
    const { seedDpaTemplates } = await import("./services/compliance/dpa");
    await seedDpaTemplates();
    logger.info("FrontCapabilities", "Capability tables verified");
  } catch (err: unknown) {
    logger.error("MultiTenant", "ensureMultiTenantColumns failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Sett opp default-front + backfill av frontId. Idempotent.
  try {
    const result = await ensureDefaultFront();
    logger.info("Fronts", `Default front ready: ${result.frontId}${result.created ? " (created)" : ""}`);
  } catch (err: unknown) {
    logger.error("Fronts", "ensureDefaultFront failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Task #2294 — Multi-tenant fundament. Hefner Holdings tenant + Ditt Selskap
  // AS org + Ditt Selskap/Ditt Produkt brands + assortment + sharing-policy +
  // backfill av denormaliserte felter. Idempotent.
  try {
    const { ensureMultiTenantBootstrap } = await import("./services/multi-tenant-bootstrap");
    const mt = await ensureMultiTenantBootstrap();
    logger.info("MultiTenant", "Bootstrap complete", {
      tenantId: mt.tenantId,
      created: mt.created,
      frontsLinked: mt.frontsLinked,
      productsBackfilled: mt.productsBackfilled,
      customersBackfilled: mt.customersBackfilled,
      ordersBackfilled: mt.ordersBackfilled,
      assortmentsCreated: mt.assortmentsCreated,
      policiesInstalled: mt.policiesInstalled,
    });
  } catch (err: unknown) {
    logger.error("MultiTenant", "ensureMultiTenantBootstrap failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Task #2978 (DB T-C) — Hot-tabell-indekser med CONCURRENTLY for å
  // unngå tabell-lås i prod. Speiler indeks-deklarasjonene i
  // shared/schema/*.ts. MÅ kjøres utenfor transaksjon.
  try {
    const { ensureHotIndexes } = await import("./services/ensure-hot-indexes");
    const result = await ensureHotIndexes();
    logger.info("HotIndexes", "ensured", result);
  } catch (err: unknown) {
    logger.error("HotIndexes", "ensureHotIndexes failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Task #2489 — Observability + cost-attribution. Idempotent CREATE TABLE
  // IF NOT EXISTS speiler shared/schema/observability.ts.
  try {
    const { ensureObservabilityTables } = await import("./services/observability/ensure-tables");
    await ensureObservabilityTables();
    logger.info("Observability", "Tables ensured");
  } catch (err: unknown) {
    logger.error("Observability", "ensureObservabilityTables failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Task #2300 — CDP MVP. Idempotent CREATE TABLE IF NOT EXISTS for fresh DB-er.
  try {
    const { ensureCdpTables } = await import("./services/cdp/ensure-tables");
    await ensureCdpTables();
    logger.info("CDP", "Tables ensured");
  } catch (err: unknown) {
    logger.error("CDP", "ensureCdpTables failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Task #2372 — Lønnsomhetsmotor Fase 1. Idempotent CREATE TABLE +
  // backfill av cogs/abo-rader fra products + product_economics.
  try {
    const { ensureProfitEngineTables, backfillProfitEngineFromExisting } = await import(
      "./services/profit-engine/ensure-tables"
    );
    await ensureProfitEngineTables();
    await backfillProfitEngineFromExisting();
    // Task #2373 — Fase 2: snapshot-tabell + ekstra ordre-/linje-kolonner.
    const { ensureOrderEconomicsTables } = await import(
      "./services/profit-engine/ensure-order-economics-tables"
    );
    await ensureOrderEconomicsTables();
    // Task #2375 — Fase 4: unified prisliste-tabeller. MÅ ligge i Drizzle
    // (#2381 destruktiv-drift-guard) — speilet i shared/schema/unified-pricing.ts.
    const { ensureUnifiedPricingTables } = await import(
      "./services/profit-engine/ensure-unified-pricing"
    );
    await ensureUnifiedPricingTables();
    logger.info("ProfitEngine", "Tables ensured + backfill done");
  } catch (err: unknown) {
    logger.error("ProfitEngine", "ensure/backfill failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Task #2324 — Migrer eksisterende cdp_destinations.credentials JSON
  // inn i SecretStore (kryptert), sett credentials_ref. Idempotent og
  // fire-and-forget så boot ikke blokkeres.
  void (async () => {
    try {
      const { migrateCdpDestinationCredentials } = await import("./services/cdp/destination-credentials");
      const report = await migrateCdpDestinationCredentials();
      if (report.scanned > 0) {
        logger.info("CDP", "destination credentials migration", report);
      }
    } catch (err: unknown) {
      logger.error("CDP", "migrateCdpDestinationCredentials failed", { error: err instanceof Error ? err.message : String(err) });
    }
  })();

  // Task #2296 — PIM + DAM kolonner og tabeller. Idempotent.
  try {
    const { ensurePimDamSchema } = await import("./services/pim-dam-ensure");
    await ensurePimDamSchema();
    logger.info("PIM/DAM", "Schema verified");
  } catch (err: unknown) {
    logger.error("PIM/DAM", "ensurePimDamSchema failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Task #2301 — Backfill capabilities for eksisterende fronter som ikke har
  // noen rader i `front_capabilities`. Hint = har fronten checkout-feature i
  // `front_feature_flags`? → "webshop", ellers "website".
  try {
    const { backfillFrontCapabilitiesIfMissing } = await import("./services/front-capabilities");
    const { db } = await import("./db");
    const { fronts, frontFeatureFlags } = await import("@shared/schema");
    const { eq, and } = await import("drizzle-orm");
    const allFronts = await db.select({ id: fronts.id }).from(fronts);
    let backfilled = 0;
    for (const f of allFronts) {
      const checkoutRow = await db
        .select({ id: frontFeatureFlags.id })
        .from(frontFeatureFlags)
        .where(and(eq(frontFeatureFlags.frontId, f.id), eq(frontFeatureFlags.featureKey, "checkout")))
        .limit(1);
      const hasCheckoutFeature = checkoutRow.length > 0;
      try {
        await backfillFrontCapabilitiesIfMissing(f.id, { hasCheckoutFeature });
        backfilled += 1;
      } catch (innerErr) {
        logger.warn("FrontCapabilities", "Backfill iteration failed", {
          frontId: f.id,
          error: innerErr instanceof Error ? innerErr.message : String(innerErr),
        });
      }
    }
    logger.info("FrontCapabilities", "Backfill scan complete", { fronts: allFronts.length, processed: backfilled });
  } catch (err: unknown) {
    logger.error("FrontCapabilities", "Backfill scan failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Task #2175 — Rydd vekk SSL-/domene-test-fronter (deaktiver, ikke slett —
  // FK-er fra historiske ordre må bevares) og fjern front_feature_flags-rader
  // som dupliserer katalog-defaulten. Begge er idempotente.
  try {
    const frontsStore = await import("./storage/fronts");
    const cleanup = await frontsStore.cleanupSslTestFronts();
    if (cleanup.deactivated > 0) {
      logger.info("Fronts", `Deaktiverte ${cleanup.deactivated} SSL-test-front(er)`, {
        slugs: cleanup.matchedSlugs,
      });
    }
    const pruned = await frontsStore.pruneRedundantFrontFeatureFlags();
    if (pruned.removed > 0) {
      logger.info("FrontFeatures", `Pruned ${pruned.removed} redundante feature-flag-rader`, {
        perKey: pruned.perKey,
      });
    }
  } catch (err: unknown) {
    logger.error("Fronts", "Task #2175 cleanup failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Task #1050 — Backfill `product_reviews.product_slug` for gamle rader
  // der ordren entydig peker på ett produkt. Idempotent (UPDATE ... WHERE
  // product_slug IS NULL), så gjentatte oppstart er no-op etter første
  // vellykkede kjøring. Lar storefront-aggregatoren lese slugen direkte
  // i stedet for å COALESCE-e mot `order_items` per request.
  try {
    const { backfillReviewProductSlugs } = await import("./services/review-product-slug-backfill");
    const { updated, remainingNull } = await backfillReviewProductSlugs();
    if (updated > 0 || remainingNull > 0) {
      logger.info(
        "Reviews",
        `Backfilled product_slug på ${updated} anmeldelse(r); ${remainingNull} rader uten slug gjenstår (multi-produkt-ordre eller mangler order_id)`,
      );
    }
  } catch (err: unknown) {
    logger.error("Reviews", "backfillReviewProductSlugs failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Task #480 — EN-GANG backfill av front_users for eksisterende admin/superadmin.
  // Beskyttet av system_settings-flagg (`front_users_backfill_done_at`) slik at
  // re-oppstart ikke kan eskalere senere opprettede viewer/editor/marketer
  // til "owner". Se `backfillFrontUsersForExistingAdmins` for sikkerhetsdetaljer.
  try {
    const frontsStore = await import("./storage/fronts");
    const { inserted, skipped } = await frontsStore.backfillFrontUsersForExistingAdmins();
    if (skipped) {
      logger.info("FrontUsers", "Backfill allerede kjørt — hopper over (en-gang-migrasjon)");
    } else if (inserted > 0) {
      logger.info("FrontUsers", `Backfilled ${inserted} admin↔front-tildelinger (en-gang)`);
    }
  } catch (err: unknown) {
    logger.error("FrontUsers", "backfillFrontUsersForExistingAdmins failed", { error: err instanceof Error ? err.message : String(err) });
  }

  // Per-request front-resolver. Setter `req.front`. Må komme før routes.
  app.use(frontMiddleware);
  // Task #2866 — Tell API-kall + respons-bytes pr. tenant for
  // storefront-/CDP-trafikk. Må stå ETTER frontMiddleware slik at
  // `req.front` er satt før vi sjekker tenantId.
  const { storefrontApiMeter } = await import("./middleware/storefront-api-meter");
  app.use(storefrontApiMeter);

  // Task #486 — per-front rate-limit (token-bucket / 60s) på admin-API.
  // Returnerer 429 + Retry-After. Hopper over for superadmin (ingen frontId
  // i session) og uautentiserte forespørsler.
  app.use("/api/admin", tenantRateLimit);

  // Task #527 — deprecation-warning forwarders. Vi merker legacy public-
  // endepunktene som er dekket av kontrakt v1 med RFC 8594-headere
  // (`Deprecation: true`, `Sunset`, `Link: rel="successor-version"`) og
  // logger en throttlet warning per (ip, path). Selve handler-en kjører
  // som før — vi BRYTER ingen klienter, vi bare ber dem migrere.
  //
  // Task #570 — De legacy public POST-endepunktene som KUN Ditt Produkt-fronten
  // brukte (`POST /api/order/create`, `POST /api/reviews`, `POST /api/consent`)
  // er fjernet. Ditt Produkt kjører nå utelukkende mot SDK + /api/storefront/v1/*,
  // og v1-handlerne kaller den interne logikken direkte (ingen callLegacy-
  // proxy lenger). Vi mounter `legacyGone` på de gamle URL-ene så eventuelle
  // glemte klienter får en tydelig 410 Gone med peker mot successor.
  {
    const { deprecationWarning, legacyGone } = await import("./middleware/deprecation");
    app.use("/api/articles", deprecationWarning({ successor: "/api/storefront/v1/articles" }));
    app.use("/api/categories", deprecationWarning({ successor: "/api/storefront/v1/categories" }));
    app.use("/api/cookie-banner", deprecationWarning({ successor: "/api/storefront/v1/cookie-banner" }));
    app.use("/api/order/create", legacyGone({
      successor: "/api/storefront/v1/checkout/submit",
      methods: ["POST"],
    }));
    app.use("/api/reviews", legacyGone({
      successor: "/api/storefront/v1/reviews",
      methods: ["POST"],
    }));
    app.use("/api/consent", legacyGone({
      successor: "/api/storefront/v1/consent",
      methods: ["POST"],
    }));
  }

  // Setup-wizard + multi-front CRUD.
  registerSetupRoutes(app);
  registerFrontsRoutes(app);
  registerAdminTemaerRoutes(app);
  registerThemesRoutes(app);
  
  // MatrixCore AI Studio (Web Builder) API
  app.use("/api/admin/studio", adminStudioRouter);
  
  // Task #774 — Designer-Oversikt: per-front design-fremdrift.
  registerDesignProgressAdminRoutes(app);

  // Task #487 — Storefront-kontrakt v1 + per-front feature toggling.
  registerStorefrontV1Routes(app);
  registerCdpPublicRoutes(app);
  registerAdminCdpRoutes(app);
  registerAdminCdpActivationRoutes(app);
  registerAdminCdpHoldbackRoutes(app);
  // Task #3014 — start aktiverings-relay (abonnement på customerEventBus +
  // outbox-publisher). Idempotent og non-blocking.
  try {
    const { startActivationRelay } = await import("./services/cdp/activation-relay");
    startActivationRelay();
  } catch (err) {
    logger.warn("CDP", "kunne ikke starte aktiverings-relay", { error: err instanceof Error ? err.message : String(err) });
  }
  // Task #2864 — MatrixCORE Edge-gate (proxy-lag).
  await ensureEdgeGateTables();
  registerAdminEdgeGateRoutes(app);
  registerInternalEdgeGateRoutes(app);
  registerAdminCdpV2Routes(app);
  registerAdminCdpMvp1Routes(app);
  registerAdminCdpIdentityRoutes(app);
  registerConversionConfigRoutes(app);
  registerDesignSlotsAdminRoutes(app);
  registerQuizFunnelReportRoutes(app);
  // Undersøkelse-bygger og storefront-renderer.
  registerAdminSurveysRoutes(app);
  registerAdminSurveyReportRoutes(app);
  registerAdminAiPromptsRoutes(app);
  registerStorefrontSurveysRoutes(app);
  registerStorefrontSurveyOffersRoutes(app);
  registerAdminSurveyApprovalRoutes(app);
  registerAdminSurveyResponseFlagRoutes(app);
  registerFrontFeaturesAdminRoutes(app);
  // Task #2301 — Per-front capability-mix + post-checkout-upsell.
  try {
    const { registerFrontCapabilitiesAdminRoutes } = await import("./routes/front-capabilities-admin");
    registerFrontCapabilitiesAdminRoutes(app);
    const { registerPostCheckoutUpsellStorefrontRoutes } = await import("./routes/post-checkout-upsell-storefront");
    registerPostCheckoutUpsellStorefrontRoutes(app);
  } catch (err) {
    logger.error("FrontCapabilities", "Failed to register routes", { error: err instanceof Error ? err.message : String(err) });
  }
  // Task #575 — Drift kan endre storefront sin admin-base-URL fra UI-en
  // istedenfor å SSH-e inn. Public bootstrap-endepunktet leses av
  // storefront-prosessen ved oppstart hvis env ikke er satt direkte.
  registerAdminStorefrontDeployRoutes(app);
  // Task #585 — admin-API for å lese telemetri om v1→legacy forwarding.
  registerAdminLegacyForwardsRoutes(app);
  registerAdminLegacySunsetRoutes(app);
  registerStorefrontDeployBootstrapRoute(app);
  // Task #821 — Multi-valuta + multi-locale.
  try {
    const { ensureI18nColumns } = await import("./storage/i18n");
    await ensureI18nColumns();
  } catch (err: unknown) {
    logger.error("I18n", "ensureI18nColumns failed", { error: err instanceof Error ? err.message : String(err) });
  }
  registerI18nRoutes(app);
  // Task #783 — Funksjons-bryter 2.0 (storefront + admin-hubs + admin-sider).
  registerFeatureTogglesAdminRoutes(app);

  // Engine SDK — drop-in JS for eksterne tenants (Invoyo m.fl.). Serveres
  // fra `public/sdk/v1/*`. Egen mount så CDN-cache + CORS kan settes
  // separat fra resten av appen.
  {
    const path = await import("path");
    const expressMod = await import("express");
    const sdkDir = path.resolve(process.cwd(), "public", "sdk");
    app.use("/sdk", expressMod.default.static(sdkDir, {
      maxAge: "1h",
      etag: true,
      setHeaders: (res) => {
        res.setHeader("Cache-Control", "public, max-age=3600");
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      },
    }));
  }

  app.get("/api/config/tracking", (_req, res) => {
    res.json({
      googleAdsId: 'AW-798362272',
      googleTagId: 'G-D0N8CSE2CC',
      conversionLabel: process.env.GOOGLE_ADS_CONVERSION_LABEL || '',
    });
  });

  const CANONICAL_BASE_URL = process.env.PUBLIC_BASE_URL || 'https://betakaroten.plus';

  type SitemapGenerator = (baseUrl: string) => Promise<string>;
  const sitemapGenerators: Record<string, SitemapGenerator> = {
    'sitemap.xml': generateSitemapIndex,
    'sitemap-pages.xml': generatePagesSitemap,
    'sitemap-blog.xml': generateBlogSitemap,
    'sitemap-categories.xml': generateCategoriesSitemap,
    'sitemap-images.xml': generateImagesSitemap,
    'sitemap-video.xml': generateVideoSitemap,
    'sitemap-landing.xml': generateLandingSitemap,
  };

  for (const [filename, generator] of Object.entries(sitemapGenerators)) {
    app.get(`/${filename}`, asyncHandler(async (_req, res) => {
      const cached = getCachedSitemap(filename);
      if (cached) {
        res.set('Content-Type', 'application/xml; charset=utf-8');
        res.set('Cache-Control', 'public, max-age=600, s-maxage=600');
        return res.send(cached);
      }
      const xml = await generator(CANONICAL_BASE_URL);
      setCachedSitemap(filename, xml);
      res.set('Content-Type', 'application/xml; charset=utf-8');
      res.set('Cache-Control', 'public, max-age=600, s-maxage=600');
      res.send(xml);
    }));
  }

  // Task #515 — HTTP-01 ACME-challenge respons. Let's Encrypt forventer at
  // dette responderer på http://<domain>/.well-known/acme-challenge/<token>
  // med key authorization for tokenet. Ruten er offentlig (ingen auth), og
  // svarer 404 hvis tokenet ikke gjenkjennes — slik at andre /.well-known/-
  // ruter ikke fanges opp.
  app.get("/.well-known/acme-challenge/:token", asyncHandler(async (req, res) => {
    const { getAcmeChallengeResponse } = await import("./services/ssl-issuance-worker");
    const token = String(req.params.token ?? "");
    const keyAuthorization = getAcmeChallengeResponse(token);
    if (!keyAuthorization) {
      return res.status(404).type("text/plain").send("Not found");
    }
    res.setHeader("Cache-Control", "no-store");
    res.type("text/plain").send(keyAuthorization);
  }));

  app.get("/robots.txt", asyncHandler(async (_req, res) => {
    const cached = getCachedSitemap('robots.txt');
    if (cached) {
      res.set('Content-Type', 'text/plain; charset=utf-8');
      res.set('Cache-Control', 'public, max-age=3600');
      return res.send(cached);
    }
    const txt = await generateRobotsTxt(CANONICAL_BASE_URL);
    setCachedSitemap('robots.txt', txt);
    res.set('Content-Type', 'text/plain; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=3600');
    res.send(txt);
  }));

  const indexNowKey = getIndexNowKey();
  if (indexNowKey) {
    app.get(`/${indexNowKey}.txt`, (_req, res) => {
      res.set('Content-Type', 'text/plain; charset=utf-8');
      res.set('Cache-Control', 'public, max-age=86400');
      res.send(indexNowKey);
    });
  }

  app.get("/llms.txt", asyncHandler(async (_req, res) => {
    const cached = getCachedSitemap('llms.txt');
    if (cached) {
      res.set('Content-Type', 'text/markdown; charset=utf-8');
      res.set('Cache-Control', 'public, max-age=3600');
      return res.send(cached);
    }
    const txt = await generateLlmsTxt(CANONICAL_BASE_URL);
    setCachedSitemap('llms.txt', txt);
    res.set('Content-Type', 'text/markdown; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=3600');
    res.send(txt);
  }));

  app.get("/api/admin/seo-audit", requireAdmin, asyncHandler(async (_req, res) => {
    const result = await runFullAudit();
    res.json(result);
  }));

  app.post("/api/admin/seo-audit/fix/:checkId", requireAdmin, asyncHandler(async (req, res) => {
    const result = await fixCheck(req.params.checkId);
    res.json(result);
  }));

  app.post("/api/admin/indexnow/push-all", requireAdmin, asyncHandler(async (_req, res) => {
    const result = await pushAllSitemapUrls();
    res.json(result);
  }));

  app.get("/api/admin/indexnow/history", requireAdmin, asyncHandler(async (_req, res) => {
    res.json(getPushHistory());
  }));

  app.get("/api/admin/google-indexing/history", requireAdmin, asyncHandler(async (_req, res) => {
    const history = await getGoogleIndexingHistory(10);
    res.json(history);
  }));

  app.post("/api/admin/google-indexing/push-all", requireAdmin, asyncHandler(async (_req, res) => {
    const results = await pushAllArticlesToGoogleIndexing();
    const succeeded = results.filter(r => r.success).length;
    const failed = results.filter(r => !r.success).length;
    res.json({ total: results.length, succeeded, failed, results });
  }));

  app.get("/api/admin/ai-citations", requireAdmin, asyncHandler(async (_req, res) => {
    const { getAiCitationSummary } = await import("./ai-citation-monitor");
    const summary = await getAiCitationSummary();
    res.json(summary);
  }));

  app.post("/api/admin/ai-citations/run", requireAdmin, asyncHandler(async (_req, res) => {
    const { runAiCitationCheck } = await import("./ai-citation-monitor");
    const result = await runAiCitationCheck();
    res.json(result);
  }));

  app.get("/api/admin/cannibalization", requireAdmin, asyncHandler(async (_req, res) => {
    const { getCannibalizationSummary } = await import("./cannibalization-analyzer");
    const summary = await getCannibalizationSummary();
    res.json(summary);
  }));

  app.post("/api/admin/cannibalization/run", requireAdmin, asyncHandler(async (_req, res) => {
    const { runCannibalizationAnalysis } = await import("./cannibalization-analyzer");
    const result = await runCannibalizationAnalysis();
    res.json(result);
  }));

  app.post("/api/admin/cannibalization/:id/dismiss", requireAdmin, asyncHandler(async (req, res) => {
    const { dismissCannibalizationReport } = await import("./cannibalization-analyzer");
    await dismissCannibalizationReport(req.params.id);
    res.json({ success: true });
  }));

  app.get("/api/admin/content-roi-extended", requireAdmin, asyncHandler(async (req, res) => {
    const days = parseInt(req.query?.days as string) || 90;
    const { articles, orders, categories, contentCosts, pageViews } = await import("@shared/schema");
    const { eq, gte, sql, desc } = await import("drizzle-orm");
    const { db } = await import("./db");

    const since = new Date();
    since.setDate(since.getDate() - days);

    const publishedArticles = await db.select({
      id: articles.id,
      title: articles.title,
      slug: articles.slug,
      categoryId: articles.categoryId,
      publishedAt: articles.publishedAt,
      views: articles.views,
    }).from(articles).where(eq(articles.status, "published"));

    const completedOrders = await db.select({
      landingPage: orders.landingPage,
      orderValue: orders.orderValue,
      customerId: orders.customerId,
    }).from(orders).where(
      sql`${orders.status} = 'completed' AND ${orders.createdAt} >= ${since}`
    );

    const allCosts = await db.select({
      articleId: contentCosts.articleId,
      amountNok: contentCosts.amountNok,
    }).from(contentCosts);

    const allCategories = await db.select({
      id: categories.id,
      name: categories.name,
      slug: categories.slug,
    }).from(categories);

    const categoryMap = new Map(allCategories.map(c => [c.id, c]));

    const categoryStats: Record<string, {
      name: string;
      articles: number;
      totalCost: number;
      totalRevenue: number;
      totalConversions: number;
      uniqueCustomers: Set<string>;
    }> = {};

    for (const art of publishedArticles) {
      const catId = art.categoryId || "uncategorized";
      const cat = categoryMap.get(catId);
      if (!categoryStats[catId]) {
        categoryStats[catId] = {
          name: cat?.name || "Ukategorisert",
          articles: 0,
          totalCost: 0,
          totalRevenue: 0,
          totalConversions: 0,
          uniqueCustomers: new Set(),
        };
      }
      categoryStats[catId].articles++;

      const artCosts = allCosts.filter(c => c.articleId === art.id);
      categoryStats[catId].totalCost += artCosts.reduce((s, c) => s + (c.amountNok || 0), 0);

      const artOrders = completedOrders.filter(o =>
        o.landingPage && (
          o.landingPage.includes(art.slug) ||
          o.landingPage === `/${art.slug}`
        )
      );
      categoryStats[catId].totalConversions += artOrders.length;
      categoryStats[catId].totalRevenue += artOrders.reduce((s, o) => s + (o.orderValue || 0), 0);
      for (const o of artOrders) {
        if (o.customerId) categoryStats[catId].uniqueCustomers.add(o.customerId);
      }
    }

    const categoryRoi = Object.entries(categoryStats).map(([catId, stats]) => {
      const avgRevenuePerCustomer = stats.uniqueCustomers.size > 0
        ? Math.round(stats.totalRevenue / stats.uniqueCustomers.size)
        : 0;
      const ltv = Math.round(avgRevenuePerCustomer * 3);
      const cac = stats.totalConversions > 0
        ? Math.round(stats.totalCost / stats.totalConversions)
        : 0;
      const ltvCacRatio = cac > 0 ? Math.round((ltv / cac) * 10) / 10 : 0;

      return {
        categoryId: catId,
        categoryName: stats.name,
        articles: stats.articles,
        totalCost: stats.totalCost,
        totalRevenue: stats.totalRevenue,
        totalConversions: stats.totalConversions,
        uniqueCustomers: stats.uniqueCustomers.size,
        ltv,
        cac,
        ltvCacRatio,
        roi: stats.totalCost > 0
          ? Math.round(((stats.totalRevenue - stats.totalCost) / stats.totalCost) * 100)
          : 0,
      };
    }).sort((a, b) => b.ltvCacRatio - a.ltvCacRatio);

    const topArticlesByRevenue = publishedArticles.map(art => {
      const artOrders = completedOrders.filter(o =>
        o.landingPage && o.landingPage.includes(art.slug)
      );
      return {
        id: art.id,
        title: art.title,
        slug: art.slug,
        views: art.views || 0,
        conversions: artOrders.length,
        revenue: artOrders.reduce((s, o) => s + (o.orderValue || 0), 0),
      };
    }).filter(a => a.conversions > 0).sort((a, b) => b.revenue - a.revenue).slice(0, 15);

    const totalOrgRevenue = completedOrders.reduce((s, o) => s + (o.orderValue || 0), 0);
    const totalCostAll = allCosts.reduce((s, c) => s + (c.amountNok || 0), 0);

    res.json({
      categoryRoi,
      topArticlesByRevenue,
      summary: {
        totalArticles: publishedArticles.length,
        totalRevenue: totalOrgRevenue,
        totalCost: totalCostAll,
        overallRoi: totalCostAll > 0 ? Math.round(((totalOrgRevenue - totalCostAll) / totalCostAll) * 100) : 0,
      },
    });
  }));

  app.get("/api/health", asyncHandler(async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      // Task #941 — Rapporter "degraded" når valutakursene er > 24t gamle
      // (eller mangler), slik at uptime-monitorer/admin-dashboards ser at
      // konverterte priser ikke kan stoles på selv om DB-en er oppe.
      const { getCurrencyConversionHealth } = await import("./scheduler/ecb-rate-stale-watch");
      const currency = await getCurrencyConversionHealth();
      const status = currency.ok ? "ok" : "degraded";
      res.json({
        status,
        uptime: process.uptime(),
        dbConnected: true,
        timestamp: new Date().toISOString(),
        currency: {
          ok: currency.ok,
          status: currency.status,
          newestRateFetchedAt: currency.newestRateFetchedAt,
          ageMs: currency.ageMs,
          thresholdMs: currency.thresholdMs,
        },
      });
    } catch {
      res.status(503).json({
        status: "error",
        uptime: process.uptime(),
        dbConnected: false,
        timestamp: new Date().toISOString(),
      });
    }
  }));

  registerObjectStorageRoutes(app);
  // Task #2295 — Mount BaaS public REST API BEFORE legacy api-v1 så
  // tenant-scoped routes (orders/products/customers/inventory/webhooks/docs)
  // tar over de delte path-ene. Legacy beholdes for marketing-endepunkter
  // som ikke kolliderer (analytics, articles, templates, …).
  registerApiPublicV1(app);
  registerApiV1Routes(app);
  registerAdminDeveloperRoutes(app);

  app.post("/api/woo/webhook", handleWooWebhook);

  app.post("/api/admin/login", loginLimiter, adminLogin);
  // Task #2275 — Test-bot-bypass for testing-skillen. Endepunktet er
  // gated på `NODE_ENV !== "production"` ELLER `ENABLE_TEST_BOT_LOGIN=1` +
  // `x-test-bot-secret`-header. Se `docs/architecture/17-admin-e2e-testing.md`.
  // Task #2277 — samme rate-limit som vanlig admin-login (5/15min) slik
  // at endepunktet ikke kan brute-forces når `ENABLE_TEST_BOT_LOGIN=1` er
  // skrudd på i staging/prod-look-alike. Avviste secret-forsøk skrives
  // til `audit_logs` i `adminTestLogin`.
  app.post("/api/admin/test-login", loginLimiter, adminTestLogin);
  app.post("/api/admin/logout", adminLogout);
  app.get("/api/admin/session", checkAdminSession);
  app.get("/api/admin/me", getAdminMe);
  registerAdminMeRoutes(app);
  // Task #2294 — Multi-tenant fundament: tenant/org/brand-pickere, sortiment,
  // sharing-policy, cross-org-grants. Mountes etter admin-me så de deler
  // session-baserte endepunkter under /api/admin/me/*.
  const { registerAdminMultiTenantRoutes } = await import("./routes/admin-multi-tenant");
  registerAdminMultiTenantRoutes(app);

  // Task #2372 — Lønnsomhetsmotor Fase 1: kost-stack, pris-kalkulator,
  // CRUD for komponenter/rate-cards/PSP-fees/pricing-rules.
  const { registerAdminProfitEngineRoutes } = await import("./routes/admin-profit-engine");
  registerAdminProfitEngineRoutes(app);
  // Task #2373 — Lønnsomhetsmotor Fase 2 rapport-API.
  const { registerAdminProfitEngineReportRoutes } = await import("./routes/admin-profit-engine-report");
  registerAdminProfitEngineReportRoutes(app);
  // Task #3015 — Lønnsomhets-konsoll: blended attribution, SKU-profitt,
  // cohort-LTV, AI-insights, alarm-regler, CSV/PDF eksport.
  const { registerAdminProfitDashboardRoutes } = await import("./routes/admin-profit-dashboard");
  registerAdminProfitDashboardRoutes(app);

  // Task #2296 — PIM + DAM + product-feeds + public feeds.
  const { registerAdminPimRoutes } = await import("./routes/admin-pim");
  const { registerAdminDamRoutes } = await import("./routes/admin-dam");
  const { registerAdminProductFeedRoutes } = await import("./routes/admin-product-feeds");
  const { registerPublicFeedRoutes } = await import("./routes/public-feeds");
  registerAdminPimRoutes(app);
  registerAdminDamRoutes(app);
  registerAdminProductFeedRoutes(app);
  registerPublicFeedRoutes(app);

  // Task #2302 — Multi-channel salg + POS.
  const { registerAdminChannelRoutes } = await import("./routes/admin-channels");
  const { registerAdminPosRoutes } = await import("./routes/admin-pos");
  registerAdminChannelRoutes(app);
  registerAdminPosRoutes(app);
  // Task #2328 — Publikum-API for POS-PWA (terminal-token i Bearer).
  const { registerPosPublicRoutes } = await import("./routes/pos-public");
  registerPosPublicRoutes(app);

  // Lexi voice-orb (chat, voice, proaktive varsler)
  const lexiOrbRoutes = (await import("./routes/lexiOrbRoutes")).default;
  const coreOrbRoutes = (await import("./routes/core-orb")).default;
  app.use("/api/lexi-orb", lexiOrbRoutes);
  app.use("/api/core", coreOrbRoutes);
  const lexiSkillRoutes = (await import("./routes/lexi-skills")).default;
  app.use("/api/core/skills", lexiSkillRoutes);
  const { registerAdminLexiAuditRoutes } = await import("./routes/admin-lexi-audit");
  registerAdminLexiAuditRoutes(app);
  // Belt-and-braces: sørg for unique-indekser for ON CONFLICT-upserts (rate-limit + cost-meter)
  // selv om db:push ikke er kjørt på prod-noden.
  const { ensureSkillIndexes } = await import("./services/lexi-orb/skill-executor");
  const { ensureAiCostUniqueIndex } = await import("./services/lexi-orb/cost-tracker");
  Promise.all([ensureSkillIndexes(), ensureAiCostUniqueIndex()])
    .catch((err) => console.warn("[lexi/ensure-indexes]", err));
  // SSE-bro: bundlen lytter på /api/notifications/stream
  app.get("/api/notifications/stream", (req, res, next) => {
    (req as any).url = "/__notifications-stream";
    coreOrbRoutes(req as any, res as any, next);
  });
  registerAdminEnvFlagsRoutes(app);
  registerAdminHomeRoutes(app);

  registerAdminUserRoutes(app);
  registerAdminSettingsRoutes(app);
  registerAdminTaxRoutes(app);
  registerAdminActivityRoutes(app);
  registerWooConnectionRoutes(app);
  registerWooPushRoutes(app);
  registerStoreImportRoutes(app);
  registerAdminOrgLookupRoutes(app);
  registerAdminInviteRoutes(app);
  registerAdminDiscountCodeRoutes(app);
  // Task #2297 — B2B-funksjonalitet (bedriftskontoer, pris-listener, tilbud,
  // godkjenninger, kontrakts-priser, forfalls-pipeline).
  const { registerAdminB2BRoutes } = await import("./routes/admin-b2b");
  registerAdminB2BRoutes(app);
  // Task #2492 — Marketplace / multi-vendor MVP-1 (vendors, KYC,
  // kommisjons-regler, payouts via Stripe Connect). Vendor-portal-sesjon
  // mountes FØR vendor-route-handlere så req.session er tilgjengelig.
  const { setupVendorPortalSession } = await import("./auth");
  setupVendorPortalSession(app);
  const { registerAdminMarketplaceRoutes } = await import("./routes/admin-marketplace");
  registerAdminMarketplaceRoutes(app);
  const { registerVendorPortalRoutes } = await import("./routes/vendor-portal");
  registerVendorPortalRoutes(app);
  const { registerMarketplaceStripeWebhookRoutes } = await import("./routes/marketplace-stripe-webhook");
  registerMarketplaceStripeWebhookRoutes(app);
  const { ensureMarketplaceTables } = await import("./services/marketplace/ensure-tables");
  ensureMarketplaceTables().catch((err) => logger.warn("marketplace/ensure", "" + (err as Error).message));
  // Task #2764 — Modul N: App marketplace + extensions (datalag + admin-API).
  // Sandbox-runtime og Stripe Connect-payouts er gated bak
  // APP_MARKETPLACE_ENABLED per docs/architecture/22-app-marketplace-policy.md.
  const { registerAdminAppMarketplaceRoutes } = await import("./routes/admin-app-marketplace");
  registerAdminAppMarketplaceRoutes(app);
  const { ensureAppMarketplaceTables } = await import("./services/app-marketplace/ensure-tables");
  ensureAppMarketplaceTables().catch((err) => logger.warn("app-marketplace/ensure", "" + (err as Error).message));
  // Task #2965 — Prosjekter & Oppgaver fundament.
  const { registerAdminProjectsRoutes, ensureProjectsExtras } = await import("./routes/admin-projects");
  registerAdminProjectsRoutes(app);
  ensureProjectsExtras().catch((err) => logger.warn("projects/ensure", "" + (err as Error).message));
  // Task #2966 — Team-prosjekter + multi-view + samarbeid.
  const { registerAdminProjectsCollabRoutes } = await import("./routes/admin-projects-collab");
  registerAdminProjectsCollabRoutes(app);
  // Task #2967 — PM-agent admin-API (inbox, agents, plan, signals, meeting-notes).
  const { registerAdminPmAgentRoutes } = await import("./routes/admin-pm-agent");
  registerAdminPmAgentRoutes(app);
  // Task #2441 — public quote portal + storefront B2B + /b2b RFQ-side.
  const { registerPublicQuotePortalRoutes } = await import("./routes/public-quote-portal");
  registerPublicQuotePortalRoutes(app);
  // Task #2453 — Egen isolert B2B-portal-sesjon på /api/storefront/b2b
  // (cookie + PgStore-tabell separat fra admin/customer-portal). MÅ
  // mountes FØR rutene så req.session er tilgjengelig i handlers.
  setupStorefrontB2bSession(app);
  const { registerStorefrontB2BRoutes } = await import("./routes/storefront-b2b");
  registerStorefrontB2BRoutes(app);
  // Task #2411 — Unified prislister-admin (Steg 6 fra Task #2375).
  const { registerAdminUnifiedPricingRoutes } = await import("./routes/admin-unified-pricing");
  registerAdminUnifiedPricingRoutes(app);
  registerAdminReplenishmentRoutes(app);
  registerAdminReorderInvitationsRoutes(app);
  registerContentCategoryRoutes(app);
  registerContentArticleRoutes(app);
  registerAdminArticleSuggestionsRoutes(app);
  registerAnalyticsRoutes(app);
  registerTrackingRoutes(app);
  registerOrderRoutes(app);
  registerSubscriptionAdminRoutes(app);
  registerSubscriptionAnalyticsRoutes(app);
  registerRevenueActionRoutes(app);
  registerSalesEngineRoutes(app);
  registerAdminBookingRoutes(app);
  registerAdminRestaurantKitchenRoutes(app);
  registerAdminBookingDiningRoutes(app);
  registerAdminBookingAutoRefundsRoutes(app);
  // Task #2765 — Ansatte kobler egen Google/Outlook-kalender til booking.
  registerAdminCalendarSyncRoutes(app);
  // Task #2800 — Live-push fra Google/Graph i stedet for polling.
  registerCalendarSyncWebhookRoutes(app);
  // Task #2491 — Mobile-app-backend MVP-1.
  registerAdminMobileAppRoutes(app);
  registerAdminMobileVersionRoutes(app);
  // Task #3065 — Admin mobil-app for drift-varsler (QR-paring + drift-API).
  {
    const { registerAdminMobileDriftRoutes } = await import("./routes/admin-mobile-drift");
    registerAdminMobileDriftRoutes(app);
  }
  // Task #3101 — Push-sertifikat-onboarding per tenant.
  {
    const { registerAdminPushConnectorRoutes } = await import("./routes/admin-push-connectors");
    registerAdminPushConnectorRoutes(app);
  }
  registerWellKnownAppLinksRoutes(app);
  registerAdminEventsRoutes(app);
  registerStorefrontBookingEventsRoutes(app);
  registerAdminUnifiedOrdersRoutes(app);
  // Task #2299 — Membership + paid community.
  const { registerAdminMembershipRoutes } = await import("./routes/admin-membership");
  registerAdminMembershipRoutes(app);
  // Task #2389 — admin SSO IdP-konfig (erstatter mock-data i SsoKonfig).
  const { registerAdminSsoRoutes } = await import("./routes/admin-sso");
  registerAdminSsoRoutes(app);
  // Task #2407 — SP-initiated SAML pålogging (initiate + ACS-callback).
  const { registerAuthSsoRoutes } = await import("./routes/auth-sso");
  registerAuthSsoRoutes(app);
  const { registerStorefrontMembershipRoutes } = await import("./routes/storefront-membership");
  registerStorefrontMembershipRoutes(app);
  registerSubscriptionCampaignRoutes(app);
  registerIntelligenceRoutes(app);
  registerInventoryV2Routes(app);
  registerAdminWarehouseRerouteRoutes(app);
  registerSidebarCountsRoutes(app);
  const { registerPlatformInvoiceRoutes } = await import("./routes/admin-platform-invoices");
  registerPlatformInvoiceRoutes(app);
  registerMediaSeoRoutes(app);
  registerReviewRoutes(app);
  registerPipelineProposalRoutes(app);
  registerPipelineSettingsRoutes(app);
  registerMarketingAdminRoutes(app);
  registerMarketingPlatformRoutes(app);
  registerContentPlanRoutes(app);
  registerContentReviewRoutes(app);
  registerArticleHubRoutes(app);
  registerArticleHubExtrasRoutes(app);
  registerTopicClusterRoutes(app);
  registerBlueprintRoutes(app);
  registerContentBudgetRoutes(app);
  registerContentAnalyticsRoutes(app);
  registerAdsRoutes(app);
  registerPredictionRoutes(app);
  registerHypothesisRoutes(app);
  registerChatRoutes(app);
  registerExperimentRoutes(app);
  registerMarketingCenterRoutes(app);
  registerCampaignHubRoutes(app);
  registerCrossFrontPublishingRoutes(app);
  registerMarketingAiRoutes(app);
  registerSupportRoutes(app);
  registerContentIntelligenceRoutes(app);
  registerDriftslederRoutes(app);
  registerKapteinRoutes(app);
  registerAiCopilotRoutes(app);
  registerDashboardPulseRoutes(app);
  registerContentCopilotRoutes(app);
  registerContentAutoFillRoutes(app);
  registerContentUpcomingRoutes(app);
  registerInboxAdminRoutes(app);
  registerHelpdeskAdminRoutes(app);
  registerHelpdeskExtensionRoutes(app);
  // Task #3016 — AI-helpdesk-agent (dashboard + HITL-kø).
  registerHelpdeskAgentRoutes(app);
  // Task #3067 — Drift-trend for eval-suiten (#3025) over tid.
  registerHelpdeskAgentDriftTrendRoutes(app);
  // Task #3076 — Manuell admin-kjøring av helpdesk-eval mot live LLM.
  registerAdminHelpdeskEvalRoutes(app);
  registerHelpdeskWebhookRoutes(app);
  registerSocialDmWebhookRoutes(app);
  registerStorefrontChatRoutes(app);
  registerStorefrontChatWidgetRoutes(app);
  registerAdminSupportThreadsRoutes(app);
  // Task #1891 — bootstrap support_threads fra communication_logs (kun
  // første gang, idempotent). Kjører i bakgrunnen så boot ikke blokker.
  void (async () => {
    try {
      const { ensureSupportThreadsBootstrap } = await import(
        "./services/support-threads-bootstrap"
      );
      await ensureSupportThreadsBootstrap();
    } catch (err) {
      // Logges allerede inne i tjenesten; svelg her så boot ikke faller.
    }
  })();
  registerArticleAuditRoutes(app);
  registerArticleOptimizeRoutes(app);
  registerCommandChatRoutes(app); // Legacy: kept for backward-compat; UI now uses Lexi voice-orb (CoreOrbContainer)
  registerSeoToolsRoutes(app);
  registerOrbRoutes(app);
  registerAdminBehavioralFraudRoutes(app);
  registerOrbTtsRoutes(app);
  registerOrbTranscribeRoutes(app);
  registerPortalRoutes(app);
  registerPartnerRoutes(app);
  setupCustomerPortalSession(app);
  registerCustomerPortalRoutes(app);
  registerAdminServicesRoutes(app);
  registerAdminHostingRoutes(app);
  registerAdminWaasRoutes(app);
  registerAdminTrackingConfigRoutes(app);
  registerAdminReferralReportRoutes(app);
  registerAdminSearchAnalyticsRoutes(app);
  registerAdminSearchContentRoutes(app);
  registerAdminSearchMerchandisingRoutes(app);
  registerAdminConnectorRoutes(app);
  registerConnectorWebhookRoutes(app);
  registerMarketplaceWebhookRoutes(app);
  registerAdminModulesRoutes(app);
  registerLaunchChecklistRoutes(app);
  registerAdminMatrixcoreModulesHealthRoutes(app);
  registerAdminLiveShoppingRoutes(app);
  // Task #2117 — Public postback-mottaker for affiliate-konverteringer.
  registerAffiliatePostbackRoutes(app);
  void ensureLiveShoppingTables().catch((err) => {
    // Best-effort — DDL kjøres også lazy ved første request.
    // eslint-disable-next-line no-console
    console.warn("ensureLiveShoppingTables failed at boot", err);
  });
  // Task #621 — Produktbilder. DDL idempotent, best-effort ved boot
  // slik at admin og storefront kan lese fra `product_images` med en
  // gang. Storage-funksjonene svelger feil hvis tabellen mangler,
  // så frontend vil bare vise produkter uten bilder.
  void (async () => {
    try {
      const { ensureProductImagesTable } = await import("./services/product-images-ensure");
      await ensureProductImagesTable();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn("ensureProductImagesTable failed at boot", err);
    }
  })();
  // Task #2011 (SS-1) — Storefront-søk: tsvector + pg_trgm + GIN-indekser.
  // Best-effort ved boot; service-laget kjører også ensure() før første
  // søk slik at vi ikke krasjer om DDL ikke er klar enda.
  void (async () => {
    try {
      const { ensureStorefrontSearchInfra } = await import("./services/storefront-search-ensure");
      await ensureStorefrontSearchInfra();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn("ensureStorefrontSearchInfra failed at boot", err);
    }
  })();
  // Gift card balances — best-effort on boot;
  // service-laget kjører også ensure() før første DB-kall.
  void (async () => {
    try {
      const { ensureGiftCardBalanceTables } = await import("./services/gift-card-balance-ensure");
      await ensureGiftCardBalanceTables();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn("ensureGiftCardBalanceTables failed at boot", err);
    }
  })();
  registerDriftKonsollRoutes(app);
  registerAdminCacheStatsRoutes(app);
  registerObservabilityAdminRoutes(app);
  const { registerTenantCostAdminRoutes } = await import("./routes/tenant-cost-admin");
  registerTenantCostAdminRoutes(app);
  registerObservabilityPublicRoutes(app);
  registerAdminI18nTranslateRoutes(app);
  registerAdminStorefrontV1FailuresRoutes(app);
  registerMarketingOrchestrationRoutes(app);
  registerCheckoutRoutes(app);
  registerCheckoutMigrationRoutes(app);
  registerCheckoutMembershipRoutes(app);
  await registerEngineApiRoutes(app);
  await registerMcpRoutes(app);
  registerCreativeStudioRoutes(app);
  registerNotificationRoutes(app);
  // Task #3064 — Drift-innboks, varsel-preferanser, e-post-cutover-banner.
  {
    const { registerDriftInboxRoutes, runDriftInboxBootMigration } = await import("./routes/drift-inbox");
    registerDriftInboxRoutes(app);
    void runDriftInboxBootMigration();
  }
  registerStudioRoutes(app);
  registerAdTrackingRoutes(app);
  registerReportRoutes(app);
  registerAdsPartnerReportRoutes(app);
  registerCreativeIntelligenceRoutes(app);
  registerCampaignPageRoutes(app);
  registerAutopilotRoutes(app);

  // Task #2380 — admin-API for konfigurerbare terskler (fraud-score + frakt-vekt).
  const { registerAutoTuningRoutes } = await import("./routes/admin-auto-tuning");
  registerAutoTuningRoutes(app);
  registerAutomationSuggestionRoutes(app);
  registerAiPulseRoutes(app);
  registerIncomeForecastRoutes(app);
  registerWorkflowRoutes(app);
  registerScheduleRunRoutes(app);
  registerDriftskoAlertRoutes(app);
  registerContentExperimentRoutes(app);
  registerAiVisibilityRoutes(app);
  registerBrandbookRoutes(app);
  registerCommunicationLogRoutes(app);
  register3PLRoutes(app);
  registerBillingAdminRoutes(app);
  registerWithdrawalsAdminRoutes(app);
  registerRefundsAdminRoutes(app);
  registerReturnInspectionRoutes(app);
  // Task #2007 (RR-5) — Bytte-ordre, bulk-handlinger, audit-tidslinje,
  // Returrate-rapport, fraud-sammendrag pr. kunde, AI-utkast.
  registerAdminReturnExchangeRoutes(app);
  registerAdminReturnBulkRoutes(app);
  registerAdminReturnTimelineRoutes(app);
  registerAdminReturnRateReportRoutes(app);
  registerAdminCustomerFraudSummaryRoutes(app);
  registerAdminReturnAiRoutes(app);
  registerAdminSavedViewsRoutes(app);
  // Task #486 — SaaS-økonomi: tenant-fakturering + per-front rate-limit.
  registerTenantBillingRoutes(app);
  // Task #449 — GDPR/DSAR-køens admin-API + CMP-redaktørens admin/public-API.
  const { registerDsarAdminRoutes } = await import("./routes/dsar-admin");
  registerDsarAdminRoutes(app);
  const { registerCookieBannerRoutes } = await import("./routes/cookie-banner");
  registerCookieBannerRoutes(app);
  // Task #2755 — Modul J: Compliance (WCAG-skann, DPA, residency).
  const { registerAdminComplianceRoutes } = await import("./routes/admin-compliance");
  registerAdminComplianceRoutes(app);
  const { registerShippingWebhookRoutes } = await import("./routes/shipping-webhooks");
  registerShippingWebhookRoutes(app);
  registerResendWebhookRoutes(app);
  // Task #1892 — Innboks P2: separat route for Resend Inbound (kunde-svar
  // på utgående e-post). Registreres rett etter den eksisterende
  // delivered/bounced-webhooken så body-parser-rekkefølgen er stabil.
  const { registerResendInboundWebhookRoute } = await import("./routes/webhooks-resend-inbound");
  registerResendInboundWebhookRoute(app);
  registerTwilioWebhookRoutes(app);
  registerPaymentRoutes(app);
  registerBnplRoutes(app);
  registerAccountingAdminRoutes(app);
  registerAdminDomeneshopRoutes(app);
  registerAdminDomainProvidersRoutes(app);
  registerCollectionsAdminRoutes(app);
  registerCustomerExtrasRoutes(app);
  registerCustomerK4Routes(app);
  registerAccountingReportsRoutes(app);
  registerFinanceReconciliationRoutes(app);
  app.use(emailTemplateRoutes);
  app.use(emailRecClickRoutes);
  app.use(smsTemplateRoutes);

  try {
    const { ensureOrbTables } = await import("./orb-memory");
    await ensureOrbTables();
    // Task #301 — opprett adferdsmotor-tabellene ved oppstart
    const { ensureBehavioralTables } = await import("./services/behavior-engine");
    await ensureBehavioralTables();
    // Task #395 — utvid communication_logs med retry-felter + komposit-indeks
    const { ensureCommunicationLogColumns, ensureDiscountCodeColumns } = await import("./storage/system");
    await ensureCommunicationLogColumns();
    // Task #796 — idempotent ALTER for nye discount_codes-kolonner
    await ensureDiscountCodeColumns();
    // Task #748 — opprett customer_credits + winback_queue tabellene
    const { ensureCreditAndWinbackTables } = await import("./services/credit-ensure");
    await ensureCreditAndWinbackTables();
  } catch (err) {
    logger.warn("Routes", "Failed to ensure Orb tables", { error: err instanceof Error ? err.message : String(err) });
  }

  const { startScheduler } = await import("./scheduler/index");
  startScheduler(180);

  let isCleanupRunning = false;
  setInterval(async () => {
    if (isCleanupRunning) return;
    isCleanupRunning = true;
    try {
      const result = await storage.cleanupOldTrackingData(90);
      const total = result.pageViews + result.fbEvents + result.touchpoints + result.sessions;
      if (total > 0) {
        logger.info("Cleanup", `Removed ${total} old records`, { pageViews: result.pageViews, fbEvents: result.fbEvents, touchpoints: result.touchpoints, sessions: result.sessions });
      }
    } catch (error) {
      logger.error("Cleanup", "Error during data cleanup", { error: String(error) });
    } finally {
      isCleanupRunning = false;
    }
  }, 24 * 60 * 60 * 1000);

  const { retryFailedWooOrders } = await import("./woo-retry");
  let isRetryRunning = false;
  setInterval(async () => {
    if (isRetryRunning) return;
    isRetryRunning = true;
    try {
      await retryFailedWooOrders();
    } catch (error) {
      logger.error("WooRetry", "Error in retry interval", { error: String(error) });
    } finally {
      isRetryRunning = false;
    }
  }, 2 * 60 * 1000);

  app.use(globalErrorHandler);

  return httpServer;
}

function globalErrorHandler(err: Error & { status?: number; statusCode?: number }, req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) {
    return;
  }

  const status = err.status || err.statusCode || 500;
  const isServerError = status >= 500;

  logger.error("ErrorHandler", err.message || "Unknown error", {
    method: req.method,
    path: req.path,
    status,
    ...(isServerError ? { stack: err.stack } : {}),
  });

  res.status(status).json({
    error: isServerError ? "Internal Server Error" : (err.message || "An error occurred"),
  });
}
