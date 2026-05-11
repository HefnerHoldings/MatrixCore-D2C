// Task #2006 (RR-4) — Auto-cancel av abonnement når en angreretts-retur
// på FØRSTE leveranse går gjennom hele løpet (refundert).
//
// Forutsetning (RR-2): når auto-decision godkjenner en retur og ordren
// er `subscriptions.firstDeliveryOrderId`, settes
// `subscriptions.pendingFirstDeliveryWithdrawal = true`. Denne hjelperen
// finner sub-en via flagget + ordreId og kansellerer den umiddelbart
// (ikke ved periodeslutt) når pengene faktisk er sendt tilbake.
//
// Brukes fra:
//   - `PATCH /api/admin/withdrawals/:id` action=mark_refunded
//   - `PATCH /api/admin/refunds/:id` action=mark_done

import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { subscriptions } from "@shared/schema";
import { logger } from "../logger";
import { cancelSubscription } from "./subscription-actions";

const TAG = "ReturnFirstDeliveryCancel";

export async function cancelSubscriptionIfPendingFirstDeliveryWithdrawal(
  orderId: string,
  reason: string = "withdrawn_first_delivery",
): Promise<{ cancelled: boolean; subscriptionId?: string; error?: string }> {
  try {
    const subs = await db.select()
      .from(subscriptions)
      .where(and(
        eq(subscriptions.firstDeliveryOrderId, orderId),
        eq(subscriptions.pendingFirstDeliveryWithdrawal, true),
      ))
      .limit(1);
    const sub = subs[0];
    if (!sub) {
      // Heller ikke en feil — ordren tilhører ikke en sub eller flagget
      // er ikke satt (kunden har ikke første-leveranse-retur). Det er
      // det normale tilfellet for vanlige refusjoner.
      return { cancelled: false };
    }

    // Fjern flagget UANSETT — selve refusjonen har skjedd. Hvis
    // sub-en allerede er cancelled (f.eks. dobbel-trykk) tømmer vi
    // bare flagget.
    await db.update(subscriptions)
      .set({ pendingFirstDeliveryWithdrawal: false, updatedAt: new Date() })
      .where(eq(subscriptions.id, sub.id));

    if (sub.status === "cancelled") {
      logger.info(TAG, `sub ${sub.id} allerede kansellert — kun flagg-tømming`);
      return { cancelled: false, subscriptionId: sub.id };
    }

    const result = await cancelSubscription(sub.id, {
      atPeriodEnd: false,
      reason,
      actor: { label: "system:withdrawal_first_delivery", userId: null },
    });
    if (!result.ok) {
      logger.warn(TAG, `cancelSubscription feilet`, { subId: sub.id, error: result.error });
      return { cancelled: false, subscriptionId: sub.id, error: result.error };
    }

    logger.info(TAG, `sub ${sub.id} kansellert pga første-leveranse-angrerett`, {
      subscriptionId: sub.id,
      orderId,
    });
    return { cancelled: true, subscriptionId: sub.id };
  } catch (err) {
    logger.error(TAG, "feilet", { orderId, error: String(err) });
    return { cancelled: false, error: String(err) };
  }
}
