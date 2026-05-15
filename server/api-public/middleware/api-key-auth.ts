// Tenant API-key resolver for /api/v1/*. Verifies HMAC-hashed key,
// attaches `req.apiContext = { tenantId, apiKeyId, scopes, environment }`.
import type { Request, Response, NextFunction } from "express";
import { createHash, randomBytes } from "crypto";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { baasApiKeys } from "@shared/schema";
import { ApiProblem, sendProblem, problemFromError } from "./problem-details";

export interface ApiContext {
  tenantId: string;
  organizationId: string | null;
  apiKeyId: string;
  scopes: string[];
  environment: "live" | "test";
  rateLimitPerMin: number | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      apiContext?: ApiContext;
      apiRequestId?: string;
      apiStartedAt?: number;
    }
  }
}

const KEY_PREFIX_LIVE = "mck_live_";
const KEY_PREFIX_TEST = "mck_test_";
const OAUTH_AT_PREFIX = "mco_at_";

export function isBaasKey(raw: string | undefined | null): boolean {
  if (!raw) return false;
  return raw.startsWith(KEY_PREFIX_LIVE) || raw.startsWith(KEY_PREFIX_TEST);
}

export function isOauthAccessToken(raw: string | undefined | null): boolean {
  return typeof raw === "string" && raw.startsWith(OAUTH_AT_PREFIX);
}

export function hashApiKey(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export function generateApiKey(env: "live" | "test" = "live"): {
  raw: string;
  prefix: string;
  hash: string;
} {
  const body = randomBytes(24).toString("base64url");
  const head = randomBytes(4).toString("hex");
  const raw = `${env === "live" ? KEY_PREFIX_LIVE : KEY_PREFIX_TEST}${head}_${body}`;
  // Display prefix = first 16 chars (e.g. "mck_live_abcd123")
  const prefix = raw.slice(0, 16);
  return { raw, prefix, hash: hashApiKey(raw) };
}

function extractBearer(req: Request): string | null {
  const h = req.headers.authorization;
  if (!h) return null;
  if (!h.toLowerCase().startsWith("bearer ")) return null;
  return h.slice(7).trim();
}

/**
 * Strict mode: requires a valid BaaS key. Sends 401 problem if missing/invalid.
 */
export async function requireBaasKey(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    req.apiStartedAt = Date.now();
    req.apiRequestId = randomBytes(12).toString("hex");
    res.setHeader("X-Request-Id", req.apiRequestId);

    const raw = extractBearer(req);
    if (!raw) {
      return sendProblem(res, {
        type: "https://matrixcore.app/errors/unauthorized",
        title: "Missing API key",
        status: 401,
        code: "missing_api_key",
        detail: "Authorization: Bearer <api-key> header is required.",
        instance: req.originalUrl,
      });
    }
    if (isOauthAccessToken(raw)) {
      // Lazy import for å unngå circular import (oauth → middleware).
      const { resolveOauthAccessToken } = await import("../oauth");
      const oauth = await resolveOauthAccessToken(raw);
      if (!oauth) {
        return sendProblem(res, {
          type: "https://matrixcore.app/errors/unauthorized",
          title: "Invalid OAuth access token",
          status: 401,
          code: "invalid_oauth_token",
          instance: req.originalUrl,
        });
      }
      req.apiContext = {
        tenantId: oauth.tenantId,
        organizationId: null,
        apiKeyId: oauth.tokenId,
        scopes: oauth.scopes,
        environment: "live",
        rateLimitPerMin: null,
      };
      return next();
    }
    if (!isBaasKey(raw)) {
      return sendProblem(res, {
        type: "https://matrixcore.app/errors/unauthorized",
        title: "Invalid API key format",
        status: 401,
        code: "invalid_api_key_format",
        detail: "API key must start with mck_live_, mck_test_ or mco_at_.",
        instance: req.originalUrl,
      });
    }
    const hash = hashApiKey(raw);
    const rows = await db
      .select()
      .from(baasApiKeys)
      .where(sql`${baasApiKeys.keyHash} = ${hash}`)
      .limit(1);
    const key = rows[0];
    if (!key) {
      return sendProblem(res, {
        type: "https://matrixcore.app/errors/unauthorized",
        title: "Invalid API key",
        status: 401,
        code: "invalid_api_key",
        instance: req.originalUrl,
      });
    }
    if (key.revokedAt) {
      return sendProblem(res, {
        type: "https://matrixcore.app/errors/forbidden",
        title: "API key revoked",
        status: 403,
        code: "api_key_revoked",
        instance: req.originalUrl,
      });
    }
    if (key.expiresAt && key.expiresAt < new Date()) {
      return sendProblem(res, {
        type: "https://matrixcore.app/errors/forbidden",
        title: "API key expired",
        status: 403,
        code: "api_key_expired",
        instance: req.originalUrl,
      });
    }

    req.apiContext = {
      tenantId: key.tenantId,
      organizationId: key.organizationId ?? null,
      apiKeyId: key.id,
      scopes: (key.scopes as string[] | null) ?? [],
      environment: (key.environment as "live" | "test") ?? "live",
      rateLimitPerMin: key.rateLimitPerMin ?? null,
    };

    // Fire-and-forget: bump last_used_at.
    db.execute(
      sql`UPDATE baas_api_keys SET last_used_at = NOW() WHERE id = ${key.id}`,
    ).catch(() => {});
    next();
  } catch (err) {
    sendProblem(res, problemFromError(err, req));
  }
}

export function requireScope(...scopes: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ctx = req.apiContext;
    if (!ctx) {
      return sendProblem(res, {
        type: "https://matrixcore.app/errors/unauthorized",
        title: "Not authenticated",
        status: 401,
        code: "not_authenticated",
        instance: req.originalUrl,
      });
    }
    const hasScope = scopes.some(
      (s) => ctx.scopes.includes(s) || ctx.scopes.includes("*"),
    );
    if (!hasScope) {
      return sendProblem(res, {
        type: "https://matrixcore.app/errors/forbidden",
        title: "Missing required scope",
        status: 403,
        code: "missing_scope",
        detail: `Required one of: ${scopes.join(", ")}`,
        instance: req.originalUrl,
      });
    }
    next();
  };
}
