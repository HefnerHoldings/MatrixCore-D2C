// Task #225 — CreditPolicyService.
//
// Vurderer kreditt-blokk når kunde velger faktura. Bruker live tall fra
// reskontroen (`server/services/credit-ledger.ts`) og merger policies
// (segment > market > global). Logger alltid snapshot til
// `credit_check_log` for klage-bevis.
import { db } from "../db";
import { eq, and, or, isNull } from "drizzle-orm";
import {
  creditPolicies,
  creditCheckLog,
  type CreditPolicy,
  type CreditStatus,
} from "@shared/schema/checkout";
import { customers } from "@shared/schema/orders";
import { getInvoiceSummary, type InvoiceSummary } from "./credit-ledger";
import { logger } from "../logger";

export interface CreditEvalInput {
  customerId: string | null | undefined;
  frontId: string | null | undefined;
  marketCode: string | null | undefined;
  orderId?: string | null;
  orderAmount: number; // i øre
  segmentKey?: string | null;
}

export interface CreditEvalResult {
  decision: "allowed" | "blocked" | "fallback";
  blockReason: string | null;
  policyId: string | null;
  fallbackProviders: string[];
  snapshot: {
    requestedAmount: number;
    summary: InvoiceSummary;
    customerStatus: CreditStatus | null;
  };
}

const ALLOWED: Pick<CreditEvalResult, "decision" | "blockReason" | "fallbackProviders"> = {
  decision: "allowed",
  blockReason: null,
  fallbackProviders: [],
};

function pickMostSpecificPolicy(policies: CreditPolicy[], marketCode?: string | null, segmentKey?: string | null): CreditPolicy | null {
  // segment > market > global
  if (segmentKey) {
    const seg = policies.find((p) => p.appliesTo === "segment" && p.segmentKey === segmentKey);
    if (seg) return seg;
  }
  if (marketCode) {
    const mar = policies.find((p) => p.appliesTo === "market" && p.marketCode === marketCode);
    if (mar) return mar;
  }
  return policies.find((p) => p.appliesTo === "global") ?? null;
}

export async function evaluateCredit(input: CreditEvalInput): Promise<CreditEvalResult> {
  // 1) Whitelist/blacklist på kunden — hard override.
  let customerStatus: CreditStatus | null = null;
  if (input.customerId) {
    const rows = await db
      .select({ creditStatus: customers.creditStatus })
      .from(customers)
      .where(eq(customers.id, input.customerId))
      .limit(1);
    customerStatus = (rows[0]?.creditStatus ?? null) as CreditStatus | null;
  }

  if (customerStatus === "whitelisted") {
    const result: CreditEvalResult = {
      ...ALLOWED,
      policyId: null,
      snapshot: {
        requestedAmount: input.orderAmount,
        summary: { outstandingAmount: 0, outstandingCount: 0, overdueCount: 0, hasInkassoHistory: false },
        customerStatus,
      },
    };
    await persistLog(input, result);
    return result;
  }

  if (customerStatus === "blacklisted") {
    const result: CreditEvalResult = {
      decision: "blocked",
      blockReason: "customer_blacklisted",
      policyId: null,
      fallbackProviders: [],
      snapshot: {
        requestedAmount: input.orderAmount,
        summary: { outstandingAmount: 0, outstandingCount: 0, overdueCount: 0, hasInkassoHistory: true },
        customerStatus,
      },
    };
    await persistLog(input, result);
    return result;
  }

  // 2) Hent policies — alle aktive.
  const all = await db
    .select()
    .from(creditPolicies)
    .where(eq(creditPolicies.isActive, true));

  const policy = pickMostSpecificPolicy(all, input.marketCode, input.segmentKey);

  // Ingen policies konfigurert → tillat. Trygg-fallback.
  if (!policy) {
    const result: CreditEvalResult = {
      ...ALLOWED,
      policyId: null,
      snapshot: {
        requestedAmount: input.orderAmount,
        summary: await getInvoiceSummary(input.customerId),
        customerStatus,
      },
    };
    await persistLog(input, result);
    return result;
  }

  // 3) Live tall.
  const summary = await getInvoiceSummary(input.customerId);

  // 4) Sjekk regler i rekkefølge — første hit blokkerer.
  const maxSingle = policy.maxSinglePurchase ?? 0;
  const maxOutstandingCount = policy.maxOutstandingCount ?? 0;
  const maxOutstandingAmount = policy.maxOutstandingAmount ?? 0;
  const maxOverdueCount = policy.maxOverdueCount ?? 0;
  const checks: Array<[string, boolean]> = [
    ["single_purchase_too_high", maxSingle > 0 && input.orderAmount > maxSingle],
    ["max_outstanding_count", maxOutstandingCount > 0 && summary.outstandingCount >= maxOutstandingCount],
    ["max_outstanding_amount", maxOutstandingAmount > 0 && summary.outstandingAmount + input.orderAmount > maxOutstandingAmount],
    ["max_overdue_count", maxOverdueCount > 0 && summary.overdueCount >= maxOverdueCount],
    ["historic_inkasso", Boolean(policy.historicInkassoBlock) && summary.hasInkassoHistory],
  ];
  const failed = checks.find(([, hit]) => hit);

  if (!failed) {
    const result: CreditEvalResult = {
      ...ALLOWED,
      policyId: policy.id,
      snapshot: { requestedAmount: input.orderAmount, summary, customerStatus },
    };
    await persistLog(input, result);
    return result;
  }

  // 5) Blokk — vurder fallback.
  const allowFallback = Boolean(policy.allowFallback) && (policy.fallbackProviders?.length ?? 0) > 0;
  const result: CreditEvalResult = {
    decision: allowFallback ? "fallback" : "blocked",
    blockReason: failed[0],
    policyId: policy.id,
    fallbackProviders: policy.fallbackProviders ?? [],
    snapshot: { requestedAmount: input.orderAmount, summary, customerStatus },
  };
  await persistLog(input, result);
  return result;
}

async function persistLog(input: CreditEvalInput, result: CreditEvalResult): Promise<void> {
  try {
    await db.insert(creditCheckLog).values({
      customerId: input.customerId ?? null,
      orderId: input.orderId ?? null,
      frontId: input.frontId ?? null,
      marketCode: input.marketCode ?? null,
      policyId: result.policyId,
      decision: result.decision,
      blockReason: result.blockReason,
      snapshot: result.snapshot as Record<string, unknown>,
    });
    if (input.customerId) {
      const next: CreditStatus = result.decision === "allowed" ? "ok" : (result.decision === "blocked" ? "blocked" : "watch");
      await db
        .update(customers)
        .set({ creditStatus: next, creditCheckedAt: new Date() })
        .where(eq(customers.id, input.customerId));
    }
  } catch (err) {
    logger.warn("CreditPolicy", "persistLog failed", {
      customerId: input.customerId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
