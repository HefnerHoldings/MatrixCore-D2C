// Task #305 — Ekstern sjekk-API for adferds-/svindel-motoren.
//
// Spesifikasjon i `docs/architecture/13-behavioral-fraud-and-pattern-engine.md`
// §11. Tre endepunkter under `/v1/`:
//   - POST /v1/check         — sjekk en visitor + signal-bundle, returner risiko
//   - POST /v1/feedback      — meld utfall (confirmed_fraud, chargeback, …)
//   - GET  /v1/signature/:id — slå opp signatur (kun shareable felter)
//
// Auth: `engineAuthMiddleware` (X-Engine-Tenant-Id + X-Engine-Api-Key,
// sha256-hash i `tenant_registry.api_key_hash`). Per-tenant rate-limit
// håndteres i samme middleware.
//
// Risk-bånd følger checkout-pipeline (`server/services/checkout-pipeline.ts`):
//   composite_score >= 91 → "rejected" (should_hold = true)
//   composite_score >= 61 → "pending_review" (should_hold = true)
//   ellers              → "approved" (should_hold = false)
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { randomBytes } from "crypto";
import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import { asyncHandler } from "./shared";
import { engineAuthMiddleware, type EngineTenantContext } from "../middleware/engine-auth";
import {
  ensureBehavioralTables,
  evaluateBehavioralRisk,
  hashContact,
} from "../services/behavior-engine";

const FINAL_BLOCK_SCORE = 91;
const REVIEW_BAND_MIN = 61;
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function jsonError(res: Response, status: number, code: string, message: string, extra?: Record<string, unknown>) {
  return res.status(status).json({ error: { code, message, ...(extra ?? {}) } });
}

function newRequestId(): string {
  return `req_${randomBytes(12).toString("hex")}`;
}

function bandFromScore(score: number): "approved" | "pending_review" | "rejected" {
  if (score >= FINAL_BLOCK_SCORE) return "rejected";
  if (score >= REVIEW_BAND_MIN) return "pending_review";
  return "approved";
}

function recommendedActions(band: ReturnType<typeof bandFromScore>): string[] {
  if (band === "rejected") return ["block_invoice", "allow_prepaid"];
  if (band === "pending_review") return ["step_up_sms"];
  return ["allow"];
}

// §11 response-eksempel inkluderer `recommended_payment_methods`. Mappingen
// følger samme logikk som `recommended_actions`: høyere risiko → fjern
// kreditt-baserte metoder (faktura/klarna).
function recommendedPaymentMethods(band: ReturnType<typeof bandFromScore>): string[] {
  if (band === "rejected") return ["vipps", "card"];
  if (band === "pending_review") return ["vipps", "card", "klarna"];
  return ["vipps", "card", "klarna", "invoice"];
}

// Per-visitor hard-cap (§11.2: 30/min innen samme tenant) som anti-bot
// utover per-tenant token-bucket i `engine-auth`. Holdes som en enkel
// in-memory teller som rulles hvert 60. sekund.
const PER_VISITOR_LIMIT = 30;
const PER_VISITOR_WINDOW_MS = 60_000;
const visitorBuckets = new Map<string, { count: number; resetAt: number }>();
function checkVisitorRateLimit(tenantId: string, visitorId: string): { ok: true } | { ok: false; retryAfterSec: number } {
  const key = `${tenantId}|${visitorId}`;
  const now = Date.now();
  const bucket = visitorBuckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    visitorBuckets.set(key, { count: 1, resetAt: now + PER_VISITOR_WINDOW_MS });
    return { ok: true };
  }
  if (bucket.count >= PER_VISITOR_LIMIT) {
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
  }
  bucket.count += 1;
  return { ok: true };
}
// Periodisk opprydding: kvitt deg med utløpte buckets så map ikke vokser.
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of visitorBuckets) {
    if (now >= v.resetAt) visitorBuckets.delete(k);
  }
}, 5 * 60_000).unref?.();

// ===================================================================
// Skjema for inn-data — versjonert via `schema_version`.
// ===================================================================

const fingerprintSchema = z
  .object({
    canvas_hash: z.string().optional(),
    audio_hash: z.string().optional(),
    webgl_vendor: z.string().optional(),
    screen_width: z.number().int().optional(),
    screen_height: z.number().int().optional(),
    timezone: z.string().optional(),
    language: z.string().optional(),
    do_not_track: z.boolean().optional(),
    user_agent: z.string().optional(),
  })
  .passthrough()
  .optional();

