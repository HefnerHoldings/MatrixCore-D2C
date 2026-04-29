// Bro-funksjon: når Woo-engine-ordre blir 'completed', opprett en
// shipments-rad og marker den som shipped. Dette gjør at samme
// rapporterings-flate (admin/3pl shipments + tracking) dekker både
// internal og woo-engine.

import { db } from "../../db";
import { eq, and } from "drizzle-orm";
import { shipments, orders } from "@shared/schema";
import { logger } from "../../logger";

const TAG = "WooShipmentHook";

export async function recordWooShipmentCompleted(orderId: string, opts: {
  trackingNumber?: string;
  carrier?: string;
} = {}): Promise<void> {
  try {
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
    if (!order) return;
    if ((order.engine ?? "woo") !== "woo") return; // håndteres av 3PL-flow

    const existing = await db.select().from(shipments).where(eq(shipments.orderId, orderId));
    if (existing.find((s) => s.status === "shipped" || s.status === "delivered")) return;

    if (existing.length > 0) {
      const ship = existing[0];
      await db.update(shipments).set({
        status: "shipped",
        carrier: opts.carrier ?? ship.carrier ?? "woo",
        trackingNumber: opts.trackingNumber ?? ship.trackingNumber,
        shippedAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(shipments.id, ship.id));
    } else {
      await db.insert(shipments).values({
        orderId,
        frontId: order.frontId,
        partnerId: "woo",
        status: "shipped",
        carrier: opts.carrier ?? "woo",
        trackingNumber: opts.trackingNumber ?? null,
        shippedAt: new Date(),
      });
    }
    logger.info(TAG, `Recorded shipped for woo order ${orderId}`);
  } catch (err: unknown) {
    logger.error(TAG, "recordWooShipmentCompleted failed", { orderId, error: String(err) });
  }
}
