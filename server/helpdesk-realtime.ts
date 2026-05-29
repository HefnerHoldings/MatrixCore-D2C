// Task #2467 — WebSocket-bro for helpdesk chat + admin-innboks.
//
// Tre moduser på samme path `/ws/helpdesk?mode=admin|agent|visitor`:
//   - admin: validerer admin-cookie (samme oppskrift som orb-realtime), løser
//     ut tenantId fra session.activeOrgId/frontId og abonnerer på alle
//     events i tenant-en. Brukes av `HelpdeskInnboks.tsx`.
//   - agent: alias for admin men registrerer i tillegg brukeren i
//     agentPresence-kartet slik at `/api/storefront/v1/chat/availability`
//     kan returnere et ekte `agentsOnline`-tall (Task #2923).
//   - visitor: krever `sessionId` + `visitorId` query-params som matcher en
//     `helpdesk_chat_sessions`-rad. Abonnerer kun på events for den ene
//     sesjonen / dens linked ticket. Brukes av storefront `ChatBubble`.
//
// Ingen polling — klienten faller tilbake til polling hvis WS feiler ved
// connect, eller dropper ut underveis.
import type { IncomingMessage, Server } from "http";
import { URL } from "node:url";
import cookie from "cookie";
import signature from "cookie-signature";
import { eq, and, sql } from "drizzle-orm";
import { WebSocket, WebSocketServer } from "ws";
import { db, pool } from "./db";
import { helpdeskChatSessions, organizations } from "@shared/schema";
import { logger } from "./logger";
import {
  helpdeskEventBus,
  type HelpdeskEvent,
} from "./services/helpdesk/helpdesk-event-bus";

const TAG = "HelpdeskRealtime";
const HEARTBEAT_MS = 25_000;

// Task #2923 — In-memory agent-tilstedeværelse.
// Kart: tenantId → Set av userId-er med aktiv mode=agent-tilkobling.
// In-memory er tilstrekkelig for én node. I multi-node-oppsett
// vil kun lokale tilkoblinger telles — det er bedre enn å stole
// blindt på åpningstid når ingen faktisk sitter på vakt.
const agentPresence = new Map<string, Set<string>>();

function addAgentPresence(tenantId: string, userId: string): void {
  let bucket = agentPresence.get(tenantId);
  if (!bucket) { bucket = new Set(); agentPresence.set(tenantId, bucket); }
  bucket.add(userId);
}

function removeAgentPresence(tenantId: string, userId: string): void {
  const bucket = agentPresence.get(tenantId);
  if (!bucket) return;
  bucket.delete(userId);
  if (bucket.size === 0) agentPresence.delete(tenantId);
}

/** Antall agenter med aktiv mode=agent WS-tilkobling for gitt tenant. */
export function getAgentsOnline(tenantId: string): number {
  return agentPresence.get(tenantId)?.size ?? 0;
}

// Task #2927 — Typing-indikator: hold styr på visitor-WS-koblinger per
// ticket og session slik at admin-typing-events kan leveres direkte uten
// å gå via event-bussen (ephemere events — ingen cross-process-replikering).
const visitorsByTicket = new Map<string, Set<WebSocket>>();
const visitorsBySession = new Map<string, Set<WebSocket>>();

function addVisitor(map: Map<string, Set<WebSocket>>, key: string, ws: WebSocket): void {
  let set = map.get(key);
  if (!set) { set = new Set(); map.set(key, set); }
  set.add(ws);
}

function removeVisitor(map: Map<string, Set<WebSocket>>, key: string, ws: WebSocket): void {
  const set = map.get(key);
  if (!set) return;
  set.delete(ws);
  if (set.size === 0) map.delete(key);
}

interface AdminAuth {
  ok: true;
  tenantId: string;
  userId: string;
}

