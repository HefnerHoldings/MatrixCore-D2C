// Task #2297 + #2377 — Kreditt-tjeneste for B2B-bedriftskontoer.
//
// `runCreditCheck()` slår opp aktiv provider for tenant via registry,
// gjenbruker siste cached resultat hvis ikke utløpt, kaller ekte
// provider-API (Bisnode m.fl.) ellers, persisterer resultat med
// `expires_at`-stempel og audit-logg, og returnerer normalisert
// `CreditCheckResult`.
//
// `evaluateCreditForOrder()` bruker siste lagrede provider-score (når
// den finnes) som en harmaonisert risk-band, men setter `creditLimitOre`
// fortsatt fra `business_accounts` (eksplisitt admin-overstyring vinner
// alltid over provider-anbefaling).

import { and, desc, eq, gt, isNotNull, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  auditLogs,
  businessAccounts,
  creditChecks,
  type CreditCheckProvider,
  type CreditRiskBand,
  type CreditCheck,
} from "@shared/schema";
import { logger } from "../../logger";
import {
  resolveProvider,
  type CreditProvider,
  type PaymentHistory,
} from "./credit-providers";

export interface CreditCheckResult {
  ok: boolean;
  score: number | null;
  recommendedLimitOre: number | null;
  riskBand: CreditRiskBand;
  paymentHistory: PaymentHistory;
  provider: CreditCheckProvider;
  status: "ok" | "high_risk" | "no_data" | "not_configured" | "error";
  errorMessage?: string;
  raw: unknown;
  fromCache: boolean;
  checkedAt: string;
  expiresAt: string | null;
  cacheSource: "live" | "cache";
  providerSource: "tenant_config" | "env_default" | "stub_fallback";
}

interface RunInput {
  businessAccountId: string;
  customerId?: string | null;
  forceProvider?: CreditCheckProvider | null;
  forceRefresh?: boolean;
  requestedByUserId?: string | null;
  ipAddress?: string | null;
}

function toResult(row: CreditCheck, fromCache: boolean, providerSource: CreditCheckResult["providerSource"]): CreditCheckResult {
  return {
    ok: row.status === "ok",
    score: row.score ?? null,
    recommendedLimitOre: row.recommendedLimitOre ?? null,
    riskBand: ((row.riskBand as CreditRiskBand | null) ?? "unknown"),
    paymentHistory: ((row.paymentHistory as PaymentHistory | null) ?? { source: row.provider }) as PaymentHistory,
    provider: row.provider as CreditCheckProvider,
    status: row.status as CreditCheckResult["status"],
    errorMessage: row.errorMessage ?? undefined,
    raw: row.rawResponse ?? {},
    fromCache,
    checkedAt: row.checkedAt.toISOString(),
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    cacheSource: fromCache ? "cache" : "live",
    providerSource,
  };
}

async function findFreshCache(
  businessAccountId: string,
  provider: CreditCheckProvider,
): Promise<CreditCheck | null> {
  const now = new Date();
  const [row] = await db.select().from(creditChecks)
    .where(and(
      eq(creditChecks.businessAccountId, businessAccountId),
      eq(creditChecks.provider, provider),
      isNotNull(creditChecks.expiresAt),
      gt(creditChecks.expiresAt, now),
    ))
    .orderBy(desc(creditChecks.checkedAt))
    .limit(1);
  return row ?? null;
}

async function writeAudit(input: {
  tenantId: string;
  userId: string | null;
  ipAddress: string | null;
  businessAccountId: string;
  provider: CreditCheckProvider;
  status: CreditCheckResult["status"];
  fromCache: boolean;
  score: number | null;
  riskBand: CreditRiskBand;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      adminUser: input.userId ?? "system:b2b-credit",
      action: "b2b_credit_check",
      entityType: "business_account",
      entityId: input.businessAccountId,
      details: {
        tenantId: input.tenantId,
        provider: input.provider,
        status: input.status,
        score: input.score,
        riskBand: input.riskBand,
        fromCache: input.fromCache,
      },
      ipAddress: input.ipAddress ?? null,
    });
  } catch (err) {
    logger.warn("[B2B/credit] audit write failed", { err: (err as Error).message });
  }
}

