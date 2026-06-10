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
import { and, desc, eq, isNull, or, sql, inArray, ilike, gte } from "drizzle-orm";
import crypto from "crypto";
import OpenAI from "openai";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { db } from "../db";
import { storage } from "../storage";
import {
  supportThreads,
  supportMessages,
  supportThreadNotes,
  supportThreadPresence,
  supportThreadReads,
  customers,
  orders,
  subscriptions,
  inboxSlaConfigs,
  inboxMacros,
  kbArticles,
  auditLogs,
  systemSettings,
  users,
  type SupportThread,
  consentLog,
  csatResponses,
} from "@shared/schema";
import { broadcastCrossInstance } from "../websocket";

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

// Task #1893 — Last tråden + håndhev front-scope. Skriver 404 og
// returnerer null hvis tråden ikke finnes eller ligger utenfor scope.
async function loadThreadGuarded(
  id: string,
  req: Request,
  res: Response,
): Promise<SupportThread | null> {
  const [thread] = await db.select().from(supportThreads).where(eq(supportThreads.id, id)).limit(1);
  if (!thread) {
    res.status(404).json({ error: "Sak finnes ikke" });
    return null;
  }
  const role = req.session?.role;
  if (role === "superadmin") return thread;

  // Task #1893 — Strikt scope-håndhevelse: bruk ctxFront ELLER session-front
  // som tillatt scope. Tillat globale tråder (frontId == null) for alle.
  // Mangler kalleren BÅDE ctxFront og sessionFront, må vi nekte mutasjon
  // mot tråder med frontId for å unngå utilsiktet cross-front-tilgang.
  const ctxFront = req.front?.front?.id ?? null;
  const sessionFront = (req.session?.frontId as string | undefined) ?? null;
  const allowedFront = ctxFront ?? sessionFront ?? null;
  if (thread.frontId && thread.frontId !== allowedFront) {
    res.status(404).json({ error: "Sak finnes ikke" });
    return null;
  }
  return thread;
}

// Filtrer ned bulk-ids til kun de tråder kalleren faktisk har lov til
// å mutere. Superadmin slipper alle igjennom; ellers begrenser vi til
// tråder med matching frontId (eller null for global tilgang).
async function filterAllowedThreadIds(req: Request, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const role = req.session?.role;
  const ctxFront = req.front?.front?.id ?? null;
  const sessionFront = (req.session?.frontId as string | undefined) ?? null;
  const front = ctxFront ?? sessionFront ?? null;
  const rows = await db
    .select({ id: supportThreads.id, frontId: supportThreads.frontId })
    .from(supportThreads)
    .where(inArray(supportThreads.id, ids));
  if (role === "superadmin") return rows.map((r) => r.id);
  return rows
    .filter((r) => r.frontId == null || r.frontId === front)
    .map((r) => r.id);
}

async function writeAudit(
  req: Request,
  action: string,
  entityId: string | null,
  details: Record<string, unknown>,
): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      adminUser: adminUserOf(req),
      action,
      entityType: "support_thread",
      entityId,
      ipAddress: ipFor(req),
      details,
    });
  } catch (err) {
    logger.warn("AdminSupportThreads", `Audit-logg feilet for ${action} ${entityId}: ${err}`);
  }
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

// Task #1918 — vedlegg på e-post-svar. Hver oppføring refererer en
// allerede opplastet privat objekt-storage-fil (signed-URL upload via
// /api/admin/support/threads/upload), pluss visningsnavn fra klienten.
// `contentType` er valgfri men brukes som hint mot Resend.
const replyAttachmentSchema = z.object({
  objectPath: z.string().min(1).max(1024),
  filename: z.string().min(1).max(256),
  contentType: z.string().min(1).max(128).optional(),
  size: z.number().int().nonnegative().max(50 * 1024 * 1024).optional(),
});

const replyBodySchema = z.object({
  body: z.string().min(1).max(16_000),
  attachments: z.array(replyAttachmentSchema).max(10).optional(),
});

// Resend godtar ~40 MB total payload; vi kapper litt under for å gi
// rom til base64-overhead + headere.
const REPLY_ATTACHMENT_TOTAL_BYTES_LIMIT = 25 * 1024 * 1024;

// Task #1910 — kort cooldown per tråd så en ivrig agent ikke ved et uhell
// dobbeltsender. Min-vindu i ms; deles på tvers av prosesser via raw
// SELECT mot support_messages.createdAt.
const REPLY_COOLDOWN_MS = 2_000;

const REPLY_DOMAIN = (() => {
  const fromEnv = process.env.SUPPORT_INBOUND_EMAIL || process.env.RESEND_FROM_EMAIL || "";
  const m = fromEnv.match(/@([^>\s]+)/);
  return m?.[1]?.trim() || "betakaroten.plus";
})();

function buildOutboundMessageId(threadId: string): string {
  // Lokal del: random + tråd-prefiks så vi kan grovsøke i loggene.
  const rand = crypto.randomBytes(8).toString("hex");
  const short = threadId.replace(/-/g, "").slice(0, 12);
  return `<reply-${short}-${rand}@${REPLY_DOMAIN}>`;
}

