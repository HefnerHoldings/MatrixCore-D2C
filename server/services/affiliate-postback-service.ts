// Task #2117 — Postback-service for affiliate-konverteringer.
//
// Tar imot en server-til-server postback fra en affiliate, validerer
// HMAC-SHA256-signaturen mot partnerens lagrede `postbackSecret`, og
// oppretter en kommisjons-rad som er idempotent på (partnerId,
// externalConversionId).
//
// Etter opprettelse kjører en lett fraud-score:
//   1. Ingen visnings-/klikk-fotavtrykk fra IP-en (ingen `sessions` eller
//      `funnel_events` med samme IP siste 24t).
//   2. IP matcher partnerens egen kjente `selfIp` (egen-konvertering).
//   3. Partneren har en mistenkelig høy konverterings-rate i dag
//      (>20 % postback-konverteringer mot 0 view-events).
//
// Score > terskel ⇒ status="flagged", reviewState="pending_review" så
// admin må godkjenne før kommisjonen kan inkluderes i utbetaling.

import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "../db";
import {
  affiliateCommissions,
  affiliatePartnerConfigs,
  partners,
  sessions,
  type AffiliateCommission,
} from "@shared/schema";
import { ensurePartnerConfig, DEFAULT_COMMISSION_RATE_BPS } from "./affiliate-commission-service";
import { logger } from "../logger";
import { logAuditSystem } from "../audit";

export const FRAUD_FLAG_THRESHOLD = 50;

export interface PostbackInput {
  partnerId: string;
  externalId: string;
  baseAmountOre: number;
  orderId?: string | null;
  utmSource?: string | null;
  occurredAt?: Date;
  ip?: string | null;
}

export interface PostbackResult {
  ok: true;
  commissionId: string;
  status: string;
  reviewState: string;
  fraudScore: number;
  fraudFlags: string[];
  duplicate?: boolean;
}

export class PostbackError extends Error {
  constructor(public statusCode: number, public code: string, message: string) {
    super(message);
  }
}

function timingSafeEqualHex(a: string, b: string): boolean {
  try {
    const ba = Buffer.from(a, "hex");
    const bb = Buffer.from(b, "hex");
    if (ba.length !== bb.length || ba.length === 0) return false;
    return timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}

// Verifiser HMAC-SHA256 over `<timestamp>.<rawBody>` for å hindre replay
// (timestamp må være innen +/- 5 minutter). Header-format:
//   X-Postback-Signature: t=1700000000,v1=<hex>
export function verifyPostbackSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  secret: string,
  nowMs: number = Date.now(),
): { ok: true } | { ok: false; reason: string } {
  if (!signatureHeader) return { ok: false, reason: "missing_signature" };
  const parts = Object.fromEntries(
    signatureHeader.split(",").map((p) => {
      const [k, v] = p.split("=");
      return [k?.trim() ?? "", v?.trim() ?? ""];
    }),
  );
  const t = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(t) || !v1) return { ok: false, reason: "malformed_signature" };
  if (Math.abs(nowMs - t * 1000) > 5 * 60_000) return { ok: false, reason: "stale_signature" };
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  return timingSafeEqualHex(expected, v1) ? { ok: true } : { ok: false, reason: "bad_signature" };
}

function periodKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

interface FraudEvalArgs {
  partnerId: string;
  ip: string | null;
  selfIp: string | null;
}

// Lett fraud-score på 0-100. Hver flagg legger til en vekt; status
// flagges når sum > FRAUD_FLAG_THRESHOLD.
export async function evaluateFraud(args: FraudEvalArgs): Promise<{ score: number; flags: string[] }> {
  const flags: string[] = [];
  let score = 0;

  // 1. Egen-IP — partner forsøker å konvertere på egen lenke.
  if (args.ip && args.selfIp && args.ip === args.selfIp) {
    flags.push("self_ip_match");
    score += 60;
  }

  // 2. Ingen visnings-/klikk-fotavtrykk fra IP-en siste 24t.
  if (args.ip) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const rows = await db.execute(sql`
      SELECT 1 FROM sessions
      WHERE ip_address = ${args.ip} AND first_seen >= ${since}
      LIMIT 1
    `);
    const list = ((rows as { rows?: unknown[] }).rows ?? rows as unknown as unknown[]) as unknown[];
    if (list.length === 0) {
      flags.push("no_view_footprint");
      score += 30;
    }
  } else {
    flags.push("no_ip");
    score += 10;
  }

  // 3. Partner-konverterings-rate i dag: >5 postback-konverteringer mot
  //    0 view-events i `sessions` for partnerens utm-kilder = mistenkelig.
  try {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [convRow] = (await db.execute(sql`
      SELECT COUNT(*)::int AS n FROM affiliate_commissions
      WHERE partner_id = ${args.partnerId}
        AND source = 'postback'
        AND created_at >= ${since}
    `).then((r) => ((r as { rows?: unknown[] }).rows ?? r as unknown as unknown[]) as Array<{ n: number }>));
    const conversions = Number(convRow?.n ?? 0);
    if (conversions >= 5) {
      const [partner] = await db
        .select({ utmSources: partners.utmSources })
        .from(partners)
        .where(eq(partners.id, args.partnerId))
        .limit(1);
      const utmSources = partner?.utmSources ?? [];
      if (utmSources.length > 0) {
        const sessionRows = await db
          .select({ n: sql<number>`count(*)::int` })
          .from(sessions)
          .where(and(
            gte(sessions.firstSeen, since),
            sql`${sessions.utmSource} = ANY(${utmSources})`,
          ));
        const viewCount = Number(sessionRows[0]?.n ?? 0);
        if (viewCount === 0 || conversions / Math.max(1, viewCount) > 0.2) {
          flags.push("high_conv_rate");
          score += 40;
        }
      }
    }
  } catch (err) {
    logger.warn("AffiliatePostback", "high_conv_rate check feilet", { err: String(err) });
  }

  return { score: Math.min(100, score), flags };
}

