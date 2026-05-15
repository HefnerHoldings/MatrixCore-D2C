// Task #2441 (Kategori D) — Konverter b2b_quote til ordre.
//
// Bruker eksisterende `orders`-tabell. Vi setter:
//   - kind = 'b2b'
//   - currency = quote.currency
//   - orderValue = quote.totalOre (ØRE)
//   - paymentMethod = 'invoice' (B2B betales via faktura)
//   - status = 'pending'
//   - paymentStatus = 'pending'
// Etter opprettelse oppdaterer vi quote: status='converted', convertedOrderId.
// `orders` har INGEN `updated_at`-kolonne — derfor setter vi den ikke.

import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import {
  b2bQuotes,
  b2bQuoteLines,
  businessAccounts,
  customers,
  orders,
  rfqRequests,
  unifiedPriceLists,
  unifiedPriceListItems,
  unifiedPriceListAssignments,
} from "@shared/schema";
import { writeRfqAudit } from "./rfq-audit";

export interface ConvertQuoteInput {
  quoteId: string;
  tenantId: string;
  shippingAddress?: { address?: string; zipCode?: string; city?: string; country?: string } | null;
  purchaseOrderRef?: string | null;
  actorUserId?: string | null;
  actorCustomerId?: string | null;
}

export interface ConvertQuoteResult {
  orderId: string;
  orderValueOre: number;
  currency: string;
}

