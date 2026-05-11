// Eksternt behavioral engine API (`/v1/check`, `/v1/feedback`,
// `/v1/signature/:id`, `/v1/tenant/me`). Spec: §11 i
// `docs/architecture/13-behavioral-fraud-and-pattern-engine.md`.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import crypto from "crypto";
import { db } from "../db";
import { eq, and, inArray, sql, isNull, gt } from "drizzle-orm";
import {
  behavioralSignatures,
  signatureLookups,
  engineFeedback,
  tenantRegistry,
  engineOneTimeKeys,
  bandFromScore,
  ENGINE_SCHEMA_VERSION,
  ENGINE_VERSION,
  SHARED_TENANT_ID,
  type SignatureMatchKind,
  type RiskBand,
} from "@shared/schema/behavioral";
import { engineAuth, engineCors, hashApiKey, generateApiKey, invalidateTenantCache } from "../middleware/engine-auth";
import { asyncHandler } from "./shared";
import { logger } from "../logger";
import { requireAdmin } from "../auth";
import { auditLogs } from "@shared/schema";
import { desc } from "drizzle-orm";
import { logAudit } from "../audit";

// Bootstrap-DDL. Tabellene defineres i `shared/schema/behavioral.ts`;
// `IF NOT EXISTS` lar oss starte uten et eget migrasjons-steg.
async function ensureBehavioralTables(): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS tenant_registry (
      id varchar PRIMARY KEY,
      display_name text NOT NULL,
      api_key_hash text NOT NULL,
      api_key_hint text,
      scoring_weights jsonb DEFAULT '{}'::jsonb,
      share_signatures_in boolean DEFAULT true,
      share_signatures_out boolean DEFAULT true,
      rate_limit_per_min integer DEFAULT 120,
      retention_days integer DEFAULT 180,
      webhook_url text,
      consent_notice text,
      is_active boolean DEFAULT true,
      rotated_at timestamp,
      created_at timestamp NOT NULL DEFAULT NOW(),
      updated_at timestamp NOT NULL DEFAULT NOW()
    );
  `);
  // Back-fill kolonner som ble lagt til etter at tabellen ble seedet.
  await db.execute(sql`ALTER TABLE tenant_registry ADD COLUMN IF NOT EXISTS api_key_hint text;`);
  await db.execute(sql`ALTER TABLE tenant_registry ADD COLUMN IF NOT EXISTS scoring_weights jsonb DEFAULT '{}'::jsonb;`);
  await db.execute(sql`ALTER TABLE tenant_registry ADD COLUMN IF NOT EXISTS share_signatures_in boolean DEFAULT true;`);
  await db.execute(sql`ALTER TABLE tenant_registry ADD COLUMN IF NOT EXISTS share_signatures_out boolean DEFAULT true;`);
  await db.execute(sql`ALTER TABLE tenant_registry ADD COLUMN IF NOT EXISTS rate_limit_per_min integer DEFAULT 120;`);
  await db.execute(sql`ALTER TABLE tenant_registry ADD COLUMN IF NOT EXISTS retention_days integer DEFAULT 180;`);
  await db.execute(sql`ALTER TABLE tenant_registry ADD COLUMN IF NOT EXISTS webhook_url text;`);
  await db.execute(sql`ALTER TABLE tenant_registry ADD COLUMN IF NOT EXISTS consent_notice text;`);
  await db.execute(sql`ALTER TABLE tenant_registry ADD COLUMN IF NOT EXISTS rotated_at timestamp;`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS tenant_registry_active_idx ON tenant_registry(is_active);`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS behavioral_signatures (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      signature_hash text NOT NULL,
      schema_version text NOT NULL DEFAULT '1.0',
      fingerprint_hashes text[] DEFAULT '{}'::text[],
      ip_prefixes text[] DEFAULT '{}'::text[],
      contact_hashes text[] DEFAULT '{}'::text[],
      behavior_bucket jsonb DEFAULT '{}'::jsonb,
      status text NOT NULL DEFAULT 'candidate',
      observation_count integer DEFAULT 0,
      fraud_hit_count integer DEFAULT 0,
      precision integer,
      first_observed_at timestamp NOT NULL DEFAULT NOW(),
      last_observed_at timestamp NOT NULL DEFAULT NOW(),
      promoted_at timestamp,
      retired_at timestamp,
      is_shareable boolean DEFAULT false,
      shared_at timestamp,
      created_at timestamp NOT NULL DEFAULT NOW(),
      updated_at timestamp NOT NULL DEFAULT NOW()
    );
  `);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS behav_signatures_tenant_hash_uq ON behavioral_signatures(tenant_id, signature_hash);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS behav_signatures_status_idx ON behavioral_signatures(status);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS behav_signatures_shareable_idx ON behavioral_signatures(is_shareable);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS behav_signatures_tenant_status_idx ON behavioral_signatures(tenant_id, status);`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS signature_lookups (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      request_id varchar NOT NULL,
      signature_id varchar NOT NULL,
      match_kind text NOT NULL,
      match_score integer,
      visitor_id text,
      session_id varchar,
      ip text,
      resulted_in_risk_band text,
      composite_score integer,
      endpoint text NOT NULL DEFAULT 'check',
      details jsonb DEFAULT '{}'::jsonb,
      created_at timestamp NOT NULL DEFAULT NOW()
    );
  `);
  // Back-fill kolonner som ble lagt til i nyere versjoner. CREATE TABLE
  // IF NOT EXISTS treffer ikke eksisterende tabeller, så vi ALTER inn
  // det som mangler. Hver kolonne er nullable / har default så
  // back-fill er trygt på eksisterende rader.
  await db.execute(sql`ALTER TABLE signature_lookups ADD COLUMN IF NOT EXISTS request_id varchar;`);
  await db.execute(sql`ALTER TABLE signature_lookups ADD COLUMN IF NOT EXISTS session_id varchar;`);
  await db.execute(sql`ALTER TABLE signature_lookups ADD COLUMN IF NOT EXISTS ip text;`);
  await db.execute(sql`ALTER TABLE signature_lookups ADD COLUMN IF NOT EXISTS composite_score integer;`);
  await db.execute(sql`ALTER TABLE signature_lookups ADD COLUMN IF NOT EXISTS endpoint text NOT NULL DEFAULT 'check';`);
  await db.execute(sql`ALTER TABLE signature_lookups ADD COLUMN IF NOT EXISTS details jsonb DEFAULT '{}'::jsonb;`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS signature_lookups_tenant_idx ON signature_lookups(tenant_id);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS signature_lookups_signature_idx ON signature_lookups(signature_id);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS signature_lookups_request_idx ON signature_lookups(request_id);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS signature_lookups_visitor_idx ON signature_lookups(visitor_id);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS signature_lookups_created_idx ON signature_lookups(created_at);`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS engine_feedback (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id varchar NOT NULL,
      reference_id varchar NOT NULL,
      label text NOT NULL,
      reason text,
      labeled_at timestamp NOT NULL,
      labeled_by text NOT NULL,
      request_id_hint varchar,
      created_at timestamp NOT NULL DEFAULT NOW()
    );
  `);
  // UNIQUE på (tenant_id, reference_id) så `onConflictDoUpdate` i
  // POST /v1/feedback treffer en ekte index — siste label-versjon per
  // ordre vinner. Dedupliserer bootstrap-rader hvis tabellen ble seedet
  // før upserten kom på plass; produksjons-tabellen vil aldri ha
  // duplikater siden Task #302 / F5. Indeksnavnet matcher Drizzle-skjemaet
  // (`engine_feedback_tenant_ref_uq`).
  await db.execute(sql`
    DELETE FROM engine_feedback ef1
    USING engine_feedback ef2
    WHERE ef1.ctid < ef2.ctid
      AND ef1.tenant_id = ef2.tenant_id
      AND ef1.reference_id = ef2.reference_id;
  `);
  await db.execute(sql`DROP INDEX IF EXISTS engine_feedback_tenant_ref_idx;`);
  await db.execute(sql`DROP INDEX IF EXISTS engine_feedback_tenant_ref_unique;`);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS engine_feedback_tenant_ref_uq ON engine_feedback(tenant_id, reference_id);`);
  // Origin allow-list (publishable-key-modell). NULL = aksepter alle origins.
  // Skjemaet definerer kolonnen, men CREATE TABLE IF NOT EXISTS treffer ikke
  // eksisterende tenant-tabeller, så vi back-filler via ALTER.
  await db.execute(sql`ALTER TABLE tenant_registry ADD COLUMN IF NOT EXISTS allowed_origins text[];`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS engine_feedback_label_idx ON engine_feedback(label);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS engine_feedback_request_hint_idx ON engine_feedback(request_id_hint);`);

  // Task #403 — engine_one_time_keys persisterer auto-genererte engang-
  // nøkler på tvers av server-restart og horisontal skalering. Speilet
  // i `server/services/behavior-engine/ensure-tables.ts`.
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS engine_one_time_keys (
      tenant_id varchar PRIMARY KEY,
      api_key text,
      expires_at timestamp NOT NULL,
      consumed_at timestamp,
      created_at timestamp NOT NULL DEFAULT NOW(),
      updated_at timestamp NOT NULL DEFAULT NOW()
    );
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS engine_one_time_keys_consumed_idx ON engine_one_time_keys(consumed_at);`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS engine_one_time_keys_expires_idx ON engine_one_time_keys(expires_at);`);
}

// ---------------------------------------------------------------------
// Hash-hjelpere for shareable signatur-bundle. Salt fra ENV — uten
// salt-rotering blir kun stable signaturer (det er det vi vil ha).
// ---------------------------------------------------------------------
function engineSalt(): string {
  return process.env.ENGINE_HASH_SALT ?? "matrixcore_engine_v1_salt";
}

function sha256(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex");
}

function maskIpPrefix(ip: string | null | undefined): string | null {
  if (!ip) return null;
  // IPv4: ta /24. IPv6: ta /64 (8 første hex-grupper).
  if (ip.includes(":")) {
    const groups = ip.split(":");
    const prefix = groups.slice(0, 4).join(":") + "::/64";
    return sha256(`ip:${prefix}:${engineSalt()}`);
  }
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const prefix = `${parts[0]}.${parts[1]}.${parts[2]}.0/24`;
  return sha256(`ip:${prefix}:${engineSalt()}`);
}

function buildIncomingBundle(input: CheckRequest, tenantId: string): {
  fingerprintHashes: string[];
  ipPrefixHash: string | null;
  contactHashes: string[];
  behaviorBucket: Record<string, string>;
  signatureHash: string;
} {
  const fp = input.fingerprint;
  const fingerprintHashes: string[] = [];
  if (fp.canvas_hash) fingerprintHashes.push(`sha256:canvas:${sha256(`canvas:${fp.canvas_hash}:${engineSalt()}`)}`);
  if (fp.audio_hash) fingerprintHashes.push(`sha256:audio:${sha256(`audio:${fp.audio_hash}:${engineSalt()}`)}`);
  if (fp.webgl_vendor) fingerprintHashes.push(`sha256:webgl:${sha256(`webgl:${fp.webgl_vendor}:${engineSalt()}`)}`);

  const ipPrefixHash = maskIpPrefix(input.ip);

  const contactHashes: string[] = [];
  const ch = input.contact_hashes ?? {};
  if (ch.email_sha256) contactHashes.push(`sha256:email:${ch.email_sha256}`);
  if (ch.phone_sha256) contactHashes.push(`sha256:phone:${ch.phone_sha256}`);
  if (ch.address_sha256) contactHashes.push(`sha256:address:${ch.address_sha256}`);

  const m = input.behavior_metrics ?? {};
  const behaviorBucket: Record<string, string> = {};
  if (typeof m.median_dwell_ms === "number") behaviorBucket.median_dwell_bucket = bucketDwell(m.median_dwell_ms);
  if (typeof m.median_flight_ms === "number") behaviorBucket.median_flight_bucket = bucketFlight(m.median_flight_ms);
  if (typeof m.paste_count === "number") behaviorBucket.paste_ratio_bucket = bucketPaste(m.paste_count);
  if (typeof m.mouse_linearity === "number") behaviorBucket.mouse_linearity_bucket = bucketLinearity(m.mouse_linearity);
  if (typeof m.submit_time_ms === "number") behaviorBucket.submit_time_bucket = bucketSubmit(m.submit_time_ms);

  // Canonical-sortert JSON av shareable felter → signature_hash
  // (samme algoritme som §10.4.1 i 13-doc'en).
  const canonical = JSON.stringify({
    fp: [...fingerprintHashes].sort(),
    ip: ipPrefixHash ? [ipPrefixHash] : [],
    ct: [...contactHashes].sort(),
    bb: Object.keys(behaviorBucket).sort().reduce<Record<string, string>>((acc, k) => {
      acc[k] = behaviorBucket[k]; return acc;
    }, {}),
  });
  const signatureHash = sha256(canonical);

  return { fingerprintHashes, ipPrefixHash, contactHashes, behaviorBucket, signatureHash };
}

function bucketDwell(ms: number): string {
  if (ms < 50) return "very_fast_<50ms";
  if (ms <= 80) return "fast_50_80ms";
  if (ms <= 130) return "normal_80_130ms";
  return "slow_>130ms";
}
function bucketFlight(ms: number): string {
  if (ms < 60) return "very_fast_<60ms";
  if (ms <= 120) return "fast_60_120ms";
  return "normal_>120ms";
}
function bucketPaste(count: number): string {
  if (count >= 3) return "high_>=3";
  if (count >= 1) return "some_1_2";
  return "none_0";
}
function bucketLinearity(score: number): string {
  if (score >= 80) return "linear_>=80";
  if (score >= 50) return "mid_50_79";
  return "natural_<50";
}
function bucketSubmit(ms: number): string {
  if (ms < 3000) return "very_fast_<3s";
  if (ms < 10000) return "fast_3_10s";
  if (ms < 60000) return "normal_10_60s";
  return "slow_>60s";
}

// ---------------------------------------------------------------------
// Signatur-matching: §10.4 i 13-doc'en. Ser etter eksakt hash, fuzzy
// fingerprint-overlap, contact-hash-overlap, ip-overlap, behavior-bucket-
// overlap mot `behavioral_signatures` der tenant_id ∈ {egen, 'shared'}.
// ---------------------------------------------------------------------
type Match = {
  signatureId: string;
  matchKind: SignatureMatchKind;
  matchScore: number;
  signatureTenantId: string;
};

async function findSignatureMatches(
  tenantId: string,
  bundle: ReturnType<typeof buildIncomingBundle>,
  shareIn: boolean
): Promise<Match[]> {
  const candidateTenants = shareIn ? [tenantId, SHARED_TENANT_ID] : [tenantId];

  // Hent kandidater først via eksakt hash (raskt).
  const exact = await db
    .select()
    .from(behavioralSignatures)
    .where(and(
      inArray(behavioralSignatures.tenantId, candidateTenants),
      eq(behavioralSignatures.signatureHash, bundle.signatureHash),
      eq(behavioralSignatures.status, "active"),
    ))
    .limit(5);

  const matches: Match[] = exact.map(row => ({
    signatureId: row.id,
    matchKind: "exact_hash" as const,
    matchScore: 100,
    signatureTenantId: row.tenantId,
  }));

  if (matches.length > 0) return matches;

  // Fuzzy: hent alle aktive signaturer for kandidat-tenants (begrenset til
  // 500) og overlapp-sjekk i Node. For en pilot er dette ok — F4 vil flytte
  // dette til en index-basert MinHash-løsning når katalogen vokser.
  const candidates = await db
    .select()
    .from(behavioralSignatures)
    .where(and(
      inArray(behavioralSignatures.tenantId, candidateTenants),
      eq(behavioralSignatures.status, "active"),
    ))
    .limit(500);

  for (const row of candidates) {
    const fpOverlap = countOverlap(row.fingerprintHashes ?? [], bundle.fingerprintHashes);
    const ipOverlap = bundle.ipPrefixHash && (row.ipPrefixes ?? []).includes(bundle.ipPrefixHash) ? 1 : 0;
    const contactOverlap = countOverlap(row.contactHashes ?? [], bundle.contactHashes);

    if (fpOverlap >= 2 && ipOverlap >= 1) {
      matches.push({ signatureId: row.id, matchKind: "fuzzy_fingerprint", matchScore: 70, signatureTenantId: row.tenantId });
      continue;
    }
    if (contactOverlap >= 1) {
      matches.push({ signatureId: row.id, matchKind: "contact_hash", matchScore: 60, signatureTenantId: row.tenantId });
      continue;
    }
    if (ipOverlap >= 1) {
      matches.push({ signatureId: row.id, matchKind: "ip_overlap", matchScore: 30, signatureTenantId: row.tenantId });
      continue;
    }
    // Behavior-bucket-only er svakt → krever 4 av 5 bucket-felter like.
    const storedBuckets = (row.behaviorBucket as Record<string, string> | null) ?? {};
    const sharedKeys = Object.keys(bundle.behaviorBucket).filter(k => storedBuckets[k] === bundle.behaviorBucket[k]);
    if (sharedKeys.length >= 4) {
      matches.push({ signatureId: row.id, matchKind: "behavioral_bucket", matchScore: 40, signatureTenantId: row.tenantId });
    }
  }

  // Sortér på score, ta topp 3.
  matches.sort((a, b) => b.matchScore - a.matchScore);
  return matches.slice(0, 3);
}

function countOverlap(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setB = new Set(b);
  let n = 0;
  for (const x of a) if (setB.has(x)) n++;
  return n;
}

// ---------------------------------------------------------------------
// Composite-score: fire bidragsytere (§4.3). I F5 leverer vi et lavt-
// budsjett-regel-lag (paste/mouse/submit-heuristikker) + signatur-match.
// `supervised_score` og `anomaly_score` er 0 inntil F4 trener modeller;
// vekt-summen flyter mot regler/signatur så lenge.
// ---------------------------------------------------------------------
function ruleScore(input: CheckRequest): { score: number; flags: string[] } {
  const flags: string[] = [];
  let score = 0;
  const m = input.behavior_metrics ?? {};
  if (typeof m.submit_time_ms === "number" && m.submit_time_ms < 1500) {
    score += 25; flags.push("very_fast_submit");
  }
  if (typeof m.paste_count === "number" && m.paste_count >= 3) {
    score += 20; flags.push("high_paste_count");
  }
  if (typeof m.mouse_linearity === "number" && m.mouse_linearity >= 85) {
    score += 20; flags.push("bot_like_mouse_linearity");
  }
  if (typeof m.median_dwell_ms === "number" && m.median_dwell_ms > 0 && m.median_dwell_ms < 40) {
    score += 15; flags.push("inhuman_dwell");
  }
  if (typeof m.correction_count === "number" && m.correction_count === 0 && m.paste_count === 0 && (m.submit_time_ms ?? 0) < 5000) {
    score += 10; flags.push("no_corrections_fast_submit");
  }
  if (input.fingerprint?.do_not_track) {
    score += 5; flags.push("do_not_track");
  }
  return { score: Math.min(100, score), flags };
}

function combineScore(
  weights: Record<string, number>,
  ruleS: number,
  supervised: number,
  anomaly: number,
  signature: number
): number {
  const wr = weights.rule ?? 0.40;
  const ws = weights.supervised ?? 0.35;
  const wa = weights.anomaly ?? 0.10;
  const wsig = weights.signature ?? 0.15;
  // Renormaliser hvis vekt-summen ikke er 1 (f.eks. tenant deaktiverte ML).
  const total = wr + ws + wa + wsig;
  const norm = total > 0 ? total : 1;
  const composite = (wr * ruleS + ws * supervised + wa * anomaly + wsig * signature) / norm;
  return Math.round(Math.max(0, Math.min(100, composite)));
}

function recommendActions(band: RiskBand, signatureMatches: Match[], paymentMethod?: string): string[] {
  if (band === "rejected") {
    return paymentMethod === "invoice" ? ["block_invoice", "allow_prepaid"] : ["block"];
  }
  if (band === "pending_review") {
    return signatureMatches.length > 0 ? ["step_up_sms", "manual_review"] : ["step_up_sms"];
  }
  return ["allow"];
}

function recommendPayments(band: RiskBand): string[] {
  if (band === "rejected") return ["vipps", "card"];          // ingen faktura
  if (band === "pending_review") return ["vipps", "card", "klarna"];
  return ["vipps", "card", "klarna", "invoice"];
}

// ---------------------------------------------------------------------
// Zod-skjemaer for inn-validering — matcher §11.4-spec.
// ---------------------------------------------------------------------
const fingerprintSchema = z.object({
  canvas_hash: z.string().optional(),
  audio_hash: z.string().optional(),
  webgl_vendor: z.string().optional(),
  screen_width: z.number().int().positive().optional(),
  screen_height: z.number().int().positive().optional(),
  timezone: z.string().optional(),
  language: z.string().optional(),
  do_not_track: z.boolean().optional(),
}).passthrough();

const checkSchema = z.object({
  schema_version: z.string().default("1.0"),
  visitor_id: z.string().min(1).max(200),
  session_id: z.string().min(1).max(200).optional(),
  fingerprint: fingerprintSchema.default({}),
  ip: z.string().optional(),
  ua: z.string().optional(),
  contact_hashes: z.object({
    email_sha256: z.string().optional(),
    phone_sha256: z.string().optional(),
    address_sha256: z.string().optional(),
  }).default({}),
  behavior_metrics: z.object({
    median_dwell_ms: z.number().nonnegative().optional(),
    median_flight_ms: z.number().nonnegative().optional(),
    paste_count: z.number().int().nonnegative().optional(),
    correction_count: z.number().int().nonnegative().optional(),
    submit_time_ms: z.number().nonnegative().optional(),
    mouse_linearity: z.number().min(0).max(100).optional(),
  }).default({}),
  context: z.object({
    amount: z.number().int().nonnegative().optional(),
    currency: z.string().length(3).optional(),
    payment_method: z.string().optional(),
  }).default({}),
});
type CheckRequest = z.infer<typeof checkSchema>;

const feedbackSchema = z.object({
  schema_version: z.string().default("1.0"),
  reference_id: z.string().min(1).max(200),
  label: z.enum(["confirmed_fraud", "confirmed_safe", "refunded", "chargeback", "cancelled"]),
  reason: z.string().max(2000).optional(),
  labeled_at: z.string().datetime(),
  labeled_by: z.string().min(1).max(200),
  request_id_hint: z.string().optional(),
});

// Admin-UI patch-payload (Task #391). Alle felter er valgfrie; bare felter
// som er sendt blir oppdatert. Verdi-validering matcher kolonne-typene i
// `tenant_registry`.
const tenantPatchSchema = z.object({
  displayName: z.string().min(1).max(200).optional(),
  isActive: z.boolean().optional(),
  rateLimitPerMin: z.number().int().min(0).max(10_000).optional(),
  allowedOrigins: z.array(z.string().max(500)).max(50).optional(),
  scoringWeights: z.record(z.string(), z.number().min(0).max(1)).optional(),
});

// ---------------------------------------------------------------------
// Audit-logg helper.
// ---------------------------------------------------------------------
async function auditLookup(args: {
  tenantId: string;
  requestId: string;
  matches: Match[];
  visitorId: string | null;
  sessionId: string | null;
  ip: string | null;
  band: RiskBand;
  composite: number;
  endpoint: string;
}): Promise<void> {
  try {
    if (args.matches.length === 0) {
      await db.insert(signatureLookups).values({
        tenantId: args.tenantId,
        requestId: args.requestId,
        signatureId: "__no_match__",
        matchKind: "no_match",
        matchScore: 0,
        visitorId: args.visitorId ?? undefined,
        sessionId: args.sessionId ?? undefined,
        ip: args.ip ?? undefined,
        resultedInRiskBand: args.band,
        compositeScore: args.composite,
        endpoint: args.endpoint,
      });
      return;
    }
    await db.insert(signatureLookups).values(args.matches.map(m => ({
      tenantId: args.tenantId,
      requestId: args.requestId,
      signatureId: m.signatureId,
      matchKind: m.matchKind,
      matchScore: m.matchScore,
      visitorId: args.visitorId ?? undefined,
      sessionId: args.sessionId ?? undefined,
      ip: args.ip ?? undefined,
      resultedInRiskBand: args.band,
      compositeScore: args.composite,
      endpoint: args.endpoint,
      details: { signatureTenantId: m.signatureTenantId },
    })));
  } catch (err) {
    logger.warn("EngineAPI", "Failed to audit signature lookup", { error: err instanceof Error ? err.message : String(err) });
  }
}

// ---------------------------------------------------------------------
// Registrering — tre endepunkter under `/v1/`. Alle gjennom auth-
// middleware + CORS-preflight. Mounted før eventuell catch-all.
// ---------------------------------------------------------------------
// ---------------------------------------------------------------------
// One-time-key buffer (Task #403). Når vi auto-genererer en API-nøkkel
// for en tenant ved første oppstart, persisteres råverdien i tabellen
// `engine_one_time_keys` i 5 minutter så superadmin kan plukke den opp
// via et autentisert endepunkt (/api/admin/engine/onetime-key) selv på
// tvers av server-restarts og horisontal skalering. Tidligere lå dette
// kun i prosess-minne, så en re-deploy mistet nøkkelen før admin-UI
// rakk å vise den. Vi logger ALDRI råverdien.
//
// Modell:
//   - apiKey != null + consumed_at IS NULL + expires_at > now()  ⇒ pending
//   - consumed_at != null  ⇒ allerede vist eller annulert (410 Gone-vindu)
//   - api_key NULLES ved konsum så råverdien aldri ligger igjen i DB
//   - rader slettes 60 min etter konsum/utløp av rydde-intervallet under
// ---------------------------------------------------------------------
const ONE_TIME_KEY_TTL_MS = 5 * 60 * 1000;
const CONSUMED_KEY_MEMORY_MS = 60 * 60 * 1000;

async function rememberOneTimeKey(tenantId: string, key: string): Promise<void> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ONE_TIME_KEY_TTL_MS);
  await db
    .insert(engineOneTimeKeys)
    .values({ tenantId, apiKey: key, expiresAt, consumedAt: null, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: engineOneTimeKeys.tenantId,
      set: { apiKey: key, expiresAt, consumedAt: null, updatedAt: now },
    });
}

// Brukes når admin-UI allerede har avslørt nøkkelen i en modal
// (rotate-key / issue-onetime-key responder med rå-nøkkelen direkte).
// Da skal pickup-bufferen være tom, og GET /onetime-key/:tenantId må
// returnere 410 Gone umiddelbart — ikke 200 med samme nøkkel én gang til.
async function markOneTimeKeyDelivered(tenantId: string): Promise<void> {
  const now = new Date();
  await db
    .insert(engineOneTimeKeys)
    .values({ tenantId, apiKey: null, expiresAt: now, consumedAt: now, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: engineOneTimeKeys.tenantId,
      set: { apiKey: null, consumedAt: now, updatedAt: now },
    });
}

type OneTimeKeyResult =
  | { status: "ok"; key: string }
  | { status: "gone" }
  | { status: "missing" };

async function consumeOneTimeKey(tenantId: string): Promise<OneTimeKeyResult> {
  const now = new Date();
  // Atomisk consume: kun ÉN samtidig kaller kan vinne dette UPDATE'et og
  // få returnert nøkkelen. Race-fritt på tvers av prosesser/instanser
  // fordi WHERE-betingelsen brennes inn i samme rad-lås som SET'en.
  // CTE-mønsteret: pluck først api_key med FOR UPDATE SKIP LOCKED slik
  // at to samtidige consumere ikke begge får samme rad, og deretter
  // UPDATE samme rad med RETURNING av den ALLEREDE-PLUKKEDE verdien
  // (RETURNING leser post-update, som ville vært NULL).
  const consumed = await db.execute(sql`
    WITH picked AS (
      SELECT tenant_id, api_key
        FROM engine_one_time_keys
       WHERE tenant_id = ${tenantId}
         AND consumed_at IS NULL
         AND api_key IS NOT NULL
         AND expires_at > ${now}
       FOR UPDATE SKIP LOCKED
    )
    UPDATE engine_one_time_keys AS k
       SET api_key = NULL,
           consumed_at = ${now},
           updated_at = ${now}
      FROM picked
     WHERE k.tenant_id = picked.tenant_id
   RETURNING picked.api_key AS api_key
  `);
  const winningRow = (consumed.rows ?? consumed) as Array<{ api_key: string | null }>;
  if (winningRow.length > 0 && winningRow[0]?.api_key) {
    return { status: "ok", key: winningRow[0].api_key };
  }

  // UPDATE traff ikke → enten finnes ingen rad, eller raden er allerede
  // konsumert/utløpt. Skill mellom "missing" og "gone" via en ren les —
  // og hvis raden er pending-men-utløpt, marker den som konsumert nå.
  const [row] = await db
    .select()
    .from(engineOneTimeKeys)
    .where(eq(engineOneTimeKeys.tenantId, tenantId))
    .limit(1);
  if (!row) return { status: "missing" };

  if (row.consumedAt) {
    if (row.consumedAt.getTime() + CONSUMED_KEY_MEMORY_MS > now.getTime()) {
      return { status: "gone" };
    }
    return { status: "missing" };
  }

  // Pending men utløpt (eller api_key NULL av annen grunn). Brenn raden
  // — men igjen idempotent via WHERE consumed_at IS NULL.
  await db.execute(sql`
    UPDATE engine_one_time_keys
       SET api_key = NULL,
           consumed_at = ${now},
           updated_at = ${now}
     WHERE tenant_id = ${tenantId}
       AND consumed_at IS NULL
  `);
  return { status: "gone" };
}

// Henter alle tenant-IDer med en pending engang-nøkkel (apiKey lagret +
// expires_at > now() + ikke konsumert). Brukes av admin-tenant-listen
// til å vise "hent ventende nøkkel"-knappen.
async function listPendingOneTimeKeyTenants(): Promise<Set<string>> {
  const rows = await db
    .select({ tenantId: engineOneTimeKeys.tenantId })
    .from(engineOneTimeKeys)
    .where(and(
      isNull(engineOneTimeKeys.consumedAt),
      gt(engineOneTimeKeys.expiresAt, new Date()),
    ));
  return new Set(rows.map((r) => r.tenantId));
}

// Periodisk rydding — fjerner rader som er konsumert > 60 min siden,
// eller pending-rader som har stått utløpt > 60 min uten å bli plukket
// opp. Det holder tabellen liten (én rad per tenant per onboarding).
async function purgeOneTimeKeys(): Promise<void> {
  const now = new Date();
  const consumedCutoff = new Date(now.getTime() - CONSUMED_KEY_MEMORY_MS);
  const expiredCutoff = new Date(now.getTime() - CONSUMED_KEY_MEMORY_MS);
  try {
    await db.execute(sql`
      DELETE FROM engine_one_time_keys
      WHERE (consumed_at IS NOT NULL AND consumed_at < ${consumedCutoff})
         OR (consumed_at IS NULL AND expires_at < ${expiredCutoff})
    `);
  } catch (err) {
    logger.warn("EngineAPI", "purgeOneTimeKeys failed", { error: err instanceof Error ? err.message : String(err) });
  }
}
setInterval(() => { void purgeOneTimeKeys(); }, 60_000).unref?.();

export async function registerEngineApiRoutes(app: Express): Promise<void> {
  await ensureBehavioralTables();
  // Onboard matrixCORE + Invoyo som tenants ved oppstart.
  await ensureSeedTenants();

  // CORS for alle /v1/* (inkludert preflight).
  app.use("/v1", engineCors);

  // -- POST /v1/check ------------------------------------------------
  app.post("/v1/check", engineAuth, asyncHandler(async (req: Request, res: Response) => {
    const tenant = req.engineTenant!;
    const requestId = req.engineRequestId!;

    const parsed = checkSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: "invalid_payload", message: "Ugyldig request-body.", issues: parsed.error.flatten() }
      });
      return;
    }
    const input = parsed.data;

    const bundle = buildIncomingBundle(input, tenant.id);
    const matches = await findSignatureMatches(tenant.id, bundle, tenant.shareSignaturesIn ?? true);
    const signatureMatchScore = matches.reduce((max, m) => Math.max(max, m.matchScore), 0);

    const rule = ruleScore(input);
    const supervised = 0;   // F4 vil fylle inn
    const anomaly = 0;      // F4 vil fylle inn
    const weights = (tenant.scoringWeights as Record<string, number>) ?? {};
    const composite = combineScore(weights, rule.score, supervised, anomaly, signatureMatchScore);
    const band = bandFromScore(composite);

    await auditLookup({
      tenantId: tenant.id,
      requestId,
      matches,
      visitorId: input.visitor_id,
      sessionId: input.session_id ?? null,
      ip: input.ip ?? null,
      band,
      composite,
      endpoint: "check",
    });

    res.json({
      schema_version: ENGINE_SCHEMA_VERSION,
      engine_version: ENGINE_VERSION,
      risk_band: band,
      composite_score: composite,
      should_hold: band !== "approved",
      score_breakdown: {
        rule_score: rule.score,
        supervised_score: supervised,
        anomaly_score: anomaly,
        signature_match_score: signatureMatchScore,
      },
      flags: rule.flags,
      signature_matches: matches.map(m => ({
        signature_id: m.signatureId,
        match_kind: m.matchKind,
        match_score: m.matchScore,
      })),
      recommended_payment_methods: recommendPayments(band),
      recommended_actions: recommendActions(band, matches, input.context?.payment_method),
      // Den kanoniske samtykke-teksten checkout skal vise sammen med
      // friksjons-trinnet — så Invoyo-frontenden alltid har riktig copy
      // uten å måtte hardkode den lokalt.
      consent_notice: tenant.consentNotice ?? null,
      request_id: requestId,
    });
  }));

  // -- POST /v1/feedback --------------------------------------------
  app.post("/v1/feedback", engineAuth, asyncHandler(async (req: Request, res: Response) => {
    const tenant = req.engineTenant!;
    const requestId = req.engineRequestId!;

    const parsed = feedbackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: "invalid_payload", message: "Ugyldig request-body.", issues: parsed.error.flatten() }
      });
      return;
    }
    const input = parsed.data;

    // Upsert på (tenant_id, reference_id): siste label overskriver tidligere
    // — som dokumentert i docs/api/behavioral-engine-v1.md §4. Matcher
    // unique-indeksen `engine_feedback_tenant_ref_unique` (DDL i
    // ensureBehavioralTables).
    const [row] = await db
      .insert(engineFeedback)
      .values({
        tenantId: tenant.id,
        referenceId: input.reference_id,
        label: input.label,
        reason: input.reason,
        labeledAt: new Date(input.labeled_at),
        labeledBy: input.labeled_by,
        requestIdHint: input.request_id_hint,
      })
      .onConflictDoUpdate({
        target: [engineFeedback.tenantId, engineFeedback.referenceId],
        set: {
          label: input.label,
          reason: input.reason,
          labeledAt: new Date(input.labeled_at),
          labeledBy: input.labeled_by,
          requestIdHint: input.request_id_hint,
        },
      })
      .returning({ id: engineFeedback.id });

    // Hvis tenant linker til en tidligere check, oppdater fraud_hit_count
    // for de signaturer som traff den requesten — gir umiddelbar læring.
    if (input.request_id_hint && (input.label === "confirmed_fraud" || input.label === "chargeback")) {
      const lookups = await db
        .select()
        .from(signatureLookups)
        .where(and(
          eq(signatureLookups.tenantId, tenant.id),
          eq(signatureLookups.requestId, input.request_id_hint),
        ));
      for (const lk of lookups) {
        if (lk.signatureId === "__no_match__") continue;
        await db.update(behavioralSignatures)
          .set({
            fraudHitCount: sql`${behavioralSignatures.fraudHitCount} + 1`,
            updatedAt: new Date(),
          })
          .where(eq(behavioralSignatures.id, lk.signatureId));
      }
    }

    // Audit også for feedback (én rad per call, signatureId = '__feedback__').
    try {
      await db.insert(signatureLookups).values({
        tenantId: tenant.id,
        requestId,
        signatureId: input.request_id_hint ?? "__feedback__",
        matchKind: "no_match",
        endpoint: "feedback",
        details: { label: input.label, reference_id: input.reference_id },
      });
    } catch (err) {
      logger.warn("EngineAPI", "Failed to audit feedback", { error: err instanceof Error ? err.message : String(err) });
    }

    res.json({ ok: true, stored_label_id: row?.id ?? null, request_id: requestId });
  }));

  // -- GET /v1/signature/:id ----------------------------------------
  app.get("/v1/signature/:id", engineAuth, asyncHandler(async (req: Request, res: Response) => {
    const tenant = req.engineTenant!;
    const requestId = req.engineRequestId!;
    const sigId = req.params.id;

    const [row] = await db
      .select()
      .from(behavioralSignatures)
      .where(eq(behavioralSignatures.id, sigId))
      .limit(1);

    if (!row) {
      res.status(404).json({ error: { code: "not_found", message: "Ukjent signatur." } });
      return;
    }
    // Tenant kan kun lese egne signaturer ELLER delte signaturer.
    const isOwn = row.tenantId === tenant.id;
    const isShared = row.tenantId === SHARED_TENANT_ID && (row.isShareable ?? false);
    if (!isOwn && !isShared) {
      res.status(403).json({ error: { code: "forbidden", message: "Tenant har ikke tilgang til denne signaturen." } });
      return;
    }

    try {
      await db.insert(signatureLookups).values({
        tenantId: tenant.id,
        requestId,
        signatureId: row.id,
        matchKind: "exact_hash",
        endpoint: "signature_get",
      });
    } catch {
      // ignorer audit-feil — leveransen er viktigere
    }

    // Returnér KUN shareable felter (§10.2).
    res.json({
      schema_version: row.schemaVersion,
      signature_id: row.id,
      tenant_id: row.tenantId,
      fingerprint_hashes: row.fingerprintHashes ?? [],
      ip_prefixes: row.ipPrefixes ?? [],
      contact_hashes: row.contactHashes ?? [],
      behavior_bucket: row.behaviorBucket ?? {},
      metadata: {
        observation_count: row.observationCount ?? 0,
        fraud_hit_count: row.fraudHitCount ?? 0,
        precision: row.precision,
        first_observed_at: row.firstObservedAt?.toISOString(),
        last_observed_at: row.lastObservedAt?.toISOString(),
        status: row.status,
      },
      request_id: requestId,
    });
  }));

  // -- GET /api/admin/engine/onetime-key/:tenantId -------------------
  // Plukk opp en autogenerert engang-nøkkel innen 5 min etter første
  // oppstart. Kun superadmin. Etter pickup er nøkkelen umiddelbart
  // glemt fra minne-bufferen — én og kun én lesing.
  app.get("/api/admin/engine/onetime-key/:tenantId", requireAdmin, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = String(req.params.tenantId || "").slice(0, 64);
    const result = await consumeOneTimeKey(tenantId);
    if (result.status === "gone") {
      res.status(410).json({ error: { code: "gone", message: "Engang-nøkkelen er allerede vist eller utløpt. Roter for å generere en ny." } });
      return;
    }
    if (result.status === "missing") {
      res.status(404).json({ error: { code: "not_found", message: "Ingen ventende engang-nøkkel for denne tenanten." } });
      return;
    }
    res.json({ tenant_id: tenantId, api_key: result.key, note: "Lagre i Secrets umiddelbart — denne verdien vises kun én gang." });
  }));

  // ================================================================
  // Admin-UI for engine-tenants (Task #391). Alle endepunkter krever
  // admin-login og logger til `audit_logs`.
  // ================================================================

  // -- GET /api/admin/engine/tenants -----------------------------------
  // Liste over alle tenants med siste API-kall fra `signature_lookups`.
  app.get("/api/admin/engine/tenants", requireAdmin, asyncHandler(async (_req: Request, res: Response) => {
    const tenants = await db.select().from(tenantRegistry);
    // Bygg map over siste request per tenant fra signature_lookups.
    const lastSeenRows = await db.execute(sql`
      SELECT tenant_id, MAX(created_at) AS last_at, COUNT(*) AS total
      FROM signature_lookups
      GROUP BY tenant_id
    `);
    const lastSeen = new Map<string, { lastAt: string | null; total: number }>();
    for (const row of (lastSeenRows.rows ?? lastSeenRows) as Array<{ tenant_id: string; last_at: Date | string | null; total: number | string }>) {
      const lastAt = row.last_at instanceof Date ? row.last_at.toISOString() : (row.last_at ? String(row.last_at) : null);
      lastSeen.set(row.tenant_id, { lastAt, total: Number(row.total ?? 0) });
    }
    const pendingOneTime = await listPendingOneTimeKeyTenants();
    const out = tenants.map((t) => {
      const stats = lastSeen.get(t.id) ?? { lastAt: null, total: 0 };
      return {
        id: t.id,
        displayName: t.displayName,
        apiKeyHint: t.apiKeyHint ?? null,
        apiKeyHashPrefix: (t.apiKeyHash ?? "").slice(0, 8),
        scoringWeights: (t.scoringWeights ?? {}) as Record<string, number>,
        shareSignaturesIn: t.shareSignaturesIn ?? true,
        shareSignaturesOut: t.shareSignaturesOut ?? true,
        rateLimitPerMin: t.rateLimitPerMin ?? 120,
        retentionDays: t.retentionDays ?? 180,
        webhookUrl: t.webhookUrl ?? null,
        consentNotice: t.consentNotice ?? null,
        allowedOrigins: (t.allowedOrigins as string[] | null) ?? [],
        isActive: t.isActive ?? true,
        rotatedAt: t.rotatedAt ? t.rotatedAt.toISOString() : null,
        createdAt: t.createdAt ? t.createdAt.toISOString() : null,
        updatedAt: t.updatedAt ? t.updatedAt.toISOString() : null,
        lastRequestAt: stats.lastAt,
        totalRequests: stats.total,
        hasPendingOneTimeKey: pendingOneTime.has(t.id),
      };
    });
    res.json({ rows: out });
  }));

  // -- GET /api/admin/engine/tenants/:id/audit -----------------------
  // Siste audit-entries for tenant (rotasjoner + konfig-endringer).
  app.get("/api/admin/engine/tenants/:id/audit", requireAdmin, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = String(req.params.id || "").slice(0, 64);
    const rows = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.entityType, "engine_tenant"), eq(auditLogs.entityId, tenantId)))
      .orderBy(desc(auditLogs.createdAt))
      .limit(50);
    res.json({
      rows: rows.map((r) => ({
        id: r.id,
        adminUser: r.adminUser,
        action: r.action,
        details: r.details ?? null,
        createdAt: r.createdAt?.toISOString() ?? null,
      })),
    });
  }));

  // -- PATCH /api/admin/engine/tenants/:id ---------------------------
  // Oppdaterer name/active/allowed_origins/rate_limit_per_min/scoring_weights.
  // Logger diff til audit_logs og invaliderer tenant-cachen.
  app.patch("/api/admin/engine/tenants/:id", requireAdmin, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = String(req.params.id || "").slice(0, 64);
    if (tenantId === SHARED_TENANT_ID) {
      res.status(400).json({ error: { code: "shared_tenant", message: "Den delte signatur-tenanten kan ikke endres." } });
      return;
    }
    const [existing] = await db.select().from(tenantRegistry).where(eq(tenantRegistry.id, tenantId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: { code: "not_found", message: "Tenant finnes ikke." } });
      return;
    }
    const parsed = tenantPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "invalid_payload", message: "Ugyldig konfigurasjon.", issues: parsed.error.flatten() } });
      return;
    }
    const body = parsed.data;
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    if (body.displayName !== undefined && body.displayName !== existing.displayName) {
      before.displayName = existing.displayName; after.displayName = body.displayName;
      patch.displayName = body.displayName;
    }
    if (body.isActive !== undefined && body.isActive !== (existing.isActive ?? true)) {
      before.isActive = existing.isActive ?? true; after.isActive = body.isActive;
      patch.isActive = body.isActive;
    }
    if (body.rateLimitPerMin !== undefined && body.rateLimitPerMin !== (existing.rateLimitPerMin ?? 120)) {
      before.rateLimitPerMin = existing.rateLimitPerMin ?? 120; after.rateLimitPerMin = body.rateLimitPerMin;
      patch.rateLimitPerMin = body.rateLimitPerMin;
    }
    if (body.allowedOrigins !== undefined) {
      const cur = (existing.allowedOrigins as string[] | null) ?? [];
      const next = body.allowedOrigins;
      const same = cur.length === next.length && cur.every((o, i) => o === next[i]);
      if (!same) {
        before.allowedOrigins = cur; after.allowedOrigins = next;
        patch.allowedOrigins = next.length > 0 ? next : null;
      }
    }
    if (body.scoringWeights !== undefined) {
      const cur = (existing.scoringWeights ?? {}) as Record<string, number>;
      const next = body.scoringWeights;
      const sameKeys = Object.keys(cur).length === Object.keys(next).length
        && Object.keys(cur).every((k) => Math.abs((cur[k] ?? 0) - (next[k] ?? 0)) < 1e-9);
      if (!sameKeys) {
        before.scoringWeights = cur; after.scoringWeights = next;
        patch.scoringWeights = next;
      }
    }

    if (Object.keys(after).length === 0) {
      res.json({ ok: true, changed: false });
      return;
    }

    await db.update(tenantRegistry).set(patch).where(eq(tenantRegistry.id, tenantId));
    invalidateTenantCache(tenantId);
    await logAudit(req, "engine_tenant.update", "engine_tenant", tenantId, { before, after });
    res.json({ ok: true, changed: true, before, after });
  }));

  // -- POST /api/admin/engine/tenants/:id/rotate-key -----------------
  // Genererer ny hash + returnerer rå nøkkel én gang. Lagrer ikke
  // råverdien i DB; kun hash + hint persisteres.
  app.post("/api/admin/engine/tenants/:id/rotate-key", requireAdmin, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = String(req.params.id || "").slice(0, 64);
    if (tenantId === SHARED_TENANT_ID) {
      res.status(400).json({ error: { code: "shared_tenant", message: "Den delte signatur-tenanten har ikke API-tilgang." } });
      return;
    }
    const [existing] = await db.select().from(tenantRegistry).where(eq(tenantRegistry.id, tenantId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: { code: "not_found", message: "Tenant finnes ikke." } });
      return;
    }
    const oldHashPrefix = (existing.apiKeyHash ?? "").slice(0, 8);
    const gen = generateApiKey(tenantId);
    await db.update(tenantRegistry)
      .set({ apiKeyHash: gen.hash, apiKeyHint: gen.hint, rotatedAt: new Date(), updatedAt: new Date() })
      .where(eq(tenantRegistry.id, tenantId));
    invalidateTenantCache(tenantId);
    await markOneTimeKeyDelivered(tenantId);
    await logAudit(req, "engine_tenant.rotate_key", "engine_tenant", tenantId, {
      oldHashPrefix,
      newHashPrefix: gen.hash.slice(0, 8),
      newHint: gen.hint,
    });
    logger.warn("EngineAPI", `Roterte API-nøkkel for tenant '${tenantId}' via admin-UI`, { tenantId, hint: gen.hint });
    res.json({
      tenant_id: tenantId,
      api_key: gen.key,
      hint: gen.hint,
      hash_prefix: gen.hash.slice(0, 8),
      rotated_at: new Date().toISOString(),
      note: "Lagre i Secrets umiddelbart — denne verdien vises kun én gang.",
    });
  }));

  // -- POST /api/admin/engine/tenants/:id/issue-onetime-key ----------
  // Tving fram en engang-nøkkel uten å rotere hash (bruksområde: tenant
  // ble seedet uten ENV-key og admin trenger å hente nøkkelen). Hvis
  // tenanten har en aktiv hash som ikke matcher minne-bufferen, må vi
  // rotere — dette endepunktet roterer alltid for å garantere at en
  // gyldig nøkkel kan returneres.
  app.post("/api/admin/engine/tenants/:id/issue-onetime-key", requireAdmin, asyncHandler(async (req: Request, res: Response) => {
    const tenantId = String(req.params.id || "").slice(0, 64);
    if (tenantId === SHARED_TENANT_ID) {
      res.status(400).json({ error: { code: "shared_tenant", message: "Den delte signatur-tenanten har ikke API-tilgang." } });
      return;
    }
    const [existing] = await db.select().from(tenantRegistry).where(eq(tenantRegistry.id, tenantId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: { code: "not_found", message: "Tenant finnes ikke." } });
      return;
    }
    const gen = generateApiKey(tenantId);
    await db.update(tenantRegistry)
      .set({ apiKeyHash: gen.hash, apiKeyHint: gen.hint, rotatedAt: new Date(), updatedAt: new Date() })
      .where(eq(tenantRegistry.id, tenantId));
    invalidateTenantCache(tenantId);
    await markOneTimeKeyDelivered(tenantId);
    await logAudit(req, "engine_tenant.issue_onetime_key", "engine_tenant", tenantId, { hint: gen.hint });
    res.json({ tenant_id: tenantId, api_key: gen.key, hint: gen.hint, note: "Lagre i Secrets umiddelbart — denne verdien vises kun én gang." });
  }));

  // -- GET /v1/tenant/me --------------------------------------------
  // Onboarding-helper: returnerer tenantens kanoniske integrasjons-info
  // (samtykke-tekst, scoring-vekter, rate-limit, allowed-origins, SDK-
  // snippet) slik at Invoyo og andre tenants kan rendre korrekt
  // checkout-tekst og verifisere at nøkkel/origin er riktig konfigurert.
  app.get("/v1/tenant/me", engineAuth, (req: Request, res: Response) => {
    const tenant = req.engineTenant!;
    const baseUrl = process.env.PUBLIC_BASE_URL ?? `${req.protocol}://${req.header("host") ?? ""}`;
    res.json({
      schema_version: ENGINE_SCHEMA_VERSION,
      engine_version: ENGINE_VERSION,
      tenant_id: tenant.id,
      display_name: tenant.displayName,
      consent_notice: tenant.consentNotice ?? null,
      scoring_weights: tenant.scoringWeights ?? {},
      rate_limit_per_min: tenant.rateLimitPerMin ?? 120,
      retention_days: tenant.retentionDays ?? 180,
      allowed_origins: tenant.allowedOrigins ?? [],
      sdk_snippet: `<script async src="${baseUrl}/sdk/v1/behav.js" data-tenant-id="${tenant.id}" data-api-key="<KEY>"></script>`,
      request_id: req.engineRequestId,
    });
  });

  // -- GET /v1/health (no auth) — driftsmonitorering -----------------
  app.get("/v1/health", (_req: Request, res: Response) => {
    res.json({
      ok: true,
      engine_version: ENGINE_VERSION,
      schema_version: ENGINE_SCHEMA_VERSION,
    });
  });

  logger.info("EngineAPI", "Registered /v1/check, /v1/feedback, /v1/signature/:id, /v1/tenant/me, /v1/health");
}