const contactHashesSchema = z
  .object({
    email_sha256: z.string().optional(),
    phone_sha256: z.string().optional(),
    address_sha256: z.string().optional(),
  })
  .passthrough()
  .optional();

const checkSchema = z.object({
  schema_version: z.string().default("1.0"),
  visitor_id: z.string().min(1).max(200),
  session_id: z.string().max(200).optional().nullable(),
  fingerprint: fingerprintSchema,
  ip: z.string().max(64).optional().nullable(),
  ua: z.string().max(1024).optional().nullable(),
  contact_hashes: contactHashesSchema,
  // Råverdier — kun brukt hvis tenanten ikke selv har hashet. Vi
  // hasher alltid før insert for å beskytte PII.
  email: z.string().max(320).optional(),
  phone: z.string().max(40).optional(),
  behavior_metrics: z
    .object({
      median_dwell_ms: z.number().optional(),
      median_flight_ms: z.number().optional(),
      paste_count: z.number().int().optional(),
      correction_count: z.number().int().optional(),
      submit_time_ms: z.number().int().optional(),
      mouse_linearity: z.number().int().optional(),
    })
    .passthrough()
    .optional(),
  context: z
    .object({
      amount: z.number().optional(),
      currency: z.string().optional(),
      payment_method: z.string().optional(),
    })
    .passthrough()
    .optional(),
});

const feedbackSchema = z.object({
  schema_version: z.string().default("1.0"),
  reference_id: z.string().min(1).max(200),
  label: z.enum(["confirmed_fraud", "confirmed_safe", "refunded", "chargeback", "cancelled"]),
  labeled_at: z.string().datetime().optional(),
  labeled_by: z.string().min(1).max(200),
  request_id_hint: z.string().max(80).optional(),
  // Valgfrie hint for å koble til signaturer (ikke-brytende utvidelse av
  // §11.4 — lar tenants som husker signature-id-ene fra `/v1/check` bidra
  // direkte til presisjons-beregning).
  signature_ids: z.array(z.string()).max(50).optional(),
  visitor_id: z.string().max(200).optional(),
});

// ===================================================================
// Hjelpere
// ===================================================================

function fingerprintHashFromBundle(input: z.infer<typeof checkSchema>): string | null {
  const fp = input.fingerprint ?? null;
  if (!fp) return null;
  // Foretrekk canvas_hash (mest stabilt). Fallback: audio_hash.
  if (typeof fp.canvas_hash === "string" && fp.canvas_hash.length > 0) return fp.canvas_hash;
  if (typeof fp.audio_hash === "string" && fp.audio_hash.length > 0) return fp.audio_hash;
  return null;
}

function contactHashOrPlain(plain: string | undefined, hashed: string | undefined): string | null {
  if (typeof hashed === "string" && hashed.length > 0) return hashed.toLowerCase();
  if (typeof plain === "string" && plain.length > 0) return hashContact(plain);
  return null;
}

async function logSignatureLookup(opts: {
  tenantId: string;
  signatureId: string;
  matchKind: "exact_hash" | "fuzzy_fingerprint" | "contact_hash" | "ip_overlap";
  matchScore: number;
  visitorId: string;
  band: string;
}): Promise<void> {
  try {
    await db.execute(sql`
      INSERT INTO signature_lookups (tenant_id, signature_id, match_kind, match_score, visitor_id, resulted_in_risk_band)
      VALUES (${opts.tenantId}, ${opts.signatureId}, ${opts.matchKind}, ${opts.matchScore}, ${opts.visitorId}, ${opts.band})
    `);
  } catch (err) {
    // Audit-feil skal aldri velte selve sjekken
    logger.warn("EngineV1", `logSignatureLookup: ${errMsg(err)}`);
  }
}

