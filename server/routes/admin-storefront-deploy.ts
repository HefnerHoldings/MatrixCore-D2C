// Task #575 — Admin-API for "Storefront deployment-konfig".
//
// Lar drift bytte hvilken admin-URL Ditt Produkt-fronten prater med, hvilken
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
//   POST  /api/admin/storefront-deploy/restart    — trigger restart via deploy-hook
//   POST  /api/admin/storefront-deploy/confirm-restart  — bekreft restart utført
//   GET   /api/storefront/deploy-config           — public bootstrap
//
// Task #901 — Restart-hook. For at "Restart nå"-knappen i UI-en skal
// kunne trigge en faktisk restart av storefront-prosessen uten at drift
// må SSH-e inn, kaller /restart en ekstern hook (typisk Replit-deploy-
// API, et webhook-endepunkt på orchestratoren, eller PM2-/systemd-
// proxy):
//   STOREFRONT_RESTART_HOOK_URL    — POST hit for å trigge restart
//   STOREFRONT_RESTART_HOOK_TOKEN  — valgfri Bearer-token i Authorization
//   STOREFRONT_RESTART_HOOK_METHOD — default POST, kan settes til PUT etc.
// Etter at hooken er kalt, polles `<STOREFRONT_PUBLIC_URL>/healthz` til
// den rapporterer ny `adminBaseUrl` + `frontSlug` (eller timeout treffer).
// Audit-logges som RESTART_TRIGGERED + RESTART_COMPLETED/RESTART_FAILED
// så selve restart-handlingen er sporbar (ikke bare bekreftelsen).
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
  listStorefrontHealthProbes,
  computeStorefrontHealthUptime,
  getEmailSenderProfiles,
} from "../storage/fronts";
import { createAuditLog, getAuditLogs } from "../storage/system";
import { db } from "../db";
import { auditLogs } from "@shared/schema";
import { eq } from "drizzle-orm";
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
  // Task #901 — selve restart-handlingen, ikke bare bekreftelsen
  RESTART_TRIGGERED: "storefront_deploy.restart_triggered",
  RESTART_COMPLETED: "storefront_deploy.restart_completed",
  RESTART_FAILED: "storefront_deploy.restart_failed",
  // Task #2266 — drift ruller tilbake til en tidligere konfig fra tidslinjen.
  ROLLBACK: "storefront_deploy.rollback",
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

