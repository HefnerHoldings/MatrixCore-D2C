// Task #2007 (RR-5) — Audit-tidslinje for én retur-sak. Henter
// rader fra audit_logs (entityType='withdrawal_request') og fletter
// inn evt. relaterte order_events/subscription_events. Brukes av
// drawer-en på Returbehandling-siden.

import type { Express, Request, Response } from "express";
import { db } from "../db";
import { eq, desc, and, inArray, sql } from "drizzle-orm";
import { auditLogs, withdrawalRequests, orderEvents, subscriptionEvents } from "@shared/schema";
import { requireAdmin } from "../auth";

interface TimelineItem {
  at: string;
  source: "audit" | "order_event" | "subscription_event" | "withdrawal_status";
  action: string;
  details: unknown;
  adminUser: string | null;
}

export function registerAdminReturnTimelineRoutes(app: Express): void {
  app.get(
    "/api/admin/withdrawals/:id/timeline",
    requireAdmin,
    async (req: Request, res: Response) => {
      const id = req.params.id;
      const [w] = await db.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, id)).limit(1);
      if (!w) return res.status(404).json({ error: "not_found" });

      const audits = await db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.entityType, "withdrawal_request"), eq(auditLogs.entityId, id)))
        .orderBy(desc(auditLogs.createdAt))
        .limit(200);

      const items: TimelineItem[] = audits.map((a) => ({
        at: (a.createdAt ?? new Date()).toISOString(),
        source: "audit",
        action: a.action,
        details: a.details ?? null,
        adminUser: a.adminUser ?? null,
      }));

      try {
        const oEvents = await db
          .select()
          .from(orderEvents)
          .where(eq(orderEvents.orderId, w.orderId))
          .orderBy(desc(orderEvents.createdAt))
          .limit(50);
        for (const e of oEvents) {
          items.push({
            at: (e.createdAt ?? new Date()).toISOString(),
            source: "order_event",
            action: (e as any).kind ?? "event",
            details: (e as any).payload ?? null,
            adminUser: null,
          });
        }
      } catch {
        // best-effort
      }

      items.push({
        at: (w.requestedAt ?? new Date()).toISOString(),
        source: "withdrawal_status",
        action: "requested",
        details: { requestType: w.requestType, customerReasonCode: w.customerReasonCode },
        adminUser: null,
      });
      if (w.refundedAt) {
        items.push({
          at: w.refundedAt.toISOString(),
          source: "withdrawal_status",
          action: "refunded",
          details: { refundAmount: w.refundAmount },
          adminUser: null,
        });
      }

      items.sort((a, b) => (a.at < b.at ? 1 : -1));
      return res.json({ withdrawalId: id, items });
    },
  );
}