async function validateAdmin(req: IncomingMessage): Promise<AdminAuth | null> {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  const cookies = cookie.parse(cookieHeader);
  const cookieName = process.env.NODE_ENV === "production" ? "__Host-sid" : "sid";
  const raw = cookies[cookieName];
  if (!raw) return null;
  const secret = process.env.SESSION_SECRET;
  if (!secret) return null;
  let sid: string | false = raw;
  if (raw.startsWith("s:")) {
    sid = signature.unsign(raw.slice(2), secret);
    if (sid === false) return null;
  }
  try {
    const r = await pool.query('SELECT sess FROM "session" WHERE sid = $1 AND expire > NOW()', [sid]);
    const sess = r.rows?.[0]?.sess as
      | { isAdmin?: boolean; userId?: string; activeOrgId?: string | null; frontId?: string | null }
      | undefined;
    if (!sess?.isAdmin || !sess.userId) return null;
    let tenantId: string | null = null;
    if (sess.activeOrgId) {
      const orgRow = await db.select({ tenantId: organizations.tenantId })
        .from(organizations).where(eq(organizations.id, sess.activeOrgId)).limit(1);
      tenantId = orgRow[0]?.tenantId ?? null;
    }
    if (!tenantId && sess.frontId) {
      const r2 = await db.execute(sql`
        SELECT o.tenant_id AS t FROM fronts f
        LEFT JOIN organizations o ON o.id = f.organization_id
        WHERE f.id = ${sess.frontId} LIMIT 1
      `);
      const row = (r2 as unknown as { rows?: Array<{ t: string | null }> }).rows?.[0];
      tenantId = row?.t ?? null;
    }
    if (!tenantId) {
      // Fall tilbake til første tenant — single-tenant-installs (Hefner Holdings
      // bootstrap). Holder admin-WS funksjonell selv om aktiv org ikke er valgt.
      const r3 = await db.execute(sql`SELECT id FROM tenants ORDER BY created_at LIMIT 1`);
      tenantId = (r3 as unknown as { rows?: Array<{ id: string }> }).rows?.[0]?.id ?? null;
    }
    if (!tenantId) return null;
    return { ok: true, tenantId, userId: sess.userId };
  } catch (err) {
    logger.warn(TAG, "admin session validate failed", { error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

interface VisitorAuth {
  ok: true;
  tenantId: string;
  sessionId: string;
  ticketId: string | null;
}

async function validateVisitor(url: URL): Promise<VisitorAuth | null> {
  const sessionId = url.searchParams.get("sessionId");
  const visitorId = url.searchParams.get("visitorId");
  if (!sessionId || !visitorId) return null;
  const rows = await db.select().from(helpdeskChatSessions)
    .where(and(eq(helpdeskChatSessions.id, sessionId), eq(helpdeskChatSessions.visitorId, visitorId)))
    .limit(1);
  const row = rows[0];
  if (!row?.tenantId) return null;
  return { ok: true, tenantId: row.tenantId, sessionId: row.id, ticketId: row.ticketId };
}

function safeSend(ws: WebSocket, payload: unknown): void {
  if (ws.readyState !== WebSocket.OPEN) return;
  try { ws.send(JSON.stringify(payload)); } catch { /* noop */ }
}

export function setupHelpdeskRealtimeWebSocket(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ server, path: "/ws/helpdesk" });

  wss.on("connection", async (ws: WebSocket, req: IncomingMessage) => {
    const url = new URL(req.url ?? "/ws/helpdesk", "http://localhost");
    const mode = url.searchParams.get("mode") ?? "admin";

    let unsubscribe: (() => void) | null = null;
    let heartbeat: NodeJS.Timeout | null = null;
    let alive = true;

    const teardown = () => {
      alive = false;
      if (unsubscribe) { try { unsubscribe(); } catch { /* noop */ } unsubscribe = null; }
      if (heartbeat) { clearInterval(heartbeat); heartbeat = null; }
    };

    if (mode === "admin" || mode === "agent") {
      const auth = await validateAdmin(req);
      if (!auth) { ws.close(4401, "unauthorized"); return; }
      const { tenantId, userId } = auth;

      // Task #2923 — mode=agent registrerer agenten som tilgjengelig.
      if (mode === "agent") {
        addAgentPresence(tenantId, userId);
        logger.info(TAG, `agent presence ON (tenant=${tenantId}, user=${userId})`);
      }

      unsubscribe = helpdeskEventBus.subscribeTenant(tenantId, (ev) => {
        safeSend(ws, { type: "helpdesk.event", event: ev satisfies HelpdeskEvent });
      });

      const origTeardown = teardown;
      const teardownWithPresence = () => {
        if (mode === "agent") {
          removeAgentPresence(tenantId, userId);
          logger.info(TAG, `agent presence OFF (tenant=${tenantId}, user=${userId})`);
        }
        origTeardown();
      };

      ws.on("close", () => { teardownWithPresence(); });
      ws.on("error", (err) => {
        logger.warn(TAG, "ws error", { error: err.message });
        teardownWithPresence();
      });

      safeSend(ws, { type: "helpdesk.ready", mode, tenantId });
      logger.info(TAG, `${mode} subscribed (tenant=${tenantId}, user=${userId})`);

      heartbeat = setInterval(() => {
        if (!alive) return;
        if (ws.readyState !== WebSocket.OPEN) return;
        try { ws.ping(); } catch { /* noop */ }
      }, HEARTBEAT_MS);
      ws.on("message", (raw: Buffer) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg?.type === "ping") safeSend(ws, { type: "pong", at: Date.now() });
        } catch { /* noop */ }
      });
      return;
    } else if (mode === "visitor") {
      const auth = await validateVisitor(url);
      if (!auth) { ws.close(4401, "unauthorized"); return; }

      // Task #2927 — registrer visitor-WS for direkte typing-delivery.
      let currentTicketId: string | null = auth.ticketId;
      addVisitor(visitorsBySession, auth.sessionId, ws);
      if (currentTicketId) addVisitor(visitorsByTicket, currentTicketId, ws);

      const sessionUnsub = helpdeskEventBus.subscribeSession(auth.sessionId, (ev) => {
        safeSend(ws, { type: "helpdesk.event", event: ev });
      });
      let ticketUnsub: (() => void) | null = auth.ticketId
        ? helpdeskEventBus.subscribeTicket(auth.ticketId, (ev) => {
            // Visitor får aldri se interne notater.
            if (ev.kind === "ticket.message" && ev.payload?.isInternalNote) return;
            safeSend(ws, { type: "helpdesk.event", event: ev });
          })
        : null;
      // Hvis sesjon promoteres til ticket etter connect, hekt på ticket-strømmen.
      const sessionListener = helpdeskEventBus.subscribeSession(auth.sessionId, (ev) => {
        if (ev.kind === "chat.session.updated" && ev.ticketId && !ticketUnsub) {
          // Task #2927 — oppdater ticket-registreringen når sesjon får ticket.
          if (!currentTicketId) {
            addVisitor(visitorsByTicket, ev.ticketId, ws);
            currentTicketId = ev.ticketId;
          }
          ticketUnsub = helpdeskEventBus.subscribeTicket(ev.ticketId, (inner) => {
            if (inner.kind === "ticket.message" && inner.payload?.isInternalNote) return;
            safeSend(ws, { type: "helpdesk.event", event: inner });
          });
        }
      });
      const visitorTeardown = () => {
        removeVisitor(visitorsBySession, auth.sessionId, ws);
        if (currentTicketId) removeVisitor(visitorsByTicket, currentTicketId, ws);
      };
      unsubscribe = () => {
        visitorTeardown();
        sessionUnsub();
        sessionListener();
        if (ticketUnsub) ticketUnsub();
      };
      safeSend(ws, { type: "helpdesk.ready", mode, sessionId: auth.sessionId, ticketId: auth.ticketId });
    } else {
      ws.close(4400, "bad_mode");
      return;
    }

    heartbeat = setInterval(() => {
      if (!alive) return;
      if (ws.readyState !== WebSocket.OPEN) return;
      try { ws.ping(); } catch { /* noop */ }
    }, HEARTBEAT_MS);

    ws.on("message", (raw: Buffer) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg?.type === "ping") safeSend(ws, { type: "pong", at: Date.now() });
        // Task #2927 — videreformidle typing-events fra admin til visitor.
        // Admin sender { type: "agent.typing", ticketId, agentName? }.
        // Vi leverer direkte til alle visitor-WS for den ticketen.
        if (msg?.type === "agent.typing" && typeof msg.ticketId === "string") {
          const agentName = typeof msg.agentName === "string" ? msg.agentName : null;
          const visitors = visitorsByTicket.get(msg.ticketId);
          if (visitors) {
            const payload = JSON.stringify({ type: "agent.typing", agentName, at: Date.now() });
            for (const vws of visitors) {
              if (vws.readyState === WebSocket.OPEN) {
                try { vws.send(payload); } catch { /* noop */ }
              }
            }
          }
        }
      } catch { /* noop */ }
    });

    ws.on("close", () => { teardown(); });
    ws.on("error", (err) => {
      logger.warn(TAG, "ws error", { error: err.message });
      teardown();
    });
  });

  logger.info(TAG, "WebSocket server bound at /ws/helpdesk");
  return wss;
}
