// Task #2007 (RR-5) — Audit-tidslinje for én retur-sak. Henter
// rader fra audit_logs (entityType='withdrawal_request') og fletter
// inn evt. relaterte order_events/subscription_events. Brukes av
// drawer-en på Returbehandling-siden.
//
// Task #2061 — endepunktet returnerer nå også et `supportThread`-
// objekt + meldinger når `withdrawal_requests.support_thread_id`
// peker på en sak i `support_threads`. Admin-UI bruker dette i en
// egen «Support»-fane i utvidet rad.

import type { Express, Request, Response } from "express";
import { db } from "../db";
import { eq, desc, and } from "drizzle-orm";
import { auditLogs, withdrawalRequests, orderEvents, supportThreads, supportMessages } from "@shared/schema";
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

      // Task #2061 — koblet support-tråd (kundeservice-sak), valgfri.
      let supportThread: {
        id: string;
        subject: string | null;
        status: string;
        priority: string;
        channel: string;
        createdAt: string;
        resolvedAt: string | null;
        metadata: {
          aiDraft?: {
            body?: string;
            basedOnMessageId?: string;
            generatedAt?: string;
            model?: string;
            dismissedForMessageId?: string | null;
          };
        };
        messages: Array<{
          id: string;
          direction: string;
          channel: string;
          body: string;
          sender: string | null;
          createdAt: string;
          attachments: Array<{ filename: string; objectPath: string; size?: number; contentType?: string | null }>;
        }>;
      } | null = null;
      const threadId = (w as { supportThreadId?: string | null }).supportThreadId ?? null;
      if (threadId) {
        try {
          const [t] = await db.select().from(supportThreads).where(eq(supportThreads.id, threadId)).limit(1);
          if (t) {
            const msgs = await db
              .select()
              .from(supportMessages)
              .where(eq(supportMessages.threadId, threadId))
              .orderBy(supportMessages.createdAt);
            const threadMeta = (t.metadata ?? {}) as Record<string, unknown>;
            const aiDraftMeta = (threadMeta.aiDraft && typeof threadMeta.aiDraft === "object")
              ? (threadMeta.aiDraft as Record<string, unknown>)
              : null;
            const exposedMeta: {
              aiDraft?: {
                body?: string;
                basedOnMessageId?: string;
                generatedAt?: string;
                model?: string;
                dismissedForMessageId?: string | null;
              };
            } = {};
            if (aiDraftMeta) {
              exposedMeta.aiDraft = {
                body: typeof aiDraftMeta.body === "string" ? aiDraftMeta.body : undefined,
                basedOnMessageId: typeof aiDraftMeta.basedOnMessageId === "string" ? aiDraftMeta.basedOnMessageId : undefined,
                generatedAt: typeof aiDraftMeta.generatedAt === "string" ? aiDraftMeta.generatedAt : undefined,
                model: typeof aiDraftMeta.model === "string" ? aiDraftMeta.model : undefined,
                dismissedForMessageId: typeof aiDraftMeta.dismissedForMessageId === "string"
                  ? aiDraftMeta.dismissedForMessageId
                  : null,
              };
            }
            supportThread = {
              id: t.id,
              subject: t.subject ?? null,
              status: t.status,
              priority: t.priority,
              channel: t.channel,
              createdAt: t.createdAt.toISOString(),
              resolvedAt: t.resolvedAt?.toISOString() ?? null,
              metadata: exposedMeta,
              messages: msgs.slice(0, 100).map((m) => {
                const meta = (m.metadata ?? {}) as Record<string, unknown>;
                const rawAttachments: unknown[] = Array.isArray(meta.attachments) ? (meta.attachments as unknown[]) : [];
                const attachments = rawAttachments.flatMap((entry): Array<{ filename: string; objectPath: string; size?: number; contentType?: string | null }> => {
                  if (!entry || typeof entry !== "object") return [];
                  const rec = entry as Record<string, unknown>;
                  const filename = rec.filename;
                  const objectPath = rec.objectPath;
                  if (typeof filename !== "string" || filename.length === 0) return [];
                  if (typeof objectPath !== "string" || !objectPath.startsWith("/objects/")) return [];
                  const size = typeof rec.size === "number" ? rec.size : undefined;
                  const contentType = typeof rec.contentType === "string" ? rec.contentType : null;
                  return [{ filename, objectPath, size, contentType }];
                });
                return {
                  id: m.id,
                  direction: m.direction,
                  channel: m.channel,
                  body: m.body,
                  sender: m.sender ?? null,
                  createdAt: m.createdAt.toISOString(),
                  attachments,
                };
              }),
            };
          }
        } catch {
          // best-effort: hvis støtte-tabellene ikke eksisterer, hopper vi over.
        }
      }

      return res.json({ withdrawalId: id, items, supportThread });
    },
  );
}
