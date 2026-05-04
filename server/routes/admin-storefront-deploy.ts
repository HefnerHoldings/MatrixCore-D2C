// Task #575 — Admin-API for "Storefront deployment-konfig".
//
// Lar drift bytte hvilken admin-URL Royal Tan-fronten prater med, hvilken
// front-slug instansen serverer, og hvilken `distDir` den leser fra — uten
// å SSH-e inn i deployment-targetet for å redigere env-variabler. Verdiene
// lagres i `system_settings` (`storefront_deploy_config`-nøkkelen) slik at
// de overlever en deploy, og storefront-prosessen
// (`server/storefront-server.ts`) kan bootstrap-le verdien fra
// `GET /api/storefront/deploy-config` ved oppstart hvis env-variabelen
// `STOREFRONT_BOOTSTRAP_ADMIN_URL` er satt.
//
// Ruter (alle krever requireAdmin unntatt /effective som er public for
// at storefront-prosessen kan lese den uten cookie):
//   GET   /api/admin/storefront-deploy            — current config + audit
//   PUT   /api/admin/storefront-deploy            — lagre ny config
//   POST  /api/admin/storefront-deploy/test       — test-ping admin URL
//   POST  /api/admin/storefront-deploy/probe      — hent live /config.json
//   POST  /api/admin/storefront-deploy/confirm-restart  — bekreft restart utført
//   GET   /api/storefront/deploy-config           — public bootstrap
//
// SSRF-guard: alle URL-er som serveren henter fra (test/probe/PUT) må
// være https:// (med mindre `STOREFRONT_DEPLOY_ALLOW_INSECURE=true`) og
// kan ikke peke på loopback / private IPv4 / private IPv6 / .local- /
// .internal-suffiks. Dette hindrer at en (kompromittert) admin kan
// probe interne tjenester via vår server.

import type { Express } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import { logger } from "../logger";
import {
  getSystemSetting,
  setSystemSetting,
} from "../storage/fronts";
import { createAuditLog, getAuditLogs } from "../storage/system";
import {
  SYSTEM_SETTING_KEYS,
  storefrontDeployConfigSchema,
  EMPTY_STOREFRONT_DEPLOY_CONFIG,
  EMPTY_STOREFRONT_HEALTH_CONFIG,
  type StorefrontDeployConfig,
  type StorefrontHealthConfig,
} from "@shared/schema";

const TAG = "StorefrontDeploy";
const AUDIT_ENTITY = "storefront_deploy_config";

const ACTIONS = {
  UPDATE: "storefront_deploy.update",
  CONFIRM_RESTART: "storefront_deploy.confirm_restart",
  TEST: "storefront_deploy.test",
  // Task #900 — drift redigerer health-config (intervall, terskel, av/på).
  HEALTH_CONFIG: "storefront_deploy.health_config",
  // Manuell "kjør live-sjekk nå"-knapp i StorefrontDeploy-panelet.
  HEALTH_RUN_NOW: "storefront_deploy.health_run_now",
} as const;

// SSRF-guard. Samme idé som woo-credentials: krev https, blokker
// loopback / private nett. Kan myknes via env i lokalt utviklingsmiljø.
function assertSafeUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Ugyldig URL");
  }
  const allowInsecure = process.env.STOREFRONT_DEPLOY_ALLOW_INSECURE === "true";
  if (!allowInsecure) {
    if (parsed.protocol !== "https:") {
      throw new Error("URL må bruke https://");
    }
  } else if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("URL må bruke http:// eller https://");
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "" || host === "localhost") {
    if (!allowInsecure) throw new Error("URL kan ikke peke til localhost");
  }
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const o = v4.slice(1, 5).map((n) => Number(n));
    if (o.some((n) => n < 0 || n > 255)) throw new Error("Ugyldig IP-adresse");
    const [a, b] = o;
    if (
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a === 0
    ) {
      if (!allowInsecure) throw new Error("URL kan ikke peke til intern IP-adresse");
    }
  }
  if (host.startsWith("[")) {
    const v6 = host.slice(1, -1).toLowerCase();
    if (v6 === "::1" || v6.startsWith("fe80:") || v6.startsWith("fc") || v6.startsWith("fd")) {
      if (!allowInsecure) throw new Error("URL kan ikke peke til intern IPv6-adresse");
    }
  }
  if (host.endsWith(".local") || host.endsWith(".internal")) {
    if (!allowInsecure) throw new Error("URL kan ikke peke til interne domener");
  }
  return parsed;
}

