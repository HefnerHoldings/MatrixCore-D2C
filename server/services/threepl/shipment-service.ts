// Shipment-orkestrering for 3PL-flyt. Tre tilstands-overganger:
//   pull (3PL henter neste batch klar-til-pakking)
//   markShipped (3PL bekrefter avsendt; tracking-nr inn)
//   markCancelled (kan ikke pakke)
//
// På `pull` for ordre med deliveryMethod='in_package', utstedes faktura
// atomisk så PDF-en ligger klar når 3PL printer pakkseddelen. På
// `markShipped` for deliveryMethod='email', utstedes faktura før
// e-post-trigger.

import { db } from "../../db";
import { eq, and, sql, inArray } from "drizzle-orm";
import {
  orders, shipments, invoices, invoiceExtra, type Order, type Shipment,
} from "@shared/schema";
import { logger } from "../../logger";
import { issueInvoice } from "../billing/invoice-service";
import { signedArchiveUrl } from "../billing/archive";

const TAG = "ShipmentService";

export class ShipmentError extends Error {
  constructor(message: string, public code: string = "shipment_error") {
    super(message);
  }
}

export interface PendingShipmentDto {
  shipmentId: string;
  orderId: string;
  orderRef: string | null;
  partnerId: string | null;
  customer: { name: string; email: string | null; phone: string | null; address: string | null; zipCode: string | null; city: string | null };
  items: Array<{ sku: string | null; productName: string; quantity: number }>;
  invoiceNumber: string | null;
  invoicePdfUrl: string | null;
}

export interface PullArgs {
  partnerId: string;
  batchSize?: number;
  frontIds?: string[];
}

/**
 * Atomisk: marker `batchSize` ordre som "picking" og sett shipments-rad.
 * For deliveryMethod='in_package'-ordre: utsted faktura nå (idempotent).
 * Returner DTO med signed PDF-URL.
 */
export async function pullPendingShipments(args: PullArgs): Promise<PendingShipmentDto[]> {
  const batch = Math.min(args.batchSize ?? 25, 100);

  // Velg ordre i 'paid' eller 'processing' med engine='internal' og som ikke har shipments enda.
  const pending = await db.execute<Order>(sql`
    SELECT o.* FROM orders o
    LEFT JOIN shipments s ON s.order_id = o.id AND s.status NOT IN ('cancelled')
    WHERE COALESCE(o.engine, 'woo') = 'internal'
      AND o.status IN ('paid', 'processing')
      AND s.id IS NULL
      ${args.frontIds && args.frontIds.length > 0 ? sql`AND o.front_id = ANY(${args.frontIds})` : sql``}
    ORDER BY o.created_at ASC
    LIMIT ${batch}
    FOR UPDATE OF o SKIP LOCKED
  `);

  const rows = (pending.rows as unknown as Order[]) ?? [];
  if (rows.length === 0) return [];

  const out: PendingShipmentDto[] = [];
  for (const order of rows) {
    try {
      const result = await db.transaction(async (tx) => {
        // Insert shipment-rad (status=picking)
        const [ship] = await tx.insert(shipments).values({
          orderId: order.id,
          frontId: order.frontId,
          partnerId: args.partnerId,
          status: "picking",
        }).returning();

        // Sett ordre-status til processing hvis paid
        if (order.status === "paid") {
          await tx.update(orders).set({ status: "processing", updatedAt: new Date() })
            .where(eq(orders.id, order.id));
        }
        return ship;
      });

      // Utsted faktura hvis i_pakke (utenfor transaksjonen — issueInvoice har egen tx)
      let invoiceNumber: string | null = null;
      let invoicePdfUrl: string | null = null;
      if ((order.deliveryMethod ?? "portal_only") === "in_package") {
        try {
          const issued = await issueInvoice(order.id);
          invoiceNumber = issued.invoiceNumber;
          if (issued.pdfPath) {
            invoicePdfUrl = await signedArchiveUrl(issued.pdfPath, 3600);
          }
        } catch (err: unknown) {
          logger.error(TAG, "Invoice issuance failed during pull", { orderId: order.id, error: String(err) });
        }
      }

      // Hent items
      const items = await db.execute<{ sku: string | null; productName: string; quantity: number }>(sql`
        SELECT sku, product_name AS "productName", quantity FROM order_items WHERE order_id = ${order.id}
      `);

      out.push({
        shipmentId: result.id,
        orderId: order.id,
        orderRef: order.wooOrderId ?? null,
        partnerId: args.partnerId,
        customer: {
          name: `${order.firstName ?? ""} ${order.lastName ?? ""}`.trim(),
          email: order.email ?? null,
          phone: order.phone ?? null,
          address: order.address ?? null,
          zipCode: order.zipCode ?? null,
          city: order.city ?? null,
        },
        items: (items.rows as unknown as Array<{ sku: string | null; productName: string; quantity: number }>) ?? [],
        invoiceNumber,
        invoicePdfUrl,
      });
    } catch (err: unknown) {
      logger.error(TAG, "pullPendingShipments row failed", { orderId: order.id, error: String(err) });
    }
  }
  return out;
}

