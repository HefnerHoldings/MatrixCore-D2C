// Task #2864 — Internal API for MatrixCORE Edge-runtime.
//
// Edge-noden (Cloudflare Worker eller Node-proxy under
// `packages/edge-gate/`) bruker disse endepunktene for å:
//   • Hente per-domene konfig + sorterte route-regler
//   • Poll-e cache-version-teller (bumpes ved storefront-list-cache-bus)
//   • Ingest-e pre-aggregerte 5-min-metrikker
//   • Logge fallbacks / errors / bot-blocks
//
// Auth: shared bearer-token `EDGE_GATE_INTERNAL_SECRET` (env-var).
// I dev tillates åpen tilgang fra `127.0.0.1` for å forenkle lokal
// integrasjon. Prod krever secret — fail-closed.
import type { Express, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { logger } from "../logger";
import {
  getEdgeGateConfigByDomain,
  ingestEdgeMetrics,
  recordEdgeGateEvent,
  getEdgeCacheVersion,
} from "../services/edge-gate";
import { EDGE_GATE_EVENT_KINDS } from "@shared/schema";

const TAG = "EdgeGateInternal";

function isLocalRequest(req: Request): boolean {
  const ip = req.ip ?? req.socket?.remoteAddress ?? "";
  return ip === "127.0.0.1" || ip === "::1" || ip.endsWith("::ffff:127.0.0.1");
}

function requireInternalSecret(req: Request, res: Response, next: NextFunction): void {
  const expected = process.env.EDGE_GATE_INTERNAL_SECRET;
  if (!expected) {
    if (process.env.NODE_ENV !== "production" && isLocalRequest(req)) {
      return next();
    }
    logger.warn(TAG, "EDGE_GATE_INTERNAL_SECRET ikke satt i prod — avviser");
    res.status(503).json({ error: "edge_gate_secret_missing" });
    return;
  }
  const header = req.header("authorization") ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  if (provided !== expected) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  next();
}

const metricsBucketSchema = z.object({
  bucketStart: z.string().or(z.date()),
  handler: z.string().nullable().optional(),
  action: z.enum(["takeover", "passthrough", "block"]),
  requests: z.number().int().nonnegative(),
  cacheHits: z.number().int().nonnegative().optional(),
  cacheMisses: z.number().int().nonnegative().optional(),
  originFallbacks: z.number().int().nonnegative().optional(),
  errors: z.number().int().nonnegative().optional(),
  botBlocks: z.number().int().nonnegative().optional(),
  latencyP50Ms: z.number().int().nullable().optional(),
  latencyP95Ms: z.number().int().nullable().optional(),
  latencyP99Ms: z.number().int().nullable().optional(),
});

const metricsIngestSchema = z.object({
  configId: z.string().min(1),
  tenantId: z.string().min(1),
  buckets: z.array(metricsBucketSchema).max(500),
});

const eventSchema = z.object({
  configId: z.string().min(1),
  tenantId: z.string().min(1),
  kind: z.enum(EDGE_GATE_EVENT_KINDS),
  path: z.string().min(1),
  method: z.string().optional(),
  status: z.number().int().optional(),
  latencyMs: z.number().int().optional(),
  handler: z.string().optional(),
  message: z.string().optional(),
  meta: z.record(z.unknown()).optional(),
});

export function registerInternalEdgeGateRoutes(app: Express): void {
  app.use("/api/internal/edge-gate", requireInternalSecret);

  // Hent konfig + regler for et domene. Edge-noden caller dette ved
  // oppstart og når cache-version bumpes.
  app.get("/api/internal/edge-gate/config", async (req: Request, res: Response) => {
    const domain = typeof req.query.domain === "string" ? req.query.domain : "";
    if (!domain) {
      res.status(400).json({ error: "domain_required" });
      return;
    }
    try {
      const result = await getEdgeGateConfigByDomain(domain);
      if (!result) {
        res.status(404).json({ error: "not_found" });
        return;
      }
      res.json({
        ...result,
        cacheVersion: getEdgeCacheVersion(),
      });
    } catch (err) {
      logger.error(TAG, "config_fetch_failed", { err: String(err) });
      res.status(500).json({ error: "internal" });
    }
  });

  // Cache-version. Edge-noden poller hvert 5–10s; ved endring kastes
  // foran-cachen for produktlister.
  app.get("/api/internal/edge-gate/cache-version", (_req: Request, res: Response) => {
    res.json({ version: getEdgeCacheVersion() });
  });

  // Metrikk-ingest. Pre-aggregerte 5-min buckets.
  app.post("/api/internal/edge-gate/metrics", async (req: Request, res: Response) => {
    const parsed = metricsIngestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_body", details: parsed.error.flatten() });
      return;
    }
    try {
      const result = await ingestEdgeMetrics(
        parsed.data.configId,
        parsed.data.tenantId,
        parsed.data.buckets.map(b => ({ ...b, handler: b.handler ?? null })),
      );
      res.json(result);
    } catch (err) {
      logger.error(TAG, "metrics_ingest_failed", { err: String(err) });
      res.status(500).json({ error: "internal" });
    }
  });

  // Event-logg (fallback / error / bot_block / rule_miss).
  app.post("/api/internal/edge-gate/events", async (req: Request, res: Response) => {
    const parsed = eventSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_body", details: parsed.error.flatten() });
      return;
    }
    try {
      await recordEdgeGateEvent(parsed.data);
      res.json({ ok: true });
    } catch (err) {
      logger.error(TAG, "event_log_failed", { err: String(err) });
      res.status(500).json({ error: "internal" });
    }
  });
}
