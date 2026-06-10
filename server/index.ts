import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { bootConnectorRegistry } from "./services/connectors/boot";
import { serveStatic } from "./static";
import { createServer } from "http";
import compression from "compression";
import { cacheHeaders, securityHeaders, devNoCacheMiddleware } from "./compression";
import { pool } from "./db";
import { setupWebSocket, setupLiveWebSocket } from "./websocket";
import { setupOrbRealtimeWebSocket } from "./orb-realtime";
import { setupHelpdeskRealtimeWebSocket } from "./helpdesk-realtime";
import { setupRestaurantKitchenRealtimeWebSocket } from "./restaurant-kitchen-realtime";
import { setupBaasRealtimeWebSocket } from "./api-public/realtime/ws";
import { logger } from "./logger";
import { apiRequestCounterMiddleware, flushApiRequestCounts, stopApiRequestCounter } from "./api-request-counter";

function customSecurityHeaders(req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(), interest-cohort=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Download-Options', 'noopen');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  if (process.env.NODE_ENV === "production") {
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://connect.facebook.net https://www.googletagmanager.com https://googleads.g.doubleclick.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' wss: https://www.facebook.com https://graph.facebook.com https://www.google-analytics.com https://region1.google-analytics.com https://www.google.com https://googleads.g.doubleclick.net https://stats.g.doubleclick.net; frame-src https://www.youtube.com https://player.vimeo.com; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'");
  }
  if (req.path.startsWith('/admin') || req.path.startsWith('/api/admin')) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  }
  next();
}

const app = express();
const httpServer = createServer(app);
setupWebSocket(httpServer);
// Task #2117 — Public live-shopping WS for storefront-overlays.
setupLiveWebSocket(httpServer);
setupOrbRealtimeWebSocket(httpServer);
setupHelpdeskRealtimeWebSocket(httpServer);
setupRestaurantKitchenRealtimeWebSocket(httpServer);
setupBaasRealtimeWebSocket(httpServer);

// Bak Replit/edge-proxy: én hop. `req.ip` leser da X-Forwarded-For
// trygt og er ikke spoofbar fra random klienter. Brukes bl.a. av
// try-on-tjenestens IP-rate-limit.
app.set("trust proxy", 1);
app.use(customSecurityHeaders);
app.use(devNoCacheMiddleware());
app.use(securityHeaders());
app.use(cacheHeaders());
app.use(compression({
  level: 6,
  threshold: 1024,
  filter: (req, res) => {
    if (req.headers['x-no-compression']) {
      return false;
    }
    // SSE må aldri komprimeres — buffring forsinker første-tegn drastisk.
    const accept = req.headers['accept'];
    if (typeof accept === 'string' && accept.includes('text/event-stream')) {
      return false;
    }
    return compression.filter(req, res);
  }
}));

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

app.use(
  express.json({
    // Bumpet fra default 100 KB for å støtte try-on-bilder (5 MB raw
    // PNG/JPEG → ~6,7 MB base64 + JSON-overhead). Andre større POST-er
    // (f.eks. ordre med mange linjer, generert HTML i e-post-templates)
    // får også litt slingringsmonn uten å eksplodere.
    limit: "10mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false }));

// Task #1113 — Tell faktiske `/api/*`-requests i en egen daglig
// aggregert tabell. Plassert etter body-parserne, men før
// auth/route-middleware, slik at vi fanger _alle_ innkommende API-kall
// (storefront, integrasjoner, webhooks, admin), ikke bare logget admin-
// handlinger via `audit_logs`. Tellingen er batchet i minne og flushet
// med UPSERT med ~10 sekunders intervall for å holde skrivingen billig.
app.use(apiRequestCounterMiddleware());

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      const piiPaths = ['/api/order/', '/api/abandoned-cart', '/api/newsletter', '/api/admin/customers'];
      const hasPii = piiPaths.some(p => path.startsWith(p));
      if (capturedJsonResponse && !hasPii) {
        const jsonStr = JSON.stringify(capturedJsonResponse);
        logLine += ` :: ${jsonStr.length > 200 ? jsonStr.slice(0, 200) + '...' : jsonStr}`;
      }

      log(logLine);
    }
  });

  next();
});

process.on('uncaughtException', (err) => {
  logger.error("Process", "Uncaught exception", { error: err.message, stack: err.stack });
  // Task #2489 — Persistér i tenant_errors (best-effort, ingen tenant-kontekst).
  void import("./services/observability/error-tracker").then(({ recordTenantError }) =>
    recordTenantError({
      tenantId: null,
      organizationId: null,
      frontId: null,
      requestId: null,
      method: null,
      path: null,
      statusCode: null,
      errorName: err.name,
      errorMessage: err.message,
      stackTrace: err.stack ?? null,
      source: "uncaught",
      userAgent: null,
      ipAddress: null,
    }),
  ).catch(() => { /* never throw */ });
  gracefulShutdown('uncaughtException');
});

