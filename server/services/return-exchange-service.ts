// Task #2007 (RR-5) — Bytte-flyt. Når en retur av type 'bytt' godkjennes
// (eller admin trigger manuelt), oppretter vi et draft_order
// (sales_offers) som "ny ordre"-placeholder koblet til retur-saken.
// Når inspektøren setter as_new krediteres returen mens den nye ordren
// debiteres; selve regnskaps-koblingen håndteres senere i RR-3-pipen.

import { db } from "../db";
import { eq } from "drizzle-orm";
import { withdrawalRequests, salesOffers, orders, customers, products } from "@shared/schema";
import { logger } from "../logger";
import { ensureReturnExchangeColumns } from "./return-exchange-ensure";
import { computeOfferTotals } from "./sales/offers";
import { randomBytes } from "node:crypto";

const TAG = "ReturnExchangeService";

export interface CreateExchangeOrderInput {
  withdrawalId: string;
  variantId?: string | null;
  unitPriceExVatOre?: number | null;
  productName?: string | null;
  adminUserId?: string | null;
}

export interface CreateExchangeOrderResult {
  offerId: string;
  withdrawalId: string;
  variantId: string | null;
  totalIncVatOre: number;
}

interface OfferLine {
  sku: string | null;
  productSlug: string | null;
  productName: string;
  qty: number;
  unitPriceExVat: number;
  vatRate: number;
}

export async function createExchangeOrder(
  input: CreateExchangeOrderInput,
): Promise<CreateExchangeOrderResult> {
  await ensureReturnExchangeColumns();

  const [w] = await db
    .select()
    .from(withdrawalRequests)
    .where(eq(withdrawalRequests.id, input.withdrawalId))
    .limit(1);
  if (!w) throw new Error("withdrawal_not_found");
  if (w.exchangeOrderId) {
    return {
      offerId: w.exchangeOrderId,
      withdrawalId: w.id,
      variantId: w.exchangeRequestedVariantId ?? null,
      totalIncVatOre: 0,
    };
  }

  const [order] = await db.select().from(orders).where(eq(orders.id, w.orderId)).limit(1);
  if (!order) throw new Error("order_not_found");
  const customer = w.customerId
    ? (await db.select().from(customers).where(eq(customers.id, w.customerId)).limit(1))[0]
    : undefined;

  const variantId = input.variantId ?? w.exchangeRequestedVariantId ?? null;

  let priceExVat = input.unitPriceExVatOre ?? null;
  let productName = input.productName ?? null;
  let productSlug: string | null = null;
  if (variantId && (!priceExVat || !productName)) {
    try {
      const [p] = await db.select().from(products).where(eq(products.id, variantId)).limit(1);
      if (p) {
        productName = productName ?? p.name ?? "Bytte-produkt";
        productSlug = p.slug ?? null;
        if (!priceExVat) {
          const grossOre = Number(p.basePriceOre ?? 0) || 0;
          priceExVat = Math.round(grossOre / 1.25);
        }
      }
    } catch (err) {
      logger.warn(TAG, "kunne ikke hente produkt-info", { variantId, err: String(err) });
    }
  }

  const lines: OfferLine[] = [
    {
      sku: variantId ?? null,
      productSlug,
      productName: productName ?? "Bytte-produkt (placeholder)",
      qty: 1,
      unitPriceExVat: priceExVat ?? 0,
      vatRate: 25,
    },
  ];
  const totals = computeOfferTotals(lines);

  const customerName =
    [customer?.firstName, customer?.lastName].filter(Boolean).join(" ").trim() ||
    [order.firstName, order.lastName].filter(Boolean).join(" ").trim() ||
    "Bytte-kunde";
  const customerEmail = customer?.email ?? order.email ?? null;
  const customerPhone = customer?.phone ?? order.phone ?? null;
  const countryCode = order.countryCode ?? "NO";

  const [offer] = await db
    .insert(salesOffers)
    .values({
      token: randomBytes(16).toString("hex"),
      customerId: w.customerId ?? null,
      customerName,
      customerEmail,
      customerPhone,
      customerCountryCode: countryCode,
      frontId: w.frontId ?? null,
      kind: "draft_order",
      status: "draft",
      lines,
      subtotalExVat: totals.subtotalExVat,
      vatTotal: totals.vatTotal,
      totalIncVat: totals.totalIncVat,
      currency: "NOK",
      vatTreatment: "standard",
      paymentMethod: "invoice",
      paymentTerms: "net14",
      notes: `Bytte-ordre koblet til retur ${w.id}`,
      internalNotes: `withdrawal_id=${w.id} original_order=${w.orderId}`,
      createdBy: input.adminUserId ?? null,
    })
    .returning();

  await db
    .update(withdrawalRequests)
    .set({
      exchangeOrderId: offer.id,
      exchangeRequestedVariantId: variantId,
      updatedAt: new Date(),
    })
    .where(eq(withdrawalRequests.id, w.id));

  logger.info(TAG, "bytte-ordre opprettet", {
    withdrawalId: w.id,
    offerId: offer.id,
    variantId,
  });

  return {
    offerId: offer.id,
    withdrawalId: w.id,
    variantId,
    totalIncVatOre: totals.totalIncVat,
  };
}