function trimSlash(s: string): string {
  return s.replace(/\/+$/, "");
}

async function loadConfig(): Promise<StorefrontDeployConfig> {
  const raw = await getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.STOREFRONT_DEPLOY_CONFIG);
  if (!raw) return { ...EMPTY_STOREFRONT_DEPLOY_CONFIG };
  // tolerér ufullstendig blob — fyller med default
  const parsed = storefrontDeployConfigSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  logger.warn(TAG, "Ugyldig storefront_deploy_config — bruker default", {
    error: parsed.error.issues,
  });
  return { ...EMPTY_STOREFRONT_DEPLOY_CONFIG };
}

// Task #900 — Slår sammen lagret health-config med defaults slik at
// gamle rader (uten `health`-feltet) får hele formen.
function mergedHealth(cfg: StorefrontDeployConfig): StorefrontHealthConfig {
  return { ...EMPTY_STOREFRONT_HEALTH_CONFIG, ...(cfg.health ?? {}) };
}

function adminUserLabel(req: { user?: unknown }): string {
  const u = req.user as { id?: string; username?: string; email?: string } | undefined;
  return u?.username ?? u?.email ?? u?.id ?? "ukjent-admin";
}

function clientIp(req: { ip?: string; headers: Record<string, unknown> }): string | null {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0) return fwd.split(",")[0]!.trim();
  return req.ip ?? null;
}

const putSchema = z.object({
  adminBaseUrl: z.string().trim().min(1, "adminBaseUrl er påkrevd").max(500),
  frontSlug: z.string().trim().min(1).max(100).regex(/^[a-z][a-z0-9-]*$/, "lowercase + bindestrek"),
  distDir: z.string().trim().max(500).optional().default(""),
});

const testSchema = z.object({
  adminBaseUrl: z.string().trim().min(1).max(500),
  frontSlug: z.string().trim().min(1).max(100).optional().default("royal-tan"),
});

const probeSchema = z.object({
  storefrontUrl: z.string().trim().min(1).max(500).optional(),
});

// Henter live runtime-config fra storefront-prosessen via /config.json + /healthz.
// Gir UI-en svaret på "hva tror fronten den prater med akkurat nå?".
async function probeStorefront(rawUrl: string): Promise<{
  ok: boolean;
  url: string;
  config: { baseUrl: string | null; frontSlug: string | null } | null;
  health: Record<string, unknown> | null;
  error: string | null;
}> {
  let parsed: URL;
  try {
    parsed = assertSafeUrl(rawUrl);
  } catch (err) {
    return { ok: false, url: rawUrl, config: null, health: null, error: err instanceof Error ? err.message : String(err) };
  }
  const base = trimSlash(`${parsed.protocol}//${parsed.host}${parsed.pathname === "/" ? "" : parsed.pathname}`);
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const [confRes, healthRes] = await Promise.all([
      fetch(`${base}/config.json`, { redirect: "manual", signal: ctrl.signal }).catch((e) => {
        throw new Error(`config.json: ${e instanceof Error ? e.message : String(e)}`);
      }),
      fetch(`${base}/healthz`, { redirect: "manual", signal: ctrl.signal }).catch(() => null),
    ]);
    clearTimeout(t);
    if (confRes.status >= 300 && confRes.status < 400) {
      return { ok: false, url: base, config: null, health: null, error: `Uventet redirect (${confRes.status}) — avslått av SSRF-guard` };
    }
    if (!confRes.ok) {
      return { ok: false, url: base, config: null, health: null, error: `HTTP ${confRes.status} fra /config.json` };
    }
    const conf = (await confRes.json().catch(() => null)) as { baseUrl?: string | null; frontSlug?: string | null } | null;
    let health: Record<string, unknown> | null = null;
    if (healthRes && healthRes.ok) {
      health = (await healthRes.json().catch(() => null)) as Record<string, unknown> | null;
    }
    return {
      ok: true,
      url: base,
      config: conf ? { baseUrl: conf.baseUrl ?? null, frontSlug: conf.frontSlug ?? null } : { baseUrl: null, frontSlug: null },
      health,
      error: null,
    };
  } catch (err) {
    return { ok: false, url: base, config: null, health: null, error: err instanceof Error ? err.message : String(err) };
  }
}

