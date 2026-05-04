// Admin-API for angrerett-saker — Task #224 (T3). Brukes av
// Returbehandling-skjermen (admin-shell). Liste, detalj, godkjenn,
// avslå, og marker som refundert. Alle beslutninger speiles til kunden
// som e-post via EmailDispatcher.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { eq, desc, and, inArray, sql } from "drizzle-orm";
import {
  withdrawalRequests, orders, customers, customerDocuments, fronts,
  shipmentTrackingEvents,
} from "@shared/schema";
import { asc } from "drizzle-orm";
import { requireAdmin } from "../auth";
import { sendOrderEmail } from "../services/email/dispatcher";
import { buildSingleAmountVar } from "../email";
import { logger } from "../logger";

const TAG = "WithdrawalsAdmin";

export function registerWithdrawalsAdminRoutes(app: Express): void {
  // GET /api/admin/withdrawals — listing med filtre.
  app.get("/api/admin/withdrawals", requireAdmin, async (req: Request, res: Response) => {
    try {
      const status = (req.query.status as string | undefined)?.split(",").filter(Boolean);
      const frontId = req.query.frontId as string | undefined;
      const limit = Math.min(parseInt((req.query.limit as string) ?? "100", 10), 500);

      const conds = [];
      if (status && status.length > 0) conds.push(inArray(withdrawalRequests.status, status));
      if (frontId) conds.push(eq(withdrawalRequests.frontId, frontId));

      const rows = await db
        .select({
          withdrawal: withdrawalRequests,
          order: orders,
          customer: customers,
          front: fronts,
        })
        .from(withdrawalRequests)
        .leftJoin(orders, eq(orders.id, withdrawalRequests.orderId))
        .leftJoin(customers, eq(customers.id, withdrawalRequests.customerId))
        .leftJoin(fronts, eq(fronts.id, withdrawalRequests.frontId))
        .where(conds.length > 0 ? and(...conds) : undefined)
        .orderBy(desc(withdrawalRequests.requestedAt))
        .limit(limit);

      res.json({ withdrawals: rows });
    } catch (err: unknown) {
      logger.error(TAG, "list failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // GET /api/admin/withdrawals/:id — detalj inkl. dokumenter.
  app.get("/api/admin/withdrawals/:id", requireAdmin, async (req, res) => {
    try {
      const [row] = await db.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, req.params.id)).limit(1);
      if (!row) { res.status(404).json({ error: "not found" }); return; }
      const [order] = await db.select().from(orders).where(eq(orders.id, row.orderId)).limit(1);
      const customer = row.customerId
        ? (await db.select().from(customers).where(eq(customers.id, row.customerId)).limit(1))[0]
        : null;
      const docs = await db.select().from(customerDocuments).where(eq(customerDocuments.relatedOrderId, row.orderId)).orderBy(desc(customerDocuments.createdAt));
      // Task #615 — tracking-events for retur-pakka.
      const events = await db.select().from(shipmentTrackingEvents)
        .where(and(
          eq(shipmentTrackingEvents.subjectType, "withdrawal"),
          eq(shipmentTrackingEvents.subjectId, row.id),
        ))
        .orderBy(asc(shipmentTrackingEvents.occurredAt));
      res.json({
        withdrawal: row,
        order,
        customer,
        documents: docs,
        events: events.map((ev) => ({
          type: ev.type,
          status: ev.status,
          occurredAt: ev.occurredAt,
          location: ev.location,
          description: ev.description,
        })),
      });
    } catch (err: unknown) {
      logger.error(TAG, "detail failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // PATCH /api/admin/withdrawals/:id — godkjenn/avslå/marker refundert.
  const patchSchema = z.object({
    action: z.enum(["approve", "reject", "mark_refunded"]),
    adminNote: z.string().max(2000).optional(),
    rejectionReason: z.string().max(2000).optional(),
    refundAmount: z.number().int().min(0).optional(),
    refundReference: z.string().max(200).optional(),
  });
  app.patch("/api/admin/withdrawals/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = patchSchema.safeParse(req.body ?? {});
      if (!parsed.success) { res.status(400).json({ error: "Ugyldig request", details: parsed.error.format() }); return; }

      const [row] = await db.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, req.params.id)).limit(1);
      if (!row) { res.status(404).json({ error: "not found" }); return; }

      const updates: Record<string, unknown> = { adminNote: parsed.data.adminNote ?? row.adminNote, updatedAt: new Date() };
      let emailKind: "withdrawal_approved" | "withdrawal_rejected" | "refund_receipt" | null = null;
      let extraVars: Record<string, string> = {};
      // Refusjons-beløp i øre (minor units). Brukes nedenfor til å bygge
      // både den gamle `refundAmount`-strengen og — Task #935 — den
      // valuta-aware `refundAmountFormatted` etter at vi har lastet ordren.
      let refundAmountMinor: number | null = null;

      if (parsed.data.action === "approve") {
        if (row.status === "pending") updates.status = "approved";
        emailKind = "withdrawal_approved";
        refundAmountMinor = parsed.data.refundAmount ?? null;
        extraVars.refundAmount = refundAmountMinor !== null
          ? (refundAmountMinor / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          : "";
      } else if (parsed.data.action === "reject") {
        if (row.status === "pending") updates.status = "rejected";
        emailKind = "withdrawal_rejected";
        extraVars.rejectionReason = parsed.data.rejectionReason ?? parsed.data.adminNote ?? "Saken oppfyller ikke vilkårene for angrerett.";
      } else if (parsed.data.action === "mark_refunded") {
        updates.status = "refunded";
        updates.refundedAt = new Date();
        if (parsed.data.refundAmount) updates.refundAmount = parsed.data.refundAmount;
        if (parsed.data.refundReference) updates.refundReference = parsed.data.refundReference;
        emailKind = "refund_receipt";
        refundAmountMinor = parsed.data.refundAmount ?? 0;
        extraVars.refundAmount = (refundAmountMinor / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        extraVars.refundReference = parsed.data.refundReference ?? "";
      }

      const [updated] = await db.update(withdrawalRequests).set(updates).where(eq(withdrawalRequests.id, row.id)).returning();

      if (emailKind) {
        // Task #935 — bygg valuta-aware `refundAmountFormatted` ved å
        // lese ordrens displayCurrency / displayLocale. Dette speiler
        // hva kunden så i kassen så kvitterings-eposten matcher
        // takk-siden og order_confirmation. Vi setter alltid feltet for
        // approved/receipt-kindene (selv om refundAmount mangler — da
        // til tom streng) så defaultmalens {{refundAmountFormatted}}
        // aldri rendres uinterpolert.
        if (emailKind === "withdrawal_approved" || emailKind === "refund_receipt") {
          if (refundAmountMinor !== null) {
            try {
              const [order] = await db.select().from(orders).where(eq(orders.id, row.orderId)).limit(1);
              const baseCcy = order?.currency ?? "NOK";
              const displayCcy = order?.displayCurrency ?? null;
              const displayLocale = order?.displayLocale ?? "nb-NO";
              extraVars.refundAmountFormatted = await buildSingleAmountVar({
                amountMinor: refundAmountMinor,
                orderCurrency: baseCcy,
                displayCurrency: displayCcy,
                locale: displayLocale,
              });
            } catch (err: unknown) {
              logger.warn(TAG, "refundAmountFormatted build failed", { withdrawalId: row.id, error: String(err) });
              extraVars.refundAmountFormatted = extraVars.refundAmount ? `kr ${extraVars.refundAmount}` : "";
            }
          } else {
            extraVars.refundAmountFormatted = "";
          }
        }

        try {
          await sendOrderEmail({
            kind: emailKind,
            orderId: row.orderId,
            variables: extraVars,
          });
        } catch (err: unknown) {
          logger.error(TAG, `${emailKind} email failed`, { withdrawalId: row.id, error: String(err) });
        }
      }

      res.json({ withdrawal: updated });
    } catch (err: unknown) {
      logger.error(TAG, "patch failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // POST /api/admin/withdrawals/:id/retry-label — Task #611. Brukes når
  // returlapp-bestillingen feilet under create-flyt eller når PostNord/
  // Bring var nede. Idempotent: returnerer eksisterende label hvis vi
  // allerede har en trackingNumber på raden.
  app.post("/api/admin/withdrawals/:id/retry-label", requireAdmin, async (req, res) => {
    try {
      const [row] = await db.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, req.params.id)).limit(1);
      if (!row) { res.status(404).json({ error: "not found" }); return; }
      if (row.trackingNumber && row.shippingLabelUrl && row.carrierState !== "label_failed") {
        res.json({ withdrawal: row, retried: false, reason: "already_issued" });
        return;
      }
      const [order] = await db.select().from(orders).where(eq(orders.id, row.orderId)).limit(1);
      if (!order) { res.status(409).json({ error: "Tilknyttet ordre finnes ikke" }); return; }

      const { shippingService, getDefaultFromAddress, getDefaultCarrier, orderAddressToShippingAddress } = await import("../services/shipping");
      const toAddress = orderAddressToShippingAddress(order);
      if (!toAddress) {
        await db.update(withdrawalRequests).set({ carrierState: "label_failed", carrierUpdatedAt: new Date() }).where(eq(withdrawalRequests.id, row.id));
        res.status(409).json({ error: "Ordren mangler leveringsadresse" });
        return;
      }
      const carrier = (row.carrier as "postnord" | "bring" | null) ?? getDefaultCarrier();
      const safeCarrier: "postnord" | "bring" = carrier === "bring" ? "bring" : "postnord";
      try {
        const label = await shippingService.createLabel({
          carrier: safeCarrier,
          fromAddress: toAddress,
          toAddress: getDefaultFromAddress(),
          parcel: { weightGrams: 500, description: "Retur" },
          reference: `ret-${row.id}-r${Date.now()}`,
          isReturn: true,
        });
        const [updated] = await db.update(withdrawalRequests).set({
          shippingLabelId: label.labelId,
          shippingLabelUrl: label.labelUrl,
          trackingNumber: label.trackingNumber,
          carrier: label.carrier,
          carrierState: label.isStub ? "label_issued_stub" : "label_issued",
          carrierUpdatedAt: new Date(),
          updatedAt: new Date(),
        }).where(eq(withdrawalRequests.id, row.id)).returning();
        res.json({ withdrawal: updated, retried: true, isStub: label.isStub });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        await db.update(withdrawalRequests).set({ carrierState: "label_failed", carrierUpdatedAt: new Date() }).where(eq(withdrawalRequests.id, row.id));
        logger.error(TAG, "retry label failed", { withdrawalId: row.id, error: message });
        res.status(502).json({ error: "Kunne ikke bestille fraktlapp", detail: message });
      }
    } catch (err: unknown) {
      logger.error(TAG, "retry-label failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });
}