export async function runCreditCheck(input: RunInput): Promise<CreditCheckResult> {
  const [account] = await db.select().from(businessAccounts)
    .where(eq(businessAccounts.id, input.businessAccountId))
    .limit(1);
  if (!account) {
    throw new Error(`business_account ${input.businessAccountId} not found`);
  }
  const tenantId = account.tenantId;

  const resolved = await resolveProvider(tenantId, input.forceProvider ?? null);
  const provider: CreditProvider = resolved.provider;

  // Cache-lookup (med mindre forceRefresh).
  if (!input.forceRefresh) {
    const cached = await findFreshCache(input.businessAccountId, provider.key);
    if (cached) {
      const result = toResult(cached, true, resolved.source);
      await writeAudit({
        tenantId,
        userId: input.requestedByUserId ?? null,
        ipAddress: input.ipAddress ?? null,
        businessAccountId: input.businessAccountId,
        provider: provider.key,
        status: result.status,
        fromCache: true,
        score: result.score,
        riskBand: result.riskBand,
      });
      return result;
    }
  }

  // Kall ekte provider.
  let providerResult;
  try {
    providerResult = await provider.check({
      tenantId,
      businessAccountId: input.businessAccountId,
      orgNumber: account.orgNumber ?? null,
      countryCode: account.countryCode ?? null,
      credentials: resolved.credentials,
    });
  } catch (err) {
    providerResult = {
      provider: provider.key,
      score: null,
      recommendedLimitOre: null,
      riskBand: "unknown" as CreditRiskBand,
      paymentHistory: { source: provider.key } as PaymentHistory,
      status: "error" as const,
      errorMessage: (err as Error).message,
      raw: {},
    };
  }

  // ttl: bruk provider-default unntatt for not_configured/error → 5 min så
  // vi ikke caches "har ingen credentials" i 30 dager.
  const baseTtlSec =
    providerResult.status === "not_configured" || providerResult.status === "error"
      ? 60 * 5
      : resolved.cacheTtlSeconds;
  const expiresAt = new Date(Date.now() + baseTtlSec * 1000);

  const [row] = await db.insert(creditChecks).values({
    tenantId,
    businessAccountId: input.businessAccountId,
    customerId: input.customerId ?? null,
    provider: providerResult.provider,
    score: providerResult.score,
    recommendedLimitOre: providerResult.recommendedLimitOre,
    riskBand: providerResult.riskBand,
    paymentHistory: (providerResult.paymentHistory ?? {}) as Record<string, unknown>,
    rawResponse: (providerResult.raw ?? {}) as Record<string, unknown>,
    status: providerResult.status,
    errorMessage: providerResult.errorMessage ?? null,
    requestedByUserId: input.requestedByUserId ?? null,
    expiresAt,
  }).returning();

  const result = toResult(row, false, resolved.source);
  await writeAudit({
    tenantId,
    userId: input.requestedByUserId ?? null,
    ipAddress: input.ipAddress ?? null,
    businessAccountId: input.businessAccountId,
    provider: provider.key,
    status: result.status,
    fromCache: false,
    score: result.score,
    riskBand: result.riskBand,
  });
  return result;
}

export async function listCreditChecks(
  businessAccountId: string,
  tenantId: string,
  limit = 25,
): Promise<CreditCheck[]> {
  return db.select().from(creditChecks)
    .where(and(
      eq(creditChecks.businessAccountId, businessAccountId),
      // tenant_id på rader er ikke garantert utfylt på legacy — godta NULL også.
      sql`(${creditChecks.tenantId} IS NULL OR ${creditChecks.tenantId} = ${tenantId})`,
    ))
    .orderBy(desc(creditChecks.checkedAt))
    .limit(limit);
}

