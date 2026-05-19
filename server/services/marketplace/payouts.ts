// Task #2492 — Marketplace MVP-1: payout-aggregator + scheduler-trigger.
//
// `aggregateVendorPayouts` finner uavregnede order_items for et tidsrom,
// grupperer per vendor, og lagrer aggregat-rader i `vendor_payouts` med
// linjedetaljer i `vendor_payout_lines`. Linjer som allerede er knyttet
// til en payout (via unique-index på order_item_id) hoppes over —
// idempotent for scheduler-retry.
//
// `triggerVendorPayout` kaller Stripe Connect-transfer for én aggregat-rad
// med en idempotency-key avledet fra payout-id-en. Status oppdateres på
// raden + `paidAt` settes ved suksess.

import { and, eq, gte, lt, isNotNull, sql, inArray } from "drizzle-orm";
import crypto from "node:crypto";
import { db } from "../../db";
import {
  vendors,
  vendorPayouts,
  vendorPayoutLines,
  orderItems,
  orders,
  type VendorPayout,
} from "@shared/schema";
import { transferToVendor } from "./stripe-connect";
import { recordPayoutAudit } from "./audit";
import { checkVendorKyc } from "./kyc-gate";
import { logger } from "../../logger";

interface AggregateInput {
  tenantId: string;
  periodStart: Date;
  periodEnd: Date;
  triggeredBy?: string;
  /**
   * Task #2873 — hvis satt, aggregeres KUN vendors hvis
   * `payout_schedule` matcher. Brukes av scheduler for å unngå at
   * monthly-vendors får daglige payout-rader.
   */
  schedule?: "daily" | "weekly" | "monthly";
}

export interface AggregateResult {
  payouts: VendorPayout[];
  skippedReason?: string;
}

/**
 * Aggregerer alle ferdige (paid) order_items i tidsrommet pr vendor og
 * skaper en `vendor_payouts`-rad + linjer pr aggregat. Eksisterende
 * payout for samme (vendor, periode) gjenbrukes (idempotent).
 */
