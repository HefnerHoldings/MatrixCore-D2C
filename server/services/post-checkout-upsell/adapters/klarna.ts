// Task #2301 — Klarna-oppsalg-adapter.
//
// Mekanikk: Klarna Order Management tillater `update_order_lines` på
// autorisert ordre før capture. Vi holder ordren i `authorized` i
// `authorizationWindowMinutes` (default 10), batcher hvert oppsalg ved å
// oppdatere ordre-linjer, og capture'r på slutten av vinduet.
//
// Etter capture (eller hvis ordren av annen grunn er capture'd):
// fall tilbake til "ny Klarna-session" der kunden må bekrefte igjen.

import { sql } from "drizzle-orm";
import { db } from "../../../db";
import { logger } from "../../../logger";
import { resolveProvider } from "../../payments/registry";
import type {
  PostCheckoutUpsellAdapter,
  UpsellChargeContext,
  UpsellChargeOutcome,
} from "../adapter";

const TAG = "KlarnaUpsellAdapter";

interface KlarnaState {
  orderId?: string;
  reservationId?: string;
  authExpiresAt?: string;
  authorizationWindowMinutes?: number;
  appendedLines?: Array<{ offerId: string; productId: string; amount: number }>;
  captured?: boolean;
}

export const klarnaUpsellAdapter: PostCheckoutUpsellAdapter = {
  name: "klarna",

  canExtendOrder(_ctx: UpsellChargeContext) {
    // Klarna Order Management `update_order_lines` er ikke eksponert som en
    // førsteklasses metode på vår `PaymentProvider`-konnektor ennå. Inntil
    // den finnes går vi bevisst alltid via "ny Klarna-session"-fallbacken
    // under, slik at vi aldri rapporterer `charged` uten faktisk PSP-
    // mutasjon.
    return false;
  },

  async chargeUpsell(ctx: UpsellChargeContext): Promise<UpsellChargeOutcome> {
    const state = (ctx.pspState ?? {}) as KlarnaState;
    try {
      // Logg en ekstension-intensjon (best-effort) så en seinere jobb kan
      // rekonsiliere mot Klarna Order Management hvis ordren fortsatt er
      // authorized. Skriving feiler stille hvis tabellen ikke finnes.
      if (state.orderId && !state.captured) {
        try {
          await db.execute(sql`
            INSERT INTO klarna_order_extensions (id, klarna_order_id, offer_id, amount_ore, created_at)
            VALUES (${crypto.randomUUID()}, ${state.orderId}, ${ctx.offer.id}, ${ctx.offer.unitPriceMinor}, NOW())
            ON CONFLICT DO NOTHING
          `);
        } catch {
          /* logg-only */
        }
      }

      // Hovedvei: be Klarna om en ny session for tilbudsbeløpet — kunden
      // bekrefter i Klarna-widget. `charged`-status settes først når
      // PSP-webhooken bekrefter capture.
      const provider = await resolveProvider(ctx.session.frontId, "klarna");
      const session = await provider.createCheckoutSession({
        orderId: ctx.session.orderId ?? ctx.session.id,
        amount: ctx.offer.unitPriceMinor,
        currency: ctx.offer.currency,
        successUrl: "/takk",
        cancelUrl: "/handlekurv",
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
        htmlSnippet: session.htmlSnippet,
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

  async finalizeWindow(ctx) {
    const state = (ctx.pspState ?? {}) as KlarnaState;
    if (!state.orderId || state.captured) return;
    const provider = await resolveProvider(ctx.session.frontId, "klarna");
    if (!provider.capturePayment) {
      // Klarna-konnektoren eksponerer ikke capture som førsteklasses
      // metode ennå — la closeUpsellWindow signalere "ikke ferdigstilt"
      // ved å kaste, så state-maskinen ikke flytter videre.
      throw new Error("klarna_capture_not_supported");
    }
    // Bruk persistert Klarna order_id (ikke vår interne sessions-id) som
    // paymentId. Hele autoriserte beløpet capture'es (amount utelates).
    await provider.capturePayment({
      paymentId: state.orderId,
    });
  },
};