export async function convertQuoteToOrder(input: ConvertQuoteInput): Promise<ConvertQuoteResult> {
  const [quote] = await db.select().from(b2bQuotes)
    .where(and(eq(b2bQuotes.id, input.quoteId), eq(b2bQuotes.tenantId, input.tenantId)))
    .limit(1);
  if (!quote) throw new Error("Tilbud ikke funnet");
  if (quote.status === "converted" && quote.convertedOrderId) {
    return { orderId: quote.convertedOrderId, orderValueOre: quote.totalOre, currency: quote.currency };
  }
  if (!["accepted", "sent", "viewed"].includes(quote.status)) {
    throw new Error(`Tilbud kan ikke konverteres fra status '${quote.status}'`);
  }

  const lines = await db.select().from(b2bQuoteLines)
    .where(eq(b2bQuoteLines.quoteId, quote.id));
  if (lines.length === 0) throw new Error("Tilbudet har ingen linjer");

  let businessAccount: typeof businessAccounts.$inferSelect | null = null;
  if (quote.businessAccountId) {
    const [acct] = await db.select().from(businessAccounts)
      .where(and(eq(businessAccounts.id, quote.businessAccountId), eq(businessAccounts.tenantId, input.tenantId)))
      .limit(1);
    if (!acct) throw new Error("Bedriftskonto tilhører ikke samme tenant som tilbudet");
    businessAccount = acct;
  }
  let firstName = "B2B";
  let lastName = businessAccount?.name ?? "Kunde";
  let email = businessAccount?.billingEmail ?? "";
  let phone = "";
  if (quote.customerId) {
    const [cust] = await db.select().from(customers)
      .where(and(eq(customers.id, quote.customerId), eq(customers.tenantId, input.tenantId)))
      .limit(1);
    if (cust) {
      firstName = cust.firstName ?? firstName;
      lastName = cust.lastName ?? cust.companyName ?? lastName;
      email = cust.email ?? email;
      phone = cust.phone ?? phone;
    }
  }
  if (!email) {
    throw new Error("Mangler e-post på kunde/bedriftskonto for ordre-opprettelse");
  }

  const billing = (businessAccount?.billingAddress ?? {}) as Record<string, unknown>;
  const addr = input.shippingAddress ?? {};
  const address = (addr.address ?? billing.address ?? null) as string | null;
  const zipCode = (addr.zipCode ?? billing.zipCode ?? billing.zip ?? null) as string | null;
  const city = (addr.city ?? billing.city ?? null) as string | null;
  const country = (addr.country ?? billing.country ?? "NO") as string;

  const totalQty = lines.reduce((s, l) => s + l.quantity, 0);

  const orderId = await db.transaction(async (tx) => {
    const [created] = await tx.insert(orders).values({
      tenantId: input.tenantId,
      firstName,
      lastName,
      email,
      phone: phone || "",
      address,
      zipCode,
      city,
      countryCode: country,
      orderValue: quote.totalOre,
      currency: quote.currency,
      status: "pending",
      paymentStatus: "pending",
      paymentMethod: "invoice",
      kind: "b2b",
      engine: "internal",
      customerId: quote.customerId ?? null,
      orgNumber: businessAccount?.orgNumber ?? null,
      sourcePlatform: "b2b_quote",
      sourceId: quote.quoteNumber,
      internalNote: input.purchaseOrderRef ? `PO: ${input.purchaseOrderRef}` : null,
    }).returning({ id: orders.id });

    await tx.update(b2bQuotes)
      .set({
        status: "converted",
        convertedOrderId: created.id,
        acceptedAt: quote.acceptedAt ?? new Date(),
        updatedAt: new Date(),
      })
      .where(eq(b2bQuotes.id, quote.id));

    return created.id;
  });

  await writeRfqAudit({
    tenantId: input.tenantId,
    quoteId: quote.id,
    action: "quote.converted_to_order",
    actorUserId: input.actorUserId ?? null,
    actorCustomerId: input.actorCustomerId ?? null,
    details: { orderId, orderValueOre: quote.totalOre, currency: quote.currency, totalQty },
  });

  // Hvis tilbudet stammer fra en RFQ, opprett en kontrakts-prisliste i den
  // unified pricing-modellen så fremtidige ordre fra samme bedriftskonto
  // får samme priser. legacy_source='rfq' lar oss spore opphavet.
  try {
    const [rfq] = await db.select({ id: rfqRequests.id, rfqNumber: rfqRequests.rfqNumber })
      .from(rfqRequests)
      .where(and(eq(rfqRequests.quoteId, quote.id), eq(rfqRequests.tenantId, input.tenantId)))
      .limit(1);
    if (rfq && quote.businessAccountId) {
      const itemsWithProduct = lines.filter((l) => l.productId);
      if (itemsWithProduct.length > 0) {
        const validUntil = quote.validUntil ?? null;
        await db.transaction(async (tx) => {
          const [list] = await tx.insert(unifiedPriceLists).values({
            tenantId: input.tenantId,
            name: `RFQ ${rfq.rfqNumber} → ${quote.quoteNumber}`,
            currency: quote.currency,
            channel: "b2b",
            priority: 50,
            defaultDiscountPct: 0,
            effectiveFrom: new Date(),
            effectiveTo: validUntil,
            active: true,
            legacySource: "rfq",
            legacySourceId: rfq.id,
            createdBy: input.actorUserId ?? null,
          }).returning({ id: unifiedPriceLists.id });

          await tx.insert(unifiedPriceListItems).values(
            itemsWithProduct.map((l) => ({
              priceListId: list.id,
              productId: l.productId!,
              variantId: l.variantId ?? null,
              sku: l.sku ?? null,
              productName: l.description,
              priceOre: l.unitPriceOre,
              minQuantity: 1,
              fulfillmentMethod: "all" as const,
              effectiveFrom: new Date(),
              effectiveTo: validUntil,
            })),
          );

          await tx.insert(unifiedPriceListAssignments).values({
            priceListId: list.id,
            businessAccountId: quote.businessAccountId,
            priority: 50,
            effectiveFrom: new Date(),
            effectiveTo: validUntil,
            notes: `Auto-opprettet fra RFQ ${rfq.rfqNumber}`,
          });
        });
        await writeRfqAudit({
          tenantId: input.tenantId,
          rfqId: rfq.id,
          quoteId: quote.id,
          action: "rfq.unified_price_list_created",
          actorUserId: input.actorUserId ?? null,
          details: { businessAccountId: quote.businessAccountId, lines: itemsWithProduct.length },
        });
      }
    }
  } catch (err) {
    // Ikke-fatalt: ordren er allerede opprettet. Logg for ettersyn.
    const { logger } = await import("../../logger");
    logger.warn("[quote-conversion] unified-price-list-opprettelse feilet", { err: (err as Error).message, quoteId: quote.id });
  }

  return { orderId, orderValueOre: quote.totalOre, currency: quote.currency };
}
