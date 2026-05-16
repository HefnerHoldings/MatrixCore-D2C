// Task #2492 — Marketplace MVP-1: Stripe Connect-webhook for å
// reconcile-e payout-status (transfer.paid/transfer.failed/payout.*)
// og vendor-onboarding (account.updated → charges/payouts_enabled).
//
// Mountes på `/api/webhooks/stripe-connect`. Bruker `req.rawBody`
// (samme middleware som lagrer rå-body i server/index.ts) til å verifisere
// signaturen. Uten `STRIPE_CONNECT_WEBHOOK_SECRET` returnerer den 503
// (fail-closed) i prod og 200 med "skipped" i dev.

import type { Express, Request, Response } from "express";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { vendors, vendorPayouts } from "@shared/schema";
import { logger } from "../logger";

const TAG = "marketplace/stripe-webhook";

interface StripeEvent {
  id: string;
  type: string;
  data: { object: Record<string, unknown> };
}

async function verifyAndParse(req: Request): Promise<StripeEvent | null> {
  const secret = process.env.STRIPE_CONNECT_WEBHOOK_SECRET || process.env.STRIPE_WEBHOOK_SECRET;
  const signature = req.header("stripe-signature");
  const rawBody = (req as Request & { rawBody?: Buffer | string }).rawBody;
  if (!secret) return null;
  if (!signature || !rawBody) throw new Error("missing-signature-or-body");
  const mod = await import("stripe");
  const Stripe = (mod as unknown as { default: new (k: string) => { webhooks: { constructEvent: (b: Buffer | string, s: string, sec: string) => StripeEvent } } }).default;
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || "sk_test_dummy_for_verify_only");
  return stripe.webhooks.constructEvent(rawBody, signature, secret);
}

export function registerMarketplaceStripeWebhookRoutes(app: Express): void {
  app.post("/api/webhooks/stripe-connect", async (req: Request, res: Response) => {
    let event: StripeEvent | null;
    try {
      event = await verifyAndParse(req);
    } catch (err) {
      logger.warn(TAG, `signature verify failed: ${(err as Error).message}`);
      return res.status(400).json({ error: "invalid_signature" });
    }
    if (!event) {
      const isProd = process.env.NODE_ENV === "production";
      if (isProd) return res.status(503).json({ error: "webhook_secret_missing" });
      logger.info(TAG, "STRIPE_CONNECT_WEBHOOK_SECRET ikke satt — hopper over (dev)");
      return res.status(200).json({ skipped: true });
    }

    try {
      const obj = event.data.object as Record<string, unknown>;
      switch (event.type) {
        case "transfer.paid":
        case "transfer.updated": {
          const transferId = String(obj.id || "");
          const metadata = (obj.metadata as Record<string, string> | undefined) ?? {};
          const payoutId = metadata.payout_id;
          if (payoutId) {
            await db.update(vendorPayouts).set({
              status: "paid",
              stripeTransferId: transferId,
              paidAt: new Date(),
              updatedAt: new Date(),
            }).where(eq(vendorPayouts.id, payoutId));
            logger.info(TAG, `transfer.paid → payout=${payoutId} reconciled`);
          }
          break;
        }
        case "transfer.failed":
        case "transfer.reversed": {
          const transferId = String(obj.id || "");
          const metadata = (obj.metadata as Record<string, string> | undefined) ?? {};
          const payoutId = metadata.payout_id;
          if (payoutId) {
            await db.update(vendorPayouts).set({
              status: "failed",
              stripeTransferId: transferId,
              failureReason: `Stripe ${event.type}`,
              updatedAt: new Date(),
            }).where(eq(vendorPayouts.id, payoutId));
            logger.warn(TAG, `${event.type} → payout=${payoutId} markert failed`);
          }
          break;
        }
        case "payout.paid":
        case "payout.failed": {
          const stripePayoutId = String(obj.id || "");
          const status = event.type === "payout.paid" ? "paid" : "failed";
          await db.update(vendorPayouts).set({
            status,
            paidAt: status === "paid" ? new Date() : null,
            failureReason: status === "failed" ? "Stripe payout.failed" : null,
            updatedAt: new Date(),
          }).where(eq(vendorPayouts.stripePayoutId, stripePayoutId));
          logger.info(TAG, `${event.type} → stripePayoutId=${stripePayoutId}`);
          break;
        }
        case "account.updated": {
          const accountId = String(obj.id || "");
          const chargesEnabled = !!obj.charges_enabled;
          const payoutsEnabled = !!obj.payouts_enabled;
          await db.update(vendors).set({
            stripeChargesEnabled: chargesEnabled,
            stripePayoutsEnabled: payoutsEnabled,
            updatedAt: new Date(),
          }).where(eq(vendors.stripeAccountId, accountId));
          logger.info(TAG, `account.updated → ${accountId} charges=${chargesEnabled} payouts=${payoutsEnabled}`);
          break;
        }
        default:
          logger.info(TAG, `ignored event ${event.type}`);
      }
      res.json({ received: true });
    } catch (err) {
      logger.error(TAG, `handler failed for ${event.type}: ${(err as Error).message}`);
      res.status(500).json({ error: "handler_failed" });
    }
  });
}
