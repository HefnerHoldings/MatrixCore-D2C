// Task #2445 — Storefront chat (Orb førstelinje + handoff til menneske).
// REST endepunkter brukt av ChatBubble-widgeten i storefront. WS-bro
// sparer vi til en seinere iterasjon — polling holder for MVP-1.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import {
  helpdeskChatSessions, helpdeskTicketMessages, helpdeskTickets,
} from "@shared/schema";
import { logger } from "../logger";
import { logAuditSystem } from "../audit";
import {
  appendMessage, createTicket, findCustomerForTicket,
} from "../services/helpdesk/ticket-store";
import { decideHandoff } from "../services/helpdesk/orb-handoff";
import { searchKbArticles, formatKbContextForPrompt } from "../services/helpdesk/kb";
import { helpdeskEventBus } from "../services/helpdesk/helpdesk-event-bus";

const TAG = "StorefrontChat";

interface FrontRow { id: string; tenantId: string | null }

async function resolveFront(req: Request): Promise<FrontRow | null> {
  // 1) Eksplisitt frontId fra widget (X-Front-Id eller ?frontId=) —
  //    nødvendig når widgeten er embeddet på kundens domene og host
  //    ikke matcher noen front i `fronts.domain`/`host_aliases`.
  const explicit = String(
    req.header("x-front-id")
      ?? (typeof req.query.frontId === "string" ? req.query.frontId : "")
      ?? "",
  ).trim();
  if (explicit) {
    const r = await db.execute<{ id: string; tenant_id: string | null }>(
      sql`SELECT id, tenant_id FROM fronts WHERE id = ${explicit} LIMIT 1`,
    );
    const row = (r as unknown as { rows: Array<{ id: string; tenant_id: string | null }> }).rows?.[0];
    if (row) return { id: row.id, tenantId: row.tenant_id };
  }
  // 2) Front satt av host-resolver-middleware.
  const fr = (req as Request & { front?: FrontRow | null }).front;
  if (fr) return fr;
  // 3) Fallback til første front (kun for sanity i dev — i prod vil
  //    embed-widgeten alltid sende X-Front-Id).
  const fronts = await db.execute<{ id: string; tenant_id: string | null }>(
    sql`SELECT id, tenant_id FROM fronts ORDER BY created_at LIMIT 1`,
  );
  const row = (fronts as unknown as { rows: Array<{ id: string; tenant_id: string | null }> }).rows?.[0];
  return row ? { id: row.id, tenantId: row.tenant_id } : null;
}

const startSchema = z.object({
  visitorId: z.string().min(1),
  contactName: z.string().optional().nullable(),
  contactEmail: z.string().email().optional().nullable(),
});

const sendSchema = z.object({
  sessionId: z.string().min(1),
  bodyText: z.string().min(1).max(4000),
  manualHandoff: z.boolean().optional(),
});

async function runOrbReply(args: {
  tenantId: string;
  frontName: string;
  customerContext: string;
  transcript: string;
  lastMessage: string;
  kbContext: string;
}): Promise<{ reply: string; confidence: number; intent: string; suggestHandoff: boolean; handoffReason: string | null }> {
  try {
    const { runTemplate } = await import("../services/ai-prompts-store");
    const r = await runTemplate({
      key: "helpdesk_orb_reply",
      variables: args,
      expectJson: true,
    });
    const parsed = (r.parsed as Record<string, unknown> | null) ?? {};
    return {
      reply: typeof parsed.reply === "string" ? parsed.reply : "Jeg er straks tilbake med svar.",
      confidence: typeof parsed.confidence === "number" ? parsed.confidence : 0.5,
      intent: typeof parsed.intent === "string" ? parsed.intent : "general",
      suggestHandoff: parsed.suggestHandoff === true,
      handoffReason: typeof parsed.handoffReason === "string" ? parsed.handoffReason : null,
    };
  } catch (err) {
    logger.warn(TAG, "Orb reply failed, using fallback", { error: String(err) });
    return {
      reply: "Takk for meldingen — jeg henter en kollega som kan hjelpe deg videre.",
      confidence: 0,
      intent: "fallback",
      suggestHandoff: true,
      handoffReason: "ai_error",
    };
  }
}

