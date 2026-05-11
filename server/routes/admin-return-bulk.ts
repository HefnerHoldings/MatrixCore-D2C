// Task #2007 (RR-5) — Bulk-handlinger for retur-saker. Støtter
// dry-run (preview-aggregat) + faktisk kjøring av godkjenn/avslå/
// marker-mottatt på N saker. CSV-eksport av valgte rader leveres
// som streaming text/csv.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { eq, inArray, and } from "drizzle-orm";
import { withdrawalRequests, orders, customers } from "@shared/schema";
import { requireAdmin } from "../auth";
import { logAudit } from "../audit";
import { logger } from "../logger";

const TAG = "AdminReturnBulk";

const ACTIONS = ["approve", "reject", "mark_inspecting", "mark_refunded"] as const;
type Action = (typeof ACTIONS)[number];

const bulkSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(200),
  action: z.enum(ACTIONS),
  dryRun: z.boolean().optional().default(false),
  reason: z.string().max(1000).nullable().optional(),
});

const STATUS_BY_ACTION: Record<Action, string> = {
  approve: "approved",
  reject: "rejected",
  mark_inspecting: "received",
  mark_refunded: "refunded",
};

export function registerAdminReturnBulkRoutes(app: Express): void {
  app.post("/api/admin/withdrawals/bulk", requireAdmin, async (req: Request, res: Response) => {
    const parsed = bulkSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }
    const { ids, action, dryRun, reason } = parsed.data;
    const rows = await db.select().from(withdrawalRequests).where(inArray(withdrawalRequests.id, ids));
    const skipped: Array<{ id: string; reason: string }> = [];
    const targets: typeof rows = [];
    for (const r of rows) {
      if (r.status === STATUS_BY_ACTION[action]) {
        skipped.push({ id: r.id, reason: "already_in_state" });
        continue;
      }
      if (action === "mark_refunded" && r.status !== "received") {
        skipped.push({ id: r.id, reason: "not_received_yet" });
        continue;
      }
      targets.push(r);
    }
    const totalProposedOre = targets.reduce((s, r) => s + Number(r.proposedRefundAmount ?? 0), 0);
    if (dryRun) {
      return res.json({
        dryRun: true,
        action,
        targetCount: targets.length,
        skippedCount: skipped.length,
        totalProposedOre,
        targetIds: targets.map((r) => r.id),
        skipped,
      });
    }
    let processed = 0;
    for (const r of targets) {
      try {
        const updates: Record<string, unknown> = {
          status: STATUS_BY_ACTION[action],
          updatedAt: new Date(),
        };
        if (action === "mark_refunded") {
          updates.refundedAt = new Date();
          updates.refundAmount = Number(r.proposedRefundAmount ?? 0);
        }
        if (reason) updates.adminNote = `${r.adminNote ?? ""}\n[bulk:${action}] ${reason}`.trim();
        await db.update(withdrawalRequests).set(updates).where(eq(withdrawalRequests.id, r.id));
        await logAudit(req, `withdrawal.bulk_${action}`, "withdrawal_request", r.id, {
          previousStatus: r.status,
          reason: reason ?? null,
        });
        processed += 1;
      } catch (err) {
        logger.warn(TAG, "bulk-update feilet for én rad", { id: r.id, err: String(err) });
        skipped.push({ id: r.id, reason: "update_failed" });
      }
    }
    return res.json({
      dryRun: false,
      action,
      processed,
      skippedCount: skipped.length,
      totalProposedOre,
      skipped,
    });
  });

  // Task #2007 (RR-5) — støtter både POST (JSON) og GET (?ids=a,b,c)
  // slik at klienten kan bruke window.open() for nedlasting.
  const bulkExportHandler = async (req: Request, res: Response) => {
    let ids: string[] = [];
    if (req.method === "GET") {
      const raw = String(req.query.ids ?? "").trim();
      ids = raw ? raw.split(",").map((s) => s.trim()).filter(Boolean) : [];
    } else {
      ids = Array.isArray((req.body ?? {}).ids) ? (req.body as { ids: string[] }).ids : [];
    }
    const parsed = z
      .object({ ids: z.array(z.string().min(1)).min(1).max(2000) })
      .safeParse({ ids });
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed" });
    }
    const rows = await db
      .select({
        w: withdrawalRequests,
        o: orders,
        c: customers,
      })
      .from(withdrawalRequests)
      .leftJoin(orders, eq(orders.id, withdrawalRequests.orderId))
      .leftJoin(customers, eq(customers.id, withdrawalRequests.customerId))
      .where(inArray(withdrawalRequests.id, parsed.data.ids));
    const header = [
      "id",
      "requested_at",
      "status",
      "request_type",
      "customer_reason_code",
      "proposed_refund_ore",
      "refund_amount_ore",
      "order_id",
      "customer_email",
      "tracking_number",
      "carrier",
    ];
    const lines = [header.join(",")];
    for (const r of rows) {
      const cols = [
        r.w.id,
        r.w.requestedAt?.toISOString() ?? "",
        r.w.status,
        r.w.requestType ?? "",
        r.w.customerReasonCode ?? "",
        String(r.w.proposedRefundAmount ?? ""),
        String(r.w.refundAmount ?? ""),
        r.o?.id ?? "",
        r.c?.email ?? "",
        r.w.trackingNumber ?? "",
        r.w.carrier ?? "",
      ].map((v) => `"${String(v).replace(/"/g, '""')}"`);
      lines.push(cols.join(","));
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="returer-${Date.now()}.csv"`);
    res.send(lines.join("\n"));
  };
  app.post("/api/admin/withdrawals/bulk-export", requireAdmin, bulkExportHandler);
  app.get("/api/admin/withdrawals/bulk-export", requireAdmin, bulkExportHandler);
}