// Task #2969 — Eksportert helper for å avgjøre om en unhandled rejection
// skal trigge graceful shutdown. Kommaseparert allow-list i
// `UNHANDLED_REJECTION_IGNORE` matches mot reason-meldingen (substring,
// case-insensitive). Tom liste = ingen unntak. Eksportert for unit-test.
export function shouldIgnoreUnhandledRejection(
  reason: unknown,
  raw: string | undefined = process.env.UNHANDLED_REJECTION_IGNORE,
): boolean {
  if (!raw) return false;
  const message = reason instanceof Error
    ? `${reason.name}: ${reason.message}`
    : String(reason ?? "");
  const lc = message.toLowerCase();
  const needles = raw.split(",").map((s) => s.trim()).filter(Boolean);
  return needles.some((n) => lc.includes(n.toLowerCase()));
}

process.on('unhandledRejection', (reason) => {
  const r = reason instanceof Error ? reason : new Error(String(reason));
  const ignore = shouldIgnoreUnhandledRejection(r);
  logger.error("Process", "Unhandled promise rejection", {
    reason: r.message,
    ignored: ignore || undefined,
  });
  // Task #2489 — Persistér også unhandled-rejections.
  void import("./services/observability/error-tracker").then(({ recordTenantError }) =>
    recordTenantError({
      tenantId: null,
      organizationId: null,
      frontId: null,
      requestId: null,
      method: null,
      path: null,
      statusCode: null,
      errorName: r.name,
      errorMessage: r.message,
      stackTrace: r.stack ?? null,
      source: "unhandled-rejection",
      userAgent: null,
      ipAddress: null,
    }),
  ).catch(() => { /* never throw */ });
  // Task #2969 — Speil `uncaughtException`-håndteringen: en upålitelig
  // promise-flyt etterlater oss i ukjent state. Default = graceful
  // shutdown så orkestratoren restarter prosessen. Kjente harmløse
  // rejections (f.eks. fra eksterne SDK-er som spyr ut warnings) kan
  // overstyres via `UNHANDLED_REJECTION_IGNORE` (kommaseparert
  // substring-match mot reason-meldingen).
  if (!ignore) {
    gracefulShutdown('unhandledRejection');
  }
});

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

let isShuttingDown = false;

function gracefulShutdown(signal: string) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  logger.info("Shutdown", `Received ${signal}, shutting down gracefully...`);

  const forceTimeout = setTimeout(() => {
    logger.error("Shutdown", "Forced exit after timeout");
    process.exit(1);
  }, 10000);

  httpServer.close(async () => {
    logger.info("Shutdown", "HTTP server closed");
    try {
      const { stopScheduler } = await import("./scheduler/index");
      stopScheduler();
    } catch (err) {
      logger.warn("Shutdown", "Error stopping scheduler", { error: err instanceof Error ? err.message : String(err) });
    }
    try {
      stopApiRequestCounter();
      await flushApiRequestCounts();
    } catch (err) {
      logger.warn("Shutdown", "Error flushing api_request_counts", { error: err instanceof Error ? err.message : String(err) });
    }
    try {
      await pool.end();
      logger.info("Shutdown", "Database pool closed");
    } catch (err) {
      logger.warn("Shutdown", "Error closing database pool", { error: err instanceof Error ? err.message : String(err) });
    }
    clearTimeout(forceTimeout);
    process.exit(0);
  });
}