// Test-ping mot `<adminBaseUrl>/api/storefront/v1/capabilities`. Tar med
// X-Front-Slug så vi får ekte features-blob tilbake (eller en deterministisk
// 404/feature_disabled hvis fronten ikke finnes på den admin-en).
async function testAdminConnection(rawUrl: string, frontSlug: string): Promise<{
  ok: boolean;
  url: string;
  status: number | null;
  ms: number | null;
  body: unknown;
  error: string | null;
}> {
  let parsed: URL;
  try {
    parsed = assertSafeUrl(rawUrl);
  } catch (err) {
    return { ok: false, url: rawUrl, status: null, ms: null, body: null, error: err instanceof Error ? err.message : String(err) };
  }
  const base = trimSlash(`${parsed.protocol}//${parsed.host}${parsed.pathname === "/" ? "" : parsed.pathname}`);
  const url = `${base}/api/storefront/v1/capabilities`;
  const started = Date.now();
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal: ctrl.signal,
      headers: {
        Accept: "application/json",
        "X-Front-Slug": frontSlug,
      },
    });
    clearTimeout(t);
    const ms = Date.now() - started;
    if (res.status >= 300 && res.status < 400) {
      return { ok: false, url, status: res.status, ms, body: null, error: `Uventet redirect (${res.status})` };
    }
    const body = await res.json().catch(async () => ({ raw: await res.text().catch(() => "") }));
    return { ok: res.ok, url, status: res.status, ms, body, error: res.ok ? null : `HTTP ${res.status}` };
  } catch (err) {
    return {
      ok: false,
      url,
      status: null,
      ms: Date.now() - started,
      body: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function registerAdminStorefrontDeployRoutes(app: Express): void {
  // GET — gjeldende config + nylige audit-events. Også et "live"-felt
  // hvis env `STOREFRONT_PUBLIC_URL` er satt, så UI-en kan vise hva
  // fronten faktisk leverer akkurat nå.
  app.get("/api/admin/storefront-deploy", requireAdmin, asyncHandler(async (_req, res) => {
    const cfg = await loadConfig();
    const events = await getAuditLogs({ entityType: AUDIT_ENTITY, limit: 20 });
    const liveUrl = process.env.STOREFRONT_PUBLIC_URL ?? "";
    const live = liveUrl ? await probeStorefront(liveUrl) : null;
    const health = mergedHealth(cfg);
    // Task #900 — Effektive verdier (env > system_settings) speiles ut
    // så UI-en kan vise "X min (overstyrt av env)" hvis nødvendig.
    const envIntervalRaw = process.env.STOREFRONT_HEALTH_INTERVAL_MIN;
    const envThresholdRaw = process.env.STOREFRONT_HEALTH_FAILURE_THRESHOLD;
    const envEnabledRaw = process.env.STOREFRONT_HEALTH_ENABLED;
    const envInterval = Number.parseInt(envIntervalRaw ?? "", 10);
    const envThreshold = Number.parseInt(envThresholdRaw ?? "", 10);
    const effective = {
      enabled:
        envEnabledRaw === undefined || envEnabledRaw === ""
          ? health.enabled
          : !["0", "false", "no", "off"].includes(envEnabledRaw.toLowerCase()),
      intervalMinutes:
        Number.isFinite(envInterval) && envInterval >= 1 ? envInterval : health.intervalMinutes,
      failureThreshold:
        Number.isFinite(envThreshold) && envThreshold >= 1 ? envThreshold : health.failureThreshold,
      envOverrides: {
        intervalMinutes: Number.isFinite(envInterval) && envInterval >= 1,
        failureThreshold: Number.isFinite(envThreshold) && envThreshold >= 1,
        enabled: envEnabledRaw !== undefined && envEnabledRaw !== "",
      },
    };
    res.json({
      config: cfg,
      events,
      live,
      health,
      healthEffective: effective,
      env: {
        STOREFRONT_PUBLIC_URL: liveUrl || null,
        STOREFRONT_ADMIN_BASE_URL: process.env.STOREFRONT_ADMIN_BASE_URL ?? null,
        STOREFRONT_FRONT_SLUG: process.env.STOREFRONT_FRONT_SLUG ?? null,
        STOREFRONT_BOOTSTRAP_ADMIN_URL: process.env.STOREFRONT_BOOTSTRAP_ADMIN_URL ?? null,
        STOREFRONT_HEALTH_INTERVAL_MIN: envIntervalRaw ?? null,
        STOREFRONT_HEALTH_FAILURE_THRESHOLD: envThresholdRaw ?? null,
        STOREFRONT_HEALTH_ENABLED: envEnabledRaw ?? null,
      },
    });
  }));

  // PUT — lagre ny ønsket config. Setter restartPending=true slik at
  // UI-en synlig minner drift om at de må restarte storefront-prosessen
  // før endringen får effekt. Audit-logger hvem/når.
  app.put("/api/admin/storefront-deploy", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = putSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_payload", details: parsed.error.issues });
      return;
    }
    try {
      assertSafeUrl(parsed.data.adminBaseUrl);
    } catch (err) {
      res.status(400).json({
        error: "unsafe_url",
        message: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    const previous = await loadConfig();
    const adminUser = adminUserLabel(req);
    const now = new Date().toISOString();
    const next: StorefrontDeployConfig = {
      ...previous,
      adminBaseUrl: trimSlash(parsed.data.adminBaseUrl),
      frontSlug: parsed.data.frontSlug,
      distDir: parsed.data.distDir.trim(),
      restartPending: true,
      updatedAt: now,
      updatedBy: adminUser,
    };
    await setSystemSetting(SYSTEM_SETTING_KEYS.STOREFRONT_DEPLOY_CONFIG, next);

    await createAuditLog({
      adminUser,
      action: ACTIONS.UPDATE,
      entityType: AUDIT_ENTITY,
      entityId: parsed.data.frontSlug,
      details: {
        from: {
          adminBaseUrl: previous.adminBaseUrl,
          frontSlug: previous.frontSlug,
          distDir: previous.distDir,
        },
        to: {
          adminBaseUrl: next.adminBaseUrl,
          frontSlug: next.frontSlug,
          distDir: next.distDir,
        },
      },
      ipAddress: clientIp(req),
    });

    logger.info(TAG, "Storefront deploy-config oppdatert", {
      adminUser,
      to: next.adminBaseUrl,
      frontSlug: next.frontSlug,
    });

    res.json({ config: next });
  }));

  // POST /test — server-side ping mot foreslått admin-URL.
  app.post("/api/admin/storefront-deploy/test", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = testSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_payload", details: parsed.error.issues });
      return;
    }
    const result = await testAdminConnection(parsed.data.adminBaseUrl, parsed.data.frontSlug);

    // Audit logges som info-event slik at det er sporbart hvem som har
    // "probet" fronten — men ikke som UPDATE (config endret seg ikke).
    try {
      await createAuditLog({
        adminUser: adminUserLabel(req),
        action: ACTIONS.TEST,
        entityType: AUDIT_ENTITY,
        entityId: parsed.data.frontSlug,
        details: { url: result.url, ok: result.ok, status: result.status, error: result.error },
        ipAddress: clientIp(req),
      });
    } catch {
      // ignore audit-feil — selve test-resultatet er det som teller
    }

    res.json(result);
  }));

  // POST /probe — sjekk hva storefront-prosessen rapporterer som
  // runtime-config (via /config.json + /healthz).
  app.post("/api/admin/storefront-deploy/probe", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = probeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_payload", details: parsed.error.issues });
      return;
    }
    const url = parsed.data.storefrontUrl?.trim() || process.env.STOREFRONT_PUBLIC_URL || "";
    if (!url) {
      res.status(400).json({ error: "no_storefront_url", message: "Ingen storefront-URL — sett STOREFRONT_PUBLIC_URL eller send `storefrontUrl` i body." });
      return;
    }
    const result = await probeStorefront(url);
    res.json(result);
  }));

  // PATCH /health-config — drift redigerer intervall, terskel, av/på.
  // Env-variabler vinner fortsatt over disse verdiene (vises i UI).
  app.patch("/api/admin/storefront-deploy/health-config", requireAdmin, asyncHandler(async (req, res) => {
    const schema = z.object({
      enabled: z.boolean().optional(),
      intervalMinutes: z.number().int().min(1).max(1440).optional(),
      failureThreshold: z.number().int().min(1).max(20).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_payload", details: parsed.error.issues });
      return;
    }
    const cfg = await loadConfig();
    const prevHealth = mergedHealth(cfg);
    const nextHealth: StorefrontHealthConfig = {
      ...prevHealth,
      ...parsed.data,
    };
    const next: StorefrontDeployConfig = { ...cfg, health: nextHealth };
    await setSystemSetting(SYSTEM_SETTING_KEYS.STOREFRONT_DEPLOY_CONFIG, next);
    const adminUser = adminUserLabel(req);
    await createAuditLog({
      adminUser,
      action: ACTIONS.HEALTH_CONFIG,
      entityType: AUDIT_ENTITY,
      entityId: cfg.frontSlug,
      details: {
        from: {
          enabled: prevHealth.enabled,
          intervalMinutes: prevHealth.intervalMinutes,
          failureThreshold: prevHealth.failureThreshold,
        },
        to: {
          enabled: nextHealth.enabled,
          intervalMinutes: nextHealth.intervalMinutes,
          failureThreshold: nextHealth.failureThreshold,
        },
      },
      ipAddress: clientIp(req),
    });
    logger.info(TAG, "Storefront health-config oppdatert", {
      adminUser,
      enabled: nextHealth.enabled,
      intervalMinutes: nextHealth.intervalMinutes,
      failureThreshold: nextHealth.failureThreshold,
    });
    res.json({ health: nextHealth });
  }));

  // POST /health-run-now — kjør live-statussjekken umiddelbart, uten å
  // vente på neste scheduler-tikk. Brukes av "Sjekk nå"-knappen.
  app.post("/api/admin/storefront-deploy/health-run-now", requireAdmin, asyncHandler(async (req, res) => {
    if (!process.env.STOREFRONT_PUBLIC_URL || !process.env.STOREFRONT_PUBLIC_URL.trim()) {
      res.status(400).json({ error: "no_storefront_url", message: "STOREFRONT_PUBLIC_URL er ikke satt på server-en — kan ikke kjøre live-sjekk." });
      return;
    }
    const { runStorefrontHealthCheckNow } = await import("../scheduler/storefront-health-check");
    const health = await runStorefrontHealthCheckNow();
    try {
      await createAuditLog({
        adminUser: adminUserLabel(req),
        action: ACTIONS.HEALTH_RUN_NOW,
        entityType: AUDIT_ENTITY,
        entityId: (await loadConfig()).frontSlug,
        details: {
          ok: health?.lastProbeOk ?? null,
          status: health?.lastProbeStatus ?? null,
          error: health?.lastProbeError ?? null,
          consecutiveFailures: health?.consecutiveFailures ?? 0,
        },
        ipAddress: clientIp(req),
      });
    } catch {
      // ignorer audit-feil
    }
    res.json({ health });
  }));

  // POST /confirm-restart — drift bekrefter at storefront er restartet
  // (manuelt eller via deployment-targetet) og at den nye verdien er
  // aktiv. Vi nullstiller restartPending og audit-logger hvem/når.
  app.post("/api/admin/storefront-deploy/confirm-restart", requireAdmin, asyncHandler(async (req, res) => {
    const cfg = await loadConfig();
    if (!cfg.restartPending) {
      res.status(409).json({ error: "no_restart_pending" });
      return;
    }
    const adminUser = adminUserLabel(req);
    const now = new Date().toISOString();
    const next: StorefrontDeployConfig = {
      ...cfg,
      restartPending: false,
      lastRestartAt: now,
      lastRestartBy: adminUser,
    };
    await setSystemSetting(SYSTEM_SETTING_KEYS.STOREFRONT_DEPLOY_CONFIG, next);
    await createAuditLog({
      adminUser,
      action: ACTIONS.CONFIRM_RESTART,
      entityType: AUDIT_ENTITY,
      entityId: cfg.frontSlug,
      details: { adminBaseUrl: cfg.adminBaseUrl, frontSlug: cfg.frontSlug },
      ipAddress: clientIp(req),
    });
    logger.info(TAG, "Storefront restart bekreftet", { adminUser, adminBaseUrl: cfg.adminBaseUrl });
    res.json({ config: next });
  }));
}

// Public bootstrap — storefront-prosessen kan kalle denne ved oppstart
// for å lese ønsket admin-URL hvis env-en ikke er satt direkte.
// Returnerer et minimal payload (`baseUrl` + `frontSlug`) som speiler
// `/config.json`-responsen i `server/storefront-server.ts`. Ingen
// hemmeligheter eksponeres.
export function registerStorefrontDeployBootstrapRoute(app: Express): void {
  app.get("/api/storefront/deploy-config", asyncHandler(async (_req, res) => {
    const cfg = await loadConfig();
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.json({
      baseUrl: cfg.adminBaseUrl || null,
      frontSlug: cfg.frontSlug,
      distDir: cfg.distDir || null,
    });
  }));
}
