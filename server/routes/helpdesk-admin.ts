// Task #2445 — Helpdesk admin API: tickets, replies, macros, SLA, business
// hours. Tenant-scoped via req.tenantContext. Auth via requireAdmin.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { logAudit } from "../audit";
import {
  helpdeskTicketMacros,
  helpdeskSlaPolicies,
  helpdeskTicketChannels,
  businessHolidays,
  helpdeskTickets,
  helpdeskTicketMessages,
  helpdeskKbArticles,
  helpdeskKbGaps,
  helpdeskTicketCsat,
  users,
} from "@shared/schema";
import {
  getKbArticle, listKbArticles, searchKbArticles, slugify, incrementKbUsage,
  snapshotKbArticleVersion, listKbArticleVersions,
} from "../services/helpdesk/kb";
import { scheduleKbEmbeddingRefresh } from "../services/helpdesk/kb-embeddings";
import {
  appendMessage,
  dispatchCsatForTicket,
  getTicketWithMessages,
  listTickets,
} from "../services/helpdesk/ticket-store";
import { gte, inArray, isNull, lte } from "drizzle-orm";
import {
  assignTicket, claimTicket, releaseTicket, setTicketPriority, setTicketStatus,
  takeoverChatTicket,
} from "../services/helpdesk/queue-service";
import { applyMacro, previewMacro } from "../services/helpdesk/macros";
import {
  ensureDefaultPolicy, evaluateSlaState, DEFAULT_TARGETS,
} from "../services/helpdesk/sla-clock";
import {
  DEFAULT_WEEKLY, getBusinessHours, upsertBusinessHours,
} from "../services/helpdesk/business-hours";

const TAG = "HelpdeskAdmin";

function tenantId(req: Request): string | null {
  return req.tenantContext?.tenantId ?? null;
}

function requireTenant(req: Request, res: Response): string | null {
  const t = tenantId(req);
  if (!t) {
    res.status(403).json({ error: "Mangler tenant-kontekst" });
    return null;
  }
  return t;
}

const createTicketSchema = z.object({
  subject: z.string().min(1).max(500),
  channel: z.enum(["email","sms","web_chat","instagram_dm","facebook_dm","tiktok_dm"]).default("email"),
  contactEmail: z.string().email().optional().nullable(),
  contactName: z.string().optional().nullable(),
  contactPhone: z.string().optional().nullable(),
  priority: z.enum(["low","normal","high","urgent"]).optional(),
  bodyText: z.string().min(1),
  customerId: z.string().optional().nullable(),
});

const replySchema = z.object({
  bodyText: z.string().min(1),
  isInternalNote: z.boolean().optional(),
});

const updateTicketSchema = z.object({
  status: z.string().optional(),
  priority: z.string().optional(),
  assigneeUserId: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
});

const macroSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().optional().nullable(),
  bodyTemplate: z.string().min(1),
  actions: z.array(z.object({ type: z.string(), value: z.string() })).optional(),
  isActive: z.boolean().optional(),
});

const slaSchema = z.object({
  name: z.string().min(1),
  isDefault: z.boolean().optional(),
  pauseOutsideBusinessHours: z.boolean().optional(),
  targets: z.record(z.object({ firstResponseMin: z.number(), resolutionMin: z.number() })),
});

const businessHoursSchema = z.object({
  timezone: z.string().min(1),
  weekly: z.record(z.array(z.object({ open: z.string(), close: z.string() }))),
});

const holidaySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  label: z.string().optional().nullable(),
});

