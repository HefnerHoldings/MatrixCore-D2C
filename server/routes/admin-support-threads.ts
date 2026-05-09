// Task #1891 — Innboks P1: REST-endepunkter for support_threads.
//
//   GET   /api/admin/support/threads             — liste (filter: status, channel, slaCategory, assignedTo, search, frontId)
//   GET   /api/admin/support/threads/:id         — detalj (tråd + meldinger + kunde-snapshot)
//   POST  /api/admin/support/threads/:id/close   — lukk (idempotent) + utsted CSAT-token
//   GET   /api/admin/support/disclaimer-dismissed
//   POST  /api/admin/support/disclaimer-dismiss  — persistert dismiss for innboks-disclaimer
//
// Lukkflyten er idempotent: første kall setter status=resolved, lagrer
// {csatTicketRef, csatExpiresAt} i thread.metadata og oppretter en
// audit_logs-rad. Senere kall returnerer eksisterende token uten å
// opprette ny audit-rad eller flytte resolvedAt — så CSAT-utsendingen
// skjer kun én gang.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, desc, eq, isNull, or, sql, inArray, ilike } from "drizzle-orm";
import crypto from "crypto";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { db } from "../db";
import {
  supportThreads,
  supportMessages,
  supportThreadNotes,
  customers,
  orders,
  subscriptions,
  inboxSlaConfigs,
  auditLogs,
  systemSettings,
} from "@shared/schema";

const CSAT_SECRET = process.env.SESSION_SECRET || "csat-fallback-secret-change-me";
const CSAT_TTL_DAYS = 14;
const DISCLAIMER_KEY = "disclaimers_dismissed";

function signCsatToken(payload: { ticketRef: string; expiresAt: number }): string {
  const body = `${payload.ticketRef}.${payload.expiresAt}`;
  const sig = crypto.createHmac("sha256", CSAT_SECRET).update(body).digest("base64url");
  return Buffer.from(`${body}.${sig}`).toString("base64url");
}

function getFrontId(req: Request): string | null {
  return req.front?.front?.id ?? null;
}

function ipFor(req: Request): string | null {
  return (
    (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
    req.socket?.remoteAddress ||
    null
  );
}

function adminUserOf(req: Request): string {
  return (req.session?.userId as string | undefined) ?? "unknown-admin";
}

function fail(res: Response, ctx: string, err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  logger.error("AdminSupportThreads", `${ctx} feilet`, { error: msg });
  res.status(500).json({ error: msg });
}

const listQuerySchema = z.object({
  status: z.string().min(1).max(32).optional(),
  channel: z.string().min(1).max(32).optional(),
  slaCategory: z.string().min(1).max(32).optional(),
  assignedTo: z.string().min(1).max(64).optional(),
  search: z.string().min(1).max(200).optional(),
  frontId: z.string().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).max(10000).optional(),
});

const closeBodySchema = z
  .object({ resolution: z.string().max(2000).optional() })
  .optional();

const disclaimerBodySchema = z.object({
  key: z.string().min(1).max(64),
  dismissed: z.boolean(),
});