async function bufferSignalEvent(opts: {
  tenantId: string;
  visitorId: string;
  sessionId: string | null;
  eventKind: string;
  context: Record<string, unknown>;
  metrics: Record<string, unknown>;
}): Promise<void> {
  try {
    await db.execute(sql`
      INSERT INTO signal_event_buffer (tenant_id, visitor_id, session_id, event_kind, context, metrics, occurred_at)
      VALUES (
        ${opts.tenantId}, ${opts.visitorId},
        ${opts.sessionId},
        ${opts.eventKind},
        ${JSON.stringify(opts.context)}::jsonb,
        ${JSON.stringify(opts.metrics)}::jsonb,
        NOW()
      )
    `);
  } catch (err) {
    logger.warn("EngineV1", `bufferSignalEvent: ${errMsg(err)}`);
  }
}

// ===================================================================
// Routes
// ===================================================================

export function registerEngineV1Routes(app: Express): void {
  // POST /v1/check — sjekk visitor og returner risiko
  app.post(
    "/v1/check",
    engineAuthMiddleware,
    asyncHandler(async (req: Request, res: Response) => {
      await ensureBehavioralTables();
      const tenant = req.engineTenant as EngineTenantContext;

      const parsed = checkSchema.safeParse(req.body);
      if (!parsed.success) {
        return jsonError(res, 400, "invalid_payload", "Ugyldig payload for /v1/check", {
          issues: parsed.error.issues,
        });
      }
      const input = parsed.data;

      // Per-visitor hard-cap (§11.2) — kommer i tillegg til per-tenant limiter
      // i `engineAuthMiddleware`. Beskytter mot bot/credential-stuffing som
      // går via samme tenant-nøkkel men hamrer på samme visitor.
      const vrl = checkVisitorRateLimit(tenant.id, input.visitor_id);
      if (!vrl.ok) {
        res.setHeader("Retry-After", String(vrl.retryAfterSec));
        return jsonError(res, 429, "rate_limited", `Per-visitor rate-limit overskredet (${PER_VISITOR_LIMIT}/min)`, {
          retry_after_seconds: vrl.retryAfterSec,
        });
      }

      const requestId = newRequestId();

      // Buffer rå-bundle for senere aggregering. Skal aldri velte requesten.
      await bufferSignalEvent({
        tenantId: tenant.id,
        visitorId: input.visitor_id,
        sessionId: input.session_id ?? null,
        eventKind: "v1_check_bundle",
        context: {
          request_id: requestId,
          fingerprint: input.fingerprint ?? null,
          ip: input.ip ?? null,
          ua: input.ua ?? null,
          context: input.context ?? null,
        },
        metrics: input.behavior_metrics ?? {},
      });

      const fingerprintHash = fingerprintHashFromBundle(input);
      const emailHash = contactHashOrPlain(input.email, input.contact_hashes?.email_sha256);
      const phoneHash = contactHashOrPlain(input.phone, input.contact_hashes?.phone_sha256);

      let evalResult;
      try {
        evalResult = await evaluateBehavioralRisk({
          tenantId: tenant.id,
          visitorId: input.visitor_id,
          sessionId: input.session_id ?? null,
          fingerprintHash,
          ipAddress: input.ip ?? null,
          // signatureMatcher hasher selv — vi sender alltid plain hvis vi har, eller signaler
          // den hashede formen via en pseudo-streng som matcher samme hash.
          email: input.email ?? null,
          phone: input.phone ?? null,
          persist: false,
        });
      } catch (err) {
        logger.error("EngineV1", `evaluateBehavioralRisk: ${errMsg(err)}`);
        return jsonError(res, 503, "engine_unavailable", "Motoren feilet under evaluering");
      }

      const score = evalResult.compositeScore;
      const band = bandFromScore(score);

      // Fallback: tenants som sender pre-hashed contact-hashes må også få
      // signature-treff. Slå opp direkte hvis evalResult ikke fant noe.
      const directContactHashes: string[] = [];
      if (emailHash) directContactHashes.push(emailHash);
      if (phoneHash) directContactHashes.push(phoneHash);
      const additionalMatches: { id: string; matchKind: "contact_hash"; precision: number }[] = [];
      if (evalResult.signatureMatchIds.length === 0 && directContactHashes.length > 0) {
        try {
          const rows = await db.execute<{ id: string; precision: number | null }>(sql`
            SELECT id, precision FROM behavioral_signatures
              WHERE tenant_id IN (${tenant.id}, 'shared')
                AND status = 'active'
                AND contact_hashes && ${directContactHashes}::text[]
              LIMIT 25
          `);
          for (const row of rows.rows as Array<{ id: string; precision: number | null }>) {
            additionalMatches.push({ id: row.id, matchKind: "contact_hash", precision: row.precision ?? 50 });
          }
        } catch (err) {
          logger.warn("EngineV1", `direct contact lookup: ${errMsg(err)}`);
        }
      }

      // Persistér signature_lookups for audit (bruker §9.4-flyten ved feedback).
      const signatureMatchesOut: { signature_id: string; match_kind: string; match_score: number }[] = [];
      for (const sigId of evalResult.signatureMatchIds) {
        const matchKind = "fuzzy_fingerprint";
        await logSignatureLookup({
          tenantId: tenant.id,
          signatureId: sigId,
          matchKind,
          matchScore: 70,
          visitorId: input.visitor_id,
          band,
        });
        signatureMatchesOut.push({ signature_id: sigId, match_kind: matchKind, match_score: 70 });
      }
      for (const m of additionalMatches) {
        await logSignatureLookup({
          tenantId: tenant.id,
          signatureId: m.id,
          matchKind: m.matchKind,
          matchScore: Math.max(30, Math.min(100, m.precision)),
          visitorId: input.visitor_id,
          band,
        });
        signatureMatchesOut.push({ signature_id: m.id, match_kind: m.matchKind, match_score: Math.max(30, Math.min(100, m.precision)) });
      }

      res.json({
        schema_version: "1.0",
        engine_version: "2026.04.0",
        request_id: requestId,
        risk_band: band,
        composite_score: score,
        should_hold: band !== "approved",
        score_breakdown: {
          rule_score: evalResult.breakdown.rules,
          supervised_score: evalResult.breakdown.supervised,
          anomaly_score: evalResult.breakdown.anomaly,
          signature_match_score: evalResult.breakdown.signatures,
        },
        signature_matches: signatureMatchesOut,
        recommended_payment_methods: recommendedPaymentMethods(band),
        recommended_actions: recommendedActions(band),
      });
    }),
  );

  // POST /v1/feedback — utfall fra tenant tilbake i motoren
  app.post(
    "/v1/feedback",
    engineAuthMiddleware,
    asyncHandler(async (req: Request, res: Response) => {
      await ensureBehavioralTables();
      const tenant = req.engineTenant as EngineTenantContext;

      const parsed = feedbackSchema.safeParse(req.body);
      if (!parsed.success) {
        return jsonError(res, 400, "invalid_payload", "Ugyldig payload for /v1/feedback", {
          issues: parsed.error.issues,
        });
      }
      const input = parsed.data;

      let storedLabelId: string | null = null;
      try {
        const ins = await db.execute<{ id: string }>(sql`
          INSERT INTO analyst_labels (tenant_id, reference_kind, reference_id, label, reason, labeled_by)
          VALUES (${tenant.id}, 'order', ${input.reference_id}, ${input.label},
                  ${input.request_id_hint ?? null}, ${input.labeled_by})
          RETURNING id
        `);
        storedLabelId = ins.rows[0]?.id ?? null;
      } catch (err) {
        logger.error("EngineV1", `analyst_labels insert: ${errMsg(err)}`);
        return jsonError(res, 503, "engine_unavailable", "Kunne ikke lagre etikett");
      }

      // Finn signaturer å oppdatere: eksplisitt fra payload + (hvis visitor_id
      // sendt) alle aktive signaturer som matchet visitor de siste 30 dager.
      const signatureIds = new Set<string>(input.signature_ids ?? []);
      if (input.visitor_id) {
        try {
          const rows = await db.execute<{ signature_id: string }>(sql`
            SELECT DISTINCT signature_id FROM signature_lookups
              WHERE tenant_id = ${tenant.id}
                AND visitor_id = ${input.visitor_id}
                AND created_at > NOW() - INTERVAL '30 days'
              LIMIT 50
          `);
          for (const r of rows.rows as Array<{ signature_id: string }>) {
            signatureIds.add(r.signature_id);
          }
        } catch (err) {
          logger.warn("EngineV1", `lookup-by-visitor: ${errMsg(err)}`);
        }
      }

      let signaturesUpdated = 0;
      const isFraudPositive = input.label === "confirmed_fraud" || input.label === "chargeback";
      const isFraudNegative = input.label === "confirmed_safe";
      if (signatureIds.size > 0 && (isFraudPositive || isFraudNegative)) {
        const ids = Array.from(signatureIds);
        try {
          // sql.join ekspanderer hver id som egen parameter; drizzle kan ikke
          // binde en JS-array som ett `varchar[]`-parameter direkte.
          const idList = sql.join(
            ids.map((id) => sql`${id}`),
            sql`, `,
          );
          // Bump observation_count uansett. Bump fraud_hit_count kun ved
          // bekreftet svindel/chargeback. Recompute precision i samme query.
          const updateRes = await db.execute<{ id: string }>(sql`
            UPDATE behavioral_signatures
               SET observation_count = observation_count + 1,
                   fraud_hit_count = fraud_hit_count + ${isFraudPositive ? 1 : 0},
                   precision = LEAST(100, GREATEST(0, ROUND(
                     ((fraud_hit_count + ${isFraudPositive ? 1 : 0})::numeric
                       / NULLIF(observation_count + 1, 0)) * 100
                   ))::int),
                   updated_at = NOW()
             WHERE id IN (${idList})
               AND tenant_id IN (${tenant.id}, 'shared')
             RETURNING id
          `);
          signaturesUpdated = (updateRes.rows as Array<{ id: string }>).length;
        } catch (err) {
          logger.warn("EngineV1", `signature update: ${errMsg(err)}`);
        }
      }

      res.json({
        ok: true,
        stored_label_id: storedLabelId,
        signatures_updated: signaturesUpdated,
      });
    }),
  );

  // GET /v1/signature/:id — kun shareable felter (§10.2)
  app.get(
    "/v1/signature/:id",
    engineAuthMiddleware,
    asyncHandler(async (req: Request, res: Response) => {
      await ensureBehavioralTables();
      const tenant = req.engineTenant as EngineTenantContext;
      const id = String(req.params.id);

      try {
        const rows = await db.execute<{
          id: string;
          tenant_id: string;
          signature_hash: string;
          schema_version: string;
          fingerprint_hashes: string[] | null;
          ip_prefixes: string[] | null;
          contact_hashes: string[] | null;
          behavior_bucket: Record<string, unknown> | null;
          status: string;
          observation_count: number | null;
          fraud_hit_count: number | null;
          precision: number | null;
          promoted_at: Date | null;
          retired_at: Date | null;
          is_shareable: boolean | null;
          created_at: Date;
          updated_at: Date;
        }>(sql`
          SELECT id, tenant_id, signature_hash, schema_version,
                 fingerprint_hashes, ip_prefixes, contact_hashes, behavior_bucket,
                 status, observation_count, fraud_hit_count, precision,
                 promoted_at, retired_at, is_shareable, created_at, updated_at
            FROM behavioral_signatures
            WHERE id = ${id}
              AND tenant_id IN (${tenant.id}, 'shared')
            LIMIT 1
        `);
        const row = rows.rows[0];
        if (!row) {
          return jsonError(res, 404, "not_found", "Signaturen finnes ikke eller er ikke tilgjengelig for denne tenanten");
        }
        // Ikke eksponér rå internal_only-felter (vi har ingen i dag, men holder
        // grensen tydelig). Returner kun shareable felter per §10.2.
        res.json({
          schema_version: row.schema_version,
          signature_id: row.id,
          tenant_id: row.tenant_id,
          signature_hash: row.signature_hash,
          fingerprint_hashes: row.fingerprint_hashes ?? [],
          ip_prefixes: row.ip_prefixes ?? [],
          contact_hashes: row.contact_hashes ?? [],
          behavior_bucket: row.behavior_bucket ?? {},
          status: row.status,
          observation_count: row.observation_count ?? 0,
          fraud_hit_count: row.fraud_hit_count ?? 0,
          precision: row.precision,
          promoted_at: row.promoted_at,
          retired_at: row.retired_at,
          is_shareable: row.is_shareable ?? false,
          created_at: row.created_at,
          updated_at: row.updated_at,
        });
      } catch (err) {
        logger.error("EngineV1", `signature lookup: ${errMsg(err)}`);
        return jsonError(res, 503, "engine_unavailable", "Kunne ikke slå opp signatur");
      }
    }),
  );
}