export async function aggregateVendorPayouts(input: AggregateInput): Promise<AggregateResult> {
  const { tenantId, periodStart, periodEnd, triggeredBy } = input;
  if (periodEnd <= periodStart) {
    return { payouts: [], skippedReason: "Ugyldig tidsrom (end <= start)" };
  }

  // Hent alle vendor-linjer i perioden som tilhører "paid"-ordrer for denne tenanten.
  const lines = await db.select({
    itemId: orderItems.id,
    orderId: orderItems.orderId,
    vendorId: orderItems.vendorId,
    vendorAmountOre: orderItems.vendorAmountOre,
    platformCommissionOre: orderItems.platformCommissionOre,
    productName: orderItems.productName,
    quantity: orderItems.quantity,
    orderTenantId: orders.tenantId,
    orderStatus: orders.status,
    orderCreatedAt: orders.createdAt,
  }).from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .where(and(
      isNotNull(orderItems.vendorId),
      eq(orders.tenantId, tenantId),
      eq(orders.status, "paid"),
      gte(orders.createdAt, periodStart),
      lt(orders.createdAt, periodEnd),
    ));

  if (lines.length === 0) return { payouts: [], skippedReason: "Ingen vendor-linjer i tidsrommet" };

  // Filtrer ut linjer som allerede er aggregert i en tidligere payout.
  const itemIds = lines.map((l) => l.itemId);
  const already = itemIds.length
    ? await db.select({ id: vendorPayoutLines.orderItemId }).from(vendorPayoutLines)
        .where(inArray(vendorPayoutLines.orderItemId, itemIds))
    : [];
  const seenItems = new Set(already.map((r) => r.id));

  // Grupper på vendor.
  const byVendor = new Map<string, typeof lines>();
  for (const l of lines) {
    if (!l.vendorId) continue;
    if (seenItems.has(l.itemId)) continue;
    if (l.vendorAmountOre === null || l.platformCommissionOre === null) continue;
    const arr = byVendor.get(l.vendorId) ?? [];
    arr.push(l);
    byVendor.set(l.vendorId, arr);
  }

  if (byVendor.size === 0) return { payouts: [], skippedReason: "Alle linjer allerede aggregert" };

  const created: VendorPayout[] = [];
  for (const [vendorId, vLines] of byVendor) {
    const vRows = await db.select().from(vendors).where(eq(vendors.id, vendorId)).limit(1);
    const vendor = vRows[0];
    if (!vendor || vendor.tenantId !== tenantId) continue;
    // Task #2873 — schedule-gate: hopp over vendors hvis payout_schedule
    // ikke matcher den schedulen scheduler kjører for. Hindrer at
    // monthly-vendors får daglige payout-rader.
    if (input.schedule && vendor.payoutSchedule !== input.schedule) continue;

    // Akkonto-modell:
    //   gross = total fakturert kunde for vendor-linjer (vendor + commission)
    //   fee   = plattform-kommisjon
    //   net   = det vendor faktisk skal få utbetalt = gross - fee
    // Refunds er out of scope MVP-1, men feltet trekkes fra net hvis det
    // settes på et senere tidspunkt.
    const vendorNet = vLines.reduce((s, l) => s + (l.vendorAmountOre ?? 0), 0);
    const feeOre = vLines.reduce((s, l) => s + (l.platformCommissionOre ?? 0), 0);
    const grossOre = vendorNet + feeOre;
    const netOre = grossOre - feeOre; // = vendorNet

    // Sjekk eksisterende aggregat for samme (vendor, periode).
    const existing = await db.select().from(vendorPayouts).where(and(
      eq(vendorPayouts.vendorId, vendorId),
      eq(vendorPayouts.periodStart, periodStart),
      eq(vendorPayouts.periodEnd, periodEnd),
    )).limit(1);

    let payout: VendorPayout;
    if (existing[0]) {
      const [updated] = await db.update(vendorPayouts).set({
        grossOre: existing[0].grossOre + grossOre,
        feeOre: existing[0].feeOre + feeOre,
        netOre: existing[0].netOre + netOre,
        lineCount: existing[0].lineCount + vLines.length,
        updatedAt: new Date(),
      }).where(eq(vendorPayouts.id, existing[0].id)).returning();
      payout = updated;
    } else {
      const [inserted] = await db.insert(vendorPayouts).values({
        tenantId,
        vendorId,
        periodStart,
        periodEnd,
        currency: vendor.payoutCurrency,
        grossOre,
        feeOre,
        netOre,
        lineCount: vLines.length,
        status: "pending",
        triggeredBy: triggeredBy ?? null,
      } as VendorPayout).returning();
      payout = inserted;
    }

    if (vLines.length > 0) {
      await db.insert(vendorPayoutLines).values(vLines.map((l) => ({
        payoutId: payout.id,
        orderItemId: l.itemId,
        orderId: l.orderId,
        vendorAmountOre: l.vendorAmountOre ?? 0,
        platformCommissionOre: l.platformCommissionOre ?? 0,
        productName: l.productName,
        quantity: l.quantity,
      }))).onConflictDoNothing();
    }

    created.push(payout);
  }

  if (triggeredBy) {
    logger.info("marketplace/payouts", `aggregated tenant=${tenantId} period=${periodStart.toISOString()}..${periodEnd.toISOString()} count=${created.length} by=${triggeredBy}`);
  }

  for (const p of created) {
    await recordPayoutAudit({
      tenantId,
      subjectKind: "vendor",
      subjectId: p.vendorId,
      payoutId: p.id,
      action: "aggregated",
      actorId: triggeredBy ?? null,
      amountOre: p.netOre,
      currency: p.currency,
      details: { lineCount: p.lineCount, periodStart: periodStart.toISOString(), periodEnd: periodEnd.toISOString() },
    });
  }

  return { payouts: created };
}

/**
 * Trigger Stripe Connect-transfer for en eksisterende pending payout.
 * Idempotent: bruker `payoutId` som basis for idempotency-key.
 */
