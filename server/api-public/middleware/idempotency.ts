// Idempotency-Key middleware for mutating /api/v1/* endpoints.
//
// Behaviour:
//   - POST/PUT/PATCH/DELETE: Idempotency-Key header REQUIRED.
//   - First call with key → execute, then store (status, body).
//   - Subsequent call with same key + same body hash → return cached.
//   - Same key + different body hash → 409.
//   - Cache lifetime 24h.
import type { Request, Response, NextFunction } from "express";
import { createHash } from "crypto";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { baasIdempotencyKeys } from "@shared/schema";
import { sendProblem } from "./problem-details";

const IDEMPOTENT_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const TTL_HOURS = 24;

// Fingerprint inkluderer metode + path + body slik at samme nøkkel brukt
// mot ulike endepunkter aldri replayer feil respons. Sikrer korrekt
// idempotens-semantikk per (tenant, key, route).
function requestFingerprint(req: Request): string {
  // Bruk konkret request-path (ikke route-template med :params) slik at samme
  // Idempotency-Key brukt mot forskjellige resurs-IDer ALDRI replayer feil
  // respons. originalUrl strippes for query-string for stabilitet.
  const rawUrl = req.originalUrl || req.url || req.path;
  const concretePath = rawUrl.split("?")[0] || req.path;
  const body = typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {});
  return createHash("sha256").update(`${req.method}\n${concretePath}\n${body}`).digest("hex");
}

export async function idempotencyMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (!IDEMPOTENT_METHODS.has(req.method)) return next();
  const ctx = req.apiContext;
  if (!ctx) return next();

  const rawKey = req.header("Idempotency-Key");
  if (!rawKey) {
    return sendProblem(res, {
      type: "https://matrixcore.app/errors/idempotency_required",
      title: "Idempotency-Key required",
      status: 400,
      code: "idempotency_key_required",
      detail: `${req.method} requires an Idempotency-Key header (UUID recommended).`,
      instance: req.originalUrl,
    });
  }
  const key = String(rawKey).slice(0, 200);
  const reqHash = requestFingerprint(req);

  // Look up existing record for this tenant+key.
  const existing = await db
    .select()
    .from(baasIdempotencyKeys)
    .where(sql`${baasIdempotencyKeys.tenantId} = ${ctx.tenantId} AND ${baasIdempotencyKeys.key} = ${key}`)
    .limit(1);
  const cached = existing[0];
  if (cached) {
    if (cached.expiresAt < new Date()) {
      // Expired — fall through to recompute (we'll upsert below).
    } else if (cached.requestHash !== reqHash) {
      return sendProblem(res, {
        type: "https://matrixcore.app/errors/idempotency_mismatch",
        title: "Idempotency-Key reused with different body",
        status: 409,
        code: "idempotency_key_mismatch",
        detail: "The same Idempotency-Key was previously used with a different request body.",
        instance: req.originalUrl,
      });
    } else {
      res.setHeader("Idempotent-Replayed", "true");
      res.status(cached.responseStatus);
      // 204 / tomt body lagres som null — replay må bruke .end() siden
      // .json(null) ville sende "null" som body og bryte 204-kontrakten.
      if (cached.responseBody === null || cached.responseBody === undefined) {
        res.end();
      } else {
        res.json(cached.responseBody);
      }
      return;
    }
  }

  // Persister respons transparent. Vi patcher BÅDE res.json (vanlige
  // JSON-svar) OG res.end (tomme svar som 204). Førstemann til mølla
  // setter `captured` så vi ikke skriver to ganger.
  let captured = false;
  const persist = (status: number, body: unknown) => {
    if (captured || status >= 500) return;
    captured = true;
    const expires = new Date(Date.now() + TTL_HOURS * 3600 * 1000);
    db.execute(sql`
      INSERT INTO baas_idempotency_keys (tenant_id, key, request_hash, response_status, response_body, created_at, expires_at)
      VALUES (${ctx.tenantId}, ${key}, ${reqHash}, ${status},
              ${body === undefined || body === null ? null : JSON.stringify(body)}::jsonb,
              NOW(), ${expires.toISOString()})
      ON CONFLICT (tenant_id, key) DO UPDATE SET
        request_hash = EXCLUDED.request_hash,
        response_status = EXCLUDED.response_status,
        response_body = EXCLUDED.response_body,
        created_at = NOW(),
        expires_at = EXCLUDED.expires_at
    `).catch(() => {});
  };

  const origJson = res.json.bind(res);
  res.json = (body: unknown): Response => {
    persist(res.statusCode, body);
    return origJson(body);
  };
  // res.end har tre overload-signaturer i Node — vi videresender alle
  // argumenter uvurdert og lar Express selv plukke riktig overload.
  type EndFn = (...args: unknown[]) => Response;
  const origEnd = res.end.bind(res) as unknown as EndFn;
  const patchedEnd: EndFn = (...args) => {
    const chunk = args[0];
    // Bare cache når kallet faktisk er "tomt body" (204 eller eksplisitt
    // ingen chunk). Ellers har res.json allerede tatt jobben.
    if (chunk === undefined || chunk === null) {
      persist(res.statusCode, null);
    }
    return origEnd(...args);
  };
  res.end = patchedEnd as unknown as Response["end"];

  next();
}
