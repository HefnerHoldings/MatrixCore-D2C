// Auth + per-tenant rate-limit for det eksterne behavioral engine API-et.
// Spec: §11.1–§11.2 i `docs/architecture/13-behavioral-fraud-and-pattern-engine.md`.
//
// Headere fra klienten:
//   X-Engine-Tenant-Id: <id>           f.eks. "invoyo"
//   X-Engine-Api-Key:   pk_<id>_<rand> publishable (origin-låst per tenant)
//
// Hash-sammenligning er timing-safe. Ved suksess settes `req.engineTenant`.
// Token-bucket per tenant + hard-cap 30/min per visitor.

import type { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { db } from "../db";
import { eq } from "drizzle-orm";
import { tenantRegistry, type TenantRegistryRow, DEFAULT_RATE_LIMIT_PER_MIN } from "@shared/schema/behavioral";
import { logger } from "../logger";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      engineTenant?: TenantRegistryRow;
      engineRequestId?: string;
    }
  }
}

// ---------------------------------------------------------------------
// Hash / nøkkel-generering — eksportert så onboarding-skript og admin-UI
// kan dele samme algoritme. Vi bruker rå sha256(hex) — ingen salt, slik
// at en gitt nøkkel alltid gir samme hash (tenant-id'en gir entropi).
// ---------------------------------------------------------------------
export function hashApiKey(apiKey: string): string {
  return crypto.createHash("sha256").update(apiKey, "utf8").digest("hex");
}

export function generateApiKey(tenantId: string): { key: string; hash: string; hint: string } {
  const random = crypto.randomBytes(24).toString("base64url"); // ~32 tegn
  const key = `pk_${tenantId}_${random}`;
  const hash = hashApiKey(key);
  const hint = key.slice(-4);
  return { key, hash, hint };
}

// ---------------------------------------------------------------------
// In-memory tenant-cache. Vi unngår å slå opp `tenant_registry` på hver
// forespørsel; rader cache'es i 60 sek og invalideres ved feil hash-match
// (forhindrer at en rotert nøkkel blir godkjent). Cache'en er liten —
// én rad per aktiv tenant.
// ---------------------------------------------------------------------
type CachedTenant = { row: TenantRegistryRow; expiresAt: number };
const tenantCache = new Map<string, CachedTenant>();
const TENANT_CACHE_TTL_MS = 60_000;

async function loadTenant(tenantId: string): Promise<TenantRegistryRow | null> {
  const now = Date.now();
  const cached = tenantCache.get(tenantId);
  if (cached && cached.expiresAt > now) return cached.row;

  const [row] = await db
    .select()
    .from(tenantRegistry)
    .where(eq(tenantRegistry.id, tenantId))
    .limit(1);

  if (!row) {
    tenantCache.delete(tenantId);
    return null;
  }
  tenantCache.set(tenantId, { row, expiresAt: now + TENANT_CACHE_TTL_MS });
  return row;
}

export function invalidateTenantCache(tenantId?: string): void {
  if (tenantId) tenantCache.delete(tenantId);
  else tenantCache.clear();
}

// ---------------------------------------------------------------------
// Rate-limit — token-bucket per tenant og per visitor. Holder kun siste
// minutts forespørsels-tider i en ring-buffer. Tilstrekkelig for én
// node; hvis vi skalerer horisontalt må dette flyttes til Redis.
// ---------------------------------------------------------------------
type Bucket = { hits: number[] };
const tenantBuckets = new Map<string, Bucket>();
const visitorBuckets = new Map<string, Bucket>();
const VISITOR_HARD_CAP_PER_MIN = 30;
const WINDOW_MS = 60_000;

function tick(bucket: Bucket, max: number): { allowed: boolean; retryAfterSec: number; remaining: number } {
  const now = Date.now();
  // Drop hits eldre enn vinduet.
  while (bucket.hits.length > 0 && bucket.hits[0] <= now - WINDOW_MS) bucket.hits.shift();
  if (bucket.hits.length >= max) {
    const oldest = bucket.hits[0] ?? now;
    const retryAfterMs = WINDOW_MS - (now - oldest);
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil(retryAfterMs / 1000)), remaining: 0 };
  }
  bucket.hits.push(now);
  return { allowed: true, retryAfterSec: 0, remaining: Math.max(0, max - bucket.hits.length) };
}

