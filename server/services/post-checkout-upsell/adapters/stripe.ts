// Task #2301 — Stripe-oppsalg-adapter.
//
// Mekanikk: Bruk lagret PaymentMethod på Stripe Customer for å gjøre
// off-session charge ved oppsalg-aksept. Hvis 3DS kreves, returner
// `requires_action` med `clientSecret` slik at fronten kan vise Stripe's
// 3DS-modal i samme vindu uten redirect.

import { logger } from "../../../logger";
import { resolveProvider } from "../../payments/registry";
import type {
  PostCheckoutUpsellAdapter,
  UpsellChargeContext,
  UpsellChargeOutcome,
} from "../adapter";

const TAG = "StripeUpsellAdapter";

interface StripeState {
  paymentMethodId?: string;
  customerId?: string;
}

export const stripeUpsellAdapter: PostCheckoutUpsellAdapter = {
  name: "stripe",

  canExtendOrder() {
    // PaymentIntent kan ikke utvides etter capture, så vi gjør en helt
    // ny off-session charge i stedet.
    return false;
  },

  async chargeUpsell(ctx: UpsellChargeContext): Promise<UpsellChargeOutcome> {
    const state = (ctx.pspState ?? {}) as StripeState;
    if (!state.paymentMethodId || !state.customerId) {
      return { kind: "failed", failureReason: "missing_payment_method" };
    }
    try {
      const provider = await resolveProvider(ctx.session.frontId, "stripe");
      const result = await provider.createPaymentIntent({
        orderId: ctx.session.orderId ?? ctx.session.id,
        amount: ctx.offer.unitPriceMinor,
        currency: ctx.offer.currency,
        description: `Oppsalg ${ctx.offer.productId}`,
        offSession: true,
        customerId: state.customerId,
        paymentMethodId: state.paymentMethodId,
        idempotencyKey: `upsell:${ctx.offer.id}`,
        metadata: {
          upsell_offer_id: String(ctx.offer.id),
          source_session_id: String(ctx.session.id),
        },
      });
      if (result.status === "requires_action") {
        return {
          kind: "requires_action",
          paymentId: result.paymentId,
          clientSecret: result.clientSecret ?? undefined,
          updatedState: {
            ...state,
            lastClientSecret: result.clientSecret,
          },
        };
      }
      if (result.status === "succeeded") {
        return {
          kind: "charged",
          paymentId: result.paymentId,
        };
      }
      return {
        kind: "failed",
        paymentId: result.paymentId,
        failureReason: `stripe_status_${result.status}`,
      };
    } catch (err) {
      logger.error(TAG, "chargeUpsell failed", {
        error: err instanceof Error ? err.message : String(err),
      });
      return {
        kind: "failed",
        failureReason: err instanceof Error ? err.message : "internal_error",
      };
    }
  },

  async finalizeWindow() {
    // Stripe har allerede capture'd hver charge umiddelbart — ingenting
    // å gjøre når vinduet stenger.
  },
};
