// 3PL-API. Versjonert under /api/3pl/v1/. API-nøkkel + HMAC-signatur for
// write. Idempotent — gjentakelser (samme providerRef) returnerer samme
// shipment. Se docs/architecture/05-3pl-integration.md.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { require3PLAuth } from "../services/threepl/api-key-auth";
import {
  pullPendingShipments, markShipped, markCancelled, appendTrackingEvents,
  ShipmentError,
} from "../services/threepl/shipment-service";
import { logger } from "../logger";

const TAG = "3PLRoutes";

const pullSchema = z.object({
  batchSize: z.number().int().positive().max(100).optional(),
  frontIds: z.array(z.string()).optional(),
});

const shippedSchema = z.object({
  shipmentId: z.string(),
  carrier: z.enum(["postnord", "bring", "helthjem", "other"]),
  trackingNumber: z.string().min(1),
  providerRef: z.string().optional(),
  shippedAt: z.string().datetime().optional(),
});

const cancelledSchema = z.object({
  shipmentId: z.string(),
  reason: z.string().min(1),
});

const trackingSchema = z.object({
  shipmentId: z.string(),
  events: z.array(z.object({
    type: z.string(),
    occurredAt: z.string(),
    location: z.string().optional(),
    rawId: z.string().optional(),
    raw: z.unknown().optional(),
  })).min(1),
});

function send400(res: Response, err: unknown): void {
  res.status(400).json({ error: err instanceof Error ? err.message : "bad request" });
}

export function register3PLRoutes(app: Express): void {
  // POST /api/3pl/v1/pending — hent neste batch klar til pakking
  app.post("/api/3pl/v1/pending",
    require3PLAuth({ requireSignature: false }),
    async (req: Request, res: Response) => {
      try {
        const body = pullSchema.parse(req.body ?? {});
        const partner = req.threeplPartner!;
        const allowedFronts = partner.allowedFronts;
        const frontIds = body.frontIds && allowedFronts
          ? body.frontIds.filter((f) => allowedFronts.includes(f))
          : allowedFronts;
        const out = await pullPendingShipments({
          partnerId: partner.id,
          batchSize: body.batchSize,
          frontIds,
          // Task #1971 — sender konfig-baserte warehouseIds (fra
          // system_settings.threepl_partners). Service-laget faller
          // tilbake til DB-FK-resolving hvis denne er tom.
          warehouseIds: partner.warehouseIds,
        });
        res.json({ shipments: out, count: out.length });
      } catch (err: unknown) {
        logger.error(TAG, "pending failed", { error: String(err) });
        send400(res, err);
      }
    });

  // POST /api/3pl/v1/shipped — bekreft avsendt
  app.post("/api/3pl/v1/shipped",
    require3PLAuth({ requireSignature: true }),
    async (req: Request, res: Response) => {
      try {
        const body = shippedSchema.parse(req.body);
        const partner = req.threeplPartner!;
        const ship = await markShipped({
          shipmentId: body.shipmentId,
          partnerId: partner.id,
          carrier: body.carrier,
          trackingNumber: body.trackingNumber,
          providerRef: body.providerRef,
          shippedAt: body.shippedAt ? new Date(body.shippedAt) : undefined,
        });
        res.json({ shipment: ship });
      } catch (err: unknown) {
        if (err instanceof ShipmentError) {
          res.status(err.code === "not_found" ? 404 : err.code === "forbidden" ? 403 : 400).json({ error: err.message });
          return;
        }
        send400(res, err);
      }
    });

  // POST /api/3pl/v1/cancelled — kan ikke pakke
  app.post("/api/3pl/v1/cancelled",
    require3PLAuth({ requireSignature: true }),
    async (req: Request, res: Response) => {
      try {
        const body = cancelledSchema.parse(req.body);
        const partner = req.threeplPartner!;
        const ship = await markCancelled({
          shipmentId: body.shipmentId,
          partnerId: partner.id,
          reason: body.reason,
        });
        res.json({ shipment: ship });
      } catch (err: unknown) {
        if (err instanceof ShipmentError) {
          res.status(err.code === "not_found" ? 404 : 400).json({ error: err.message });
          return;
        }
        send400(res, err);
      }
    });

  // POST /api/3pl/v1/tracking — push tracking-events (alternativ til poll)
  app.post("/api/3pl/v1/tracking",
    require3PLAuth({ requireSignature: true }),
    async (req: Request, res: Response) => {
      try {
        const body = trackingSchema.parse(req.body);
        const ship = await appendTrackingEvents({
          shipmentId: body.shipmentId,
          events: body.events,
        });
        res.json({ shipment: ship });
      } catch (err: unknown) {
        if (err instanceof ShipmentError) {
          res.status(err.code === "not_found" ? 404 : 400).json({ error: err.message });
          return;
        }
        send400(res, err);
      }
    });
}
