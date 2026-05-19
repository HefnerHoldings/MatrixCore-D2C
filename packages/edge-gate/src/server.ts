// MatrixCORE Edge-gate — Node-proxy runtime (Task #2864).
//
// Fastify-basert reverse proxy som:
//   • Poller admin /api/internal/edge-gate/config for konfig + regler
//   • Poller /api/internal/edge-gate/cache-version for invalidering
//   • Tar over ruter (action='takeover') mot admin storefront-v1
//   • Sender alt annet rett til origin via undici Agent (keep-alive)
//   • Aggregerer metrikker i 5-min buckets og POST-er til admin
//
// MVP: én proxy pr. domene. Multi-domene (vhost) er fase 2.
import Fastify from "fastify";
import { Agent, request as undiciRequest } from "undici";

interface RouteRule {
  id: string;
  pathPattern: string;
  method: string;
  action: "takeover" | "passthrough" | "block";
  handler: string | null;
  cacheTtlSec: number | null;
  cacheKeyStrategy: string;
  runBotShield: boolean;
  runIdentityScoring: boolean;
  priority: number;
  enabled: boolean;
}

interface EdgeConfig {
  id: string;
  tenantId: string;
  domain: string;
  originUrl: string;
  failMode: "open" | "closed";
  status: "draft" | "active" | "paused";
  cacheDefaultTtlSec: number;
  settings: Record<string, unknown>;
}

interface CacheEntry {
  body: Buffer;
  headers: Record<string, string>;
  status: number;
  expiresAt: number;
}

const ADMIN_URL = process.env.EDGE_GATE_ADMIN_URL ?? "http://127.0.0.1:5000";
const INTERNAL_SECRET = process.env.EDGE_GATE_INTERNAL_SECRET ?? "";
const DOMAIN = process.env.EDGE_GATE_DOMAIN ?? "";
const PORT = parseInt(process.env.EDGE_GATE_PORT ?? "8080", 10);

if (!DOMAIN) {
  console.error("[edge-gate] EDGE_GATE_DOMAIN må være satt");
  process.exit(1);
}

const originAgent = new Agent({ keepAliveTimeout: 30_000, connections: 64 });
const adminAgent = new Agent({ keepAliveTimeout: 30_000, connections: 16 });

let config: EdgeConfig | null = null;
let rules: RouteRule[] = [];
let cacheVersion = 0;
const responseCache = new Map<string, CacheEntry>();

interface BucketKey {
  bucketStart: string;
  handler: string | null;
  action: string;
}
interface BucketStats {
  requests: number;
  cacheHits: number;
  cacheMisses: number;
  originFallbacks: number;
  errors: number;
  botBlocks: number;
  latencies: number[];
}
const buckets = new Map<string, { key: BucketKey; stats: BucketStats }>();

function bucketStartFor(date: Date): string {
  const ms = date.getTime();
  const bucketMs = Math.floor(ms / (5 * 60_000)) * (5 * 60_000);
  return new Date(bucketMs).toISOString();
}

function recordMetric(handler: string | null, action: string, latencyMs: number, opts: {
  cacheHit?: boolean;
  cacheMiss?: boolean;
  fallback?: boolean;
  error?: boolean;
  botBlock?: boolean;
}): void {
  const bucketStart = bucketStartFor(new Date());
  const k = `${bucketStart}|${handler ?? ""}|${action}`;
  let entry = buckets.get(k);
  if (!entry) {
    entry = {
      key: { bucketStart, handler, action },
      stats: { requests: 0, cacheHits: 0, cacheMisses: 0, originFallbacks: 0, errors: 0, botBlocks: 0, latencies: [] },
    };
    buckets.set(k, entry);
  }
  entry.stats.requests++;
  if (opts.cacheHit) entry.stats.cacheHits++;
  if (opts.cacheMiss) entry.stats.cacheMisses++;
  if (opts.fallback) entry.stats.originFallbacks++;
  if (opts.error) entry.stats.errors++;
  if (opts.botBlock) entry.stats.botBlocks++;
  entry.stats.latencies.push(latencyMs);
}

function percentile(arr: number[], p: number): number | null {
  if (arr.length === 0) return null;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function flushMetrics(): Promise<void> {
  if (!config || buckets.size === 0) return;
  const out: unknown[] = [];
  for (const { key, stats } of buckets.values()) {
    out.push({
      bucketStart: key.bucketStart,
      handler: key.handler,
      action: key.action,
      requests: stats.requests,
      cacheHits: stats.cacheHits,
      cacheMisses: stats.cacheMisses,
      originFallbacks: stats.originFallbacks,
      errors: stats.errors,
      botBlocks: stats.botBlocks,
      latencyP50Ms: percentile(stats.latencies, 50),
      latencyP95Ms: percentile(stats.latencies, 95),
      latencyP99Ms: percentile(stats.latencies, 99),
    });
  }
  buckets.clear();
  try {
    await undiciRequest(`${ADMIN_URL}/api/internal/edge-gate/metrics`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${INTERNAL_SECRET}`,
      },
      body: JSON.stringify({ configId: config.id, tenantId: config.tenantId, buckets: out }),
      dispatcher: adminAgent,
    });
  } catch (err) {
    console.warn("[edge-gate] metrics flush failed", String(err));
  }
}

async function logEvent(kind: string, path: string, extras: Record<string, unknown>): Promise<void> {
  if (!config) return;
  try {
    await undiciRequest(`${ADMIN_URL}/api/internal/edge-gate/events`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${INTERNAL_SECRET}`,
      },
      body: JSON.stringify({ configId: config.id, tenantId: config.tenantId, kind, path, ...extras }),
      dispatcher: adminAgent,
    });
  } catch {
    // best-effort
  }
}

