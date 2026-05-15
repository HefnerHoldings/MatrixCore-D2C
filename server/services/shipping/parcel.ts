import { db } from "../../db";
import { products } from "@shared/schema/intelligence";
import { orderItems } from "@shared/schema/orders";
import { inArray } from "drizzle-orm";
import { logger } from "../../logger";
import type { Parcel } from "./types";
import { resolveDefaultParcelWeightGrams } from "../auto-tuning-config";

const TAG = "Shipping/Parcel";

interface AggregatedParcel {
  parcel: Parcel;
  serviceCode: string | null;
  itemsAggregated: number;
  itemsMissingWeight: number;
}

function clampPositiveInt(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const floored = Math.floor(value);
  return floored > 0 ? floored : null;
}

export async function buildParcelForOrder(orderId: string): Promise<AggregatedParcel> {
  const items = await db.select({
    id: orderItems.id,
    productId: orderItems.productId,
    productName: orderItems.productName,
    productSlug: orderItems.productSlug,
    quantity: orderItems.quantity,
  }).from(orderItems).where(eqOrderId(orderId));

  return await aggregateFromItems(items.map((it) => ({
    productId: it.productId ?? null,
    productSlug: it.productSlug ?? null,
    quantity: it.quantity ?? 1,
    description: it.productName ?? null,
  })));
}

export async function buildParcelForItems(
  parts: Array<{ productId?: string | null; productSlug?: string | null; quantity: number; description?: string | null }>,
): Promise<AggregatedParcel> {
  return aggregateFromItems(parts);
}

async function aggregateFromItems(
  parts: Array<{ productId?: string | null; productSlug?: string | null; quantity: number; description?: string | null }>,
): Promise<AggregatedParcel> {
  const fallback = await resolveDefaultParcelWeightGrams();
  if (parts.length === 0) {
    return {
      parcel: { weightGrams: fallback },
      serviceCode: null,
      itemsAggregated: 0,
      itemsMissingWeight: 0,
    };
  }

  const productIds = Array.from(new Set(parts.map((p) => p.productId).filter((v): v is string => !!v)));
  let productMap = new Map<string, { weightGrams: number | null; lengthCm: number | null; widthCm: number | null; heightCm: number | null; shippingServiceCode: string | null }>();
  if (productIds.length > 0) {
    try {
      const rows = await db.select({
        id: products.id,
        weightGrams: products.weightGrams,
        lengthCm: products.lengthCm,
        widthCm: products.widthCm,
        heightCm: products.heightCm,
        shippingServiceCode: products.shippingServiceCode,
      }).from(products).where(inArray(products.id, productIds));
      for (const row of rows) {
        productMap.set(row.id, {
          weightGrams: row.weightGrams ?? null,
          lengthCm: row.lengthCm ?? null,
          widthCm: row.widthCm ?? null,
          heightCm: row.heightCm ?? null,
          shippingServiceCode: row.shippingServiceCode ?? null,
        });
      }
    } catch (err) {
      logger.warn(TAG, "produkt-oppslag feilet — bruker fallback-vekt", { error: String(err) });
    }
  }

  let totalWeight = 0;
  let itemsMissingWeight = 0;
  let itemsAggregated = 0;
  let maxLength = 0;
  let maxWidth = 0;
  let totalHeight = 0;
  let serviceCode: string | null = null;
  const descriptions: string[] = [];

  for (const part of parts) {
    const qty = Math.max(1, Math.floor(part.quantity ?? 1));
    const product = part.productId ? productMap.get(part.productId) : undefined;
    const w = clampPositiveInt(product?.weightGrams);
    if (w === null) {
      itemsMissingWeight += qty;
      totalWeight += fallback * qty;
    } else {
      totalWeight += w * qty;
      itemsAggregated += qty;
    }
    const lc = clampPositiveInt(product?.lengthCm);
    const wc = clampPositiveInt(product?.widthCm);
    const hc = clampPositiveInt(product?.heightCm);
    if (lc) maxLength = Math.max(maxLength, lc);
    if (wc) maxWidth = Math.max(maxWidth, wc);
    if (hc) totalHeight += hc * qty;
    if (!serviceCode && product?.shippingServiceCode) serviceCode = product.shippingServiceCode;
    if (part.description) descriptions.push(part.description);
  }

  const parcel: Parcel = {
    weightGrams: Math.max(1, Math.round(totalWeight)),
    lengthCm: maxLength > 0 ? maxLength : undefined,
    widthCm: maxWidth > 0 ? maxWidth : undefined,
    heightCm: totalHeight > 0 ? totalHeight : undefined,
    description: descriptions.length > 0 ? descriptions.slice(0, 3).join(", ") : undefined,
  };

  return { parcel, serviceCode, itemsAggregated, itemsMissingWeight };
}

import { eq } from "drizzle-orm";
function eqOrderId(orderId: string) {
  return eq(orderItems.orderId, orderId);
}
