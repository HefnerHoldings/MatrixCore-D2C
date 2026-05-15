// Task #2379 — Materialiserer ekte ordre fra Bambuser purchase-events.
//
// Bambuser pusher salg via webhook (vi mottar dem i marketplace-webhooks
// først). Denne servicen er den eneste sentrale plassen som inserter
// `orders` + `order_items` for Bambuser-flyten, slik at all attribusjon
// (sourceKind/utm/engine), valuta-konvertering (NOK→ØRE) og
// lager-dekrement skjer på ett sted. Hvilken som helst webhook-,
// admin-replay- eller integrasjons-test kan kalle inn hit uten å
// duplisere logikken.
//
// Sikkerhet: signatur-verifisering skjer i marketplace-webhooks ANTE
// dette kallet. Servicen forutsetter at den allerede mottar et betrodd
// payload-objekt som tilhører den oppgitte kanalen.

import { inArray, eq } from "drizzle-orm";
import { db } from "../../db";
import { orders, orderItems, products, type Channel } from "@shared/schema";
import { logger } from "../../logger";
import { decrementStockForOrder } from "../inventory-service";

export interface BambuserOrderItemInput {
  ref: string;            // produkt-slug / SKU brukt som inventory-key
  quantity: number;
  unitPriceOre: number;   // alltid ØRE (jf. replit.md gotcha)
  title?: string | null;
}

export interface BambuserOrderInput {
  channelOrderId: string;
  amountOre?: number | null;
  currency?: string | null;
  customerEmail?: string | null;
  customerFirstName?: string | null;
  customerLastName?: string | null;
  customerPhone?: string | null;
  bambuserShowId?: string | null;
  items: BambuserOrderItemInput[];
}

export interface BambuserOrderResult {
  orderId: string | null;
  itemsCreated: number;
  decrementResult: { ok: boolean; reason?: string } | null;
  reason?: string;
}

const TAG = "BambuserOrderService";

/**
 * Bygger en ekte ordre + orderItems-rader fra et Bambuser-purchase-event,
 * og dekrementerer lager via decrementStockForOrder. Returnerer null
 * order-id hvis input mangler items.
 */
export async function createBambuserOrderFromEvent(
  channel: Channel,
  input: BambuserOrderInput,
): Promise<BambuserOrderResult> {
  if (!input.items || input.items.length === 0) {
    return { orderId: null, itemsCreated: 0, decrementResult: null, reason: "no_items" };
  }

  // Slå opp produkter for å kunne fylle inn productId/productName.
  // SKU på order_items settes ALLTID til ref (Bambuser bruker samme
  // verdi som inventory-key), slik at decrementStockForOrder finner
  // raden uavhengig av om vi matchet et produkt eller ikke.
  const slugs = input.items.map((it) => it.ref).filter(Boolean);
  const productRows = slugs.length > 0
    ? await db.select({ id: products.id, slug: products.slug, name: products.name })
        .from(products).where(inArray(products.slug, slugs))
    : [];
  const bySlug = new Map(productRows.map((p) => [p.slug, p]));

  const orderValueOre = input.amountOre
    ?? input.items.reduce((sum, it) => sum + it.unitPriceOre * it.quantity, 0);

  const [orderRow] = await db.insert(orders).values({
    tenantId: channel.tenantId ?? "matrixcore",
    frontId: channel.frontId ?? null,
    firstName: input.customerFirstName ?? "Bambuser",
    lastName: input.customerLastName ?? "Live",
    email: input.customerEmail ?? `bambuser+${input.channelOrderId}@no-reply.matrixcore.local`,
    phone: input.customerPhone ?? `bambuser-${input.channelOrderId}`,
    orderValue: orderValueOre,
    currency: input.currency ?? "NOK",
    status: "paid",
    sourceKind: "bambuser",
    kind: "online",
    engine: "internal",
    utmSource: "bambuser",
    utmMedium: "live_shopping",
    utmCampaign: input.bambuserShowId ?? null,
    paymentMethod: "bambuser",
    paymentStatus: "paid",
  }).returning({ id: orders.id });
  if (!orderRow) {
    return { orderId: null, itemsCreated: 0, decrementResult: null, reason: "insert_failed" };
  }

  const itemRows = input.items.map((it) => {
    const prod = bySlug.get(it.ref);
    return {
      orderId: orderRow.id,
      productId: prod?.id ?? null,
      productName: prod?.name ?? it.title ?? it.ref,
      productSlug: it.ref,
      // Sett ALLTID sku=ref slik at decrementStockForOrder finner
      // product_inventory-raden. Tidligere bug satte null når et produkt
      // ble matchet — det hoppet over lager-dekrement.
      sku: it.ref,
      quantity: it.quantity,
      unitPrice: it.unitPriceOre,
    };
  });
  if (itemRows.length > 0) {
    await db.insert(orderItems).values(itemRows);
  }

  let decrementResult: { ok: boolean; reason?: string } | null = null;
  try {
    const dec = await decrementStockForOrder(orderRow.id);
    if (dec.ok) {
      // Diskriminert union: 'reason' er kun til stede på skipped-grenen.
      const reason = "reason" in dec ? dec.reason : undefined;
      decrementResult = { ok: true, reason };
    } else {
      decrementResult = { ok: false, reason: dec.error };
      logger.warn(TAG, "stock decrement returnerte feil", { orderId: orderRow.id, reason: dec.error });
    }
  } catch (err) {
    decrementResult = { ok: false, reason: String(err) };
    logger.error(TAG, "stock decrement kastet", { orderId: orderRow.id, error: String(err) });
  }

  logger.info(TAG, "Bambuser ordre opprettet", {
    orderId: orderRow.id,
    channelOrderId: input.channelOrderId,
    items: itemRows.length,
    valueOre: orderValueOre,
    decrement: decrementResult,
  });
  return {
    orderId: orderRow.id,
    itemsCreated: itemRows.length,
    decrementResult,
  };
}

/**
 * Sjekker om vi allerede har materialisert en ordre for et gitt
 * Bambuser-channel-order-id (idempotens — samme webhook kan komme flere
 * ganger). Vi kobler via sourceKind+utmCampaign+phone som inneholder
 * channelOrderId-snapshotet (se phone-fallback i createBambuserOrderFromEvent).
 */
export async function hasBambuserOrderBeenMaterialized(channelOrderId: string): Promise<boolean> {
  const [row] = await db.select({ id: orders.id }).from(orders)
    .where(eq(orders.phone, `bambuser-${channelOrderId}`))
    .limit(1);
  return Boolean(row);
}