// Idempotent tenant-seed (matrixCORE + Invoyo + shared). Eksisterende
// rader røres ikke; nye opprettes med ENV-nøkkel hvis satt, ellers
// auto-generert nøkkel som plukkes opp via /api/admin/engine/onetime-key.
async function ensureSeedTenants(): Promise<void> {
  await ensureTenant({
    id: "matrixcore",
    displayName: "MatrixCORE (intern)",
    envKeyName: "MATRIXCORE_ENGINE_API_KEY",
    consentNotice: "Vi sjekker mot vår fraud-motor for å beskytte deg og oss.",
  });
  // Invoyo: publishable-key-modell. Allowed-origins seedes med kjente
  // checkout-domener slik at browser-SDK virker fra dag én. Ekstra origins
  // (staging, dev) kan legges til via INVOYO_ALLOWED_ORIGINS som
  // komma-separert liste.
  const invoyoOrigins = parseOrigins(
    process.env.INVOYO_ALLOWED_ORIGINS,
    ["https://checkout.invoyo.no"],
  );
  await ensureTenant({
    id: "invoyo",
    displayName: "Invoyo Checkout",
    envKeyName: "INVOYO_ENGINE_API_KEY",
    consentNotice: "Invoyo og samarbeidspartnere sjekker mot en felles svindel-motor for å beskytte deg ved kjøp på faktura.",
    webhookUrl: process.env.INVOYO_ENGINE_WEBHOOK_URL ?? null,
    allowedOrigins: invoyoOrigins,
  });
  // 'shared'-tenanten brukes som eier av cross-tenant-signaturer. Den
  // har ikke API-tilgang (api_key_hash settes til en umulig verdi).
  await ensureSharedTenant();
}