function adminUserLabel(req: unknown): string {
  const u = (req as { user?: { id?: string; username?: string; email?: string } } | undefined)?.user;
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

// Task #901 — POST /restart kan trigges uten body. Frontend kan sende inn
// override av storefront-URL hvis env-variabelen ikke er satt på server.
const restartSchema = z.object({
  storefrontUrl: z.string().trim().min(1).max(500).optional(),
  // Maks ventetid for at /healthz skal speile ny config (sek). Default 60s.
  // Capped server-side så en admin ikke kan låse en request i timesvis.
  waitSeconds: z.number().int().min(5).max(180).optional(),
});

interface RestartHookConfig {
  url: string;
  method: string;
  hasToken: boolean;
}

function readRestartHookConfig(): RestartHookConfig | null {
  const url = (process.env.STOREFRONT_RESTART_HOOK_URL || "").trim();
  if (!url) return null;
  const method = (process.env.STOREFRONT_RESTART_HOOK_METHOD || "POST")
    .trim()
    .toUpperCase();
  return {
    url,
    method,
    hasToken: !!(process.env.STOREFRONT_RESTART_HOOK_TOKEN || "").trim(),
  };
}

// Kaller den eksterne restart-hooken (Replit deploy API / orchestrator).
// Bruker samme SSRF-guard som test/probe — drift kan ikke peke hooken på
// localhost / privat IP uten å sette `STOREFRONT_DEPLOY_ALLOW_INSECURE`.
async function triggerRestartHook(
  hook: RestartHookConfig,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; status: number | null; ms: number; body: unknown; error: string | null }> {
  try {
    assertSafeUrl(hook.url);
  } catch (err) {
    return {
      ok: false,
      status: null,
      ms: 0,
      body: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
  const started = Date.now();
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15_000);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const token = (process.env.STOREFRONT_RESTART_HOOK_TOKEN || "").trim();
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const res = await fetch(hook.url, {
      method: hook.method,
      redirect: "manual",
      signal: ctrl.signal,
      headers,
      // Body utelates for GET/HEAD-hooks (sjelden, men noen orkestratorer
      // bruker GET med token i query). Vi sender body på alt annet.
      body:
        hook.method === "GET" || hook.method === "HEAD"
          ? undefined
          : JSON.stringify(payload),
    });
    clearTimeout(t);
    const ms = Date.now() - started;
    if (res.status >= 300 && res.status < 400) {
      return {
        ok: false,
        status: res.status,
        ms,
        body: null,
        error: `Uventet redirect (${res.status}) — avslått av SSRF-guard`,
      };
    }
    const body = await res
      .json()
      .catch(async () => ({ raw: await res.text().catch(() => "") }));
    return {
      ok: res.ok,
      status: res.status,
      ms,
      body,
      error: res.ok ? null : `HTTP ${res.status}`,
    };
  } catch (err) {
    clearTimeout(t);
    return {
      ok: false,
      status: null,
      ms: Date.now() - started,
      body: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// Poller `<storefrontUrl>/healthz` til prosessen rapporterer ny adminBaseUrl
// + frontSlug, eller timeout treffer. Returnerer siste health-blob så UI
// kan vise hva fronten faktisk sier nå. `expected` matches case-insensitive
// uten trailing slash for å unngå falske mismatch.
async function pollHealthForConfig(
  storefrontUrl: string,
  expected: { adminBaseUrl: string; frontSlug: string },
  waitMs: number,
): Promise<{
  matched: boolean;
  attempts: number;
  totalMs: number;
  lastHealth: Record<string, unknown> | null;
  lastError: string | null;
}> {
  const deadline = Date.now() + waitMs;
  const expectedAdmin = (expected.adminBaseUrl || "").replace(/\/+$/, "").toLowerCase();
  const expectedSlug = expected.frontSlug.trim();
  let attempts = 0;
  let lastHealth: Record<string, unknown> | null = null;
  let lastError: string | null = null;
  let parsed: URL;
  try {
    parsed = assertSafeUrl(storefrontUrl);
  } catch (err) {
    return {
      matched: false,
      attempts: 0,
      totalMs: 0,
      lastHealth: null,
      lastError: err instanceof Error ? err.message : String(err),
    };
  }
  const base = trimSlash(
    `${parsed.protocol}//${parsed.host}${parsed.pathname === "/" ? "" : parsed.pathname}`,
  );
  const started = Date.now();
  while (Date.now() < deadline) {
    attempts += 1;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 4000);
      const res = await fetch(`${base}/healthz`, {
        redirect: "manual",
        signal: ctrl.signal,
      });
      clearTimeout(t);
      if (res.ok) {
        const body = (await res.json().catch(() => null)) as
          | Record<string, unknown>
          | null;
        lastHealth = body;
        const adminFromHealth =
          typeof body?.adminBaseUrl === "string"
            ? body.adminBaseUrl.replace(/\/+$/, "").toLowerCase()
            : "";
        const slugFromHealth =
          typeof body?.frontSlug === "string" ? body.frontSlug.trim() : "";
        const adminMatches = expectedAdmin
          ? adminFromHealth === expectedAdmin
          : true;
        const slugMatches = slugFromHealth === expectedSlug;
        if (adminMatches && slugMatches) {
          return {
            matched: true,
            attempts,
            totalMs: Date.now() - started,
            lastHealth: body,
            lastError: null,
          };
        }
        lastError = `healthz svarte med adminBaseUrl=${adminFromHealth || "—"}, frontSlug=${slugFromHealth || "—"} — venter på ny`;
      } else {
        lastError = `HTTP ${res.status} fra /healthz`;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    // Avbryt hvis neste polling-forsøk uansett vil overskride deadline.
    if (Date.now() + 1500 >= deadline) break;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return {
    matched: false,
    attempts,
    totalMs: Date.now() - started,
    lastHealth,
    lastError: lastError ?? "Timeout — storefront rapporterte aldri ny config",
  };
}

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
    // Task #913 — Egen "Restart-historikk"-tidslinje. Filtrerer på de fire
    // restart-relaterte action-typene slik at drift kan se sekvens (trigger
    // → completed/failed → manuell bekreft) uten å scrolle gjennom alle
    // update/test-events.
    // Egen spørring per datasett — hvis siste RESTART_COMPLETED ligger
    // utenfor de 10 nyeste restart-eventene (mange feilforsøk på rad), må
    // KPI-en fortsatt finne den ekte sist-verifiserte timestampen.
    const [restartEvents, lastVerifiedRestart] = await Promise.all([
      getAuditLogs({
        entityType: AUDIT_ENTITY,
        actionsIn: [
          ACTIONS.RESTART_TRIGGERED,
          ACTIONS.RESTART_COMPLETED,
          ACTIONS.RESTART_FAILED,
          ACTIONS.CONFIRM_RESTART,
        ],
        limit: 10,
      }),
      getAuditLogs({
        entityType: AUDIT_ENTITY,
        action: ACTIONS.RESTART_COMPLETED,
        limit: 1,
      }),
    ]);
    const lastVerifiedRestartAt = lastVerifiedRestart[0]?.createdAt ?? null;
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
    const hook = readRestartHookConfig();
    // Task #910 — siste 50 prober + uptime-prosent siste 24t/7d. Lese-
    // kallene er best-effort: hvis tabellen mangler (typisk i test som
    // ikke har kjørt db:push) eller spørringen feiler, leverer vi tomme
    // verdier slik at panelet fortsatt rendres.
    let probes: Awaited<ReturnType<typeof listStorefrontHealthProbes>> = [];
    let uptime: Awaited<ReturnType<typeof computeStorefrontHealthUptime>> = {
      last24h: { total: 0, ok: 0, uptime: null },
      last7d:  { total: 0, ok: 0, uptime: null },
    };
    try {
      [probes, uptime] = await Promise.all([
        listStorefrontHealthProbes(50),
        computeStorefrontHealthUptime(),
      ]);
    } catch (err) {
      logger.warn(TAG, "Klarte ikke lese probe-historikk", { error: String(err) });
    }
    res.json({
      config: cfg,
      events,
      restartEvents,
      lastVerifiedRestartAt,
      live,
      health,
      healthEffective: effective,
      probes,
      uptime,
      env: {
        STOREFRONT_PUBLIC_URL: liveUrl || null,
        STOREFRONT_ADMIN_BASE_URL: process.env.STOREFRONT_ADMIN_BASE_URL ?? null,
        STOREFRONT_FRONT_SLUG: process.env.STOREFRONT_FRONT_SLUG ?? null,
        STOREFRONT_BOOTSTRAP_ADMIN_URL: process.env.STOREFRONT_BOOTSTRAP_ADMIN_URL ?? null,
        STOREFRONT_HEALTH_INTERVAL_MIN: envIntervalRaw ?? null,
        STOREFRONT_HEALTH_FAILURE_THRESHOLD: envThresholdRaw ?? null,
        STOREFRONT_HEALTH_ENABLED: envEnabledRaw ?? null,
      },
      // Task #901 — UI bruker dette til å aktivere/disable "Restart nå"-knappen.
      // Eksponerer ikke selve URL-en eller token (kan inneholde hemmeligheter).
      restartHook: hook
        ? { configured: true, method: hook.method, hasToken: hook.hasToken }
        : { configured: false, method: null, hasToken: false },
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

  // PATCH /health-config — drift redigerer intervall, terskel, av/på, og
  // (Task #909) eskalerings-mottakere som får SMS + e-post når storefronten
  // er nede / oppe igjen. Env-variabler vinner fortsatt over intervall/
  // terskel/aktiv-flagget (vises i UI).
  app.patch("/api/admin/storefront-deploy/health-config", requireAdmin, asyncHandler(async (req, res) => {
    const escalationContactInput = z.object({
      id: z.string().trim().min(1).max(60).optional(),
      name: z.string().trim().max(100).optional().default(""),
      email: z.string().trim().max(200).optional().default(""),
      phone: z.string().trim().max(30).optional().default(""),
    });
    const schema = z.object({
      enabled: z.boolean().optional(),
      intervalMinutes: z.number().int().min(1).max(1440).optional(),
      failureThreshold: z.number().int().min(1).max(20).optional(),
      escalationContacts: z.array(escalationContactInput).max(20).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_payload", details: parsed.error.issues });
      return;
    }

    // Normaliser eskalerings-listen: trim, valider e-post-syntax, krev at
    // hver rad har minst én av (e-post, telefon), generér id hvis mangler.
    let normalizedContacts: StorefrontHealthConfig["escalationContacts"] | undefined;
    if (parsed.data.escalationContacts !== undefined) {
      const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      normalizedContacts = [];
      const usedIds = new Set<string>();
      for (let i = 0; i < parsed.data.escalationContacts.length; i++) {
        const raw = parsed.data.escalationContacts[i]!;
        const email = (raw.email ?? "").trim();
        const phone = (raw.phone ?? "").trim();
        const name = (raw.name ?? "").trim();
        if (email === "" && phone === "") {
          res.status(400).json({
            error: "invalid_payload",
            message: `Mottaker ${i + 1} må ha minst e-post eller telefonnummer.`,
          });
          return;
        }
        if (email !== "" && !emailRe.test(email)) {
          res.status(400).json({
            error: "invalid_payload",
            message: `Mottaker ${i + 1} har ugyldig e-postadresse: ${email}`,
          });
          return;
        }
        let id = (raw.id ?? "").trim();
        if (id === "" || usedIds.has(id)) {
          id = `c_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 8)}`;
        }
        usedIds.add(id);
        normalizedContacts.push({ id, name, email, phone });
      }
    }

    const cfg = await loadConfig();
    const prevHealth = mergedHealth(cfg);
    const nextHealth: StorefrontHealthConfig = {
      ...prevHealth,
      ...(parsed.data.enabled !== undefined ? { enabled: parsed.data.enabled } : {}),
      ...(parsed.data.intervalMinutes !== undefined ? { intervalMinutes: parsed.data.intervalMinutes } : {}),
      ...(parsed.data.failureThreshold !== undefined ? { failureThreshold: parsed.data.failureThreshold } : {}),
      ...(normalizedContacts !== undefined ? { escalationContacts: normalizedContacts } : {}),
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
          escalationContactCount: (prevHealth.escalationContacts ?? []).length,
        },
        to: {
          enabled: nextHealth.enabled,
          intervalMinutes: nextHealth.intervalMinutes,
          failureThreshold: nextHealth.failureThreshold,
          escalationContactCount: nextHealth.escalationContacts.length,
        },
      },
      ipAddress: clientIp(req),
    });
    logger.info(TAG, "Storefront health-config oppdatert", {
      adminUser,
      enabled: nextHealth.enabled,
      intervalMinutes: nextHealth.intervalMinutes,
      failureThreshold: nextHealth.failureThreshold,
      escalationContactCount: nextHealth.escalationContacts.length,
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

  // POST /restart — Task #901. Trigger faktisk restart av storefront-
  // prosessen via konfigurert deploy-hook (Replit deploy API / orches-
  // trator-webhook). Etter at hooken er kalt polles `/healthz` til
  // prosessen rapporterer ny adminBaseUrl + frontSlug. Hvis det matcher
  // før timeout treffer, oppdateres lastRestartAt/By og restartPending
  // settes til false (akkurat som confirm-restart). Audit-logger både
  // forsøket (RESTART_TRIGGERED) og resultatet (RESTART_COMPLETED /
  // RESTART_FAILED) — slik at selve restart-handlingen er sporbar i
  // historikken og ikke bare en menneske-bekreftelse.
  app.post("/api/admin/storefront-deploy/restart", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = restartSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_payload", details: parsed.error.issues });
      return;
    }
    const hook = readRestartHookConfig();
    if (!hook) {
      res.status(400).json({
        error: "no_restart_hook",
        message:
          "STOREFRONT_RESTART_HOOK_URL er ikke satt på admin-serveren — kan ikke trigge restart automatisk. Bruk \"Bekreft restart utført\" etter manuell restart.",
      });
      return;
    }
    const storefrontUrl =
      parsed.data.storefrontUrl?.trim() || process.env.STOREFRONT_PUBLIC_URL || "";
    if (!storefrontUrl) {
      res.status(400).json({
        error: "no_storefront_url",
        message:
          "Ingen storefront-URL — sett STOREFRONT_PUBLIC_URL eller send `storefrontUrl` i body slik at vi kan polle /healthz etter restart.",
      });
      return;
    }
    const cfg = await loadConfig();
    const adminUser = adminUserLabel(req);
    const ip = clientIp(req);
    const waitMs = (parsed.data.waitSeconds ?? 60) * 1000;

    // Audit-log forsøket FØR vi kaller hooken — slik at vi har spor selv om
    // selve hook-kallet henger / orchestratoren tar ned admin-prosessen.
    try {
      await createAuditLog({
        adminUser,
        action: ACTIONS.RESTART_TRIGGERED,
        entityType: AUDIT_ENTITY,
        entityId: cfg.frontSlug,
        details: {
          adminBaseUrl: cfg.adminBaseUrl,
          frontSlug: cfg.frontSlug,
          hookMethod: hook.method,
          storefrontUrl,
        },
        ipAddress: ip,
      });
    } catch {
      // ignore — vi prøver selve restarten uansett
    }

    const hookResult = await triggerRestartHook(hook, {
      reason: "storefront_deploy_admin_ui",
      adminUser,
      adminBaseUrl: cfg.adminBaseUrl,
      frontSlug: cfg.frontSlug,
      requestedAt: new Date().toISOString(),
    });

    if (!hookResult.ok) {
      try {
        await createAuditLog({
          adminUser,
          action: ACTIONS.RESTART_FAILED,
          entityType: AUDIT_ENTITY,
          entityId: cfg.frontSlug,
          details: {
            phase: "hook",
            status: hookResult.status,
            error: hookResult.error,
          },
          ipAddress: ip,
        });
      } catch {
        // ignore audit-feil
      }
      logger.warn(TAG, "Restart-hook feilet", {
        adminUser,
        status: hookResult.status,
        error: hookResult.error,
      });
      res.status(502).json({
        ok: false,
        phase: "hook",
        hook: { status: hookResult.status, ms: hookResult.ms, error: hookResult.error },
        poll: null,
        config: cfg,
      });
      return;
    }

    const poll = await pollHealthForConfig(
      storefrontUrl,
      { adminBaseUrl: cfg.adminBaseUrl, frontSlug: cfg.frontSlug },
      waitMs,
    );

    if (!poll.matched) {
      try {
        await createAuditLog({
          adminUser,
          action: ACTIONS.RESTART_FAILED,
          entityType: AUDIT_ENTITY,
          entityId: cfg.frontSlug,
          details: {
            phase: "poll",
            attempts: poll.attempts,
            totalMs: poll.totalMs,
            error: poll.lastError,
            lastHealth: poll.lastHealth,
          },
          ipAddress: ip,
        });
      } catch {
        // ignore audit-feil
      }
      logger.warn(TAG, "Restart trigget, men /healthz speilet aldri ny config", {
        adminUser,
        attempts: poll.attempts,
        totalMs: poll.totalMs,
        error: poll.lastError,
      });
      // 202 — hook gikk gjennom, men vi rakk ikke verifisere før timeout.
      // Drift kan polle live-status manuelt eller bekrefte selv via
      // confirm-restart hvis de vet at den faktisk er oppe.
      res.status(202).json({
        ok: false,
        phase: "poll",
        hook: { status: hookResult.status, ms: hookResult.ms, body: hookResult.body },
        poll,
        config: cfg,
      });
      return;
    }

    // Suksess — speil oppførsel fra /confirm-restart, men loggfør at det
    // var auto-verifisert (poll matched) ikke et menneskelig OK.
    const now = new Date().toISOString();
    const next: StorefrontDeployConfig = {
      ...cfg,
      restartPending: false,
      lastRestartAt: now,
      lastRestartBy: adminUser,
    };
    await setSystemSetting(SYSTEM_SETTING_KEYS.STOREFRONT_DEPLOY_CONFIG, next);
    try {
      await createAuditLog({
        adminUser,
        action: ACTIONS.RESTART_COMPLETED,
        entityType: AUDIT_ENTITY,
        entityId: cfg.frontSlug,
        details: {
          adminBaseUrl: cfg.adminBaseUrl,
          frontSlug: cfg.frontSlug,
          attempts: poll.attempts,
          totalMs: poll.totalMs,
          hookStatus: hookResult.status,
        },
        ipAddress: ip,
      });
    } catch {
      // ignore audit-feil — selve restart-statusen er det som teller
    }
    logger.info(TAG, "Storefront restartet og verifisert", {
      adminUser,
      adminBaseUrl: cfg.adminBaseUrl,
      attempts: poll.attempts,
      totalMs: poll.totalMs,
    });
    res.json({
      ok: true,
      phase: "verified",
      hook: { status: hookResult.status, ms: hookResult.ms },
      poll,
      config: next,
    });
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

  // Task #2266 — POST /rollback. Drift trykker "Rull tilbake" på en konfig-
  // endrings-rad i den konsoliderte tidslinjen. Vi henter audit-eventet,
  // leser snapshot fra `details.from`, validerer, og PUT-er det som
  // gjeldende config (sett restartPending=true). Audit-loggen får en ny
  // ROLLBACK-event som peker tilbake til kilde-eventet.
  app.post("/api/admin/storefront-deploy/rollback", requireAdmin, asyncHandler(async (req, res) => {
    const schema = z.object({ eventId: z.string().trim().min(1).max(80) });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_payload", details: parsed.error.issues });
      return;
    }
    const [src] = await db.select().from(auditLogs).where(eq(auditLogs.id, parsed.data.eventId));
    if (!src || src.entityType !== AUDIT_ENTITY) {
      res.status(404).json({ error: "event_not_found" });
      return;
    }
    if (src.action !== ACTIONS.UPDATE && src.action !== ACTIONS.ROLLBACK) {
      res.status(400).json({
        error: "not_a_config_change",
        message: "Bare konfig-endringer kan rulles tilbake.",
      });
      return;
    }
    const details = (src.details ?? {}) as Record<string, unknown>;
    const from = details.from as { adminBaseUrl?: string; frontSlug?: string; distDir?: string } | undefined;
    if (!from || typeof from.adminBaseUrl !== "string" || typeof from.frontSlug !== "string") {
      res.status(400).json({ error: "missing_snapshot", message: "Audit-eventet mangler snapshot å rulle tilbake til." });
      return;
    }
    try {
      assertSafeUrl(from.adminBaseUrl);
    } catch (err) {
      res.status(400).json({ error: "unsafe_url", message: err instanceof Error ? err.message : String(err) });
      return;
    }
    const previous = await loadConfig();
    const adminUser = adminUserLabel(req);
    const now = new Date().toISOString();
    const next: StorefrontDeployConfig = {
      ...previous,
      adminBaseUrl: trimSlash(from.adminBaseUrl),
      frontSlug: from.frontSlug,
      distDir: (from.distDir ?? "").trim(),
      restartPending: true,
      updatedAt: now,
      updatedBy: adminUser,
    };
    await setSystemSetting(SYSTEM_SETTING_KEYS.STOREFRONT_DEPLOY_CONFIG, next);
    await createAuditLog({
      adminUser,
      action: ACTIONS.ROLLBACK,
      entityType: AUDIT_ENTITY,
      entityId: next.frontSlug,
      details: {
        sourceEventId: src.id,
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
    logger.info(TAG, "Storefront deploy-config rullet tilbake", {
      adminUser,
      sourceEventId: src.id,
      to: next.adminBaseUrl,
    });
    res.json({ config: next });
  }));

  // Task #2266 — GET /sender-domains. Eskalerings-mottakere skal valideres
  // mot domener for verifiserte Resend-avsendere. Returnerer normaliserte
  // (lowercase) domener fra `email_sender_profiles` der `domainVerified=true`.
  app.get("/api/admin/storefront-deploy/sender-domains", requireAdmin, asyncHandler(async (_req, res) => {
    const profiles = await getEmailSenderProfiles();
    const domains = new Set<string>();
    for (const p of profiles) {
      if (!p.domainVerified) continue;
      const email = (p.fromEmail ?? "").trim();
      const at = email.lastIndexOf("@");
      if (at < 0) continue;
      const dom = email.slice(at + 1).toLowerCase().trim();
      if (dom) domains.add(dom);
    }
    res.json({ domains: Array.from(domains).sort() });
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
