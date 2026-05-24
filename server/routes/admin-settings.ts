import type { Express } from "express";
import { storage } from "../storage";
import { requireAdmin, requireSection, requireEditPermission, requireDeletePermission } from "../auth";
import { articles, orders, customers, users, auditLogs } from "@shared/schema";
import { db } from "../db";
import { or, ilike, eq, avg, gt, count, and, isNotNull, sql, desc, gte, lte } from "drizzle-orm";
import { generateApiKey } from "../api-v1";
import { z } from "zod";
import { logger } from "../logger";
import { logAudit } from "../audit";
import multer from "multer";
import { execFileSync } from "child_process";
import { readFileSync, statSync } from "fs";
import path from "path";

// Task #944 / #1437 — Build-info for miljø-velgeren i admin-shell. Beregnes
// én gang ved modul-load (verdien er konstant for hele prosess-levetiden)
// slik at `/api/admin/build-info` blir en billig in-memory lookup.
// `version` leses fra `package.json`; `lastDeployAt` faller tilbake i denne
// rekkefølgen:
//   (1) `dist/build-info.json` skrevet av `script/build.ts` — *eneste* kilde
//       som er garantert nøyaktig i en deploy-bundle (ingen git-historikk,
//       og `dist/index.cjs`-mtime kan endres av deploy-pipelinen)
//   (2) eksplisitt env-var (`BUILD_TIMESTAMP` / `DEPLOY_TIMESTAMP`)
//   (3) HEAD-commit fra git (cwd) — kun i dev/CI hvor `.git/` er tilgjengelig
//   (4) mtime på `dist/index.cjs` for produksjons-bundlen
//   (5) prosess-start
// `commitSha` foretrekker også build-artefaktet over git/env.
type BuildInfo = {
  version: string;
  lastDeployAt: string;
  commitSha: string | null;
  source: "build-artifact" | "env" | "git" | "dist-mtime" | "process-start";
};
let cachedBuildInfo: BuildInfo | null = null;

function readBuildInfoArtifact(): { buildTimestamp?: string; commitSha?: string | null; version?: string } | null {
  try {
    const raw = readFileSync(path.resolve(process.cwd(), "dist/build-info.json"), "utf-8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const buildTimestamp = typeof parsed.buildTimestamp === "string" ? parsed.buildTimestamp : undefined;
    const commitSha = typeof parsed.commitSha === "string" ? parsed.commitSha : null;
    const version = typeof parsed.version === "string" ? parsed.version : undefined;
    return { buildTimestamp, commitSha, version };
  } catch {
    return null;
  }
}

function computeBuildInfo(): BuildInfo {
  let version = "0.0.0";
  try {
    const pkgRaw = readFileSync(path.resolve(process.cwd(), "package.json"), "utf-8");
    const pkg = JSON.parse(pkgRaw) as { version?: unknown };
    if (typeof pkg.version === "string" && pkg.version.trim()) version = pkg.version.trim();
  } catch {
    // beholder default
  }

  // Foretrekk build-artefakt for både version og commit-sha hvis det er
  // tilgjengelig (typisk i produksjons-deploys hvor git ikke er med).
  const artifact = readBuildInfoArtifact();
  if (artifact?.version && artifact.version.trim()) version = artifact.version.trim();

  let commitSha: string | null = artifact?.commitSha ?? null;
  if (!commitSha) {
    const envSha = (process.env.BUILD_COMMIT_SHA || "").trim();
    if (envSha) commitSha = envSha;
  }
  if (!commitSha) {
    try {
      commitSha = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 1500,
      }).toString().trim() || null;
    } catch {
      commitSha = null;
    }
  }

  // 1) build-artefakt skrevet av build-pipelinen (mest nøyaktig i prod)
  if (artifact?.buildTimestamp) {
    const d = new Date(artifact.buildTimestamp);
    if (!Number.isNaN(d.getTime())) {
      return { version, lastDeployAt: d.toISOString(), commitSha, source: "build-artifact" };
    }
  }

  // 2) eksplisitt env-overstyring
  const envTs = (process.env.BUILD_TIMESTAMP || process.env.DEPLOY_TIMESTAMP || "").trim();
  if (envTs) {
    const d = new Date(envTs);
    if (!Number.isNaN(d.getTime())) {
      return { version, lastDeployAt: d.toISOString(), commitSha, source: "env" };
    }
  }

  // 3) git HEAD-commit-tid
  try {
    const iso = execFileSync("git", ["log", "-1", "--format=%cI"], {
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 1500,
    }).toString().trim();
    if (iso) {
      const d = new Date(iso);
      if (!Number.isNaN(d.getTime())) {
        return { version, lastDeployAt: d.toISOString(), commitSha, source: "git" };
      }
    }
  } catch {
    // fall through
  }

  // 4) build-artefakt mtime (produksjon)
  try {
    const s = statSync(path.resolve(process.cwd(), "dist/index.cjs"));
    return { version, lastDeployAt: s.mtime.toISOString(), commitSha, source: "dist-mtime" };
  } catch {
    // fall through
  }

  // 5) prosess-start
  const startMs = Date.now() - Math.round(process.uptime() * 1000);
  return { version, lastDeployAt: new Date(startMs).toISOString(), commitSha, source: "process-start" };
}
export function getBuildInfo(): BuildInfo {
  if (!cachedBuildInfo) cachedBuildInfo = computeBuildInfo();
  return cachedBuildInfo;
}

