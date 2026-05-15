// Task #2298 — No-show-detektor + auto-debit.
//
// Skanner bookinger med status `confirmed` eller `pending` der
// `endAt + grace` er passert. Markerer dem som no-show. Hvis tenantens
// policy har `autoChargeOnNoShow=true` og bookingen har en lagret
// Stripe-PaymentMethod, gjøres en off-session-debit på no-show-fee.

import { db } from "../../db";
import { and, eq, lt, sql } from "drizzle-orm";
import {
  bookings,
  services,
  type Booking,
} from "@shared/schema";
import { logger } from "../../logger";
import { getOrCreateNoShowPolicy, markNoShow } from "./bookings";

const TAG = "BookingNoShow";
const GRACE_MINUTES = 15;

export async function processNoShowDetection(): Promise<{ flagged: number; charged: number }> {
  let flagged = 0;
  let charged = 0;
  const cutoff = new Date(Date.now() - GRACE_MINUTES * 60 * 1000);

  // Bookinger som var planlagt avsluttet for over GRACE min siden, og
  // fortsatt står som pending/confirmed = no-show.
  const candidates = await db
    .select()
    .from(bookings)
    .where(and(lt(bookings.endAt, cutoff), sql`${bookings.status} IN ('pending', 'confirmed')`));

  for (const b of candidates) {
    try {
      const updated = await markNoShow(b.id);
      flagged++;
      const policy = await getOrCreateNoShowPolicy(b.tenantId);
      if (policy.autoChargeOnNoShow && updated.stripePaymentMethodId && (updated.noShowFeeOre ?? 0) > 0) {
        const ok = await chargeNoShowFee(updated);
        if (ok) charged++;
      }
    } catch (err: unknown) {
      logger.warn(TAG, "Klarte ikke markere no-show", { bookingId: b.id, error: String(err) });
    }
  }

  if (flagged || charged) {
    logger.info(TAG, `No-show: flagged=${flagged}, charged=${charged}`);
  }
  return { flagged, charged };
}

async function chargeNoShowFee(b: Booking): Promise<boolean> {
  if (!b.stripePaymentMethodId) return false;
  if (!b.noShowFeeOre || b.noShowFeeOre <= 0) return false;
  try {
    // Last Stripe lazy slik at ikke hele booking-modulen krever stripe.
    const stripeMod = await import("stripe").catch(() => null as unknown);
    const StripeCtor = (stripeMod as { default?: new (k: string) => unknown } | null)?.default;
    const apiKey = process.env.STRIPE_SECRET_KEY;
    if (!StripeCtor || !apiKey) {
      logger.warn(TAG, "Stripe ikke tilgjengelig — hopper over auto-debit", { bookingId: b.id });
      return false;
    }
    const stripe = new (StripeCtor as new (k: string) => {
      paymentIntents: {
        create: (a: Record<string, unknown>) => Promise<{ id: string; status: string }>;
      };
    })(apiKey);

    const intent = await stripe.paymentIntents.create({
      amount: b.noShowFeeOre,
      currency: "nok",
      payment_method: b.stripePaymentMethodId,
      off_session: true,
      confirm: true,
      description: `No-show-gebyr for booking ${b.id}`,
      metadata: { bookingId: b.id, kind: "booking_no_show_fee" },
    });
    await db
      .update(bookings)
      .set({
        noShowChargedAt: new Date(),
        stripePaymentIntentId: intent.id,
        updatedAt: new Date(),
      })
      .where(eq(bookings.id, b.id));
    logger.info(TAG, `No-show-debit OK ${b.id} (${intent.status})`);
    return true;
  } catch (err: unknown) {
    logger.warn(TAG, "No-show-debit feilet", { bookingId: b.id, error: String(err) });
    return false;
  }
}
