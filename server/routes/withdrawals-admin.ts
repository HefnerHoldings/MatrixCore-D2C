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
} from "@shared/schema";
import { requireAdmin } from "../auth";
import { sendOrderEmail } from "../services/email/dispatcher";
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
      res.json({ withdrawal: row, order, customer, documents: docs });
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

      if (parsed.data.action === "approve") {
        if (row.status === "pending") updates.status = "approved";
        emailKind = "withdrawal_approved";
        extraVars.refundAmount = parsed.data.refundAmount
          ? (parsed.data.refundAmount / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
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
        extraVars.refundAmount = parsed.data.refundAmount
          ? (parsed.data.refundAmount / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          : "0,00";
        extraVars.refundReference = parsed.data.refundReference ?? "";
      }

      const [updated] = await db.update(withdrawalRequests).set(updates).where(eq(withdrawalRequests.id, row.id)).returning();

      if (emailKind) {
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
}
