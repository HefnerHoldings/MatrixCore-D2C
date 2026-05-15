// Task #2441 (Kategori D) — Hooks for B2B-gates i checkout.
//
// `enforceB2bGates` skal kalles fra checkout-pipelinen ELLER fra storefront-
// B2B-routes før vi forsøker å opprette en ordre. Den returnerer en av:
//   - { decision: 'allow' }                 → fortsett som vanlig
//   - { decision: 'requires_approval', approvalId } → opprett purchase_approval
//   - { decision: 'blocked', reason }       → kreditt-grense brutt
//
// Vi gjenbruker `evaluateCreditForOrder` (Task #2377) for kreditt-logikken
// og `business_accounts.approvalThresholdOre` for godkjennings-terskelen.

import { eq, and } from "drizzle-orm";
import { db } from "../../db";
import { businessAccounts, businessUsers, purchaseApprovals, adminNotifications } from "@shared/schema";
import { evaluateCreditForOrder } from "./credit";
import { writeRfqAudit } from "./rfq-audit";

export type B2bGateDecision =
  | { decision: "allow" }
  | { decision: "requires_approval"; approvalId: string; reason: string }
  | { decision: "blocked"; reason: string };

export interface EnforceB2bGatesInput {
  businessAccountId: string;
  /** Customer-ID som faktisk legger inn ordren. */
  requestingCustomerId: string;
  amountOre: number;
  currency?: string;
  cartSnapshot: Record<string, unknown>;
  purchaseOrderRef?: string | null;
  tenantId: string;
}

export async function enforceB2bGates(input: EnforceB2bGatesInput): Promise<B2bGateDecision> {
  const [account] = await db.select().from(businessAccounts)
    .where(and(eq(businessAccounts.id, input.businessAccountId), eq(businessAccounts.tenantId, input.tenantId)))
    .limit(1);
  if (!account) {
    return { decision: "blocked", reason: "Bedriftskonto ikke funnet" };
  }
  if (account.status === "suspended") {
    return { decision: "blocked", reason: "Bedriftskonto er suspendert" };
  }

  // 1) Kreditt-gate (kjøres alltid).
  const credit = await evaluateCreditForOrder({
    businessAccountId: input.businessAccountId,
    amountOre: input.amountOre,
  });
  if (!credit.allowed) {
    await writeRfqAudit({
      tenantId: input.tenantId,
      action: "credit.gate_triggered",
      actorCustomerId: input.requestingCustomerId,
      details: {
        businessAccountId: input.businessAccountId,
        amountOre: input.amountOre,
        reason: credit.reason ?? "credit_limit_exceeded",
      },
    });
    return { decision: "blocked", reason: credit.reason ?? "Kreditt-grensen er overskredet" };
  }

  // 2) Godkjennings-gate (terskel + brukerens egen fullmakt).
  const threshold = account.approvalThresholdOre;
  if (threshold > 0 && input.amountOre >= threshold) {
    // Sjekk om denne brukeren har personlig fullmakt over terskelen.
    const [bu] = await db.select().from(businessUsers)
      .where(and(
        eq(businessUsers.businessAccountId, input.businessAccountId),
        eq(businessUsers.customerId, input.requestingCustomerId),
      )).limit(1);
    const personalLimit = bu?.canApproveAboveOre ?? 0;
    if (personalLimit < input.amountOre) {
      // Opprett pending approval.
      const [approval] = await db.insert(purchaseApprovals).values({
        businessAccountId: input.businessAccountId,
        cartSnapshot: input.cartSnapshot,
        amountOre: input.amountOre,
        currency: input.currency ?? account.creditCurrency,
        purchaseOrderRef: input.purchaseOrderRef ?? null,
        requestedByCustomerId: input.requestingCustomerId,
        status: "pending",
      }).returning({ id: purchaseApprovals.id });
      // Varsle admin via eksisterende notification-feed.
      try {
        await db.insert(adminNotifications).values({
          type: "b2b_approval_requested",
          title: `B2B-godkjenning kreves: ${account.name}`,
          message: `Kjøp på ${(input.amountOre / 100).toFixed(2)} ${input.currency ?? account.creditCurrency} venter på godkjenning (terskel: ${(threshold / 100).toFixed(2)}).`,
          link: `/admin/b2b?tab=godkjenninger&approval=${approval.id}`,
        });
      } catch {
        // Ikke-fatalt — godkjenningen er allerede opprettet.
      }
      await writeRfqAudit({
        tenantId: input.tenantId,
        approvalId: approval.id,
        action: "approval.requested",
        actorCustomerId: input.requestingCustomerId,
        details: {
          businessAccountId: input.businessAccountId,
          amountOre: input.amountOre,
          thresholdOre: threshold,
        },
      });
      return {
        decision: "requires_approval",
        approvalId: approval.id,
        reason: `Beløp ${input.amountOre} øre overstiger godkjennings-terskel ${threshold} øre`,
      };
    }
  }

  return { decision: "allow" };
}
