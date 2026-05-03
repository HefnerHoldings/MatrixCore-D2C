// Auth + per-klient rate-limit for MCP-endepunktet.
// Authorization: Bearer mcp_<rand>. Aktive klienter caches i 30s.
import type { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { db } from "../db";
import { eq } from "drizzle-orm";
import { mcpClients, mcpActionLog, type McpClient } from "@shared/schema/mcp";
import { logger } from "../logger";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      mcpClient?: McpClient;
    }
  }
}

export function hashMcpApiKey(apiKey: string): string {
  return crypto.createHash("sha256").update(apiKey, "utf8").digest("hex");
}

export function generateMcpApiKey(): { key: string; hash: string; hint: string } {
  const random = crypto.randomBytes(24).toString("base64url");
  const key = `mcp_${random}`;
  return { key, hash: hashMcpApiKey(key), hint: key.slice(-4) };
}

// In-memory cache: alle aktive klienter, refresh hvert 30 sek.
type CacheEntry = { rows: McpClient[]; expiresAt: number };
let cache: CacheEntry | null = null;
const CACHE_TTL_MS = 30_000;

async function loadActiveClients(): Promise<McpClient[]> {
  const now = Date.now();
  if (cache && cache.expiresAt > now) return cache.rows;
  const rows = await db.select().from(mcpClients).where(eq(mcpClients.isActive, true));
  cache = { rows, expiresAt: now + CACHE_TTL_MS };
  return rows;
}

export function invalidateMcpClientCache(): void {
  cache = null;
}

// Per-klient rate-limit (token bucket per minutt).
type Bucket = { hits: number[] };
const buckets = new Map<string, Bucket>();
const WINDOW_MS = 60_000;

export function __test_only_resetMcpRateBuckets(): void {
  buckets.clear();
}

export function __test_only_tickRate(clientId: string, max: number): { allowed: boolean; retryAfterSec: number } {
  return tick(clientId, max);
}

function tick(clientId: string, max: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  let b = buckets.get(clientId);
  if (!b) { b = { hits: [] }; buckets.set(clientId, b); }
  while (b.hits.length > 0 && b.hits[0] <= now - WINDOW_MS) b.hits.shift();
  if (b.hits.length >= max) {
    const oldest = b.hits[0] ?? now;
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((WINDOW_MS - (now - oldest)) / 1000)) };
  }
  b.hits.push(now);
  return { allowed: true, retryAfterSec: 0 };
}

setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) {
    while (b.hits.length > 0 && b.hits[0] <= now - WINDOW_MS) b.hits.shift();
    if (b.hits.length === 0) buckets.delete(k);
  }
}, 30_000).unref?.();

export async function mcpAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const auth = String(req.header("authorization") ?? "");
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  if (!match) {
    res.status(401).json({ error: { code: "auth_failed", message: "Missing or malformed Authorization: Bearer header." } });
    return;
  }
  const apiKey = match[1].trim();
  if (!apiKey.startsWith("mcp_") || apiKey.length < 16 || apiKey.length > 128) {
    res.status(401).json({ error: { code: "auth_failed", message: "Invalid API key format." } });
    return;
  }

  let clients: McpClient[];
  try {
    clients = await loadActiveClients();
  } catch (err) {
    logger.error("McpAuth", "Failed to load mcp_clients", { error: err instanceof Error ? err.message : String(err) });
    res.status(503).json({ error: { code: "service_unavailable", message: "MCP backend not ready." } });
    return;
  }

  const providedHash = hashMcpApiKey(apiKey);
  const a = Buffer.from(providedHash, "hex");
  let matched: McpClient | undefined;
  for (const row of clients) {
    const b = Buffer.from(row.apiKeyHash, "hex");
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      matched = row;
      break;
    }
  }
  if (!matched) {
    invalidateMcpClientCache();
    res.status(401).json({ error: { code: "auth_failed", message: "Unknown API key." } });
    return;
  }

  const limit = matched.rateLimitPerMin ?? 60;
  const tRes = tick(matched.id, limit);
  res.setHeader("X-MCP-RateLimit-Limit", String(limit));
  if (!tRes.allowed) {
    res.setHeader("Retry-After", String(tRes.retryAfterSec));
    try {
      await db.insert(mcpActionLog).values({
        clientId: matched.id,
        frontId: matched.frontId,
        tool: "_middleware",
        params: { path: req.path, method: req.method },
        result: { limit, retry_after_sec: tRes.retryAfterSec },
        status: "rate_limited",
        errorCode: "rate_limited",
        ipAddress: (req.ip ?? null) as string | null,
      });
    } catch (err) {
      logger.warn("McpAuth", "Failed to log rate-limit event", { error: err instanceof Error ? err.message : String(err) });
    }
    res.status(429).json({ error: { code: "rate_limited", message: `Per-client rate-limit (${limit}/min) exceeded.`, retry_after_sec: tRes.retryAfterSec } });
    return;
  }

  req.mcpClient = matched;
  next();
}
