// PostNord/Bring shipping-status webhook — Task #449.
//
// Endepunkt: POST /api/webhooks/shipping/return-status
//
// Mottar status-oppdateringer fra fraktselskap (PostNord, Bring) for
// retur-pakker. Når kunden leverer pakken på posten, sender carrier
// først `in_transit`, og når lager skanner inn pakken, sender de
// `delivered`. Vi speiler dette på `withdrawal_requests` slik at både
// kunde-portalen og admin-køen ser live status.
//
// Sikkerhet: webhook-secret valideres mot SHIPPING_WEBHOOK_SECRET-env.
// Tracking-nr matches mot `withdrawal_requests.tracking_number`.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { eq } from "drizzle-orm";
import { withdrawalRequests } from "@shared/schema";
import { logger } from "../logger";

const TAG = "ShippingWebhook";

const eventSchema = z.object({
  trackingNumber: z.string().min(1).max(100),
  carrier: z.enum(["postnord", "bring", "helthjem", "other"]).optional(),
  state: z.enum([
    "label_issued",
    "in_transit",
    "out_for_delivery",
    "delivered",
    "received_at_warehouse",
    "exception",
    "returned_to_sender",
  ]),
  occurredAt: z.string().datetime().optional(),
  rawPayload: z.unknown().optional(),
});

// State → vår interne return-status. Vi promoterer kun framover; en
// "exception" gir warning men endrer ikke status (admin må eskalere).
const stateToStatus: Record<string, string | null> = {
  label_issued: "approved",
  in_transit: "in_transit",
  out_for_delivery: "in_transit",
  delivered: "received",
  received_at_warehouse: "received",
  exception: null,
  returned_to_sender: null,
};

export function registerShippingWebhookRoutes(app: Express): void {
  app.post("/api/webhooks/shipping/return-status", async (req: Request, res: Response) => {
    try {
      // Signatur-sjekk: enten via header X-Webhook-Secret (enkel) eller
      // HMAC i framtidige iterasjoner. PostNord bruker et bearer-token
      // som settes opp i deres portal og som vi lagrer i miljøet.
      const expected = process.env.SHIPPING_WEBHOOK_SECRET;
      if (expected) {
        const got = (req.headers["x-webhook-secret"] as string | undefined)
          ?? (req.headers.authorization as string | undefined)?.replace(/^Bearer\s+/i, "");
        if (got !== expected) {
          res.status(401).json({ error: "invalid webhook secret" });
          return;
        }
      } else {
        logger.warn(TAG, "SHIPPING_WEBHOOK_SECRET ikke satt — webhook aksepterer alle requests (kun for dev)");
      }

      const parsed = eventSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig payload", details: parsed.error.format() });
        return;
      }

      const [match] = await db.select().from(withdrawalRequests)
        .where(eq(withdrawalRequests.trackingNumber, parsed.data.trackingNumber))
        .limit(1);
      if (!match) {
        // Ikke en av våre — log og ack 200 (carrier vil ellers retry'e
        // i timesvis).
        logger.info(TAG, "tracking ikke funnet (sannsynligvis annen avsender)", { trackingNumber: parsed.data.trackingNumber });
        res.json({ ok: true, matched: false });
        return;
      }

      const newStatus = stateToStatus[parsed.data.state];
      const occurredAt = parsed.data.occurredAt ? new Date(parsed.data.occurredAt) : new Date();

      const updates: Record<string, unknown> = {
        carrierState: parsed.data.state,
        carrierUpdatedAt: occurredAt,
        updatedAt: new Date(),
      };
      if (parsed.data.carrier) updates.carrier = parsed.data.carrier;
      // Ikke "nedgradér" status (f.eks. ikke gå fra refunded → in_transit).
      const order = ["pending", "approved", "in_transit", "received", "refunded"];
      const curIdx = order.indexOf(match.status);
      if (newStatus && order.indexOf(newStatus) > curIdx) {
        updates.status = newStatus;
        if (newStatus === "received") updates.receivedAt = occurredAt;
      }

      await db.update(withdrawalRequests).set(updates).where(eq(withdrawalRequests.id, match.id));
      logger.info(TAG, "return status updated", {
        returnId: match.id,
        trackingNumber: parsed.data.trackingNumber,
        state: parsed.data.state,
        statusBumped: updates.status ?? "(no change)",
      });
      res.json({ ok: true, matched: true, returnId: match.id, newStatus: updates.status ?? match.status });
    } catch (err) {
      logger.error(TAG, "webhook failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });
}