function stripReplyPrefix(subject: string | null | undefined): string {
  if (!subject) return "";
  return subject.replace(/^(\s*(re|sv|svar|fwd|vs|aw)\s*:\s*)+/i, "").trim();
}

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

      // Task #1915 — hent per-bruker lest-markører for synlige tråder.
      const callerId = (req.session?.userId as string | undefined) ?? null;
      const readMap = new Map<string, string>();
      if (callerId && rows.length > 0) {
        const reads = await db
          .select({ threadId: supportThreadReads.threadId, lastReadAt: supportThreadReads.lastReadAt })
          .from(supportThreadReads)
          .where(and(
            eq(supportThreadReads.userId, callerId),
            inArray(supportThreadReads.threadId, rows.map((r) => r.id)),
          ));
        for (const r of reads) readMap.set(r.threadId, r.lastReadAt.toISOString());
      }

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
            readAt: readMap.get(r.id) ?? null,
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
      try {
        broadcastCrossInstance("support:thread_closed", {
          threadId: id,
          frontId: thread.frontId,
          fromStatus,
          closedBy: adminUserOf(req),
        });
      } catch (err) {
        logger.warn("AdminSupportThreads", `WS broadcast feilet for close ${id}: ${err}`);
      }

      // Task #1894 — CSAT auto-send: idempotent via support_thread_events.
      // Gate på system_settings.csat_autosend_enabled (default true) og
      // marketing-consent fra consent_log (siste current-rad for kunden).
      try {
        await ensureSupportThreadEventsTable();
        const already = await db.execute(sql`
          SELECT id FROM support_thread_events
          WHERE thread_id = ${id} AND kind = 'csat_sent' LIMIT 1
        `);
        const sent = (already as { rows?: unknown[] }).rows ?? (already as unknown as unknown[]);
        if (!Array.isArray(sent) || sent.length === 0) {
          const enabled = await getCsatAutosendEnabled();
          const customerEmail = await resolveThreadEmail(thread);
          let consentOk = true;
          if (enabled && thread.customerId) {
            consentOk = await hasMarketingConsent(thread.customerId);
          }
          if (enabled && consentOk && customerEmail) {
            const link = `${process.env.STOREFRONT_PUBLIC_URL ?? ""}/csat/${token}`;
            const { sendGenericEmail } = await import("../email");
            const result = await sendGenericEmail({
              to: customerEmail,
              subject: "Hvordan opplevde du svaret fra oss?",
              html: `<p>Hei!</p><p>Vi har nå løst saken din. Vi setter pris på en rask tilbakemelding — det tar 30 sekunder.</p><p><a href="${link}" style="display:inline-block;background:#0f172a;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Gi tilbakemelding</a></p><p>Hilsen Ditt Produkt</p>`,
              type: "csat_invite",
              relatedEntityType: "support_thread",
              relatedEntityId: id,
            });
            await db.execute(sql`
              INSERT INTO support_thread_events (thread_id, kind, agent_id, payload)
              VALUES (${id}, 'csat_sent', ${adminUserOf(req)}, ${JSON.stringify({ ticketRef, to: customerEmail, ok: result.ok, error: result.error ?? null })}::jsonb)
            `);
          } else {
            await db.execute(sql`
              INSERT INTO support_thread_events (thread_id, kind, agent_id, payload)
              VALUES (${id}, 'csat_skipped', ${adminUserOf(req)}, ${JSON.stringify({ enabled, consentOk, hasEmail: !!customerEmail })}::jsonb)
            `);
          }
        }
      } catch (err) {
        logger.warn("AdminSupportThreads", `CSAT auto-send feilet for ${id}: ${err}`);
      }

      res.json({ ok: true, ticketRef, csatPath: `/csat/${token}`, expiresAt, alreadyClosed: false });
    } catch (err) { fail(res, "POST /api/admin/support/threads/:id/close", err); }
  });

  // ------------------------------------------------------------------
  // Task #1893 — Tildel sak til en bruker (eller fjern tildeling).
  // ------------------------------------------------------------------
  app.post("/api/admin/support/threads/:id/assign", requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const parsed = z.object({ userId: z.string().min(1).max(64).nullable() }).safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig body", issues: parsed.error.issues });
      }
      const next = parsed.data.userId;
      const thread = await loadThreadGuarded(id, req, res);
      if (!thread) return;

      // Valider at userId finnes (kun hvis ikke null)
      if (next) {
        const [u] = await db.select({ id: users.id }).from(users).where(eq(users.id, next)).limit(1);
        if (!u) return res.status(400).json({ error: "Ukjent userId" });
      }

      const fromAssigned = thread.assignedTo;
      await db.update(supportThreads)
        .set({ assignedTo: next })
        .where(eq(supportThreads.id, id));

      await writeAudit(req, "support_thread.assign", id, {
        fromAssigned,
        toAssigned: next,
      });
      try {
        broadcastCrossInstance("support:assigned", {
          threadId: id,
          frontId: thread.frontId,
          fromAssigned,
          toAssigned: next,
          byUser: adminUserOf(req),
        });
      } catch {}
      res.json({ ok: true, assignedTo: next });
    } catch (err) { fail(res, "POST /api/admin/support/threads/:id/assign", err); }
  });

  // "Ta saken" — tildel til innlogget bruker.
  app.post("/api/admin/support/threads/:id/take", requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const userId = adminUserOf(req);
      if (!userId || userId === "unknown-admin") {
        return res.status(401).json({ error: "Ingen sesjon" });
      }
      const thread = await loadThreadGuarded(id, req, res);
      if (!thread) return;
      const fromAssigned = thread.assignedTo;
      await db.update(supportThreads)
        .set({ assignedTo: userId })
        .where(eq(supportThreads.id, id));
      await writeAudit(req, "support_thread.take", id, {
        fromAssigned,
        toAssigned: userId,
      });
      try {
        broadcastCrossInstance("support:assigned", {
          threadId: id,
          frontId: thread.frontId,
          fromAssigned,
          toAssigned: userId,
          byUser: userId,
          via: "take",
        });
      } catch {}
      res.json({ ok: true, assignedTo: userId });
    } catch (err) { fail(res, "POST /api/admin/support/threads/:id/take", err); }
  });

  // Endre prioritet.
  app.post("/api/admin/support/threads/:id/priority", requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const parsed = z.object({
        priority: z.enum(["low", "normal", "high", "urgent"]),
      }).safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig body", issues: parsed.error.issues });
      const thread = await loadThreadGuarded(id, req, res);
      if (!thread) return;
      const fromPriority = thread.priority;
      await db.update(supportThreads)
        .set({ priority: parsed.data.priority })
        .where(eq(supportThreads.id, id));
      await writeAudit(req, "support_thread.priority", id, {
        fromPriority,
        toPriority: parsed.data.priority,
      });
      try {
        broadcastCrossInstance("support:priority_changed", {
          threadId: id,
          frontId: thread.frontId,
          fromPriority,
          toPriority: parsed.data.priority,
          byUser: adminUserOf(req),
        });
      } catch {}
      res.json({ ok: true, priority: parsed.data.priority });
    } catch (err) { fail(res, "POST /api/admin/support/threads/:id/priority", err); }
  });

  // ------------------------------------------------------------------
  // Task #1915 — Marker tråd som lest for innlogget agent. Setter
  // *kun* lastReadAt i support_thread_reads — status og andre felter
  // røres ikke. Idempotent (siste vinner via ON CONFLICT).
  // ------------------------------------------------------------------
  app.post("/api/admin/support/threads/:id/read", requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const userId = adminUserOf(req);
      if (!userId || userId === "unknown-admin") {
        return res.status(401).json({ error: "Ingen sesjon" });
      }
      const thread = await loadThreadGuarded(id, req, res);
      if (!thread) return;
      const now = new Date();
      await db.execute(sql`
        INSERT INTO support_thread_reads (thread_id, user_id, last_read_at)
        VALUES (${id}, ${userId}, ${now})
        ON CONFLICT (thread_id, user_id) DO UPDATE
        SET last_read_at = EXCLUDED.last_read_at
      `);
      res.json({ ok: true, lastReadAt: now.toISOString() });
    } catch (err) { fail(res, "POST /api/admin/support/threads/:id/read", err); }
  });

  // ------------------------------------------------------------------
  // Presence: heartbeat + GET liste over aktive seere.
  // Brukes til kollisjons-deteksjon i SakDetaljDrawer.
  // ------------------------------------------------------------------
  app.post("/api/admin/support/threads/:id/heartbeat", requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const userId = adminUserOf(req);
      if (!userId || userId === "unknown-admin") return res.status(401).json({ error: "Ingen sesjon" });
      const thread = await loadThreadGuarded(id, req, res);
      if (!thread) return;
      const parsed = z.object({ typing: z.boolean().optional() }).safeParse(req.body ?? {});
      const typing = parsed.success && parsed.data.typing === true;
      const [u] = await db.select({ displayName: users.displayName, username: users.username })
        .from(users).where(eq(users.id, userId)).limit(1);
      const displayName = u?.displayName ?? u?.username ?? userId;
      const now = new Date();
      const typingFlag = typing ? "true" : "false";
      // Upsert via ON CONFLICT (threadId, userId) — komposit PK på
      // support_thread_presence gjør dette gyldig.
      await db.execute(sql`
        INSERT INTO support_thread_presence (thread_id, user_id, user_name, last_seen_at, typing, typing_updated_at)
        VALUES (${id}, ${userId}, ${displayName}, ${now}, ${typingFlag}, ${now})
        ON CONFLICT (thread_id, user_id) DO UPDATE
        SET last_seen_at = EXCLUDED.last_seen_at,
            user_name = EXCLUDED.user_name,
            typing = EXCLUDED.typing,
            typing_updated_at = EXCLUDED.typing_updated_at
      `);
      try {
        broadcastCrossInstance("support:presence", {
          threadId: id,
          userId,
          userName: displayName,
          typing,
        });
      } catch {}
      res.json({ ok: true });
    } catch (err) { fail(res, "POST /api/admin/support/threads/:id/heartbeat", err); }
  });

  app.get("/api/admin/support/threads/:id/presence", requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const thread = await loadThreadGuarded(id, req, res);
      if (!thread) return;
      // 60s TTL
      const cutoff = new Date(Date.now() - 60_000);
      const rows = await db
        .select()
        .from(supportThreadPresence)
        .where(and(
          eq(supportThreadPresence.threadId, id),
          sql`${supportThreadPresence.lastSeenAt} >= ${cutoff}`,
        ));
      res.json({
        viewers: rows.map((r) => ({
          userId: r.userId,
          userName: r.userName,
          lastSeenAt: r.lastSeenAt.toISOString(),
          typing: r.typing === "true",
          typingUpdatedAt: r.typingUpdatedAt?.toISOString() ?? null,
        })),
      });
    } catch (err) { fail(res, "GET /api/admin/support/threads/:id/presence", err); }
  });

  // ------------------------------------------------------------------
  // Audit-historikk pr. tråd.
  // ------------------------------------------------------------------
  app.get("/api/admin/support/threads/:id/audit", requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const thread = await loadThreadGuarded(id, req, res);
      if (!thread) return;
      const rows = await db
        .select()
        .from(auditLogs)
        .where(and(
          eq(auditLogs.entityType, "support_thread"),
          eq(auditLogs.entityId, id),
        ))
        .orderBy(desc(auditLogs.createdAt))
        .limit(200);
      res.json({
        entries: rows.map((r) => ({
          id: r.id,
          adminUser: r.adminUser,
          action: r.action,
          details: r.details,
          ipAddress: r.ipAddress,
          createdAt: r.createdAt.toISOString(),
        })),
      });
    } catch (err) { fail(res, "GET /api/admin/support/threads/:id/audit", err); }
  });

  // ------------------------------------------------------------------
  // Bulk-handlinger på saks-lista.
  // ------------------------------------------------------------------
  const bulkIdsSchema = z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(200) });

  app.post("/api/admin/support/threads/bulk-assign", requireAdmin, async (req, res) => {
    try {
      const parsed = bulkIdsSchema.extend({ userId: z.string().min(1).max(64).nullable() })
        .safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig body", issues: parsed.error.issues });
      const { ids, userId } = parsed.data;
      if (userId) {
        const [u] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
        if (!u) return res.status(400).json({ error: "Ukjent userId" });
      }
      const allowed = await filterAllowedThreadIds(req, ids);
      if (allowed.length === 0) return res.json({ ok: true, updated: 0 });
      // Task #1893 — fang fra-tilstand før vi muterer, så audit-rader
      // har både from* og to* som påkrevd for case-actions.
      const beforeRows = await db
        .select({ id: supportThreads.id, assignedTo: supportThreads.assignedTo })
        .from(supportThreads)
        .where(inArray(supportThreads.id, allowed));
      const beforeMap = new Map(beforeRows.map((r) => [r.id, r.assignedTo]));
      await db.update(supportThreads)
        .set({ assignedTo: userId })
        .where(inArray(supportThreads.id, allowed));
      for (const id of allowed) {
        await writeAudit(req, "support_thread.bulk_assign", id, {
          fromAssigned: beforeMap.get(id) ?? null,
          toAssigned: userId,
        });
      }
      try {
        broadcastCrossInstance("support:assigned", {
          bulk: true,
          threadIds: allowed,
          toAssigned: userId,
          byUser: adminUserOf(req),
        });
      } catch {}
      res.json({ ok: true, updated: allowed.length });
    } catch (err) { fail(res, "POST /api/admin/support/threads/bulk-assign", err); }
  });

  app.post("/api/admin/support/threads/bulk-priority", requireAdmin, async (req, res) => {
    try {
      const parsed = bulkIdsSchema.extend({ priority: z.enum(["low", "normal", "high", "urgent"]) })
        .safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig body", issues: parsed.error.issues });
      const { ids, priority } = parsed.data;
      const allowed = await filterAllowedThreadIds(req, ids);
      if (allowed.length === 0) return res.json({ ok: true, updated: 0 });
      // Task #1893 — fang fra-tilstand for from/to-audit.
      const beforeRows = await db
        .select({ id: supportThreads.id, priority: supportThreads.priority })
        .from(supportThreads)
        .where(inArray(supportThreads.id, allowed));
      const beforeMap = new Map(beforeRows.map((r) => [r.id, r.priority]));
      await db.update(supportThreads)
        .set({ priority })
        .where(inArray(supportThreads.id, allowed));
      for (const id of allowed) {
        await writeAudit(req, "support_thread.bulk_priority", id, {
          fromPriority: beforeMap.get(id) ?? null,
          toPriority: priority,
        });
      }
      try {
        broadcastCrossInstance("support:priority_changed", {
          bulk: true,
          threadIds: allowed,
          toPriority: priority,
          byUser: adminUserOf(req),
        });
      } catch {}
      res.json({ ok: true, updated: allowed.length });
    } catch (err) { fail(res, "POST /api/admin/support/threads/bulk-priority", err); }
  });

  app.post("/api/admin/support/threads/bulk-close", requireAdmin, async (req, res) => {
    try {
      const parsed = bulkIdsSchema.safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig body", issues: parsed.error.issues });
      const allowed = await filterAllowedThreadIds(req, parsed.data.ids);
      if (allowed.length === 0) return res.json({ ok: true, closed: 0 });
      const now = new Date();
      const rows = await db.select().from(supportThreads).where(inArray(supportThreads.id, allowed));
      let closed = 0;
      for (const t of rows) {
        if (t.status === "resolved" || t.status === "closed") continue;
        const meta = (t.metadata ?? {}) as Record<string, unknown>;
        await db.update(supportThreads)
          .set({
            status: "resolved",
            resolvedAt: now,
            metadata: { ...meta, closedBy: adminUserOf(req), closedAt: now.toISOString(), closedVia: "bulk" },
          })
          .where(eq(supportThreads.id, t.id));
        await writeAudit(req, "support_thread.bulk_close", t.id, {
          fromStatus: t.status,
          toStatus: "resolved",
        });
        try {
          broadcastCrossInstance("support:thread_closed", {
            threadId: t.id,
            frontId: t.frontId,
            fromStatus: t.status,
            closedBy: adminUserOf(req),
            via: "bulk",
          });
        } catch {}
        closed += 1;
      }
      res.json({ ok: true, closed });
    } catch (err) { fail(res, "POST /api/admin/support/threads/bulk-close", err); }
  });

  app.post("/api/admin/support/threads/bulk-export", requireAdmin, async (req, res) => {
    try {
      const parsed = bulkIdsSchema.safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig body", issues: parsed.error.issues });
      const allowed = await filterAllowedThreadIds(req, parsed.data.ids);
      const rows = allowed.length > 0
        ? await db.select().from(supportThreads).where(inArray(supportThreads.id, allowed))
        : [];
      const header = "id,frontId,channel,subject,status,priority,slaCategory,assignedTo,firstResponseAt,resolvedAt,lastCustomerMessageAt,createdAt\n";
      const csvEscape = (v: string | null | undefined) => {
        if (v == null) return "";
        const s = String(v);
        if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
        return s;
      };
      const body = rows.map((r) => [
        r.id, r.frontId, r.channel, r.subject, r.status, r.priority, r.slaCategory,
        r.assignedTo,
        r.firstResponseAt?.toISOString() ?? "",
        r.resolvedAt?.toISOString() ?? "",
        r.lastCustomerMessageAt?.toISOString() ?? "",
        r.createdAt.toISOString(),
      ].map(csvEscape).join(",")).join("\n");
      await writeAudit(req, "support_thread.bulk_export", null, {
        count: rows.length,
        threadIds: allowed,
      });
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="innboks-saker-${Date.now()}.csv"`);
      res.send(header + body);
    } catch (err) { fail(res, "POST /api/admin/support/threads/bulk-export", err); }
  });

  app.post("/api/admin/support/threads/bulk-macro", requireAdmin, async (req, res) => {
    try {
      const parsed = bulkIdsSchema.extend({ macroId: z.string().min(1).max(64) })
        .safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ error: "Ugyldig body", issues: parsed.error.issues });
      const { ids, macroId } = parsed.data;
      const [macro] = await db.select().from(inboxMacros).where(eq(inboxMacros.id, macroId)).limit(1);
      if (!macro) return res.status(404).json({ error: "Makro finnes ikke" });
      const allowed = await filterAllowedThreadIds(req, ids);
      if (allowed.length === 0) return res.json({ ok: true, applied: 0 });
      const adminUser = adminUserOf(req);
      let applied = 0;
      const rows = await db.select().from(supportThreads).where(inArray(supportThreads.id, allowed));
      for (const t of rows) {
        // Lagre makro-svaret som ny utgående melding i tråden.
        // Selve dispatch (e-post/SMS) er ikke implementert i denne
        // iterasjonen — kun persistens + audit + WS-push slik at andre
        // agenter ser at makroen er sendt.
        await db.insert(supportMessages).values({
          threadId: t.id,
          direction: "out",
          channel: t.channel,
          body: macro.body,
          sender: `macro:${macro.id}`,
          metadata: { macroId: macro.id, macroTitle: macro.title, sentBy: adminUser, bulk: true },
        });
        await db.update(supportThreads)
          .set({
            lastAgentMessageAt: new Date(),
            firstResponseAt: t.firstResponseAt ?? new Date(),
          })
          .where(eq(supportThreads.id, t.id));
        await writeAudit(req, "support_thread.bulk_macro", t.id, {
          macroId: macro.id,
          macroTitle: macro.title,
        });
        try {
          broadcastCrossInstance("support:new_message", {
            threadId: t.id,
            frontId: t.frontId,
            direction: "out",
            sender: `macro:${macro.id}`,
            byUser: adminUser,
          });
        } catch {}
        applied += 1;
      }
      // Inkrementer makroens usage_count én gang per bulk-kjøring.
      try {
        await db.execute(sql`UPDATE inbox_macros SET usage_count = usage_count + ${applied} WHERE id = ${macroId}`);
      } catch {}
      res.json({ ok: true, applied });
    } catch (err) { fail(res, "POST /api/admin/support/threads/bulk-macro", err); }
  });

  // ------------------------------------------------------------------
  // Task #1918 — Generer en signert PUT-URL mot privat object storage
  // for vedlegg på e-post-svar. Klienten laster opp direkte mot Google
  // Cloud Storage og får tilbake `objectPath` som senere refereres i
  // POST /reply.
  // ------------------------------------------------------------------
  app.post("/api/admin/support/threads/upload", requireAdmin, async (req, res) => {
    try {
      const parsed = z
        .object({
          filename: z.string().min(1).max(256),
          contentType: z.string().min(1).max(128).optional(),
          size: z.number().int().nonnegative().max(50 * 1024 * 1024).optional(),
        })
        .safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig body", issues: parsed.error.issues });
      }
      const { ObjectStorageService } = await import("../replit_integrations/object_storage/objectStorage");
      const objectStorage = new ObjectStorageService();
      const uploadURL = await objectStorage.getObjectEntityUploadURL();
      const objectPath = objectStorage.normalizeObjectEntityPath(uploadURL);
      res.json({
        uploadURL,
        objectPath,
        filename: parsed.data.filename,
        contentType: parsed.data.contentType ?? null,
      });
    } catch (err) { fail(res, "POST /api/admin/support/threads/upload", err); }
  });

  // ------------------------------------------------------------------
  // Task #1910 — Send svar fra tråd-detalj. E-post går via Resend med
  // Message-ID + In-Reply-To/References-headere så kundens mail-klient
  // beholder threading, og inbound-resolveren matcher neste svar via
  // den samme providerMessageId-en. SMS bruker `sendSmsRaw` (samme
  // helper som auto-ack). Begge skriver `support_messages` (direction
  // 'out') + `communication_logs` slik at tråden er ferdig threadet
  // umiddelbart i UI.
  // ------------------------------------------------------------------
  app.post("/api/admin/support/threads/:id/reply", requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const parsed = replyBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig body", issues: parsed.error.issues });
      }
      const body = parsed.data.body.trim();
      if (!body) return res.status(400).json({ error: "Tom melding" });
      const requestedAttachments = parsed.data.attachments ?? [];

      const [thread] = await db.select().from(supportThreads).where(eq(supportThreads.id, id)).limit(1);
      if (!thread) return res.status(404).json({ error: "Sak finnes ikke" });

      // Front-scope-vakt — samme regel som detalj-routen.
      const frontId = getFrontId(req);
      const role = req.session?.role;
      if (role !== "superadmin" && frontId && thread.frontId && thread.frontId !== frontId) {
        return res.status(404).json({ error: "Sak finnes ikke" });
      }

      const channel = thread.channel as "email" | "sms";
      if (channel !== "email" && channel !== "sms") {
        return res.status(400).json({ error: `Kanal '${channel}' støttes ikke for svar` });
      }

      // Task #1918 — SMS-tråder har ingen MMS-støtte; nekt vedlegg her.
      if (channel === "sms" && requestedAttachments.length > 0) {
        return res.status(400).json({ error: "SMS-svar støtter ikke vedlegg." });
      }

      // Cooldown — sjekk siste utgående melding på tråden.
      try {
        const [last] = await db
          .select({ createdAt: supportMessages.createdAt })
          .from(supportMessages)
          .where(and(eq(supportMessages.threadId, id), eq(supportMessages.direction, "out")))
          .orderBy(desc(supportMessages.createdAt))
          .limit(1);
        if (last?.createdAt) {
          const ageMs = Date.now() - new Date(last.createdAt).getTime();
          if (ageMs < REPLY_COOLDOWN_MS) {
            return res.status(429).json({ error: "Vent et øyeblikk før du sender et nytt svar." });
          }
        }
      } catch (err) {
        logger.warn("AdminSupportThreads", "reply cooldown lookup failed", { error: String(err) });
      }

      // Finn mottaker-adresse: kunden går først, deretter
      // metadata.recipientAddress (lagres ved nye inbound-tråder).
      const meta = (thread.metadata ?? {}) as Record<string, any>;
      let toAddress: string | null = null;
      let recipientName: string | null = (meta.recipientName as string | undefined) ?? null;
      if (thread.customerId) {
        const [c] = await db
          .select({ email: customers.email, phone: customers.phone, firstName: customers.firstName, lastName: customers.lastName })
          .from(customers)
          .where(eq(customers.id, thread.customerId))
          .limit(1);
        if (c) {
          toAddress = channel === "email" ? c.email ?? null : c.phone ?? null;
          if (!recipientName) {
            recipientName = [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || null;
          }
        }
      }
      if (!toAddress) toAddress = (meta.recipientAddress as string | undefined) ?? null;
      if (!toAddress) {
        return res.status(400).json({ error: `Mangler ${channel === "email" ? "e-post" : "telefon"}-adresse for tråden.` });
      }

      // Bygg In-Reply-To/References fra meldinger på tråden — siste
      // inbound provider-id blir In-Reply-To, alle tidligere går i
      // References. (Mail-klienter krever begge for korrekt threading.)
      const allMsgs = await db
        .select()
        .from(supportMessages)
        .where(eq(supportMessages.threadId, id))
        .orderBy(supportMessages.createdAt);
      const idsFromMessages: string[] = [];
      let lastInboundProviderId: string | null = null;
      for (const m of allMsgs) {
        const mm = (m.metadata ?? {}) as Record<string, any>;
        const pid = (mm.providerMessageId as string | undefined) ?? null;
        if (pid) {
          idsFromMessages.push(pid);
          if (m.direction === "in") lastInboundProviderId = pid;
        }
      }
      const inReplyTo = lastInboundProviderId;
      // References = alle tidligere ID-er (in/out) — duplikat-fritt.
      const referencesArr = Array.from(new Set(idsFromMessages));

      // Send e-post / SMS.
      let providerMessageId: string | null = null;
      let outboundMessageId: string | null = null;
      let sendStatus: "sent" | "failed" | "blocked_dev" = "sent";
      let errorMessage: string | null = null;
      let subjectForLog: string | null = null;

      const blocked = process.env.BLOCK_OUTBOUND_COMMS === "true";

      // Task #1918 — last vedlegg fra object storage og base64-kod dem
      // for Resend før vi sender. Validerer total størrelse for å
      // unngå at SDK-en blir bedt om å POSTe en gigant-payload.
      type ResolvedAttachment = { filename: string; contentType?: string; objectPath: string; size: number; content: string };
      const resolvedAttachments: ResolvedAttachment[] = [];
      const attachmentMetaForStorage: Array<{ filename: string; contentType: string | null; objectPath: string; size: number }> = [];
      if (channel === "email" && requestedAttachments.length > 0) {
        try {
          const { ObjectStorageService } = await import("../replit_integrations/object_storage/objectStorage");
          const objectStorage = new ObjectStorageService();
          let totalBytes = 0;
          for (const att of requestedAttachments) {
            const file = await objectStorage.getObjectEntityFile(att.objectPath);
            const [buf] = await file.download();
            totalBytes += buf.byteLength;
            if (totalBytes > REPLY_ATTACHMENT_TOTAL_BYTES_LIMIT) {
              return res.status(413).json({
                error: `Vedleggene er for store (maks ${Math.round(REPLY_ATTACHMENT_TOTAL_BYTES_LIMIT / (1024 * 1024))} MB totalt).`,
              });
            }
            resolvedAttachments.push({
              filename: att.filename,
              contentType: att.contentType,
              objectPath: att.objectPath,
              size: buf.byteLength,
              content: buf.toString("base64"),
            });
            attachmentMetaForStorage.push({
              filename: att.filename,
              contentType: att.contentType ?? null,
              objectPath: att.objectPath,
              size: buf.byteLength,
            });
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          logger.warn("AdminSupportThreads", "reply attachment load failed", { error: msg, threadId: id });
          return res.status(400).json({ error: `Kunne ikke laste vedlegg: ${msg}` });
        }
      }

      if (channel === "email") {
        const baseSubject = stripReplyPrefix(thread.subject) || "Henvendelsen din";
        const subject = `Re: ${baseSubject}`;
        subjectForLog = subject;
        outboundMessageId = buildOutboundMessageId(id);
        const headers: Record<string, string> = {
          "Message-ID": outboundMessageId,
        };
        if (inReplyTo) headers["In-Reply-To"] = inReplyTo;
        const refs = inReplyTo
          ? Array.from(new Set([...referencesArr, inReplyTo]))
          : referencesArr;
        if (refs.length > 0) headers["References"] = refs.join(" ");

        // Enkel HTML — vi støtter linjeskift og kapsler tekst i <pre>.
        const safe = body
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;");
        const html = `<div style="font-family:Inter,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;white-space:pre-wrap">${safe}</div>`;

        if (blocked) {
          sendStatus = "blocked_dev";
          providerMessageId = null;
        } else {
          try {
            const { getResendClient } = await import("../email");
            const { client, fromEmail } = await getResendClient();
            const sendPayload: Record<string, unknown> = {
              from: fromEmail || "Ditt Produkt <noreply@betakaroten.plus>",
              to: toAddress,
              subject,
              html,
              headers,
            };
            if (resolvedAttachments.length > 0) {
              sendPayload.attachments = resolvedAttachments.map((a) => ({
                filename: a.filename,
                content: a.content,
                ...(a.contentType ? { contentType: a.contentType } : {}),
              }));
            }
            const result = await (client.emails.send as (p: any) => Promise<any>)(sendPayload);
            providerMessageId = result?.data?.id ?? null;
          } catch (err) {
            sendStatus = "failed";
            errorMessage = err instanceof Error ? err.message : String(err);
            logger.warn("AdminSupportThreads", "reply email send failed", { error: errorMessage, threadId: id });
          }
        }
      } else {
        // SMS
        if (blocked) {
          sendStatus = "blocked_dev";
        } else {
          try {
            const { sendSmsRaw } = await import("../sms");
            const result = await sendSmsRaw({ to: toAddress, body });
            providerMessageId = result.providerSid;
          } catch (err) {
            sendStatus = "failed";
            errorMessage = err instanceof Error ? err.message : String(err);
            logger.warn("AdminSupportThreads", "reply sms send failed", { error: errorMessage, threadId: id });
          }
        }
      }

      if (sendStatus === "failed") {
        return res.status(502).json({ error: errorMessage || "Sending feilet" });
      }

      // Skriv communication_logs + support_messages. Mail-klientene ekko
      // VÅR Message-ID-header i sin In-Reply-To, ikke Resends interne id
      // — så for e-post lagrer vi `outboundMessageId` (rfc Message-ID)
      // som providerMessageId slik at inbound-resolveren matcher neste
      // svar. Resends send-id beholdes som `providerSendId` for
      // backup-pull-reconciliation. For SMS bruker vi Twilio-SID-en
      // som providerMessageId (samme som auto-ack).
      const idForThreading = channel === "email"
        ? (outboundMessageId ?? providerMessageId)
        : (providerMessageId ?? outboundMessageId);
      const providerSendId = providerMessageId;
      const { storage } = await import("../storage");
      const log = await storage.createCommunicationLog({
        channel,
        type: channel === "email" ? "support_reply" : "support_reply_sms",
        recipientAddress: toAddress,
        recipientName: recipientName ?? null,
        senderAddress: null,
        subject: subjectForLog,
        htmlContent: channel === "email" ? `<pre style="white-space:pre-wrap">${body}</pre>` : null,
        textContent: channel === "email" ? null : body,
        status: sendStatus,
        errorMessage,
        relatedEntityType: "support_thread",
        relatedEntityId: id,
        metadata: {
          direction: "outbound",
          provider: channel === "email" ? "resend" : "twilio",
          providerMessageId: idForThreading,
          providerSendId,
          outboundMessageId,
          inReplyTo,
          references: referencesArr,
          sentBy: adminUserOf(req),
          threadId: id,
          attachments: attachmentMetaForStorage,
        },
      });

      const [msg] = await db
        .insert(supportMessages)
        .values({
          threadId: id,
          direction: "out",
          channel,
          body,
          sender: adminUserOf(req),
          communicationLogId: log.id,
          metadata: {
            providerMessageId: idForThreading,
            providerSendId,
            outboundMessageId,
            inReplyTo,
            references: referencesArr,
            sendStatus,
            sentBy: adminUserOf(req),
            attachments: attachmentMetaForStorage,
          },
        })
        .returning();

      // Oppdater tråden — lastAgentMessageAt + firstResponseAt (kun
      // første gang) + re-åpne hvis lukket.
      const now = new Date();
      const updates: Record<string, any> = { lastAgentMessageAt: now };
      if (!thread.firstResponseAt) updates.firstResponseAt = now;
      if (thread.status === "resolved" || thread.status === "closed" || thread.status === "new") {
        updates.status = thread.status === "new" ? "open" : "open";
      }
      await db.update(supportThreads).set(updates).where(eq(supportThreads.id, id));

      // Audit-rad.
      try {
        await db.insert(auditLogs).values({
          adminUser: adminUserOf(req),
          action: "support_thread.reply",
          entityType: "support_thread",
          entityId: id,
          ipAddress: ipFor(req),
          details: {
            channel,
            to: toAddress,
            sendStatus,
            providerMessageId: idForThreading,
            inReplyTo,
            bodyLength: body.length,
            attachmentCount: attachmentMetaForStorage.length,
            attachmentBytes: attachmentMetaForStorage.reduce((sum, a) => sum + a.size, 0),
          },
        });
      } catch (err) {
        logger.warn("AdminSupportThreads", `audit reply ${id} feilet: ${err}`);
      }

      logger.info("AdminSupportThreads", `Tråd ${id}: svar sendt (${channel}) av ${adminUserOf(req)} → ${toAddress} [${sendStatus}]`);
      res.json({
        ok: true,
        sendStatus,
        message: {
          id: msg.id,
          direction: msg.direction,
          channel: msg.channel,
          body: msg.body,
          sender: msg.sender,
          communicationLogId: msg.communicationLogId,
          createdAt: msg.createdAt.toISOString(),
          metadata: msg.metadata,
        },
      });
    } catch (err) { fail(res, "POST /api/admin/support/threads/:id/reply", err); }
  });

  // ------------------------------------------------------------------
  // Task #1917 — AI-utkast for svar. Bygger draft fra siste inbound +
  // tråd-kontekst + KB-treff og cacher pr. lastInboundMessageId i
  // thread.metadata.aiDraft, så samme tråd ikke regenereres unødig før
  // ny inbound lander. Klienten kan tvinge regenerering med ?force=1.
  // ------------------------------------------------------------------
  app.post("/api/admin/support/threads/:id/ai-draft", requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const force = req.query.force === "1" || req.query.force === "true";
      const thread = await loadThreadGuarded(id, req, res);
      if (!thread) return;

      const allMsgs = await db
        .select()
        .from(supportMessages)
        .where(eq(supportMessages.threadId, id))
        .orderBy(supportMessages.createdAt);

      const inbound = allMsgs.filter((m) => m.direction === "in");
      const lastInbound = inbound[inbound.length - 1] ?? null;
      if (!lastInbound) {
        return res.status(400).json({ error: "Ingen kundemelding å svare på." });
      }

      const meta = (thread.metadata ?? {}) as Record<string, any>;
      const cached = meta.aiDraft as
        | { body: string; basedOnMessageId: string; generatedAt: string; model: string }
        | undefined;
      if (!force && cached && cached.basedOnMessageId === lastInbound.id && cached.body) {
        return res.json({
          draft: cached.body,
          basedOnMessageId: cached.basedOnMessageId,
          generatedAt: cached.generatedAt,
          model: cached.model,
          cached: true,
        });
      }

      // Kunde-snapshot for tone og personalisering.
      let customerName: string | null = null;
      if (thread.customerId) {
        const [c] = await db
          .select({ firstName: customers.firstName, lastName: customers.lastName })
          .from(customers)
          .where(eq(customers.id, thread.customerId))
          .limit(1);
        if (c) {
          customerName = [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || null;
        }
      }
      if (!customerName) {
        customerName = (meta.recipientName as string | undefined) ?? null;
      }

      // KB-treff (best-effort) — samme søk som /api/admin/kb/search bruker.
      let kbContext = "";
      try {
        const q = String(lastInbound.body || "").trim().slice(0, 200);
        if (q) {
          const rows = await db
            .select({ title: kbArticles.title, body: kbArticles.body })
            .from(kbArticles)
            .where(and(
              eq(kbArticles.isActive, true),
              or(ilike(kbArticles.title, `%${q}%`), ilike(kbArticles.body, `%${q}%`)),
            ))
            .orderBy(desc(kbArticles.usageCount))
            .limit(3);
          if (rows.length > 0) {
            kbContext = rows
              .map((r, i) => `(${i + 1}) ${r.title}\n${String(r.body || "").slice(0, 400)}`)
              .join("\n\n");
          }
        }
      } catch (err) {
        logger.warn("AdminSupportThreads", "ai-draft KB lookup failed", { error: String(err) });
      }

      // Bygg samtale-historikk (siste 6 meldinger holder).
      const history = allMsgs.slice(-6).map((m) => {
        const who = m.direction === "in" ? "Kunde" : "Agent";
        return `${who}: ${String(m.body || "").slice(0, 600)}`;
      }).join("\n");

      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) {
        return res.status(503).json({ error: "OpenAI er ikke konfigurert (mangler OPENAI_API_KEY)." });
      }

      const channel = thread.channel === "sms" ? "SMS" : "e-post";
      const channelHint =
        thread.channel === "sms"
          ? "Hold svaret kort (maks 2-3 setninger, under 320 tegn) — det sendes som SMS."
          : "Skriv et personlig, varmt e-post-svar (4-8 setninger). Avslutt med en hilsen, ingen signatur.";

      let draftText = "";
      let model = "gpt-4o-mini";
      try {
        const { default: OpenAI } = await import("openai");
        const openai = new OpenAI({ apiKey });
        const subject = thread.subject ? `Emne: ${thread.subject}\n\n` : "";
        const kbBlock = kbContext
          ? `\n\nRelevante kunnskapsbase-artikler du kan basere svaret på:\n${kbContext}`
          : "";
        const nameBlock = customerName ? `\n\nKundens navn: ${customerName}` : "";
        const response = await openai.chat.completions.create({
          model,
          max_completion_tokens: 600,
          messages: [
            {
              role: "system",
              content:
                "Du er kundeservice-agent for Ditt Produkt, en norsk nettbutikk for beta-karoten-tilskudd. " +
                "Skriv et utkast til svar på norsk (bokmål) i en varm, profesjonell og hjelpsom tone. " +
                "Svar konkret på kundens spørsmål. Bruk kun fakta som finnes i samtale-historikken eller " +
                "kunnskapsbase-utdragene — IKKE finn opp leveringsdatoer, ordre-numre, beløp eller løfter. " +
                "Hvis du mangler info for å svare, foreslå hva agenten kan sjekke før sending. " +
                "Returner KUN selve svar-teksten, ingen overskrifter eller kommentarer.",
            },
            {
              role: "user",
              content:
                `Kanal: ${channel}. ${channelHint}${nameBlock}\n\n${subject}` +
                `Samtale så langt:\n${history}${kbBlock}\n\n` +
                `Skriv utkast til neste agent-svar nå.`,
            },
          ],
        });
        draftText = (response.choices[0]?.message?.content ?? "").trim();
        if (!draftText) throw new Error("Tomt svar fra modellen");
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn("AdminSupportThreads", "ai-draft generation failed", { error: msg, threadId: id });
        return res.status(502).json({ error: `Kunne ikke generere AI-utkast: ${msg}` });
      }

      const generatedAt = new Date().toISOString();
      // Generering nullstiller en eventuell tidligere "avvist" — ellers
      // ville UI fortsatt skjult det nye utkastet.
      const newMeta = {
        ...meta,
        aiDraft: {
          body: draftText,
          basedOnMessageId: lastInbound.id,
          generatedAt,
          model,
          dismissedForMessageId: null,
        },
      };
      try {
        await db
          .update(supportThreads)
          .set({ metadata: newMeta })
          .where(eq(supportThreads.id, id));
      } catch (err) {
        logger.warn("AdminSupportThreads", "ai-draft cache write failed", { error: String(err) });
      }

      res.json({
        draft: draftText,
        basedOnMessageId: lastInbound.id,
        generatedAt,
        model,
        cached: false,
      });
    } catch (err) { fail(res, "POST /api/admin/support/threads/:id/ai-draft", err); }
  });

  // ------------------------------------------------------------------
  // Avvis (skjul) AI-utkastet — lagrer dismissedForMessageId i metadata
  // så draft ikke automatisk vises igjen før ny inbound lander.
  // ------------------------------------------------------------------
  app.post("/api/admin/support/threads/:id/ai-draft/dismiss", requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const thread = await loadThreadGuarded(id, req, res);
      if (!thread) return;
      const meta = (thread.metadata ?? {}) as Record<string, any>;
      const inbound = await db
        .select({ id: supportMessages.id })
        .from(supportMessages)
        .where(and(eq(supportMessages.threadId, id), eq(supportMessages.direction, "in")))
        .orderBy(desc(supportMessages.createdAt))
        .limit(1);
      const lastInboundId = inbound[0]?.id ?? null;
      const newMeta = {
        ...meta,
        aiDraft: {
          ...(meta.aiDraft ?? {}),
          dismissedForMessageId: lastInboundId,
          dismissedAt: new Date().toISOString(),
        },
      };
      await db.update(supportThreads).set({ metadata: newMeta }).where(eq(supportThreads.id, id));
      res.json({ ok: true, dismissedForMessageId: lastInboundId });
    } catch (err) { fail(res, "POST /api/admin/support/threads/:id/ai-draft/dismiss", err); }
  });

  // ------------------------------------------------------------------
  // Task #1894 — Send svar (e-post eller SMS) + logg melding i tråd.
  // ------------------------------------------------------------------
  const sendReplySchema = z.object({
    body: z.string().min(1).max(8000),
    channel: z.enum(["email", "sms"]).optional(),
    subject: z.string().max(300).optional(),
  });
  // ------------------------------------------------------------------
  // Task #1894 — Opprett ny tråd manuelt fra "Ny sak"-modal i innboksen.
  // Dette er en lett-versjon: agenten skriver inn kontaktpunkt + emne +
  // første-melding. Vi prøver å koble til eksisterende kunde via e-post,
  // men oppretter aldri en ny customer-rad herfra. Selve første-svaret
  // kan sendes via det vanlige /messages-endepunktet etterpå.
  // ------------------------------------------------------------------
  app.post("/api/admin/support/threads", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        channel: z.enum(["email", "sms", "chat", "phone"]),
        subject: z.string().min(1).max(200),
        body: z.string().min(1).max(8000),
        contactEmail: z.string().email().optional(),
        contactPhone: z.string().min(3).max(32).optional(),
        slaCategory: z.string().min(1).max(32).optional(),
        priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
      });
      const parsed = schema.safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const { channel, subject, body, contactEmail, contactPhone, slaCategory, priority } = parsed.data;
      if (!contactEmail && !contactPhone) {
        return res.status(400).json({ error: "Trenger e-post eller telefon" });
      }

      let customerId: string | null = null;
      if (contactEmail) {
        const [c] = await db.select({ id: customers.id }).from(customers).where(eq(customers.email, contactEmail)).limit(1);
        customerId = c?.id ?? null;
      }

      const meta: Record<string, unknown> = { source: "manual_admin" };
      if (contactEmail) meta.contactEmail = contactEmail;
      if (contactPhone) meta.contactPhone = contactPhone;

      const [thread] = await db.insert(supportThreads).values({
        frontId: getFrontId(req),
        customerId,
        channel,
        subject,
        status: "open",
        priority: priority ?? "normal",
        slaCategory: slaCategory ?? "default",
        lastCustomerMessageAt: new Date(),
        metadata: meta,
      }).returning({ id: supportThreads.id });

      await db.insert(supportMessages).values({
        threadId: thread.id,
        direction: "in",
        channel,
        body,
        sender: contactEmail ?? contactPhone ?? "manuell",
        metadata: { manual: true },
      });

      try {
        await ensureSupportThreadEventsTable();
        await db.execute(sql`
          insert into support_thread_events (thread_id, kind, agent_id, payload)
          values (${thread.id}, 'thread.created', ${adminUserOf(req)}, ${JSON.stringify({ channel, subject })}::jsonb)
        `);
      } catch (e) {
        logger.warn("AdminSupportThreads", "Klarte ikke logge thread.created", { error: e instanceof Error ? e.message : String(e) });
      }

      res.json({ ok: true, threadId: thread.id });
    } catch (err) { fail(res, "POST /threads", err); }
  });

  app.post("/api/admin/support/threads/:id/messages", requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const parsed = sendReplySchema.safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

      const [thread] = await db.select().from(supportThreads).where(eq(supportThreads.id, id)).limit(1);
      if (!thread) return res.status(404).json({ error: "Sak finnes ikke" });

      const channel = parsed.data.channel ?? (thread.channel === "sms" ? "sms" : "email");
      const recipient = await resolveThreadRecipient(thread, channel);
      if (!recipient) {
        return res.status(400).json({ error: `Mangler ${channel === "sms" ? "telefon" : "e-post"} for kunden` });
      }

      const t0 = Date.now();
      let ok = false;
      let error: string | undefined;
      let logId: string | null = null;

      if (channel === "email") {
        const { sendGenericEmail } = await import("../email");
        const subject = parsed.data.subject ?? thread.subject ?? "Svar fra Ditt Produkt";
        const html = `<div style="font-family:Inter,system-ui,sans-serif;font-size:14px;line-height:1.5;white-space:pre-wrap">${parsed.data.body.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]!))}</div>`;
        const result = await sendGenericEmail({
          to: recipient,
          subject,
          html,
          text: parsed.data.body,
          type: "support_reply",
          relatedEntityType: "support_thread",
          relatedEntityId: id,
        });
        ok = result.ok;
        error = result.error;
      } else {
        const { sendGenericSms } = await import("../sms");
        const result = await sendGenericSms({
          to: recipient,
          body: parsed.data.body,
          type: "support_reply",
          relatedEntityType: "support_thread",
          relatedEntityId: id,
        });
        ok = result.ok;
        error = result.error;
      }

      if (!ok) return res.status(502).json({ error: error ?? "Kunne ikke sende" });

      const now = new Date();
      const [inserted] = await db.insert(supportMessages).values({
        threadId: id,
        direction: "out",
        channel,
        body: parsed.data.body,
        sender: adminUserOf(req),
        communicationLogId: logId,
        metadata: {},
      }).returning();

      const updates: Record<string, unknown> = { lastAgentMessageAt: now };
      if (!thread.firstResponseAt) updates.firstResponseAt = now;
      if (thread.status === "open") updates.status = "pending";
      await db.update(supportThreads).set(updates).where(eq(supportThreads.id, id));

      try {
        await ensureSupportThreadEventsTable();
        await db.execute(sql`
          INSERT INTO support_thread_events (thread_id, kind, agent_id, payload)
          VALUES (${id}, 'send', ${adminUserOf(req)}, ${JSON.stringify({ channel, latencyMs: Date.now() - t0, length: parsed.data.body.length })}::jsonb)
        `);
      } catch (err) {
        logger.warn("AdminSupportThreads", `event-logg feilet for send ${id}: ${err}`);
      }

      res.status(201).json({ ok: true, messageId: inserted.id });
    } catch (err) { fail(res, "POST /api/admin/support/threads/:id/messages", err); }
  });

  // ------------------------------------------------------------------
  // Task #1894 — Telemetry-events fra UI (ai_draft.used, kb.inserted, macro.used).
  // ------------------------------------------------------------------
  const eventSchema = z.object({
    kind: z.string().min(1).max(64),
    payload: z.record(z.unknown()).optional(),
  });
  app.post("/api/admin/support/threads/:id/events", requireAdmin, async (req, res) => {
    try {
      const id = req.params.id;
      const parsed = eventSchema.safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      await ensureSupportThreadEventsTable();
      await db.execute(sql`
        INSERT INTO support_thread_events (thread_id, kind, agent_id, payload)
        VALUES (${id}, ${parsed.data.kind}, ${adminUserOf(req)}, ${JSON.stringify(parsed.data.payload ?? {})}::jsonb)
      `);
      res.json({ ok: true });
    } catch (err) { fail(res, "POST /api/admin/support/threads/:id/events", err); }
  });

  // ------------------------------------------------------------------
  // Task #1894 — Inboks-KPI rebuild.
  // ------------------------------------------------------------------
  app.get("/api/admin/support/inbox-kpi", requireAdmin, async (req, res) => {
    try {
      const frontId = getFrontId(req);
      const days = Math.min(90, Math.max(1, parseInt(String(req.query.days ?? 7), 10) || 7));
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

      const frontCond = frontId ? or(eq(supportThreads.frontId, frontId), isNull(supportThreads.frontId)) : undefined;

      const openRow = await db.select({ count: sql<number>`COUNT(*)::int` }).from(supportThreads)
        .where(and(frontCond, sql`${supportThreads.status} IN ('open', 'pending')`));
      const resolvedRow = await db.select({ count: sql<number>`COUNT(*)::int` }).from(supportThreads)
        .where(and(frontCond, eq(supportThreads.status, "resolved"), gte(supportThreads.resolvedAt, since)));

      const frtRow = await db.select({
        avg: sql<number>`COALESCE(AVG(EXTRACT(EPOCH FROM (${supportThreads.firstResponseAt} - ${supportThreads.createdAt}))/60), 0)::float`,
      }).from(supportThreads).where(and(frontCond, gte(supportThreads.createdAt, since), sql`${supportThreads.firstResponseAt} IS NOT NULL`));

      const resTimeRow = await db.select({
        avg: sql<number>`COALESCE(AVG(EXTRACT(EPOCH FROM (${supportThreads.resolvedAt} - ${supportThreads.createdAt}))/60), 0)::float`,
      }).from(supportThreads).where(and(frontCond, gte(supportThreads.resolvedAt, since)));

      const csatRow = await db.select({
        total: sql<number>`COUNT(*)::int`,
        avg: sql<number>`COALESCE(AVG(${csatResponses.score}), 0)::float`,
      }).from(csatResponses).where(gte(csatResponses.submittedAt, since));

      const openByCat = await db.select({
        category: supportThreads.slaCategory,
        count: sql<number>`COUNT(*)::int`,
      }).from(supportThreads)
        .where(and(frontCond, sql`${supportThreads.status} IN ('open', 'pending')`))
        .groupBy(supportThreads.slaCategory);

      res.json({
        days,
        open: Number(openRow[0]?.count ?? 0),
        resolvedInWindow: Number(resolvedRow[0]?.count ?? 0),
        avgFirstResponseMinutes: Number(frtRow[0]?.avg ?? 0),
        avgResolutionMinutes: Number(resTimeRow[0]?.avg ?? 0),
        csat: { total: Number(csatRow[0]?.total ?? 0), average: Number(csatRow[0]?.avg ?? 0) },
        openByCategory: openByCat.map((r) => ({ category: r.category, count: Number(r.count) })),
      });
    } catch (err) { fail(res, "GET /api/admin/support/inbox-kpi", err); }
  });

  // ------------------------------------------------------------------
  // Task #1894 — Agent-leaderboard (snitt-tider, antall + send-events).
  // Task #1923 — Beriket med CSAT-snitt + 30-dagers daglig trend per agent.
  //   CSAT-svar lagres i `csat_responses` med `ticket_ref` på formen
  //   `thread:<threadId>`. Vi kobler tilbake til `support_threads.assigned_to`
  //   for å gruppere svar mot rett agent — `csat_responses.agent_id` settes
  //   ikke alltid (public submit), så den joinen er kilden til sannhet.
  // ------------------------------------------------------------------
  app.get("/api/admin/support/agent-stats", requireAdmin, async (req, res) => {
    try {
      const days = Math.min(180, Math.max(1, parseInt(String(req.query.days ?? 30), 10) || 30));
      // Event-vinduet beholder rullende 24t-grense (bakover-kompat).
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const sinceIso = since.toISOString();
      // Trend-vinduet er kalender-dager: indeks 0 = (i dag - (days-1)) UTC-midnatt,
      // siste indeks = i dag. Sikrer at dagens svar alltid havner i siste sparkline-punkt.
      const todayMidnight = new Date();
      todayMidnight.setUTCHours(0, 0, 0, 0);
      const trendStart = new Date(todayMidnight.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
      const trendStartIso = trendStart.toISOString();
      await ensureSupportThreadEventsTable();
      const rows = await db.execute(sql`
        SELECT
          agent_id,
          COUNT(*) FILTER (WHERE kind = 'send')::int AS sends,
          COUNT(*) FILTER (WHERE kind = 'ai_draft.used')::int AS ai_draft_used,
          COUNT(*) FILTER (WHERE kind = 'kb.inserted')::int AS kb_inserted,
          COUNT(*) FILTER (WHERE kind = 'macro.used')::int AS macro_used,
          COALESCE(AVG((payload->>'latencyMs')::float) FILTER (WHERE kind = 'send'), 0)::float AS avg_send_latency_ms
        FROM support_thread_events
        WHERE created_at >= ${sinceIso}::timestamp AND agent_id IS NOT NULL
        GROUP BY agent_id
        ORDER BY sends DESC
        LIMIT 50
      `);

      // CSAT-aggregat per agent (totalsnitt + antall siste N dager).
      const csatTotals = await db.execute(sql`
        SELECT
          COALESCE(NULLIF(c.agent_id, ''), t.assigned_to) AS agent_id,
          AVG(c.score)::float AS csat_avg,
          COUNT(*)::int AS csat_count
        FROM csat_responses c
        LEFT JOIN support_threads t ON ('thread:' || t.id) = c.ticket_ref
        WHERE c.submitted_at >= ${sinceIso}::timestamp
        GROUP BY agent_id
        HAVING COALESCE(NULLIF(c.agent_id, ''), t.assigned_to) IS NOT NULL
      `);

      // CSAT per agent per dag (for sparkline). Bruker trend-vinduet
      // (kalender-dager fra trendStart til i dag) slik at indeks 0 alltid
      // er trendStart og siste indeks alltid er i dag.
      const csatDaily = await db.execute(sql`
        SELECT
          COALESCE(NULLIF(c.agent_id, ''), t.assigned_to) AS agent_id,
          (date_trunc('day', c.submitted_at))::date AS day,
          AVG(c.score)::float AS avg_score
        FROM csat_responses c
        LEFT JOIN support_threads t ON ('thread:' || t.id) = c.ticket_ref
        WHERE c.submitted_at >= ${trendStartIso}::timestamp
        GROUP BY agent_id, day
        HAVING COALESCE(NULLIF(c.agent_id, ''), t.assigned_to) IS NOT NULL
      `);

      type CsatTotal = { agentId: string; csatAverage: number; csatCount: number; csatTrend: Array<number | null> };
      const csatMap = new Map<string, CsatTotal>();

      // Initialiser totalsraderne.
      const csatTotalRows = ((csatTotals as { rows?: any[] }).rows ?? (csatTotals as unknown as any[]));
      for (const r of csatTotalRows) {
        const agentId = String(r.agent_id);
        csatMap.set(agentId, {
          agentId,
          csatAverage: Number(r.csat_avg ?? 0),
          csatCount: Number(r.csat_count ?? 0),
          csatTrend: new Array(days).fill(null),
        });
      }

      // Bygg sparkline-array (lengde = days, indeks 0 = trendStart, siste = i dag).
      const csatDailyRows = ((csatDaily as { rows?: any[] }).rows ?? (csatDaily as unknown as any[]));
      for (const r of csatDailyRows) {
        const agentId = String(r.agent_id);
        const entry = csatMap.get(agentId);
        if (!entry) continue;
        // `r.day` er en `date` fra Postgres → tolkes som UTC-midnatt.
        const day = new Date(r.day);
        const idx = Math.floor((day.getTime() - trendStart.getTime()) / (24 * 60 * 60 * 1000));
        if (idx >= 0 && idx < days) {
          entry.csatTrend[idx] = Number(r.avg_score ?? 0);
        }
      }

      const eventRows = ((rows as { rows?: any[] }).rows ?? (rows as unknown as any[]));
      const merged = new Map<string, any>();
      for (const r of eventRows) {
        const agentId = String(r.agent_id);
        const csat = csatMap.get(agentId);
        merged.set(agentId, {
          agentId,
          sends: Number(r.sends ?? 0),
          aiDraftUsed: Number(r.ai_draft_used ?? 0),
          kbInserted: Number(r.kb_inserted ?? 0),
          macroUsed: Number(r.macro_used ?? 0),
          avgSendLatencyMs: Number(r.avg_send_latency_ms ?? 0),
          csatAverage: csat ? Number(csat.csatAverage.toFixed(2)) : null,
          csatCount: csat?.csatCount ?? 0,
          csatTrend: csat?.csatTrend ?? new Array(days).fill(null),
        });
      }
      // Agenter som har CSAT-svar men ingen send-events skal også vises.
      for (const [agentId, csat] of csatMap.entries()) {
        if (merged.has(agentId)) continue;
        merged.set(agentId, {
          agentId,
          sends: 0,
          aiDraftUsed: 0,
          kbInserted: 0,
          macroUsed: 0,
          avgSendLatencyMs: 0,
          csatAverage: Number(csat.csatAverage.toFixed(2)),
          csatCount: csat.csatCount,
          csatTrend: csat.csatTrend,
        });
      }

      const list = Array.from(merged.values()).sort((a, b) => b.sends - a.sends || b.csatCount - a.csatCount);
      res.json({ days, agents: list });
    } catch (err) { fail(res, "GET /api/admin/support/agent-stats", err); }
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

// ---------------------------------------------------------------------
// Task #1894 — Helpers for events-tabell, CSAT-gate og recipient-resolve.
// ---------------------------------------------------------------------
let supportThreadEventsTableEnsured = false;
async function ensureSupportThreadEventsTable(): Promise<void> {
  if (supportThreadEventsTableEnsured) return;
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS support_thread_events (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      thread_id varchar NOT NULL,
      kind text NOT NULL,
      agent_id text,
      payload jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamp NOT NULL DEFAULT NOW()
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS support_thread_events_thread_idx ON support_thread_events(thread_id, kind)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS support_thread_events_agent_kind_idx ON support_thread_events(agent_id, kind, created_at)`);
  supportThreadEventsTableEnsured = true;
}

