// Task #2445 — Storefront chat (Orb førstelinje + handoff til menneske).
// REST endepunkter brukt av ChatBubble-widgeten i storefront. WS-bro
// sparer vi til en seinere iterasjon — polling holder for MVP-1.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import {
  helpdeskChatSessions, helpdeskTicketMessages, helpdeskTickets, users,
} from "@shared/schema";
import rateLimit from "express-rate-limit";
import { logger } from "../logger";
import { logAuditSystem } from "../audit";
import {
  appendMessage, createTicket, findCustomerForTicket,
} from "../services/helpdesk/ticket-store";
import { decideHandoff } from "../services/helpdesk/orb-handoff";
import { searchKbArticles, formatKbContextForPrompt } from "../services/helpdesk/kb";
import { helpdeskEventBus } from "../services/helpdesk/helpdesk-event-bus";
import {
  ObjectStorageService,
  uploadRequiredHeadersFor,
} from "../replit_integrations/object_storage/objectStorage";
import { findNextTransition, getBusinessHours, isOpenAt } from "../services/helpdesk/business-hours";
import { getAgentsOnline } from "../helpdesk-realtime";

const TAG = "StorefrontChat";

// Task #2912 — Bilde-vedlegg i widgeten. Sluttkunder er anonyme, så
// vi setter en stram rate-limit på upload-URL-endepunktet for å
// hindre at det misbrukes til å fylle bucket-en med søppel-objekter.
// 10 upload-URL-er per minutt per IP holder for legitim bruk (kunden
// laster sjelden opp mer enn 1-2 skjermbilder per samtale).
const chatAttachmentLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: { error: "rate_limited", message: "For mange opplastinger. Prøv igjen om litt." },
  standardHeaders: true,
  legacyHeaders: false,
});

const ATTACHMENT_ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024; // 5 MB

const attachmentRequestSchema = z.object({
  filename: z.string().min(1).max(200),
  contentType: z.string().min(1),
  size: z.number().int().positive(),
});

