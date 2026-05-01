import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { bootConnectorRegistry } from "./services/connectors/boot";
import { serveStatic } from "./static";
import { createServer } from "http";
import compression from "compression";
import { cacheHeaders, securityHeaders, devNoCacheMiddleware } from "./compression";
import { pool } from "./db";
import { setupWebSocket } from "./websocket";
import { setupOrbRealtimeWebSocket } from "./orb-realtime";
import { logger } from "./logger";

function customSecurityHeaders(req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(), interest-cohort=()');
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
setupOrbRealtimeWebSocket(httpServer);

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
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false }));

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
  gracefulShutdown('uncaughtException');
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error("Process", "Unhandled promise rejection", { reason: reason instanceof Error ? reason.message : String(reason) });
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

  // Task #600 — Sikre at orders-tabellen i prod-DB samsvarer med schema.
  // Kjøres FØR `bootConnectorRegistry()` slik at WooRetry-køen og Klarna/
  // Vipps-webhooks ser de nye B2B/OSS-kolonnene fra første øyeblikk og
  // ikke krasjer med `column "kind" of relation "orders" does not exist`.
  // SQL-en er idempotent (ADD COLUMN IF NOT EXISTS / CREATE INDEX IF NOT
  // EXISTS), så den kan trygt kjøres på hver oppstart.
  //
  // Fail-fast i prod: hvis migreringen ikke klarer å sikre alle påkrevde
  // kolonner/indekser, blokkerer vi bevisst connector-oppstart slik at
  // helse-sjekken feiler høyt — bedre enn at WooRetry-køen krasjer i
  // loop på `column "kind" does not exist`. I dev/test logger vi feilen
  // og lar serveren starte slik at utvikleren kan inspisere DB-en.
  try {
    const { runOrdersInvoicingMigration } = await import("./orders-invoicing-migration");
    await runOrdersInvoicingMigration();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error("Boot", `Orders invoicing-migration feilet: ${msg}`);
    if (process.env.NODE_ENV === "production") {
      // Re-throw stopper IIFE-en og lar process.on('unhandledRejection')
      // logge — autoscale-deploy markerer da denne instansen som
      // unhealthy slik at trafikken aldri når WooRetry-løkken.
      throw err;
    }
  }

  // Task #481 — registrer alle bro-baserte connectors i base-registry-en.
  bootConnectorRegistry();

  // Task #487 — Idempotent demo-front for storefront-kontrakt-testing.
  try {
    const { ensureStorefrontDemoFront } = await import("./seed-storefront-demo");
    await ensureStorefrontDemoFront();
  } catch (err) {
    logger.warn("Boot", "Kunne ikke seede storefront-demo-fronten", { error: String(err) });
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

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    const status = err.status || err.statusCode || 500;
    const message = status >= 500 ? "Internal Server Error" : (err.message || "An error occurred");
    logger.error("Express", err.message || String(err), status >= 500 ? { stack: err.stack } : undefined);
    res.status(status).json({ error: message });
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
      host: "0.0.0.0",
      reusePort: true,
    },
    async () => {
      log(`serving on port ${port}`);
      try {
        const { warmPredictionEngine } = await import("./prediction-engine");
        await warmPredictionEngine();
      } catch (err: any) {
        logger.info("Startup", `Prediction engine warm-up skipped: ${err.message}`);
      }
      try {
        const { runOreMigration } = await import("./ore-to-kroner-migration");
        await runOreMigration();
      } catch (err: any) {
        logger.info("Startup", `Øre-migration skipped: ${err.message}`);
      }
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
    },
  );
})();