async function getCsatAutosendEnabled(): Promise<boolean> {
  try {
    const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, "csat_autosend_enabled")).limit(1);
    if (!row) return true;
    const v = (row.value ?? {}) as Record<string, unknown>;
    if (typeof v.enabled === "boolean") return v.enabled;
    return true;
  } catch { return true; }
}

async function hasMarketingConsent(customerId: string): Promise<boolean> {
  try {
    const [row] = await db.select().from(consentLog)
      .where(and(eq(consentLog.customerId, customerId), eq(consentLog.isCurrent, true)))
      .orderBy(desc(consentLog.createdAt)).limit(1);
    if (!row) return false;
    const purposes = (row.purposes ?? {}) as Record<string, unknown>;
    return purposes.marketing === true;
  } catch { return false; }
}

async function resolveThreadEmail(thread: { customerId: string | null; metadata: unknown }): Promise<string | null> {
  const meta = (thread.metadata ?? {}) as Record<string, unknown>;
  if (typeof meta.contactEmail === "string" && meta.contactEmail.includes("@")) return meta.contactEmail;
  if (thread.customerId) {
    const [c] = await db.select().from(customers).where(eq(customers.id, thread.customerId)).limit(1);
    if (c?.email) return c.email;
  }
  return null;
}

async function resolveThreadRecipient(
  thread: { customerId: string | null; metadata: unknown },
  channel: "email" | "sms",
): Promise<string | null> {
  if (channel === "email") return resolveThreadEmail(thread);
  const meta = (thread.metadata ?? {}) as Record<string, unknown>;
  if (typeof meta.contactPhone === "string" && meta.contactPhone.length > 0) return meta.contactPhone;
  if (thread.customerId) {
    const [c] = await db.select().from(customers).where(eq(customers.id, thread.customerId)).limit(1);
    if (c?.phone) return c.phone;
  }
  return null;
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
