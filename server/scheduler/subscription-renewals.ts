// Renewal worker for the internal subscription engine v1.
// Picks up due subscriptions, computes price via the pricing engine, creates
// a renewal order (sourceKind=renewal, parentOrderId set), advances the
// subscription pointer, and hands off to the BillingAdapter.

import { db } from "../db";
import { eq } from "drizzle-orm";
import { orders, subscriptions } from "@shared/schema";
import { logger } from "../logger";
import * as subStorage from "../storage/subscriptions";
import { computeRenewalPrice } from "../services/subscription-pricing";
import { getBillingAdapter } from "../services/billing-adapter";
import { invalidateOrderCaches } from "../cache";

let isRunning = false;

export interface RenewalRunResult {
  considered: number;
  renewed: number;
  skipped: number;
  errors: number;
}

export async function processSubscriptionRenewals(now: Date = new Date()): Promise<RenewalRunResult> {
  if (isRunning) return { considered: 0, renewed: 0, skipped: 0, errors: 0 };
  isRunning = true;
  const result: RenewalRunResult = { considered: 0, renewed: 0, skipped: 0, errors: 0 };
  try {
    // 1. Auto-resume any paused subs whose pause window has elapsed.
    const resumed = await subStorage.resumeExpiredPauses(now);
    if (resumed > 0) logger.info("SubRenewals", `Resumed ${resumed} paused subscription(s)`);

    // 2. Find due subscriptions.
    const due = await subStorage.findDueSubscriptions(now, 200);
    result.considered = due.length;
    if (due.length === 0) return result;

    for (const sub of due) {
      try {
        if (!sub.planId || !sub.cycleFrequencyUnit || !sub.cycleFrequencyValue || !sub.sourceOrderId) {
          logger.warn("SubRenewals", `Skipping ${sub.id} — missing plan/cycle/source order config`);
          result.skipped += 1;
          continue;
        }

        const [plan, phases, tiers, parentOrder] = await Promise.all([
          subStorage.getSubscriptionPlan(sub.planId),
          subStorage.listPlanPhases(sub.planId),
          subStorage.listLoyaltyTiers(sub.planId),
          db.select().from(orders).where(eq(orders.id, sub.sourceOrderId)).then(r => r[0]),
        ]);

        if (!plan) {
          logger.warn("SubRenewals", `Skipping ${sub.id} — plan ${sub.planId} not found`);
          result.skipped += 1;
          continue;
        }
        if (!parentOrder) {
          logger.warn("SubRenewals", `Skipping ${sub.id} — source order ${sub.sourceOrderId} not found`);
          result.skipped += 1;
          continue;
        }

        const cycleNumber = (sub.currentCycleNumber || 0) + 1;
        // Task #194: when this subscription was opened by a campaign that
        // chose a non-default starting phase, propagate that phase id into
        // the pricing engine so it skips the plan's earlier phases.
        const pricingPhases = phases.map(p => ({
          sequence: p.sequence,
          kind: p.kind,
          cycles: p.cycles,
          priceMode: p.priceMode,
          value: p.value,
          label: p.label,
          id: p.id,
        }));
        const price = computeRenewalPrice({
          basePrice: plan.basePrice,
          phases: pricingPhases,
          loyaltyTiers: tiers,
          subscription: {
            startDate: sub.startDate,
            currentCycleNumber: sub.currentCycleNumber,
            totalRenewals: sub.totalRenewals,
            nextPriceOverride: sub.nextPriceOverride,
            startPhaseId: sub.startPhaseId,
          },
          cycleNumber,
          now,
        });

        const nextBillingAt = subStorage.computeNextBillingAt(
          sub.nextBillingAt || now,
          sub.cycleFrequencyUnit,
          sub.cycleFrequencyValue,
        );

        const recorded = await subStorage.recordRenewalOrder({
          subscription: sub,
          parentOrder,
          unitPrice: price.unitPrice,
          quantity: sub.quantityPerDelivery || 1,
          productName: plan.productName,
          productSlug: plan.productSlug,
          productId: plan.productId,
          cycleNumber,
          nextBillingAt,
          discountBreakdown: price.discountBreakdown,
        });

        if (!recorded) {
          // Idempotency conflict — another worker handled this cycle.
          result.skipped += 1;
          continue;
        }

        if (recorded.alreadyExisted) {
          result.skipped += 1;
          continue;
        }

        // Hand off to billing adapter (no-op in v1).
        try {
          await getBillingAdapter().chargeRenewal(recorded.order);
        } catch (err) {
          logger.warn("SubRenewals", `Billing adapter failed for order ${recorded.order.id}: ${String(err)}`);
        }

        result.renewed += 1;
      } catch (err) {
        result.errors += 1;
        logger.error("SubRenewals", `Failed to renew ${sub.id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (result.renewed > 0) {
      invalidateOrderCaches();
      logger.info("SubRenewals", `Renewed ${result.renewed}/${result.considered} due subscription(s); ${result.skipped} skipped, ${result.errors} errors`);
    }
  } finally {
    isRunning = false;
  }
  return result;
}
