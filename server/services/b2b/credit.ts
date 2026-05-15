// Task #2297 — Kreditt-tjeneste for B2B-bedriftskontoer.
//
// `runCreditCheck()` er pluggbar — default-provider er `stub` som scorer
// basert på org-nummer-format. Bisnode/Experian/Lindorff er stubbet
// (returnerer `not_configured` dersom env mangler) og kan implementeres
// uten å endre kalleren. Resultatet logges i `credit_checks`.
//
// `getOutstandingBalanceOre()` summerer ubetalte fakturaer for en
// bedriftskonto (best-effort: trekker fra orders.totalAmount der
// status='pending'/'invoice' og betaling ikke er registrert). Brukes av
// auto-blokk-logikken i checkout-pipelinen.

import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  businessAccounts,
  creditChecks,
  type CreditCheckProvider,
} from "@shared/schema";
import { logger } from "../../logger";

export interface CreditCheckResult {
  ok: boolean;
  score: number | null;
  recommendedLimitOre: number | null;
  provider: CreditCheckProvider;
  status: "ok" | "high_risk" | "no_data" | "not_configured" | "error";
  errorMessage?: string;
  raw: unknown;
}

function chooseProvider(): CreditCheckProvider {
  if (process.env.BISNODE_API_KEY) return "bisnode";
  if (process.env.EXPERIAN_API_KEY) return "experian";
  if (process.env.LINDORFF_API_KEY) return "lindorff";
  return "stub";
}

async function stubCheck(orgNumber: string | null): Promise<CreditCheckResult> {
  // Deterministisk pseudo-score basert på org-nr — kun for dev/test.
  if (!orgNumber || !/^\d{9}$/.test(orgNumber)) {
    return {
      ok: false,
      score: null,
      recommendedLimitOre: null,
      provider: "stub",
      status: "no_data",
      raw: { reason: "invalid_or_missing_org_number" },
    };
  }
  const seed = Number(orgNumber.slice(-3));
  const score = 40 + (seed % 60); // 40–99
  const recommendedLimitOre = score >= 70 ? score * 1000 * 100 : 0;
  return {
    ok: score >= 50,
    score,
    recommendedLimitOre,
    provider: "stub",
    status: score >= 50 ? "ok" : "high_risk",
    raw: { stub: true, seed },
  };
}

export async function runCreditCheck(input: {
  businessAccountId: string;
  customerId?: string | null;
  forceProvider?: CreditCheckProvider;
}): Promise<CreditCheckResult> {
  const [account] = await db
    .select()
    .from(businessAccounts)
    .where(eq(businessAccounts.id, input.businessAccountId))
    .limit(1);
  if (!account) {
    throw new Error(`business_account ${input.businessAccountId} not found`);
  }
  const provider = input.forceProvider ?? chooseProvider();
  let result: CreditCheckResult;
  try {
    if (provider === "stub") {
      result = await stubCheck(account.orgNumber);
    } else {
      // Provider-integrasjoner er stubbet — kommende task implementerer
      // faktiske API-kall. For nå: marker som not_configured.
      result = {
        ok: false,
        score: null,
        recommendedLimitOre: null,
        provider,
        status: "not_configured",
        errorMessage: `Provider ${provider} er ikke ferdig integrert`,
        raw: {},
      };
    }
  } catch (err) {
    logger.error("[B2B/credit] check failed", { err: (err as Error).message });
    result = {
      ok: false,
      score: null,
      recommendedLimitOre: null,
      provider,
      status: "error",
      errorMessage: (err as Error).message,
      raw: {},
    };
  }

  await db.insert(creditChecks).values({
    businessAccountId: input.businessAccountId,
    customerId: input.customerId ?? null,
    provider: result.provider,
    score: result.score,
    recommendedLimitOre: result.recommendedLimitOre,
    rawResponse: (result.raw ?? {}) as Record<string, unknown>,
    status: result.status,
    errorMessage: result.errorMessage ?? null,
  });
  return result;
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
  reason?: "blocked_overdraft" | "blocked_account_status" | "ok";
  outstandingOre: number;
  limitOre: number;
  remainingOre: number;
}

export async function evaluateCreditForOrder(input: {
  businessAccountId: string;
  amountOre: number;
}): Promise<CreditDecision> {
  const [account] = await db
    .select()
    .from(businessAccounts)
    .where(eq(businessAccounts.id, input.businessAccountId))
    .limit(1);
  if (!account || account.status !== "active") {
    return {
      allowed: false,
      reason: "blocked_account_status",
      outstandingOre: 0,
      limitOre: account?.creditLimitOre ?? 0,
      remainingOre: 0,
    };
  }
  const outstanding = await getOutstandingBalanceOre(input.businessAccountId);
  const remaining = account.creditLimitOre - outstanding;
  const allowed = remaining >= input.amountOre;
  return {
    allowed,
    reason: allowed ? "ok" : "blocked_overdraft",
    outstandingOre: outstanding,
    limitOre: account.creditLimitOre,
    remainingOre: Math.max(0, remaining),
  };
}