async function refreshConfig(): Promise<void> {
  try {
    const resp = await undiciRequest(
      `${ADMIN_URL}/api/internal/edge-gate/config?domain=${encodeURIComponent(DOMAIN)}`,
      { headers: { authorization: `Bearer ${INTERNAL_SECRET}` }, dispatcher: adminAgent },
    );
    if (resp.statusCode !== 200) {
      console.warn(`[edge-gate] config fetch ${resp.statusCode}`);
      return;
    }
    const data = (await resp.body.json()) as { config: EdgeConfig; rules: RouteRule[]; cacheVersion: number };
    config = data.config;
    rules = (data.rules ?? []).filter(r => r.enabled).sort((a, b) => a.priority - b.priority);
    if (data.cacheVersion !== cacheVersion) {
      cacheVersion = data.cacheVersion;
      responseCache.clear();
    }
  } catch (err) {
    console.warn("[edge-gate] config refresh failed", String(err));
  }
}

async function pollCacheVersion(): Promise<void> {
  try {
    const resp = await undiciRequest(`${ADMIN_URL}/api/internal/edge-gate/cache-version`, {
      headers: { authorization: `Bearer ${INTERNAL_SECRET}` },
      dispatcher: adminAgent,
    });
    if (resp.statusCode !== 200) return;
    const { version } = (await resp.body.json()) as { version: number };
    if (version !== cacheVersion) {
      cacheVersion = version;
      responseCache.clear();
    }
  } catch {
    // best-effort
  }
}

function matchRule(method: string, path: string): RouteRule | null {
  const upper = method.toUpperCase();
  let best: RouteRule | null = null;
  let bestLen = -1;
  for (const r of rules) {
    if (r.method !== "ANY" && r.method !== upper) continue;
    const p = r.pathPattern;
    const matched = p.endsWith("*") ? path.startsWith(p.slice(0, -1)) : path === p;
    if (!matched) continue;
    if (
      best === null ||
      r.priority < best.priority ||
      (r.priority === best.priority && p.length > bestLen)
    ) {
      best = r;
      bestLen = p.length;
    }
  }
  return best;
}

function cacheKey(rule: RouteRule, url: string): string | null {
  if (rule.cacheTtlSec == null || rule.cacheKeyStrategy === "none") return null;
  if (rule.cacheKeyStrategy === "url") return `${cacheVersion}|${url}`;
  return null; // url+cookie / url+geo håndteres i fase 2
}

const fastify = Fastify({ logger: false });

fastify.all("/*", async (req, reply) => {
  const start = Date.now();
  if (!config || config.status !== "active") {
    // Hvis paused/draft eller config ikke lastet — passthrough.
    return proxyToOrigin(req, reply, start, null);
  }

  const rule = matchRule(req.method, req.url);
  if (!rule) {
    return proxyToOrigin(req, reply, start, null);
  }

  if (rule.action === "block") {
    reply.header("X-MC-Edge", "block");
    reply.code(403);
    recordMetric(rule.handler, "block", Date.now() - start, { botBlock: true });
    await logEvent("bot_block", req.url, { method: req.method, handler: rule.handler });
    return { error: "blocked" };
  }

  if (rule.action === "passthrough") {
    return proxyToOrigin(req, reply, start, rule);
  }

  // action === 'takeover'
  const key = cacheKey(rule, req.url);
  if (key) {
    const entry = responseCache.get(key);
    if (entry && entry.expiresAt > Date.now()) {
      reply.header("X-MC-Edge", "takeover");
      reply.header("X-MC-Edge-Handler", rule.handler ?? "");
      reply.header("X-MC-Edge-Cache", "HIT");
      for (const [k, v] of Object.entries(entry.headers)) reply.header(k, v);
      reply.code(entry.status);
      recordMetric(rule.handler, "takeover", Date.now() - start, { cacheHit: true });
      return reply.send(entry.body);
    }
  }

  try {
    const adminUrl = `${ADMIN_URL}${takeoverUpstreamPath(rule, req.url)}`;
    const resp = await undiciRequest(adminUrl, {
      method: req.method as never,
      headers: forwardHeaders(req.headers, true),
      body: methodHasBody(req.method) ? (req.body as Buffer | undefined) : undefined,
      dispatcher: adminAgent,
    });
    const body = Buffer.from(await resp.body.arrayBuffer());
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(resp.headers)) {
      if (typeof v === "string") headers[k] = v;
    }
    if (key && rule.cacheTtlSec && resp.statusCode >= 200 && resp.statusCode < 300) {
      responseCache.set(key, {
        body,
        headers,
        status: resp.statusCode,
        expiresAt: Date.now() + rule.cacheTtlSec * 1000,
      });
    }
    reply.header("X-MC-Edge", "takeover");
    reply.header("X-MC-Edge-Handler", rule.handler ?? "");
    reply.header("X-MC-Edge-Cache", key ? "MISS" : "BYPASS");
    for (const [k, v] of Object.entries(headers)) reply.header(k, v);
    reply.code(resp.statusCode);
    recordMetric(rule.handler, "takeover", Date.now() - start, { cacheMiss: !!key });
    return reply.send(body);
  } catch (err) {
    recordMetric(rule.handler, "takeover", Date.now() - start, { error: true, fallback: config.failMode === "open" });
    await logEvent(config.failMode === "open" ? "fallback" : "error", req.url, {
      method: req.method,
      handler: rule.handler,
      message: String(err),
    });
    if (config.failMode === "closed") {
      reply.header("X-MC-Edge", "takeover");
      reply.code(503);
      return { error: "edge_takeover_failed" };
    }
    return proxyToOrigin(req, reply, start, rule);
  }
});