export async function getLatestCreditCheck(
  businessAccountId: string,
): Promise<CreditCheck | null> {
  const [row] = await db.select().from(creditChecks)
    .where(eq(creditChecks.businessAccountId, businessAccountId))
    .orderBy(desc(creditChecks.checkedAt))
    .limit(1);
  return row ?? null;
}

/**
 * Best-effort outstanding-balance for en bedriftskonto.
 * Slår opp orders som ikke har payment_status='paid' og summerer.
 * Trygg å kjøre selv om ordres-tabellen ikke har b2b-koblingen
 * persistert — vi joiner via `business_accounts.id` i `orders.metadata`.
 */
export async function getOutstandingBalanceOre(businessAccountId: string): Promise<number> {
  const result = await db.execute<{ sum_ore: number | string | null }>(sql`
    SELECT COALESCE(SUM(order_value), 0)::bigint AS sum_ore
      FROM orders
     WHERE (metadata->>'business_account_id') = ${businessAccountId}
       AND COALESCE(payment_status, 'pending') NOT IN ('paid', 'refunded', 'cancelled')
  `);
  const sum = result.rows?.[0]?.sum_ore ?? 0;
  return Number(sum) || 0;
}

export interface CreditDecision {
  allowed: boolean;
  reason?: "blocked_overdraft" | "blocked_account_status" | "blocked_high_risk" | "ok";
  outstandingOre: number;
  limitOre: number;
  remainingOre: number;
  riskBand: CreditRiskBand;
  lastCheckedAt: string | null;
  provider: CreditCheckProvider | null;
}

export async function evaluateCreditForOrder(input: {
  businessAccountId: string;
  amountOre: number;
}): Promise<CreditDecision> {
  const [account] = await db.select().from(businessAccounts)
    .where(eq(businessAccounts.id, input.businessAccountId))
    .limit(1);
  if (!account || account.status !== "active") {
    return {
      allowed: false,
      reason: "blocked_account_status",
      outstandingOre: 0,
      limitOre: account?.creditLimitOre ?? 0,
      remainingOre: 0,
      riskBand: "unknown",
      lastCheckedAt: null,
      provider: null,
    };
  }
  const latest = await getLatestCreditCheck(input.businessAccountId);
  const riskBand = ((latest?.riskBand as CreditRiskBand | null) ?? "unknown");
  const outstanding = await getOutstandingBalanceOre(input.businessAccountId);
  const remaining = account.creditLimitOre - outstanding;

  // Rød risk-band blokkerer uavhengig av kredittgrense — admin kan
  // overstyre ved å sette `status` til noe annet enn `active` eller
  // gjøre en ny manuell sjekk som flytter accountet vekk fra rød.
  if (riskBand === "red" && latest?.status === "high_risk") {
    return {
      allowed: false,
      reason: "blocked_high_risk",
      outstandingOre: outstanding,
      limitOre: account.creditLimitOre,
      remainingOre: Math.max(0, remaining),
      riskBand,
      lastCheckedAt: latest?.checkedAt.toISOString() ?? null,
      provider: (latest?.provider as CreditCheckProvider | null) ?? null,
    };
  }

  // Provider-anbefaling kan stramme inn (men aldri utvide) admin-grensen.
  // Hvis Bisnode anbefaler 50 000 og admin har satt 200 000, bruker vi
  // 50 000 som effektiv grense. Admin må eksplisitt overstyre i UI hvis
  // de vil ignorere anbefalingen.
  const recommended = latest?.recommendedLimitOre ?? null;
  const effectiveLimit = recommended != null && recommended < account.creditLimitOre
    ? recommended
    : account.creditLimitOre;
  const effectiveRemaining = effectiveLimit - outstanding;
  const allowed = effectiveRemaining >= input.amountOre;
  return {
    allowed,
    reason: allowed ? "ok" : "blocked_overdraft",
    outstandingOre: outstanding,
    limitOre: effectiveLimit,
    remainingOre: Math.max(0, effectiveRemaining),
    riskBand,
    lastCheckedAt: latest?.checkedAt.toISOString() ?? null,
    provider: (latest?.provider as CreditCheckProvider | null) ?? null,
  };
}