(async () => {
  await registerRoutes(httpServer, app);

  // Task #603 — `runOrdersInvoicingMigration`-boot-stegen ble fjernet etter
  // at `drizzle-kit push` igjen fungerer grønt. B2B/OSS-kolonnene på
  // `orders` (tilført i migrasjon 0011 og `shared/schema/orders.ts`)
  // synkroniseres nå via `npm run db:push` i deploy-pipelinen i stedet
  // for en idempotent boot-runner.

  // Task #481 — registrer alle bro-baserte connectors i base-registry-en.
  bootConnectorRegistry();

  // Task #3016 — Start AI-helpdesk-agent runneren. Lytter på
  // helpdeskEventBus, skrur seg selv av per tenant via feature-toggle
  // `helpdesk_agent` (default off).
  try {
    const { startHelpdeskAgentRunner } = await import("./services/helpdesk/agent-runner");
    startHelpdeskAgentRunner();
  } catch (err) {
    logger.warn("Boot", "Kunne ikke starte helpdesk-agent runner", { error: String(err) });
  }

  // Task #487 — Idempotent demo-front for storefront-kontrakt-testing.
  try {
    const { ensureStorefrontDemoFront } = await import("./seed-storefront-demo");
    await ensureStorefrontDemoFront();
  } catch (err) {
    logger.warn("Boot", "Kunne ikke seede storefront-demo-fronten", { error: String(err) });
  }

  // Task #1866 — Idempotent rename av subscription_plans.base_price →
  // base_price_ore + opprettelse av subscription_plan_versions og
  // subscriptions.plan_version_id, samt backfill av v1. Trygg å re-kjøre.
  try {
    const { ensureSubscriptionPlanVersionSchema } = await import("./seed-subscription-plan-versions");
    await ensureSubscriptionPlanVersionSchema();
  } catch (err) {
    logger.warn("Boot", "Kunne ikke speile subscription_plan_versions-skjema", { error: String(err) });
  }

  // Task #638 — Hello-Front: selv-dokumenterende admin-mal med trygg demo-data.
  // Restore-loop-vakten kjører ETTER ensureStorefrontDemoFront slik at vi ikke
  // dupliserer arbeid hvis demo-fronten allerede holder admin-flatene "i live".
  try {
    const { ensureHelloFront, ensureAtLeastOneActiveFront } = await import("./seed-hello-front");
    await ensureHelloFront();
    await ensureAtLeastOneActiveFront();
  } catch (err) {
    logger.warn("Boot", "Kunne ikke seede Hello-Front", { error: String(err) });
  }

  // Aktivér PSP billing-adaptere for abo-fornyelser hvis konfigurert.
  // Vi bruker en composite-adapter som per ordre/subscription velger
  // Vipps eller Stripe basert på siste betaling. Stripe er fallback.
  try {
    const { db } = await import("./db");
    const { paymentProviders } = await import("@shared/schema/payments");
    const { eq, and } = await import("drizzle-orm");
    const { setBillingAdapter } = await import("./services/billing-adapter");
    const { StripeBillingAdapter } = await import("./services/payments/stripe-billing-adapter");
    const { VippsBillingAdapter } = await import("./services/payments/vipps-billing-adapter");

    const [stripeRow] = await db.select().from(paymentProviders)
      .where(and(eq(paymentProviders.provider, "stripe"), eq(paymentProviders.isActive, true)))
      .limit(1);
    const [vippsRow] = await db.select().from(paymentProviders)
      .where(and(eq(paymentProviders.provider, "vipps"), eq(paymentProviders.isActive, true)))
      .limit(1);

    if (stripeRow && vippsRow) {
      const stripe = new StripeBillingAdapter();
      const vipps = new VippsBillingAdapter();
      // Composite: prøv Vipps først hvis subscription tidligere brukte
      // Vipps; ellers Stripe. Begge returnerer noop hvis de ikke matcher.
      setBillingAdapter({
        name: "composite-stripe-vipps",
        async chargeRenewal(order) {
          const v = await vipps.chargeRenewal(order);
          if (v.ok && v.reference && !v.reference.startsWith("noop-")) return v;
          if (!v.ok) return v;
          return stripe.chargeRenewal(order);
        },
      });
      logger.info("Bootstrap", "Composite billing-adapter (Vipps + Stripe) aktivert.");
    } else if (stripeRow) {
      const { maybeActivateStripeBilling } = await import("./services/payments/stripe-billing-adapter");
      await maybeActivateStripeBilling();
    } else if (vippsRow) {
      setBillingAdapter(new VippsBillingAdapter());
      logger.info("Bootstrap", "Vipps billing-adapter aktivert (ingen Stripe-konfig).");
    } else {
      logger.info("Bootstrap", "Ingen aktiv PSP-konfig — beholder noop billing-adapter.");
    }
  } catch (err) {
    logger.warn("Bootstrap", "PSP billing-adapter kunne ikke aktiveres", { error: err instanceof Error ? err.message : String(err) });
  }

  app.use(async (err: any, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;

    // Task #2969 — Differensier på error-klasse FØR vi velger status.
    // Zod-valideringsfeil → 422 med felt-detaljer, kjente domain-errors
    // (auth, not-found, conflict) → tydelig 4xx med kode, ellers
    // beholder vi err.status/err.statusCode hvis satt, fallback 500.
    const { classifyExpressError } = await import("./error-classifier");
    const classified = classifyExpressError(err);
    const status = classified.status;
    const message = classified.clientMessage;

    if (status >= 500) {
      logger.error("Express", err.message || String(err), { stack: err.stack });
    } else {
      logger.warn("Express", `${status} ${err.message || String(err)}`);
    }

    // Task #3099 — Fang RLS-policy-brudd som kommer ut av request-pipen
    // (typisk: en rute som glemte å bruke `withTenantScope`). Vi sjekker
    // her i tillegg til catch-leddet i `withTenantScope` selv, fordi
    // glemte ruter per definisjon IKKE går via scope-wrapperen og
    // ellers ville sluppet under radaren. Fail-safe: helperen sluker
    // egne feil og blokkerer ikke response-en.
    try {
      const { isRlsViolationError, reportRlsViolation } = await import(
        "./services/notifications/rls-violation-alerts"
      );
      if (isRlsViolationError(err)) {
        const tenantId =
          (req as any).tenantContext?.tenantId ??
          (req as any).tenantContext?.tenantSlug ??
          null;
        void reportRlsViolation(err, {
          route: `${req.method} ${req.route?.path ?? req.originalUrl ?? req.url}`,
          tenantId,
        });
      }
    } catch {
      /* aldri blokker error-handleren pga. telemetri */
    }

    // Task #2489 — fanger 5xx i `tenant_errors`. Task #2969 — vi venter
    // (med 2s timeout) og har stderr-fallback hvis DB-skriv feiler,
    // slik at incident-loggen aldri tapes.
    if (status >= 500) {
      try {
        const tracker = await import("./services/observability/error-tracker");
        const tenantInfo = tracker.extractTenantFromRequest(req);
        const payload = {
          ...tenantInfo,
          method: req.method,
          path: req.originalUrl ?? req.url,
          statusCode: status,
          errorName: err.name,
          errorMessage: err.message || String(err),
          stackTrace: err.stack ?? null,
          source: "express" as const,
          userAgent: req.header?.("user-agent") ?? null,
          ipAddress: req.ip ?? null,
        };
        const timeoutMs = 2000;
        await Promise.race([
          tracker.recordTenantError(payload),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("recordTenantError timeout")), timeoutMs),
          ),
        ]);
      } catch (trackErr) {
        // Fail-safe: skriv hele payloaden til logger.error med tydelig
        // prefiks så ops kan grepe ut tapte incidents fra stderr/JSON-logg.
        logger.error("Express", "INCIDENT_RECORDING_FAILED", {
          trackerError: trackErr instanceof Error ? trackErr.message : String(trackErr),
          method: req.method,
          path: req.originalUrl ?? req.url,
          statusCode: status,
          errorName: err.name,
          errorMessage: err.message || String(err),
          stack: err.stack ?? null,
        });
      }
    }

    const body: Record<string, unknown> = { error: message };
    if (classified.errorCode) body.code = classified.errorCode;
    if (classified.details) body.details = classified.details;
    res.status(status).json(body);
  });

  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  const port = parseInt(process.env.PORT || "5000", 10);
  httpServer.listen(
    {
      port,
      host: "127.0.0.1",
    },
    async () => {
      log(`serving on port ${port}`);
      try {
        const { warmPredictionEngine } = await import("./prediction-engine");
        await warmPredictionEngine();
      } catch (err: any) {
        logger.info("Startup", `Prediction engine warm-up skipped: ${err.message}`);
      }
      // Task #603 — `runOreMigration`-boot-stegen ble fjernet sammen med
      // de øvrige ad-hoc boot-runnerne. Den var en éngangs-data-fix for
      // `order_value > 1000`-rader fra øre/kroner-overgangen og er forlengst
      // kjørt i prod. Manuell re-kjøring er fortsatt mulig via
      // `POST /api/admin/fix-ore-to-kroner` (se `server/routes/orders.ts`).
      try {
        const { seedQ2Strategy } = await import("./seed-q2-2026");
        await seedQ2Strategy();
      } catch (err: any) {
        logger.info("Startup", `Q2 seed skipped: ${err.message}`);
      }
      try {
        const { seedTenantRegistry } = await import("./seed-tenant-registry");
        await seedTenantRegistry();
      } catch (err: any) {
        logger.info("Startup", `Tenant registry seed skipped: ${err.message}`);
      }
      // Task #3097 — Lansering-klar sjekkliste: logg sammendrag med
      // fargekoder ved oppstart. Fail-loud (ikke fail-fast): prosessen
      // starter alltid, men kritiske mangler markeres tydelig i stderr.
      try {
        const { logLaunchChecklistOnBoot } = await import("./services/launch-checklist");
        await logLaunchChecklistOnBoot();
      } catch (err: any) {
        logger.info("Startup", `Launch checklist boot-log skipped: ${err.message}`);
      }
      try {
        const { startDeploymentSimulator } = await import("./services/deployment-simulator");
        startDeploymentSimulator();
      } catch (err: any) {
        logger.warn("Startup", `Deployment simulator failed to start: ${err.message}`);
      }
    },
  );
})();
