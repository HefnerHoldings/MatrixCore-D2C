// Task #2301 — Vipps-oppsalg-adapter.
//
// Mekanikk A (anbefalt): Hvis kunden har samtykket til Vipps Recurring
// agreement på første kjøp, bruk agreement-id-en til å gjøre en ny
// charge off-session.
//
// Mekanikk B (fallback): Hvis ingen agreement finnes, må vi åpne ny
// Vipps-checkout og kunden må bekrefte i Vipps-appen igjen. Vi
// returnerer da `requires_action` med `redirectUrl`.

import { logger } from "../../../logger";
import { resolveProvider } from "../../payments/registry";
import type {
  PostCheckoutUpsellAdapter,
  UpsellChargeContext,
  UpsellChargeOutcome,
} from "../adapter";

const TAG = "VippsUpsellAdapter";

interface VippsState {
  agreementId?: string;
  recurring?: boolean;
  successUrl?: string;
  cancelUrl?: string;
}

export const vippsUpsellAdapter: PostCheckoutUpsellAdapter = {
  name: "vipps",

  canExtendOrder() {
    // Vipps reservasjon kan kun reduseres etter Reserve. Vi kan ikke
    // utvide en eksisterende ordre — vi gjør ny charge eller ny checkout.
    return false;
  },

  async chargeUpsell(ctx: UpsellChargeContext): Promise<UpsellChargeOutcome> {
    const state = (ctx.pspState ?? {}) as VippsState;
    try {
      const provider = await resolveProvider(ctx.session.frontId, "vipps");

      // Mekanikk A — recurring agreement (off-session)
      if (state.recurring && state.agreementId) {
        const result = await provider.createPaymentIntent({
          orderId: ctx.session.orderId ?? ctx.session.id,
          amount: ctx.offer.unitPriceMinor,
          currency: ctx.offer.currency,
          description: `Oppsalg ${ctx.offer.productId}`,
          offSession: true,
          customerId: state.agreementId,
          idempotencyKey: `upsell:${ctx.offer.id}`,
          metadata: {
            upsell_offer_id: String(ctx.offer.id),
            vipps_agreement_id: String(state.agreementId),
          },
        });
        if (result.status === "succeeded" || result.status === "pending") {
          return { kind: "charged", paymentId: result.paymentId };
        }
        return {
          kind: "failed",
          paymentId: result.paymentId,
          failureReason: `vipps_status_${result.status}`,
        };
      }

      // Mekanikk B — engangskjøp uten agreement: åpne ny checkout
      const successUrl = state.successUrl ?? "/takk";
      const cancelUrl = state.cancelUrl ?? "/handlekurv";
      const session = await provider.createCheckoutSession({
        orderId: ctx.session.orderId ?? ctx.session.id,
        amount: ctx.offer.unitPriceMinor,
        currency: ctx.offer.currency,
        successUrl,
        cancelUrl,
        description: `Oppsalg ${ctx.offer.productId}`,
        metadata: {
          upsell_offer_id: String(ctx.offer.id),
          source_session_id: String(ctx.session.id),
        },
      });
      return {
        kind: "requires_action",
        paymentId: session.paymentId,
        redirectUrl: session.redirectUrl,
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
    // Hver Vipps-charge er allerede capture'd — ingenting å gjøre.
  },
};
