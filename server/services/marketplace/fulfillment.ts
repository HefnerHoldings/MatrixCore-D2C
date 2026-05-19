// Task #2763 — Modul M full leveranse: per-vendor fulfillment-ordrer.
//
// Når en kunde-ordre er opprettet via felles handlekurv splittes
// order_items pr. vendor til separate `vendor_fulfillment_orders`-rader.
// Hver vendor får én rad pr. parent-ordre med snapshot av sine linjer +
// vendor-/kommisjons-beløp. Idempotent: gjenbruker eksisterende rader
// hvis trigger kalles igjen (unique vendor_id+parent_order_id).

import { and, eq, isNotNull, inArray } from "drizzle-orm";
import type { PgTransaction } from "drizzle-orm/pg-core";
import { db } from "../../db";
import {
  orderItems,
  vendorFulfillmentOrders,
  vendorFulfillmentItems,
  type VendorFulfillmentOrder,
  type VendorFulfillmentItem,
  VENDOR_FULFILLMENT_STATUSES,
  type VendorFulfillmentStatus,
} from "@shared/schema";
import { logger } from "../../logger";

type DbLike = typeof db | PgTransaction<any, any, any>;

interface CreateInput {
  tenantId: string;
  orderId: string;
  /** Hvis transaksjon, bruk samme tx slik at fulfillment-ordrene committes atomisk med ordren. */
  tx?: DbLike;
}

export async function createFulfillmentOrdersForOrder(
  input: CreateInput,
): Promise<VendorFulfillmentOrder[]> {
  const executor: DbLike = input.tx ?? db;

  // Hent alle vendor-linjer for denne ordren.
  const lines = await executor.select({
    id: orderItems.id,
    vendorId: orderItems.vendorId,
    productName: orderItems.productName,
    sku: orderItems.sku,
    quantity: orderItems.quantity,
    vendorAmountOre: orderItems.vendorAmountOre,
    platformCommissionOre: orderItems.platformCommissionOre,
  }).from(orderItems)
    .where(and(eq(orderItems.orderId, input.orderId), isNotNull(orderItems.vendorId)));

  if (lines.length === 0) return [];

  // Grupper pr. vendor.
  const byVendor = new Map<string, typeof lines>();
  for (const l of lines) {
    if (!l.vendorId) continue;
    const arr = byVendor.get(l.vendorId) ?? [];
    arr.push(l);
    byVendor.set(l.vendorId, arr);
  }

  const created: VendorFulfillmentOrder[] = [];
  for (const [vendorId, vLines] of byVendor) {
    // Idempotent: hvis fulfillment-ordren allerede finnes for (vendor, ordre), gjenbruk den.
    const existing = await executor.select().from(vendorFulfillmentOrders).where(and(
      eq(vendorFulfillmentOrders.vendorId, vendorId),
      eq(vendorFulfillmentOrders.parentOrderId, input.orderId),
    )).limit(1);

    let fulfillment: VendorFulfillmentOrder;
    const vendorTotal = vLines.reduce((s, l) => s + (l.vendorAmountOre ?? 0), 0);
    const platformFee = vLines.reduce((s, l) => s + (l.platformCommissionOre ?? 0), 0);

    if (existing[0]) {
      fulfillment = existing[0];
    } else {
      const [inserted] = await executor.insert(vendorFulfillmentOrders).values({
        tenantId: input.tenantId,
        vendorId,
        parentOrderId: input.orderId,
        status: "pending",
        lineCount: vLines.length,
        vendorTotalOre: vendorTotal,
        platformCommissionOre: platformFee,
      } as any).returning();
      fulfillment = inserted;
    }

    // Linjer: insert med onConflictDoNothing på unique (order_item_id).
    await executor.insert(vendorFulfillmentItems).values(vLines.map((l) => ({
      fulfillmentOrderId: fulfillment.id,
      orderItemId: l.id,
      productName: l.productName,
      sku: l.sku ?? null,
      quantity: l.quantity,
      vendorAmountOre: l.vendorAmountOre ?? 0,
      platformCommissionOre: l.platformCommissionOre ?? 0,
    }))).onConflictDoNothing();

    created.push(fulfillment);
  }

  if (created.length > 0) {
    logger.info("marketplace/fulfillment", `created order=${input.orderId} vendors=${created.length}`);
  }
  return created;
}

export async function listFulfillmentForVendor(
  vendorId: string,
  opts: { status?: VendorFulfillmentStatus; limit?: number } = {},
): Promise<VendorFulfillmentOrder[]> {
  const limit = Math.min(500, Math.max(1, opts.limit ?? 100));
  const conds = opts.status
    ? and(eq(vendorFulfillmentOrders.vendorId, vendorId), eq(vendorFulfillmentOrders.status, opts.status))
    : eq(vendorFulfillmentOrders.vendorId, vendorId);
  return db.select().from(vendorFulfillmentOrders).where(conds).limit(limit);
}

export async function getFulfillmentWithItems(
  fulfillmentId: string,
  vendorId: string,
): Promise<{ fulfillment: VendorFulfillmentOrder; items: VendorFulfillmentItem[] } | null> {
  const rows = await db.select().from(vendorFulfillmentOrders).where(and(
    eq(vendorFulfillmentOrders.id, fulfillmentId),
    eq(vendorFulfillmentOrders.vendorId, vendorId),
  )).limit(1);
  if (!rows[0]) return null;
  const items = await db.select().from(vendorFulfillmentItems)
    .where(eq(vendorFulfillmentItems.fulfillmentOrderId, fulfillmentId));
  return { fulfillment: rows[0], items };
}

export async function updateFulfillmentStatus(
  fulfillmentId: string,
  vendorId: string,
  patch: {
    status?: VendorFulfillmentStatus;
    carrier?: string | null;
    trackingNumber?: string | null;
  },
): Promise<VendorFulfillmentOrder | null> {
  if (patch.status && !VENDOR_FULFILLMENT_STATUSES.includes(patch.status)) return null;
  const now = new Date();
  const update: Partial<VendorFulfillmentOrder> = { updatedAt: now };
  if (patch.status) update.status = patch.status;
  if (patch.carrier !== undefined) update.carrier = patch.carrier;
  if (patch.trackingNumber !== undefined) update.trackingNumber = patch.trackingNumber;
  if (patch.status === "shipped") update.shippedAt = now;
  if (patch.status === "delivered") update.deliveredAt = now;
  const [row] = await db.update(vendorFulfillmentOrders).set(update).where(and(
    eq(vendorFulfillmentOrders.id, fulfillmentId),
    eq(vendorFulfillmentOrders.vendorId, vendorId),
  )).returning();
  return row ?? null;
}