function tenantBucket(id: string): Bucket {
  let b = tenantBuckets.get(id);
  if (!b) { b = { hits: [] }; tenantBuckets.set(id, b); }
  return b;
}
function visitorBucket(key: string): Bucket {
  let b = visitorBuckets.get(key);
  if (!b) { b = { hits: [] }; visitorBuckets.set(key, b); }
  return b;
}

// Periodisk garbage-collect så map'ene ikke vokser ubegrenset.
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of visitorBuckets) {
    while (b.hits.length > 0 && b.hits[0] <= now - WINDOW_MS) b.hits.shift();
    if (b.hits.length === 0) visitorBuckets.delete(k);
  }
  for (const [k, b] of tenantBuckets) {
    while (b.hits.length > 0 && b.hits[0] <= now - WINDOW_MS) b.hits.shift();
    if (b.hits.length === 0) tenantBuckets.delete(k);
  }
}, 30_000).unref?.();

// ---------------------------------------------------------------------
// Hovedmiddleware — kjør på alle `/v1/*`-endepunkter.
// ---------------------------------------------------------------------
function sendError(res: Response, status: number, code: string, message: string, extras?: Record<string, unknown>): void {
  res.status(status).json({ error: { code, message, ...extras } });
}

export async function engineAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const tenantId = String(req.header("x-engine-tenant-id") ?? "").trim().toLowerCase();
  const apiKey = String(req.header("x-engine-api-key") ?? "").trim();

  if (!tenantId || !apiKey) {
    sendError(res, 401, "auth_failed", "Mangler X-Engine-Tenant-Id eller X-Engine-Api-Key.");
    return;
  }

  let tenant: TenantRegistryRow | null;
  try {
    tenant = await loadTenant(tenantId);
  } catch (err) {
    logger.error("EngineAuth", "Failed to load tenant", { tenantId, error: err instanceof Error ? err.message : String(err) });
    sendError(res, 503, "engine_unavailable", "Motoren er midlertidig utilgjengelig.");
    return;
  }

  if (!tenant) {
    sendError(res, 401, "auth_failed", "Ukjent tenant eller ugyldig API-nøkkel.");
    return;
  }
  if (!tenant.isActive) {
    sendError(res, 403, "tenant_inactive", "Tenant er deaktivert.");
    return;
  }

  const providedHash = hashApiKey(apiKey);
  // Konstant-tids-sammenligning for å unngå timing-angrep.
  const a = Buffer.from(providedHash, "hex");
  const b = Buffer.from(tenant.apiKeyHash, "hex");
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!ok) {
    // Invalider cache i tilfelle nøkkel akkurat ble rotert i DB.
    invalidateTenantCache(tenantId);
    sendError(res, 401, "auth_failed", "Ukjent tenant eller ugyldig API-nøkkel.");
    return;
  }

  // -- Rate-limit ----------------------------------------------------
  const limit = tenant.rateLimitPerMin ?? DEFAULT_RATE_LIMIT_PER_MIN;
  const tBucket = tenantBucket(tenant.id);
  const tRes = tick(tBucket, limit);
  res.setHeader("X-Engine-RateLimit-Limit", String(limit));
  res.setHeader("X-Engine-RateLimit-Remaining", String(tRes.remaining));
  if (!tRes.allowed) {
    res.setHeader("Retry-After", String(tRes.retryAfterSec));
    sendError(res, 429, "rate_limited", `Tenant rate-limit (${limit}/min) overskredet.`, { retry_after_sec: tRes.retryAfterSec });
    return;
  }

  // Per-visitor hard-cap (kun for endepunkter som har visitor i body).
  // Type-guard så vi unngår `any`-cast — vi vet ikke hvordan body-parseren
  // har normalisert input.
  function readVisitorId(body: unknown): string | null {
    if (!body || typeof body !== "object") return null;
    const v = (body as Record<string, unknown>).visitor_id;
    return typeof v === "string" && v.length > 0 && v.length <= 256 ? v : null;
  }
  const visitorId = readVisitorId(req.body);
  if (visitorId) {
    const vKey = `${tenant.id}:${visitorId}`;
    const vRes = tick(visitorBucket(vKey), VISITOR_HARD_CAP_PER_MIN);
    if (!vRes.allowed) {
      res.setHeader("Retry-After", String(vRes.retryAfterSec));
      sendError(res, 429, "rate_limited", `Visitor-rate (${VISITOR_HARD_CAP_PER_MIN}/min) overskredet.`, { retry_after_sec: vRes.retryAfterSec });
      return;
    }
  }

  // Origin allow-list. API-nøkkelen sendes fra browseren (publishable
  // model), så vi låser hver tenants nøkkel til konkrete origins. Når
  // tenant har en allow-list må Origin BÅDE være sendt OG matche — ellers
  // kunne en lekket nøkkel brukes fra curl/server-side ved å la headeren
  // være tom. Tom/null allow-list = aksepter alle origins (dev-modus
  // eller server-til-server-tenant).
  const origin = req.header("origin");
  if (Array.isArray(tenant.allowedOrigins) && tenant.allowedOrigins.length > 0) {
    if (!origin) {
      sendError(res, 403, "origin_required", "Origin-header kreves for denne tenanten (publishable-key + origin-lås).");
      return;
    }
    if (!tenant.allowedOrigins.includes(origin)) {
      sendError(res, 403, "origin_not_allowed", `Origin '${origin}' er ikke tillatt for denne tenanten.`);
      return;
    }
  }

  req.engineTenant = tenant;
  req.engineRequestId = "req_" + crypto.randomBytes(10).toString("base64url");
  res.setHeader("X-Engine-Request-Id", req.engineRequestId);
  next();
}