const attachmentRefSchema = z.object({
  objectPath: z.string().regex(/^\/objects\/[A-Za-z0-9/_-]+$/, "objectPath må starte med /objects/"),
  filename: z.string().min(1).max(200),
  contentType: z.string().min(1).max(100),
  size: z.number().int().nonnegative().max(ATTACHMENT_MAX_BYTES),
});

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
  // Task #2912 — bodyText kan være tom hvis kunden kun sender bilde(r).
  // Tom-eller-vedlegg-validering håndteres etter parsing.
  bodyText: z.string().max(4000).default(""),
  manualHandoff: z.boolean().optional(),
  attachments: z.array(attachmentRefSchema).max(5).optional(),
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
  const objectStorage = new ObjectStorageService();

  // POST /api/storefront/v1/chat/attachments — Task #2912.
  // Returnerer en signert PUT-URL slik at widgeten kan laste opp et
  // bilde direkte til object storage. Uautentisert (chat-widgeten er
  // åpen for alle besøkende) men strengt rate-limit-et og begrenset
  // til bilde-typer + 5 MB. UUID-en i objectPath er uguessable, så
  // adressen i seg selv er "security by obscurity"-tilstrekkelig for
  // visning i widget + agent-innboks.
  app.post(
    "/api/storefront/v1/chat/attachments",
    chatAttachmentLimiter,
    async (req: Request, res: Response) => {
      const front = await resolveFront(req);
      if (!front?.tenantId) return res.status(503).json({ error: "no_tenant" });
      const parsed = attachmentRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "validation", details: parsed.error.errors });
      }
      const { filename, contentType, size } = parsed.data;
      if (!ATTACHMENT_ALLOWED_TYPES.has(contentType)) {
        return res.status(400).json({
          error: "invalid_type",
          message: "Kun JPG, PNG og WebP er tillatt.",
        });
      }
      if (size > ATTACHMENT_MAX_BYTES) {
        return res.status(400).json({
          error: "too_large",
          message: "Bildet er for stort (maks 5 MB).",
        });
      }
      try {
        const uploadURL = await objectStorage.getObjectEntityUploadURL();
        const objectPath = objectStorage.normalizeObjectEntityPath(uploadURL);
        res.json({
          uploadURL,
          objectPath,
          requiredHeaders: uploadRequiredHeadersFor(undefined),
          metadata: { filename, contentType, size },
        });
      } catch (err) {
        logger.error(TAG, "chat attachment upload-url failed", { error: String(err) });
        res.status(500).json({ error: "upload_url_failed" });
      }
    },
  );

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

    // Task #2912 — meldingen må enten ha tekst eller minst ett vedlegg.
    const attachments = parsed.data.attachments ?? [];
    const trimmedBody = parsed.data.bodyText.trim();
    if (!trimmedBody && attachments.length === 0) {
      return res.status(400).json({ error: "empty_message" });
    }
    // Vedleggs-typer må fortsatt være i whitelist (validation-belte og bukse —
    // klienten kan ha endret seg mellom upload-URL-utstedelse og send).
    for (const a of attachments) {
      if (!ATTACHMENT_ALLOWED_TYPES.has(a.contentType)) {
        return res.status(400).json({ error: "invalid_attachment_type" });
      }
    }

    const [session] = await db.select().from(helpdeskChatSessions)
      .where(and(eq(helpdeskChatSessions.tenantId, front.tenantId), eq(helpdeskChatSessions.id, parsed.data.sessionId)))
      .limit(1);
    if (!session) return res.status(404).json({ error: "no_session" });

    // Task #2913 — Agenten har tatt over: hopper over Orb-svar slik at
    // bot-en ikke roter seg inn i samtalen. Kunden ser meldingen sin med
    // én gang, og agenten svarer fra admin-innboksen.
    if (session.status === "with_agent") {
      const tid = session.ticketId;
      if (tid) {
        await appendMessage({
          tenantId: front.tenantId, ticketId: tid, authorKind: "customer",
          bodyText: parsed.data.bodyText,
        });
        await db.update(helpdeskChatSessions).set({ lastActivityAt: new Date() })
          .where(eq(helpdeskChatSessions.id, session.id));
      }
      return res.json({ reply: null, handoff: null, withAgent: true });
    }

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
      // Task #2912 — la kunden sende kun bilde uten tekst. Vi lagrer da
      // en kort placeholder slik at not-null-skranken på body_text holdes.
      bodyText: trimmedBody || (attachments.length > 0 ? "[bilde]" : ""),
      attachments,
    });

    // Build transcript for Orb.
    const recent = await db.select().from(helpdeskTicketMessages)
      .where(eq(helpdeskTicketMessages.ticketId, ticketId))
      .orderBy(asc(helpdeskTicketMessages.sentAt));
    const transcript = recent.slice(-10).map((m) => `[${m.authorKind}] ${m.bodyText}`).join("\n");
    const customerMessages = recent.filter((m) => m.authorKind === "customer").map((m) => m.bodyText);

    // Task #2466 — slå opp KB-artikler basert på siste melding +
    // forrige kunde-melding for å gi Orb mer kontekst.
    const kbQuery = [trimmedBody, customerMessages.slice(-2, -1).join(" ")].join(" ");
    const kbMatches = await searchKbArticles(front.tenantId, kbQuery, 3);
    const kbContext = formatKbContextForPrompt(kbMatches);

    const orb = await runOrbReply({
      tenantId: front.tenantId,
      frontName: "Storefront",
      customerContext: session.contactEmail ? `E-post: ${session.contactEmail}` : "Anonym besøkende",
      transcript,
      lastMessage: trimmedBody || "(kunden sendte bilde uten tekst)",
      kbContext,
    });

    const decision = decideHandoff({
      lastCustomerText: trimmedBody,
      recentCustomerMessages: customerMessages,
      orbConfidence: orb.confidence,
      manual: parsed.data.manualHandoff === true,
    });

    if (!decision.shouldHandoff && !orb.suggestHandoff) {
      await appendMessage({
        tenantId: front.tenantId, ticketId, authorKind: "orb",
        bodyText: orb.reply,
        orbMeta: {
          confidence: orb.confidence,
          intent: orb.intent,
          // Task #3082 — lagre hvilke KB-artikler Orb brukte slik at
          // admin kan kvalitetssikre treffene i ticket-tidslinjen.
          kbSources: kbMatches.map((m) => ({
            id: m.article.id,
            title: m.article.title,
            score: Math.round(m.score * 1000) / 1000,
          })),
        },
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

  // GET /api/storefront/v1/chat/availability — leser business-hours
  // + nylig snitt-svartid for web_chat-saker, og returnerer åpningstid +
  // estimert kø-tid til widgeten. Cache-Control: 30 s for å unngå at
  // mange samtidige besøkende hamrer DB.
  app.get("/api/storefront/v1/chat/availability", async (req: Request, res: Response) => {
    const front = await resolveFront(req);
    if (!front?.tenantId) return res.status(503).json({ error: "no_tenant" });
    try {
      const hours = await getBusinessHours(front.tenantId);
      const now = new Date();
      const withinBusinessHours = isOpenAt(hours, now);
      // Task #2923 — Sjekk ekte agent-tilstedeværelse. Hvis vi er innenfor
      // åpningstid men ingen agenter er logget på med mode=agent, er chatten
      // reelt sett stengt. Vi skiller mellom withinBusinessHours og open
      // slik at nextOpenAt/nextCloseAt fortsatt beregnes korrekt.
      const agentsOnline = getAgentsOnline(front.tenantId);
      const open = withinBusinessHours && agentsOnline > 0;

      // Snitt-svartid: hent siste 50 web_chat-saker med first_response_at
      // i løpet av de siste 14 dagene. Faller tilbake til null hvis vi
      // ikke har nok data — widgeten viser da bare "Online" uten ETA.
      const avgRows = await db.execute<{ avg_minutes: number | null; samples: number }>(sql`
        SELECT
          AVG(EXTRACT(EPOCH FROM (first_response_at - created_at)) / 60.0)::float AS avg_minutes,
          COUNT(*)::int AS samples
        FROM helpdesk_tickets
        WHERE tenant_id = ${front.tenantId}
          AND channel = 'web_chat'
          AND first_response_at IS NOT NULL
          AND created_at > NOW() - INTERVAL '14 days'
          AND (SELECT COUNT(*) FROM helpdesk_tickets t2
               WHERE t2.tenant_id = ${front.tenantId}
                 AND t2.channel = 'web_chat'
                 AND t2.first_response_at IS NOT NULL
                 AND t2.created_at > NOW() - INTERVAL '14 days') > 5
      `);
      const avgRow = (avgRows as unknown as { rows: Array<{ avg_minutes: number | null; samples: number }> }).rows?.[0];
      let avgMinutes = avgRow?.avg_minutes ?? null;
      if (avgMinutes != null && (!isFinite(avgMinutes) || avgMinutes < 1)) avgMinutes = 1;

      // Aktiv kø nå: antall ubehandlede saker i `awaiting_agent` for
      // dette tenant. Vi multipliserer ikke — bare returnerer tallet
      // så widgeten kan vise "X foran deg" hvis vi ønsker.
      const queueRows = await db.execute<{ count: number }>(sql`
        SELECT COUNT(*)::int AS count FROM helpdesk_tickets
        WHERE tenant_id = ${front.tenantId}
          AND status IN ('new','awaiting_agent','open','pending')
          AND assignee_user_id IS NULL
      `);
      const queueDepth = (queueRows as unknown as { rows: Array<{ count: number }> }).rows?.[0]?.count ?? 0;

      let estimatedWaitMinutes: number | null = null;
      if (open && avgMinutes != null) {
        // Når køen er tom holder vi det enkelt på snitt-svartid. Med
        // aktiv kø antar vi at hver foran-saks legger til 25 % av snitt.
        estimatedWaitMinutes = Math.max(1, Math.round(avgMinutes * (1 + 0.25 * queueDepth)));
      }

      // Bruk withinBusinessHours for tidspunkt-beregninger slik at nextOpenAt
      // og nextCloseAt reflekterer åpningstid-skjemaet, ikke agent-tilstedeværelse.
      const nextOpenAt = withinBusinessHours ? null : findNextTransition(hours, now, "open");
      const nextCloseAt = withinBusinessHours ? findNextTransition(hours, now, "close") : null;

      res.setHeader("Cache-Control", "public, max-age=30");
      res.json({
        isOpen: open,
        agentsOnline,
        timezone: hours.timezone,
        nextOpenAt: nextOpenAt ? nextOpenAt.toISOString() : null,
        nextCloseAt: nextCloseAt ? nextCloseAt.toISOString() : null,
        estimatedWaitMinutes,
        queueDepth,
        avgFirstResponseMinutes: avgMinutes != null ? Math.round(avgMinutes) : null,
        // Task #2924 — ukens åpningstider sendes til widgeten slik at kunden
        // kan se hele skjemaet når vi er offline.
        weeklySchedule: hours.weekly,
      });
    } catch (err) {
      logger.warn(TAG, "availability lookup failed", { error: String(err) });
      // Fail-open så widgeten alltid kan rendere; widgeten faller
      // tilbake til default-greeting når feltene mangler.
      res.json({ isOpen: true, agentsOnline: 0, timezone: "Europe/Oslo", nextOpenAt: null, nextCloseAt: null, estimatedWaitMinutes: null, queueDepth: 0, avgFirstResponseMinutes: null, weeklySchedule: null });
    }
  });

  // GET /api/storefront/v1/chat/sessions/:id/messages — polling.
  app.get("/api/storefront/v1/chat/sessions/:id/messages", async (req: Request, res: Response) => {
    const front = await resolveFront(req);
    if (!front?.tenantId) return res.status(503).json({ error: "no_tenant" });
    const [session] = await db.select().from(helpdeskChatSessions)
      .where(and(eq(helpdeskChatSessions.tenantId, front.tenantId), eq(helpdeskChatSessions.id, req.params.id)))
      .limit(1);
    if (!session) return res.status(404).json({ error: "no_session" });
    if (!session.ticketId) return res.json({ session, messages: [], agent: null });
    const messages = await db.select().from(helpdeskTicketMessages)
      .where(and(
        eq(helpdeskTicketMessages.ticketId, session.ticketId),
      ))
      .orderBy(asc(helpdeskTicketMessages.sentAt));

    // Task #2930 — Slå opp visningsnavn + avatar for hver unike agent-
    // forfatter slik at widgeten kan vise "Lise" over én bobble og "Per"
    // over neste (når en sak re-assignes til en annen kollega). Vi
    // henter kun displayName/username + avatarUrl — aldri e-post eller
    // intern user-id.
    const visibleMessages = messages.filter((m) => !m.isInternalNote);
    const agentUserIds = Array.from(new Set(
      visibleMessages
        .filter((m) => m.authorKind === "agent" && m.authorUserId)
        .map((m) => m.authorUserId as string),
    ));
    // Task #2935 — Eksponer også tittel og team så ChatBubble-popoveren
    // kan vise agentens stilling/avdeling under navnet. Begge er valgfrie
    // og faller pent tilbake til null i payloaden hvis ikke satt.
    const agentsById = new Map<string, { displayName: string; avatarUrl: string | null; title: string | null; team: string | null }>();
    if (agentUserIds.length > 0) {
      const rows = await db.select({
        id: users.id,
        displayName: users.displayName,
        username: users.username,
        avatarUrl: users.avatarUrl,
        title: users.title,
        team: users.team,
      })
        .from(users)
        .where(inArray(users.id, agentUserIds));
      for (const u of rows) {
        const name = (u.displayName ?? u.username ?? "").trim();
        if (name) {
          const title = (u.title ?? "").trim();
          const team = (u.team ?? "").trim();
          agentsById.set(u.id, {
            displayName: name,
            avatarUrl: u.avatarUrl ?? null,
            title: title.length > 0 ? title : null,
            team: team.length > 0 ? team : null,
          });
        }
      }
    }

    const visible = visibleMessages.map((m) => ({
      id: m.id, authorKind: m.authorKind, bodyText: m.bodyText, sentAt: m.sentAt,
      // Task #2912 — eksponer bilde-vedlegg så widgeten kan vise dem.
      attachments: Array.isArray(m.attachments) ? m.attachments : [],
      // Task #2930 — per-melding agent-info (kun for agent-meldinger der
      // vi kjenner forfatteren). Null for orb/customer/system og for
      // agent-meldinger uten kjent forfatter.
      agent: m.authorKind === "agent" && m.authorUserId
        ? (agentsById.get(m.authorUserId) ?? null)
        : null,
    }));

    // Task #2926 — Eksponer agentens visningsnavn + avatar slik at widgeten
    // kan vise "Lise svarer deg nå" i stedet for generisk "Kollega". Vi
    // henter assignee fra ticket-en (det er den agenten som har tatt over
    // saken). Kun displayName/username + avatarUrl lekkes — aldri e-post
    // eller intern user-id. Faller pent tilbake til null hvis det ikke er
    // satt en assignee, hvis brukeren ikke finnes lenger, eller hvis
    // displayName/username mangler — da viser widgeten generisk "Kollega".
    // Task #2935 — Inkluder tittel og team på assignee-objektet så header-
    // popoveren kan vise stilling/avdeling under navnet.
    let agent: { displayName: string; avatarUrl: string | null; title: string | null; team: string | null } | null = null;
    const [ticket] = await db.select({ assigneeUserId: helpdeskTickets.assigneeUserId })
      .from(helpdeskTickets)
      .where(and(
        eq(helpdeskTickets.tenantId, front.tenantId),
        eq(helpdeskTickets.id, session.ticketId),
      ))
      .limit(1);
    if (ticket?.assigneeUserId) {
      const [u] = await db.select({
        displayName: users.displayName,
        username: users.username,
        avatarUrl: users.avatarUrl,
        title: users.title,
        team: users.team,
      })
        .from(users)
        .where(eq(users.id, ticket.assigneeUserId))
        .limit(1);
      if (u) {
        const name = (u.displayName ?? u.username ?? "").trim();
        if (name) {
          const title = (u.title ?? "").trim();
          const team = (u.team ?? "").trim();
          agent = {
            displayName: name,
            avatarUrl: u.avatarUrl ?? null,
            title: title.length > 0 ? title : null,
            team: team.length > 0 ? team : null,
          };
        }
      }
    }

    res.json({ session, messages: visible, agent });
  });
}