export function registerAdminSupportThreadsRoutes(app: Express): void {
  // ------------------------------------------------------------------
  // Liste — brukes av KundeserviceInnboks-siden.
  // ------------------------------------------------------------------
  app.get("/api/admin/support/threads", requireAdmin, async (req, res) => {
    try {
      const parsed = listQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig query", issues: parsed.error.issues });
      }
      const q = parsed.data;
      const limit = q.limit ?? 50;
      const offset = q.offset ?? 0;
      // Front-scope: superadmin kan bruke ?frontId; andre tvinges til
      // sin aktive front (eller globale tråder med frontId=null).
      const role = req.session?.role;
      const sessionFront = (req.session?.frontId as string | undefined) ?? null;
      const ctxFront = req.front?.front?.id ?? null;
      const requestedFront = q.frontId;
      let frontId: string | null;
      if (role === "superadmin") {
        frontId = requestedFront ?? ctxFront ?? sessionFront ?? null;
      } else {
        frontId = ctxFront ?? sessionFront ?? null;
      }

      const conds: any[] = [];
      if (frontId) conds.push(or(eq(supportThreads.frontId, frontId), isNull(supportThreads.frontId)));
      if (q.status) conds.push(eq(supportThreads.status, q.status));
      if (q.channel) conds.push(eq(supportThreads.channel, q.channel));
      if (q.slaCategory) conds.push(eq(supportThreads.slaCategory, q.slaCategory));
      if (q.assignedTo) conds.push(eq(supportThreads.assignedTo, q.assignedTo));
      if (q.search) conds.push(ilike(supportThreads.subject, `%${q.search}%`));

      const where = conds.length > 0 ? and(...conds) : undefined;

      const rows = await db
        .select()
        .from(supportThreads)
        .where(where)
        .orderBy(desc(supportThreads.lastCustomerMessageAt), desc(supportThreads.createdAt))
        .limit(limit)
        .offset(offset);

      const customerIds = Array.from(new Set(rows.map((r) => r.customerId).filter((x): x is string => !!x)));
      const customerMap = new Map<string, { id: string; firstName: string | null; lastName: string | null; email: string | null; phone: string | null }>();
      if (customerIds.length > 0) {
        const cs = await db
          .select({
            id: customers.id,
            firstName: customers.firstName,
            lastName: customers.lastName,
            email: customers.email,
            phone: customers.phone,
          })
          .from(customers)
          .where(inArray(customers.id, customerIds));
        for (const c of cs) customerMap.set(c.id, c);
      }

      const totalRow = await db
        .select({ count: sql<number>`COUNT(*)::int` })
        .from(supportThreads)
        .where(where);
      const total = Number(totalRow[0]?.count ?? 0);

      res.json({
        threads: rows.map((r) => {
          const c = r.customerId ? customerMap.get(r.customerId) : null;
          const meta = (r.metadata ?? {}) as Record<string, unknown>;
          const recipientAddress = (meta.recipientAddress as string | undefined) ?? null;
          const recipientName = (meta.recipientName as string | undefined) ?? null;
          const customerName = c
            ? [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || null
            : null;
          return {
            id: r.id,
            frontId: r.frontId,
            customerId: r.customerId,
            customerName: customerName ?? recipientName,
            customerEmail: c?.email ?? recipientAddress,
            customerPhone: c?.phone ?? null,
            channel: r.channel,
            subject: r.subject,
            status: r.status,
            priority: r.priority,
            slaCategory: r.slaCategory,
            firstResponseAt: r.firstResponseAt?.toISOString() ?? null,
            resolvedAt: r.resolvedAt?.toISOString() ?? null,
            lastCustomerMessageAt: r.lastCustomerMessageAt?.toISOString() ?? null,
            lastAgentMessageAt: r.lastAgentMessageAt?.toISOString() ?? null,
            assignedTo: r.assignedTo,
            createdAt: r.createdAt.toISOString(),
            metadata: r.metadata,
          };
        }),
        total,
        limit,
        offset,
      });
    } catch (err) { fail(res, "GET /api/admin/support/threads", err); }
  });

  // ------------------------------------------------------------------
  // Detalj — brukes av SakDetaljDrawer.
  // ------------------------------------------------------------------
  app.get("/api/admin/support/threads/:id", requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const [thread] = await db.select().from(supportThreads).where(eq(supportThreads.id, id)).limit(1);
      if (!thread) return res.status(404).json({ error: "Sak finnes ikke" });

      const frontId = getFrontId(req);
      const role = req.session?.role;
      if (role !== "superadmin" && frontId && thread.frontId && thread.frontId !== frontId) {
        return res.status(404).json({ error: "Sak finnes ikke" });
      }

      const messages = await db
        .select()
        .from(supportMessages)
        .where(eq(supportMessages.threadId, id))
        .orderBy(supportMessages.createdAt);

      const notes = await db
        .select()
        .from(supportThreadNotes)
        .where(eq(supportThreadNotes.threadId, id))
        .orderBy(supportThreadNotes.createdAt);

      let customer: any = null;
      if (thread.customerId) {
        const [c] = await db.select().from(customers).where(eq(customers.id, thread.customerId)).limit(1);
        if (c) {
          const orderCountRow = await db
            .select({ count: sql<number>`COUNT(*)::int`, total: sql<number>`COALESCE(SUM(${orders.orderValue}),0)::bigint` })
            .from(orders)
            .where(eq(orders.customerId, c.id));
          const subRow = await db
            .select({ id: subscriptions.id, status: subscriptions.status })
            .from(subscriptions)
            .where(eq(subscriptions.customerId, c.id))
            .limit(5);
          customer = {
            id: c.id,
            firstName: c.firstName,
            lastName: c.lastName,
            email: c.email,
            phone: c.phone,
            club: (c as any).clubLevel ?? (c as any).customerSegment ?? null,
            orderCount: Number(orderCountRow[0]?.count ?? 0),
            totalSpentOre: Number(orderCountRow[0]?.total ?? 0),
            subscriptions: subRow,
          };
        }
      }

      const slaConfigs = await db
        .select()
        .from(inboxSlaConfigs)
        .where(frontId ? or(eq(inboxSlaConfigs.frontId, frontId), isNull(inboxSlaConfigs.frontId)) : undefined);
      const slaCfg = slaConfigs.find((s) => s.category === thread.slaCategory) ?? slaConfigs.find((s) => s.category === "default") ?? null;
      let sla: any = null;
      if (slaCfg) {
        const ageMs = Date.now() - new Date(thread.createdAt).getTime();
        const respMs = slaCfg.firstResponseMinutes * 60 * 1000;
        const resMs = slaCfg.resolutionMinutes * 60 * 1000;
        sla = {
          category: slaCfg.category,
          firstResponseMinutes: slaCfg.firstResponseMinutes,
          resolutionMinutes: slaCfg.resolutionMinutes,
          ageMinutes: Math.round(ageMs / 60_000),
          firstResponseRemainingMinutes: Math.round((respMs - ageMs) / 60_000),
          resolutionRemainingMinutes: Math.round((resMs - ageMs) / 60_000),
          firstResponseBreached: thread.firstResponseAt ? false : ageMs > respMs,
          resolutionBreached: thread.resolvedAt ? false : ageMs > resMs,
          escalateOnBreach: slaCfg.escalateOnBreach,
        };
      }

      res.json({
        thread: {
          id: thread.id,
          frontId: thread.frontId,
          customerId: thread.customerId,
          channel: thread.channel,
          subject: thread.subject,
          status: thread.status,
          priority: thread.priority,
          slaCategory: thread.slaCategory,
          firstResponseAt: thread.firstResponseAt?.toISOString() ?? null,
          resolvedAt: thread.resolvedAt?.toISOString() ?? null,
          lastCustomerMessageAt: thread.lastCustomerMessageAt?.toISOString() ?? null,
          lastAgentMessageAt: thread.lastAgentMessageAt?.toISOString() ?? null,
          assignedTo: thread.assignedTo,
          createdAt: thread.createdAt.toISOString(),
          metadata: thread.metadata,
        },
        messages: messages.map((m) => ({
          id: m.id,
          direction: m.direction,
          channel: m.channel,
          body: m.body,
          sender: m.sender,
          communicationLogId: m.communicationLogId,
          createdAt: m.createdAt.toISOString(),
          metadata: m.metadata,
        })),
        notes: notes.map((n) => ({
          id: n.id,
          authorId: n.authorId,
          authorName: n.authorName,
          body: n.body,
          createdAt: n.createdAt.toISOString(),
        })),
        customer,
        sla,
      });
    } catch (err) { fail(res, "GET /api/admin/support/threads/:id", err); }
  });

  // ------------------------------------------------------------------
  // Lukk — idempotent. Første kall sender CSAT, senere returnerer den
  // samme token uten ny audit-rad.
  // ------------------------------------------------------------------
  app.post("/api/admin/support/threads/:id/close", requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const parsed = closeBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig body", issues: parsed.error.issues });
      }

      const [thread] = await db.select().from(supportThreads).where(eq(supportThreads.id, id)).limit(1);
      if (!thread) return res.status(404).json({ error: "Sak finnes ikke" });

      const frontId = getFrontId(req);
      const role = req.session?.role;
      if (role !== "superadmin" && frontId && thread.frontId && thread.frontId !== frontId) {
        return res.status(404).json({ error: "Sak finnes ikke" });
      }

      const meta = (thread.metadata ?? {}) as Record<string, any>;
      // Idempotens: hvis tråden allerede er resolved og har CSAT-token i
      // metadata, returner den eksisterende uten å opprette ny audit.
      if (thread.status === "resolved" && meta.csatTicketRef && meta.csatExpiresAt) {
        const expiresAt = Number(meta.csatExpiresAt);
        const ticketRef = String(meta.csatTicketRef);
        const token = signCsatToken({ ticketRef, expiresAt });
        return res.json({
          ok: true,
          ticketRef,
          csatPath: `/csat/${token}`,
          expiresAt,
          alreadyClosed: true,
        });
      }

      const now = new Date();
      const ticketRef = `thread:${id}`;
      const expiresAt = Date.now() + CSAT_TTL_DAYS * 24 * 60 * 60 * 1000;
      const fromStatus = thread.status;
      const newMeta = {
        ...meta,
        csatTicketRef: ticketRef,
        csatExpiresAt: expiresAt,
        closedBy: adminUserOf(req),
        closedAt: now.toISOString(),
        resolution: parsed.data?.resolution ?? null,
      };

      await db
        .update(supportThreads)
        .set({ status: "resolved", resolvedAt: now, metadata: newMeta })
        .where(eq(supportThreads.id, id));

      // Audit-rad: hvem lukket, hvilken tråd, fra-/til-status, IP.
      try {
        await db.insert(auditLogs).values({
          adminUser: adminUserOf(req),
          action: "support_thread.close",
          entityType: "support_thread",
          entityId: id,
          ipAddress: ipFor(req),
          details: {
            fromStatus,
            toStatus: "resolved",
            ticketRef,
            csatExpiresAt: expiresAt,
            resolution: parsed.data?.resolution ?? null,
          },
        });
      } catch (err) {
        logger.warn("AdminSupportThreads", `Audit-logg feilet for close ${id}: ${err}`);
      }

      const token = signCsatToken({ ticketRef, expiresAt });
      logger.info(
        "AdminSupportThreads",
        `Tråd ${id} markert som løst av ${adminUserOf(req)}, CSAT-token utstedt (utløper ${new Date(expiresAt).toISOString()})`,
      );
      res.json({ ok: true, ticketRef, csatPath: `/csat/${token}`, expiresAt, alreadyClosed: false });
    } catch (err) { fail(res, "POST /api/admin/support/threads/:id/close", err); }
  });

  // ------------------------------------------------------------------
  // Disclaimer-dismiss persistens via system_settings.
  // ------------------------------------------------------------------
  app.get("/api/admin/support/disclaimer-dismissed", requireAdmin, async (_req, res) => {
    try {
      const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, DISCLAIMER_KEY)).limit(1);
      const value = (row?.value ?? {}) as Record<string, unknown>;
      res.json({ dismissed: value });
    } catch (err) { fail(res, "GET disclaimer-dismissed", err); }
  });

  app.post("/api/admin/support/disclaimer-dismiss", requireAdmin, async (req, res) => {
    try {
      const parsed = disclaimerBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig body", issues: parsed.error.issues });
      }
      const { key, dismissed } = parsed.data;
      const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, DISCLAIMER_KEY)).limit(1);
      const current = (row?.value ?? {}) as Record<string, unknown>;
      const next = { ...current, [key]: dismissed ? { at: new Date().toISOString(), by: adminUserOf(req) } : false };
      if (row) {
        await db.update(systemSettings).set({ value: next, updatedAt: new Date() }).where(eq(systemSettings.key, DISCLAIMER_KEY));
      } else {
        await db.insert(systemSettings).values({ key: DISCLAIMER_KEY, value: next });
      }
      res.json({ ok: true, dismissed: next });
    } catch (err) { fail(res, "POST disclaimer-dismiss", err); }
  });
}

// Eksport for backward-compat shim i drift-konsoll.ts: lukk tråden som
// inneholder en gitt communication_log-id. Idempotent via samme metadata-
// sjekk som hovedrouten.
export async function closeThreadByLogId(logId: string): Promise<{ ok: boolean; threadId?: string }> {
  const [msg] = await db
    .select({ threadId: supportMessages.threadId })
    .from(supportMessages)
    .where(eq(supportMessages.communicationLogId, logId))
    .limit(1);
  if (!msg) return { ok: false };
  const [thread] = await db.select().from(supportThreads).where(eq(supportThreads.id, msg.threadId)).limit(1);
  if (!thread) return { ok: false };
  const meta = (thread.metadata ?? {}) as Record<string, any>;
  if (thread.status === "resolved" && meta.csatTicketRef) {
    return { ok: true, threadId: msg.threadId };
  }
  await db
    .update(supportThreads)
    .set({
      status: "resolved",
      resolvedAt: new Date(),
      metadata: {
        ...meta,
        closedVia: "legacy-shim",
        closedAt: new Date().toISOString(),
      },
    })
    .where(eq(supportThreads.id, msg.threadId));
  return { ok: true, threadId: msg.threadId };
}