// CORS for `/v1/*`. Cookies brukes ikke (visitor-id går i body), så vi
// trenger aldri credentials-mode. Vi reflekterer Origin KUN når den finnes
// i union av aktive tenants' `allowed_origins` — slik at en tilfeldig
// tredjepart ikke får en gyldig ACAO tilbake. Cache'et 60 sek.
let originUnionCache: { origins: Set<string>; expiresAt: number } | null = null;

async function loadAllowedOriginsUnion(): Promise<Set<string>> {
  const now = Date.now();
  if (originUnionCache && originUnionCache.expiresAt > now) return originUnionCache.origins;
  const rows = await db
    .select({ allowed: tenantRegistry.allowedOrigins, active: tenantRegistry.isActive })
    .from(tenantRegistry);
  const set = new Set<string>();
  for (const r of rows) {
    if (r.active === false) continue;
    if (Array.isArray(r.allowed)) for (const o of r.allowed) if (o) set.add(o);
  }
  originUnionCache = { origins: set, expiresAt: now + 60_000 };
  return set;
}

export function invalidateOriginUnionCache(): void {
  originUnionCache = null;
}

export async function engineCors(req: Request, res: Response, next: NextFunction): Promise<void> {
  const origin = req.header("origin");
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,X-Engine-Tenant-Id,X-Engine-Api-Key");
  res.setHeader("Access-Control-Expose-Headers", "X-Engine-Request-Id,X-Engine-RateLimit-Limit,X-Engine-RateLimit-Remaining,Retry-After");
  res.setHeader("Access-Control-Max-Age", "600");

  if (origin) {
    try {
      const allowed = await loadAllowedOriginsUnion();
      if (allowed.has(origin)) {
        res.setHeader("Access-Control-Allow-Origin", origin);
      }
      // Hvis origin ikke er i union: ikke sett ACAO. Browseren blokkerer da
      // fetch-svaret. engineAuth gjør den autoritative tenant-bundne sjekken.
    } catch (err) {
      logger.error("EngineAuth", "engineCors: failed to load allowed-origins union", { err: (err as Error).message });
    }
  } else {
    // Server-til-server-kall (ingen Origin) — CORS er ikke i bildet, så vi
    // setter ikke ACAO. engineAuth avgjør om tenanten tillater dette.
  }

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
}