export function registerHelpdeskAdminRoutes(app: Express): void {
  // ---------- Tickets ----------
  app.get("/api/admin/helpdesk/tickets", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const rawAssignee = typeof req.query.assignee === "string" ? req.query.assignee : undefined;
    // Task #2483 — `assignee=me` resolves til req.session.userId så agenten kan
    // togle "Mine saker med CSAT" / "Mine lave (≤2)" fra innboks-headeren uten
    // å kjenne sin egen id.
    const assignee = rawAssignee === "me"
      ? (req.session?.userId ?? undefined)
      : rawAssignee;
    const channel = typeof req.query.channel === "string" ? req.query.channel : undefined;
    const search = typeof req.query.search === "string" ? req.query.search : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 50;
    const offset = req.query.offset ? Number(req.query.offset) : 0;
    const csatAnsweredOnly = req.query.csatAnsweredOnly === "1" || req.query.csatAnsweredOnly === "true";
    const csatScoreMaxRaw = typeof req.query.csatScoreMax === "string" ? parseInt(req.query.csatScoreMax, 10) : NaN;
    const csatScoreMax = Number.isFinite(csatScoreMaxRaw) && csatScoreMaxRaw >= 1 && csatScoreMaxRaw <= 5
      ? csatScoreMaxRaw
      : undefined;
    const data = await listTickets({
      tenantId: t,
      status,
      assigneeUserId: assignee === "unassigned" ? null : assignee,
      channel, search, limit, offset,
      csatAnsweredOnly: csatAnsweredOnly || csatScoreMax !== undefined,
      csatScoreMax,
    });
    // Task #2853 — eksponer kompakt dispatch-status pr. ticket basert på
    // siste agent-svar med dispatchMeta. Lar kø-listen vise retry-/manuell-
    // oppfølging-badger uten at agenten må åpne hver enkelt sak.
    const ticketIds = data.tickets.map((tk) => tk.id);
    const dispatchByTicket = new Map<string, {
      ok: boolean;
      dryRun: boolean;
      reason: string | null;
      error: string | null;
      retryAttempts: number;
      manualFollowupRequired: boolean;
      willRetry: boolean;
      lastRetryAt: string | null;
      sentAt: string;
    }>();
    if (ticketIds.length > 0) {
      const RETRY_MAX_ATTEMPTS = 6;
      const lastAgentRows = await db.execute(sql`
        SELECT DISTINCT ON (ticket_id) ticket_id, dispatch_meta, sent_at
        FROM helpdesk_ticket_messages
        WHERE tenant_id = ${t}
          AND author_kind = 'agent'
          AND dispatch_meta IS NOT NULL
          AND ticket_id IN (${sql.join(ticketIds.map((id) => sql`${id}`), sql`, `)})
        ORDER BY ticket_id, sent_at DESC
      `);
      const rows = (lastAgentRows as unknown as {
        rows: Array<{ ticket_id: string; dispatch_meta: Record<string, unknown> | null; sent_at: string | Date }>;
      }).rows ?? [];
      for (const r of rows) {
        const meta = (r.dispatch_meta ?? {}) as Record<string, unknown>;
        const retryAttempts = typeof meta.retryAttempts === "number" ? meta.retryAttempts : 0;
        const manualFollowupRequired = meta.manualFollowupRequired === true;
        const ok = meta.ok === true;
        const dryRun = meta.dryRun === true;
        const reason = typeof meta.reason === "string" ? meta.reason : null;
        const error = typeof meta.error === "string" ? meta.error : null;
        const lastRetryAt = typeof meta.lastRetryAt === "string" ? meta.lastRetryAt : null;
        const isRetryable = !manualFollowupRequired && (
          meta.ok === false || (dryRun && reason === "resend_unavailable")
        );
        const willRetry = isRetryable && retryAttempts < RETRY_MAX_ATTEMPTS;
        dispatchByTicket.set(r.ticket_id, {
          ok, dryRun, reason, error,
          retryAttempts, manualFollowupRequired, willRetry, lastRetryAt,
          sentAt: r.sent_at instanceof Date ? r.sent_at.toISOString() : String(r.sent_at),
        });
      }
    }
    // Task #2868 — Live-indikator: marker tickets der besøkende har en
    // åpen web-chat-session med aktivitet siste 90 sek. Lar agent se i
    // kølisten hvem som faktisk sitter i widgeten akkurat nå.
    const chatActiveTicketIds = new Set<string>();
    if (ticketIds.length > 0) {
      const webChatIds = data.tickets
        .filter((tk) => tk.channel === "web_chat")
        .map((tk) => tk.id);
      if (webChatIds.length > 0) {
        const activeRows = await db.execute(sql`
          SELECT DISTINCT ticket_id
          FROM helpdesk_chat_sessions
          WHERE tenant_id = ${t}
            AND ticket_id IN (${sql.join(webChatIds.map((id) => sql`${id}`), sql`, `)})
            AND status <> 'closed'
            AND last_activity_at > NOW() - INTERVAL '90 seconds'
        `);
        const rows = (activeRows as unknown as { rows: Array<{ ticket_id: string }> }).rows ?? [];
        for (const r of rows) chatActiveTicketIds.add(r.ticket_id);
      }
    }
    const enriched = data.tickets.map((tk) => ({
      ...tk,
      sla: evaluateSlaState(tk),
      dispatchStatus: dispatchByTicket.get(tk.id) ?? null,
      chatLive: chatActiveTicketIds.has(tk.id),
    }));
    res.json({ tickets: enriched, total: data.total });
  });

  app.get("/api/admin/helpdesk/tickets/:id", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const data = await getTicketWithMessages(t, req.params.id);
    if (!data) return res.status(404).json({ error: "ikke funnet" });
    // Task #2472 — eksponer CSAT-status pr. ticket så agent ser score+kommentar i detalj-panelet.
    const [csatRow] = await db.select({
      score: helpdeskTicketCsat.score,
      comment: helpdeskTicketCsat.comment,
      sentAt: helpdeskTicketCsat.sentAt,
      answeredAt: helpdeskTicketCsat.answeredAt,
      channel: helpdeskTicketCsat.channel,
    })
      .from(helpdeskTicketCsat)
      .where(and(
        eq(helpdeskTicketCsat.tenantId, t),
        eq(helpdeskTicketCsat.ticketId, data.ticket.id),
      ))
      .limit(1);
    // Task #2842 — Eksponer test-modus-status for DM-kanal-credentials slik
    // at reply-boksen kan varsle agenten FØR de trykker "Send svar" at
    // svaret blir logget som dry-run i stedet for å nå kunden.
    let channelTestMode: { hasCredential: boolean; testMode: boolean } | null = null;
    const ch = data.ticket.channel;
    if (ch === "instagram_dm" || ch === "facebook_dm" || ch === "tiktok_dm") {
      const meta = (data.ticket.metadata ?? {}) as { externalAccountId?: string };
      const externalAccountId = meta.externalAccountId;
      if (externalAccountId) {
        try {
          const { getChannelTestModeStatus } = await import("../services/helpdesk/social-dm-adapter");
          channelTestMode = await getChannelTestModeStatus(t, ch, externalAccountId);
        } catch (err) {
          logger.warn(TAG, "hent channel test-modus feilet", { ticketId: data.ticket.id, error: String(err) });
          channelTestMode = null;
        }
      } else {
        channelTestMode = { hasCredential: false, testMode: false };
      }
    }
    // Task #2931 — Per-melding forfatter-info for agent/orb-meldinger.
    // Vi gjør ett batch-oppslag for alle unike authorUserId-verdier og
    // setter authorName + authorAvatarUrl på hver melding. Samme mønster
    // som storefront-chat.ts (#2930), men for admin-siden der vi viser
    // alle meldinger inkl. interne notater.
    const agentUserIds = Array.from(new Set(
      data.messages
        .filter((m) => m.authorUserId)
        .map((m) => m.authorUserId as string),
    ));
    const agentsById = new Map<string, { displayName: string; avatarUrl: string | null }>();
    if (agentUserIds.length > 0) {
      const agentRows = await db.select({
        id: users.id,
        displayName: users.displayName,
        username: users.username,
        avatarUrl: users.avatarUrl,
      })
        .from(users)
        .where(inArray(users.id, agentUserIds));
      for (const u of agentRows) {
        const name = (u.displayName ?? u.username ?? "").trim();
        if (name) agentsById.set(u.id, { displayName: name, avatarUrl: u.avatarUrl ?? null });
      }
    }
    const enrichedMessages = data.messages.map((m) => ({
      ...m,
      authorName: m.authorUserId ? (agentsById.get(m.authorUserId)?.displayName ?? null) : null,
      authorAvatarUrl: m.authorUserId ? (agentsById.get(m.authorUserId)?.avatarUrl ?? null) : null,
    }));
    res.json({
      ticket: { ...data.ticket, sla: evaluateSlaState(data.ticket) },
      messages: enrichedMessages,
      csat: csatRow ?? null,
      channelTestMode,
    });
  });

  app.post("/api/admin/helpdesk/tickets", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = createTicketSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation", details: parsed.error.errors });
    const { createTicket } = await import("../services/helpdesk/ticket-store");
    const ticket = await createTicket({
      tenantId: t,
      subject: parsed.data.subject,
      channel: parsed.data.channel,
      contactEmail: parsed.data.contactEmail ?? null,
      contactName: parsed.data.contactName ?? null,
      contactPhone: parsed.data.contactPhone ?? null,
      priority: parsed.data.priority ?? "normal",
      customerId: parsed.data.customerId ?? null,
    });
    await appendMessage({
      tenantId: t,
      ticketId: ticket.id,
      authorKind: "agent",
      authorUserId: req.session?.userId ?? null,
      bodyText: parsed.data.bodyText,
    });
    await logAudit(req, "helpdesk_ticket_created", "helpdesk_ticket", ticket.id, { manual: true });
    res.json({ ticket });
  });

  app.post("/api/admin/helpdesk/tickets/:id/reply", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = replySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation", details: parsed.error.errors });
    const data = await getTicketWithMessages(t, req.params.id);
    if (!data) return res.status(404).json({ error: "ikke funnet" });
    const isInternal = parsed.data.isInternalNote ?? false;

    // Outbound dispatch for sosiale DM-kanaler (task #2501). Vi gjør dette
    // FØR vi persisterer meldingen slik at dispatch-resultatet (inkl.
    // dryRun-flagget fra test-modus, task #2828) kan lagres på selve
    // ticket-meldingen og vises i ticket-tråden. Task #2841 — samme
    // mønster for e-post-svar: dispatch først, så appendMessage med
    // dispatchMeta så agenten ser dry-run / send-feil-badge.
    let dispatch: {
      ok: boolean;
      error?: string;
      externalMessageId?: string;
      dryRun?: boolean;
      // Task #2843 — fra-/til-adresse fra e-post-adapteren, som vises i
      // ticket-tråden så agenten ser hvor svaret faktisk gikk.
      from?: string;
      to?: string;
      // Task #2844 — dry-run/feil-grunn, brukt både av UI-label og av
      // retry-scheduleren.
      reason?: string;
    } | null = null;
    const ch = data.ticket.channel;
    if (!isInternal && (ch === "instagram_dm" || ch === "facebook_dm" || ch === "tiktok_dm")) {
      const meta = (data.ticket.metadata ?? {}) as { externalAccountId?: string };
      const externalAccountId = meta.externalAccountId;
      const conversationId = data.ticket.channelExternalId;
      if (!externalAccountId || !conversationId) {
        dispatch = { ok: false, error: "missing_routing_metadata" };
      } else {
        const { sendSocialDmReply } = await import("../services/helpdesk/social-dm-adapter");
        dispatch = await sendSocialDmReply({
          tenantId: t,
          provider: ch,
          externalAccountId,
          conversationId,
          bodyText: parsed.data.bodyText,
        });
      }
      if (!dispatch?.ok) {
        logger.warn(TAG, "DM-dispatch feilet", { ticketId: data.ticket.id, channel: ch, error: dispatch?.error });
      }
    } else if (!isInternal && ch === "email") {
      if (!data.ticket.contactEmail) {
        dispatch = { ok: false, error: "missing_routing_metadata" };
      } else {
        const { sendEmailReply } = await import("../services/helpdesk/email-adapter");
        // Tråd-headers: forrige innkommende kunde-melding sin
        // channelMessageId (provider Message-Id) brukes som In-Reply-To,
        // og alle tidligere channelMessageId-er bygger References-kjeden.
        const inboundIds = data.messages
          .filter((m) => m.channelMessageId)
          .map((m) => m.channelMessageId as string);
        const lastInbound = [...data.messages]
          .reverse()
          .find((m) => m.authorKind === "customer" && m.channelMessageId)?.channelMessageId
          ?? data.ticket.channelExternalId
          ?? null;
        dispatch = await sendEmailReply({
          tenantId: t,
          ticketId: data.ticket.id,
          toEmail: data.ticket.contactEmail,
          toName: data.ticket.contactName ?? null,
          subject: data.ticket.subject,
          bodyText: parsed.data.bodyText,
          inReplyTo: lastInbound,
          references: inboundIds,
        });
      }
      if (!dispatch?.ok) {
        logger.warn(TAG, "E-post-dispatch feilet", { ticketId: data.ticket.id, error: dispatch?.error });
      }
    }

    const msg = await appendMessage({
      tenantId: t,
      ticketId: data.ticket.id,
      authorKind: "agent",
      authorUserId: req.session?.userId ?? null,
      bodyText: parsed.data.bodyText,
      isInternalNote: isInternal,
      channelMessageId: dispatch?.externalMessageId ?? null,
      dispatchMeta: dispatch
        ? {
            ok: dispatch.ok,
            dryRun: dispatch.dryRun ?? false,
            externalMessageId: dispatch.externalMessageId ?? null,
            error: dispatch.error ?? null,
            // Task #2843 — fra-/til-adresse slik at ticket-tråden viser
            // hvor svaret faktisk gikk.
            from: dispatch.from ?? null,
            to: dispatch.to ?? (ch === "email" ? data.ticket.contactEmail ?? null : null),
            // Task #2844 — lagre årsak slik at retry-scheduleren kan
            // skille mellom "Resend nede" (skal prøves på nytt) og
            // "outbound blokkert i dev" (skal ikke prøves på nytt).
            reason: dispatch.reason ?? null,
          }
        : null,
    });

    await logAudit(req, "helpdesk_ticket_reply", "helpdesk_ticket", data.ticket.id, {
      internal: msg.isInternalNote,
      channel: ch,
      dispatch: dispatch ? { ok: dispatch.ok, error: dispatch.error ?? null, dryRun: dispatch.dryRun ?? false } : null,
    });
    res.json({ message: msg, dispatch });
  });

  app.patch("/api/admin/helpdesk/tickets/:id", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = updateTicketSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation", details: parsed.error.errors });
    let updated = null;
    if (parsed.data.status) updated = await setTicketStatus(t, req.params.id, parsed.data.status);
    if (parsed.data.priority) updated = await setTicketPriority(t, req.params.id, parsed.data.priority);
    if (parsed.data.assigneeUserId !== undefined) updated = await assignTicket(t, req.params.id, parsed.data.assigneeUserId);
    if (parsed.data.tags) {
      const [row] = await db.update(helpdeskTickets)
        .set({ tags: parsed.data.tags, updatedAt: new Date() })
        .where(and(eq(helpdeskTickets.tenantId, t), eq(helpdeskTickets.id, req.params.id)))
        .returning();
      updated = row;
    }
    if (!updated) return res.status(404).json({ error: "ikke funnet" });
    await logAudit(req, "helpdesk_ticket_updated", "helpdesk_ticket", req.params.id, parsed.data);
    res.json({ ticket: updated });
  });

  app.post("/api/admin/helpdesk/tickets/:id/claim", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const userId = req.session?.userId;
    if (!userId) return res.status(401).json({ error: "auth" });
    const row = await claimTicket(t, req.params.id, userId);
    if (!row) return res.status(404).json({ error: "ikke funnet" });
    await logAudit(req, "helpdesk_ticket_claimed", "helpdesk_ticket", row.id);
    res.json({ ticket: row });
  });

  // Task #2913 — "Ta over fra Orb": kun for web_chat. Stopper Orb i den
  // pågående sesjonen, claim-er saken og varsler kunden i widgeten.
  app.post("/api/admin/helpdesk/tickets/:id/takeover", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const userId = req.session?.userId;
    if (!userId) return res.status(401).json({ error: "auth" });
    // Task #2918 — agent kan sende et valgfritt åpningssvar i samme
    // handling. Tomt felt = oppfør deg som før (kun system-melding).
    const openingReplyRaw = typeof req.body?.openingReply === "string" ? req.body.openingReply : "";
    const openingReply = openingReplyRaw.trim();
    if (openingReply.length > 5000) {
      return res.status(400).json({ error: "opening_reply_too_long" });
    }
    try {
      const result = await takeoverChatTicket(t, req.params.id, userId, openingReply || null);
      if (!result) return res.status(404).json({ error: "ikke funnet" });
      await logAudit(req, "helpdesk_chat_takeover", "helpdesk_ticket", result.ticket.id, {
        chatSessionId: result.chatSessionId,
        openingReply: openingReply.length > 0,
      });
      res.json({ ticket: result.ticket, chatSessionId: result.chatSessionId });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === "not_web_chat") {
        return res.status(400).json({ error: "not_web_chat" });
      }
      logger.error(TAG, "chat takeover failed", { error: msg });
      res.status(500).json({ error: "takeover_failed" });
    }
  });

  app.post("/api/admin/helpdesk/tickets/:id/release", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const row = await releaseTicket(t, req.params.id);
    if (!row) return res.status(404).json({ error: "ikke funnet" });
    await logAudit(req, "helpdesk_ticket_released", "helpdesk_ticket", row.id);
    res.json({ ticket: row });
  });

  // Task #2925 — Forhåndsvis makro (render variabler) uten å bumpe usage-count,
  // append meldinger eller kjøre side-effekter. Brukes av takeover-formen så
  // agenten kan se hva kunden faktisk vil få før send.
  app.post("/api/admin/helpdesk/tickets/:id/preview-macro", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const macroId = String(req.body?.macroId ?? "");
    if (!macroId) return res.status(400).json({ error: "macroId mangler" });
    try {
      const result = await previewMacro(req.params.id, macroId, t);
      res.json({ ok: true, body: result.body });
    } catch (err) {
      res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
    }
  });

  app.post("/api/admin/helpdesk/tickets/:id/apply-macro", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const macroId = String(req.body?.macroId ?? "");
    if (!macroId) return res.status(400).json({ error: "macroId mangler" });
    try {
      const result = await applyMacro(req.params.id, macroId, t);
      await appendMessage({
        tenantId: t, ticketId: req.params.id, authorKind: "agent",
        authorUserId: req.session?.userId ?? null, bodyText: result.body,
      });
      await logAudit(req, "helpdesk_macro_applied", "helpdesk_ticket", req.params.id, { macroId });
      res.json({ ok: true, body: result.body, appliedActions: result.appliedActions });
    } catch (err) {
      logger.error(TAG, "apply macro failed", { error: String(err) });
      res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
    }
  });

  // Task #2847 — Reset auto-retry-telleren på en agent-melding slik at
  // helpdesk-email-reply-retry-scheduleren plukker den opp på nytt.
  // Brukes når dispatch er gitt opp (manualFollowupRequired) eller når
  // agenten ønsker å trigge en ny runde tidligere enn backoff-vinduet.
  app.post(
    "/api/admin/helpdesk/tickets/:id/messages/:messageId/retry-reset",
    requireAdmin,
    async (req, res) => {
      const t = requireTenant(req, res); if (!t) return;
      const ticketId = req.params.id;
      const messageId = req.params.messageId;
      const [row] = await db.select({
        id: helpdeskTicketMessages.id,
        dispatchMeta: helpdeskTicketMessages.dispatchMeta,
      })
        .from(helpdeskTicketMessages)
        .where(and(
          eq(helpdeskTicketMessages.tenantId, t),
          eq(helpdeskTicketMessages.ticketId, ticketId),
          eq(helpdeskTicketMessages.id, messageId),
        ))
        .limit(1);
      if (!row) return res.status(404).json({ error: "ikke funnet" });
      const prev = (row.dispatchMeta ?? {}) as Record<string, unknown>;
      const nextMeta = {
        ...prev,
        retryAttempts: 0,
        lastRetryAt: null,
        manualFollowupRequired: false,
      };
      await db.update(helpdeskTicketMessages)
        .set({ dispatchMeta: nextMeta })
        .where(eq(helpdeskTicketMessages.id, messageId));
      await logAudit(req, "helpdesk_dispatch_retry_reset", "helpdesk_ticket_message", messageId, {
        ticketId,
      });
      res.json({ ok: true, dispatchMeta: nextMeta });
    },
  );

  // ---------- Macros ----------
  app.get("/api/admin/helpdesk/macros", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const rows = await db.select().from(helpdeskTicketMacros)
      .where(eq(helpdeskTicketMacros.tenantId, t))
      .orderBy(desc(helpdeskTicketMacros.usageCount));
    res.json({ macros: rows });
  });

  app.post("/api/admin/helpdesk/macros", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = macroSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation", details: parsed.error.errors });
    const [row] = await db.insert(helpdeskTicketMacros).values({
      tenantId: t,
      name: parsed.data.name,
      description: parsed.data.description ?? null,
      bodyTemplate: parsed.data.bodyTemplate,
      actions: parsed.data.actions ?? [],
      isActive: parsed.data.isActive ?? true,
      createdBy: req.session?.userId ?? null,
    }).returning();
    await logAudit(req, "helpdesk_macro_created", "helpdesk_macro", row.id);
    res.json({ macro: row });
  });

  app.patch("/api/admin/helpdesk/macros/:id", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = macroSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation", details: parsed.error.errors });
    const [row] = await db.update(helpdeskTicketMacros)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(helpdeskTicketMacros.tenantId, t), eq(helpdeskTicketMacros.id, req.params.id)))
      .returning();
    if (!row) return res.status(404).json({ error: "ikke funnet" });
    await logAudit(req, "helpdesk_macro_updated", "helpdesk_macro", row.id);
    res.json({ macro: row });
  });

  app.delete("/api/admin/helpdesk/macros/:id", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    await db.delete(helpdeskTicketMacros)
      .where(and(eq(helpdeskTicketMacros.tenantId, t), eq(helpdeskTicketMacros.id, req.params.id)));
    await logAudit(req, "helpdesk_macro_deleted", "helpdesk_macro", req.params.id);
    res.json({ ok: true });
  });

  // ---------- SLA policies ----------
  app.get("/api/admin/helpdesk/sla", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    await ensureDefaultPolicy(t);
    const rows = await db.select().from(helpdeskSlaPolicies).where(eq(helpdeskSlaPolicies.tenantId, t));
    res.json({ policies: rows, defaultTargets: DEFAULT_TARGETS });
  });

  app.put("/api/admin/helpdesk/sla/:id", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = slaSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation", details: parsed.error.errors });
    if (parsed.data.isDefault) {
      await db.update(helpdeskSlaPolicies).set({ isDefault: false }).where(eq(helpdeskSlaPolicies.tenantId, t));
    }
    const [row] = await db.update(helpdeskSlaPolicies)
      .set({
        name: parsed.data.name,
        isDefault: parsed.data.isDefault ?? false,
        pauseOutsideBusinessHours: parsed.data.pauseOutsideBusinessHours ?? true,
        targets: parsed.data.targets,
        updatedAt: new Date(),
      })
      .where(and(eq(helpdeskSlaPolicies.tenantId, t), eq(helpdeskSlaPolicies.id, req.params.id)))
      .returning();
    if (!row) return res.status(404).json({ error: "ikke funnet" });
    await logAudit(req, "helpdesk_sla_updated", "helpdesk_sla_policy", row.id);
    res.json({ policy: row });
  });

  app.post("/api/admin/helpdesk/sla", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = slaSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation", details: parsed.error.errors });
    if (parsed.data.isDefault) {
      await db.update(helpdeskSlaPolicies).set({ isDefault: false }).where(eq(helpdeskSlaPolicies.tenantId, t));
    }
    const [row] = await db.insert(helpdeskSlaPolicies).values({
      tenantId: t,
      name: parsed.data.name,
      isDefault: parsed.data.isDefault ?? false,
      pauseOutsideBusinessHours: parsed.data.pauseOutsideBusinessHours ?? true,
      targets: parsed.data.targets,
    }).returning();
    await logAudit(req, "helpdesk_sla_created", "helpdesk_sla_policy", row.id);
    res.json({ policy: row });
  });

  // ---------- Business hours ----------
  app.get("/api/admin/helpdesk/business-hours", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const hours = await getBusinessHours(t);
    res.json({
      timezone: hours.timezone,
      weekly: hours.weekly,
      defaultWeekly: DEFAULT_WEEKLY,
      holidays: Array.from(hours.holidays).sort(),
    });
  });

  app.put("/api/admin/helpdesk/business-hours", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = businessHoursSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation", details: parsed.error.errors });
    await upsertBusinessHours(t, parsed.data.weekly, parsed.data.timezone);
    await logAudit(req, "helpdesk_business_hours_updated", "helpdesk_business_hours");
    res.json({ ok: true });
  });

  app.post("/api/admin/helpdesk/business-holidays", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = holidaySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation", details: parsed.error.errors });
    try {
      await db.insert(businessHolidays).values({
        tenantId: t, date: parsed.data.date, label: parsed.data.label ?? null,
      });
    } catch (err) {
      const msg = String(err instanceof Error ? err.message : err);
      if (!msg.includes("helpdesk_business_holidays_tenant_date_uq")) throw err;
    }
    await logAudit(req, "helpdesk_business_holiday_added", "helpdesk_business_holiday", null, parsed.data);
    res.json({ ok: true });
  });

  app.delete("/api/admin/helpdesk/business-holidays/:date", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    await db.delete(businessHolidays)
      .where(and(eq(businessHolidays.tenantId, t), eq(businessHolidays.date, req.params.date)));
    await logAudit(req, "helpdesk_business_holiday_removed", "helpdesk_business_holiday", null, { date: req.params.date });
    res.json({ ok: true });
  });

  // ---------- Knowledge base (Task #2466, #3023) ----------
  const kbSchema = z.object({
    title: z.string().min(1).max(240),
    slug: z.string().min(1).max(120).optional(),
    bodyMd: z.string().min(1),
    summary: z.string().max(600).optional().nullable(),
    tags: z.array(z.string()).optional(),
    published: z.boolean().optional(),
    brandId: z.string().nullable().optional(),
    // Task #3023 — Front-/språk-scope eksponert i admin-UI.
    frontId: z.string().nullable().optional(),
    language: z.string().max(16).nullable().optional(),
    changeNote: z.string().max(400).optional().nullable(),
    // Task #3085 — Kobler artikkelen tilbake til gap-raden som trigget den.
    fromGapId: z.string().optional().nullable(),
  });

  app.get("/api/admin/helpdesk/kb", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const search = typeof req.query.search === "string" ? req.query.search : undefined;
    const publishedOnly = req.query.publishedOnly === "1" || req.query.publishedOnly === "true";
    const articles = await listKbArticles(t, { search, publishedOnly });
    res.json({ articles });
  });

  app.get("/api/admin/helpdesk/kb/search", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const q = typeof req.query.q === "string" ? req.query.q : "";
    const limit = req.query.limit ? Math.min(20, Number(req.query.limit) || 5) : 5;
    if (!q.trim()) return res.json({ matches: [] });
    const matches = await searchKbArticles(t, q, limit);
    res.json({ matches: matches.map((m) => ({ article: m.article, score: m.score })) });
  });

  app.get("/api/admin/helpdesk/kb/:id", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const article = await getKbArticle(t, req.params.id);
    if (!article) return res.status(404).json({ error: "ikke funnet" });
    res.json({ article });
  });

  app.post("/api/admin/helpdesk/kb", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = kbSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation", details: parsed.error.errors });
    const slug = parsed.data.slug?.trim() || slugify(parsed.data.title);
    try {
      const [row] = await db.insert(helpdeskKbArticles).values({
        tenantId: t,
        brandId: parsed.data.brandId ?? null,
        title: parsed.data.title,
        slug,
        bodyMd: parsed.data.bodyMd,
        summary: parsed.data.summary ?? null,
        tags: parsed.data.tags ?? [],
        frontId: parsed.data.frontId ?? null,
        language: parsed.data.language ?? null,
        published: parsed.data.published ?? false,
        createdBy: req.session?.userId ?? null,
      }).returning();
      await snapshotKbArticleVersion(t, row.id, {
        changedBy: req.session?.userId ?? null,
        changeNote: parsed.data.changeNote ?? "Opprettet",
      });
      await logAudit(req, "helpdesk_kb_created", "helpdesk_kb_article", row.id, { slug });
      // Task #3023 — Embedding regenereres ved publisering. Fire-and-forget.
      if (row.published) scheduleKbEmbeddingRefresh(t, row.id);
      // Task #3085 — Marker gap som løst når artikkelen opprettes fra en gap-rad.
      if (parsed.data.fromGapId) {
        await db.update(helpdeskKbGaps)
          .set({ resolvedAt: new Date(), resolvedArticleId: row.id })
          .where(and(eq(helpdeskKbGaps.tenantId, t), eq(helpdeskKbGaps.id, parsed.data.fromGapId)));
      }
      res.json({ article: row });
    } catch (err) {
      const msg = String(err instanceof Error ? err.message : err);
      if (msg.includes("helpdesk_kb_articles_tenant_slug_uq")) {
        return res.status(409).json({ error: "slug_taken" });
      }
      logger.error(TAG, "kb create failed", { error: msg });
      res.status(500).json({ error: "internal" });
    }
  });

  app.patch("/api/admin/helpdesk/kb/:id", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const parsed = kbSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation", details: parsed.error.errors });
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (parsed.data.title !== undefined) patch.title = parsed.data.title;
    if (parsed.data.slug !== undefined) patch.slug = parsed.data.slug.trim() || slugify(parsed.data.title ?? "artikkel");
    if (parsed.data.bodyMd !== undefined) patch.bodyMd = parsed.data.bodyMd;
    if (parsed.data.summary !== undefined) patch.summary = parsed.data.summary;
    if (parsed.data.tags !== undefined) patch.tags = parsed.data.tags;
    if (parsed.data.published !== undefined) patch.published = parsed.data.published;
    if (parsed.data.brandId !== undefined) patch.brandId = parsed.data.brandId;
    if (parsed.data.frontId !== undefined) patch.frontId = parsed.data.frontId;
    if (parsed.data.language !== undefined) patch.language = parsed.data.language;
    // Vi trenger forrige state for å avgjøre om vi går utkast→publisert.
    const [prev] = await db.select().from(helpdeskKbArticles)
      .where(and(eq(helpdeskKbArticles.tenantId, t), eq(helpdeskKbArticles.id, req.params.id)))
      .limit(1);
    if (!prev) return res.status(404).json({ error: "ikke funnet" });
    try {
      const [row] = await db.update(helpdeskKbArticles)
        .set(patch)
        .where(and(eq(helpdeskKbArticles.tenantId, t), eq(helpdeskKbArticles.id, req.params.id)))
        .returning();
      if (!row) return res.status(404).json({ error: "ikke funnet" });
      // Snapshot kun hvis innholdet faktisk er endret (ikke for ren publisert-toggle).
      const contentChanged =
        (patch.title !== undefined && patch.title !== prev.title) ||
        (patch.bodyMd !== undefined && patch.bodyMd !== prev.bodyMd) ||
        (patch.summary !== undefined && patch.summary !== prev.summary) ||
        (patch.tags !== undefined) ||
        (patch.slug !== undefined && patch.slug !== prev.slug) ||
        (patch.frontId !== undefined && patch.frontId !== prev.frontId) ||
        (patch.language !== undefined && patch.language !== prev.language);
      if (contentChanged) {
        await snapshotKbArticleVersion(t, row.id, {
          changedBy: req.session?.userId ?? null,
          changeNote: parsed.data.changeNote ?? null,
        });
      }
      await logAudit(req, "helpdesk_kb_updated", "helpdesk_kb_article", row.id);
      // Task #3023 — Trigger embedding-refresh ved overgang utkast→publisert
      // og når en allerede publisert artikkel får endret innhold.
      const justPublished = row.published && !prev.published;
      if (justPublished || (row.published && contentChanged)) {
        scheduleKbEmbeddingRefresh(t, row.id);
      }
      res.json({ article: row });
    } catch (err) {
      const msg = String(err instanceof Error ? err.message : err);
      if (msg.includes("helpdesk_kb_articles_tenant_slug_uq")) {
        return res.status(409).json({ error: "slug_taken" });
      }
      throw err;
    }
  });

  app.delete("/api/admin/helpdesk/kb/:id", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    await db.delete(helpdeskKbArticles)
      .where(and(eq(helpdeskKbArticles.tenantId, t), eq(helpdeskKbArticles.id, req.params.id)));
    await logAudit(req, "helpdesk_kb_deleted", "helpdesk_kb_article", req.params.id);
    res.json({ ok: true });
  });

  app.post("/api/admin/helpdesk/kb/:id/used", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    await incrementKbUsage(t, req.params.id);
    res.json({ ok: true });
  });

  // Task #3023 — Versjons-historikk for KB-artikkel.
  app.get("/api/admin/helpdesk/kb/:id/versions", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const versions = await listKbArticleVersions(t, req.params.id);
    res.json({ versions });
  });

  // Task #3023 — Re-trigger embedding manuelt (admin-knapp for diagnose).
  app.post("/api/admin/helpdesk/kb/:id/reembed", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const { refreshKbArticleEmbedding } = await import("../services/helpdesk/kb-embeddings");
    const result = await refreshKbArticleEmbedding(t, req.params.id, { force: true });
    res.json({ result });
  });

  // Task #3023 — KB-gap-listen vises ved siden av artikkel-listen så admin
  // kan klikke "lag artikkel fra gap". Bare gaps fra siste 60 dager,
  // sortert etter forekomster og siste hendelse.
  // Task #3085 — Løste gaps (resolvedAt IS NOT NULL) skjules fra default-listen.
  app.get("/api/admin/helpdesk/kb-gaps", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? 50), 10) || 50));
    const since = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    const rows = await db.select().from(helpdeskKbGaps)
      .where(and(
        eq(helpdeskKbGaps.tenantId, t),
        gte(helpdeskKbGaps.lastSeenAt, since),
        isNull(helpdeskKbGaps.resolvedAt),
      ))
      .orderBy(desc(helpdeskKbGaps.occurrences), desc(helpdeskKbGaps.lastSeenAt))
      .limit(limit);
    res.json({ gaps: rows });
  });

  app.delete("/api/admin/helpdesk/kb-gaps/:id", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    await db.delete(helpdeskKbGaps)
      .where(and(eq(helpdeskKbGaps.tenantId, t), eq(helpdeskKbGaps.id, req.params.id)));
    await logAudit(req, "helpdesk_kb_gap_dismissed", "helpdesk_kb_gap", req.params.id);
    res.json({ ok: true });
  });

  // ---------- CSAT (Task #2465) ----------
  app.get("/api/admin/helpdesk/csat", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const days = Math.min(180, Math.max(1, parseInt(String(req.query.days ?? 30), 10) || 30));
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    // Task #2479 — `?agentId=me` resolves to req.session.userId så agenten kan
    // forhåndsfiltrere fra "Min CSAT"-badgen i innboksen.
    const rawAgentId = typeof req.query.agentId === "string" ? req.query.agentId : "";
    const agentFilter = rawAgentId === "me"
      ? (req.session?.userId ?? null)
      : rawAgentId || null;
    const conds = [eq(helpdeskTicketCsat.tenantId, t), gte(helpdeskTicketCsat.sentAt, since)];
    if (agentFilter) conds.push(eq(helpdeskTickets.assigneeUserId, agentFilter));
    const rows = await db.select({
      id: helpdeskTicketCsat.id,
      ticketId: helpdeskTicketCsat.ticketId,
      ticketNumber: helpdeskTickets.ticketNumber,
      subject: helpdeskTickets.subject,
      contactEmail: helpdeskTickets.contactEmail,
      contactName: helpdeskTickets.contactName,
      assigneeUserId: helpdeskTickets.assigneeUserId,
      channel: helpdeskTicketCsat.channel,
      recipient: helpdeskTicketCsat.recipient,
      score: helpdeskTicketCsat.score,
      comment: helpdeskTicketCsat.comment,
      sentAt: helpdeskTicketCsat.sentAt,
      answeredAt: helpdeskTicketCsat.answeredAt,
      remindedAt: helpdeskTicketCsat.remindedAt,
    })
      .from(helpdeskTicketCsat)
      .innerJoin(helpdeskTickets, eq(helpdeskTickets.id, helpdeskTicketCsat.ticketId))
      .where(and(...conds))
      .orderBy(desc(helpdeskTicketCsat.sentAt))
      .limit(500);
    const answered = rows.filter((r) => r.score != null);
    const total = rows.length;
    const totalAnswered = answered.length;
    const sum = answered.reduce((acc, r) => acc + (r.score ?? 0), 0);
    const avg = totalAnswered > 0 ? sum / totalAnswered : 0;
    const dist: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const r of answered) if (r.score != null) dist[r.score] = (dist[r.score] ?? 0) + 1;
    const responseRate = total > 0 ? totalAnswered / total : 0;
    res.json({
      rows,
      stats: {
        total, totalAnswered,
        average: Number(avg.toFixed(2)),
        responseRate: Number(responseRate.toFixed(3)),
        distribution: dist,
        days,
      },
    });
  });

  // Task #2472 — aggregert CSAT pr. agent siste N dager. Brukes i Helpdesk-
  // oversikten / agent-dashbordet så agenten ser sin egen snitt-score, antall
  // svar og fordeling der de jobber til daglig.
  app.get("/api/admin/helpdesk/csat/by-agent", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const days = Math.min(180, Math.max(1, parseInt(String(req.query.days ?? 30), 10) || 30));
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    // Task #2479 — `?agentId=me` resolves til req.session.userId så agentens
    // egen "Min CSAT"-badge i Helpdesk-innboksen kan be om kun sin egen rad.
    const rawAgentId = typeof req.query.agentId === "string" ? req.query.agentId : "";
    const agentFilter = rawAgentId === "me"
      ? (req.session?.userId ?? null)
      : rawAgentId || null;
    const conds = [
      eq(helpdeskTicketCsat.tenantId, t),
      gte(helpdeskTicketCsat.sentAt, since),
    ];
    if (agentFilter) conds.push(eq(helpdeskTickets.assigneeUserId, agentFilter));
    const rows = await db.select({
      agentId: helpdeskTickets.assigneeUserId,
      agentUsername: users.username,
      agentDisplayName: users.displayName,
      score: helpdeskTicketCsat.score,
      sentAt: helpdeskTicketCsat.sentAt,
      answeredAt: helpdeskTicketCsat.answeredAt,
    })
      .from(helpdeskTicketCsat)
      .innerJoin(helpdeskTickets, eq(helpdeskTickets.id, helpdeskTicketCsat.ticketId))
      .leftJoin(users, eq(users.id, helpdeskTickets.assigneeUserId))
      .where(and(...conds));

    type AgentAgg = {
      agentId: string | null;
      agentName: string;
      sent: number;
      answered: number;
      sum: number;
      distribution: Record<number, number>;
    };
    const byAgent = new Map<string, AgentAgg>();
    for (const r of rows) {
      const key = r.agentId ?? "__unassigned__";
      let agg = byAgent.get(key);
      if (!agg) {
        agg = {
          agentId: r.agentId ?? null,
          agentName: r.agentId
            ? (r.agentDisplayName || r.agentUsername || "Ukjent agent")
            : "Ikke tildelt",
          sent: 0,
          answered: 0,
          sum: 0,
          distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
        };
        byAgent.set(key, agg);
      }
      agg.sent += 1;
      if (r.score != null) {
        agg.answered += 1;
        agg.sum += r.score;
        agg.distribution[r.score] = (agg.distribution[r.score] ?? 0) + 1;
      }
    }
    const agents = Array.from(byAgent.values()).map((a) => ({
      agentId: a.agentId,
      agentName: a.agentName,
      sent: a.sent,
      answered: a.answered,
      average: a.answered > 0 ? Number((a.sum / a.answered).toFixed(2)) : 0,
      responseRate: a.sent > 0 ? Number((a.answered / a.sent).toFixed(3)) : 0,
      distribution: a.distribution,
    })).sort((a, b) => {
      if (b.answered !== a.answered) return b.answered - a.answered;
      return b.average - a.average;
    });
    res.json({ agents, days });
  });

  // Task #2485 — Lav-CSAT-widget i Helpdesk-innboks.
  // Returnerer åpne tickets med CSAT-score ≤ 2 så agenten samlet ser
  // hva som krever oppfølging selv om bell-notifikasjonen er lest bort.
  // `scope=mine` (default) filtrerer på innlogget agent; `scope=team` gir
  // alle saker (brukes av ledere). `includeDone=1` viser også saker som
  // allerede er fulgt opp (siste N dager).
  app.get("/api/admin/helpdesk/csat/low", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const days = Math.min(180, Math.max(1, parseInt(String(req.query.days ?? 60), 10) || 60));
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const scope = req.query.scope === "team" ? "team" : "mine";
    const includeDone = req.query.includeDone === "1" || req.query.includeDone === "true";

    // "Åpne" saker = ikke i resolved/closed/solved/spam-tilstand. Vi
    // godtar saker uten assignee i team-view, men i mine-view krever
    // vi at den innloggede er assignee.
    const openConds = [
      eq(helpdeskTicketCsat.tenantId, t),
      gte(helpdeskTicketCsat.answeredAt, since),
      sql`${helpdeskTicketCsat.score} IS NOT NULL`,
      lte(helpdeskTicketCsat.score, 2),
    ];
    if (!includeDone) {
      openConds.push(isNull(helpdeskTicketCsat.followUpAt));
    }
    if (scope === "mine") {
      const me = req.session?.userId ?? null;
      if (!me) {
        // Ingen innlogget bruker — returner tom liste fremfor 401 så
        // dashbordet kan rendre selv om sesjonen er nyutløpt.
        return res.json({ rows: [], scope, days, includeDone });
      }
      openConds.push(eq(helpdeskTickets.assigneeUserId, me));
    }

    const followUpUsers = { id: users.id, username: users.username, displayName: users.displayName };
    const rows = await db.select({
      id: helpdeskTicketCsat.id,
      ticketId: helpdeskTicketCsat.ticketId,
      ticketNumber: helpdeskTickets.ticketNumber,
      subject: helpdeskTickets.subject,
      status: helpdeskTickets.status,
      contactEmail: helpdeskTickets.contactEmail,
      contactName: helpdeskTickets.contactName,
      assigneeUserId: helpdeskTickets.assigneeUserId,
      assigneeUsername: users.username,
      assigneeDisplayName: users.displayName,
      score: helpdeskTicketCsat.score,
      comment: helpdeskTicketCsat.comment,
      answeredAt: helpdeskTicketCsat.answeredAt,
      followUpAt: helpdeskTicketCsat.followUpAt,
      followUpBy: helpdeskTicketCsat.followUpBy,
    })
      .from(helpdeskTicketCsat)
      .innerJoin(helpdeskTickets, eq(helpdeskTickets.id, helpdeskTicketCsat.ticketId))
      .leftJoin(users, eq(users.id, helpdeskTickets.assigneeUserId))
      .where(and(
        ...openConds,
        sql`${helpdeskTickets.status} NOT IN ('resolved','closed','solved','spam')`,
      ))
      .orderBy(desc(helpdeskTicketCsat.answeredAt))
      .limit(200);

    // Slå opp visningsnavn for follow-up-brukerne (kan være andre enn assignee).
    const followUpIds = Array.from(new Set(rows.map((r) => r.followUpBy).filter((v): v is string => !!v)));
    let nameById = new Map<string, string>();
    if (followUpIds.length > 0) {
      const u = await db.select(followUpUsers).from(users).where(inArray(users.id, followUpIds));
      nameById = new Map(u.map((r) => [r.id, r.displayName || r.username || r.id]));
    }

    const out = rows.map((r) => ({
      id: r.id,
      ticketId: r.ticketId,
      ticketNumber: r.ticketNumber,
      subject: r.subject,
      status: r.status,
      contactName: r.contactName,
      contactEmail: r.contactEmail,
      assigneeUserId: r.assigneeUserId,
      assigneeName: r.assigneeUserId
        ? (r.assigneeDisplayName || r.assigneeUsername || "Ukjent agent")
        : null,
      score: r.score,
      comment: r.comment,
      answeredAt: r.answeredAt,
      followUpAt: r.followUpAt,
      followUpBy: r.followUpBy,
      followUpByName: r.followUpBy ? (nameById.get(r.followUpBy) ?? null) : null,
    }));

    res.json({ rows: out, scope, days, includeDone });
  });

  // Task #2485 — manuell markering av at lav-CSAT-saken er fulgt opp
  // (f.eks. agent har ringt kunden eller laget en intern oppgave).
  // Re-trigging av endepunktet er idempotent: vi setter `followUpAt`
  // og `followUpBy` til siste klikk.
  app.post("/api/admin/helpdesk/tickets/:id/csat-followup", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const body = z.object({ done: z.boolean().optional() }).safeParse(req.body ?? {});
    const done = body.success ? body.data.done !== false : true;
    const update = done
      ? { followUpAt: new Date(), followUpBy: req.session?.userId ?? null }
      : { followUpAt: null, followUpBy: null };
    const result = await db.update(helpdeskTicketCsat).set(update).where(and(
      eq(helpdeskTicketCsat.tenantId, t),
      eq(helpdeskTicketCsat.ticketId, req.params.id),
    )).returning({ id: helpdeskTicketCsat.id, followUpAt: helpdeskTicketCsat.followUpAt });
    if (result.length === 0) {
      return res.status(404).json({ error: "ingen csat-rad for denne saken" });
    }
    await logAudit(req, "helpdesk_csat_followup", "helpdesk_ticket", req.params.id, { done });
    res.json({ ok: true, followUpAt: result[0].followUpAt });
  });

  app.post("/api/admin/helpdesk/tickets/:id/csat-resend", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    // Slett evt. eksisterende ubesvart CSAT-rad slik at ny utsending kan skje.
    await db.delete(helpdeskTicketCsat).where(and(
      eq(helpdeskTicketCsat.tenantId, t),
      eq(helpdeskTicketCsat.ticketId, req.params.id),
    ));
    const result = await dispatchCsatForTicket(t, req.params.id);
    await logAudit(req, "helpdesk_csat_resent", "helpdesk_ticket", req.params.id, { result });
    res.json(result);
  });

  // ---------- Channels (read-only list for MVP) ----------
  app.get("/api/admin/helpdesk/channels", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    const rows = await db.select().from(helpdeskTicketChannels).where(eq(helpdeskTicketChannels.tenantId, t));
    res.json({ channels: rows });
  });

  // Task #2850 — DM-kanaler med permanent feilet token siste 24 t.
  // Retry-scheduleren markerer agent-melding `manualFollowupRequired=true`
  // når en DM-kanal får missing_credential / 4xx auth / tiktok business-
  // feil-koder (se `isPermanentDmError` i helpdesk-dm-reply-retry.ts).
  // Innboksen bruker dette aggregatet til å vise et banner slik at agenten
  // kan rotere token før flere DM-er feiler — uten å måtte åpne hver
  // ticket-tråd og finne feil-badgen.
  app.get("/api/admin/helpdesk/dm-permanent-failures", requireAdmin, async (req, res) => {
    const t = requireTenant(req, res); if (!t) return;
    try {
      const result = await db.execute(sql`
        SELECT
          t.channel AS provider,
          COUNT(*)::int AS count,
          MAX((t.metadata->>'externalAccountId')) AS sample_account_id,
          MAX((m.dispatch_meta->>'error')) AS sample_error,
          MAX(COALESCE((m.dispatch_meta->>'lastRetryAt')::timestamptz, m.sent_at)) AS last_at
        FROM helpdesk_ticket_messages m
        JOIN helpdesk_tickets t ON t.id = m.ticket_id
        WHERE m.tenant_id = ${t}
          AND t.channel IN ('instagram_dm', 'facebook_dm', 'tiktok_dm')
          AND COALESCE((m.dispatch_meta->>'manualFollowupRequired')::boolean, false) = true
          AND COALESCE((m.dispatch_meta->>'lastRetryAt')::timestamptz, m.sent_at)
              >= NOW() - INTERVAL '24 hours'
        GROUP BY t.channel
      `);
      const rows = (result as unknown as {
        rows: Array<{
          provider: string;
          count: number;
          sample_account_id: string | null;
          sample_error: string | null;
          last_at: string | Date | null;
        }>;
      }).rows ?? [];
      const failures = rows.map((r) => ({
        provider: r.provider,
        count: Number(r.count),
        sampleAccountId: r.sample_account_id,
        sampleError: r.sample_error,
        lastAt: r.last_at
          ? (r.last_at instanceof Date ? r.last_at.toISOString() : new Date(r.last_at).toISOString())
          : null,
      }));
      const total = failures.reduce((acc, f) => acc + f.count, 0);
      res.json({ failures, total, windowHours: 24 });
    } catch (err) {
      logger.warn(TAG, "dm-permanent-failures spørring feilet", {
        error: err instanceof Error ? err.message : String(err),
      });
      res.json({ failures: [], total: 0, windowHours: 24 });
    }
  });
}