export function registerStorefrontChatRoutes(app: Express): void {
  // POST /api/storefront/v1/chat/sessions — opprette eller hente sesjon.
  app.post("/api/storefront/v1/chat/sessions", async (req: Request, res: Response) => {
    const front = await resolveFront(req);
    if (!front?.tenantId) return res.status(503).json({ error: "no_tenant" });
    const parsed = startSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation", details: parsed.error.errors });

    const existing = await db.select().from(helpdeskChatSessions)
      .where(and(
        eq(helpdeskChatSessions.tenantId, front.tenantId),
        eq(helpdeskChatSessions.visitorId, parsed.data.visitorId),
        eq(helpdeskChatSessions.status, "orb"),
      ))
      .limit(1);
    if (existing[0]) return res.json({ session: existing[0] });

    const [row] = await db.insert(helpdeskChatSessions).values({
      tenantId: front.tenantId,
      frontId: front.id,
      visitorId: parsed.data.visitorId,
      contactName: parsed.data.contactName ?? null,
      contactEmail: parsed.data.contactEmail ?? null,
      status: "orb",
    }).returning();
    res.json({ session: row });
  });

  // POST /api/storefront/v1/chat/messages — kunde sender melding, vi
  // genererer Orb-svar (eller eskalerer til menneske).
  app.post("/api/storefront/v1/chat/messages", async (req: Request, res: Response) => {
    const front = await resolveFront(req);
    if (!front?.tenantId) return res.status(503).json({ error: "no_tenant" });
    const parsed = sendSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation", details: parsed.error.errors });

    const [session] = await db.select().from(helpdeskChatSessions)
      .where(and(eq(helpdeskChatSessions.tenantId, front.tenantId), eq(helpdeskChatSessions.id, parsed.data.sessionId)))
      .limit(1);
    if (!session) return res.status(404).json({ error: "no_session" });

    // Lazy-create ticket on first message so we always have a thread to log to.
    let ticketId = session.ticketId;
    if (!ticketId) {
      const customerId = session.contactEmail
        ? await findCustomerForTicket(front.tenantId, session.contactEmail, null)
        : null;
      const ticket = await createTicket({
        tenantId: front.tenantId,
        frontId: front.id,
        subject: parsed.data.bodyText.slice(0, 80),
        channel: "web_chat",
        channelExternalId: session.id,
        contactEmail: session.contactEmail ?? null,
        contactName: session.contactName ?? null,
        customerId,
      });
      ticketId = ticket.id;
      await db.update(helpdeskChatSessions).set({ ticketId, lastActivityAt: new Date() })
        .where(eq(helpdeskChatSessions.id, session.id));
      helpdeskEventBus.publish({
        kind: "chat.session.updated",
        tenantId: front.tenantId,
        sessionId: session.id,
        ticketId,
        payload: { ticketCreated: true },
      });
    }

    await appendMessage({
      tenantId: front.tenantId, ticketId, authorKind: "customer",
      bodyText: parsed.data.bodyText,
    });

    // Build transcript for Orb.
    const recent = await db.select().from(helpdeskTicketMessages)
      .where(eq(helpdeskTicketMessages.ticketId, ticketId))
      .orderBy(asc(helpdeskTicketMessages.sentAt));
    const transcript = recent.slice(-10).map((m) => `[${m.authorKind}] ${m.bodyText}`).join("\n");
    const customerMessages = recent.filter((m) => m.authorKind === "customer").map((m) => m.bodyText);

    // Task #2466 — slå opp KB-artikler basert på siste melding +
    // forrige kunde-melding for å gi Orb mer kontekst.
    const kbQuery = [parsed.data.bodyText, customerMessages.slice(-2, -1).join(" ")].join(" ");
    const kbMatches = await searchKbArticles(front.tenantId, kbQuery, 3);
    const kbContext = formatKbContextForPrompt(kbMatches);

    const orb = await runOrbReply({
      tenantId: front.tenantId,
      frontName: "Storefront",
      customerContext: session.contactEmail ? `E-post: ${session.contactEmail}` : "Anonym besøkende",
      transcript,
      lastMessage: parsed.data.bodyText,
      kbContext,
    });

    const decision = decideHandoff({
      lastCustomerText: parsed.data.bodyText,
      recentCustomerMessages: customerMessages,
      orbConfidence: orb.confidence,
      manual: parsed.data.manualHandoff === true,
    });

    if (!decision.shouldHandoff && !orb.suggestHandoff) {
      await appendMessage({
        tenantId: front.tenantId, ticketId, authorKind: "orb",
        bodyText: orb.reply,
        orbMeta: { confidence: orb.confidence, intent: orb.intent },
      });
      await db.update(helpdeskTickets).set({
        orbConfidence: orb.confidence, intent: orb.intent,
        frustrationScore: decision.frustrationScore,
        updatedAt: new Date(),
      }).where(eq(helpdeskTickets.id, ticketId));
      return res.json({ reply: { authorKind: "orb", body: orb.reply }, handoff: null });
    }

    // Handoff: append a friendly orb message + transition status.
    const reason = decision.reason ?? (orb.suggestHandoff ? (orb.handoffReason ?? "low_confidence") : "manual");
    const handoffMsg = decision.reason === "explicit"
      ? "Ingen problem — jeg setter deg over til en av kollegene mine. Det kan ta noen minutter."
      : decision.reason === "frustration"
      ? "Jeg skjønner at dette er frustrerende. Jeg henter en kollega som kan ta over saken nå."
      : "Jeg henter en kollega som kan svare deg her — du får svar så fort noen er ledig.";

    await appendMessage({
      tenantId: front.tenantId, ticketId, authorKind: "orb",
      bodyText: handoffMsg,
      orbMeta: { handoff: true, reason, confidence: orb.confidence },
    });
    await db.update(helpdeskTickets).set({
      status: "awaiting_agent",
      handoffReason: reason,
      orbConfidence: orb.confidence,
      frustrationScore: decision.frustrationScore,
      intent: orb.intent,
      priority: decision.reason === "frustration" ? "high" : "normal",
      updatedAt: new Date(),
    }).where(eq(helpdeskTickets.id, ticketId));
    await db.update(helpdeskChatSessions).set({ status: "awaiting_agent", lastActivityAt: new Date() })
      .where(eq(helpdeskChatSessions.id, session.id));

    await logAuditSystem({
      actor: "system:helpdesk-chat",
      action: "helpdesk_orb_handoff",
      entityType: "helpdesk_ticket",
      entityId: ticketId,
      details: { reason, orbConfidence: orb.confidence, frustrationScore: decision.frustrationScore },
    });
    res.json({ reply: { authorKind: "orb", body: handoffMsg }, handoff: { reason } });
  });

  // GET /api/storefront/v1/chat/sessions/:id/messages — polling.
  app.get("/api/storefront/v1/chat/sessions/:id/messages", async (req: Request, res: Response) => {
    const front = await resolveFront(req);
    if (!front?.tenantId) return res.status(503).json({ error: "no_tenant" });
    const [session] = await db.select().from(helpdeskChatSessions)
      .where(and(eq(helpdeskChatSessions.tenantId, front.tenantId), eq(helpdeskChatSessions.id, req.params.id)))
      .limit(1);
    if (!session) return res.status(404).json({ error: "no_session" });
    if (!session.ticketId) return res.json({ session, messages: [] });
    const messages = await db.select().from(helpdeskTicketMessages)
      .where(and(
        eq(helpdeskTicketMessages.ticketId, session.ticketId),
      ))
      .orderBy(asc(helpdeskTicketMessages.sentAt));
    const visible = messages.filter((m) => !m.isInternalNote).map((m) => ({
      id: m.id, authorKind: m.authorKind, bodyText: m.bodyText, sentAt: m.sentAt,
    }));
    res.json({ session, messages: visible });
  });
}