const createApiKeySchema = z.object({
  name: z.string().min(1, "Navn er påkrevd").max(200),
  permissions: z.array(z.string()).optional().default(["*"]),
  rateLimit: z.number().int().min(1).max(100000).optional().default(1000),
  expiresAt: z.string().nullable().optional().transform(v => v ? new Date(v) : null),
});

const updateApiKeySchema = z.object({
  name: z.string().min(1).max(200).optional(),
  permissions: z.array(z.string()).optional(),
  rateLimit: z.number().int().min(1).max(100000).optional(),
  isActive: z.boolean().optional(),
  expiresAt: z.string().nullable().optional().transform(v => v ? new Date(v) : null),
});

const createWebhookSchema = z.object({
  name: z.string().min(1, "Navn er påkrevd").max(200),
  url: z.string().url("Ugyldig URL"),
  events: z.array(z.string()).optional().default([]),
  isActive: z.boolean().optional().default(true),
});

const updateWebhookSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  url: z.string().url("Ugyldig URL").optional(),
  events: z.array(z.string()).optional(),
  isActive: z.boolean().optional(),
});

const createSiteSchema = z.object({
  name: z.string().min(1, "Navn er påkrevd").max(200),
  baseUrl: z.string().url("Ugyldig URL").min(1, "URL er påkrevd"),
  displayName: z.string().max(200).optional().nullable(),
  siteType: z.string().max(50).optional(),
  wooConsumerKey: z.string().optional().nullable(),
  wooConsumerSecret: z.string().optional().nullable(),
  themeColor: z.string().max(20).optional(),
  logoUrl: z.string().max(2000).optional().nullable(),
  stripeEnabled: z.boolean().optional(),
  stripePublishableKey: z.string().optional().nullable(),
  stripeSecretKey: z.string().optional().nullable(),
  stripeWebhookSecret: z.string().optional().nullable(),
  isActive: z.boolean().optional().default(true),
});

const updateSiteSchema = createSiteSchema.partial();

// Task #801 — Pure helper for å resolve verts-navn for prod/staging/dev fra
// `site_settings` med fallback til runtime-config. Holdt ren (ingen IO) slik
// at den kan unit-testes uten Express- eller DB-stack. Returverdiens
// rekkefølge er stabil (prod, staging, dev) — klienten kan slå opp på `key`.
export type ResolvedEnvironment = { key: "prod" | "staging" | "dev"; host: string | null };
export function resolveEnvironmentHosts(
  settings: Record<string, string | null | undefined>,
  env: NodeJS.ProcessEnv,
): ResolvedEnvironment[] {
  const replitDomains = (env.REPLIT_DOMAINS || "")
    .split(",")
    .map((d) => d.trim())
    .filter(Boolean);
  const primaryReplitDomain = replitDomains[0] || null;
  const replitDevDomain = (env.REPLIT_DEV_DOMAIN || "").trim() || null;

  const pick = (settingsKey: string, envKey: string, fallback: string | null): string | null => {
    const fromSettings = (settings[settingsKey] ?? "").toString().trim();
    if (fromSettings) return fromSettings;
    const fromEnv = (env[envKey] || "").trim();
    if (fromEnv) return fromEnv;
    return fallback || null;
  };

  return [
    { key: "prod",    host: pick("envProdHost",    "ENV_PROD_HOST",    primaryReplitDomain) },
    // Andre Replit-domene brukes ofte som staging når flere er konfigurert.
    { key: "staging", host: pick("envStagingHost", "ENV_STAGING_HOST", replitDomains[1] || null) },
    { key: "dev",     host: pick("envDevHost",     "ENV_DEV_HOST",     replitDevDomain) },
  ];
}

const templateSchema = z.object({
  name: z.string().min(1, "Navn er påkrevd").max(200),
  description: z.string().max(1000).optional().nullable(),
  content: z.string().min(1, "Innhold er påkrevd"),
  category: z.string().max(100).optional().nullable(),
  tags: z.string().max(500).optional().nullable(),
});