function parseOrigins(envValue: string | undefined, fallback: string[] | null): string[] | null {
  if (envValue === undefined || envValue === null) return fallback;
  const trimmed = envValue.trim();
  if (trimmed === "") return null;
  const parts = trimmed.split(",").map((s) => s.trim()).filter((s) => s.length > 0);
  return parts.length > 0 ? parts : fallback;
}

async function ensureTenant(args: {
  id: string;
  displayName: string;
  envKeyName: string;
  consentNotice: string;
  webhookUrl?: string | null;
  allowedOrigins?: string[] | null;
}): Promise<void> {
  const [existing] = await db.select().from(tenantRegistry).where(eq(tenantRegistry.id, args.id)).limit(1);
  if (existing) {
    // Oppdater webhook + allowed_origins hvis ENV ble endret. Vi vil at en
    // re-deploy med nye ENV-verdier skal speile seg i tenant-raden uten at
    // operatør må kjøre SQL manuelt.
    const patch: Record<string, unknown> = {};
    if (args.webhookUrl && existing.webhookUrl !== args.webhookUrl) {
      patch.webhookUrl = args.webhookUrl;
    }
    const desiredOrigins = args.allowedOrigins ?? null;
    const currentOrigins = (existing.allowedOrigins as string[] | null) ?? null;
    const sameOrigins =
      (desiredOrigins === null && currentOrigins === null) ||
      (Array.isArray(desiredOrigins) && Array.isArray(currentOrigins) &&
        desiredOrigins.length === currentOrigins.length &&
        desiredOrigins.every((o, i) => o === currentOrigins[i]));
    if (!sameOrigins) {
      patch.allowedOrigins = desiredOrigins;
    }
    if (Object.keys(patch).length > 0) {
      patch.updatedAt = new Date();
      await db.update(tenantRegistry).set(patch).where(eq(tenantRegistry.id, args.id));
    }
    return;
  }

  const envKey = process.env[args.envKeyName];
  let key: string;
  let hash: string;
  let hint: string;
  if (envKey && envKey.startsWith("pk_")) {
    key = envKey;
    hash = hashApiKey(envKey);
    hint = envKey.slice(-4);
  } else {
    const gen = generateApiKey(args.id);
    key = gen.key;
    hash = gen.hash;
    hint = gen.hint;
    // Råverdien skrives aldri til loggen — kun et hint. Superadmin kan
    // hente nøkkelen én gang via /api/admin/engine/onetime-key/:tenantId.
    logger.warn(
      "EngineAPI",
      `Genererte engang-nøkkel for tenant '${args.id}'. Sett ${args.envKeyName} i Secrets for å rotere.`,
      { tenantId: args.id, hint }
    );
    await rememberOneTimeKey(args.id, key);
  }

  await db.insert(tenantRegistry).values({
    id: args.id,
    displayName: args.displayName,
    apiKeyHash: hash,
    apiKeyHint: hint,
    scoringWeights: { rule: 0.40, supervised: 0.35, anomaly: 0.10, signature: 0.15 },
    shareSignaturesIn: true,
    shareSignaturesOut: true,
    rateLimitPerMin: 120,
    retentionDays: 180,
    webhookUrl: args.webhookUrl ?? null,
    consentNotice: args.consentNotice,
    allowedOrigins: args.allowedOrigins ?? null,
    isActive: true,
  });
  logger.info("EngineAPI", `Onboardet tenant '${args.id}' (${args.displayName})`);
}

async function ensureSharedTenant(): Promise<void> {
  const [existing] = await db.select().from(tenantRegistry).where(eq(tenantRegistry.id, SHARED_TENANT_ID)).limit(1);
  if (existing) return;
  await db.insert(tenantRegistry).values({
    id: SHARED_TENANT_ID,
    displayName: "Shared cross-tenant signature ledger",
    // Umulig nøkkel — `shared` skal ikke kunne kalle engine-API direkte.
    apiKeyHash: "0000000000000000000000000000000000000000000000000000000000000000",
    apiKeyHint: "----",
    scoringWeights: {},
    shareSignaturesIn: false,
    shareSignaturesOut: false,
    rateLimitPerMin: 0,
    retentionDays: 365,
    isActive: false,
    consentNotice: null,
  });
  logger.info("EngineAPI", "Seeded 'shared' cross-tenant signature ledger.");
}