export async function processPostback(input: PostbackInput): Promise<PostbackResult> {
  if (!input.partnerId) throw new PostbackError(400, "missing_partner", "partnerId mangler");
  if (!input.externalId) throw new PostbackError(400, "missing_external_id", "externalId mangler");
  if (!Number.isFinite(input.baseAmountOre) || input.baseAmountOre <= 0) {
    throw new PostbackError(400, "invalid_amount", "baseAmountOre må være positivt heltall (øre)");
  }

  // Idempotens-sjekk på (partnerId, externalConversionId).
  const dup = await db
    .select({ id: affiliateCommissions.id, status: affiliateCommissions.status, reviewState: affiliateCommissions.reviewState, fraudScore: affiliateCommissions.fraudScore, fraudFlags: affiliateCommissions.fraudFlags })
    .from(affiliateCommissions)
    .where(and(
      eq(affiliateCommissions.partnerId, input.partnerId),
      eq(affiliateCommissions.externalConversionId, input.externalId),
    ))
    .limit(1);
  if (dup[0]) {
    return {
      ok: true,
      commissionId: dup[0].id,
      status: dup[0].status,
      reviewState: dup[0].reviewState,
      fraudScore: dup[0].fraudScore,
      fraudFlags: (dup[0].fraudFlags ?? []) as string[],
      duplicate: true,
    };
  }

  const config = await ensurePartnerConfig(input.partnerId);
  const rateBps = config.commissionRateBps ?? DEFAULT_COMMISSION_RATE_BPS;
  const commissionAmountOre = Math.round((input.baseAmountOre * rateBps) / 10000);
  const occurredAt = input.occurredAt ?? new Date();
  const period = periodKey(occurredAt);

  const fraud = await evaluateFraud({
    partnerId: input.partnerId,
    ip: input.ip ?? null,
    selfIp: config.selfIp ?? null,
  });
  const flagged = fraud.score >= FRAUD_FLAG_THRESHOLD;

  // Oppdiktet "syntetisk" orderId hvis postback ikke har noen — vi har en
  // NOT NULL-constraint på orderId fra opprinnelig design.
  const orderId = input.orderId && input.orderId.length > 0
    ? input.orderId
    : `postback:${input.externalId}`;

  let row: AffiliateCommission;
  try {
    [row] = await db
      .insert(affiliateCommissions)
      .values({
        partnerId: input.partnerId,
        orderId,
        baseAmountOre: input.baseAmountOre,
        commissionRateBps: rateBps,
        commissionAmountOre,
        status: flagged ? "flagged" : "pending",
        periodYearMonth: period,
        utmSource: input.utmSource ?? null,
        source: "postback",
        externalConversionId: input.externalId,
        clickIp: input.ip ?? null,
        fraudScore: fraud.score,
        fraudFlags: fraud.flags,
        reviewState: flagged ? "pending_review" : "auto_approved",
      })
      .returning();
  } catch (err) {
    // Race-condition på unique-indeksen — gjør ny lookup.
    const retry = await db
      .select()
      .from(affiliateCommissions)
      .where(and(
        eq(affiliateCommissions.partnerId, input.partnerId),
        eq(affiliateCommissions.externalConversionId, input.externalId),
      ))
      .limit(1);
    if (retry[0]) {
      return {
        ok: true,
        commissionId: retry[0].id,
        status: retry[0].status,
        reviewState: retry[0].reviewState,
        fraudScore: retry[0].fraudScore,
        fraudFlags: (retry[0].fraudFlags ?? []) as string[],
        duplicate: true,
      };
    }
    throw err;
  }

  await logAuditSystem({
    actor: `partner:${input.partnerId}`,
    action: "affiliate.postback.received",
    entityType: "affiliate_commission",
    entityId: row.id,
    details: {
      externalId: input.externalId,
      baseAmountOre: input.baseAmountOre,
      commissionAmountOre,
      status: row.status,
      reviewState: row.reviewState,
      fraudScore: fraud.score,
      fraudFlags: fraud.flags,
      ip: input.ip ?? null,
      utmSource: input.utmSource ?? null,
    },
    ipAddress: input.ip ?? null,
  });

  return {
    ok: true,
    commissionId: row.id,
    status: row.status,
    reviewState: row.reviewState,
    fraudScore: fraud.score,
    fraudFlags: fraud.flags,
  };
}