export function registerAdminSettingsRoutes(app: Express) {
  app.get("/api/templates", requireAdmin, requireSection("innhold"), async (_req, res) => {
    try {
      const templates = await storage.getArticleTemplates();
      res.json(templates);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente maler", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente maler" });
    }
  });

  app.get("/api/templates/:id", requireAdmin, requireSection("innhold"), async (req, res) => {
    try {
      const template = await storage.getArticleTemplateById(req.params.id);
      if (!template) {
        return res.status(404).json({ error: "Mal ikke funnet" });
      }
      res.json(template);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente mal", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente mal" });
    }
  });

  app.post("/api/templates", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const parsed = templateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const template = await storage.createArticleTemplate(parsed.data);
      res.json(template);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke opprette mal", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette mal" });
    }
  });

  app.put("/api/templates/:id", requireAdmin, requireSection("innhold"), requireEditPermission, async (req, res) => {
    try {
      const parsed = templateSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const template = await storage.updateArticleTemplate(req.params.id, parsed.data);
      if (!template) {
        return res.status(404).json({ error: "Mal ikke funnet" });
      }
      res.json(template);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke oppdatere mal", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere mal" });
    }
  });

  app.delete("/api/templates/:id", requireAdmin, requireSection("innhold"), requireDeletePermission, async (req, res) => {
    try {
      await storage.deleteArticleTemplate(req.params.id);
      res.json({ success: true });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke slette mal", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette mal" });
    }
  });

  app.post("/api/templates/:id/use", requireAdmin, requireSection("innhold"), async (req, res) => {
    try {
      const template = await storage.getArticleTemplateById(req.params.id);
      if (!template) {
        return res.status(404).json({ error: "Mal ikke funnet" });
      }
      await storage.incrementTemplateUsage(req.params.id);
      res.json({ content: template.content });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke bruke mal", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke bruke mal" });
    }
  });

  app.get("/api/admin/api-keys", requireAdmin, requireSection("system"), async (req, res) => {
    try {
      const keys = await storage.getApiKeys();
      const safeKeys = keys.map(k => ({
        id: k.id,
        name: k.name,
        keyPrefix: k.keyPrefix,
        permissions: k.permissions,
        rateLimit: k.rateLimit,
        isActive: k.isActive,
        lastUsedAt: k.lastUsedAt,
        expiresAt: k.expiresAt,
        createdAt: k.createdAt,
      }));
      res.json(safeKeys);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente API-nøkler", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente API-nøkler" });
    }
  });

  app.post("/api/admin/api-keys", requireAdmin, requireSection("system"), requireEditPermission, async (req, res) => {
    try {
      const parsed = createApiKeySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const { key, prefix, hash } = generateApiKey();
      const apiKeyRecord = await storage.createApiKey({
        name: parsed.data.name,
        keyHash: hash,
        keyPrefix: prefix,
        permissions: parsed.data.permissions,
        rateLimit: parsed.data.rateLimit,
        isActive: true,
        expiresAt: parsed.data.expiresAt || null,
      });
      res.status(201).json({ 
        ...apiKeyRecord,
        key,
        message: 'Lagre denne API-nøkkelen - den vises ikke igjen'
      });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke opprette API-nøkkel", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette API-nøkkel" });
    }
  });

  app.put("/api/admin/api-keys/:id", requireAdmin, requireSection("system"), requireEditPermission, async (req, res) => {
    try {
      const parsed = updateApiKeySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const apiKeyRecord = await storage.updateApiKey(req.params.id, {
        name: parsed.data.name,
        permissions: parsed.data.permissions,
        rateLimit: parsed.data.rateLimit,
        isActive: parsed.data.isActive,
        expiresAt: parsed.data.expiresAt,
      });
      if (!apiKeyRecord) {
        return res.status(404).json({ error: "API-nøkkel ikke funnet" });
      }
      res.json(apiKeyRecord);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke oppdatere API-nøkkel", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere API-nøkkel" });
    }
  });

  app.delete("/api/admin/api-keys/:id", requireAdmin, requireSection("system"), requireDeletePermission, async (req, res) => {
    try {
      await storage.deleteApiKey(req.params.id);
      res.json({ success: true });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke slette API-nøkkel", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette API-nøkkel" });
    }
  });

  app.get("/api/admin/webhooks", requireAdmin, requireSection("system"), async (req, res) => {
    try {
      const webhooks = await storage.getWebhooks();
      const safeWebhooks = webhooks.map(w => ({
        ...w,
        secret: '••••••••',
      }));
      res.json(safeWebhooks);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente webhooks", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente webhooks" });
    }
  });

  app.post("/api/admin/webhooks", requireAdmin, requireSection("system"), requireEditPermission, async (req, res) => {
    try {
      const parsed = createWebhookSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const { randomBytes } = await import('crypto');
      const secret = randomBytes(32).toString('hex');
      const webhook = await storage.createWebhook({ ...parsed.data, secret });
      res.status(201).json(webhook);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke opprette webhook", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette webhook" });
    }
  });

  app.put("/api/admin/webhooks/:id", requireAdmin, requireSection("system"), requireEditPermission, async (req, res) => {
    try {
      const parsed = updateWebhookSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const webhook = await storage.updateWebhook(req.params.id, parsed.data);
      if (!webhook) {
        return res.status(404).json({ error: "Webhook ikke funnet" });
      }
      res.json({ ...webhook, secret: '••••••••' });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke oppdatere webhook", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere webhook" });
    }
  });

  app.delete("/api/admin/webhooks/:id", requireAdmin, requireSection("system"), requireDeletePermission, async (req, res) => {
    try {
      await storage.deleteWebhook(req.params.id);
      res.json({ success: true });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke slette webhook", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette webhook" });
    }
  });

  app.get("/api/admin/webhooks/:id/deliveries", requireAdmin, requireSection("system"), async (req, res) => {
    try {
      const deliveries = await storage.getWebhookDeliveries(req.params.id, 50);
      res.json(deliveries);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente leveranser", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente leveranser" });
    }
  });

  // Task #3143 — PSP event ledger-endepunkter.
  app.get("/api/admin/webhooks/events", requireAdmin, requireSection("system"), async (req, res) => {
    try {
      const { listPspWebhookEvents } = await import("../services/payments/psp-webhook-events");
      const provider = req.query.provider as string | undefined;
      const eventType = req.query.eventType as string | undefined;
      const processedParam = req.query.processed as string | undefined;
      const fromTime = req.query.from ? new Date(req.query.from as string) : undefined;
      const toTime = req.query.to ? new Date(req.query.to as string) : undefined;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
      const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;
      const processed = processedParam === "true" ? true : processedParam === "false" ? false : undefined;
      const result = await listPspWebhookEvents({ provider, eventType, processed, fromTime, toTime, limit, offset });
      res.json(result);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente PSP-events", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente PSP-events" });
    }
  });

  app.get("/api/admin/webhooks/events/:id", requireAdmin, requireSection("system"), async (req, res) => {
    try {
      const { getPspWebhookEvent } = await import("../services/payments/psp-webhook-events");
      const event = await getPspWebhookEvent(req.params.id);
      if (!event) return res.status(404).json({ error: "Event ikke funnet" });
      res.json(event);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente PSP-event", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente PSP-event" });
    }
  });

  app.post("/api/admin/webhooks/events/:id/replay", requireAdmin, requireSection("system"), async (req, res) => {
    try {
      const { getPspWebhookEvent, incrementPspEventRetry } = await import("../services/payments/psp-webhook-events");
      const event = await getPspWebhookEvent(req.params.id);
      if (!event) return res.status(404).json({ error: "Event ikke funnet" });

      await incrementPspEventRetry(event.id);

      // Re-dispatch via provider-spesifikk handler.
      const raw = event.rawPayload as Record<string, unknown>;

      // Helper: hvis replay lykkes, merk originalraden som prosessert slik at
      // den ikke henger som "Ventende" i event-loggen.
      const finalizeReplay = async (result: { ok: boolean }) => {
        if (result.ok) {
          await markPspEventProcessed(event.id);
        }
      };

      if (event.provider === "stripe") {
        const { handleStripeEvent } = await import("../services/payments/stripe-webhook-handler");
        // Task #3143: replay-tag prefikser event-id slik at admin-replay aldri
        // dedupes mot ekte events på payment_events.provider_event_id UNIQUE.
        const result = await handleStripeEvent(raw as unknown as import("stripe").default.Event, event.frontId ?? null, { tag: `admin-replay-${event.id}` });
        await finalizeReplay(result);
        return res.json({ ok: result.ok, message: result.ok ? "Replay sendt" : (result as { error: string }).error });
      } else if (event.provider === "vipps") {
        const { handleVippsEvent } = await import("../services/payments/vipps-webhook-handler");
        const result = await handleVippsEvent(raw, event.frontId ?? null, { tag: `admin-replay-${event.id}` });
        await finalizeReplay(result);
        return res.json({ ok: result.ok, message: result.ok ? "Replay sendt" : (result as { error: string }).error });
      } else if (event.provider === "klarna") {
        const { handleKlarnaEvent } = await import("../services/payments/klarna-webhook-handler");
        const { resolveProvider } = await import("../services/payments/registry");
        const { KlarnaAdapter } = await import("../services/payments/klarna-adapter");
        // Task #3143: hent den faktisk konfigurerte KlarnaAdapter fra registry
        // slik at replay bruker korrekte credentials — ikke en tom konstruktør
        // som kaster ved konstruksjon.
        let klarnaAdapter: InstanceType<typeof KlarnaAdapter>;
        try {
          const provider = await resolveProvider(event.frontId ?? null, "klarna");
          if (!(provider instanceof KlarnaAdapter)) {
            return res.status(422).json({ ok: false, error: "Klarna ikke konfigurert for dette frontet" });
          }
          klarnaAdapter = provider;
        } catch {
          return res.status(422).json({ ok: false, error: "Klarna ikke konfigurert for dette frontet" });
        }
        const syntheticEvent = {
          eventId: `replay:admin-replay-${event.id}:${event.eventId}`,
          eventType: event.eventType,
          data: raw,
        };
        // Ingen mockKlarnaOrder: handleren fetcher live fra Klarna API (replay
        // av ekte production-events). Dedupe-bypass skjer via event-id-prefiks
        // `replay:<tag>:` som er satt i syntheticEvent.eventId over.
        const result = await handleKlarnaEvent(syntheticEvent, event.frontId ?? null, klarnaAdapter, { tag: `admin-replay-${event.id}` });
        await finalizeReplay(result);
        return res.json({ ok: result.ok, message: result.ok ? "Replay sendt" : (result as { error: string }).error });
      }

      return res.status(400).json({ error: `Ukjent provider: ${event.provider}` });
    } catch (error: unknown) {
      logger.error("Admin", "Replay feilet", { error: String(error) });
      res.status(500).json({ error: "Replay feilet" });
    }
  });

  app.get("/api/admin/sites", requireAdmin, requireSection("system"), async (req, res) => {
    try {
      const allSites = await storage.getSites();
      const safeSites = allSites.map(site => ({
        ...site,
        wooConsumerSecret: site.wooConsumerSecret ? '••••••••' : null,
        stripeSecretKey: site.stripeSecretKey ? '••••••••' : null,
        stripeWebhookSecret: site.stripeWebhookSecret ? '••••••••' : null,
      }));
      res.json(safeSites);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente sider", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente sider" });
    }
  });

  app.get("/api/admin/sites/:id", requireAdmin, requireSection("system"), async (req, res) => {
    try {
      const site = await storage.getSiteById(req.params.id);
      if (!site) {
        return res.status(404).json({ error: "Side ikke funnet" });
      }
      const safeSite = {
        ...site,
        wooConsumerSecret: site.wooConsumerSecret ? '••••••••' : null,
        stripeSecretKey: site.stripeSecretKey ? '••••••••' : null,
        stripeWebhookSecret: site.stripeWebhookSecret ? '••••••••' : null,
      };
      res.json(safeSite);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente side", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente side" });
    }
  });

  app.post("/api/admin/sites", requireAdmin, requireSection("system"), requireEditPermission, async (req, res) => {
    try {
      const parsed = createSiteSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const site = await storage.createSite(parsed.data);
      res.status(201).json(site);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke opprette side", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke opprette side" });
    }
  });

  app.put("/api/admin/sites/:id", requireAdmin, requireSection("system"), requireEditPermission, async (req, res) => {
    try {
      const parsed = updateSiteSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const site = await storage.updateSite(req.params.id, parsed.data);
      if (!site) {
        return res.status(404).json({ error: "Side ikke funnet" });
      }
      res.json(site);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke oppdatere side", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke oppdatere side" });
    }
  });

  app.delete("/api/admin/sites/:id", requireAdmin, requireSection("system"), requireDeletePermission, async (req, res) => {
    try {
      await storage.deleteSite(req.params.id);
      res.json({ success: true });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke slette side", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke slette side" });
    }
  });

  app.get("/api/admin/jobs", requireAdmin, async (_req, res) => {
    try {
      const { jobQueue } = await import("../job-queue");
      const jobs = jobQueue.getAllJobs();
      res.json(jobs);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente jobber", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente jobber" });
    }
  });

  app.get("/api/admin/jobs/:id", requireAdmin, async (req, res) => {
    try {
      const { jobQueue } = await import("../job-queue");
      const job = jobQueue.getJob(req.params.id);
      if (!job) {
        return res.status(404).json({ error: "Jobb ikke funnet" });
      }
      res.json(job);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente jobb", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente jobb" });
    }
  });

  app.post("/api/admin/jobs/:id/cancel", requireAdmin, async (req, res) => {
    try {
      const { jobQueue } = await import("../job-queue");
      const cancelled = jobQueue.cancelJob(req.params.id);
      if (!cancelled) {
        return res.status(400).json({ error: "Jobben kan ikke avbrytes (allerede fullført eller feilet)" });
      }
      logAudit(req, "cancel", "job", req.params.id);
      res.json({ success: true });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke avbryte jobb", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke avbryte jobb" });
    }
  });

  app.post("/api/admin/jobs/:id/retry", requireAdmin, async (req, res) => {
    try {
      const { jobQueue } = await import("../job-queue");
      const newJob = jobQueue.retryJob(req.params.id);
      if (!newJob) {
        return res.status(400).json({ error: "Bare feilede jobber kan kjøres på nytt" });
      }
      logAudit(req, "retry", "job", req.params.id);
      res.json(newJob);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke kjøre jobb på nytt", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke kjøre jobb på nytt" });
    }
  });

  app.get("/api/admin/dashboard-kpi-extras", requireAdmin, async (_req, res) => {
    try {
      const [seoResult] = await db
        .select({ avgScore: avg(articles.seoScore) })
        .from(articles)
        .where(and(eq(articles.status, "published"), isNotNull(articles.seoScore)));
      const avgSeoScore = Math.round(Number(seoResult?.avgScore || 0));

      const [totalResult] = await db.select({ total: count() }).from(customers);
      const [repeatResult] = await db.select({ total: count() }).from(customers).where(gt(customers.totalOrders, 1));
      const totalCustomers = Number(totalResult?.total || 0);
      const repeatCustomers = Number(repeatResult?.total || 0);
      const repeatRate = totalCustomers > 0 ? Math.round((repeatCustomers / totalCustomers) * 1000) / 10 : 0;

      res.json({ avgSeoScore, repeatRate });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente KPI-extras", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente KPI-extras" });
    }
  });

  app.get("/api/admin/audit-logs", requireAdmin, async (req, res) => {
    try {
      const { action, entityType, entityId, adminUser, startDate, endDate, aiSuggested, limit: limitParam, offset: offsetParam } = req.query;
      const conditions = [];
      if (action && typeof action === "string") conditions.push(eq(auditLogs.action, action));
      if (entityType && typeof entityType === "string") conditions.push(eq(auditLogs.entityType, entityType));
      // Task #2121 — filter på spesifikk entitet (f.eks. enkelt
      // affiliate-kommisjon) så per-rad-historikk i admin-UI bare viser
      // logger for den raden, ikke alle av samme entityType.
      if (entityId && typeof entityId === "string") conditions.push(eq(auditLogs.entityId, entityId));
      if (adminUser && typeof adminUser === "string") conditions.push(eq(auditLogs.adminUser, adminUser));
      if (startDate && typeof startDate === "string") conditions.push(gte(auditLogs.createdAt, new Date(startDate)));
      if (endDate && typeof endDate === "string") conditions.push(lte(auditLogs.createdAt, new Date(endDate)));
      // Task #1125 — Filtrer på AI-foreslåtte handlinger via JSONB-feltet
      // `details->>'aiSuggested'` som copilot-rutene allerede setter til "true".
      if (aiSuggested === "true" || aiSuggested === "1") {
        conditions.push(sql`${auditLogs.details}->>'aiSuggested' = 'true'`);
      }

      const parsedLimit = Math.min(parseInt(limitParam as string, 10) || 50, 200);
      const parsedOffset = parseInt(offsetParam as string, 10) || 0;

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const [logs, [countResult]] = await Promise.all([
        db.select({
          id: auditLogs.id,
          adminUser: auditLogs.adminUser,
          action: auditLogs.action,
          entityType: auditLogs.entityType,
          entityId: auditLogs.entityId,
          details: auditLogs.details,
          ipAddress: auditLogs.ipAddress,
          createdAt: auditLogs.createdAt,
          adminUsername: users.username,
          adminDisplayName: users.displayName,
        })
          .from(auditLogs)
          .leftJoin(users, eq(auditLogs.adminUser, users.id))
          .where(whereClause)
          .orderBy(desc(auditLogs.createdAt))
          .limit(parsedLimit)
          .offset(parsedOffset),
        db.select({ total: count() }).from(auditLogs).where(whereClause),
      ]);

      const enrichedLogs = logs.map(log => ({
        ...log,
        adminUsername: log.adminDisplayName || log.adminUsername || log.adminUser.substring(0, 8) + "...",
      }));

      res.json({ logs: enrichedLogs, total: Number(countResult?.total || 0) });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente audit-logg", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente audit-logg" });
    }
  });

  const settingsUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (file.mimetype.startsWith("image/")) cb(null, true);
      else cb(new Error("Bare bildefiler er tillatt"));
    },
  });

  app.post("/api/admin/site-settings/upload", requireAdmin, requireSection("system"), requireEditPermission, settingsUpload.single("file"), async (req, res) => {
    try {
      const file = (req as Express.Request & { file?: Express.Multer.File }).file;
      if (!file) return res.status(400).json({ error: "Ingen fil mottatt" });

      const { objectStorageClient: osc } = await import("../replit_integrations/object_storage/objectStorage");
      const publicPaths = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
      const firstPath = publicPaths.split(",")[0]?.trim();
      if (!firstPath) return res.status(500).json({ error: "Object storage ikke konfigurert" });

      const parts = firstPath.replace(/^\//, "").split("/");
      const bucketName = parts[0];
      const prefix = parts.slice(1).join("/");

      const ext = file.originalname.split(".").pop() || "png";
      const filename = `site-settings-${Date.now()}.${ext}`;
      const objectName = `${prefix}/site-settings/${filename}`;
      const bucket = osc.bucket(bucketName);
      const obj = bucket.file(objectName);
      await obj.save(file.buffer, {
        contentType: file.mimetype,
        metadata: { cacheControl: "public, max-age=31536000" },
      });

      const imageUrl = `/public/site-settings/${filename}`;
      res.json({ imageUrl });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke laste opp fil", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke laste opp fil" });
    }
  });

  app.get("/api/admin/site-settings", requireAdmin, requireSection("system"), async (_req, res) => {
    try {
      const settings = await storage.getSiteSettings();
      res.json(settings);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente nettstedsinnstillinger", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente nettstedsinnstillinger" });
    }
  });

  app.put("/api/admin/site-settings", requireAdmin, requireSection("system"), requireEditPermission, async (req, res) => {
    try {
      const body = req.body;
      if (!body || typeof body !== "object") {
        return res.status(400).json({ error: "Ugyldig data" });
      }
      const allowedKeys = [
        "siteName", "tagline", "companyName", "logoUrl",
        "contactEmail", "contactPhone", "contactAddress", "contactZipCode", "contactCity",
        "socialFacebook", "socialInstagram", "socialTiktok", "socialYoutube",
        "seoDefaultTitle", "seoDefaultDescription", "seoDefaultKeywords", "seoOgImage",
        "campaignAutoSuggest", "campaignDefaultPlatforms",
        "driftStaleSyncHours", "driftFailureRateThreshold",
        "orgNumber", "invoiceRecipients",
        // Task #1387 — Vedlikeholdes via Innstillinger → Support-mottakere.
        // Brukes av support-followup-sla-alerts; faller tilbake til
        // SUPPORT_EMAIL/ADMIN_EMAIL hvis lista er tom.
        "supportRecipients",
        // Task #801 — verts-navn for prod/staging/dev som vises i miljø-velgeren
        // i admin-shell. Kan settes manuelt; ellers faller endepunktet
        // /api/admin/environments tilbake til runtime-config (REPLIT_DOMAINS).
        "envProdHost", "envStagingHost", "envDevHost",
      ];
      const settings: Record<string, string | null> = {};
      for (const key of allowedKeys) {
        if (key in body) {
          settings[key] = body[key] === "" ? null : body[key];
        }
      }
      await storage.upsertSiteSettings(settings);
      logAudit(req, "update", "site_settings", null, { keys: Object.keys(settings) });
      const updated = await storage.getSiteSettings();
      res.json(updated);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke lagre nettstedsinnstillinger", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke lagre nettstedsinnstillinger" });
    }
  });

  app.get("/api/site-settings", async (_req, res) => {
    try {
      res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=60');
      const settings = await storage.getSiteSettings();
      res.json(settings);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente nettstedsinnstillinger", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente nettstedsinnstillinger" });
    }
  });

  app.get("/api/admin/org-settings", requireAdmin, async (_req, res) => {
    try {
      const settings = await storage.getSiteSettings();
      const recipientsRaw = settings.invoiceRecipients || "[]";
      let invoiceRecipients: { name: string; email: string; type: "Faktura" | "Kvittering"; enabled: boolean }[] = [];
      try {
        const parsed = JSON.parse(recipientsRaw);
        if (Array.isArray(parsed)) {
          invoiceRecipients = parsed
            .filter((r) => r && typeof r === "object" && typeof r.email === "string")
            .map((r) => ({
              name: typeof r.name === "string" ? r.name : "",
              email: r.email,
              type: r.type === "Kvittering" ? "Kvittering" : "Faktura",
              enabled: r.enabled !== false,
            }));
        }
      } catch {}
      // Task #1387 — Support-mottakere lagres i samme org-settings-tabell
      // (`site_settings.supportRecipients`) og leveres tilbake i
      // /api/admin/org-settings slik at Innstillinger-UI-et får alt i ett
      // kall. Parsen er bevisst tilgivende — ugyldig JSON gir tom liste.
      const supportRaw = settings.supportRecipients || "[]";
      let supportRecipients: { name: string; email: string; enabled: boolean }[] = [];
      try {
        const parsed = JSON.parse(supportRaw);
        if (Array.isArray(parsed)) {
          supportRecipients = parsed
            .filter((r) => r && typeof r === "object" && typeof r.email === "string")
            .map((r) => ({
              name: typeof r.name === "string" ? r.name : "",
              email: r.email,
              enabled: r.enabled !== false,
            }));
        }
      } catch {}
      res.json({
        companyName: settings.companyName || null,
        contactEmail: settings.contactEmail || null,
        contactAddress: settings.contactAddress || null,
        contactZipCode: settings.contactZipCode || null,
        contactCity: settings.contactCity || null,
        orgNumber: settings.orgNumber || null,
        invoiceRecipients,
        supportRecipients,
      });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente org-innstillinger", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente org-innstillinger" });
    }
  });

  app.put("/api/admin/org-settings/invoice-recipients", requireAdmin, requireEditPermission, async (req, res) => {
    try {
      const recipientsSchema = z.array(z.object({
        name: z.string().max(120).default(""),
        email: z.string().email("Ugyldig e-postadresse"),
        type: z.enum(["Faktura", "Kvittering"]).default("Faktura"),
        enabled: z.boolean().default(true),
      })).max(20);
      const parsed = recipientsSchema.safeParse(req.body?.recipients ?? req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      await storage.upsertSiteSetting("invoiceRecipients", JSON.stringify(parsed.data));
      logAudit(req, "update", "site_settings", null, { keys: ["invoiceRecipients"] });
      res.json({ ok: true, invoiceRecipients: parsed.data });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke lagre faktura-mottakere", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke lagre faktura-mottakere" });
    }
  });

  // Task #1387 — Vedlikeholder support-mottakerne (negativ-svar/SLA-brudd-
  // varsler) fra Innstillinger-UI-et. Lagres i samme org-settings-tabell
  // som invoiceRecipients (`site_settings.supportRecipients`) og leses av
  // `resolveSupportRecipients()` med env (`SUPPORT_EMAIL`/`ADMIN_EMAIL`)
  // som fallback. Endringer trer i kraft uten redeploy fordi scheduler-
  // jobben henter lista pr. pass.
  app.put("/api/admin/org-settings/support-recipients", requireAdmin, requireEditPermission, async (req, res) => {
    try {
      const recipientsSchema = z.array(z.object({
        name: z.string().max(120).default(""),
        email: z.string().email("Ugyldig e-postadresse"),
        enabled: z.boolean().default(true),
      })).max(20);
      const parsed = recipientsSchema.safeParse(req.body?.recipients ?? req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      await storage.upsertSiteSetting("supportRecipients", JSON.stringify(parsed.data));
      logAudit(req, "update", "site_settings", null, { keys: ["supportRecipients"] });
      res.json({ ok: true, supportRecipients: parsed.data });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke lagre support-mottakere", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke lagre support-mottakere" });
    }
  });

  // Task #801 — Returnerer faktiske verts-navn for prod/staging/dev miljøene
  // som miljø-velgeren i admin-shell viser. Hosts hentes fra `site_settings`
  // (envProdHost / envStagingHost / envDevHost) hvis satt; ellers fra
  // runtime-config (REPLIT_DOMAINS / REPLIT_DEV_DOMAIN). Hvis ingen kilde
  // har en verdi returnerer vi `null` for den miljøet — klienten viser da
  // "ikke konfigurert" (ikke en hardkodet placeholder).
  app.get("/api/admin/environments", requireAdmin, async (_req, res) => {
    try {
      const settings = await storage.getSiteSettings();
      const environments = resolveEnvironmentHosts(settings, process.env);
      res.json({ environments });
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente miljø-verts", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente miljøer" });
    }
  });

  // Task #944 — Build-info for miljø-velgeren. Verdiene er konstante for
  // prosess-levetiden, så vi setter en lang `Cache-Control` slik at klient-
  // queryen blir billig. requireAdmin pga at commitSha kan lekke detalj.
  app.get("/api/admin/build-info", requireAdmin, async (_req, res) => {
    try {
      const info = getBuildInfo();
      res.setHeader("Cache-Control", "private, max-age=300");
      res.json(info);
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente build-info", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente build-info" });
    }
  });

  app.get("/api/admin/team", requireAdmin, async (_req, res) => {
    try {
      const team = await db.select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        active: users.active,
        avatarUrl: users.avatarUrl,
        title: users.title,
        team: users.team,
      }).from(users).where(eq(users.active, true)).orderBy(users.displayName);
      res.json(team.map((u) => ({
        id: u.id,
        name: u.displayName || u.email.split("@")[0],
        email: u.email,
        role: u.role,
        avatarUrl: u.avatarUrl ?? null,
        // Task #2938 — Stilling/team eksponert til drawer slik at superadmin
        // ser eksisterende verdier i innput-feltene før de oppdaterer.
        title: u.title ?? null,
        team: u.team ?? null,
      })));
    } catch (error: unknown) {
      logger.error("Admin", "Kunne ikke hente team", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente team" });
    }
  });

  app.get("/api/admin/search", requireAdmin, async (req, res) => {
    try {
      const q = (req.query.q as string || "").trim();
      if (!q || q.length < 2) {
        return res.json({ orders: [], articles: [], customers: [] });
      }
      const pattern = `%${q}%`;

      const [orderResults, articleResults, customerResults] = await Promise.all([
        db.select({
          id: orders.id,
          wooOrderId: orders.wooOrderId,
          firstName: orders.firstName,
          lastName: orders.lastName,
          email: orders.email,
          phone: orders.phone,
          orderValue: orders.orderValue,
          status: orders.status,
          createdAt: orders.createdAt,
        }).from(orders).where(
          or(
            ilike(orders.phone, pattern),
            ilike(orders.email, pattern),
            ilike(orders.id, pattern),
            ilike(orders.firstName, pattern),
            ilike(orders.lastName, pattern),
          )
        ).limit(5),

        db.select({
          id: articles.id,
          title: articles.title,
          slug: articles.slug,
          status: articles.status,
          publishedAt: articles.publishedAt,
        }).from(articles).where(
          or(
            ilike(articles.title, pattern),
            ilike(articles.slug, pattern),
          )
        ).limit(5),

        db.select({
          id: customers.id,
          phone: customers.phone,
          email: customers.email,
          firstName: customers.firstName,
          lastName: customers.lastName,
          totalOrders: customers.totalOrders,
          totalRevenue: customers.totalRevenue,
        }).from(customers).where(
          or(
            ilike(customers.phone, pattern),
            ilike(customers.email, pattern),
            ilike(customers.firstName, pattern),
            ilike(customers.lastName, pattern),
          )
        ).limit(5),
      ]);

      res.json({
        orders: orderResults,
        articles: articleResults,
        customers: customerResults,
      });
    } catch (error: unknown) {
      logger.error("Admin", "Admin search error", { error: String(error) });
      res.status(500).json({ error: "Søk feilet" });
    }
  });
}