export async function triggerVendorPayout(
  payoutId: string,
  tenantId: string,
  triggeredBy?: string,
): Promise<VendorPayout | null> {
  const rows = await db.select().from(vendorPayouts).where(and(
    eq(vendorPayouts.id, payoutId),
    eq(vendorPayouts.tenantId, tenantId),
  )).limit(1);
  const payout = rows[0];
  if (!payout) return null;
  if (payout.status === "paid" || payout.status === "processing") return payout;
  if (payout.netOre <= 0) {
    const [zeroed] = await db.update(vendorPayouts).set({
      status: "paid", paidAt: new Date(), triggeredAt: new Date(),
      triggeredBy: triggeredBy ?? null, updatedAt: new Date(),
    }).where(eq(vendorPayouts.id, payoutId)).returning();
    return zeroed;
  }

  const vRows = await db.select().from(vendors).where(eq(vendors.id, payout.vendorId)).limit(1);
  const vendor = vRows[0];
  if (!vendor) return null;

  // Task #2873 — KYC-gate blokkerer alle ikke-godkjente vendors.
  const kyc = await checkVendorKyc(vendor);
  if (!kyc.ok) {
    const [blocked] = await db.update(vendorPayouts).set({
      status: "failed", failureReason: kyc.reason ?? "KYC ikke fullført",
      updatedAt: new Date(),
    }).where(eq(vendorPayouts.id, payoutId)).returning();
    await recordPayoutAudit({
      tenantId, subjectKind: "vendor", subjectId: vendor.id, payoutId: payout.id,
      action: vendor.stripeAccountId ? "blocked_kyc" : "blocked_missing_account",
      actorId: triggeredBy ?? null, amountOre: payout.netOre, currency: payout.currency,
      reason: kyc.reason ?? null, details: { missing: kyc.missing ?? null },
    });
    return blocked;
  }

  // Mark processing før transfer for å hindre race med re-trigger.
  const idem = payout.idempotencyKey ?? `payout_${payout.id}_${crypto.randomBytes(4).toString("hex")}`;
  await db.update(vendorPayouts).set({
    status: "processing", idempotencyKey: idem, triggeredAt: new Date(),
    triggeredBy: triggeredBy ?? null, updatedAt: new Date(),
  }).where(eq(vendorPayouts.id, payoutId));

  const result = await transferToVendor({
    destinationAccountId: vendor.stripeAccountId,
    amount: payout.netOre,
    currency: payout.currency,
    idempotencyKey: idem,
    metadata: { vendor_id: vendor.id, payout_id: payout.id, tenant_id: tenantId },
  });

  const [updated] = await db.update(vendorPayouts).set({
    status: result.status === "paid" ? "paid" : result.status === "pending" ? "processing" : "failed",
    stripeTransferId: result.stripeTransferId || null,
    stripePayoutId: result.stripePayoutId,
    failureReason: result.failureReason ?? null,
    paidAt: result.status === "paid" ? new Date() : null,
    updatedAt: new Date(),
  }).where(eq(vendorPayouts.id, payoutId)).returning();

  logger.info("marketplace/payouts", `triggered payout=${payoutId} vendor=${vendor.id} status=${updated.status} mock=${result.mock} by=${triggeredBy ?? "scheduler"}`);

  await recordPayoutAudit({
    tenantId, subjectKind: "vendor", subjectId: vendor.id, payoutId: payout.id,
    action: result.status === "paid" ? "transferred" : result.status === "failed" ? "failed" : "triggered",
    actorId: triggeredBy ?? null, amountOre: payout.netOre, currency: payout.currency,
    reason: result.failureReason ?? null,
    details: { stripeTransferId: result.stripeTransferId, mock: result.mock, idempotencyKey: idem },
  });

  return updated;
}

/**
 * Listing-helper for admin/vendor-portal.
 */
export async function listPayouts(
  tenantId: string,
  vendorId?: string,
): Promise<VendorPayout[]> {
  const conds = vendorId
    ? and(eq(vendorPayouts.tenantId, tenantId), eq(vendorPayouts.vendorId, vendorId))
    : eq(vendorPayouts.tenantId, tenantId);
  return db.select().from(vendorPayouts).where(conds)
    .orderBy(sql`${vendorPayouts.createdAt} DESC`);
}

export async function getPayoutWithLines(
  payoutId: string,
  tenantId: string,
): Promise<{ payout: VendorPayout; lines: typeof vendorPayoutLines.$inferSelect[] } | null> {
  const rows = await db.select().from(vendorPayouts).where(and(
    eq(vendorPayouts.id, payoutId),
    eq(vendorPayouts.tenantId, tenantId),
  )).limit(1);
  const payout = rows[0];
  if (!payout) return null;
  const lines = await db.select().from(vendorPayoutLines)
    .where(eq(vendorPayoutLines.payoutId, payoutId));
  return { payout, lines };
}