function takeoverUpstreamPath(rule: RouteRule, requestUrl: string): string {
  // Mapper handler → admin-rute. MVP: product/pim-list -> storefront-v1,
  // checkout/cart -> /checkout/* og /cart/*. Tilpasses ved behov.
  switch (rule.handler) {
    case "product":
    case "pim-list":
      return `/api/storefront/v1${requestUrl.startsWith("/produkt") ? requestUrl : `/products${requestUrl}`}`;
    case "checkout":
      return `/api/storefront/v1/checkout${requestUrl.replace(/^\/checkout/, "")}`;
    case "cart":
      return `/api/storefront/v1/cart${requestUrl.replace(/^\/cart/, "")}`;
    case "fraud-prescreen":
      return `/api/internal/edge-gate/fraud-prescreen${requestUrl}`;
    default:
      return requestUrl;
  }
}

function methodHasBody(method: string): boolean {
  const m = method.toUpperCase();
  return m === "POST" || m === "PUT" || m === "PATCH" || m === "DELETE";
}

function forwardHeaders(input: Record<string, unknown>, toAdmin: boolean): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(input)) {
    if (typeof v === "string") out[k] = v;
    else if (Array.isArray(v)) out[k] = v.join(", ");
  }
  delete out["host"];
  delete out["content-length"];
  if (toAdmin && INTERNAL_SECRET) {
    out["x-mc-edge-domain"] = DOMAIN;
  }
  return out;
}

async function proxyToOrigin(
  req: { method: string; url: string; headers: Record<string, unknown>; body?: unknown },
  reply: import("fastify").FastifyReply,
  start: number,
  rule: RouteRule | null,
): Promise<unknown> {
  if (!config) {
    reply.code(503);
    return { error: "edge_not_configured" };
  }
  try {
    const url = `${config.originUrl.replace(/\/$/, "")}${req.url}`;
    const resp = await undiciRequest(url, {
      method: req.method as never,
      headers: forwardHeaders(req.headers, false),
      body: methodHasBody(req.method) ? (req.body as Buffer | undefined) : undefined,
      dispatcher: originAgent,
    });
    const body = Buffer.from(await resp.body.arrayBuffer());
    reply.header("X-MC-Edge", rule ? "passthrough" : "passthrough-default");
    for (const [k, v] of Object.entries(resp.headers)) {
      if (typeof v === "string") reply.header(k, v);
    }
    reply.code(resp.statusCode);
    recordMetric(rule?.handler ?? null, "passthrough", Date.now() - start, {});
    return reply.send(body);
  } catch (err) {
    recordMetric(rule?.handler ?? null, "passthrough", Date.now() - start, { error: true });
    await logEvent("error", req.url, { method: req.method, message: String(err) });
    reply.code(502);
    return { error: "origin_unreachable" };
  }
}

async function start(): Promise<void> {
  await refreshConfig();
  setInterval(() => { void refreshConfig(); }, 30_000);
  setInterval(() => { void pollCacheVersion(); }, 10_000);
  setInterval(() => { void flushMetrics(); }, 60_000);
  process.on("SIGTERM", async () => { await flushMetrics(); process.exit(0); });

  await fastify.listen({ port: PORT, host: "0.0.0.0" });
  console.log(`[edge-gate] listening on :${PORT} for domain=${DOMAIN}`);
}

void start();