export interface MarkShippedArgs {
  shipmentId: string;
  partnerId: string;
  carrier: string;
  trackingNumber: string;
  providerRef?: string;
  shippedAt?: Date;
}

export async function markShipped(args: MarkShippedArgs): Promise<Shipment> {
  const [ship] = await db.select().from(shipments).where(eq(shipments.id, args.shipmentId));
  if (!ship) throw new ShipmentError("shipment not found", "not_found");
  if (ship.partnerId && ship.partnerId !== args.partnerId) {
    throw new ShipmentError("partner mismatch", "forbidden");
  }
  if (ship.status === "shipped" || ship.status === "delivered") {
    return ship; // idempotent
  }

  const shippedAt = args.shippedAt ?? new Date();
  const [updated] = await db.update(shipments).set({
    status: "shipped",
    carrier: args.carrier,
    trackingNumber: args.trackingNumber,
    providerRef: args.providerRef ?? ship.providerRef,
    shippedAt,
    updatedAt: new Date(),
  }).where(eq(shipments.id, args.shipmentId)).returning();

  await db.update(orders).set({ status: "shipped", updatedAt: new Date() })
    .where(eq(orders.id, ship.orderId));

  // Utsted faktura hvis deliveryMethod='email'
  const [order] = await db.select().from(orders).where(eq(orders.id, ship.orderId));
  if (order && order.deliveryMethod === "email") {
    try { await issueInvoice(order.id); }
    catch (err: unknown) { logger.error(TAG, "Invoice issuance on shipped failed", { orderId: order.id, error: String(err) }); }
  }

  return updated;
}

export interface MarkCancelledArgs {
  shipmentId: string;
  partnerId: string;
  reason: string;
}

export async function markCancelled(args: MarkCancelledArgs): Promise<Shipment> {
  const [ship] = await db.select().from(shipments).where(eq(shipments.id, args.shipmentId));
  if (!ship) throw new ShipmentError("shipment not found", "not_found");
  if (ship.partnerId && ship.partnerId !== args.partnerId) {
    throw new ShipmentError("partner mismatch", "forbidden");
  }
  const [updated] = await db.update(shipments).set({
    status: "cancelled",
    cancelReason: args.reason,
    cancelledAt: new Date(),
    updatedAt: new Date(),
  }).where(eq(shipments.id, args.shipmentId)).returning();
  return updated;
}

export interface AppendTrackingArgs {
  shipmentId: string;
  events: Array<{
    type: string;
    occurredAt: string;
    location?: string;
    rawId?: string;
    raw?: unknown;
  }>;
}

/**
 * Append tracking-events idempotent (dedup på rawId). Hvis 'delivered',
 * oppdater status og ordre.
 */
export async function appendTrackingEvents(args: AppendTrackingArgs): Promise<Shipment> {
  const [ship] = await db.select().from(shipments).where(eq(shipments.id, args.shipmentId));
  if (!ship) throw new ShipmentError("shipment not found", "not_found");
  const existing = (ship.events as Array<{ rawId?: string; type: string }>) ?? [];
  const seen = new Set(existing.filter((e) => e.rawId).map((e) => e.rawId as string));
  const merged = [...existing];
  let delivered = false;
  for (const ev of args.events) {
    if (ev.rawId && seen.has(ev.rawId)) continue;
    merged.push(ev);
    if (ev.type === "delivered") delivered = true;
  }

  const updates: Record<string, unknown> = { events: merged, updatedAt: new Date() };
  if (delivered && ship.status !== "delivered") {
    updates.status = "delivered";
    updates.deliveredAt = new Date();
  }
  const [updated] = await db.update(shipments).set(updates).where(eq(shipments.id, args.shipmentId)).returning();

  if (delivered) {
    await db.update(orders).set({ status: "completed", updatedAt: new Date() })
      .where(eq(orders.id, ship.orderId));
  }
  return updated;
}
